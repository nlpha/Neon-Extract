import './devTools.css';
import * as THREE from 'three';
import {
  CORP_THEMES,
  SKELETON_STYLES,
  formatFloorLabel,
  pointInPolygon,
  type CorpTheme,
  type MapDefinition,
  type SkeletonStyle,
  type StreetBlockLayout,
} from '@neon-extract/shared';
import { DevMinimap, MINIMAP_RES } from './DevMinimap.js';
import {
  analyzeMapScale,
  findNearestComplex,
  ScaleRulerOverlay,
  type FusedBuildingComplex,
  type MapScaleAnalysis,
} from './ScaleInspector.js';

import type { CameraController } from '../engine/CameraController.js';

const FREE_CAM_BASE_SPEED = 65;
const FREE_CAM_BOOST_SPEED = 240;
const FREE_CAM_YAW_SPEED = 2.1;
const FREE_CAM_DEFAULT_HEIGHT = 56;
const FREE_CAM_MIN_HEIGHT = 14;
const FREE_CAM_MAX_HEIGHT = 360;
const FREE_CAM_BOUNDS_MARGIN = 90;
const FREE_CAM_FAR_PLANE = 1180;
const HUD_UPDATE_INTERVAL_MS = 80;
const LAST_VIEW_STORAGE_KEY = 'ne:dev:lastView';

