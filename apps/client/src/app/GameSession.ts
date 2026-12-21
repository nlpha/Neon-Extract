import * as THREE from 'three';
import {
  CORP_THEMES,
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  OUTER_LAYER_MAP_SIZE_M,
  decodeDoorBits,
  dirToYaw,
  floorToElevationY,
  formatFloorLabel,
  generateOuterLayerMap,
  gridToWorld,
  rasterizeNavGrid,
  worldToGrid,
  type EnterableTransitShaft,
  type InventorySyncPacket,
  type MapDefinition,
  type MapZone,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { SpatialAudio } from '../audio/SpatialAudio.js';
import { DevTools } from '../dev/DevTools.js';
import { AimIndicator } from '../engine/AimIndicator.js';
import type { AssetLoader } from '../engine/AssetLoader.js';
import { AIM_PLANE_Y } from '../engine/CameraController.js';
import { EntityRenderer } from '../engine/EntityRenderer.js';
import { MapRenderer } from '../engine/MapRenderer.js';
import { createSharedShaderUniforms, type SharedShaderUniforms } from '../engine/Shaders.js';
import { createShowcaseSceneData, type ShowcaseSceneData } from '../engine/ShowcaseMap.js';
import { VfxManager } from '../engine/VfxManager.js';
import { VisibilitySystem } from '../engine/VisibilitySystem.js';
import { ApiClient } from '../net/ApiClient.js';
import { NetClient } from '../net/NetClient.js';
import { PredictionEngine } from '../net/Prediction.js';
import { HUD } from '../ui/HUD.js';
import { LobbyUI } from '../ui/LobbyUI.js';
import { ShowcaseOverlay } from '../ui/ShowcaseOverlay.js';
import { InputController } from './InputController.js';
import type { RenderPipeline } from './RenderPipeline.js';

export interface GameSessionOptions {
  appEl: HTMLElement;
  pipeline: RenderPipeline;
  assetLoader: AssetLoader;
  mapDef: MapDefinition;
  enableDevTools?: boolean;
}

type SessionMode = 'LOBBY' | 'RAID' | 'SHOWCASE' | 'LOCAL_WALK';

export class GameSession {
  private readonly appEl: HTMLElement;
  private readonly pipeline: RenderPipeline;
  private readonly assetLoader: AssetLoader;
  private baseMap: MapDefinition;
  private extractPads: MapZone[];

  private visibility: VisibilitySystem;
  private readonly sharedUniforms: SharedShaderUniforms;
  private mapRenderer: MapRenderer;
  private readonly entityRenderer: EntityRenderer;
  private readonly vfx: VfxManager;
  private aimIndicator: AimIndicator;
  private readonly audio: SpatialAudio;
  private readonly api: ApiClient;
  private readonly net: NetClient;
  private prediction: PredictionEngine;
  private readonly hud: HUD;
  private readonly lobby: LobbyUI;
  private readonly input: InputController;
  private readonly devTools: DevTools | null;

  private readonly showcaseOverlay: ShowcaseOverlay;

  private mode: SessionMode = 'LOBBY';
  private isLocalSandboxMap = false;
  private cachedWalkNav: {
    mapId: string;
    blockCount: number;
    nav: ReturnType<typeof rasterizeNavGrid>;
  } | null = null;
  private showcaseFullBright = true;
  private showcaseData: ShowcaseSceneData | null = null;
  private latestSnap: ServerSnapshotPacket | null = null;
  private currentInv: InventorySyncPacket | null = null;
  private needInitialSnapReset = true;

  private lastTime = performance.now();
  private fpsAvg = 60;
  private lastAimYaw = 0;
  private readonly cursorVec = new THREE.Vector3();
  private localTransit: { shaftId: string; targetFloor: number; remainingMs: number } | null = null;

  private constructor(opts: GameSessionOptions, prediction: PredictionEngine) {
    this.appEl = opts.appEl;
    this.pipeline = opts.pipeline;
    this.assetLoader = opts.assetLoader;
    this.baseMap = opts.mapDef;
    this.prediction = prediction;

    this.visibility = new VisibilitySystem(opts.mapDef);
    this.sharedUniforms = createSharedShaderUniforms(this.visibility.maskTexture);
    this.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;

    this.mapRenderer = new MapRenderer(opts.mapDef, this.sharedUniforms, this.assetLoader);
    this.entityRenderer = new EntityRenderer();
    this.vfx = new VfxManager(opts.mapDef);
    this.aimIndicator = new AimIndicator(opts.mapDef);
    this.pipeline.scene.add(
      this.mapRenderer.group,
      this.entityRenderer.group,
      this.vfx.group,
      this.aimIndicator.group
    );

    this.audio = new SpatialAudio();
    this.api = new ApiClient();
    this.net = new NetClient();
    this.extractPads = opts.mapDef.zones.filter((z) => z.type === 'EXTRACTION_PAD');

    this.showcaseOverlay = new ShowcaseOverlay(this.appEl, this.assetLoader, {
      onToggleFov: () => this.toggleShowcaseFov(),
      onExit: () => {
        void this.exitShowcaseMode();
      },
      onJumpToTarget: (x, z, altitude, preferFreeCam) => {
        if (preferFreeCam && this.devTools) {
          this.devTools.flyTo(x, z, altitude);
        } else {
          this.devTools?.disableFreeCam();
          const activeMap = this.showcaseData ? this.showcaseData.map : this.baseMap;
          const safe = this.snapToWalkable(activeMap, x, z);
          this.prediction.resetPosition(safe.x, safe.z);
        }
      },
    });

    this.hud = new HUD(
      this.appEl,
      (pkt) => this.net.sendAction(pkt),
      () => {
        this.lobby.show();
        void this.lobby.refresh();
      }
    );
    this.hud.setMap(opts.mapDef);

    this.lobby = new LobbyUI(
      this.appEl,
      this.api,
      async (callsign) => {
        if (this.mode === 'LOCAL_WALK') {
          await this.exitLocalWalkMode(false);
        }
        this.devTools?.resetDevZoom();
        this.audio.unlock();
        const { raidTicket, wsUrl } = await this.api.deploy(callsign);
        this.needInitialSnapReset = true;
        await this.net.connectWithTicket(raidTicket, wsUrl);
        this.lobby.hide();
        this.mode = 'RAID';
        this.hud.showRaidHud();
      },
      () => {
        void this.enterShowcaseMode();
      }
    );

    this.devTools = opts.enableDevTools
      ? new DevTools(
          this.appEl,
          this.pipeline.scene,
          this.pipeline.camCtrl,
          opts.mapDef,
          async (regenOpts) => {
            if (this.mode === 'SHOWCASE') {
              await this.exitShowcaseMode();
            }
            if (this.mode === 'RAID') {
              this.resetRaidSession();
              this.net.close();
              this.hud.hideRaidHud();
              this.mode = 'LOCAL_WALK';
            }

            const curLayout = this.baseMap.layout;
            const buildClientMap = (seedOverride?: string): MapDefinition =>
              generateOuterLayerMap({
                seed:
                  seedOverride ??
                  regenOpts.seed ??
                  curLayout?.seed ??
                  `sec-${Math.random().toString(16).slice(2, 8)}`,
                corpTheme:
                  regenOpts.corpTheme ??
                  curLayout?.corpTheme ??
                  CORP_THEMES[0],
                orientationDeg: curLayout?.orientationDeg ?? 0,
                skeletonStyle: regenOpts.skeletonStyle,
                hasBulkhead: regenOpts.hasBulkhead,
                hasRail: regenOpts.hasRail,
                railCrossesHighway: regenOpts.railCrossesHighway,
              });

            let nextMap: MapDefinition | null = null;
            let usedLocal = Boolean(regenOpts.forceLocal || this.mode === 'LOCAL_WALK');

            if (!regenOpts.forceLocal) {
              try {
                const res = await fetch('/api/dev/regenerate-map', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(regenOpts),
                });
                if (res.ok) {
                  const srvMap = (await res.json()) as MapDefinition;
                  if (
                    srvMap.bounds.width === OUTER_LAYER_MAP_SIZE_M &&
                    srvMap.bounds.depth === OUTER_LAYER_MAP_SIZE_M
                  ) {
                    const verifyClient = srvMap.layout
                      ? generateOuterLayerMap({
                          seed: srvMap.layout.seed,
                          corpTheme: srvMap.layout.corpTheme,
                          orientationDeg: srvMap.layout.orientationDeg,
                          skeletonStyle: regenOpts.skeletonStyle ?? srvMap.layout.skeletonStyle,
                          hasBulkhead:
                            regenOpts.hasBulkhead ?? (srvMap.layout.bulkheadEdge !== null),
                          hasRail:
                            regenOpts.hasRail ??
                            srvMap.layout.arteries.some((a) => a.kind === 'FREIGHT_RAIL'),
                          railCrossesHighway: regenOpts.railCrossesHighway,
                        })
                      : null;
                    if (!verifyClient || verifyClient.blocks.length === srvMap.blocks.length) {
                      nextMap = srvMap;
                      usedLocal = false;
                    } else {
                      nextMap = verifyClient;
                      usedLocal = true;
                    }
                  }
                }
              } catch {
                // Fall back to direct client-side worldgen below
              }
            }

            if (!nextMap) {
              nextMap = buildClientMap();
              usedLocal = true;
            }

            this.baseMap = nextMap;
            this.isLocalSandboxMap = usedLocal;
            this.extractPads = nextMap.zones.filter((z) => z.type === 'EXTRACTION_PAD');
            await this.swapSceneMap(nextMap, usedLocal);
            if (this.mode === 'LOCAL_WALK') {
              const spawn = nextMap.zones.find((z) => z.type === 'SPAWN_AIRLOCK');
              const safe = this.snapToWalkable(nextMap, spawn?.x ?? 0, spawn?.z ?? 0);
              this.prediction.resetPosition(safe.x, safe.z);
            }
          },
          {
            onToggleLocalWalk: async () => {
              if (this.mode === 'LOCAL_WALK') {
                await this.exitLocalWalkMode(true);
              } else {
                await this.enterLocalWalkMode();
              }
            },
            onTeleportPlayer: async (wx, wz) => {
              if (this.mode !== 'LOCAL_WALK' && this.mode !== 'SHOWCASE') {
                await this.enterLocalWalkMode({ x: wx, z: wz });
                return;
              }
              const activeMap =
                this.mode === 'SHOWCASE' && this.showcaseData ? this.showcaseData.map : this.baseMap;
              const safe = this.snapToWalkable(activeMap, wx, wz);
              this.prediction.resetPosition(safe.x, safe.z);
            },
            onToggleFullBright: () => {
              this.toggleShowcaseFov();
              return this.showcaseFullBright;
            },
            isLocalWalkActive: () => this.mode === 'LOCAL_WALK',
            isFullBrightActive: () => this.showcaseFullBright,
          }
        )
      : null;

    this.input = new InputController({
      camCtrl: this.pipeline.camCtrl,
      hud: this.hud,
      net: this.net,
      devTools: this.devTools,
      isActiveRaid: () => this.mode === 'RAID',
      isShowcaseMode: () => this.mode === 'SHOWCASE' || this.mode === 'LOCAL_WALK',
      getPlayerPosition: () => this.prediction.getInterpolatedPosition(),
      onInteractDoorOrWorld: (secondary) => this.handleDoorOrTransitKey(Boolean(secondary)),
      onToggleShowcaseFov: () => this.toggleShowcaseFov(),
      onExitShowcase: () => {
        if (this.mode === 'LOCAL_WALK') {
          void this.exitLocalWalkMode(true);
        } else {
          void this.exitShowcaseMode();
        }
      },
    });

    this.bindNetEvents();
    this.input.bind();
  }

  public static async create(opts: GameSessionOptions): Promise<GameSession> {
    const prediction = await PredictionEngine.create(opts.mapDef);
    return new GameSession(opts, prediction);
  }

  public async start(): Promise<void> {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('showcase') === '1') {
      void this.api
        .ensureGuestAuth()
        .then(() => this.lobby.refresh())
        .catch(() => undefined);
      await this.enterShowcaseMode();
    } else {
      await this.api.ensureGuestAuth();
      await this.lobby.refresh();
      if (qs.get('walk') === '1') {
        await this.enterLocalWalkMode();
      }
    }
    this.lastTime = performance.now();
    requestAnimationFrame(this.frame);
  }

  private snapToWalkable(map: MapDefinition, wx: number, wz: number): { x: number; z: number } {
    if (
      !this.cachedWalkNav ||
      this.cachedWalkNav.mapId !== map.id ||
      this.cachedWalkNav.blockCount !== map.blocks.length
    ) {
      this.cachedWalkNav = {
        mapId: map.id,
        blockCount: map.blocks.length,
        nav: rasterizeNavGrid(map, 0.75, true),
      };
    }
    const nav = this.cachedWalkNav.nav;
    const start = worldToGrid(wx, wz, nav);
    const inBounds = (c: number, r: number): boolean =>
      c >= 1 && c < nav.cols - 1 && r >= 1 && r < nav.rows - 1;
    if (inBounds(start.col, start.row) && nav.blocked[start.row * nav.cols + start.col] === 0) {
      return { x: wx, z: wz };
    }
    for (let rad = 1; rad <= 28; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const nc = start.col + dc;
          const nr = start.row + dr;
          if (inBounds(nc, nr) && nav.blocked[nr * nav.cols + nc] === 0) {
            return gridToWorld(nc, nr, nav);
          }
        }
      }
    }
    return { x: wx, z: wz };
  }

  private async enterLocalWalkMode(spawnAt?: { x: number; z: number }): Promise<void> {
    if (this.mode === 'SHOWCASE') {
      await this.exitShowcaseMode();
    }
    if (this.mode === 'RAID') {
      this.resetRaidSession();
      this.net.close();
    }
    this.hud.hideRaidHud();

    const layout = this.baseMap.layout;
    if (layout && !this.isLocalSandboxMap) {
      const fresh = generateOuterLayerMap({
        seed: layout.seed,
        corpTheme: layout.corpTheme,
        orientationDeg: layout.orientationDeg,
        skeletonStyle: layout.skeletonStyle,
        hasBulkhead: layout.bulkheadEdge !== null,
        hasRail: layout.arteries.some((a) => a.kind === 'FREIGHT_RAIL'),
      });
      if (
        this.baseMap.bounds.width !== fresh.bounds.width ||
        this.baseMap.blocks.length !== fresh.blocks.length
      ) {
        this.baseMap = fresh;
        this.isLocalSandboxMap = true;
        this.extractPads = fresh.zones.filter((z) => z.type === 'EXTRACTION_PAD');
        await this.swapSceneMap(fresh, true);
      }
    }

    this.devTools?.disableFreeCam();
    const fallbackSpawn = this.baseMap.zones.find((z) => z.type === 'SPAWN_AIRLOCK');
    const targetX = spawnAt ? spawnAt.x : (fallbackSpawn?.x ?? 0);
    const targetZ = spawnAt ? spawnAt.z : (fallbackSpawn?.z ?? 0);
    const safe = this.snapToWalkable(this.baseMap, targetX, targetZ);
    this.prediction.resetPosition(safe.x, safe.z);

    this.mode = 'LOCAL_WALK';
    this.showcaseFullBright = true;
    this.lobby.hide();
  }

  private async exitLocalWalkMode(showLobby: boolean): Promise<void> {
    if (this.mode !== 'LOCAL_WALK') return;
    this.devTools?.disableFreeCam();
    this.mode = 'LOBBY';
    this.input.reset();
    if (showLobby) {
      this.lobby.show();
      void this.lobby.refresh();
    }
  }

  private toggleShowcaseFov(): void {
    this.showcaseFullBright = !this.showcaseFullBright;
    this.updateShowcaseMeta();
  }

  private updateShowcaseMeta(): void {
    this.showcaseOverlay.updateMeta(this.showcaseFullBright);
  }

  private async swapSceneMap(nextMap: MapDefinition, isLocalSandbox = this.isLocalSandboxMap): Promise<void> {
    this.pipeline.scene.remove(this.mapRenderer.group, this.aimIndicator.group);
    this.mapRenderer.dispose();
    this.aimIndicator.dispose();
    this.visibility.maskTexture.dispose();
    this.prediction.dispose();
    this.entityRenderer.clearRemoteEntities();
    this.vfx.clear();
    this.vfx.setMap(nextMap);

    this.visibility = new VisibilitySystem(nextMap);
    this.sharedUniforms.uFovMaskTex.value = this.visibility.maskTexture;
    this.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
    this.mapRenderer = new MapRenderer(nextMap, this.sharedUniforms, this.assetLoader);
    this.aimIndicator = new AimIndicator(nextMap);
    this.pipeline.scene.add(this.mapRenderer.group, this.aimIndicator.group);
    this.prediction = await PredictionEngine.create(nextMap);
    this.hud.setMap(nextMap);
    this.devTools?.setMap(nextMap, isLocalSandbox);
  }

  private async enterShowcaseMode(): Promise<void> {
    if (this.mode === 'SHOWCASE' || this.mode === 'RAID') return;
    this.showcaseData = createShowcaseSceneData();
    await this.swapSceneMap(this.showcaseData.map);
    const spawn = this.showcaseData.map.zones.find((z) => z.type === 'SPAWN_AIRLOCK');
    this.prediction.resetPosition(spawn?.x ?? 0, spawn?.z ?? -385);
    this.pipeline.camCtrl.yaw = 0;

    this.mode = 'SHOWCASE';
    this.showcaseFullBright = true;
    this.lobby.hide();
    this.showcaseOverlay.show(this.showcaseData, this.showcaseFullBright);
  }

  private async exitShowcaseMode(): Promise<void> {
    if (this.mode !== 'SHOWCASE') return;
    this.devTools?.disableFreeCam();
    this.mode = 'LOBBY';
    this.showcaseData = null;
    this.showcaseOverlay.hide();
    this.input.reset();
    await this.swapSceneMap(this.baseMap);
    this.lobby.show();
    void this.lobby.refresh();
  }

  private resetRaidSession(): void {
    this.devTools?.disableFreeCam();
    this.input.reset();
    this.net.latched.firingHeld = false;
    this.latestSnap = null;
    this.currentInv = null;
    this.entityRenderer.clearRemoteEntities();
    this.vfx.clear();
  }

  private bindNetEvents(): void {
    const { camCtrl } = this.pipeline;

    this.net.onJoinAck = () => {
      this.needInitialSnapReset = true;
    };

    this.net.onDisconnect = () => {
      if (this.mode !== 'RAID') return;
      this.mode = 'LOBBY';
      this.resetRaidSession();
      this.hud.showPostRaid(
        'CONNECTION LOST',
        'Disconnected from Sector 09 server. Return to Stash Hub to redeploy or reconnect.'
      );
    };

    this.net.onInventorySync = (inv) => {
      this.currentInv = inv;
      this.hud.updateInventorySync(inv);
    };

    this.net.onContainerSync = (cont) => {
      this.hud.updateContainerSync(cont);
    };

    this.net.onSnapshot = (snap) => {
      this.latestSnap = snap;
      if (this.needInitialSnapReset) {
        this.needInitialSnapReset = false;
        if (snap.doorBits && this.baseMap.doors) {
          this.prediction.syncDoorStates(decodeDoorBits(snap.doorBits, this.baseMap.doors));
        }
        this.prediction.resetPosition(snap.self.x, snap.self.z, snap.self.floor ?? 0);
        const orientDeg = this.baseMap.layout?.orientationDeg ?? 0;
        camCtrl.yaw = (orientDeg * Math.PI) / 180;
      } else {
        this.prediction.reconcile(snap);
      }
      this.applyActiveDoorStates(this.prediction.getDoorStates());

      this.vfx.spawnCombatEvents(snap.combatEvents, (x, z, weaponId) => {
        this.audio.playCoverImpact(x, z, weaponId);
      });
      let localRecoilApplied = false;
      let hitConfirmShield = false;
      let hitConfirmHp = false;
      for (const ev of snap.combatEvents) {
        if (
          !localRecoilApplied &&
          ev.kind === 'TRACER' &&
          ev.sourceId === this.net.selfEntityId &&
          ev.toX !== undefined &&
          ev.toZ !== undefined &&
          ev.weaponId !== 'mono_blade'
        ) {
          localRecoilApplied = true;
          const mag =
            ev.weaponId === 'breacher_shotgun'
              ? 0.18
              : ev.weaponId === 'helios_rail'
                ? 0.15
                : ev.weaponId === 'kestrel_ar'
                  ? 0.11
                  : 0.08;
          camCtrl.addRecoilKick(ev.toX - ev.fromX, ev.toZ - ev.fromZ, mag);
        } else if (ev.kind === 'HIT_CONFIRM') {
          if (ev.isShieldHit) hitConfirmShield = true;
          else hitConfirmHp = true;
        } else if (ev.kind === 'DAMAGE_TAKEN') {
          this.hud.triggerDamageFlash();
          this.audio.playDamageTaken(Boolean(ev.isShieldHit));
          camCtrl.addDamageJolt(ev.isShieldHit ? 0.11 : 0.17);
        }
      }
      if (hitConfirmShield) this.audio.playHitConfirm(true);
      if (hitConfirmHp) this.audio.playHitConfirm(false);
      for (const sev of snap.soundEvents) {
        this.audio.playSoundEvent(sev);
      }
      this.vfx.syncIntelPings(snap.intelPings, snap.serverTime);
    };

    this.net.onRaidEvent = (ev) => {
      if (ev.event === 'VAULT_RESTOCKED') {
        this.hud.showToast('R&D VAULTS RESTOCKED');
        return;
      }
      if (ev.event === 'SECTOR_RESET_WARNING') {
        this.hud.showToast(`BLACKOUT SURGE IN ${ev.secondsUntilPurge ?? 60}s`);
        return;
      }

      this.mode = 'LOBBY';
      this.resetRaidSession();
      this.net.close();
      if (ev.event === 'EXTRACT_SUCCESS') {
        const ovText =
          (ev.overflowCount ?? 0) > 0
            ? ` (${ev.overflowCount} item(s) placed in Extraction Overflow)`
            : '';
        this.hud.showPostRaid(
          'EXTRACTION COMPLETE',
          `Banked ${ev.creditsExtracted ?? 0} Credits and ${ev.itemsExtractedCount ?? 0} item(s).${ovText}`
        );
      } else if (ev.event === 'PLAYER_DIED') {
        this.hud.showPostRaid(
          'SIGNAL TERMINATED',
          `Eliminated by ${ev.killerName ?? 'Hostile Threat'}. Neural Cache contents preserved.`
        );
      }
    };
  }

  private updateRaidFrame(dtMs: number, dtSec: number, now: number, snap: ServerSnapshotPacket): void {
    const { camCtrl } = this.pipeline;
    const freeCam = this.devTools?.freeCamActive ?? false;
    let moveX = 0;
    let moveZ = 0;
    let cursor = { x: 0, z: 0 };

    const activeFloor = this.prediction.getFloor();
    const elevY = floorToElevationY(activeFloor);
    this.visibility.setActiveFloor(activeFloor);
    this.vfx.setActiveFloor(activeFloor);
    this.pipeline.camCtrl.setAimElevationY(elevY);

    if (!freeCam) {
      this.input.applyCameraRotation(dtSec);
      ({ moveX, moveZ } = this.input.getMovementVector());

      const playerPos = this.prediction.getInterpolatedPosition();
      cursor = this.input.getAimCursor();
      this.lastAimYaw = dirToYaw(cursor.x - playerPos.x, cursor.z - playerPos.z);
    }

    this.prediction.advanceFrame(dtMs, moveX, moveZ, (mx, mz) =>
      this.net.sendInput(mx, mz, this.lastAimYaw)
    );

    const updatedPos = this.prediction.getInterpolatedPosition();
    const sandeActive = snap.self.statusEffects.includes('SANDEVISTAN');
    const spawnProtect = snap.self.statusEffects.includes('SPAWN_PROTECT');

    let focusX = updatedPos.x;
    let focusZ = updatedPos.z;
    let renderCursor = cursor;

    if (freeCam && this.devTools) {
      const fc = this.devTools.updateFreeCam(dtSec, this.input.getHeldKeys());
      focusX = fc.x;
      focusZ = fc.z;
      this.pipeline.updateShadowFocus(focusX, focusZ, 0);
      this.audio.updateListener(focusX, focusZ, camCtrl.yaw);
      this.visibility.setFullBright();
      this.sharedUniforms.uFovHalfSize.value = -1;
      this.sharedUniforms.uFovCenter.value.set(focusX, focusZ);
    } else {
      camCtrl.update(dtSec, updatedPos.x, updatedPos.z, cursor.x, cursor.z, elevY);
      this.pipeline.updateShadowFocus(updatedPos.x, updatedPos.z, elevY);
      renderCursor = this.input.getAimCursor();
      this.lastAimYaw = dirToYaw(renderCursor.x - updatedPos.x, renderCursor.z - updatedPos.z);
      this.audio.updateListener(updatedPos.x, updatedPos.z, camCtrl.yaw);

      const hasWideLens = this.currentInv?.loadout.implants.optics?.itemId === 'wide_angle_lens';
      const fovDeg = DEFAULT_FOV_DEG + (hasWideLens ? 25 : 0);
      this.visibility.update(updatedPos.x, updatedPos.z, this.lastAimYaw, fovDeg, DEFAULT_FOV_RANGE_M);
      this.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
      this.sharedUniforms.uFovCenter.value.set(updatedPos.x, updatedPos.z);
    }

    this.sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
    this.sharedUniforms.uPlayerPos.value.set(updatedPos.x, elevY + 1.0, updatedPos.z);

    this.entityRenderer.updateLocal(
      updatedPos.x,
      updatedPos.z,
      this.lastAimYaw,
      spawnProtect,
      sandeActive,
      elevY
    );
    if (sandeActive) {
      this.vfx.spawnSandevistanGhost(dtSec, updatedPos.x, updatedPos.z, this.lastAimYaw);
    }

    const { entities } = this.net.getInterpolatedEntities();
    this.entityRenderer.updateRemoteEntities(
      entities,
      (ex, ez) => freeCam || this.visibility.isPointInVisualFov(ex, ez),
      now * 0.001
    );

    if (this.hud.containerOpen && this.hud.openContainerId) {
      const openEnt = entities.find((e) => e.id === this.hud.openContainerId);
      if (!openEnt || Math.hypot(openEnt.x - updatedPos.x, openEnt.z - updatedPos.z) > 4.0) {
        this.hud.closeContainer();
      }
    }

    const nearDoor = this.prediction.findNearestInteractableDoor(updatedPos.x, updatedPos.z, 2.65);
    const doorStates = this.prediction.getDoorStates();
    const activeDoors = this.baseMap.doors ?? [];
    const nearDoorIdx = nearDoor ? activeDoors.findIndex((d) => d.id === nearDoor.id) : -1;
    const nearDoorOpen = nearDoorIdx >= 0 ? doorStates[nearDoorIdx] : false;
    const doorDist = nearDoor ? Math.hypot(nearDoor.x - updatedPos.x, nearDoor.z - updatedPos.z) : Infinity;

    const nearCont = entities.find(
      (e) =>
        e.kind === 'LOOT_CONTAINER' &&
        Math.hypot(e.x - updatedPos.x, e.z - updatedPos.z) <= 3.5
    );
    const contDist = nearCont ? Math.hypot(nearCont.x - updatedPos.x, nearCont.z - updatedPos.z) : Infinity;
    const nearLoot = entities.find(
      (e) => e.kind === 'LOOT' && Math.hypot(e.x - updatedPos.x, e.z - updatedPos.z) <= 2.8
    );
    const lootDist = nearLoot ? Math.hypot(nearLoot.x - updatedPos.x, nearLoot.z - updatedPos.z) : Infinity;

    const activeTransit = this.prediction.findActiveTransitAt(updatedPos.x, updatedPos.z);
    const transitPrompt = activeTransit ? this.formatTransitPrompt(activeTransit, activeFloor) : null;

    let promptText: string | null = null;
    if (transitPrompt) {
      promptText = transitPrompt;
    } else if (nearDoor && doorDist <= Math.min(contDist, lootDist)) {
      const label = nearDoor.kind === 'CARGO_DOOR' ? 'CARGO DOOR' : 'BLAST DOOR';
      promptText = `[F] ${nearDoorOpen ? 'CLOSE' : 'OPEN'} ${label}`;
    } else if (nearCont) {
      promptText =
        nearCont.itemId === 'VAULT' ? '[F] INSPECT R&D VAULT' : '[F] INSPECT DEATH BOX';
    } else if (nearLoot) {
      promptText = '[F] PICK UP LOOT';
    } else if (nearDoor) {
      const label = nearDoor.kind === 'CARGO_DOOR' ? 'CARGO DOOR' : 'BLAST DOOR';
      promptText = `[F] ${nearDoorOpen ? 'CLOSE' : 'OPEN'} ${label}`;
    }

    this.mapRenderer.updateExtractionZones(snap.extractionZones, now * 0.001);
    this.updateScenePostEffects(dtSec, focusX, focusZ, freeCam, updatedPos, renderCursor, activeFloor);

    let targetExtract = this.extractPads[0] ?? null;
    if (this.extractPads.length > 1) {
      const activeZone = snap.extractionZones.find((ez) => ez.beaconActive);
      if (activeZone) {
        const matched = this.extractPads.find((p) => p.id === activeZone.zoneId);
        if (matched) targetExtract = matched;
      } else {
        let bestDistSq = Infinity;
        for (const pad of this.extractPads) {
          const dx = pad.x - updatedPos.x;
          const dz = pad.z - updatedPos.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            targetExtract = pad;
          }
        }
      }
    }

    const padScreenPos = targetExtract
      ? camCtrl.projectToScreen(
          targetExtract.x,
          0.5,
          targetExtract.z,
          window.innerWidth,
          window.innerHeight
        )
      : null;
    this.hud.update(snap, this.fpsAvg, camCtrl.yaw, padScreenPos, promptText);
  }

  private updateShowcaseFrame(
    dtMs: number,
    dtSec: number,
    now: number,
    data: Pick<ShowcaseSceneData, 'map' | 'sampleEntities' | 'labels'>
  ): void {
    const { camCtrl } = this.pipeline;
    const freeCam = this.devTools?.freeCamActive ?? false;
    let moveX = 0;
    let moveZ = 0;
    let cursor = { x: 0, z: 0 };

    // Step local elevator / stairwell transit timer in offline LOCAL_WALK & SHOWCASE modes
    if (this.localTransit) {
      const curPos = this.prediction.getInterpolatedPosition();
      const inside = this.prediction.findActiveTransitAt(curPos.x, curPos.z, 0.4);
      if (!inside || inside.id !== this.localTransit.shaftId) {
        this.localTransit = null;
      } else {
        this.localTransit.remainingMs -= dtMs;
        if (this.localTransit.remainingMs <= 0) {
          const dest = this.localTransit.targetFloor;
          this.localTransit = null;
          this.prediction.setFloor(dest, curPos.x, curPos.z);
          this.audio.unlock();
          this.audio.playSoundEvent({ x: curPos.x, z: curPos.z, floor: dest, type: 'FLOOR_TRANSIT' });
        }
      }
    }

    const activeFloor = this.prediction.getFloor();
    const elevY = floorToElevationY(activeFloor);
    this.visibility.setActiveFloor(activeFloor);
    this.vfx.setActiveFloor(activeFloor);
    this.pipeline.camCtrl.setAimElevationY(elevY);

    if (!freeCam) {
      this.input.applyCameraRotation(dtSec);
      ({ moveX, moveZ } = this.input.getMovementVector());

      const playerPos = this.prediction.getInterpolatedPosition();
      cursor = this.input.getAimCursor();
      this.lastAimYaw = dirToYaw(cursor.x - playerPos.x, cursor.z - playerPos.z);
    }
    this.prediction.advanceFrame(dtMs, moveX, moveZ, () => 0);

    const updatedPos = this.prediction.getInterpolatedPosition();
    let focusX = updatedPos.x;
    let focusZ = updatedPos.z;
    let renderCursor = cursor;

    if (freeCam && this.devTools) {
      const fc = this.devTools.updateFreeCam(dtSec, this.input.getHeldKeys());
      focusX = fc.x;
      focusZ = fc.z;
      this.pipeline.updateShadowFocus(focusX, focusZ, 0);
      this.visibility.setFullBright();
      this.sharedUniforms.uFovHalfSize.value = -1;
      this.sharedUniforms.uFovCenter.value.set(focusX, focusZ);
    } else {
      camCtrl.update(dtSec, updatedPos.x, updatedPos.z, cursor.x, cursor.z, elevY);
      this.pipeline.updateShadowFocus(updatedPos.x, updatedPos.z, elevY);
      renderCursor = this.input.getAimCursor();
      this.lastAimYaw = dirToYaw(renderCursor.x - updatedPos.x, renderCursor.z - updatedPos.z);

      if (this.showcaseFullBright) {
        this.visibility.setFullBright();
        this.sharedUniforms.uFovHalfSize.value = -1;
      } else {
        this.visibility.update(updatedPos.x, updatedPos.z, this.lastAimYaw, DEFAULT_FOV_DEG, DEFAULT_FOV_RANGE_M);
        this.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
      }
      this.sharedUniforms.uFovCenter.value.set(updatedPos.x, updatedPos.z);
    }

    this.sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
    this.sharedUniforms.uPlayerPos.value.set(updatedPos.x, elevY + 1.0, updatedPos.z);

    this.entityRenderer.updateLocal(updatedPos.x, updatedPos.z, this.lastAimYaw, false, false, elevY);
    this.entityRenderer.updateRemoteEntities(
      data.sampleEntities.filter((e) => (e.floor ?? 0) === activeFloor),
      (ex, ez) => freeCam || this.showcaseFullBright || this.visibility.isPointInVisualFov(ex, ez),
      now * 0.001
    );
    this.mapRenderer.updateExtractionZones([], now * 0.001);
    this.updateScenePostEffects(dtSec, focusX, focusZ, freeCam, updatedPos, renderCursor, activeFloor);

    if (this.mode === 'SHOWCASE') {
      this.showcaseOverlay.projectLabels(camCtrl);
    }
  }

  private updateScenePostEffects(
    dtSec: number,
    focusX: number,
    focusZ: number,
    freeCam: boolean,
    playerPos: { x: number; z: number },
    cursor: { x: number; z: number },
    activeFloor = 0
  ): void {
    const { camCtrl } = this.pipeline;
    this.mapRenderer.updateAtmosphere(dtSec, focusX, focusZ);
    if (freeCam) {
      this.mapRenderer.updateCutaway(dtSec, camCtrl.camera.position, this.sharedUniforms.uPlayerPos.value);
    } else {
      this.cursorVec.set(cursor.x, floorToElevationY(activeFloor) + AIM_PLANE_Y, cursor.z);
      this.mapRenderer.updateCutaway(
        dtSec,
        camCtrl.camera.position,
        this.sharedUniforms.uPlayerPos.value,
        this.cursorVec,
        (x1, z1, x2, z2) => this.visibility.hasWallLOS(x1, z1, x2, z2),
        activeFloor
      );
      this.aimIndicator.update(playerPos.x, playerPos.z, this.lastAimYaw, cursor.x, cursor.z, activeFloor);
    }
  }

  private resolveTransitOptions(
    shaft: EnterableTransitShaft,
    currentFloor: number
  ): { primary: number | null; secondary: number | null } {
    const others = shaft.floors.filter((f) => f !== currentFloor);
    if (others.length === 0) return { primary: null, secondary: null };
    if (shaft.kind === 'ELEVATOR') {
      const top = Math.max(...shaft.floors);
      const primary = currentFloor !== top ? top : shaft.floors[0];
      const secondary = others.find((f) => f !== primary) ?? null;
      return { primary, secondary };
    }
    return { primary: others[0], secondary: others[1] ?? null };
  }

  private formatTransitPrompt(shaft: EnterableTransitShaft, currentFloor: number): string | null {
    const { primary, secondary } = this.resolveTransitOptions(shaft, currentFloor);
    if (primary === null) return null;
    const prefix = shaft.kind === 'ELEVATOR' ? 'EXPRESS LIFT' : 'STAIRS';
    const main = `[F] ${prefix} → ${formatFloorLabel(primary)}`;
    if (secondary === null) return main;
    const subPrefix = shaft.kind === 'ELEVATOR' ? 'LIFT' : 'STAIRS';
    return `${main} • [G] ${subPrefix} → ${formatFloorLabel(secondary)}`;
  }

  private applyActiveDoorStates(openStates: readonly boolean[]): void {
    this.mapRenderer.syncDoorStates(openStates);
    this.visibility.syncDoorStates(openStates);
    this.aimIndicator.syncDoorStates(openStates);
    this.vfx.syncDoorStates(openStates);
    this.devTools?.syncDoorStates(openStates);
  }

  private handleDoorOrTransitKey(secondary: boolean): boolean {
    const pos = this.prediction.getInterpolatedPosition();
    const curFloor = this.prediction.getFloor();

    // 1. Physical walk-in Elevator Cab / Stairwell Landing transit check
    const activeTransit = this.prediction.findActiveTransitAt(pos.x, pos.z);
    if (activeTransit) {
      const { primary, secondary: secFloor } = this.resolveTransitOptions(activeTransit, curFloor);
      const chosenFloor = secondary ? secFloor : primary;
      if (chosenFloor !== null) {
        if (this.mode === 'RAID') {
          this.net.sendAction({
            type: 'ACTION',
            action: 'USE_TRANSIT',
            targetEntityId: activeTransit.id,
            toSlot: chosenFloor,
          });
          return true;
        }
        if (this.mode === 'LOCAL_WALK' || this.mode === 'SHOWCASE') {
          this.localTransit = {
            shaftId: activeTransit.id,
            targetFloor: chosenFloor,
            remainingMs: 1200,
          };
          this.audio.unlock();
          this.audio.playSoundEvent({
            x: activeTransit.x,
            z: activeTransit.z,
            floor: curFloor,
            type: 'FLOOR_TRANSIT',
          });
          return true;
        }
      }
      if (secondary) return false;
    }

    if (secondary) return false;

    // 2. Interactive sliding door toggle check on active floor
    const nearDoor = this.prediction.findNearestInteractableDoor(pos.x, pos.z, 2.65);
    if (!nearDoor) return false;

    if (this.mode === 'RAID') {
      const doorDist = Math.hypot(nearDoor.x - pos.x, nearDoor.z - pos.z);
      const { entities } = this.net.getInterpolatedEntities();
      const closerNonDoor = entities.some(
        (e) =>
          (e.kind === 'LOOT_CONTAINER' || e.kind === 'LOOT') &&
          Math.hypot(e.x - pos.x, e.z - pos.z) < doorDist - 0.15
      );
      if (closerNonDoor) return false;
      this.net.sendAction({
        type: 'ACTION',
        action: 'TOGGLE_DOOR',
        targetEntityId: nearDoor.id,
      });
      return true;
    }

    if (this.mode === 'LOCAL_WALK' || this.mode === 'SHOWCASE') {
      const toggled = this.prediction.toggleLocalDoor(nearDoor.id);
      if (toggled) {
        this.applyActiveDoorStates(this.prediction.getDoorStates());
        this.audio.unlock();
        this.audio.playSoundEvent({
          x: toggled.x,
          z: toggled.z,
          floor: toggled.floor,
          type: 'DOOR_TOGGLE',
        });
      }
      return true;
    }
    return false;
  }

  private updateLobbyFrame(dtSec: number, now: number): void {
    const { camCtrl } = this.pipeline;
    if (this.devTools?.freeCamActive) {
      const fc = this.devTools.updateFreeCam(dtSec, this.input.getHeldKeys());
      this.pipeline.updateShadowFocus(fc.x, fc.z);
      this.visibility.setFullBright();
      this.sharedUniforms.uFovHalfSize.value = -1;
      this.sharedUniforms.uFovCenter.value.set(fc.x, fc.z);
      this.sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
      this.sharedUniforms.uPlayerPos.value.set(fc.x, 1.0, fc.z);
      this.mapRenderer.updateCutaway(dtSec, camCtrl.camera.position, this.sharedUniforms.uPlayerPos.value);
      this.mapRenderer.updateExtractionZones([], now * 0.001);
      this.mapRenderer.updateAtmosphere(dtSec, fc.x, fc.z);
      return;
    }
    camCtrl.rotateYaw(0.18 * dtSec);
    camCtrl.update(dtSec, 0, 0, 0, 0);
    this.pipeline.updateShadowFocus(0, 0);
    if (this.showcaseFullBright && this.devTools) {
      this.visibility.setFullBright();
      this.sharedUniforms.uFovHalfSize.value = -1;
    } else {
      this.visibility.update(0, 0, now * 0.0004, DEFAULT_FOV_DEG, DEFAULT_FOV_RANGE_M);
      this.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
    }
    this.sharedUniforms.uFovCenter.value.set(0, 0);
    this.sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
    this.sharedUniforms.uPlayerPos.value.set(0, 1.0, 0);
    this.mapRenderer.updateCutaway(dtSec, camCtrl.camera.position, this.sharedUniforms.uPlayerPos.value);
    this.mapRenderer.updateExtractionZones([], now * 0.001);
    this.mapRenderer.updateAtmosphere(dtSec, 0, 0);
  }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const dtMs = Math.min(100, now - this.lastTime);
    const dtSec = dtMs / 1000;
    this.lastTime = now;

    if (dtSec > 0) {
      this.fpsAvg = this.fpsAvg * 0.92 + (1 / dtSec) * 0.08;
    }

    if (this.mode === 'RAID' && this.latestSnap) {
      this.updateRaidFrame(dtMs, dtSec, now, this.latestSnap);
    } else if (this.mode === 'SHOWCASE' && this.showcaseData) {
      this.updateShowcaseFrame(dtMs, dtSec, now, this.showcaseData);
    } else if (this.mode === 'LOCAL_WALK') {
      this.updateShowcaseFrame(dtMs, dtSec, now, {
        map: this.baseMap,
        sampleEntities: [],
        labels: [],
      });
    } else {
      this.updateLobbyFrame(dtSec, now);
    }

    if (this.devTools) {
      const hasActivePlayer =
        (this.mode === 'RAID' && this.latestSnap !== null) ||
        (this.mode === 'SHOWCASE' && this.showcaseData !== null) ||
        this.mode === 'LOCAL_WALK';
      this.devTools.updateHud(now, {
        fps: this.fpsAvg,
        tick: this.mode === 'RAID' && this.latestSnap ? this.latestSnap.tick : null,
        playerPos: hasActivePlayer ? this.prediction.getInterpolatedPosition() : null,
        playerFloor: hasActivePlayer ? this.prediction.getFloor() : 0,
        cameraPos: this.pipeline.camCtrl.getAnchor(),
        cameraHeight: this.pipeline.camCtrl.camera.position.y,
      });
    }

    this.vfx.update(dtSec);
    this.pipeline.render();
  };
}
