import './devTools.css';
import * as THREE from 'three';
import {
  CORP_THEMES,
  SKELETON_STYLES,
  type CorpTheme,
  type MapDefinition,
  type SkeletonStyle,
} from '@neon-extract/shared';
import type { CameraController } from '../engine/CameraController.js';

const FREE_CAM_BASE_SPEED = 55; // m/s normal fly speed
const FREE_CAM_BOOST_SPEED = 180; // m/s Shift-boost speed (~3s across a 540m map)
const FREE_CAM_YAW_SPEED = 2.1; // rad/s Q/E rotation
const FREE_CAM_DEFAULT_HEIGHT = 48;
const FREE_CAM_MIN_HEIGHT = 14;
const FREE_CAM_MAX_HEIGHT = 220;
const FREE_CAM_BOUNDS_MARGIN = 80;
const FREE_CAM_FAR_PLANE = 640;
const HUD_UPDATE_INTERVAL_MS = 80;
const MINIMAP_SIZE = 224;

export interface DevHudTelemetry {
  fps: number;
  tick: number | null;
  playerPos: { x: number; z: number } | null;
  cameraPos: { x: number; z: number };
  cameraHeight: number;
}

export interface DevRegenerateOptions {
  seed?: string;
  corpTheme?: CorpTheme;
  skeletonStyle?: SkeletonStyle;
  hasBulkhead?: boolean;
  hasRail?: boolean;
  railCrossesHighway?: boolean;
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

const CORP_MAP_COLOR: Record<CorpTheme, string> = {
  KUROGANE: '#22d3ee',
  VANGUARD: '#f97316',
  AEGIS: '#eab308',
};

/**
 * Dev-only inspection tools gated behind `?dev=1` or `import.meta.env.DEV`:
 * - Free-Cam (F9): fly across 540m+ maps with WASD + Shift boost, Q/E or MMB yaw, Wheel altitude.
 * - Direct Map Generator controls: exact Seed input, SkeletonStyle selector, Corp selector, Bulkhead toggle.
 * - Interactive 2D Click-to-Fly Minimap + altitude presets to inspect any road bend, railway, or block instantly.
 */
export class DevTools {
  private readonly scene: THREE.Scene;
  private readonly camCtrl: CameraController;

  private mapDef: MapDefinition;
  private mapSeed: string | null;

  private _freeCamActive = false;
  private _hudVisible = true;
  private _minimapVisible = true;
  private anchorX = 0;
  private anchorZ = 0;
  private height = FREE_CAM_DEFAULT_HEIGHT;
  private savedFogRange: { near: number; far: number } | null = null;
  private lastHudUpdateMs = 0;
  private prevSignature = '';