export interface DevHudTelemetry {
  fps: number;
  tick: number | null;
  playerPos: { x: number; z: number } | null;
  playerFloor?: number;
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

/**
 * Dev-only inspection tools gated behind `?dev=1` or `import.meta.env.DEV`.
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
  private doorOpenStates: boolean[] = [];
  private lastPlayerFloor = 0;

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
  private readonly minimap: DevMinimap;
  private readonly onRegenerateMap?: (opts: DevRegenerateOptions) => Promise<void>;
  private lastSavedViewMs = 0;

  public get freeCamActive(): boolean {
    return this._freeCamActive;
  }

  public get hudVisible(): boolean {
    return this._hudVisible;
  }

  public get minimapVisible(): boolean {
    return this._minimapVisible;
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
            <select class="dev-hud-select" id="ne-dev-bh-sel" title="North City Wall">
              <option value="AUTO">WALL: AUTO</option>
              <option value="ON">WALL: ON</option>
              <option value="OFF">WALL: OFF</option>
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
            <span><i style="background:#60a5fa"></i>TWR</span>
            <span><i style="background:#c084fc"></i>ALY</span>
            <span><i style="background:#fbbf24"></i>WRH</span>
            <span><i style="background:#34d399"></i>ENTER</span>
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
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-comp" title="Cycle jump across Corporate Compounds">COMP</button>
          </div>
          <div class="dev-hud-row">
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-tower" title="Cycle jump across TOWER_BLOCK lots (DOWNTOWN)">TOWER</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-alley" title="Cycle jump across ALLEY_BLOCK lots (RESIDENTIAL)">ALLEY</button>
            <button type="button" class="dev-hud-pill" id="ne-dev-jump-warehouse" title="Cycle jump across WAREHOUSE_YARD lots (INDUSTRIAL)">WAREHOUSE</button>
            <button type="button" class="dev-hud-pill accent-green" id="ne-dev-jump-interior" title="Cycle jump across Enterable 0F Hot-Spot Buildings">INTERIOR</button>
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
    this.minimap = new DevMinimap(this.minimapCanvas);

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
      this.flyTo(x, z, alt);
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
      TOWER_BLOCK: 0,
      ALLEY_BLOCK: 0,
      WAREHOUSE_YARD: 0,
    };
    const bindLayoutJump = (btnId: string, layoutKind: StreetBlockLayout, alt: number): void => {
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
    bindLayoutJump('#ne-dev-jump-tower', 'TOWER_BLOCK', 74);
    bindLayoutJump('#ne-dev-jump-alley', 'ALLEY_BLOCK', 52);
    bindLayoutJump('#ne-dev-jump-warehouse', 'WAREHOUSE_YARD', 62);

    let interiorJumpIdx = 0;
    this.rootEl.querySelector('#ne-dev-jump-interior')!.addEventListener('click', () => {
      const enterables = this.mapDef.enterableBuildings ?? [];
      if (enterables.length === 0) return;
      const target = enterables[interiorJumpIdx % enterables.length];
      interiorJumpIdx++;
      jumpCam(target.x, target.z, 46);
    });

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
    const normalizedStyle =
      styleRaw === 'CROSS_GRID'
        ? 'CROSS_ROAD'
        : styleRaw === 'T_JUNCTION'
          ? 'T_ROAD'
          : styleRaw;
    const skeletonStyle =
      normalizedStyle && (SKELETON_STYLES as readonly string[]).includes(normalizedStyle)
        ? (normalizedStyle as SkeletonStyle)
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
    this.doorOpenStates = (nextMap.doors ?? []).map((d) => d.initiallyOpen);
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

  public setHudVisible(visible: boolean): void {
    this._hudVisible = visible;
    this.syncUiState();
  }

  public setMinimapVisible(visible: boolean): void {
    this._minimapVisible = visible;
    this.syncUiState();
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

    this.lastPlayerFloor = telemetry.playerFloor ?? 0;
    const playerStr = telemetry.playerPos
      ? `${telemetry.playerPos.x.toFixed(1)}, ${telemetry.playerPos.z.toFixed(1)} (${formatFloorLabel(this.lastPlayerFloor)})`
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
      const wallTag = layout.bulkheadEdge ? 'WALL' : 'NO-WALL';
      const hasGiant = layout.cityBlocks.some((b) => b.compoundTier === 'GIANT');
      const hasRareAegisLarge =
        layout.corpTheme === 'AEGIS' &&
        layout.cityBlocks.some((b) => b.compoundTier === 'LARGE');
      const rareTag = hasGiant ? ' | ★GIANT' : hasRareAegisLarge ? ' | ★LARGE' : '';
      this.layoutValEl.textContent = `${sizeTag} | ${layout.skeletonStyle} | ${wallTag} | ${railTag}${rareTag}`;
    } else {
      this.layoutValEl.textContent = `${this.mapDef.id} (${sizeTag})`;
    }

    const sa = this.scaleAnalysis;
    const totalFloors = (this.mapDef.enterableBuildings ?? []).reduce(
      (sum, eb) => sum + eb.floors.length,
      0
    );
    const entTag =
      (this.mapDef.enterableBuildings?.length ?? 0) > 0
        ? ` · ${this.mapDef.enterableBuildings!.length} enterable (${totalFloors} flrs, ${this.mapDef.doors?.length ?? 0} doors)`
        : '';
    this.scaleValEl.textContent =
      sa.complexes.length > 0
        ? `${sa.complexes.length} bldgs${entTag} · Med ${sa.longP50.toFixed(0)}×${sa.shortP50.toFixed(0)}m · Max ${sa.longMax.toFixed(0)}m (${Math.round(sa.streetBlockCoveragePct)}% fill)`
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

  public syncDoorStates(openStates: readonly boolean[]): void {
    this.doorOpenStates = [...openStates];
    if (this._hudVisible && this._minimapVisible) {
      this.renderMinimapOverlay();
    }
  }

  private rebuildMinimapBase(): void {
    this.minimap.rebuildBase(this.mapDef);
  }

  private renderMinimapOverlay(
    camX = this.anchorX,
    camZ = this.anchorZ,
    playerPos: { x: number; z: number } | null = null
  ): void {
    this.minimap.renderOverlay(this.mapDef, {
      camX,
      camZ,
      camYaw: this.camCtrl.yaw,
      playerPos,
      playerFloor: this.lastPlayerFloor,
      scaleRulerActive: this.scaleRuler.isActive,
      nearestComplex: this.nearestComplex,
      doorOpenStates: this.doorOpenStates,
    });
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
