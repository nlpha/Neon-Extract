import './devTools.css';
import * as THREE from 'three';
import {
  CORP_THEMES,
  SKELETON_STYLES,
  pointInPolygon,
  type BrutalistBlockLayout,
  type CorpTheme,
  type MapDefinition,
  type SkeletonStyle,
} from '@neon-extract/shared';
import {
  analyzeMapScale,
  findNearestComplex,
  ScaleRulerOverlay,
  type FusedBuildingComplex,
  type MapScaleAnalysis,
} from './ScaleInspector.js';

import type { CameraController } from '../engine/CameraController.js';

const FREE_CAM_BASE_SPEED = 65; // m/s normal fly speed
const FREE_CAM_BOOST_SPEED = 240; // m/s Shift-boost speed (~3.3s across an 800m map)
const FREE_CAM_YAW_SPEED = 2.1; // rad/s Q/E rotation
const FREE_CAM_DEFAULT_HEIGHT = 56;
const FREE_CAM_MIN_HEIGHT = 14;
const FREE_CAM_MAX_HEIGHT = 360;
const FREE_CAM_BOUNDS_MARGIN = 90;
const FREE_CAM_FAR_PLANE = 1180;
const HUD_UPDATE_INTERVAL_MS = 80;
const MINIMAP_RES = 640;
const LAST_VIEW_STORAGE_KEY = 'ne:dev:lastView';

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
  forceLocal?: boolean;
}

