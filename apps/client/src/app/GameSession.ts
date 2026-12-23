import * as THREE from 'three';
import {
  CORP_THEMES,
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  ElevatorSimulation,
  OUTER_LAYER_MAP_SIZE_M,
  PLAYER_RADIUS_M,
  buildElevatorDirectory,
  decodeDoorBits,
  dirToYaw,
  evaluateStairwellMotion,
  findBuildingAtPoint,
  findElevatorCabAt,
  findElevatorCallZoneAt,
  findNearbyBlockedStairFlight,
  floorToElevationY,
  formatFloorLabel,
  generateOuterLayerMap,
  rasterizeNavGrid,
  resolveTransitOptions,
  snapPointToWalkable,
  type ElevatorSnapshot,
  type ElevatorTransitionCallbacks,
  type EnterableTransitShaft,
  type InventorySyncPacket,
  type MapDefinition,
  type MapDoor,
  type MapZone,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { SpatialAudio } from '../audio/SpatialAudio.js';
import { DevTools, type DevRegenerateOptions } from '../dev/DevTools.js';
import { installNeonDebugBridge } from '../dev/DebugBridge.js';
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
import { FloorTransitUI } from '../ui/FloorTransitUI.js';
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
  private readonly floorUI: FloorTransitUI;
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
  private localElevatorSim: ElevatorSimulation;
  private localRidingElevatorId: string | null = null;
  private readonly localElevatorCallbacks: ElevatorTransitionCallbacks;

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

    this.floorUI = new FloorTransitUI(this.appEl, (shaftId, targetFloor) => {
      this.dispatchElevatorFloor(shaftId, targetFloor);
    });

    this.localElevatorSim = new ElevatorSimulation(this.prediction.getTransits());
    this.localElevatorCallbacks = {
      onDoorsClosing: (shaft, state) => {
        const curFloor = this.prediction.getFloor();
        if (curFloor === state.fromFloor) {
          const curPos = this.prediction.getInterpolatedPosition();
          const nudge = this.localElevatorSim.resolveDoorwayNudge(
            shaft.id,
            curPos.x,
            curPos.z,
            PLAYER_RADIUS_M
          );
          if (nudge) {
            if (Math.hypot(nudge.x - curPos.x, nudge.z - curPos.z) > 1e-4) {
              this.prediction.setLocalPosition(nudge.x, nudge.z);
            }
            if (nudge.insideCab) {
              this.localRidingElevatorId = shaft.id;
            }
          }
        }
        this.prediction.syncElevators(this.localElevatorSim.getSnapshots());
        this.audio.unlock();
        this.audio.playSoundEvent({
          x: shaft.x,
          z: shaft.z,
          floor: state.fromFloor,
          type: 'FLOOR_TRANSIT',
        });
      },
      onArrived: (shaft, state) => {
        if (this.localRidingElevatorId === shaft.id) {
          const curPos = this.prediction.getInterpolatedPosition();
          this.prediction.switchFloorSeamless(state.targetFloor, curPos.x, curPos.z);
        }
        this.audio.unlock();
        this.audio.playSoundEvent({
          x: shaft.x,
          z: shaft.z,
          floor: state.targetFloor,
          type: 'FLOOR_TRANSIT',
        });
      },
      onDoorsOpened: (shaft) => {
        if (this.localRidingElevatorId === shaft.id) {
          this.localRidingElevatorId = null;
        }
        this.prediction.syncElevators(this.localElevatorSim.getSnapshots());
      },
    };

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

    const regenerateMap = async (regenOpts: DevRegenerateOptions): Promise<void> => {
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
          corpTheme: regenOpts.corpTheme ?? curLayout?.corpTheme ?? CORP_THEMES[0],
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
    };

    const teleportLocalPlayer = async (wx: number, wz: number, floor?: number): Promise<void> => {
      if (this.mode !== 'LOCAL_WALK' && this.mode !== 'SHOWCASE') {
        await this.enterLocalWalkMode({ x: wx, z: wz });
      }
      this.devTools?.disableFreeCam();
      const targetFloor = floor ?? 0;
      if (targetFloor > 0) {
        this.prediction.setFloor(targetFloor, wx, wz);
        this.pipeline.camCtrl.snapTo(wx, wz, this.prediction.getElevationY());
      } else {
        const activeMap =
          this.mode === 'SHOWCASE' && this.showcaseData ? this.showcaseData.map : this.baseMap;
        const safe = this.snapToWalkable(activeMap, wx, wz);
        this.prediction.resetPosition(safe.x, safe.z, 0);
        this.pipeline.camCtrl.snapTo(safe.x, safe.z, 0);
      }
    };

    this.devTools = opts.enableDevTools
      ? new DevTools(
          this.appEl,
          this.pipeline.scene,
          this.pipeline.camCtrl,
          opts.mapDef,
          regenerateMap,
          {
            onToggleLocalWalk: async () => {
              if (this.mode === 'LOCAL_WALK') {
                await this.exitLocalWalkMode(true);
              } else {
                await this.enterLocalWalkMode();
              }
            },
            onTeleportPlayer: (wx, wz) => teleportLocalPlayer(wx, wz, 0),
            onToggleFullBright: () => {
              this.toggleShowcaseFov();
              return this.showcaseFullBright;
            },
            isLocalWalkActive: () => this.mode === 'LOCAL_WALK',
            isFullBrightActive: () => this.showcaseFullBright,
          }
        )
      : null;

    if (opts.enableDevTools && this.devTools) {
      const devToolsRef = this.devTools;
      installNeonDebugBridge({
        getActiveMap: () =>
          this.mode === 'SHOWCASE' && this.showcaseData ? this.showcaseData.map : this.baseMap,
        getShowcaseLabels: () =>
          this.mode === 'SHOWCASE' && this.showcaseData
            ? this.showcaseData.labels.map((l) => ({
                text: l.text,
                assetId: l.assetId,
                x: l.x,
                y: l.y,
                z: l.z,
              }))
            : [],
        getTelemetryBase: () => {
          const map =
            this.mode === 'SHOWCASE' && this.showcaseData ? this.showcaseData.map : this.baseMap;
          const hasActivePlayer =
            (this.mode === 'RAID' && this.latestSnap !== null) ||
            (this.mode === 'SHOWCASE' && this.showcaseData !== null) ||
            this.mode === 'LOCAL_WALK';
          const pPos = hasActivePlayer ? this.prediction.getInterpolatedPosition() : null;
          const anchor = this.pipeline.camCtrl.getAnchor();
          const info = this.pipeline.renderer.info;
          return {
            mode: this.mode,
            fps: Math.round(this.fpsAvg * 10) / 10,
            tick: this.mode === 'RAID' && this.latestSnap ? this.latestSnap.tick : null,
            map: {
              id: map.id,
              seed: map.layout?.seed ?? null,
              corpTheme: map.layout?.corpTheme ?? null,
              skeletonStyle: map.layout?.skeletonStyle ?? null,
              bulkheadEdge: map.layout?.bulkheadEdge ?? null,
              blocks: map.blocks.length,
              enterables: map.enterableBuildings?.length ?? 0,
              doors: map.doors?.length ?? 0,
              transits: map.transits?.length ?? 0,
              lootSpawns: map.lootSpawns.length,
            },
            player: pPos
              ? {
                  x: Math.round(pPos.x * 100) / 100,
                  z: Math.round(pPos.z * 100) / 100,
                  floor: this.prediction.getFloor(),
                  elevationY: Math.round(this.prediction.getElevationY() * 100) / 100,
                }
              : null,
            camera: {
              x: Math.round(anchor.x * 100) / 100,
              z: Math.round(anchor.z * 100) / 100,
              y: Math.round(this.pipeline.camCtrl.camera.position.y * 100) / 100,
              yawDeg: Math.round((((this.pipeline.camCtrl.yaw * 180) / Math.PI) % 360 + 360) % 360),
              freeCam: devToolsRef.freeCamActive,
              devZoom: this.pipeline.camCtrl.devZoom,
            },
            flags: {
              localWalk: this.mode === 'LOCAL_WALK',
              fullBright: this.showcaseFullBright,
              hudVisible: devToolsRef.hudVisible,
              minimapVisible: devToolsRef.minimapVisible,
            },
            render: {
              drawCalls: this.pipeline.lastSceneRenderStats.calls,
              triangles: this.pipeline.lastSceneRenderStats.triangles,
              lines: this.pipeline.lastSceneRenderStats.lines,
              points: this.pipeline.lastSceneRenderStats.points,
              geometries: info.memory.geometries,
              textures: info.memory.textures,
            },
          };
        },
        regenerateMap,
        setCamera: (camOpts) => {
          if (camOpts.yawDeg !== undefined) {
            this.pipeline.camCtrl.yaw = (camOpts.yawDeg * Math.PI) / 180;
          }
          if (camOpts.freeCam === false) {
            devToolsRef.disableFreeCam();
            return;
          }
          if (camOpts.freeCam === true || camOpts.x !== undefined || camOpts.z !== undefined || camOpts.height !== undefined) {
            const cur = this.pipeline.camCtrl.getAnchor();
            devToolsRef.flyTo(camOpts.x ?? cur.x, camOpts.z ?? cur.z, camOpts.height);
          }
        },
        teleport: teleportLocalPlayer,
        setLocalWalk: async (enabled) => {
          if (enabled && this.mode !== 'LOCAL_WALK') {
            await this.enterLocalWalkMode();
          } else if (!enabled && this.mode === 'LOCAL_WALK') {
            await this.exitLocalWalkMode(true);
          }
        },
        setFullBright: (enabled) => {
          this.showcaseFullBright = enabled;
          this.updateShowcaseMeta();
        },
        setShowcase: async (enabled) => {
          if (enabled) {
            if (this.mode === 'LOCAL_WALK') await this.exitLocalWalkMode(false);
            await this.enterShowcaseMode();
          } else if (this.mode === 'SHOWCASE') {
            await this.exitShowcaseMode();
          }
        },
        setHudVisible: (visible) => devToolsRef.setHudVisible(visible),
        setMinimapVisible: (visible) => devToolsRef.setMinimapVisible(visible),
        toggleDoorNearPlayer: () => this.handleDoorOrTransitKey(false),
        setAllDoorsOpen: (open) => {
          const doors = this.prediction.getDoorStates();
          if (doors.length === 0) return 0;
          const next = new Array<boolean>(doors.length).fill(open);
          this.prediction.syncDoorStates(next);
          this.applyActiveDoorStates(this.prediction.getDoorStates());
          return next.length;
        },
      });
    }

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
      try {
        await this.api.ensureGuestAuth();
        await this.lobby.refresh();
      } catch (err) {
        if (!this.devTools) throw err;
        this.isLocalSandboxMap = true;
      }
      if (qs.get('walk') === '1') {
        await this.enterLocalWalkMode();
      }
      if (this.devTools) {
        const hudParam = qs.get('hud');
        if (hudParam === '0' || hudParam === 'false') {
          this.devTools.setHudVisible(false);
        }
        const brightParam = qs.get('bright');
        if (brightParam === '0' || brightParam === 'false') {
          this.showcaseFullBright = false;
        } else if (brightParam === '1' || brightParam === 'true') {
          this.showcaseFullBright = true;
        }
        const tpRaw = qs.get('tp')?.trim();
        if (tpRaw) {
          const parts = tpRaw.split(',').map((s) => Number(s.trim()));
          if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
            const fl = parts.length >= 3 && Number.isFinite(parts[2]) ? Math.round(parts[2]) : 0;
            await window.__neonDebug?.teleport(parts[0], parts[1], fl);
          }
        }
        const camRaw = qs.get('cam')?.trim();
        if (camRaw) {
          const parts = camRaw.split(',').map((s) => Number(s.trim()));
          if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
            this.lobby.hide();
            window.__neonDebug?.setCamera({
              x: parts[0],
              z: parts[1],
              height: parts.length >= 3 && Number.isFinite(parts[2]) ? parts[2] : undefined,
              yawDeg: parts.length >= 4 && Number.isFinite(parts[3]) ? parts[3] : undefined,
              freeCam: true,
            });
          }
        }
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
    return snapPointToWalkable(this.cachedWalkNav.nav, wx, wz, 28);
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
    this.localRidingElevatorId = null;
    this.floorUI.hide();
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
    this.localElevatorSim = new ElevatorSimulation(this.prediction.getTransits());
    this.localRidingElevatorId = null;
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
    this.localRidingElevatorId = null;
    this.floorUI.hide();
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
    this.localRidingElevatorId = null;
    this.floorUI.hide();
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

  private syncFrameVisuals(opts: {
    dtMs: number;
    dtSec: number;
    sendInput: (mx: number, mz: number) => number;
    updateAudioListener: boolean;
    fullBright: boolean;
    fovDeg: number;
    spawnProtect: boolean;
    sandeActive: boolean;
    overrideElevY?: number;
  }): {
    activeFloor: number;
    elevY: number;
    freeCam: boolean;
    updatedPos: { x: number; z: number };
    focusX: number;
    focusZ: number;
    renderCursor: { x: number; z: number };
  } {
    const { camCtrl } = this.pipeline;
    const freeCam = this.devTools?.freeCamActive ?? false;
    let moveX = 0;
    let moveZ = 0;
    let cursor = { x: 0, z: 0 };

    const preFloor = this.prediction.getFloor();
    const preElevY = opts.overrideElevY ?? this.prediction.getElevationY();
    camCtrl.setAimElevationY(preElevY);

    if (!freeCam) {
      this.input.applyCameraRotation(opts.dtSec);
      ({ moveX, moveZ } = this.input.getMovementVector());

      const playerPos = this.prediction.getInterpolatedPosition();
      cursor = this.input.getAimCursor();
      this.lastAimYaw = dirToYaw(cursor.x - playerPos.x, cursor.z - playerPos.z);
    }

    this.prediction.advanceFrame(opts.dtMs, moveX, moveZ, opts.sendInput);

    const activeFloor = this.prediction.getFloor();
    const elevY = opts.overrideElevY ?? this.prediction.getElevationY();
    this.visibility.setActiveFloor(activeFloor);
    this.vfx.setActiveFloor(activeFloor);
    camCtrl.setAimElevationY(elevY);

    const updatedPos = this.prediction.getInterpolatedPosition();
    let focusX = updatedPos.x;
    let focusZ = updatedPos.z;
    let renderCursor = cursor;

    if (freeCam && this.devTools) {
      const fc = this.devTools.updateFreeCam(opts.dtSec, this.input.getHeldKeys());
      focusX = fc.x;
      focusZ = fc.z;
      this.pipeline.updateShadowFocus(focusX, focusZ, 0);
      if (opts.updateAudioListener) {
        this.audio.updateListener(focusX, focusZ, camCtrl.yaw);
      }
      this.visibility.setFullBright();
      this.sharedUniforms.uFovHalfSize.value = -1;
      this.sharedUniforms.uFovCenter.value.set(focusX, focusZ);
    } else {
      camCtrl.update(opts.dtSec, updatedPos.x, updatedPos.z, cursor.x, cursor.z, elevY);
      this.pipeline.updateShadowFocus(updatedPos.x, updatedPos.z, elevY);
      renderCursor = this.input.getAimCursor();
      this.lastAimYaw = dirToYaw(renderCursor.x - updatedPos.x, renderCursor.z - updatedPos.z);
      if (opts.updateAudioListener) {
        this.audio.updateListener(updatedPos.x, updatedPos.z, camCtrl.yaw);
      }

      if (opts.fullBright) {
        this.visibility.setFullBright();
        this.sharedUniforms.uFovHalfSize.value = -1;
      } else {
        this.visibility.update(
          updatedPos.x,
          updatedPos.z,
          this.lastAimYaw,
          opts.fovDeg,
          DEFAULT_FOV_RANGE_M
        );
        this.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
      }
      this.sharedUniforms.uFovCenter.value.set(updatedPos.x, updatedPos.z);
    }

    if (activeFloor !== preFloor && !opts.overrideElevY) {
      this.visibility.setActiveFloor(activeFloor);
    }

    this.sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
    this.sharedUniforms.uPlayerPos.value.set(updatedPos.x, elevY + 1.0, updatedPos.z);
    this.entityRenderer.updateLocal(
      updatedPos.x,
      updatedPos.z,
      this.lastAimYaw,
      opts.spawnProtect,
      opts.sandeActive,
      elevY
    );

    return { activeFloor, elevY, freeCam, updatedPos, focusX, focusZ, renderCursor };
  }

  private formatDoorPrompt(door: MapDoor, isOpen: boolean): string {
    const label = door.kind === 'CARGO_DOOR' ? 'CARGO DOOR' : 'BLAST DOOR';
    return `[F] ${isOpen ? 'CLOSE' : 'OPEN'} ${label}`;
  }

  private updateRaidFrame(dtMs: number, dtSec: number, now: number, snap: ServerSnapshotPacket): void {
    const { camCtrl } = this.pipeline;
    const sandeActive = snap.self.statusEffects.includes('SANDEVISTAN');
    const spawnProtect = snap.self.statusEffects.includes('SPAWN_PROTECT');
    const hasWideLens = this.currentInv?.loadout.implants.optics?.itemId === 'wide_angle_lens';
    const elevators = snap.elevators ?? [];
    if (elevators.length > 0) {
      this.applyActiveElevators(elevators);
    }
    const ridingElevatorId = snap.self.ridingElevatorId ?? null;
    const ridingSnap = ridingElevatorId
      ? (elevators.find((e) => e.id === ridingElevatorId) ?? null)
      : null;

    const { activeFloor, elevY, freeCam, updatedPos, focusX, focusZ, renderCursor } =
      this.syncFrameVisuals({
        dtMs,
        dtSec,
        sendInput: (mx, mz) => this.net.sendInput(mx, mz, this.lastAimYaw),
        updateAudioListener: true,
        fullBright: false,
        fovDeg: DEFAULT_FOV_DEG + (hasWideLens ? 25 : 0),
        spawnProtect,
        sandeActive,
        overrideElevY: ridingSnap ? ridingSnap.y : undefined,
      });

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

    const transitUi = this.evaluateFloorTransitState(
      this.baseMap,
      updatedPos.x,
      updatedPos.z,
      activeFloor,
      elevY,
      elevators,
      ridingSnap
    );

    let promptText: string | null = null;
    if (transitUi.prompt) {
      promptText = transitUi.prompt.text;
    } else if (nearDoor && doorDist <= Math.min(contDist, lootDist)) {
      promptText = this.formatDoorPrompt(nearDoor, nearDoorOpen);
    } else if (nearCont) {
      promptText =
        nearCont.itemId === 'VAULT' ? '[F] INSPECT R&D VAULT' : '[F] INSPECT DEATH BOX';
    } else if (nearLoot) {
      promptText = '[F] PICK UP LOOT';
    } else if (nearDoor) {
      promptText = this.formatDoorPrompt(nearDoor, nearDoorOpen);
    }

    this.floorUI.update({
      visible: !freeCam,
      mode: 'RAID',
      floor: activeFloor,
      elevationY: elevY,
      building: transitUi.building,
      stairClimb: transitUi.stairClimb,
      ridingElevator: ridingSnap,
      elevatorPanel: transitUi.elevatorPanel,
    });

    this.mapRenderer.updateExtractionZones(snap.extractionZones, now * 0.001);
    this.updateScenePostEffects(
      dtSec,
      focusX,
      focusZ,
      freeCam,
      updatedPos,
      renderCursor,
      activeFloor,
      elevY,
      ridingElevatorId
    );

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

    this.localElevatorSim.step(dtSec, this.localElevatorCallbacks);
    const localElevators = this.localElevatorSim.getSnapshots();
    if (localElevators.length > 0) {
      this.prediction.syncElevators(localElevators);
      this.applyActiveElevators(localElevators);
    }
    const ridingSnap = this.localRidingElevatorId
      ? (localElevators.find((e) => e.id === this.localRidingElevatorId) ?? null)
      : null;

    const { activeFloor, elevY, freeCam, updatedPos, focusX, focusZ, renderCursor } =
      this.syncFrameVisuals({
        dtMs,
        dtSec,
        sendInput: () => 0,
        updateAudioListener: false,
        fullBright: this.showcaseFullBright,
        fovDeg: DEFAULT_FOV_DEG,
        spawnProtect: false,
        sandeActive: false,
        overrideElevY: ridingSnap ? ridingSnap.y : undefined,
      });

    const transitUi = this.evaluateFloorTransitState(
      data.map,
      updatedPos.x,
      updatedPos.z,
      activeFloor,
      elevY,
      localElevators,
      ridingSnap
    );

    let standalonePrompt = transitUi.prompt;
    if (!standalonePrompt) {
      const nearDoor = this.prediction.findNearestInteractableDoor(updatedPos.x, updatedPos.z, 2.65);
      if (nearDoor) {
        const doorStates = this.prediction.getDoorStates();
        const activeDoors = data.map.doors ?? [];
        const nearDoorIdx = activeDoors.findIndex((d) => d.id === nearDoor.id);
        const nearDoorOpen = nearDoorIdx >= 0 ? doorStates[nearDoorIdx] : false;
        standalonePrompt = {
          text: this.formatDoorPrompt(nearDoor, nearDoorOpen),
          kind: 'NORMAL',
        };
      }
    }

    this.floorUI.update({
      visible: !freeCam,
      mode: this.mode === 'SHOWCASE' ? 'SHOWCASE' : 'LOCAL_WALK',
      floor: activeFloor,
      elevationY: elevY,
      building: transitUi.building,
      stairClimb: transitUi.stairClimb,
      ridingElevator: ridingSnap,
      elevatorPanel: transitUi.elevatorPanel,
      standalonePrompt,
    });

    this.entityRenderer.updateRemoteEntities(
      data.sampleEntities.filter((e) => (e.floor ?? 0) === activeFloor),
      (ex, ez) => freeCam || this.showcaseFullBright || this.visibility.isPointInVisualFov(ex, ez),
      now * 0.001
    );
    this.mapRenderer.updateExtractionZones([], now * 0.001);
    this.updateScenePostEffects(
      dtSec,
      focusX,
      focusZ,
      freeCam,
      updatedPos,
      renderCursor,
      activeFloor,
      elevY,
      this.localRidingElevatorId
    );

    if (this.mode === 'SHOWCASE') {
      this.showcaseOverlay.projectLabels(camCtrl);
    }
  }

  private evaluateFloorTransitState(
    map: MapDefinition,
    px: number,
    pz: number,
    activeFloor: number,
    elevY: number,
    elevators: readonly ElevatorSnapshot[],
    ridingSnap: ElevatorSnapshot | null
  ): {
    building: ReturnType<typeof findBuildingAtPoint>;
    stairClimb: { fromFloor: number; toFloor: number; t: number } | null;
    elevatorPanel: {
      shaftId: string;
      state: ElevatorSnapshot;
      entries: ReturnType<typeof buildElevatorDirectory>;
    } | null;
    prompt: { text: string; kind: 'NORMAL' | 'BLOCKED' } | null;
  } {
    const transits = this.prediction.getTransits();
    const building = findBuildingAtPoint(map, px, pz, activeFloor);
    const stairEval = !ridingSnap ? evaluateStairwellMotion(transits, px, pz, activeFloor) : null;
    const stairClimb =
      stairEval?.shaft.stairSpec && stairEval.insideRamp
        ? {
            fromFloor: stairEval.shaft.stairSpec.fromFloor,
            toFloor: stairEval.shaft.stairSpec.toFloor,
            t: stairEval.t,
          }
        : null;

    const hasSkybridgeOnFloor = (bldgId: string, fl: number): boolean =>
      Boolean(
        map.layout?.skybridges?.some(
          (sb) =>
            sb.walkable &&
            sb.floor === fl &&
            (sb.fromBuildingId === bldgId || sb.toBuildingId === bldgId)
        )
      );

    // 1. Inside an elevator cab (or actively riding one) -> show interactive Elevator Directory Panel
    let panelShaft: EnterableTransitShaft | null = null;
    let panelState: ElevatorSnapshot | null = null;
    if (ridingSnap) {
      panelShaft = transits.find((t) => t.id === ridingSnap.id) ?? null;
      panelState = ridingSnap;
    } else {
      const cabShaft = findElevatorCabAt(transits, px, pz, activeFloor);
      if (cabShaft) {
        const st = elevators.find((e) => e.id === cabShaft.id) ?? null;
        if (st && st.currentFloor === activeFloor) {
          panelShaft = cabShaft;
          panelState = st;
        }
      }
    }

    const elevatorPanel =
      panelShaft && panelState
        ? {
            shaftId: panelShaft.id,
            state: panelState,
            entries: buildElevatorDirectory(panelShaft, panelState.currentFloor, (fl) =>
              hasSkybridgeOnFloor(panelShaft!.buildingId, fl)
            ),
          }
        : null;

    // 2. Context / blocking prompt (Elevator Call outside closed doors OR Blocked 2F+ stair shutter)
    let prompt: { text: string; kind: 'NORMAL' | 'BLOCKED' } | null = null;
    if (panelShaft && panelState && panelState.phase === 'IDLE_OPEN') {
      const { primary, secondary } = resolveTransitOptions(panelShaft, activeFloor);
      if (primary !== null) {
        const secTxt = secondary !== null ? ` • [G] ${formatFloorLabel(secondary)}` : '';
        prompt = {
          text: `[F] RIDE LIFT → ${formatFloorLabel(primary)}${secTxt} (OR CLICK DIRECTORY)`,
          kind: 'NORMAL',
        };
      }
    } else if (!ridingSnap) {
      const callShaft = findElevatorCallZoneAt(transits, px, pz, activeFloor, 2.2);
      if (callShaft) {
        const st = elevators.find((e) => e.id === callShaft.id);
        if (st && !(st.phase === 'IDLE_OPEN' && st.currentFloor === activeFloor)) {
          if (st.phase !== 'IDLE_OPEN' && st.targetFloor === activeFloor) {
            const arrow = st.targetFloor > st.fromFloor ? '▲' : '▼';
            prompt = {
              text: `EXPRESS LIFT INCOMING (${arrow} ${formatFloorLabel(st.currentFloor)} → ${formatFloorLabel(activeFloor)})...`,
              kind: 'NORMAL',
            };
          } else if (st.phase !== 'IDLE_OPEN') {
            prompt = {
              text:
                st.queuedFloor === activeFloor
                  ? `LIFT CALL QUEUED (CURRENTLY → ${formatFloorLabel(st.targetFloor)})`
                  : `[F] CALL EXPRESS LIFT (BUSY → ${formatFloorLabel(st.targetFloor)})`,
              kind: 'NORMAL',
            };
          } else {
            prompt = {
              text: `[F] CALL EXPRESS LIFT (CAB AT ${formatFloorLabel(st.currentFloor)})`,
              kind: 'NORMAL',
            };
          }
        }
      }
      if (!prompt) {
        const blocked = findNearbyBlockedStairFlight(transits, px, pz, activeFloor, 1.85);
        if (blocked) {
          prompt = {
            text: `🔒 ${formatFloorLabel(blocked.toFloor)}+ ACCESS RESTRICTED — SECURITY SHUTTER SEALED`,
            kind: 'BLOCKED',
          };
        }
      }
    }

    void elevY;
    return { building, stairClimb, elevatorPanel, prompt };
  }

  private dispatchElevatorFloor(shaftId: string, targetFloor: number): boolean {
    if (this.mode === 'RAID') {
      this.net.sendAction({
        type: 'ACTION',
        action: 'USE_TRANSIT',
        targetEntityId: shaftId,
        toSlot: targetFloor,
      });
      return true;
    }
    if (this.mode === 'LOCAL_WALK' || this.mode === 'SHOWCASE') {
      const res = this.localElevatorSim.requestFloor(
        shaftId,
        targetFloor,
        this.localElevatorCallbacks
      );
      return res === 'STARTED' || res === 'QUEUED';
    }
    return false;
  }

  private updateScenePostEffects(
    dtSec: number,
    focusX: number,
    focusZ: number,
    freeCam: boolean,
    playerPos: { x: number; z: number },
    cursor: { x: number; z: number },
    activeFloor = 0,
    elevY?: number,
    ridingElevatorId?: string | null
  ): void {
    const { camCtrl } = this.pipeline;
    const effY = elevY ?? floorToElevationY(activeFloor);
    this.mapRenderer.updateAtmosphere(dtSec, focusX, focusZ);
    if (freeCam) {
      this.mapRenderer.updateCutaway(dtSec, camCtrl.camera.position, this.sharedUniforms.uPlayerPos.value);
    } else {
      this.cursorVec.set(cursor.x, effY + AIM_PLANE_Y, cursor.z);
      this.mapRenderer.updateCutaway(
        dtSec,
        camCtrl.camera.position,
        this.sharedUniforms.uPlayerPos.value,
        this.cursorVec,
        (x1, z1, x2, z2) => this.visibility.hasWallLOS(x1, z1, x2, z2),
        activeFloor,
        effY,
        ridingElevatorId
      );
      this.aimIndicator.update(playerPos.x, playerPos.z, this.lastAimYaw, cursor.x, cursor.z, activeFloor);
    }
  }

  private applyActiveDoorStates(openStates: readonly boolean[]): void {
    this.mapRenderer.syncDoorStates(openStates);
    this.visibility.syncDoorStates(openStates);
    this.aimIndicator.syncDoorStates(openStates);
    this.vfx.syncDoorStates(openStates);
    this.devTools?.syncDoorStates(openStates);
  }

  private applyActiveElevators(elevators: readonly ElevatorSnapshot[]): void {
    this.mapRenderer.syncElevators(elevators);
    this.visibility.syncElevators(elevators);
    this.aimIndicator.syncElevators(elevators);
    this.vfx.syncElevators(elevators);
  }

  private handleDoorOrTransitKey(secondary: boolean): boolean {
    const pos = this.prediction.getInterpolatedPosition();
    const curFloor = this.prediction.getFloor();
    const transits = this.prediction.getTransits();

    // 1. Inside an open elevator cab -> quick-dispatch primary [F] or secondary [G] floor
    const cabShaft = findElevatorCabAt(transits, pos.x, pos.z, curFloor);
    if (cabShaft) {
      const { primary, secondary: secFloor } = resolveTransitOptions(cabShaft, curFloor);
      const chosenFloor = secondary ? secFloor : primary;
      if (chosenFloor !== null) {
        return this.dispatchElevatorFloor(cabShaft.id, chosenFloor);
      }
      if (secondary) return false;
    }

    if (secondary) return false;

    // 2. Outside closed elevator shaft doors -> call the elevator to curFloor
    const callShaft = findElevatorCallZoneAt(transits, pos.x, pos.z, curFloor, 2.25);
    if (callShaft) {
      const st =
        this.mode === 'RAID'
          ? this.latestSnap?.elevators?.find((e) => e.id === callShaft.id)
          : this.localElevatorSim.getState(callShaft.id);
      if (st && !(st.phase === 'IDLE_OPEN' && st.currentFloor === curFloor)) {
        return this.dispatchElevatorFloor(callShaft.id, curFloor);
      }
    }

    // 3. Interactive sliding door toggle check on active floor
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
