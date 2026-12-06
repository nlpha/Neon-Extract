import './devTools.css';
import * as THREE from 'three';
import { CORP_THEMES, type CorpTheme, type MapDefinition } from '@neon-extract/shared';
import type { CameraController } from '../engine/CameraController.js';

const FREE_CAM_BASE_SPEED = 55; // m/s normal fly speed
const FREE_CAM_BOOST_SPEED = 180; // m/s Shift-boost speed (~3s across a 540m map)
const FREE_CAM_YAW_SPEED = 2.1; // rad/s Q/E rotation
const FREE_CAM_DEFAULT_HEIGHT = 28;
const FREE_CAM_MIN_HEIGHT = 14;
const FREE_CAM_MAX_HEIGHT = 220;
const FREE_CAM_BOUNDS_MARGIN = 80;
const FREE_CAM_FAR_PLANE = 640;
const HUD_UPDATE_INTERVAL_MS = 80;

export interface DevHudTelemetry {
  fps: number;
  tick: number | null;
  playerPos: { x: number; z: number } | null;
  cameraPos: { x: number; z: number };
  cameraHeight: number;
}

type MapWithOptionalSeed = MapDefinition & {
  seed?: number | string;
  mapSeed?: number | string;
  meta?: { seed?: number | string };
};

function extractMapSeed(map: MapDefinition | null): string | null {
  if (!map) return null;
  const raw = map as MapWithOptionalSeed;
  const candidate = raw.layout?.seed ?? raw.seed ?? raw.mapSeed ?? raw.meta?.seed;
  if (candidate !== undefined && candidate !== null && String(candidate).trim() !== '') {
    return String(candidate);
  }
  return null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Lightweight dev-only inspection tools gated behind `?dev=1` or `import.meta.env.DEV`:
 * - Toggleable Free-Cam (F9): fly across 540m+ maps with WASD + Shift boost, Q/E or MMB yaw, Wheel altitude.
 * - Toggleable Debug HUD (F8): player/camera (x, z) coordinates, FPS/tick, and map seed (if available).
 */
export class DevTools {
  private readonly scene: THREE.Scene;
  private readonly camCtrl: CameraController;

  private mapDef: MapDefinition;
  private mapSeed: string | null;

  private _freeCamActive = false;
  private _hudVisible = true;
  private anchorX = 0;
  private anchorZ = 0;
  private height = FREE_CAM_DEFAULT_HEIGHT;
  private savedFogRange: { near: number; far: number } | null = null;
  private lastHudUpdateMs = 0;
  private prevSignature = '';

  private readonly rootEl: HTMLDivElement;
  private readonly panelEl: HTMLDivElement;
  private readonly freeCamBtnEl: HTMLButtonElement;
  private readonly rerollBtnEl: HTMLButtonElement;
  private readonly corpBtnEl: HTMLButtonElement;
  private readonly playerValEl: HTMLElement;
  private readonly camValEl: HTMLElement;
  private readonly perfValEl: HTMLElement;
  private readonly seedValEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly onRegenerateMap?: (opts: { seed?: string; corpTheme?: CorpTheme }) => Promise<void>;

  public get freeCamActive(): boolean {
    return this._freeCamActive;
  }

  public get hudVisible(): boolean {
    return this._hudVisible;
  }

  constructor(
    container: HTMLElement,
    scene: THREE.Scene,
    camCtrl: CameraController,
    initialMap: MapDefinition,
    onRegenerateMap?: (opts: { seed?: string; corpTheme?: CorpTheme }) => Promise<void>
  ) {
    this.scene = scene;
    this.camCtrl = camCtrl;
    this.mapDef = initialMap;
    this.mapSeed = extractMapSeed(initialMap);
    this.onRegenerateMap = onRegenerateMap;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'dev-hud-root';
    this.rootEl.innerHTML = `
      <div class="dev-hud-panel" id="ne-dev-panel">
        <div class="dev-hud-header">
          <span class="dev-hud-title">DEV INSPECTOR</span>
          <div class="dev-hud-actions">
            <button type="button" class="dev-hud-pill" id="ne-dev-reroll-btn" title="Generate new random map seed">REROLL</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-corp-btn" title="Cycle dominant corp theme">CORP</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-freecam-btn" title="Toggle Free-Cam (F9)">[F9] FREE-CAM</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-hide-btn" title="Hide Debug HUD (F8)">[F8]</button>
          </div>
        </div>
        <div class="dev-hud-grid">
          <span class="dev-hud-lbl">PLAYER</span><span class="dev-hud-val" id="ne-dev-player">--</span>
          <span class="dev-hud-lbl">CAMERA</span><span class="dev-hud-val" id="ne-dev-cam">0.0, 0.0</span>
          <span class="dev-hud-lbl">PERF</span><span class="dev-hud-val" id="ne-dev-perf">-- fps | tick --</span>
          <span class="dev-hud-lbl">SEED</span><span class="dev-hud-val" id="ne-dev-seed">--</span>
        </div>
        <div class="dev-hud-hint hidden" id="ne-dev-hint">WASD Fly &bull; Shift Boost &bull; Q/E or MMB Yaw &bull; Wheel Alt &bull; Esc Exit</div>
      </div>
    `;
    container.appendChild(this.rootEl);

    this.panelEl = this.rootEl.querySelector('#ne-dev-panel') as HTMLDivElement;
    this.freeCamBtnEl = this.rootEl.querySelector('#ne-dev-freecam-btn') as HTMLButtonElement;
    this.rerollBtnEl = this.rootEl.querySelector('#ne-dev-reroll-btn') as HTMLButtonElement;
    this.corpBtnEl = this.rootEl.querySelector('#ne-dev-corp-btn') as HTMLButtonElement;
    this.playerValEl = this.rootEl.querySelector('#ne-dev-player') as HTMLElement;
    this.camValEl = this.rootEl.querySelector('#ne-dev-cam') as HTMLElement;
    this.perfValEl = this.rootEl.querySelector('#ne-dev-perf') as HTMLElement;
    this.seedValEl = this.rootEl.querySelector('#ne-dev-seed') as HTMLElement;
    this.hintEl = this.rootEl.querySelector('#ne-dev-hint') as HTMLElement;

    this.freeCamBtnEl.addEventListener('click', () => this.toggleFreeCam());
    this.rootEl.querySelector('#ne-dev-hide-btn')!.addEventListener('click', () => this.toggleHud());
    this.rerollBtnEl.addEventListener('click', () => {
      if (!this.onRegenerateMap) return;
      const nextSeed = `sec-${Math.random().toString(16).slice(2, 8)}`;
      void this.onRegenerateMap({ seed: nextSeed });
    });
    this.corpBtnEl.addEventListener('click', () => {
      if (!this.onRegenerateMap) return;
      const cur = this.mapDef.layout?.corpTheme ?? 'KUROGANE';
      const nextCorp = CORP_THEMES[(CORP_THEMES.indexOf(cur) + 1) % CORP_THEMES.length];
      void this.onRegenerateMap({ seed: this.mapSeed ?? undefined, corpTheme: nextCorp });
    });

    this.syncUiState();
    this.updateSeedLabel();
  }

  public setMap(nextMap: MapDefinition): void {
    this.mapDef = nextMap;
    this.mapSeed = extractMapSeed(nextMap);
    this.updateSeedLabel();
  }

  public toggleFreeCam(): boolean {
    if (this._freeCamActive) {
      this.disableFreeCam();
    } else {
      this.enableFreeCam();
    }
    return this._freeCamActive;
  }

  public enableFreeCam(): void {
    if (this._freeCamActive) return;
    const anchor = this.camCtrl.getAnchor();
    this.anchorX = anchor.x;
    this.anchorZ = anchor.z;
    this.height = clamp(this.height, FREE_CAM_MIN_HEIGHT, FREE_CAM_MAX_HEIGHT);

    if (this.scene.fog instanceof THREE.Fog) {
      this.savedFogRange = { near: this.scene.fog.near, far: this.scene.fog.far };
      this.scene.fog.near = 140;
      this.scene.fog.far = 420;
    }

    this._freeCamActive = true;
    this.camCtrl.setFreeCamTransform(this.anchorX, this.anchorZ, this.height, FREE_CAM_FAR_PLANE);
    this.syncUiState();
  }

  public disableFreeCam(): void {
    if (!this._freeCamActive) return;
    this._freeCamActive = false;

    if (this.savedFogRange && this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = this.savedFogRange.near;
      this.scene.fog.far = this.savedFogRange.far;
      this.savedFogRange = null;
    }
    this.camCtrl.resetProjectionFar();
    this.syncUiState();
  }

  public toggleHud(): boolean {
    this._hudVisible = !this._hudVisible;
    this.syncUiState();
    return this._hudVisible;
  }

  /**
   * Handles global dev hotkeys (F8 debug HUD, F9 free-cam, Escape to exit free-cam).
   * Returns true if the event was consumed.
   */
  public handleKeyDown(e: KeyboardEvent): boolean {
    if (isEditableTarget(e.target)) return false;

    if (e.code === 'F9') {
      e.preventDefault();
      this.toggleFreeCam();
      return true;
    }
    if (e.code === 'F8') {
      e.preventDefault();
      this.toggleHud();
      return true;
    }
    if (e.code === 'Escape' && this._freeCamActive) {
      e.preventDefault();
      this.disableFreeCam();
      return true;
    }
    return false;
  }

  /**
   * Adjusts free-cam altitude with mouse wheel when free-cam is active.
   * Returns true if consumed.
   */
  public handleWheel(e: WheelEvent): boolean {
    if (!this._freeCamActive) return false;
    e.preventDefault();
    const step = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    this.height = clamp(this.height * step, FREE_CAM_MIN_HEIGHT, FREE_CAM_MAX_HEIGHT);
    return true;
  }

  /**
   * Advances free-cam movement and updates CameraController.
   * Returns the current free-cam world focus coordinates.
   */
  public updateFreeCam(dtSec: number, keys: ReadonlySet<string>): { x: number; z: number } {
    if (keys.has('KeyQ')) this.camCtrl.rotateYaw(FREE_CAM_YAW_SPEED * dtSec);
    if (keys.has('KeyE')) this.camCtrl.rotateYaw(-FREE_CAM_YAW_SPEED * dtSec);

    const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const right = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const { moveX, moveZ } = this.camCtrl.transformWASD(forward, right);

    const boosted = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const speed = boosted ? FREE_CAM_BOOST_SPEED : FREE_CAM_BASE_SPEED;
    this.anchorX += moveX * speed * dtSec;
    this.anchorZ += moveZ * speed * dtSec;

    const halfW = this.mapDef.bounds.width * 0.5 + FREE_CAM_BOUNDS_MARGIN;
    const halfD = this.mapDef.bounds.depth * 0.5 + FREE_CAM_BOUNDS_MARGIN;
    this.anchorX = clamp(this.anchorX, -halfW, halfW);
    this.anchorZ = clamp(this.anchorZ, -halfD, halfD);

    this.camCtrl.setFreeCamTransform(this.anchorX, this.anchorZ, this.height, FREE_CAM_FAR_PLANE);
    return { x: this.anchorX, z: this.anchorZ };
  }

  public updateHud(nowMs: number, telemetry: DevHudTelemetry): void {
    if (!this._hudVisible) return;
    if (nowMs - this.lastHudUpdateMs < HUD_UPDATE_INTERVAL_MS) return;
    this.lastHudUpdateMs = nowMs;

    const playerStr = telemetry.playerPos
      ? `${telemetry.playerPos.x.toFixed(1)}, ${telemetry.playerPos.z.toFixed(1)}`
      : '--';
    const camStr = `${telemetry.cameraPos.x.toFixed(1)}, ${telemetry.cameraPos.z.toFixed(1)} (h:${Math.round(
      telemetry.cameraHeight
    )}m)`;
    const tickStr = telemetry.tick !== null ? String(telemetry.tick) : '--';
    const perfStr = `${Math.round(telemetry.fps)} fps | tick ${tickStr}`;
    const sig = `${playerStr}|${camStr}|${perfStr}`;
    if (sig === this.prevSignature) return;
    this.prevSignature = sig;

    this.playerValEl.textContent = playerStr;
    this.camValEl.textContent = camStr;
    this.perfValEl.textContent = perfStr;
  }

  private updateSeedLabel(): void {
    const dims = `${this.mapDef.bounds.width}x${this.mapDef.bounds.depth}m`;
    const corp = this.mapDef.layout?.corpTheme ? ` • ${this.mapDef.layout.corpTheme}` : '';
    this.seedValEl.textContent = this.mapSeed
      ? `${this.mapSeed}${corp} (${dims})`
      : `N/A (${this.mapDef.id}, ${dims})`;
  }

  private syncUiState(): void {
    this.panelEl.classList.toggle('hidden', !this._hudVisible);
    this.freeCamBtnEl.classList.toggle('active', this._freeCamActive);
    this.hintEl.classList.toggle('hidden', !this._freeCamActive);
  }
}