  private readonly rootEl: HTMLDivElement;
  private readonly panelEl: HTMLDivElement;
  private readonly freeCamBtnEl: HTMLButtonElement;
  private readonly minimapBtnEl: HTMLButtonElement;
  private readonly rerollBtnEl: HTMLButtonElement;
  private readonly seedInputEl: HTMLInputElement;
  private readonly styleSelectEl: HTMLSelectElement;
  private readonly corpSelectEl: HTMLSelectElement;
  private readonly bulkheadSelectEl: HTMLSelectElement;
  private readonly railSelectEl: HTMLSelectElement;
  private readonly playerValEl: HTMLElement;
  private readonly camValEl: HTMLElement;
  private readonly perfValEl: HTMLElement;
  private readonly layoutValEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly minimapWrapEl: HTMLDivElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapBaseCanvas: HTMLCanvasElement;
  private readonly onRegenerateMap?: (opts: DevRegenerateOptions) => Promise<void>;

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
    onRegenerateMap?: (opts: DevRegenerateOptions) => Promise<void>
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
            <button type="button" class="dev-hud-pill" id="ne-dev-map-btn" title="Toggle 2D Click-to-Fly Minimap">MAP</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-freecam-btn" title="Toggle Free-Cam (F9)">[F9] CAM</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-hide-btn" title="Hide Debug HUD (F8)">[F8]</button>
          </div>
        </div>
        <div class="dev-hud-grid">
          <span class="dev-hud-lbl">PLAYER</span><span class="dev-hud-val" id="ne-dev-player">--</span>
          <span class="dev-hud-lbl">CAMERA</span><span class="dev-hud-val" id="ne-dev-cam">0.0, 0.0</span>
          <span class="dev-hud-lbl">PERF</span><span class="dev-hud-val" id="ne-dev-perf">-- fps | tick --</span>
          <span class="dev-hud-lbl">LAYOUT</span><span class="dev-hud-val" id="ne-dev-layout">--</span>
        </div>
        <div class="dev-hud-controls">
          <div class="dev-hud-row">
            <input type="text" class="dev-hud-input" id="ne-dev-seed-input" placeholder="seed..." title="Enter exact seed and press GO" />
            <button type="button" class="dev-hud-pill" id="ne-dev-go-btn" title="Load entered seed with selected options">GO</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-reroll-btn" title="Generate new random seed with selected options">REROLL</button>
          </div>
          <div class="dev-hud-row">
            <select class="dev-hud-select" id="ne-dev-style-sel" title="Skeleton Archetype">
              <option value="AUTO">STYLE: AUTO</option>
              ${SKELETON_STYLES.map((s) => `<option value="${s}">${s}</option>`).join('')}
            </select>
          </div>
          <div class="dev-hud-row">
            <select class="dev-hud-select" id="ne-dev-corp-sel" title="Dominant Corp Theme">
              ${CORP_THEMES.map((c) => `<option value="${c}">${c}</option>`).join('')}
            </select>
            <select class="dev-hud-select" id="ne-dev-bh-sel" title="North Bulkhead Wall">
              <option value="AUTO">BH: AUTO</option>
              <option value="ON">BH: ON</option>
              <option value="OFF">BH: OFF</option>
            </select>
            <select class="dev-hud-select" id="ne-dev-rail-sel" title="Freight Rail Corridor">
              <option value="AUTO">RAIL: AUTO</option>
              <option value="CROSS">RAIL: CROSS</option>
              <option value="PARALLEL">RAIL: PARALLEL</option>
              <option value="OFF">RAIL: OFF</option>
            </select>
          </div>
        </div>
        <div class="dev-hud-minimap-wrap" id="ne-dev-minimap-wrap">
          <canvas class="dev-hud-minimap" id="ne-dev-minimap" width="${MINIMAP_SIZE}" height="${MINIMAP_SIZE}"></canvas>
          <div class="dev-hud-row">
            <button type="button" class="dev-hud-pill" id="ne-dev-alt-220" title="Top-down overview (220m)">220m</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-alt-90" title="District inspection (90m)">90m</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-alt-34" title="Street level (34m)">34m</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-center" title="Jump Free-Cam to map center">CENTER</button>
          </div>
          <div class="dev-hud-row">
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-hub" title="Jump to Highway Bend / Hub">HUB</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-rail" title="Jump to Freight Rail">RAIL</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-plaza" title="Jump to Civic Plaza">PLAZA</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-comp" title="Cycle jump across Mega-Compounds">COMP</button>
          </div>
          <div class="dev-hud-minimap-note">Click minimap to fly Free-Cam there</div>
        </div>
        <div class="dev-hud-hint hidden" id="ne-dev-hint">WASD Fly &bull; Shift Boost &bull; Q/E or MMB Yaw &bull; Wheel Alt &bull; Esc Exit</div>
      </div>
    `;
    container.appendChild(this.rootEl);

    this.panelEl = this.rootEl.querySelector('#ne-dev-panel') as HTMLDivElement;
    this.freeCamBtnEl = this.rootEl.querySelector('#ne-dev-freecam-btn') as HTMLButtonElement;
    this.minimapBtnEl = this.rootEl.querySelector('#ne-dev-map-btn') as HTMLButtonElement;
    this.rerollBtnEl = this.rootEl.querySelector('#ne-dev-reroll-btn') as HTMLButtonElement;
    this.seedInputEl = this.rootEl.querySelector('#ne-dev-seed-input') as HTMLInputElement;
    this.styleSelectEl = this.rootEl.querySelector('#ne-dev-style-sel') as HTMLSelectElement;
    this.corpSelectEl = this.rootEl.querySelector('#ne-dev-corp-sel') as HTMLSelectElement;
    this.bulkheadSelectEl = this.rootEl.querySelector('#ne-dev-bh-sel') as HTMLSelectElement;
    this.railSelectEl = this.rootEl.querySelector('#ne-dev-rail-sel') as HTMLSelectElement;
    this.playerValEl = this.rootEl.querySelector('#ne-dev-player') as HTMLElement;
    this.camValEl = this.rootEl.querySelector('#ne-dev-cam') as HTMLElement;
    this.perfValEl = this.rootEl.querySelector('#ne-dev-perf') as HTMLElement;
    this.layoutValEl = this.rootEl.querySelector('#ne-dev-layout') as HTMLElement;
    this.hintEl = this.rootEl.querySelector('#ne-dev-hint') as HTMLElement;
    this.minimapWrapEl = this.rootEl.querySelector('#ne-dev-minimap-wrap') as HTMLDivElement;
    this.minimapCanvas = this.rootEl.querySelector('#ne-dev-minimap') as HTMLCanvasElement;
    this.minimapBaseCanvas = document.createElement('canvas');
    this.minimapBaseCanvas.width = MINIMAP_SIZE;
    this.minimapBaseCanvas.height = MINIMAP_SIZE;

    this.freeCamBtnEl.addEventListener('click', () => this.toggleFreeCam());
    this.minimapBtnEl.addEventListener('click', () => {
      this._minimapVisible = !this._minimapVisible;
      this.syncUiState();
      if (this._minimapVisible) this.renderMinimapOverlay();
    });
    this.rootEl.querySelector('#ne-dev-hide-btn')!.addEventListener('click', () => this.toggleHud());

    const triggerRegen = (overrideSeed?: string): void => {
      if (!this.onRegenerateMap) return;
      const seed = (overrideSeed ?? this.seedInputEl.value).trim() || undefined;
      const corpTheme = this.corpSelectEl.value as CorpTheme;
      const styleVal = this.styleSelectEl.value;
      const skeletonStyle =
        styleVal !== 'AUTO' ? (styleVal as SkeletonStyle) : undefined;
      const bhVal = this.bulkheadSelectEl.value;
      const hasBulkhead = bhVal === 'ON' ? true : bhVal === 'OFF' ? false : undefined;
      const railVal = this.railSelectEl.value;
      const hasRail =
        railVal === 'CROSS' || railVal === 'PARALLEL'
          ? true
          : railVal === 'OFF'
            ? false
            : undefined;
      const railCrossesHighway =
        railVal === 'CROSS' ? true : railVal === 'PARALLEL' ? false : undefined;
      void this.onRegenerateMap({
        seed,
        corpTheme,
        skeletonStyle,
        hasBulkhead,
        hasRail,
        railCrossesHighway,
      });
    };

    this.rootEl.querySelector('#ne-dev-go-btn')!.addEventListener('click', () => triggerRegen());
    this.seedInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerRegen();
      }
    });
    this.rerollBtnEl.addEventListener('click', () => {
      const nextSeed = `sec-${Math.random().toString(16).slice(2, 8)}`;
      triggerRegen(nextSeed);
    });
    this.styleSelectEl.addEventListener('change', () => triggerRegen());
    this.corpSelectEl.addEventListener('change', () => triggerRegen());
    this.bulkheadSelectEl.addEventListener('change', () => triggerRegen());
    this.railSelectEl.addEventListener('change', () => triggerRegen());

    const jumpCam = (x: number, z: number, alt?: number): void => {
      if (!this._freeCamActive) this.enableFreeCam();
      this.anchorX = x;
      this.anchorZ = z;
      if (alt !== undefined) this.height = clamp(alt, FREE_CAM_MIN_HEIGHT, FREE_CAM_MAX_HEIGHT);
      this.camCtrl.setFreeCamTransform(this.anchorX, this.anchorZ, this.height, FREE_CAM_FAR_PLANE);
      this.renderMinimapOverlay();
    };

    this.rootEl.querySelector('#ne-dev-alt-220')!.addEventListener('click', () =>
      jumpCam(this.anchorX, this.anchorZ, 220)
    );
    this.rootEl.querySelector('#ne-dev-alt-90')!.addEventListener('click', () =>
      jumpCam(this.anchorX, this.anchorZ, 90)
    );
    this.rootEl.querySelector('#ne-dev-alt-34')!.addEventListener('click', () =>
      jumpCam(this.anchorX, this.anchorZ, 34)
    );
    this.rootEl.querySelector('#ne-dev-center')!.addEventListener('click', () =>
      jumpCam(0, 0, this.height)
    );

    let compJumpIdx = 0;
    this.rootEl.querySelector('#ne-dev-jump-hub')!.addEventListener('click', () => {
      const hwy = this.mapDef.layout?.arteries.find((a) => a.kind === 'HIGHWAY');
      const pt = hwy && hwy.points.length >= 3 ? hwy.points[1] : { x: 0, z: 0 };
      jumpCam(pt.x, pt.z, 75);
    });
    this.rootEl.querySelector('#ne-dev-jump-rail')!.addEventListener('click', () => {
      const rail = this.mapDef.layout?.arteries.find((a) => a.kind === 'FREIGHT_RAIL');
      if (!rail || rail.points.length < 2) return;
      const a = rail.points[0];
      const b = rail.points[1];
      jumpCam((a.x + b.x) * 0.5, (a.z + b.z) * 0.5, 85);
    });
    this.rootEl.querySelector('#ne-dev-jump-plaza')!.addEventListener('click', () => {
      const pl = this.mapDef.layout?.plazas?.[0];
      if (!pl) return;
      jumpCam(pl.x, pl.z, 65);
    });
    this.rootEl.querySelector('#ne-dev-jump-comp')!.addEventListener('click', () => {
      const comps = this.mapDef.layout?.cityBlocks.filter((b) => b.archetype === 'COMPOUND') ?? [];
      if (comps.length === 0) return;
      const target = comps[compJumpIdx % comps.length];
      compJumpIdx++;
      jumpCam(target.centroid.x, target.centroid.z, 85);
    });

    this.minimapCanvas.addEventListener('click', (e) => {
      const rect = this.minimapCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const nz = (e.clientY - rect.top) / rect.height;
      const wx = (nx - 0.5) * this.mapDef.bounds.width;
      const wz = (nz - 0.5) * this.mapDef.bounds.depth;
      jumpCam(wx, wz);
    });

    this.syncControlsFromMap();
    this.rebuildMinimapBase();
    this.renderMinimapOverlay();
    this.syncUiState();
  }

  public setMap(nextMap: MapDefinition): void {
    this.mapDef = nextMap;
    this.mapSeed = extractMapSeed(nextMap);
    this.syncControlsFromMap();
    this.rebuildMinimapBase();
    this.renderMinimapOverlay();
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
    this.renderMinimapOverlay();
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

  public handleWheel(e: WheelEvent): boolean {
    if (!this._freeCamActive) return false;
    e.preventDefault();
    const step = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    this.height = clamp(this.height * step, FREE_CAM_MIN_HEIGHT, FREE_CAM_MAX_HEIGHT);
    return true;
  }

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

    if (this._minimapVisible) {
      this.renderMinimapOverlay(telemetry.cameraPos.x, telemetry.cameraPos.z, telemetry.playerPos);
    }
  }

  private syncControlsFromMap(): void {
    this.seedInputEl.value = this.mapSeed ?? '';
    const layout = this.mapDef.layout;
    if (layout) {
      this.corpSelectEl.value = layout.corpTheme;
      const railTag = layout.arteries.some((a) => a.kind === 'FREIGHT_RAIL') ? 'RAIL' : 'NO-RAIL';
      const bhTag = layout.bulkheadEdge ? 'BH' : 'NO-BH';
      const hasSuperMega = layout.cityBlocks.some((b) => b.compoundTier === 'SUPER_MEGA');
      const hasRareAegisMega =
        layout.corpTheme === 'AEGIS' &&
        layout.cityBlocks.some((b) => b.compoundTier === 'MEGA');
      const rareTag = hasSuperMega ? ' | ★MEGA-MEGA' : hasRareAegisMega ? ' | ★RARE-MEGA' : '';
      this.layoutValEl.textContent = `${layout.skeletonStyle} | ${bhTag} | ${railTag}${rareTag}`;
    } else {
      this.layoutValEl.textContent = `${this.mapDef.id} (${this.mapDef.bounds.width}x${this.mapDef.bounds.depth}m)`;
    }
  }

  private rebuildMinimapBase(): void {
    const ctx = this.minimapBaseCanvas.getContext('2d');
    if (!ctx) return;
    const S = MINIMAP_SIZE;
    const hw = this.mapDef.bounds.width * 0.5;
    const hd = this.mapDef.bounds.depth * 0.5;
    const sx = (x: number): number => ((x + hw) / this.mapDef.bounds.width) * S;
    const sz = (z: number): number => ((z + hd) / this.mapDef.bounds.depth) * S;
    const scale = S / Math.max(this.mapDef.bounds.width, this.mapDef.bounds.depth);

    ctx.fillStyle = '#0a0f17';
    ctx.fillRect(0, 0, S, S);

    const layout = this.mapDef.layout;
    if (layout) {
      // Arteries
      for (const art of layout.arteries) {
        ctx.beginPath();
        art.points.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(sx(p.x), sz(p.z));
          else ctx.lineTo(sx(p.x), sz(p.z));
        });
        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#334155' : '#4a3d36';
        ctx.lineWidth = Math.max(2, art.width * scale);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'butt';
        ctx.stroke();

        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#f59e0b' : '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.setLineDash(art.kind === 'HIGHWAY' ? [4, 4] : [2, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // City Utilities
      for (const u of layout.cityUtilities) {
        if (u.polygon && u.polygon.length >= 3) {
          ctx.beginPath();
          u.polygon.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(sx(p.x), sz(p.z));
            else ctx.lineTo(sx(p.x), sz(p.z));
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(251, 146, 60, 0.22)';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(sx(u.x), sz(u.z), Math.max(2.5, (u.pitRadius || u.radius * 0.4) * scale), 0, Math.PI * 2);
        ctx.fillStyle = u.pitRadius > 0 ? '#020617' : '#fb923c';
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1;
        ctx.fill();
        ctx.stroke();
      }

      // Civic Plazas
      for (const pl of layout.plazas ?? []) {
        ctx.beginPath();
        pl.polygon.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(sx(p.x), sz(p.z));
          else ctx.lineTo(sx(p.x), sz(p.z));
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.fill();
        ctx.stroke();
      }

      // City Blocks
      const corpCol = CORP_MAP_COLOR[layout.corpTheme];
      for (const cb of layout.cityBlocks) {
        ctx.beginPath();
        cb.polygon.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(sx(p.x), sz(p.z));
          else ctx.lineTo(sx(p.x), sz(p.z));
        });
        ctx.closePath();
        if (cb.archetype === 'COMPOUND') {
          const isSuperMega = cb.compoundTier === 'SUPER_MEGA';
          const isRareAegisMega = layout.corpTheme === 'AEGIS' && cb.compoundTier === 'MEGA';
          const isRare = isSuperMega || isRareAegisMega;
          ctx.fillStyle = isRare ? 'rgba(88, 28, 135, 0.45)' : 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle = isRare ? '#f472b6' : corpCol;
          ctx.lineWidth = isRare ? 2.4 : 1.4;
          ctx.fill();
          ctx.stroke();
          if (isRare) {
            ctx.fillStyle = '#f9a8d4';
            ctx.font = 'bold 8px Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.fillText(isSuperMega ? 'MEGA+' : 'MEGA', sx(cb.centroid.x), sz(cb.centroid.z) + 3);
          }
          continue;
        } else {
          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 0.7;
        }
        ctx.fill();
        ctx.stroke();
      }

      // Bulkhead highlight on North edge
      if (layout.bulkheadEdge === 'N') {
        ctx.fillStyle = '#ff2e4c';
        ctx.fillRect(0, 0, S, 4);
      }
    }

    // Solid FULL_WALL buildings
    ctx.fillStyle = '#64748b';
    for (const b of this.mapDef.blocks) {
      if (b.coverType !== 'FULL_WALL') continue;
      if (b.meshId.includes('wall') || b.meshId.includes('bulkhead') || b.meshId.includes('barrier')) continue;
      ctx.save();
      ctx.translate(sx(b.x), sz(b.z));
      ctx.rotate(-b.rotationY);
      ctx.fillRect(
        (-b.width * 0.5) * scale,
        (-b.depth * 0.5) * scale,
        Math.max(1.5, b.width * scale),
        Math.max(1.5, b.depth * scale)
      );
      ctx.restore();
    }

    // Skybridges
    if (layout) {
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.5;
      for (const sb of layout.skybridges ?? []) {
        const ux = Math.cos(sb.rotationY) * sb.length * 0.5;
        const uz = -Math.sin(sb.rotationY) * sb.length * 0.5;
        ctx.beginPath();
        ctx.moveTo(sx(sb.x - ux), sz(sb.z - uz));
        ctx.lineTo(sx(sb.x + ux), sz(sb.z + uz));
        ctx.stroke();
      }
    }
  }

  private renderMinimapOverlay(
    camX = this.anchorX,
    camZ = this.anchorZ,
    playerPos: { x: number; z: number } | null = null
  ): void {
    const ctx = this.minimapCanvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(this.minimapBaseCanvas, 0, 0);

    const S = MINIMAP_SIZE;
    const hw = this.mapDef.bounds.width * 0.5;
    const hd = this.mapDef.bounds.depth * 0.5;
    const sx = (x: number): number => ((x + hw) / this.mapDef.bounds.width) * S;
    const sz = (z: number): number => ((z + hd) / this.mapDef.bounds.depth) * S;

    if (playerPos) {
      ctx.beginPath();
      ctx.arc(sx(playerPos.x), sz(playerPos.z), 3, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.fill();
    }

    // Camera crosshair
    const cx = clamp(sx(camX), 2, S - 2);
    const cz = clamp(sz(camZ), 2, S - 2);
    ctx.strokeStyle = '#ff9633';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cz);
    ctx.lineTo(cx + 5, cz);
    ctx.moveTo(cx, cz - 5);
    ctx.lineTo(cx, cz + 5);
    ctx.stroke();
  }

  private syncUiState(): void {
    this.panelEl.classList.toggle('hidden', !this._hudVisible);
    this.freeCamBtnEl.classList.toggle('active', this._freeCamActive);
    this.minimapBtnEl.classList.toggle('active', this._minimapVisible);
    this.minimapWrapEl.classList.toggle('hidden', !this._minimapVisible);
    this.hintEl.classList.toggle('hidden', !this._freeCamActive);
  }
}
