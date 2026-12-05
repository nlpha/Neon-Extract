import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  dirToYaw,
  type InventorySyncPacket,
  type MapDefinition,
  type MapValidationResult,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { SpatialAudio } from './audio/SpatialAudio.js';
import { AimIndicator } from './engine/AimIndicator.js';
import { AssetLoader, CLIENT_ASSET_MANIFEST } from './engine/AssetLoader.js';
import { AIM_PLANE_Y, CameraController } from './engine/CameraController.js';
import { EntityRenderer } from './engine/EntityRenderer.js';
import { MapRenderer } from './engine/MapRenderer.js';
import { createSharedShaderUniforms, NoirGradeShader } from './engine/Shaders.js';
import { createShowcaseSceneData, type ShowcaseSceneData } from './engine/ShowcaseMap.js';
import { VfxManager } from './engine/VfxManager.js';
import { VisibilitySystem } from './engine/VisibilitySystem.js';
import { ApiClient } from './net/ApiClient.js';
import { NetClient } from './net/NetClient.js';
import { PredictionEngine } from './net/Prediction.js';
import { HUD } from './ui/HUD.js';
import { LobbyUI } from './ui/LobbyUI.js';

export const LOFI_RENDER_SCALE = 0.65;

const SHADOW_FRUSTUM_HALF = 28;
const SHADOW_MAP_SIZE = 2048;
const SHADOW_TEXEL_SIZE = (SHADOW_FRUSTUM_HALF * 2) / SHADOW_MAP_SIZE;
const LIGHT_OFFSET = new THREE.Vector3(26, 44, 20);

function computeLoFiSize(w: number, h: number): { loW: number; loH: number } {
  return {
    loW: Math.max(1, Math.round(w * LOFI_RENDER_SCALE)),
    loH: Math.max(1, Math.round(h * LOFI_RENDER_SCALE)),
  };
}

function enforceNearestComposerTargets(composer: EffectComposer): void {
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
    rt.texture.minFilter = THREE.NearestFilter;
    rt.texture.magFilter = THREE.NearestFilter;
    rt.texture.generateMipmaps = false;
    rt.texture.needsUpdate = true;
  }
}