export interface DevToolsCallbacks {
  onToggleLocalWalk?: () => Promise<void> | void;
  onTeleportPlayer?: (wx: number, wz: number) => Promise<void> | void;
  onToggleFullBright?: () => boolean;
  isLocalWalkActive?: () => boolean;
  isFullBrightActive?: () => boolean;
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

const BLOCK_LAYOUT_BADGE: Record<BrutalistBlockLayout, { tag: string; color: string }> = {
  MONOLITH_SLAB: { tag: 'MON', color: '#60a5fa' },
  SERVICE_TRENCH: { tag: 'TRN', color: '#c084fc' },
  INDUSTRIAL_YARD: { tag: 'YRD', color: '#fbbf24' },
  GREEDY_FALLBACK: { tag: 'GRD', color: '#94a3b8' },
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
  private isLocalSandboxMap = false;
  private scaleAnalysis: MapScaleAnalysis;
  private nearestComplex: FusedBuildingComplex | null = null;
  private readonly scaleRuler: ScaleRulerOverlay;
  private readonly callbacks?: DevToolsCallbacks;

  private _freeCamActive = false;
  private _hudVisible = true;
  private _minimapVisible = true;
  private _minimapExpanded = false;
  private anchorX = 0;
  private anchorZ = 0;
  private height = FREE_CAM_DEFAULT_HEIGHT;
  private baseFogRange: { near: number; far: number } | null = null;
  private lastHudUpdateMs = 0;
  private prevSignature = '';

  private readonly rootEl: HTMLDivElement;
  private readonly panelEl: HTMLDivElement;
  private readonly syncBannerEl: HTMLDivElement;
  private readonly syncTextEl: HTMLElement;
  private readonly syncLocalBtnEl: HTMLButtonElement;
  private readonly walkBtnEl: HTMLButtonElement;
  private readonly rulerBtnEl: HTMLButtonElement;
  private readonly brightBtnEl: HTMLButtonElement;
  private readonly freeCamBtnEl: HTMLButtonElement;
  private readonly minimapBtnEl: HTMLButtonElement;
  private readonly rerollBtnEl: HTMLButtonElement;
  private readonly seedInputEl: HTMLInputElement;
  private readonly styleSelectEl: HTMLSelectElement;
  private readonly corpSelectEl: HTMLSelectElement;
  private readonly bulkheadSelectEl: HTMLSelectElement;
  private readonly railSelectEl: HTMLSelectElement;
  private readonly viewInputEl: HTMLInputElement;
  private readonly viewCopyBtnEl: HTMLButtonElement;
  private readonly playerValEl: HTMLElement;
  private readonly camValEl: HTMLElement;
  private readonly perfValEl: HTMLElement;
  private readonly layoutValEl: HTMLElement;
  private readonly blockValEl: HTMLElement;
  private readonly bldgValEl: HTMLElement;
  private readonly scaleValEl: HTMLElement;
  private readonly zoom1BtnEl: HTMLButtonElement;
  private readonly zoom2BtnEl: HTMLButtonElement;
  private readonly zoom3BtnEl: HTMLButtonElement;
  private readonly hintEl: HTMLElement;
  private readonly minimapWrapEl: HTMLDivElement;
  private readonly minimapExpandBtnEl: HTMLButtonElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapBaseCanvas: HTMLCanvasElement;
  private readonly onRegenerateMap?: (opts: DevRegenerateOptions) => Promise<void>;
  private lastSavedViewMs = 0;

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
    onRegenerateMap?: (opts: DevRegenerateOptions) => Promise<void>,
    callbacks?: DevToolsCallbacks
  ) {
    this.scene = scene;
    this.camCtrl = camCtrl;
    this.mapDef = initialMap;
    this.mapSeed = extractMapSeed(initialMap);
    this.onRegenerateMap = onRegenerateMap;
    this.callbacks = callbacks;
    if (scene.fog instanceof THREE.Fog) {
      this.baseFogRange = { near: scene.fog.near, far: scene.fog.far };
    }
    this.scaleAnalysis = analyzeMapScale(initialMap, false);
    this.scaleRuler = new ScaleRulerOverlay(container, scene);

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'dev-hud-root';
    this.rootEl.innerHTML = `
      <div class="dev-hud-panel" id="ne-dev-panel">
        <div class="dev-hud-header">
          <span class="dev-hud-title">DEV INSPECTOR</span>
          <div class="dev-hud-actions">
            <button type="button" class="dev-hud-pill accent-green" id="ne-dev-walk-btn" title="Walk your 1.56m character locally on the latest client code (no server restart needed)">WALK</button>
            <button type="button" class="dev-hud-pill accent-cyan" id="ne-dev-ruler-btn" title="Toggle 3D Meter Grid, 22x15m Old-Building Ref & Live Building Dimensions (F7)">[F7] RULER</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-bright-btn" title="Toggle Full-Bright vs 30m FOV Cone in Walk/Showcase (V)">BRIGHT</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-map-btn" title="Toggle 2D Click-to-Fly Minimap">MAP</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-freecam-btn" title="Toggle Free-Cam (F9)">[F9] CAM</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-hide-btn" title="Hide Debug HUD (F8)">[F8]</button>
          </div>
        </div>
        <div class="dev-sync-banner synced" id="ne-dev-sync-banner">
          <span id="ne-dev-sync-text">● CHECKING MAP...</span>
          <button type="button" class="dev-hud-pill accent-green" id="ne-dev-sync-local-btn" title="Generate map directly from latest TypeScript code in browser">LOAD LATEST CODE</button>
        </div>
        <div class="dev-hud-grid">
          <span class="dev-hud-lbl">PLAYER</span><span class="dev-hud-val" id="ne-dev-player">--</span>
          <span class="dev-hud-lbl">CAMERA</span><span class="dev-hud-val" id="ne-dev-cam">0.0, 0.0</span>
          <span class="dev-hud-lbl">PERF</span><span class="dev-hud-val" id="ne-dev-perf">-- fps | tick --</span>
          <span class="dev-hud-lbl">LAYOUT</span><span class="dev-hud-val" id="ne-dev-layout">--</span>
          <span class="dev-hud-lbl">BLOCK</span><span class="dev-hud-val" id="ne-dev-block">--</span>
          <span class="dev-hud-lbl">BLDG</span><span class="dev-hud-val" id="ne-dev-bldg" style="color:#67e8f9">--</span>
          <span class="dev-hud-lbl">SCALE</span><span class="dev-hud-val" id="ne-dev-scale" style="color:#cbd5e1">--</span>
        </div>
        <div class="dev-hud-controls">
          <div class="dev-hud-row">
            <span class="dev-hud-lbl" style="min-width:46px">ZOOM</span>
            <button type="button" class="dev-hud-pill active" id="ne-dev-zoom-1" title="Standard gameplay camera height (20.5m)">1x (20m)</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-zoom-2" title="Wide street comparison height while walking (37m)">1.8x (37m)</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-zoom-3" title="Full Hong Kong block view while walking character (55m)">2.7x (55m)</button>
            <button type="button" class="dev-hud-pill accent-green" id="ne-dev-tp-btn" title="Teleport 1.56m player to current camera position (or Shift+Click minimap)">TP HERE</button>
          </div>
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
          <div class="dev-hud-row">
            <input type="text" class="dev-hud-input" id="ne-dev-view-input" placeholder="Paste view bookmark..." title="Paste copied view string (seed, style, corp, bh, rail, x, z, h, yaw) and click LOAD" />
            <button type="button" class="dev-hud-pill" id="ne-dev-view-load" title="Load pasted view bookmark">LOAD</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-view-copy" title="Copy current seed + camera bookmark to clipboard">COPY</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-view-last" title="Restore last inspected view from localStorage">LAST</button>
          </div>
        </div>
        <div class="dev-hud-minimap-wrap" id="ne-dev-minimap-wrap">
          <canvas class="dev-hud-minimap" id="ne-dev-minimap" width="${MINIMAP_RES}" height="${MINIMAP_RES}"></canvas>
          <div class="dev-hud-legend">
            <span><i style="background:#f59e0b"></i>HWY</span>
            <span><i style="background:#94a3b8"></i>BLVD</span>
            <span><i style="background:#60a5fa"></i>MON</span>
            <span><i style="background:#c084fc"></i>TRN</span>
            <span><i style="background:#fbbf24"></i>YRD</span>
            <span><i style="background:#f8fafc"></i>BRIDGE</span>
          </div>
          <div class="dev-hud-row">
            <button type="button" class="dev-hud-pill" id="ne-dev-alt-220" title="Full 800m city overview (320m)">320m</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-alt-90" title="District inspection (110m)">110m</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-alt-34" title="Street level (34m)">34m</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-center" title="Jump Free-Cam to map center">CENTER</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-map-expand" title="Toggle large minimap (480px)">2x</button>
          </div>
          <div class="dev-hud-row">
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-hub" title="Jump to Highway Bend / Hub">HUB</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-rail" title="Jump to Freight Rail">RAIL</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-plaza" title="Jump to Civic Plaza">PLAZA</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-comp" title="Cycle jump across Mega-Compounds">COMP</button>
          </div>
          <div class="dev-hud-row">
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-monolith" title="Cycle jump across MONOLITH_SLAB blocks (CANYON_CORE)">MONOLITH</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-trench" title="Cycle jump across SERVICE_TRENCH blocks (SPRAWL_MAZE)">TRENCH</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-yard" title="Cycle jump across INDUSTRIAL_YARD blocks (CARGO_FRINGE)">YARD</button>
          </div>
          <div class="dev-hud-minimap-note">Click = Fly Cam &bull; Shift+Click = Teleport Player</div>
        </div>
        <div class="dev-hud-hint hidden" id="ne-dev-hint">WASD Fly &bull; Shift Boost &bull; Q/E or MMB Yaw &bull; Wheel Alt &bull; F7 Ruler &bull; Esc Exit</div>
      </div>
    `;
    container.appendChild(this.rootEl);

    this.panelEl = this.rootEl.querySelector('#ne-dev-panel') as HTMLDivElement;
    this.syncBannerEl = this.rootEl.querySelector('#ne-dev-sync-banner') as HTMLDivElement;
    this.syncTextEl = this.rootEl.querySelector('#ne-dev-sync-text') as HTMLElement;
    this.syncLocalBtnEl = this.rootEl.querySelector('#ne-dev-sync-local-btn') as HTMLButtonElement;
    this.walkBtnEl = this.rootEl.querySelector('#ne-dev-walk-btn') as HTMLButtonElement;
    this.rulerBtnEl = this.rootEl.querySelector('#ne-dev-ruler-btn') as HTMLButtonElement;
    this.brightBtnEl = this.rootEl.querySelector('#ne-dev-bright-btn') as HTMLButtonElement;
    this.freeCamBtnEl = this.rootEl.querySelector('#ne-dev-freecam-btn') as HTMLButtonElement;
    this.minimapBtnEl = this.rootEl.querySelector('#ne-dev-map-btn') as HTMLButtonElement;
    this.rerollBtnEl = this.rootEl.querySelector('#ne-dev-reroll-btn') as HTMLButtonElement;
    this.seedInputEl = this.rootEl.querySelector('#ne-dev-seed-input') as HTMLInputElement;
    this.styleSelectEl = this.rootEl.querySelector('#ne-dev-style-sel') as HTMLSelectElement;
    this.corpSelectEl = this.rootEl.querySelector('#ne-dev-corp-sel') as HTMLSelectElement;
    this.bulkheadSelectEl = this.rootEl.querySelector('#ne-dev-bh-sel') as HTMLSelectElement;
    this.railSelectEl = this.rootEl.querySelector('#ne-dev-rail-sel') as HTMLSelectElement;
    this.viewInputEl = this.rootEl.querySelector('#ne-dev-view-input') as HTMLInputElement;
    this.viewCopyBtnEl = this.rootEl.querySelector('#ne-dev-view-copy') as HTMLButtonElement;
    this.playerValEl = this.rootEl.querySelector('#ne-dev-player') as HTMLElement;
    this.camValEl = this.rootEl.querySelector('#ne-dev-cam') as HTMLElement;
    this.perfValEl = this.rootEl.querySelector('#ne-dev-perf') as HTMLElement;
    this.layoutValEl = this.rootEl.querySelector('#ne-dev-layout') as HTMLElement;
    this.blockValEl = this.rootEl.querySelector('#ne-dev-block') as HTMLElement;
    this.bldgValEl = this.rootEl.querySelector('#ne-dev-bldg') as HTMLElement;
    this.scaleValEl = this.rootEl.querySelector('#ne-dev-scale') as HTMLElement;
    this.zoom1BtnEl = this.rootEl.querySelector('#ne-dev-zoom-1') as HTMLButtonElement;
    this.zoom2BtnEl = this.rootEl.querySelector('#ne-dev-zoom-2') as HTMLButtonElement;
    this.zoom3BtnEl = this.rootEl.querySelector('#ne-dev-zoom-3') as HTMLButtonElement;
    this.hintEl = this.rootEl.querySelector('#ne-dev-hint') as HTMLElement;
    this.minimapWrapEl = this.rootEl.querySelector('#ne-dev-minimap-wrap') as HTMLDivElement;
    this.minimapExpandBtnEl = this.rootEl.querySelector('#ne-dev-map-expand') as HTMLButtonElement;
    this.minimapCanvas = this.rootEl.querySelector('#ne-dev-minimap') as HTMLCanvasElement;
    this.minimapBaseCanvas = document.createElement('canvas');
    this.minimapBaseCanvas.width = MINIMAP_RES;
    this.minimapBaseCanvas.height = MINIMAP_RES;

    this.walkBtnEl.addEventListener('click', () => {
      void Promise.resolve(this.callbacks?.onToggleLocalWalk?.()).then(() => this.syncUiState());
    });
    this.rulerBtnEl.addEventListener('click', () => {
      this.scaleRuler.toggle();
      this.syncUiState();
      this.renderMinimapOverlay();
    });
    this.brightBtnEl.addEventListener('click', () => {
      this.callbacks?.onToggleFullBright?.();
      this.syncUiState();
    });
    this.freeCamBtnEl.addEventListener('click', () => this.toggleFreeCam());
    this.minimapBtnEl.addEventListener('click', () => {
      this._minimapVisible = !this._minimapVisible;
      this.syncUiState();
      if (this._minimapVisible) this.renderMinimapOverlay();
    });
    this.minimapExpandBtnEl.addEventListener('click', () => {
      this._minimapExpanded = !this._minimapExpanded;
      this.syncUiState();
    });
    this.rootEl.querySelector('#ne-dev-hide-btn')!.addEventListener('click', () => this.toggleHud());

    const applyWalkZoom = (z: number): void => {
      this.camCtrl.setDevZoom(z);
      this.applyActiveFogRange();
      this.syncUiState();
    };
    this.zoom1BtnEl.addEventListener('click', () => applyWalkZoom(1.0));
    this.zoom2BtnEl.addEventListener('click', () => applyWalkZoom(1.8));
    this.zoom3BtnEl.addEventListener('click', () => applyWalkZoom(2.7));
    this.rootEl.querySelector('#ne-dev-tp-btn')!.addEventListener('click', () => {
      const target = this._freeCamActive
        ? { x: this.anchorX, z: this.anchorZ }
        : this.camCtrl.getAnchor();
      if (this._freeCamActive) this.disableFreeCam();
      void this.callbacks?.onTeleportPlayer?.(target.x, target.z);
    });

    const triggerRegen = (overrideSeed?: string, forceLocal = false): void => {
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
        forceLocal,
      });
    };

    this.syncLocalBtnEl.addEventListener('click', () => triggerRegen(undefined, true));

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

    const copyCurrentView = (): void => {
      const stateStr = this.serializeViewState();
      this.viewInputEl.value = stateStr;
      this.persistLastView(stateStr);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(stateStr).catch(() => undefined);
      }
      this.viewCopyBtnEl.textContent = 'COPIED';
      window.setTimeout(() => {
        this.viewCopyBtnEl.textContent = 'COPY';
      }, 1100);
    };

    this.viewCopyBtnEl.addEventListener('click', copyCurrentView);
    this.rootEl.querySelector('#ne-dev-view-load')!.addEventListener('click', () => {
      void this.applyViewState(this.viewInputEl.value);
    });
    this.viewInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.applyViewState(this.viewInputEl.value);
      }
    });
    this.rootEl.querySelector('#ne-dev-view-last')!.addEventListener('click', () => {
      try {
        const saved = window.localStorage.getItem(LAST_VIEW_STORAGE_KEY);
        if (saved) {
          this.viewInputEl.value = saved;
          void this.applyViewState(saved);
        }
      } catch {
        // Ignore storage restrictions
      }
    });

    const jumpCam = (x: number, z: number, alt?: number): void => {
      if (!this._freeCamActive) this.enableFreeCam();
      this.anchorX = x;
      this.anchorZ = z;
      if (alt !== undefined) this.height = clamp(alt, FREE_CAM_MIN_HEIGHT, FREE_CAM_MAX_HEIGHT);
      this.camCtrl.setFreeCamTransform(this.anchorX, this.anchorZ, this.height, FREE_CAM_FAR_PLANE);
      this.renderMinimapOverlay();
      this.persistLastView();
    };

    this.rootEl.querySelector('#ne-dev-alt-220')!.addEventListener('click', () =>
      jumpCam(this.anchorX, this.anchorZ, 320)
    );
    this.rootEl.querySelector('#ne-dev-alt-90')!.addEventListener('click', () =>
      jumpCam(this.anchorX, this.anchorZ, 110)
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

    const layoutJumpIdx: Record<string, number> = {
      MONOLITH_SLAB: 0,
      SERVICE_TRENCH: 0,
      INDUSTRIAL_YARD: 0,
    };
    const bindLayoutJump = (btnId: string, layoutKind: BrutalistBlockLayout, alt: number): void => {
      this.rootEl.querySelector(btnId)!.addEventListener('click', () => {
        const matches =
          this.mapDef.layout?.cityBlocks.filter(
            (b) => b.archetype === 'STREET' && b.blockLayout === layoutKind
          ) ?? [];
        if (matches.length === 0) return;
        const idx = layoutJumpIdx[layoutKind] ?? 0;
        const target = matches[idx % matches.length];
        layoutJumpIdx[layoutKind] = idx + 1;
        jumpCam(target.centroid.x, target.centroid.z, alt);
      });
    };
    bindLayoutJump('#ne-dev-jump-monolith', 'MONOLITH_SLAB', 74);
    bindLayoutJump('#ne-dev-jump-trench', 'SERVICE_TRENCH', 52);
    bindLayoutJump('#ne-dev-jump-yard', 'INDUSTRIAL_YARD', 62);

    this.minimapCanvas.addEventListener('click', (e) => {
      const rect = this.minimapCanvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const nz = (e.clientY - rect.top) / rect.height;
      const wx = (nx - 0.5) * this.mapDef.bounds.width;
      const wz = (nz - 0.5) * this.mapDef.bounds.depth;
      if (e.shiftKey && this.callbacks?.onTeleportPlayer) {
        if (this._freeCamActive) this.disableFreeCam();
        void this.callbacks.onTeleportPlayer(wx, wz);
        return;
      }
      jumpCam(wx, wz);
    });

    this.syncControlsFromMap();
    this.rebuildMinimapBase();
    this.renderMinimapOverlay();
    this.syncUiState();

    // Auto-apply URL view bookmark if present (e.g. ?dev=1&seed=...&x=...&z=...&h=...&yaw=...)
    if (typeof window !== 'undefined' && window.location.search.length > 1) {
      const qs = new URLSearchParams(window.location.search);
      if (qs.has('seed') || qs.has('x') || qs.has('z') || qs.has('h') || qs.has('yaw')) {
        queueMicrotask(() => {
          void this.applyViewState(window.location.search);
        });
      }
    }
  }

  public serializeViewState(): string {
    const params = new URLSearchParams();
    const seed = (this.mapSeed ?? this.seedInputEl.value).trim();
    if (seed) params.set('seed', seed);

    const layout = this.mapDef.layout;
    const styleVal = this.styleSelectEl.value !== 'AUTO' ? this.styleSelectEl.value : layout?.skeletonStyle;
    if (styleVal) params.set('style', styleVal);

    const corpVal = this.corpSelectEl.value || layout?.corpTheme;
    if (corpVal) params.set('corp', corpVal);

    const bhVal =
      this.bulkheadSelectEl.value !== 'AUTO'
        ? this.bulkheadSelectEl.value
        : layout
          ? layout.bulkheadEdge !== null
            ? 'ON'
            : 'OFF'
          : 'AUTO';
    if (bhVal !== 'AUTO') params.set('bh', bhVal);

    const railVal = this.railSelectEl.value;
    if (railVal !== 'AUTO') {
      params.set('rail', railVal);
    } else if (layout) {
      const hasRail = layout.arteries.some((a) => a.kind === 'FREIGHT_RAIL');
      if (!hasRail) params.set('rail', 'OFF');
    }

    const anchor = this._freeCamActive ? { x: this.anchorX, z: this.anchorZ } : this.camCtrl.getAnchor();
    const h = this._freeCamActive ? this.height : 20.5;
    params.set('x', anchor.x.toFixed(1));
    params.set('z', anchor.z.toFixed(1));
    params.set('h', Math.round(h).toString());
    params.set('yaw', this.camCtrl.yaw.toFixed(3));
    return params.toString();
  }

  private persistLastView(overrideStr?: string): void {
    try {
      window.localStorage.setItem(LAST_VIEW_STORAGE_KEY, overrideStr ?? this.serializeViewState());
    } catch {
      // Ignore storage quota / privacy errors
    }
  }

  public async applyViewState(raw: string): Promise<boolean> {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    const qIdx = trimmed.indexOf('?');
    const queryStr = qIdx >= 0 ? trimmed.slice(qIdx + 1) : trimmed;
    const params = new URLSearchParams(queryStr);

    const seed = params.get('seed')?.trim() || undefined;
    const styleRaw = params.get('style')?.trim().toUpperCase();
    const skeletonStyle =
      styleRaw && (SKELETON_STYLES as readonly string[]).includes(styleRaw)
        ? (styleRaw as SkeletonStyle)
        : undefined;
    const corpRaw = params.get('corp')?.trim().toUpperCase();
    const corpTheme =
      corpRaw && (CORP_THEMES as readonly string[]).includes(corpRaw)
        ? (corpRaw as CorpTheme)
        : undefined;
    const bhRaw = params.get('bh')?.trim().toUpperCase();
    const hasBulkhead =
      bhRaw === 'ON' || bhRaw === '1' || bhRaw === 'TRUE'
        ? true
        : bhRaw === 'OFF' || bhRaw === '0' || bhRaw === 'FALSE'
          ? false
          : undefined;
    const railRaw = params.get('rail')?.trim().toUpperCase();
    const hasRail =
      railRaw === 'CROSS' || railRaw === 'PARALLEL'
        ? true
        : railRaw === 'OFF' || railRaw === 'NONE' || railRaw === '0'
          ? false
          : undefined;
    const railCrossesHighway =
      railRaw === 'CROSS' ? true : railRaw === 'PARALLEL' ? false : undefined;

    if (seed) this.seedInputEl.value = seed;
    if (skeletonStyle) this.styleSelectEl.value = skeletonStyle;
    if (corpTheme) this.corpSelectEl.value = corpTheme;
    if (hasBulkhead !== undefined) this.bulkheadSelectEl.value = hasBulkhead ? 'ON' : 'OFF';
    if (railRaw === 'CROSS' || railRaw === 'PARALLEL' || railRaw === 'OFF') {
      this.railSelectEl.value = railRaw;
    }

    const wantsMapRegen =
      this.onRegenerateMap !== undefined &&
      (seed !== undefined ||
        skeletonStyle !== undefined ||
        corpTheme !== undefined ||
        hasBulkhead !== undefined ||
        hasRail !== undefined);

    if (wantsMapRegen && this.onRegenerateMap) {
      await this.onRegenerateMap({
        seed: seed ?? (this.mapSeed || undefined),
        corpTheme: corpTheme ?? (this.corpSelectEl.value as CorpTheme),
        skeletonStyle,
        hasBulkhead,
        hasRail,
        railCrossesHighway,
      });
    }

    const px = params.has('x') ? Number(params.get('x')) : NaN;
    const pz = params.has('z') ? Number(params.get('z')) : NaN;
    const ph = params.has('h') ? Number(params.get('h')) : NaN;
    const pyaw = params.has('yaw') ? Number(params.get('yaw')) : NaN;

    if (Number.isFinite(px) || Number.isFinite(pz) || Number.isFinite(ph) || Number.isFinite(pyaw)) {
      if (!this._freeCamActive) this.enableFreeCam();
      if (Number.isFinite(px)) this.anchorX = px;
      if (Number.isFinite(pz)) this.anchorZ = pz;
      if (Number.isFinite(ph)) this.height = clamp(ph, FREE_CAM_MIN_HEIGHT, FREE_CAM_MAX_HEIGHT);
      if (Number.isFinite(pyaw)) this.camCtrl.setYaw(pyaw);
      this.camCtrl.setFreeCamTransform(this.anchorX, this.anchorZ, this.height, FREE_CAM_FAR_PLANE);
      this.renderMinimapOverlay();
    }

    this.persistLastView();
    return true;
  }

  public setMap(nextMap: MapDefinition, isLocalSandbox = false): void {
    this.mapDef = nextMap;
    this.mapSeed = extractMapSeed(nextMap);
    this.isLocalSandboxMap = isLocalSandbox;
    this.scaleAnalysis = analyzeMapScale(nextMap, isLocalSandbox);
    this.nearestComplex = null;
    this.scaleRuler.clearHighlight();
    this.prevSignature = '';
    this.syncControlsFromMap();
    this.rebuildMinimapBase();
    this.renderMinimapOverlay();
    this.syncUiState();
  }

  private applyActiveFogRange(): void {
    if (!(this.scene.fog instanceof THREE.Fog) || !this.baseFogRange) return;
    if (this._freeCamActive) {
      this.scene.fog.near = 260;
      this.scene.fog.far = 980;
    } else {
      const z = this.camCtrl.devZoom;
      this.scene.fog.near = this.baseFogRange.near * z;
      this.scene.fog.far = this.baseFogRange.far * Math.max(1, z * 1.15);
    }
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

    this._freeCamActive = true;
    this.applyActiveFogRange();
    this.camCtrl.setFreeCamTransform(this.anchorX, this.anchorZ, this.height, FREE_CAM_FAR_PLANE);
    this.syncUiState();
    this.renderMinimapOverlay();
  }

  public disableFreeCam(): void {
    if (!this._freeCamActive) return;
    this._freeCamActive = false;

    this.applyActiveFogRange();
    this.camCtrl.resetProjectionFar();
    this.syncUiState();
  }

  public flyTo(x: number, z: number, altitude?: number): void {
    if (!this._freeCamActive) this.enableFreeCam();
    this.anchorX = x;
    this.anchorZ = z;
    if (altitude !== undefined) {
      this.height = clamp(altitude, FREE_CAM_MIN_HEIGHT, FREE_CAM_MAX_HEIGHT);
    }
    this.camCtrl.setFreeCamTransform(this.anchorX, this.anchorZ, this.height, FREE_CAM_FAR_PLANE);
    this.renderMinimapOverlay();
  }

  public resetDevZoom(): void {
    this.camCtrl.setDevZoom(1.0);
    this.applyActiveFogRange();
    this.syncUiState();
  }

  public toggleHud(): boolean {
    this._hudVisible = !this._hudVisible;
    this.syncUiState();
    return this._hudVisible;
  }

  public handleKeyDown(e: KeyboardEvent): boolean {
    if (isEditableTarget(e.target)) return false;

    if (e.code === 'F7') {
      e.preventDefault();
      this.scaleRuler.toggle();
      this.syncUiState();
      this.renderMinimapOverlay();
      return true;
    }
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
    const probePos = this._freeCamActive
      ? { x: this.anchorX, z: this.anchorZ }
      : telemetry.playerPos ?? telemetry.cameraPos;

    if (this.scaleRuler.isActive) {
      const hit = findNearestComplex(this.scaleAnalysis.complexes, probePos.x, probePos.z);
      this.nearestComplex = hit ? hit.complex : null;
      this.scaleRuler.update(probePos.x, probePos.z, this.nearestComplex, this.camCtrl);
    }

    if (!this._hudVisible) return;
    if (nowMs - this.lastHudUpdateMs < HUD_UPDATE_INTERVAL_MS) return;
    this.lastHudUpdateMs = nowMs;

    const hit = findNearestComplex(this.scaleAnalysis.complexes, probePos.x, probePos.z);
    this.nearestComplex = hit ? hit.complex : null;

    const playerStr = telemetry.playerPos
      ? `${telemetry.playerPos.x.toFixed(1)}, ${telemetry.playerPos.z.toFixed(1)}`
      : '--';
    const camYawDeg = Math.round(((this.camCtrl.yaw * 180) / Math.PI) % 360);
    const zoomTag = !this._freeCamActive && this.camCtrl.devZoom !== 1 ? ` ${this.camCtrl.devZoom.toFixed(1)}x` : '';
    const camStr = `${telemetry.cameraPos.x.toFixed(1)}, ${telemetry.cameraPos.z.toFixed(1)} (h:${Math.round(
      telemetry.cameraHeight
    )}m y:${camYawDeg}°${zoomTag})`;
    if (this._freeCamActive && nowMs - this.lastSavedViewMs > 600) {
      this.lastSavedViewMs = nowMs;
      this.persistLastView();
    }
    const localWalk = this.callbacks?.isLocalWalkActive?.() ?? false;
    const tickStr = localWalk
      ? 'LOCAL WALK'
      : telemetry.tick !== null
        ? `tick ${telemetry.tick}`
        : 'lobby';
    const perfStr = `${Math.round(telemetry.fps)} fps | ${tickStr}`;
    const blockStr = this.describeBlockAt(probePos.x, probePos.z);
    const bldgStr = hit
      ? `${hit.complex.parentBlockId} · ${hit.complex.longSide.toFixed(1)}×${hit.complex.shortSide.toFixed(1)}m · H:${hit.complex.maxHeight.toFixed(0)}m (~${Math.max(1, Math.round(hit.complex.maxHeight / 4.2))}F) · ${hit.complex.wings.length}w (${hit.distM.toFixed(1)}m)`
      : '--';
    const sig = `${playerStr}|${camStr}|${perfStr}|${blockStr}|${bldgStr}|${localWalk}`;
    if (sig === this.prevSignature) return;
    this.prevSignature = sig;

    this.playerValEl.textContent = playerStr;
    this.camValEl.textContent = camStr;
    this.perfValEl.textContent = perfStr;
    this.blockValEl.textContent = blockStr;
    this.bldgValEl.textContent = bldgStr;
    this.syncUiState();

    if (this._minimapVisible) {
      this.renderMinimapOverlay(telemetry.cameraPos.x, telemetry.cameraPos.z, telemetry.playerPos);
    }
  }

  private describeBlockAt(wx: number, wz: number): string {
    const blocks = this.mapDef.layout?.cityBlocks;
    if (!blocks) return '--';
    for (const cb of blocks) {
      if (!pointInPolygon(wx, wz, cb.polygon)) continue;
      if (cb.archetype === 'COMPOUND') {
        const tier = cb.compoundTier ?? 'STANDARD';
        const variant = cb.blockLayoutVariant ? ` (${cb.blockLayoutVariant})` : '';
        return `COMPOUND ${tier}${variant}`;
      }
      const layoutTag = cb.blockLayout ?? 'STREET';
      const variantTag = cb.blockLayoutVariant ? ` (${cb.blockLayoutVariant})` : '';
      const hood = cb.neighborhood ? ` · ${cb.neighborhood}` : '';
      return `${layoutTag}${variantTag}${hood}`;
    }
    return 'ROAD / OPEN';
  }

  private syncControlsFromMap(): void {
    this.seedInputEl.value = this.mapSeed ?? '';
    const layout = this.mapDef.layout;
    const sizeTag = `${this.mapDef.bounds.width}×${this.mapDef.bounds.depth}m`;
    if (layout) {
      this.corpSelectEl.value = layout.corpTheme;
      const railTag = layout.arteries.some((a) => a.kind === 'FREIGHT_RAIL') ? 'RAIL' : 'NO-RAIL';
      const bhTag = layout.bulkheadEdge ? 'BH' : 'NO-BH';
      const hasSuperMega = layout.cityBlocks.some((b) => b.compoundTier === 'SUPER_MEGA');
      const hasRareAegisMega =
        layout.corpTheme === 'AEGIS' &&
        layout.cityBlocks.some((b) => b.compoundTier === 'MEGA');
      const rareTag = hasSuperMega ? ' | ★MEGA+' : hasRareAegisMega ? ' | ★MEGA' : '';
      this.layoutValEl.textContent = `${sizeTag} | ${layout.skeletonStyle} | ${bhTag} | ${railTag}${rareTag}`;
    } else {
      this.layoutValEl.textContent = `${this.mapDef.id} (${sizeTag})`;
    }

    const sa = this.scaleAnalysis;
    this.scaleValEl.textContent =
      sa.complexes.length > 0
        ? `${sa.complexes.length} bldgs · Med ${sa.longP50.toFixed(0)}×${sa.shortP50.toFixed(0)}m · P75 ${sa.longP75.toFixed(0)}×${sa.shortP75.toFixed(0)}m · Max ${sa.longMax.toFixed(0)}m (${Math.round(sa.streetBlockCoveragePct)}% lot fill)`
        : 'No building complexes';

    this.syncBannerEl.classList.remove('synced', 'local', 'stale');
    if (sa.syncStatus === 'STALE_SERVER') {
      this.syncBannerEl.classList.add('stale');
      this.syncTextEl.textContent = `⚠ ${sa.syncDetail}`;
      this.syncLocalBtnEl.style.display = 'inline-block';
    } else if (sa.syncStatus === 'LOCAL_SANDBOX') {
      this.syncBannerEl.classList.add('local');
      this.syncTextEl.textContent = `● ${sa.syncDetail}`;
      this.syncLocalBtnEl.style.display = 'none';
    } else {
      this.syncBannerEl.classList.add('synced');
      this.syncTextEl.textContent = `● ${sa.syncDetail}`;
      this.syncLocalBtnEl.style.display = 'none';
    }
  }

  private rebuildMinimapBase(): void {
    const ctx = this.minimapBaseCanvas.getContext('2d');
    if (!ctx) return;
    const S = MINIMAP_RES;
    const hw = this.mapDef.bounds.width * 0.5;
    const hd = this.mapDef.bounds.depth * 0.5;
    const sx = (x: number): number => ((x + hw) / this.mapDef.bounds.width) * S;
    const sz = (z: number): number => ((z + hd) / this.mapDef.bounds.depth) * S;
    const scale = S / Math.max(this.mapDef.bounds.width, this.mapDef.bounds.depth);

    ctx.fillStyle = '#090d15';
    ctx.fillRect(0, 0, S, S);

    // Subtle 90m tactical grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
    ctx.lineWidth = 1;
    for (let g = -hw + 90; g < hw; g += 90) {
      ctx.beginPath();
      ctx.moveTo(sx(g), 0);
      ctx.lineTo(sx(g), S);
      ctx.stroke();
    }
    for (let g = -hd + 90; g < hd; g += 90) {
      ctx.beginPath();
      ctx.moveTo(0, sz(g));
      ctx.lineTo(S, sz(g));
      ctx.stroke();
    }

    const layout = this.mapDef.layout;
    if (layout) {
      // 0. Local Road Network (Collectors, Local Car Streets & Sprawl Pedestrian Alleys)
      for (const road of layout.localRoads ?? []) {
        ctx.beginPath();
        ctx.moveTo(sx(road.a.x), sz(road.a.z));
        ctx.lineTo(sx(road.b.x), sz(road.b.z));
        ctx.lineCap = 'butt';
        if (road.kind === 'COLLECTOR') {
          ctx.strokeStyle = '#1b2636';
          ctx.lineWidth = Math.max(2, (road.width + 2.4) * scale);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
          ctx.lineWidth = 0.9;
          ctx.setLineDash([4, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (road.kind === 'LOCAL_STREET') {
          ctx.strokeStyle = '#151f2d';
          ctx.lineWidth = Math.max(1.5, (road.width + 1.2) * scale);
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.lineWidth = Math.max(1.4, (road.width + 1.0) * scale);
          ctx.stroke();
        }
      }

      // 1. Wide City Boulevards (Tier 2 roads)
      for (const blvd of layout.boulevards ?? []) {
        ctx.beginPath();
        ctx.moveTo(sx(blvd.a.x), sz(blvd.a.z));
        ctx.lineTo(sx(blvd.b.x), sz(blvd.b.z));
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = Math.max(3, blvd.width * scale + 2);
        ctx.lineCap = 'butt';
        ctx.stroke();

        ctx.strokeStyle = '#162030';
        ctx.lineWidth = Math.max(2, blvd.width * scale);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([6, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 2. Arteries (Highway & Freight Rail)
      for (const art of layout.arteries) {
        ctx.beginPath();
        art.points.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(sx(p.x), sz(p.z));
          else ctx.lineTo(sx(p.x), sz(p.z));
        });
        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#475569' : '#64748b';
        ctx.lineWidth = Math.max(4, art.width * scale + 2.5);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'butt';
        ctx.stroke();

        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#253042' : '#2e2625';
        ctx.lineWidth = Math.max(3, art.width * scale);
        ctx.stroke();

        ctx.strokeStyle = art.kind === 'HIGHWAY' ? '#f59e0b' : '#cbd5e1';
        ctx.lineWidth = 1.6;
        ctx.setLineDash(art.kind === 'HIGHWAY' ? [8, 6] : [3, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Evac Checkpoint box
      if (layout.evacCheckpoint) {
        const cp = layout.evacCheckpoint;
        ctx.save();
        ctx.translate(sx(cp.x), sz(cp.z));
        ctx.rotate(-cp.rotationY);
        ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.fillRect(-cp.length * 0.5 * scale, -cp.width * 0.5 * scale, cp.length * scale, cp.width * scale);
        ctx.strokeRect(-cp.length * 0.5 * scale, -cp.width * 0.5 * scale, cp.length * scale, cp.width * scale);
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 3. City Utilities
      for (const u of layout.cityUtilities) {
        if (u.polygon && u.polygon.length >= 3) {
          ctx.beginPath();
          u.polygon.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(sx(p.x), sz(p.z));
            else ctx.lineTo(sx(p.x), sz(p.z));
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(251, 146, 60, 0.16)';
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.45)';
          ctx.lineWidth = 1;
          ctx.fill();
          ctx.stroke();
        }
        const pr = Math.max(4, (u.pitRadius || u.radius * 0.42) * scale);
        ctx.beginPath();
        ctx.arc(sx(u.x), sz(u.z), pr, 0, Math.PI * 2);
        ctx.fillStyle = u.pitRadius > 0 ? '#020617' : 'rgba(251, 146, 60, 0.45)';
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1.6;
        ctx.fill();
        ctx.stroke();
      }

      // 4. Civic Plazas
      for (const pl of layout.plazas ?? []) {
        ctx.beginPath();
        pl.polygon.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(sx(p.x), sz(p.z));
          else ctx.lineTo(sx(p.x), sz(p.z));
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx(pl.x), sz(pl.z), Math.max(4, pl.radius * 0.42 * scale), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // 5. City Blocks (Neighborhood-coded STREETs + Tiered COMPOUNDs with gates/breaches)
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
          ctx.fillStyle = isRare ? 'rgba(88, 28, 135, 0.48)' : 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = isRare ? '#f472b6' : corpCol;
          ctx.lineWidth = isRare ? 3.2 : 2.0;
          ctx.fill();
          ctx.stroke();

          // Gate & Breach markers along compound perimeter
          for (const g of cb.gates ?? []) {
            ctx.beginPath();
            ctx.arc(sx(g.x), sz(g.z), g.kind === 'BREACH' ? 3.4 : 2.8, 0, Math.PI * 2);
            ctx.fillStyle = g.kind === 'BREACH' ? '#fb923c' : '#22d3ee';
            ctx.fill();
          }

          if (isRare) {
            ctx.fillStyle = '#f9a8d4';
            ctx.font = 'bold 14px Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.fillText(isSuperMega ? 'MEGA+' : 'MEGA', sx(cb.centroid.x), sz(cb.centroid.z) + 5);
          }
        } else {
          if (cb.neighborhood === 'CANYON_CORE') {
            ctx.fillStyle = '#182538';
            ctx.strokeStyle = 'rgba(96, 165, 250, 0.55)';
          } else if (cb.neighborhood === 'SPRAWL_MAZE') {
            ctx.fillStyle = '#231f30';
            ctx.strokeStyle = 'rgba(167, 139, 250, 0.5)';
          } else {
            ctx.fillStyle = '#1b2633';
            ctx.strokeStyle = 'rgba(100, 116, 139, 0.5)';
          }
          ctx.lineWidth = 1.1;
          ctx.fill();
          ctx.stroke();
        }
      }

      // Bulkhead highlight on North edge
      if (layout.bulkheadEdge === 'N') {
        ctx.fillStyle = '#ff2e4c';
        ctx.fillRect(0, 0, S, 7);
      }
    }

    // 6. Height-shaded FULL_WALL buildings + Tactical Cover & Vehicles
    for (const b of this.mapDef.blocks) {
      if (b.meshId === 'pit_void_barrier') continue;
      if (b.coverType === 'FULL_WALL') {
        if (b.meshId.includes('wall') || b.meshId.includes('bulkhead') || b.meshId.includes('barrier')) continue;
        ctx.save();
        ctx.translate(sx(b.x), sz(b.z));
        ctx.rotate(-b.rotationY);
        const bw = Math.max(2.5, b.width * scale);
        const bd = Math.max(2.5, b.depth * scale);
        // Lighter shade = taller skyscraper
        ctx.fillStyle =
          b.visualHeight >= 42 ? '#94a3b8' : b.visualHeight >= 24 ? '#64748b' : '#475569';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 0.8;
        ctx.fillRect(-bw * 0.5, -bd * 0.5, bw, bd);
        ctx.strokeRect(-bw * 0.5, -bd * 0.5, bw, bd);
        ctx.restore();
      } else if (b.coverType === 'MID_COVER' || b.coverType === 'LOW_COVER' || b.coverType === 'LOW_OBSTACLE') {
        ctx.save();
        ctx.translate(sx(b.x), sz(b.z));
        ctx.rotate(-b.rotationY);
        const bw = Math.max(2.0, b.width * scale);
        const bd = Math.max(1.6, b.depth * scale);
        ctx.fillStyle =
          b.coverType === 'MID_COVER'
            ? '#d97706'
            : b.coverType === 'LOW_COVER'
              ? '#9ca3af'
              : '#64748b';
        ctx.fillRect(-bw * 0.5, -bd * 0.5, bw, bd);
        ctx.restore();
      }
    }

    // 7. Overhead Pipes & Skybridges
    if (layout) {
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
      ctx.lineWidth = 2.0;
      ctx.setLineDash([5, 4]);
      for (const pipe of layout.overheadPipes) {
        if (pipe.points.length < 2) continue;
        ctx.beginPath();
        pipe.points.forEach((p, i) => {
          if (i === 0) ctx.moveTo(sx(p.x), sz(p.z));
          else ctx.lineTo(sx(p.x), sz(p.z));
        });
        ctx.stroke();
      }
      ctx.setLineDash([]);

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.6;
      for (const sb of layout.skybridges ?? []) {
        const ux = Math.cos(sb.rotationY) * sb.length * 0.5;
        const uz = -Math.sin(sb.rotationY) * sb.length * 0.5;
        ctx.beginPath();
        ctx.moveTo(sx(sb.x - ux), sz(sb.z - uz));
        ctx.lineTo(sx(sb.x + ux), sz(sb.z + uz));
        ctx.stroke();
      }

      // 8. Objective Anchors
      for (const anc of layout.objectiveAnchors) {
        ctx.beginPath();
        ctx.arc(sx(anc.x), sz(anc.z), Math.max(5, anc.radius * scale), 0, Math.PI * 2);
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // 8b. Brutalist Block Layout & Compound Tier badges on minimap
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const cb of layout.cityBlocks) {
        if (cb.archetype === 'COMPOUND') {
          const tier = cb.compoundTier ?? 'STANDARD';
          const tierTag = tier === 'SUPER_MEGA' ? 'MEGA+' : tier === 'MEGA' ? 'MEGA' : 'COMP';
          const shortVar = cb.blockLayoutVariant ? `·${cb.blockLayoutVariant.slice(0, 3)}` : '';
          const label = `${tierTag}${shortVar}`;
          const bx = sx(cb.centroid.x);
          const bz = sz(cb.centroid.z);
          const tw = Math.max(46, label.length * 7 + 8);
          const th = 15;
          const borderCol = tier === 'SUPER_MEGA' ? '#f472b6' : CORP_MAP_COLOR[layout.corpTheme];
          ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
          ctx.fillRect(bx - tw * 0.5, bz - th * 0.5, tw, th);
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(bx - tw * 0.5, bz - th * 0.5, tw, th);
          ctx.fillStyle = borderCol;
          ctx.fillText(label, bx, bz + 0.5);
          continue;
        }
        if (!cb.blockLayout) continue;
        const badge = BLOCK_LAYOUT_BADGE[cb.blockLayout];
        if (!badge) continue;
        const bx = sx(cb.centroid.x);
        const bz = sz(cb.centroid.z);
        const tw = 28;
        const th = 14;
        ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
        ctx.fillRect(bx - tw * 0.5, bz - th * 0.5, tw, th);
        ctx.strokeStyle = badge.color;
        ctx.lineWidth = 1.0;
        ctx.strokeRect(bx - tw * 0.5, bz - th * 0.5, tw, th);
        ctx.fillStyle = badge.color;
        ctx.fillText(badge.tag, bx, bz + 0.5);
      }
      ctx.textBaseline = 'alphabetic';
    }

    // 9. Spawn Airlocks, Extraction Pads & R&D Vaults
    for (const z of this.mapDef.zones) {
      const zx = sx(z.x);
      const zz = sz(z.z);
      ctx.beginPath();
      ctx.arc(zx, zz, Math.max(4.5, z.radius * scale), 0, Math.PI * 2);
      if (z.type === 'SPAWN_AIRLOCK') {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
        ctx.strokeStyle = '#4ade80';
      } else if (z.type === 'EXTRACTION_PAD') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
        ctx.strokeStyle = '#facc15';
      } else {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
        ctx.strokeStyle = '#22d3ee';
      }
      ctx.lineWidth = 1.8;
      ctx.fill();
      ctx.stroke();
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

    const S = MINIMAP_RES;
    const hw = this.mapDef.bounds.width * 0.5;
    const hd = this.mapDef.bounds.depth * 0.5;
    const sx = (x: number): number => ((x + hw) / this.mapDef.bounds.width) * S;
    const sz = (z: number): number => ((z + hd) / this.mapDef.bounds.depth) * S;
    const scale = S / Math.max(this.mapDef.bounds.width, this.mapDef.bounds.depth);

    // When 3D Ruler is active on an >540m map, draw the old 540x540m map boundary dashed for instant macro-scale comparison
    if (this.scaleRuler.isActive && this.mapDef.bounds.width > 550) {
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      const oldHalf = 270;
      ctx.strokeRect(sx(-oldHalf), sz(-oldHalf), 540 * scale, 540 * scale);
      ctx.setLineDash([]);
      ctx.fillStyle = '#fdba74';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText('OLD 540×540m', sx(-oldHalf) + 6, sz(-oldHalf) + 14);
      ctx.restore();
    }

    // Highlight currently inspected building complex in bright neon cyan
    if (this.nearestComplex && this.scaleRuler.isActive) {
      const nc = this.nearestComplex;
      ctx.save();
      ctx.translate(sx(nc.cx), sz(nc.cz));
      ctx.rotate(-nc.rotationY);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(
        -nc.spanW * 0.5 * scale - 1.5,
        -nc.spanD * 0.5 * scale - 1.5,
        nc.spanW * scale + 3,
        nc.spanD * scale + 3
      );
      ctx.restore();
    }

    if (playerPos) {
      ctx.beginPath();
      ctx.arc(sx(playerPos.x), sz(playerPos.z), 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 1.6;
      ctx.fill();
      ctx.stroke();
    }

    // Camera yaw FOV cone + crosshair
    const cx = clamp(sx(camX), 4, S - 4);
    const cz = clamp(sz(camZ), 4, S - 4);
    const lookDx = -Math.sin(this.camCtrl.yaw);
    const lookDz = -Math.cos(this.camCtrl.yaw);
    const lookAng = Math.atan2(lookDz, lookDx);
    ctx.beginPath();
    ctx.moveTo(cx, cz);
    ctx.arc(cx, cz, 26, lookAng - 0.42, lookAng + 0.42);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 150, 51, 0.22)';
    ctx.fill();

    ctx.strokeStyle = '#ff9633';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cz);
    ctx.lineTo(cx + 8, cz);
    ctx.moveTo(cx, cz - 8);
    ctx.lineTo(cx, cz + 8);
    ctx.stroke();
  }

  private syncUiState(): void {
    const localWalk = this.callbacks?.isLocalWalkActive?.() ?? false;
    const fullBright = this.callbacks?.isFullBrightActive?.() ?? false;
    const z = this.camCtrl.devZoom;

    this.panelEl.classList.toggle('hidden', !this._hudVisible);
    this.walkBtnEl.classList.toggle('active', localWalk);
    this.walkBtnEl.textContent = localWalk ? 'EXIT WALK' : 'WALK';
    this.rulerBtnEl.classList.toggle('active', this.scaleRuler.isActive);
    this.brightBtnEl.classList.toggle('active', fullBright);
    this.freeCamBtnEl.classList.toggle('active', this._freeCamActive);
    this.minimapBtnEl.classList.toggle('active', this._minimapVisible);
    this.minimapWrapEl.classList.toggle('hidden', !this._minimapVisible);
    this.minimapCanvas.classList.toggle('expanded', this._minimapExpanded);
    this.minimapExpandBtnEl.classList.toggle('active', this._minimapExpanded);
    this.zoom1BtnEl.classList.toggle('active', Math.abs(z - 1.0) < 0.1);
    this.zoom2BtnEl.classList.toggle('active', Math.abs(z - 1.8) < 0.15);
    this.zoom3BtnEl.classList.toggle('active', Math.abs(z - 2.7) < 0.2);
    this.hintEl.classList.toggle('hidden', !this._freeCamActive);
  }
}
