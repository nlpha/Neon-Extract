import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  dirToYaw,
  type InventorySyncPacket,
  type MapDefinition,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { SpatialAudio } from './audio/SpatialAudio.js';
import { AimIndicator } from './engine/AimIndicator.js';
import { AIM_PLANE_Y, CameraController } from './engine/CameraController.js';
import { EntityRenderer } from './engine/EntityRenderer.js';
import { MapRenderer } from './engine/MapRenderer.js';
import { createSharedShaderUniforms } from './engine/Shaders.js';
import { VfxManager } from './engine/VfxManager.js';
import { VisibilitySystem } from './engine/VisibilitySystem.js';
import { ApiClient } from './net/ApiClient.js';
import { NetClient } from './net/NetClient.js';
import { PredictionEngine } from './net/Prediction.js';
import { HUD } from './ui/HUD.js';
import { LobbyUI } from './ui/LobbyUI.js';

async function bootstrap(): Promise<void> {
  const appEl = document.getElementById('app')!;
  const mapRes = await fetch('/api/map');
  const mapDef = (await mapRes.json()) as MapDefinition;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  appEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060911);
  scene.fog = new THREE.FogExp2(0x060911, 0.013);

  const ambient = new THREE.AmbientLight(0x4a6490, 1.35);
  const dirLight = new THREE.DirectionalLight(0xc2e7ff, 1.55);
  dirLight.position.set(22, 42, 18);
  const rimLight = new THREE.DirectionalLight(0xff2a85, 0.6);
  rimLight.position.set(-25, 16, -22);
  scene.add(ambient, dirLight, rimLight);

  const camCtrl = new CameraController(window.innerWidth / window.innerHeight);
  const visibility = new VisibilitySystem(mapDef);
  const sharedUniforms = createSharedShaderUniforms(visibility.maskTexture);
  sharedUniforms.uFovHalfSize.value = visibility.maskHalfSize;

  const mapRenderer = new MapRenderer(mapDef, sharedUniforms);
  const entityRenderer = new EntityRenderer();
  const vfx = new VfxManager();
  const aimIndicator = new AimIndicator(mapDef);
  scene.add(mapRenderer.group, entityRenderer.group, vfx.group, aimIndicator.group);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camCtrl.camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.45,
    0.4,
    0.82
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const audio = new SpatialAudio();
  const api = new ApiClient();
  const net = new NetClient();
  const prediction = await PredictionEngine.create(mapDef);

  const extractPad = mapDef.zones.find((z) => z.type === 'EXTRACTION_PAD') ?? null;

  let activeRaid = false;
  let latestSnap: ServerSnapshotPacket | null = null;
  let currentInv: InventorySyncPacket | null = null;
  let needInitialSnapReset = true;

  const keys = new Set<string>();
  let mouseX = window.innerWidth * 0.5;
  let mouseY = window.innerHeight * 0.5;
  let middleDragging = false;
  let lastDragX = 0;

  let lobby!: LobbyUI;

  const hud = new HUD(
    appEl,
    (pkt) => net.sendAction(pkt),
    () => {
      lobby.show();
      void lobby.refresh();
    }
  );

  lobby = new LobbyUI(appEl, api, async (callsign) => {
    audio.unlock();
    const { raidTicket, wsUrl } = await api.deploy(callsign);
    needInitialSnapReset = true;
    await net.connectWithTicket(raidTicket, wsUrl);
    lobby.hide();
    activeRaid = true;
    hud.showRaidHud();
  });

  await api.ensureGuestAuth();
  await lobby.refresh();

  net.onJoinAck = () => {
    needInitialSnapReset = true;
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

    for (const ev of snap.combatEvents) {
      vfx.spawnCombatEvent(ev);
      if (ev.kind === 'HIT_CONFIRM') audio.playHitConfirm(Boolean(ev.isShieldHit));
      if (ev.kind === 'DAMAGE_TAKEN') hud.triggerDamageFlash();
    }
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

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camCtrl.resize(w / h);
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.setSize(w, h);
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
      cursorVec.set(renderCursor.x, AIM_PLANE_Y, renderCursor.z);
      mapRenderer.updateCutaway(
        dtSec,
        camCtrl.camera.position,
        sharedUniforms.uPlayerPos.value,
        cursorVec
      );
      aimIndicator.update(updatedPos.x, updatedPos.z, lastAimYaw, renderCursor.x, renderCursor.z);

      const padScreenPos = extractPad
        ? camCtrl.projectToScreen(extractPad.x, 0.5, extractPad.z, window.innerWidth, window.innerHeight)
        : null;
      hud.update(latestSnap, fpsAvg, camCtrl.yaw, padScreenPos, promptText);
    } else {
      camCtrl.rotateYaw(0.18 * dtSec);
      camCtrl.update(dtSec, 0, -4, 0, -4);
      visibility.update(0, -4, now * 0.0004, DEFAULT_FOV_DEG, DEFAULT_FOV_RANGE_M);
      sharedUniforms.uFovCenter.value.set(0, -4);
      sharedUniforms.uCameraPos.value.copy(camCtrl.camera.position);
      sharedUniforms.uPlayerPos.value.set(0, 1.0, -4);
      mapRenderer.updateCutaway(dtSec, camCtrl.camera.position, sharedUniforms.uPlayerPos.value);
      mapRenderer.updateExtractionZones([], now * 0.001);
    }

    vfx.update(dtSec);
    composer.render();
  }

  requestAnimationFrame(frame);
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap NEON EXTRACT client:', err);
});