async function bootstrap(): Promise<void> {
  const appEl = document.getElementById('app')!;
  const searchParams = new URLSearchParams(window.location.search);
  const isEditorMode = searchParams.get('editor') === '1';

  let mapDef: MapDefinition;
  let initialValidation: MapValidationResult | undefined;
  if (isEditorMode) {
    try {
      const devRes = await fetch('/__dev/load-map');
      if (devRes.ok) {
        const payload = (await devRes.json()) as {
          map: MapDefinition;
          validation?: MapValidationResult;
        };
        mapDef = payload.map;
        initialValidation = payload.validation;
      } else {
        const apiRes = await fetch('/api/map');
        mapDef = (await apiRes.json()) as MapDefinition;
      }
    } catch {
      const apiRes = await fetch('/api/map');
      mapDef = (await apiRes.json()) as MapDefinition;
    }
  } else {
    const mapRes = await fetch('/api/map');
    mapDef = (await mapRes.json()) as MapDefinition;
  }

  const assetLoader = new AssetLoader();
  const budgetReport = await assetLoader.preloadManifest(CLIENT_ASSET_MANIFEST);
  console.info(
    `[AssetLoader] Preloaded ${CLIENT_ASSET_MANIFEST.length} CC0 GLB models (${budgetReport.totalBytes} / ${budgetReport.budgetBytes} bytes)`
  );

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  appEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141a22);
  scene.fog = new THREE.Fog(0x141a22, 34, 90);

  const hemiLight = new THREE.HemisphereLight(0xa8bbd0, 0x222b36, 1.25);
  const dirLight = new THREE.DirectionalLight(0xe4edf7, 2.35);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  dirLight.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
  dirLight.shadow.camera.right = SHADOW_FRUSTUM_HALF;
  dirLight.shadow.camera.top = SHADOW_FRUSTUM_HALF;
  dirLight.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
  dirLight.shadow.camera.near = 10;
  dirLight.shadow.camera.far = 115;
  dirLight.shadow.bias = -0.0008;
  dirLight.shadow.normalBias = 0.04;
  dirLight.shadow.radius = 2;

  const fillLight = new THREE.DirectionalLight(0x637890, 0.72);
  fillLight.position.set(-24, 18, -22);
  scene.add(hemiLight, dirLight, dirLight.target, fillLight);

  const lightDir = LIGHT_OFFSET.clone().normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const lightRight = new THREE.Vector3().crossVectors(worldUp, lightDir).normalize();
  const lightUp = new THREE.Vector3().crossVectors(lightDir, lightRight).normalize();
  const shadowFocusVec = new THREE.Vector3();
  const snappedTarget = new THREE.Vector3();

  const updateShadowFocus = (focusX: number, focusZ: number): void => {
    shadowFocusVec.set(focusX, 0, focusZ);
    const rightCoord = Math.round(shadowFocusVec.dot(lightRight) / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const upCoord = Math.round(shadowFocusVec.dot(lightUp) / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const depthCoord = shadowFocusVec.dot(lightDir);

    snappedTarget
      .set(0, 0, 0)
      .addScaledVector(lightRight, rightCoord)
      .addScaledVector(lightUp, upCoord)
      .addScaledVector(lightDir, depthCoord);

    dirLight.target.position.copy(snappedTarget);
    dirLight.position.copy(snappedTarget).add(LIGHT_OFFSET);
    dirLight.target.updateMatrixWorld();
  };
  updateShadowFocus(0, 0);

  const camCtrl = new CameraController(window.innerWidth / window.innerHeight);

  if (isEditorMode) {
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    dummyTex.needsUpdate = true;
    const sharedUniforms = createSharedShaderUniforms(dummyTex);

    const { loW: initLoW, loH: initLoH } = computeLoFiSize(window.innerWidth, window.innerHeight);
    const loFiTarget = new THREE.WebGLRenderTarget(initLoW, initLoH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });

    const composer = new EffectComposer(renderer, loFiTarget);
    composer.setPixelRatio(1);
    composer.addPass(new RenderPass(scene, camCtrl.camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initLoW, initLoH),
      0.28,
      0.22,
      0.9
    );
    composer.addPass(bloomPass);
    composer.addPass(new ShaderPass(NoirGradeShader));
    composer.addPass(new OutputPass());
    composer.setSize(initLoW, initLoH);
    enforceNearestComposerTargets(composer);

    const { MapEditor } = await import('./editor/MapEditor.js');
    const editor = new MapEditor({
      appEl,
      renderer,
      scene,
      camera: camCtrl.camera,
      sharedUniforms,
      assetLoader,
      initialMap: mapDef,
      initialValidation,
      updateShadowFocus,
      renderFrame: () => composer.render(),
    });

    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const { loW, loH } = computeLoFiSize(w, h);
      camCtrl.resize(w / h);
      renderer.setSize(w, h);
      composer.setPixelRatio(1);
      composer.setSize(loW, loH);
      bloomPass.setSize(loW, loH);
      enforceNearestComposerTargets(composer);
    });

    let lastEdTime = performance.now();
    const editorFrame = (now: number): void => {
      requestAnimationFrame(editorFrame);
      const dtMs = Math.min(100, now - lastEdTime);
      lastEdTime = now;
      editor.update(dtMs, now);
      composer.render();
    };
    requestAnimationFrame(editorFrame);
    return;
  }

  let visibility = new VisibilitySystem(mapDef);
  const sharedUniforms = createSharedShaderUniforms(visibility.maskTexture);
  sharedUniforms.uFovHalfSize.value = visibility.maskHalfSize;

  let mapRenderer = new MapRenderer(mapDef, sharedUniforms, assetLoader);
  const entityRenderer = new EntityRenderer();
  const vfx = new VfxManager(mapDef);
  let aimIndicator = new AimIndicator(mapDef);
  scene.add(mapRenderer.group, entityRenderer.group, vfx.group, aimIndicator.group);

  const { loW: initLoW, loH: initLoH } = computeLoFiSize(window.innerWidth, window.innerHeight);
  const loFiTarget = new THREE.WebGLRenderTarget(initLoW, initLoH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });

  const composer = new EffectComposer(renderer, loFiTarget);
  composer.setPixelRatio(1);
  composer.addPass(new RenderPass(scene, camCtrl.camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(initLoW, initLoH),
    0.28,
    0.22,
    0.9
  );
  composer.addPass(bloomPass);
  composer.addPass(new ShaderPass(NoirGradeShader));
  composer.addPass(new OutputPass());
  composer.setSize(initLoW, initLoH);
  enforceNearestComposerTargets(composer);

  const audio = new SpatialAudio();
  const api = new ApiClient();
  const net = new NetClient();
  let prediction = await PredictionEngine.create(mapDef);

  const extractPads = mapDef.zones.filter((z) => z.type === 'EXTRACTION_PAD');

  let activeRaid = false;
  let showcaseMode = false;
  let showcaseFullBright = true;
  let showcaseData: ShowcaseSceneData | null = null;
  let latestSnap: ServerSnapshotPacket | null = null;
  let currentInv: InventorySyncPacket | null = null;
  let needInitialSnapReset = true;

  const keys = new Set<string>();
  let mouseX = window.innerWidth * 0.5;
  let mouseY = window.innerHeight * 0.5;
  let middleDragging = false;
  let lastDragX = 0;

  let lobby!: LobbyUI;

  const showcaseOverlay = document.createElement('div');
  showcaseOverlay.style.cssText =
    'position:fixed;inset:0;pointer-events:none;z-index:45;display:none;font-family:monospace;';
  showcaseOverlay.innerHTML = `
    <div style="position:absolute;top:12px;left:12px;pointer-events:auto;background:rgba(12,15,20,0.88);border:1px solid #4a5566;padding:10px 14px;color:#d2dae2;display:flex;align-items:center;gap:12px;">
      <div>
        <div style="font-size:13px;font-weight:700;color:#ff9633;">SECTOR 09 // ASSET &amp; ENTITY SHOWCASE</div>
        <div id="ne-sc-meta" style="font-size:11px;color:#9aa9b8;margin-top:2px;">WASD Move &bull; Q/E or MMB Rotate &bull; V Toggle FOV/Full-Bright &bull; Mode: FULL-BRIGHT</div>
      </div>
      <button type="button" id="ne-sc-toggle-fov" class="btn-small">Toggle FOV [V]</button>
      <button type="button" id="ne-sc-exit" class="btn-small amber">EXIT SHOWCASE</button>
    </div>
    <div id="ne-sc-labels"></div>
  `;
  appEl.appendChild(showcaseOverlay);
  const showcaseMetaEl = showcaseOverlay.querySelector('#ne-sc-meta') as HTMLElement;
  const showcaseLabelsHost = showcaseOverlay.querySelector('#ne-sc-labels') as HTMLElement;
  const showcaseLabelEls: HTMLElement[] = [];

  const disposeAimIndicator = (ind: AimIndicator): void => {
    const mats = new Set<THREE.Material>();
    const geos = new Set<THREE.BufferGeometry>();
    ind.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geos.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else if (obj.material) mats.add(obj.material);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  };

  const swapSceneMap = async (nextMap: MapDefinition): Promise<void> => {
    scene.remove(mapRenderer.group, aimIndicator.group);
    mapRenderer.dispose();
    disposeAimIndicator(aimIndicator);
    visibility.maskTexture.dispose();
    prediction.dispose();
    entityRenderer.clearRemoteEntities();
    vfx.clear();
    vfx.setMap(nextMap);

    visibility = new VisibilitySystem(nextMap);
    sharedUniforms.uFovMaskTex.value = visibility.maskTexture;
    sharedUniforms.uFovHalfSize.value = visibility.maskHalfSize;
    mapRenderer = new MapRenderer(nextMap, sharedUniforms, assetLoader);
    aimIndicator = new AimIndicator(nextMap);
    scene.add(mapRenderer.group, aimIndicator.group);
    prediction = await PredictionEngine.create(nextMap);
    hud.setMap(nextMap);
  };

  const updateShowcaseMeta = (): void => {
    showcaseMetaEl.textContent = `WASD Move \u2022 Q/E or MMB Rotate \u2022 V Toggle FOV/Full-Bright \u2022 Mode: ${
      showcaseFullBright ? 'FULL-BRIGHT' : 'FOV CONE (115\u00B0 / 30m)'
    }`;
  };

  const enterShowcaseMode = async (): Promise<void> => {
    if (showcaseMode || activeRaid) return;
    showcaseData = createShowcaseSceneData();
    await swapSceneMap(showcaseData.map);
    const spawn = showcaseData.map.zones.find((z) => z.type === 'SPAWN_AIRLOCK');
    prediction.resetPosition(spawn?.x ?? 0, spawn?.z ?? 12);
    camCtrl.yaw = 0;

    showcaseLabelsHost.innerHTML = '';
    showcaseLabelEls.length = 0;
    for (const lbl of showcaseData.labels) {
      const el = document.createElement('div');
      el.textContent = lbl.text;
      el.style.cssText =
        'position:absolute;transform:translate(-50%,-100%);background:rgba(12,15,20,0.82);border:1px solid rgba(140,155,170,0.55);color:#d2dae2;padding:2px 6px;font-size:10px;white-space:nowrap;pointer-events:none;';
      showcaseLabelsHost.appendChild(el);
      showcaseLabelEls.push(el);
    }

    showcaseMode = true;
    showcaseFullBright = true;
    updateShowcaseMeta();
    lobby.hide();
    showcaseOverlay.style.display = 'block';
  };

  const exitShowcaseMode = async (): Promise<void> => {
    if (!showcaseMode) return;
    showcaseMode = false;
    showcaseData = null;
    showcaseOverlay.style.display = 'none';
    showcaseLabelsHost.innerHTML = '';
    showcaseLabelEls.length = 0;
    keys.clear();
    middleDragging = false;
    await swapSceneMap(mapDef);
    lobby.show();
    void lobby.refresh();
  };

  showcaseOverlay.querySelector('#ne-sc-toggle-fov')!.addEventListener('click', () => {
    showcaseFullBright = !showcaseFullBright;
    updateShowcaseMeta();
  });
  showcaseOverlay.querySelector('#ne-sc-exit')!.addEventListener('click', () => {
    void exitShowcaseMode();
  });

  const hud = new HUD(
    appEl,
    (pkt) => net.sendAction(pkt),
    () => {
      lobby.show();
      void lobby.refresh();
    }
  );
  hud.setMap(mapDef);

  lobby = new LobbyUI(
    appEl,
    api,
    async (callsign) => {
      audio.unlock();
      const { raidTicket, wsUrl } = await api.deploy(callsign);
      needInitialSnapReset = true;
      await net.connectWithTicket(raidTicket, wsUrl);
      lobby.hide();
      activeRaid = true;
      hud.showRaidHud();
    },
    () => {
      void enterShowcaseMode();
    }
  );

  const resetRaidSession = (): void => {
    keys.clear();
    middleDragging = false;
    net.latched.firingHeld = false;
    latestSnap = null;
    currentInv = null;
    entityRenderer.clearRemoteEntities();
    vfx.clear();
  };

  await api.ensureGuestAuth();
  await lobby.refresh();
  if (new URLSearchParams(window.location.search).get('showcase') === '1') {
    await enterShowcaseMode();
  }

  net.onJoinAck = () => {
    needInitialSnapReset = true;
  };

  net.onDisconnect = () => {
    if (!activeRaid) return;
    activeRaid = false;
    resetRaidSession();
    hud.showPostRaid(
      'CONNECTION LOST',
      'Disconnected from Sector 09 server. Return to Stash Hub to redeploy or reconnect.'
    );
  };

  net.onInventorySync = (inv) => {
    currentInv = inv;
    hud.updateInventorySync(inv);
  };

  net.onContainerSync = (cont) => {
    hud.updateContainerSync(cont);
  };

  net.onSnapshot = (snap) => {
    latestSnap = snap;
    if (needInitialSnapReset) {
      needInitialSnapReset = false;
      prediction.resetPosition(snap.self.x, snap.self.z);
    } else {
      prediction.reconcile(snap);
    }

    vfx.spawnCombatEvents(snap.combatEvents, (x, z, weaponId) => {
      audio.playCoverImpact(x, z, weaponId);
    });
    let localRecoilApplied = false;
    let hitConfirmShield = false;
    let hitConfirmHp = false;
    for (const ev of snap.combatEvents) {
      if (
        !localRecoilApplied &&
        ev.kind === 'TRACER' &&
        ev.sourceId === net.selfEntityId &&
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
        hud.triggerDamageFlash();
        audio.playDamageTaken(Boolean(ev.isShieldHit));
        camCtrl.addDamageJolt(ev.isShieldHit ? 0.11 : 0.17);
      }
    }
    if (hitConfirmShield) audio.playHitConfirm(true);
    if (hitConfirmHp) audio.playHitConfirm(false);
    for (const sev of snap.soundEvents) {
      audio.playSoundEvent(sev);
    }
    vfx.syncIntelPings(snap.intelPings, snap.serverTime);
  };

  net.onRaidEvent = (ev) => {
    if (ev.event === 'VAULT_RESTOCKED') {
      hud.showToast('R&D VAULTS RESTOCKED');
      return;
    }
    if (ev.event === 'SECTOR_RESET_WARNING') {
      hud.showToast(`BLACKOUT SURGE IN ${ev.secondsUntilPurge ?? 60}s`);
      return;
    }

    activeRaid = false;
    resetRaidSession();
    net.close();
    if (ev.event === 'EXTRACT_SUCCESS') {
      const ovText =
        (ev.overflowCount ?? 0) > 0
          ? ` (${ev.overflowCount} item(s) placed in Extraction Overflow)`
          : '';
      hud.showPostRaid(
        'EXTRACTION COMPLETE',
        `Banked ${ev.creditsExtracted ?? 0} Credits and ${ev.itemsExtractedCount ?? 0} item(s).${ovText}`
      );
    } else if (ev.event === 'PLAYER_DIED') {
      hud.showPostRaid(
        'SIGNAL TERMINATED',
        `Eliminated by ${ev.killerName ?? 'Hostile Threat'}. Neural Cache contents preserved.`
      );
    }
  };

  window.addEventListener('keydown', (e) => {
    if (showcaseMode) {
      keys.add(e.code);
      if (e.code === 'KeyV') {
        showcaseFullBright = !showcaseFullBright;
        updateShowcaseMeta();
      } else if (e.code === 'Escape') {
        void exitShowcaseMode();
      }
      return;
    }
    if (!activeRaid) return;
    const code = e.code;
    keys.add(code);

    if (code === 'Tab') {
      e.preventDefault();
      hud.toggleInventory();
      return;
    }

    if (code === 'Escape') {
      if (hud.inventoryOpen) hud.toggleInventory();
      else if (hud.containerOpen) hud.closeContainer();
      else net.latched.cancelLatched = true;
      return;
    }

    if (code === 'Space') {
      e.preventDefault();
      net.latched.useOSLatched = true;
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      net.latched.useLegsLatched = true;
    } else if (code === 'KeyR') {
      if (!hud.inventoryOpen && !hud.containerOpen) {
        net.latched.reloadingLatched = true;
      }
    } else if (code === 'Digit1') {
      net.latched.activeWeaponSlot = 0;
    } else if (code === 'Digit2') {
      net.latched.activeWeaponSlot = 1;
    } else if (code === 'Digit3') {
      net.sendAction({ type: 'ACTION', action: 'USE_CONSUMABLE', consumableKind: 'MED_STIM' });
    } else if (code === 'Digit4') {
      net.sendAction({ type: 'ACTION', action: 'USE_CONSUMABLE', consumableKind: 'SHIELD_CELL' });
    } else if (code === 'KeyF') {
      if (hud.containerOpen) {
        hud.closeContainer();
        return;
      }
      const playerPos = prediction.getInterpolatedPosition();
      const { entities } = net.getInterpolatedEntities();
      const nearContainer = entities.find(
        (ent) =>
          ent.kind === 'LOOT_CONTAINER' &&
          Math.hypot(ent.x - playerPos.x, ent.z - playerPos.z) <= 3.5
      );
      if (nearContainer) {
        net.sendAction({
          type: 'ACTION',
          action: 'OPEN_CONTAINER',
          targetEntityId: nearContainer.id,
        });
      } else {
        net.sendAction({ type: 'ACTION', action: 'INTERACT_LOOT' });
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    if (middleDragging) {
      const dx = e.clientX - lastDragX;
      lastDragX = e.clientX;
      camCtrl.rotateYaw(-dx * 0.006);
    }
  });

  window.addEventListener('mousedown', (e) => {
    if (showcaseMode) {
      if (e.button === 1) {
        e.preventDefault();
        middleDragging = true;
        lastDragX = e.clientX;
      }
      return;
    }
    if (!activeRaid) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('.raid-modal')) return;

    if (e.button === 0) {
      net.latched.firingHeld = true;
      net.latched.firingLatched = true;
    } else if (e.button === 1) {
      e.preventDefault();
      middleDragging = true;
      lastDragX = e.clientX;
    } else if (e.button === 2) {
      net.latched.useOSLatched = true;
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) net.latched.firingHeld = false;
    else if (e.button === 1) middleDragging = false;
  });

  window.addEventListener('wheel', (e) => {
    if (!activeRaid || hud.inventoryOpen || hud.containerOpen) return;
    if (Math.abs(e.deltaY) > 0) {
      net.latched.activeWeaponSlot = net.latched.activeWeaponSlot === 0 ? 1 : 0;
    }
  });

  window.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('blur', () => {
    keys.clear();
    net.latched.firingHeld = false;
    middleDragging = false;
  });

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const { loW, loH } = computeLoFiSize(w, h);
    camCtrl.resize(w / h);
    renderer.setSize(w, h);
    composer.setPixelRatio(1);
    composer.setSize(loW, loH);
    bloomPass.setSize(loW, loH);
    enforceNearestComposerTargets(composer);
  });

  let lastTime = performance.now();
  let fpsAvg = 60;
  let lastAimYaw = 0;
  const cursorVec = new THREE.Vector3();

  function frame(now: number): void {
    requestAnimationFrame(frame);
    const dtMs = Math.min(100, now - lastTime);
    const dtSec = dtMs / 1000;
    lastTime = now;

    if (dtSec > 0) {
      fpsAvg = fpsAvg * 0.92 + (1 / dtSec) * 0.08;
    }

    if (activeRaid && latestSnap) {
      if (keys.has('KeyQ')) camCtrl.rotateYaw(2.1 * dtSec);
      if (keys.has('KeyE')) camCtrl.rotateYaw(-2.1 * dtSec);

      const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const right = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const { moveX, moveZ } = camCtrl.transformWASD(forward, right);

      const playerPos = prediction.getInterpolatedPosition();
      const cursor = camCtrl.screenToAimPlane(mouseX, mouseY, window.innerWidth, window.innerHeight);
      lastAimYaw = dirToYaw(cursor.x - playerPos.x, cursor.z - playerPos.z);

      prediction.advanceFrame(dtMs, moveX, moveZ, (mx, mz) =>
        net.sendInput(mx, mz, lastAimYaw)
      );

      const updatedPos = prediction.getInterpolatedPosition();
      const sandeActive = latestSnap.self.statusEffects.includes('SANDEVISTAN');
      const spawnProtect = latestSnap.self.statusEffects.includes('SPAWN_PROTECT');

      camCtrl.update(dtSec, updatedPos.x, updatedPos.z, cursor.x, cursor.z);
      updateShadowFocus(updatedPos.x, updatedPos.z);
      const renderCursor = camCtrl.screenToAimPlane(mouseX, mouseY, window.innerWidth, window.innerHeight);
      lastAimYaw = dirToYaw(renderCursor.x - updatedPos.x, renderCursor.z - updatedPos.z);
      audio.updateListener(updatedPos.x, updatedPos.z, camCtrl.yaw);

      const hasWideLens = currentInv?.loadout.implants.optics?.itemId === 'wide_angle_lens';
      const fovDeg = DEFAULT_FOV_DEG + (hasWideLens ? 25 : 0);
      visibility.update(updatedPos.x, updatedPos.z, lastAimYaw, fovDeg, DEFAULT_FOV_RANGE_M);
      sharedUniforms.uFovCenter.value.set(updatedPos.x, updatedPos.z);
      sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
      sharedUniforms.uPlayerPos.value.set(updatedPos.x, 1.0, updatedPos.z);

      entityRenderer.updateLocal(updatedPos.x, updatedPos.z, lastAimYaw, spawnProtect, sandeActive);
      if (sandeActive) {
        vfx.spawnSandevistanGhost(dtSec, updatedPos.x, updatedPos.z, lastAimYaw);
      }

      const { entities } = net.getInterpolatedEntities();
      entityRenderer.updateRemoteEntities(
        entities,
        (ex, ez) => visibility.isPointInVisualFov(ex, ez),
        now * 0.001
      );

      if (hud.containerOpen && hud.openContainerId) {
        const openEnt = entities.find((e) => e.id === hud.openContainerId);
        if (!openEnt || Math.hypot(openEnt.x - updatedPos.x, openEnt.z - updatedPos.z) > 4.0) {
          hud.closeContainer();
        }
      }

      const nearCont = entities.find(
        (e) =>
          e.kind === 'LOOT_CONTAINER' &&
          Math.hypot(e.x - updatedPos.x, e.z - updatedPos.z) <= 3.5
      );
      const nearLoot = entities.find(
        (e) => e.kind === 'LOOT' && Math.hypot(e.x - updatedPos.x, e.z - updatedPos.z) <= 2.8
      );
      const promptText = nearCont
        ? nearCont.itemId === 'VAULT'
          ? '[F] INSPECT R&D VAULT'
          : '[F] INSPECT DEATH BOX'
        : nearLoot
          ? '[F] PICK UP LOOT'
          : null;

      mapRenderer.updateExtractionZones(latestSnap.extractionZones, now * 0.001);
      mapRenderer.updateAtmosphere(dtSec, updatedPos.x, updatedPos.z);
      cursorVec.set(renderCursor.x, AIM_PLANE_Y, renderCursor.z);
      mapRenderer.updateCutaway(
        dtSec,
        camCtrl.camera.position,
        sharedUniforms.uPlayerPos.value,
        cursorVec
      );
      aimIndicator.update(updatedPos.x, updatedPos.z, lastAimYaw, renderCursor.x, renderCursor.z);

      let targetExtract = extractPads[0] ?? null;
      if (extractPads.length > 1) {
        const activeZone = latestSnap.extractionZones.find((ez) => ez.beaconActive);
        if (activeZone) {
          const matched = extractPads.find((p) => p.id === activeZone.zoneId);
          if (matched) targetExtract = matched;
        } else {
          let bestDistSq = Infinity;
          for (const pad of extractPads) {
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
      hud.update(latestSnap, fpsAvg, camCtrl.yaw, padScreenPos, promptText);
    } else if (showcaseMode && showcaseData) {
      if (keys.has('KeyQ')) camCtrl.rotateYaw(2.1 * dtSec);
      if (keys.has('KeyE')) camCtrl.rotateYaw(-2.1 * dtSec);

      const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const right = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const { moveX, moveZ } = camCtrl.transformWASD(forward, right);

      const playerPos = prediction.getInterpolatedPosition();
      const cursor = camCtrl.screenToAimPlane(mouseX, mouseY, window.innerWidth, window.innerHeight);
      lastAimYaw = dirToYaw(cursor.x - playerPos.x, cursor.z - playerPos.z);
      prediction.advanceFrame(dtMs, moveX, moveZ, () => 0);

      const updatedPos = prediction.getInterpolatedPosition();
      camCtrl.update(dtSec, updatedPos.x, updatedPos.z, cursor.x, cursor.z);
      updateShadowFocus(updatedPos.x, updatedPos.z);
      const renderCursor = camCtrl.screenToAimPlane(mouseX, mouseY, window.innerWidth, window.innerHeight);
      lastAimYaw = dirToYaw(renderCursor.x - updatedPos.x, renderCursor.z - updatedPos.z);

      if (showcaseFullBright) {
        visibility.setFullBright();
        sharedUniforms.uFovHalfSize.value = visibility.maskHalfSize;
      } else {
        visibility.update(updatedPos.x, updatedPos.z, lastAimYaw, DEFAULT_FOV_DEG, DEFAULT_FOV_RANGE_M);
        sharedUniforms.uFovHalfSize.value = visibility.maskHalfSize;
      }
      sharedUniforms.uFovCenter.value.set(updatedPos.x, updatedPos.z);
      sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
      sharedUniforms.uPlayerPos.value.set(updatedPos.x, 1.0, updatedPos.z);

      entityRenderer.updateLocal(updatedPos.x, updatedPos.z, lastAimYaw, false, false);
      entityRenderer.updateRemoteEntities(
        showcaseData.sampleEntities,
        (ex, ez) => showcaseFullBright || visibility.isPointInVisualFov(ex, ez),
        now * 0.001
      );
      mapRenderer.updateExtractionZones([], now * 0.001);
      mapRenderer.updateAtmosphere(dtSec, updatedPos.x, updatedPos.z);
      cursorVec.set(renderCursor.x, AIM_PLANE_Y, renderCursor.z);
      mapRenderer.updateCutaway(
        dtSec,
        camCtrl.camera.position,
        sharedUniforms.uPlayerPos.value,
        cursorVec
      );
      aimIndicator.update(updatedPos.x, updatedPos.z, lastAimYaw, renderCursor.x, renderCursor.z);

      for (let i = 0; i < showcaseData.labels.length; i++) {
        const lbl = showcaseData.labels[i];
        const el = showcaseLabelEls[i];
        const proj = camCtrl.projectToScreen(
          lbl.x,
          lbl.y,
          lbl.z,
          window.innerWidth,
          window.innerHeight
        );
        if (proj.inFront) {
          el.style.display = 'block';
          el.style.left = `${Math.round(proj.x)}px`;
          el.style.top = `${Math.round(proj.y)}px`;
        } else {
          el.style.display = 'none';
        }
      }
    } else {
      camCtrl.rotateYaw(0.18 * dtSec);
      camCtrl.update(dtSec, 0, 0, 0, 0);
      updateShadowFocus(0, 0);
      visibility.update(0, 0, now * 0.0004, DEFAULT_FOV_DEG, DEFAULT_FOV_RANGE_M);
      sharedUniforms.uFovCenter.value.set(0, 0);
      sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
      sharedUniforms.uPlayerPos.value.set(0, 1.0, 0);
      mapRenderer.updateCutaway(dtSec, camCtrl.camera.position, sharedUniforms.uPlayerPos.value);
      mapRenderer.updateExtractionZones([], now * 0.001);
      mapRenderer.updateAtmosphere(dtSec, 0, 0);
    }

    vfx.update(dtSec);
    composer.render();
  }

  requestAnimationFrame(frame);
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap NEON EXTRACT client:', err);
});
