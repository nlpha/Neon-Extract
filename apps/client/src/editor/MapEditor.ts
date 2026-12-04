import * as THREE from 'three';
import {
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  OCTANT_ROTATIONS,
  dirToYaw,
  findDistrictAt,
  getBlockAABB,
  getBlockCorners2D,
  pointInBox,
  rasterizeNavGrid,
  validateMap,
  worldToGrid,
  gridToWorld,
  type MapColliderBlock,
  type MapDefinition,
  type MapDistrict,
  type MapValidationResult,
  type OctantRotationY,
  type ReservedBuildingPad,
} from '@neon-extract/shared';
import { AimIndicator } from '../engine/AimIndicator.js';
import type { AssetLoader } from '../engine/AssetLoader.js';
import { AIM_PLANE_Y, CameraController } from '../engine/CameraController.js';
import { EntityRenderer } from '../engine/EntityRenderer.js';
import { MapRenderer } from '../engine/MapRenderer.js';
import type { SharedShaderUniforms } from '../engine/Shaders.js';
import { VisibilitySystem } from '../engine/VisibilitySystem.js';
import { PredictionEngine } from '../net/Prediction.js';
import {
  ASSET_PRESETS,
  EDITOR_PREFABS,
  createBlockFromPreset,
  makeUniqueId,
} from './EditorPrefabs.js';
import {
  EditorUI,
  type EditorSelection,
  type EditorTool,
  type EditorValidationItem,
} from './EditorUI.js';

export interface EditorWindowApi {
  lookAt: (x: number, z: number, yawRad?: number, heightOrZoom?: number) => void;
  setView: (mode: '3d' | 'blueprint') => void;
  setLighting: (mode: 'fullbright' | 'noir') => void;
}

declare global {
  interface Window {
    __editor?: EditorWindowApi;
  }
}

export interface MapEditorContext {
  appEl: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sharedUniforms: SharedShaderUniforms;
  assetLoader: AssetLoader;
  initialMap: MapDefinition;
  initialValidation?: MapValidationResult;
  updateShadowFocus: (x: number, z: number) => void;
  renderFrame: () => void;
}

type DragAction =
  | { kind: 'none' }
  | { kind: 'pan_mmb'; lastX: number; lastY: number }
  | { kind: 'move'; startWorldX: number; startWorldZ: number; origSnapshot: string; moved: boolean }
  | {
      kind: 'resize_corner';
      cornerIdx: number;
      origSnapshot: string;
      moved: boolean;
      anchorX: number;
      anchorZ: number;
    }
  | { kind: 'resize_height'; startScreenY: number; origHeight: number; origSnapshot: string; moved: boolean }
  | { kind: 'rect_paint'; mode: 'district' | 'pad'; startX: number; startZ: number; curX: number; curZ: number };

const MAX_HISTORY = 60;

export class MapEditor {
  private readonly ctx: MapEditorContext;
  private readonly ui: EditorUI;
  private readonly bpCanvas: HTMLCanvasElement;
  private readonly bpCtx: CanvasRenderingContext2D;

  private map: MapDefinition;
  private undoStack: string[] = [];
  private redoStack: string[] = [];

  private mapRenderer: MapRenderer;
  private visibility: VisibilitySystem;
  private readonly gizmoGroup = new THREE.Group();
  private readonly gridHelper: THREE.GridHelper;
  private readonly gizmoMeshes: THREE.Object3D[] = [];
  private readonly cornerHandles: Array<{ wx: number; wz: number; idx: number }> = [];
  private heightHandlePos: { wx: number; wy: number; wz: number } | null = null;

  private viewMode: '3d' | 'blueprint' = '3d';
  private lightingMode: 'fullbright' | 'noir' = 'fullbright';
  private snapM = 1.0;
  private activeTool: EditorTool = { kind: 'select' };
  private selection: EditorSelection | null = null;
  private validation: MapValidationResult = { valid: true, errors: [] };
  private validationItems: EditorValidationItem[] = [];

  // Free-cam 3D state
  private camX = 0;
  private camZ = 0;
  private camYaw = 0;
  private camHeight = 46;

  // Blueprint 2D pan/zoom state
  private bpZoom = 3.2; // pixels per meter

  // Input state
  private readonly keys = new Set<string>();
  private mouseX = window.innerWidth * 0.5;
  private mouseY = window.innerHeight * 0.5;
  private ptrWorldX = 0;
  private ptrWorldZ = 0;
  private drag: DragAction = { kind: 'none' };

  // Raycasting helpers
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitVec = new THREE.Vector3();

  // Playtest sub-mode
  private playtestActive = false;
  private playtestFullBright = false;
  private playtestCam: CameraController | null = null;
  private playtestPred: PredictionEngine | null = null;
  private playtestEnts: EntityRenderer | null = null;
  private playtestAim: AimIndicator | null = null;

  constructor(ctx: MapEditorContext) {
    this.ctx = ctx;
    this.map = structuredClone(ctx.initialMap);

    // Blueprint canvas
    this.bpCanvas = document.createElement('canvas');
    this.bpCanvas.id = 'ed-blueprint-canvas';
    ctx.appEl.appendChild(this.bpCanvas);
    const bp2d = this.bpCanvas.getContext('2d');
    if (!bp2d) throw new Error('Failed to acquire 2D blueprint context');
    this.bpCtx = bp2d;

    // 3D Map & Visibility
    this.visibility = new VisibilitySystem(this.map);
    ctx.sharedUniforms.uFovMaskTex.value = this.visibility.maskTexture;
    ctx.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
    this.mapRenderer = new MapRenderer(this.map, ctx.sharedUniforms, ctx.assetLoader);

    const gridSpan = Math.max(this.map.bounds.width, this.map.bounds.depth);
    this.gridHelper = new THREE.GridHelper(gridSpan, Math.round(gridSpan / 5), 0x263547, 0x16202c);
    this.gridHelper.position.y = 0.025;
    this.gizmoGroup.add(this.gridHelper);

    ctx.scene.add(this.mapRenderer.group, this.gizmoGroup);
    ctx.camera.far = 520;
    ctx.camera.updateProjectionMatrix();

    this.ui = new EditorUI(ctx.appEl, {
      onToggleView: () => this.setView(this.viewMode === '3d' ? 'blueprint' : '3d'),
      onToggleLighting: () =>
        this.setLighting(this.lightingMode === 'fullbright' ? 'noir' : 'fullbright'),
      onToggleSnap: () => {
        this.snapM = this.snapM === 1.0 ? 0.5 : 1.0;
        this.ui.updateToolbar(this.viewMode, this.lightingMode, this.snapM);
      },
      onUndo: () => this.undo(),
      onRedo: () => this.redo(),
      onValidate: () => {
        this.runValidation();
        this.ui.showToast(
          this.validation.valid
            ? 'Map validated: 0 errors'
            : `Validation failed: ${this.validation.errors.length} error(s)`,
          !this.validation.valid
        );
      },
      onSave: () => void this.saveToDisk(),
      onPlaytest: () => void this.togglePlaytest(),
      onSelectTool: (tool) => {
        this.activeTool = tool;
        this.ui.renderPalette(tool);
      },
      onDuplicate: () => this.duplicateSelection(),
      onDelete: () => this.deleteSelection(),
      onRotateSelection: () => this.rotateSelection(),
      onMutateMap: (fn, rebuild = true) => {
        this.pushUndo();
        fn(this.map);
        if (rebuild) this.rebuildMapScene();
        this.runValidation();
        this.rebuildGizmos();
        this.ui.renderInspector(this.map, this.selection);
      },
      onFocusPoint: (x, z) => {
        this.lookAt(x, z, this.camYaw, this.viewMode === '3d' ? Math.min(this.camHeight, 40) : this.bpZoom);
      },
    });

    this.runValidation(ctx.initialValidation);
    this.ui.updateToolbar(this.viewMode, this.lightingMode, this.snapM);
    this.ui.renderInspector(this.map, this.selection);
    this.applyLightingMode();
    this.applyCameraTransform();
    this.bindEvents();
    this.resizeBlueprintCanvas();

    window.__editor = {
      lookAt: (x, z, yawRad, heightOrZoom) => this.lookAt(x, z, yawRad, heightOrZoom),
      setView: (mode) => this.setView(mode),
      setLighting: (mode) => this.setLighting(mode),
    };
  }

  public lookAt(x: number, z: number, yawRad?: number, heightOrZoom?: number): void {
    this.camX = x;
    this.camZ = z;
    if (yawRad !== undefined && Number.isFinite(yawRad)) {
      this.camYaw = yawRad;
    }
    if (heightOrZoom !== undefined && Number.isFinite(heightOrZoom)) {
      if (this.viewMode === 'blueprint') {
        this.bpZoom = Math.max(0.8, Math.min(30, heightOrZoom));
      } else {
        this.camHeight = Math.max(8, Math.min(180, heightOrZoom));
      }
    }
    this.applyCameraTransform();
    this.applyLightingMode();
    if (this.viewMode === 'blueprint') {
      this.drawBlueprint();
    } else {
      this.ctx.renderFrame();
    }
  }

  public setView(mode: '3d' | 'blueprint'): void {
    if (this.playtestActive) return;
    this.viewMode = mode;
    this.bpCanvas.style.display = mode === 'blueprint' ? 'block' : 'none';
    this.ui.updateToolbar(this.viewMode, this.lightingMode, this.snapM);
    if (mode === 'blueprint') {
      this.resizeBlueprintCanvas();
      this.drawBlueprint();
    } else {
      this.applyCameraTransform();
      this.ctx.renderFrame();
    }
  }

  public setLighting(mode: 'fullbright' | 'noir'): void {
    this.lightingMode = mode;
    this.ui.updateToolbar(this.viewMode, this.lightingMode, this.snapM);
    this.applyLightingMode();
    if (this.viewMode === '3d') {
      this.ctx.renderFrame();
    }
  }

  private applyLightingMode(): void {
    if (this.playtestActive) {
      if (this.playtestFullBright) {
        this.visibility.setFullBright();
        this.ctx.scene.fog = new THREE.Fog(0x141a22, 160, 420);
      } else {
        this.ctx.scene.fog = new THREE.Fog(0x141a22, 34, 90);
      }
      return;
    }

    if (this.lightingMode === 'fullbright') {
      this.visibility.setFullBright();
      this.ctx.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
      this.ctx.scene.fog = new THREE.Fog(0x141a22, 220, 520);
    } else {
      this.ctx.scene.fog = new THREE.Fog(0x141a22, 34, 90);
      this.visibility.update(
        this.camX,
        this.camZ,
        -Math.PI * 0.5 - this.camYaw,
        DEFAULT_FOV_DEG,
        DEFAULT_FOV_RANGE_M
      );
      this.ctx.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;
      this.ctx.sharedUniforms.uFovCenter.value.set(this.camX, this.camZ);
    }
  }

  private snap(v: number): number {
    return Math.round(v / this.snapM) * this.snapM;
  }

  private pushUndo(): void {
    this.undoStack.push(JSON.stringify(this.map));
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(JSON.stringify(this.map));
    this.map = JSON.parse(prev) as MapDefinition;
    this.selection = null;
    this.rebuildMapScene();
    this.runValidation();
    this.rebuildGizmos();
    this.ui.renderInspector(this.map, null);
    this.ui.showToast('Undo');
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(JSON.stringify(this.map));
    this.map = JSON.parse(next) as MapDefinition;
    this.selection = null;
    this.rebuildMapScene();
    this.runValidation();
    this.rebuildGizmos();
    this.ui.renderInspector(this.map, null);
    this.ui.showToast('Redo');
  }

  private rebuildMapScene(): void {
    this.ctx.scene.remove(this.mapRenderer.group);
    this.mapRenderer.dispose();
    this.visibility.maskTexture.dispose();

    this.visibility = new VisibilitySystem(this.map);
    this.ctx.sharedUniforms.uFovMaskTex.value = this.visibility.maskTexture;
    this.ctx.sharedUniforms.uFovHalfSize.value = this.visibility.maskHalfSize;

    this.mapRenderer = new MapRenderer(this.map, this.ctx.sharedUniforms, this.ctx.assetLoader);
    this.ctx.scene.add(this.mapRenderer.group);
    this.applyLightingMode();
  }

  private runValidation(precomputed?: MapValidationResult): void {
    this.validation = precomputed ?? validateMap(this.map);
    this.validationItems = this.validation.errors.map((message) => {
      const mId = message.match(/'([^']+)'/);
      if (mId) {
        const key = mId[1];
        const blk = this.map.blocks.find((b) => b.id === key);
        if (blk) return { message, x: blk.x, z: blk.z };
        const zn = this.map.zones.find((z) => z.id === key);
        if (zn) return { message, x: zn.x, z: zn.z };
        const dist = this.map.districts?.find((d) => d.id === key);
        if (dist) {
          return {
            message,
            x: (dist.bounds.minX + dist.bounds.maxX) * 0.5,
            z: (dist.bounds.minZ + dist.bounds.maxZ) * 0.5,
          };
        }
        const pad = this.map.reservedMegaBuildings?.find((p) => p.buildingId === key);
        if (pad) return { message, x: pad.x, z: pad.z };
      }
      const mCoords = message.match(/\((-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\)/);
      if (mCoords) {
        return { message, x: Number(mCoords[1]), z: Number(mCoords[2]) };
      }
      return { message };
    });
    this.ui.renderValidation(this.validation, this.validationItems);
  }

  private async saveToDisk(): Promise<void> {
    try {
      const res = await fetch('/__dev/save-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ map: this.map }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        validation?: MapValidationResult;
        error?: string;
      };
      if (!res.ok) {
        this.ui.showToast(`Save failed: ${data.error ?? res.statusText}`, true);
        return;
      }
      if (data.validation) this.runValidation(data.validation);
      this.ui.showToast(
        data.validation?.valid
          ? 'Saved assets/maps/sector09_v1.json (Valid!)'
          : `Saved JSON (${data.validation?.errors.length ?? 0} validation warning(s))`,
        !(data.validation?.valid ?? true)
      );
    } catch (err) {
      this.ui.showToast(`Save error: ${(err as Error).message}`, true);
    }
  }

  private async togglePlaytest(): Promise<void> {
    if (this.playtestActive) {
      this.exitPlaytest();
      return;
    }

    if (this.viewMode === 'blueprint') {
      this.setView('3d');
    }

    // Find nearest walkable cell to current camera position
    const nav = rasterizeNavGrid(this.map, 0.6, true);
    const gStart = worldToGrid(this.camX, this.camZ, nav);
    let spawnX = this.camX;
    let spawnZ = this.camZ;
    if (nav.blocked[gStart.row * nav.cols + gStart.col] === 1) {
      outer: for (let r = 1; r <= 20; r++) {
        for (let dr = -r; dr <= r; dr++) {
          for (let dc = -r; dc <= r; dc++) {
            const nc = gStart.col + dc;
            const nr = gStart.row + dr;
            if (nc >= 0 && nc < nav.cols && nr >= 0 && nr < nav.rows) {
              if (nav.blocked[nr * nav.cols + nc] === 0) {
                const w = gridToWorld(nc, nr, nav);
                spawnX = w.x;
                spawnZ = w.z;
                break outer;
              }
            }
          }
        }
      }
    }

    this.playtestPred = await PredictionEngine.create(this.map);
    this.playtestPred.resetPosition(spawnX, spawnZ);
    this.playtestCam = new CameraController(window.innerWidth / window.innerHeight);
    this.playtestCam.yaw = this.camYaw;
    this.playtestEnts = new EntityRenderer();
    this.playtestAim = new AimIndicator(this.map);

    this.ctx.scene.add(this.playtestEnts.group, this.playtestAim.group);
    this.gizmoGroup.visible = false;
    this.playtestActive = true;
    this.playtestFullBright = this.lightingMode === 'fullbright';
    this.ui.setPlaytestMode(true);
    this.applyLightingMode();
  }

  private exitPlaytest(): void {
    if (!this.playtestActive) return;
    this.playtestActive = false;

    if (this.playtestPred) {
      const pos = this.playtestPred.getInterpolatedPosition();
      this.camX = pos.x;
      this.camZ = pos.z;
      this.playtestPred.dispose();
      this.playtestPred = null;
    }
    if (this.playtestEnts) {
      this.ctx.scene.remove(this.playtestEnts.group);
      this.playtestEnts = null;
    }
    if (this.playtestAim) {
      this.ctx.scene.remove(this.playtestAim.group);
      this.playtestAim = null;
    }
    if (this.playtestCam) {
      this.camYaw = this.playtestCam.yaw;
      this.playtestCam = null;
    }

    this.gizmoGroup.visible = true;
    this.ui.setPlaytestMode(false);
    this.applyCameraTransform();
    this.applyLightingMode();
  }

  private applyCameraTransform(): void {
    const horiz = this.camHeight * 0.62;
    const ox = Math.sin(this.camYaw) * horiz;
    const oz = Math.cos(this.camYaw) * horiz;
    this.ctx.camera.position.set(this.camX + ox, this.camHeight, this.camZ + oz);
    this.ctx.camera.lookAt(this.camX, 0.5, this.camZ);
    this.ctx.updateShadowFocus(this.camX, this.camZ);
    this.ctx.sharedUniforms.uCameraPos.value.copy(this.ctx.camera.position);
    this.ctx.sharedUniforms.uPlayerPos.value.set(this.camX, 1.0, this.camZ);
  }

  private screenToGround3D(clientX: number, clientY: number): { x: number; z: number } {
    this.ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.ctx.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.hitVec);
    if (!hit) return { x: this.camX, z: this.camZ };
    return { x: hit.x, z: hit.z };
  }

  private screenToGround2D(clientX: number, clientY: number): { x: number; z: number } {
    const hw = window.innerWidth * 0.5;
    const hh = window.innerHeight * 0.5;
    return {
      x: this.camX + (clientX - hw) / this.bpZoom,
      z: this.camZ + (clientY - hh) / this.bpZoom,
    };
  }

  private screenToWorld(clientX: number, clientY: number): { x: number; z: number } {
    return this.viewMode === 'blueprint'
      ? this.screenToGround2D(clientX, clientY)
      : this.screenToGround3D(clientX, clientY);
  }

  private pickHandleAt(wx: number, wz: number, clientX: number, clientY: number): number | null {
    if (this.viewMode === '3d' && this.heightHandlePos) {
      const v = new THREE.Vector3(
        this.heightHandlePos.wx,
        this.heightHandlePos.wy,
        this.heightHandlePos.wz
      ).project(this.ctx.camera);
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
      if (Math.hypot(clientX - sx, clientY - sy) <= 13) {
        return -1; // height handle
      }
    }

    const tol = this.viewMode === 'blueprint' ? 10 / this.bpZoom : Math.max(0.8, this.camHeight * 0.025);
    for (const h of this.cornerHandles) {
      if (Math.hypot(wx - h.wx, wz - h.wz) <= tol) {
        return h.idx;
      }
    }
    return null;
  }

  private pickEntityAt(wx: number, wz: number): EditorSelection | null {
    for (let i = this.map.zones.length - 1; i >= 0; i--) {
      const z = this.map.zones[i];
      if (Math.hypot(wx - z.x, wz - z.z) <= Math.max(1.2, z.radius)) {
        return { kind: 'zone', index: i };
      }
    }
    for (let i = this.map.lootSpawns.length - 1; i >= 0; i--) {
      const ls = this.map.lootSpawns[i];
      if (Math.hypot(wx - ls.x, wz - ls.z) <= 1.4) {
        return { kind: 'loot', index: i };
      }
    }
    for (let i = this.map.blocks.length - 1; i >= 0; i--) {
      if (pointInBox(wx, wz, getBlockAABB(this.map.blocks[i]))) {
        return { kind: 'block', index: i };
      }
    }
    if (this.map.reservedMegaBuildings) {
      for (let i = this.map.reservedMegaBuildings.length - 1; i >= 0; i--) {
        const p = this.map.reservedMegaBuildings[i];
        if (
          Math.abs(wx - p.x) <= p.width * 0.5 &&
          Math.abs(wz - p.z) <= p.depth * 0.5
        ) {
          return { kind: 'pad', index: i };
        }
      }
    }
    if (this.map.districts) {
      const hit = findDistrictAt(this.map, wx, wz);
      if (hit) {
        const idx = this.map.districts.indexOf(hit);
        if (idx >= 0) return { kind: 'district', index: idx };
      }
    }
    return null;
  }

  private stampAt(wx: number, wz: number): void {
    const sx = this.snap(wx);
    const sz = this.snap(wz);

    if (this.activeTool.kind === 'asset') {
      const targetMeshId = this.activeTool.meshId;
      const preset = ASSET_PRESETS.find((a) => a.meshId === targetMeshId);
      if (!preset) return;
      this.pushUndo();
      const blk = createBlockFromPreset(
        preset,
        sx,
        sz,
        this.map.blocks.map((b) => b.id)
      );
      this.map.blocks.push(blk);
      this.selection = { kind: 'block', index: this.map.blocks.length - 1 };
      this.rebuildMapScene();
    } else if (this.activeTool.kind === 'prefab') {
      const pf = EDITOR_PREFABS.find((p) => p.id === (this.activeTool as { kind: 'prefab'; prefabId: string }).prefabId);
      if (!pf) return;
      this.pushUndo();
      const blockIds = this.map.blocks.map((b) => b.id);
      let firstBlkIdx = -1;
      for (const tpl of pf.blocks) {
        const id = makeUniqueId(tpl.meshId, blockIds);
        blockIds.push(id);
        this.map.blocks.push({
          id,
          meshId: tpl.meshId,
          x: this.snap(sx + tpl.dx),
          z: this.snap(sz + tpl.dz),
          width: tpl.width,
          depth: tpl.depth,
          visualHeight: tpl.visualHeight,
          rotationY: tpl.rotationY,
          coverType: tpl.coverType,
        });
        if (firstBlkIdx === -1) firstBlkIdx = this.map.blocks.length - 1;
      }
      if (pf.zones) {
        const zoneIds = this.map.zones.map((z) => z.id);
        for (const zt of pf.zones) {
          const id = makeUniqueId(zt.type.toLowerCase(), zoneIds);
          zoneIds.push(id);
          this.map.zones.push({
            id,
            type: zt.type,
            x: this.snap(sx + zt.dx),
            z: this.snap(sz + zt.dz),
            radius: zt.radius,
          });
        }
      }
      if (pf.reservedPad) {
        this.map.reservedMegaBuildings ??= [];
        const padId = makeUniqueId(
          'mega_pad',
          this.map.reservedMegaBuildings.map((p) => p.buildingId)
        );
        const dist = findDistrictAt(this.map, sx, sz);
        this.map.reservedMegaBuildings.push({
          buildingId: padId,
          districtId: dist?.id ?? this.map.districts?.[0]?.id ?? 'sector09_outer',
          x: this.snap(sx + pf.reservedPad.dx),
          z: this.snap(sz + pf.reservedPad.dz),
          width: pf.reservedPad.width,
          depth: pf.reservedPad.depth,
          entrySides: [...pf.reservedPad.entrySides],
          stories: pf.reservedPad.stories,
          visualHeight: pf.reservedPad.visualHeight,
        });
      }
      if (firstBlkIdx >= 0) this.selection = { kind: 'block', index: firstBlkIdx };
      this.rebuildMapScene();
    } else if (this.activeTool.kind === 'zone') {
      const zt = this.activeTool.zoneType;
      this.pushUndo();
      const id = makeUniqueId(
        zt.toLowerCase(),
        this.map.zones.map((z) => z.id)
      );
      const radius = zt === 'EXTRACTION_PAD' ? 4.5 : zt === 'RD_VAULT' ? 3.0 : 2.5;
      this.map.zones.push({ id, type: zt, x: sx, z: sz, radius });
      this.selection = { kind: 'zone', index: this.map.zones.length - 1 };
      this.rebuildMapScene();
    } else if (this.activeTool.kind === 'loot') {
      this.pushUndo();
      this.map.lootSpawns.push({ x: sx, z: sz, tier: this.activeTool.tier });
      this.selection = { kind: 'loot', index: this.map.lootSpawns.length - 1 };
    }

    this.runValidation();
    this.rebuildGizmos();
    this.ui.renderInspector(this.map, this.selection);
  }

  private rotateSelection(): void {
    if (!this.selection || this.selection.kind !== 'block') return;
    const b = this.map.blocks[this.selection.index];
    if (!b) return;
    this.pushUndo();
    if (b.coverType === 'FULL_WALL') {
      b.rotationY = (Math.abs(b.rotationY) < 1e-3 ? Math.PI / 2 : 0) as OctantRotationY;
    } else {
      const curIdx = OCTANT_ROTATIONS.findIndex((r) => Math.abs(r - b.rotationY) < 1e-3);
      const nextIdx = curIdx >= 0 ? (curIdx + 1) % 8 : 1;
      b.rotationY = OCTANT_ROTATIONS[nextIdx];
    }
    this.rebuildMapScene();
    this.runValidation();
    this.rebuildGizmos();
    this.ui.renderInspector(this.map, this.selection);
  }

  private duplicateSelection(): void {
    if (!this.selection) return;
    this.pushUndo();
    if (this.selection.kind === 'block') {
      const src = this.map.blocks[this.selection.index];
      if (!src) return;
      const copy: MapColliderBlock = {
        ...src,
        id: makeUniqueId(src.meshId, this.map.blocks.map((b) => b.id)),
        x: src.x + 2,
        z: src.z + 2,
      };
      this.map.blocks.push(copy);
      this.selection = { kind: 'block', index: this.map.blocks.length - 1 };
      this.rebuildMapScene();
    } else if (this.selection.kind === 'zone') {
      const src = this.map.zones[this.selection.index];
      if (!src) return;
      this.map.zones.push({
        ...src,
        id: makeUniqueId(src.type.toLowerCase(), this.map.zones.map((z) => z.id)),
        x: src.x + 2,
        z: src.z + 2,
      });
      this.selection = { kind: 'zone', index: this.map.zones.length - 1 };
      this.rebuildMapScene();
    } else if (this.selection.kind === 'loot') {
      const src = this.map.lootSpawns[this.selection.index];
      if (!src) return;
      this.map.lootSpawns.push({ ...src, x: src.x + 2, z: src.z + 2 });
      this.selection = { kind: 'loot', index: this.map.lootSpawns.length - 1 };
    }
    this.runValidation();
    this.rebuildGizmos();
    this.ui.renderInspector(this.map, this.selection);
  }

  private deleteSelection(): void {
    if (!this.selection) return;
    this.pushUndo();
    const { kind, index } = this.selection;
    if (kind === 'block') {
      this.map.blocks.splice(index, 1);
      this.rebuildMapScene();
    } else if (kind === 'zone') {
      this.map.zones.splice(index, 1);
      this.rebuildMapScene();
    } else if (kind === 'loot') {
      this.map.lootSpawns.splice(index, 1);
    } else if (kind === 'district' && this.map.districts) {
      this.map.districts.splice(index, 1);
    } else if (kind === 'pad' && this.map.reservedMegaBuildings) {
      this.map.reservedMegaBuildings.splice(index, 1);
      this.rebuildMapScene();
    }
    this.selection = null;
    this.runValidation();
    this.rebuildGizmos();
    this.ui.renderInspector(this.map, null);
  }

  private getSelectionCorners(sel: EditorSelection): Array<{ x: number; z: number }> {
    if (sel.kind === 'block') {
      const b = this.map.blocks[sel.index];
      return b ? getBlockCorners2D(b) : [];
    }
    if (sel.kind === 'pad' && this.map.reservedMegaBuildings) {
      const p = this.map.reservedMegaBuildings[sel.index];
      if (!p) return [];
      const hw = p.width * 0.5;
      const hd = p.depth * 0.5;
      return [
        { x: p.x - hw, z: p.z - hd },
        { x: p.x + hw, z: p.z - hd },
        { x: p.x + hw, z: p.z + hd },
        { x: p.x - hw, z: p.z + hd },
      ];
    }
    if (sel.kind === 'district' && this.map.districts) {
      const d = this.map.districts[sel.index];
      if (!d) return [];
      return [
        { x: d.bounds.minX, z: d.bounds.minZ },
        { x: d.bounds.maxX, z: d.bounds.minZ },
        { x: d.bounds.maxX, z: d.bounds.maxZ },
        { x: d.bounds.minX, z: d.bounds.maxZ },
      ];
    }
    if (sel.kind === 'zone') {
      const z = this.map.zones[sel.index];
      if (!z) return [];
      return [
        { x: z.x + z.radius, z: z.z },
        { x: z.x - z.radius, z: z.z },
        { x: z.x, z: z.z + z.radius },
        { x: z.x, z: z.z - z.radius },
      ];
    }
    return [];
  }

  private rebuildGizmos(): void {
    for (const obj of this.gizmoMeshes) {
      this.gizmoGroup.remove(obj);
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
    }
    this.gizmoMeshes.length = 0;
    this.cornerHandles.length = 0;
    this.heightHandlePos = null;

    if (!this.selection) return;
    const corners = this.getSelectionCorners(this.selection);
    if (corners.length === 4) {
      const pts = [
        new THREE.Vector3(corners[0].x, 0.14, corners[0].z),
        new THREE.Vector3(corners[1].x, 0.14, corners[1].z),
        new THREE.Vector3(corners[2].x, 0.14, corners[2].z),
        new THREE.Vector3(corners[3].x, 0.14, corners[3].z),
        new THREE.Vector3(corners[0].x, 0.14, corners[0].z),
      ];
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false })
      );
      line.renderOrder = 30;
      this.gizmoGroup.add(line);
      this.gizmoMeshes.push(line);

      const handleGeo = new THREE.BoxGeometry(0.55, 0.25, 0.55);
      const handleMat = new THREE.MeshBasicMaterial({ color: 0xff9633, depthTest: false });
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(handleGeo.clone(), handleMat.clone());
        m.position.set(corners[i].x, 0.2, corners[i].z);
        m.renderOrder = 31;
        this.gizmoGroup.add(m);
        this.gizmoMeshes.push(m);
        this.cornerHandles.push({ wx: corners[i].x, wz: corners[i].z, idx: i });
      }
      handleGeo.dispose();
      handleMat.dispose();
    }

    if (this.selection.kind === 'block') {
      const b = this.map.blocks[this.selection.index];
      if (b) {
        const hMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, depthTest: false });
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), hMat);
        m.position.set(b.x, b.visualHeight + 0.5, b.z);
        m.renderOrder = 32;
        this.gizmoGroup.add(m);
        this.gizmoMeshes.push(m);
        this.heightHandlePos = { wx: b.x, wy: b.visualHeight + 0.5, wz: b.z };
      }
    }
  }

  private resizeBlueprintCanvas(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.bpCanvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    this.bpCanvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
  }

  private drawBlueprint(): void {
    if (this.viewMode !== 'blueprint') return;
    const ctx = this.bpCtx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.bpCanvas.width;
    const h = this.bpCanvas.height;
    const scale = this.bpZoom * dpr;
    const cx = w * 0.5;
    const cy = h * 0.5;

    const toPx = (wx: number, wz: number): [number, number] => [
      cx + (wx - this.camX) * scale,
      cy + (wz - this.camZ) * scale,
    ];

    ctx.fillStyle = '#090d13';
    ctx.fillRect(0, 0, w, h);

    // Map bounds
    const hw = this.map.bounds.width * 0.5;
    const hd = this.map.bounds.depth * 0.5;
    const [bx0, bz0] = toPx(-hw, -hd);
    const [bx1, bz1] = toPx(hw, hd);

    // 10m grid lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -hw; x <= hw; x += 10) {
      const [px] = toPx(x, 0);
      ctx.moveTo(px, bz0);
      ctx.lineTo(px, bz1);
    }
    for (let z = -hd; z <= hd; z += 10) {
      const [, pz] = toPx(0, z);
      ctx.moveTo(bx0, pz);
      ctx.lineTo(bx1, pz);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 150, 51, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx0, bz0, bx1 - bx0, bz1 - bz0);

    // Districts
    const tierColors = ['', 'rgba(148,163,184,0.10)', 'rgba(56,189,248,0.12)', 'rgba(255,150,51,0.14)', 'rgba(255,46,76,0.16)'];
    const tierStrokes = ['', '#64748b', '#38bdf8', '#ff9633', '#ff2e4c'];
    for (const d of this.map.districts ?? []) {
      const [x0, z0] = toPx(d.bounds.minX, d.bounds.minZ);
      const [x1, z1] = toPx(d.bounds.maxX, d.bounds.maxZ);
      ctx.fillStyle = tierColors[d.dangerTier] ?? tierColors[1];
      ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
      ctx.strokeStyle = tierStrokes[d.dangerTier] ?? '#64748b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x0, z0, x1 - x0, z1 - z0);
      ctx.setLineDash([]);
      ctx.fillStyle = tierStrokes[d.dangerTier];
      ctx.font = `${Math.round(11 * dpr)}px Consolas, monospace`;
      ctx.fillText(`${d.name} [T${d.dangerTier}]`, x0 + 6, z0 + 14 * dpr);
    }

    // Reserved Mega Building Pads
    for (const p of this.map.reservedMegaBuildings ?? []) {
      const [x0, z0] = toPx(p.x - p.width * 0.5, p.z - p.depth * 0.5);
      const pw = p.width * scale;
      const pd = p.depth * scale;
      ctx.fillStyle = 'rgba(255, 150, 51, 0.14)';
      ctx.fillRect(x0, z0, pw, pd);
      ctx.strokeStyle = '#ff9633';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0, z0, pw, pd);
      ctx.fillStyle = '#ffd1a1';
      ctx.font = `${Math.round(10 * dpr)}px Consolas, monospace`;
      ctx.fillText(`PAD: ${p.buildingId} (${p.entrySides.join(',')})`, x0 + 4, z0 + 13 * dpr);
    }

    // Blocks (FULL_WALL + rotated OBB covers)
    for (const b of this.map.blocks) {
      const corners = getBlockCorners2D(b);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const [px, pz] = toPx(corners[i].x, corners[i].z);
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.closePath();

      if (b.coverType === 'FULL_WALL') {
        ctx.fillStyle = 'rgba(71, 85, 105, 0.85)';
        ctx.strokeStyle = '#cbd5e1';
      } else if (b.coverType === 'MID_COVER') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.strokeStyle = '#38bdf8';
      } else if (b.coverType === 'LOW_COVER') {
        ctx.fillStyle = 'rgba(255, 150, 51, 0.42)';
        ctx.strokeStyle = '#ff9633';
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.strokeStyle = '#94a3b8';
      }
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();

      // Orientation tick on non-wall blocks
      if (b.coverType !== 'FULL_WALL') {
        const [ocx, ocz] = toPx(b.x, b.z);
        const [ofx, ofz] = toPx(
          b.x + Math.cos(b.rotationY) * (b.width * 0.45),
          b.z - Math.sin(b.rotationY) * (b.width * 0.45)
        );
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(ocx, ocz);
        ctx.lineTo(ofx, ofz);
        ctx.stroke();
      }
    }

    // Zones
    for (const z of this.map.zones) {
      const [zx, zz] = toPx(z.x, z.z);
      const rPx = z.radius * scale;
      ctx.beginPath();
      ctx.arc(zx, zz, rPx, 0, Math.PI * 2);
      ctx.fillStyle =
        z.type === 'SPAWN_AIRLOCK'
          ? 'rgba(34, 197, 94, 0.25)'
          : z.type === 'EXTRACTION_PAD'
            ? 'rgba(255, 150, 51, 0.28)'
            : 'rgba(56, 189, 248, 0.28)';
      ctx.strokeStyle =
        z.type === 'SPAWN_AIRLOCK'
          ? '#22c55e'
          : z.type === 'EXTRACTION_PAD'
            ? '#ff9633'
            : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `${Math.round(10 * dpr)}px Consolas, monospace`;
      ctx.fillText(z.id, zx + rPx + 4, zz + 4);
    }

    // Loot spawns
    for (const ls of this.map.lootSpawns) {
      const [lx, lz] = toPx(ls.x, ls.z);
      ctx.beginPath();
      ctx.arc(lx, lz, Math.max(3, 0.6 * scale), 0, Math.PI * 2);
      ctx.fillStyle = ls.tier === 3 ? '#ff2e4c' : ls.tier === 2 ? '#ff9633' : '#38bdf8';
      ctx.fill();
    }

    // Red validation markers
    for (const item of this.validationItems) {
      if (item.x === undefined || item.z === undefined) continue;
      const [ex, ez] = toPx(item.x, item.z);
      ctx.strokeStyle = '#ff2e4c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ex, ez, 14 * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Active selection + corner handles
    if (this.selection) {
      const corners = this.getSelectionCorners(this.selection);
      if (corners.length === 4) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const [px, pz] = toPx(corners[i].x, corners[i].z);
          if (i === 0) ctx.moveTo(px, pz);
          else ctx.lineTo(px, pz);
        }
        ctx.closePath();
        ctx.stroke();
        for (const hPt of this.cornerHandles) {
          const [hx, hz] = toPx(hPt.wx, hPt.wz);
          ctx.fillStyle = '#ff9633';
          ctx.fillRect(hx - 4 * dpr, hz - 4 * dpr, 8 * dpr, 8 * dpr);
        }
      }
    }

    // Rect drag preview
    if (this.drag.kind === 'rect_paint') {
      const minX = Math.min(this.drag.startX, this.drag.curX);
      const maxX = Math.max(this.drag.startX, this.drag.curX);
      const minZ = Math.min(this.drag.startZ, this.drag.curZ);
      const maxZ = Math.max(this.drag.startZ, this.drag.curZ);
      const [rx0, rz0] = toPx(minX, minZ);
      const [rx1, rz1] = toPx(maxX, maxZ);
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 2;
      ctx.fillRect(rx0, rz0, rx1 - rx0, rz1 - rz0);
      ctx.strokeRect(rx0, rz0, rx1 - rx0, rz1 - rz0);
    }
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    return (
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement
    );
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (this.isTypingInInput(e.target)) return;

      if (this.playtestActive) {
        this.keys.add(e.code);
        if (e.code === 'KeyV') {
          this.playtestFullBright = !this.playtestFullBright;
          this.applyLightingMode();
        } else if (e.code === 'Escape') {
          this.exitPlaytest();
        }
        return;
      }

      if (e.code === 'Tab') {
        e.preventDefault();
        this.setView(this.viewMode === '3d' ? 'blueprint' : '3d');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        this.redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
        e.preventDefault();
        this.duplicateSelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        void this.saveToDisk();
        return;
      }

      this.keys.add(e.code);
      if (e.code === 'KeyV') {
        this.setLighting(this.lightingMode === 'fullbright' ? 'noir' : 'fullbright');
      } else if (e.code === 'KeyR') {
        this.rotateSelection();
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        this.deleteSelection();
      } else if (e.code === 'Escape') {
        this.activeTool = { kind: 'select' };
        this.selection = null;
        this.ui.renderPalette(this.activeTool);
        this.rebuildGizmos();
        this.ui.renderInspector(this.map, null);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    const onPointerDown = (e: MouseEvent): void => {
      if (this.playtestActive) {
        if (e.button === 1) {
          e.preventDefault();
          this.drag = { kind: 'pan_mmb', lastX: e.clientX, lastY: e.clientY };
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && target.closest('#ed-root')) return;

      if (e.button === 1 || (e.button === 2 && this.viewMode === 'blueprint')) {
        e.preventDefault();
        this.drag = { kind: 'pan_mmb', lastX: e.clientX, lastY: e.clientY };
        return;
      }
      if (e.button === 2) {
        this.activeTool = { kind: 'select' };
        this.ui.renderPalette(this.activeTool);
        return;
      }
      if (e.button !== 0) return;

      const world = this.screenToWorld(e.clientX, e.clientY);
      this.ptrWorldX = world.x;
      this.ptrWorldZ = world.z;

      if (this.activeTool.kind === 'district_rect' || this.activeTool.kind === 'pad_rect') {
        const sx = this.snap(world.x);
        const sz = this.snap(world.z);
        this.drag = {
          kind: 'rect_paint',
          mode: this.activeTool.kind === 'district_rect' ? 'district' : 'pad',
          startX: sx,
          startZ: sz,
          curX: sx,
          curZ: sz,
        };
        return;
      }

      if (this.activeTool.kind !== 'select') {
        this.stampAt(world.x, world.z);
        return;
      }

      // Check selection handles first
      if (this.selection) {
        const handleIdx = this.pickHandleAt(world.x, world.z, e.clientX, e.clientY);
        if (handleIdx === -1 && this.selection.kind === 'block') {
          const b = this.map.blocks[this.selection.index];
          if (b) {
            this.drag = {
              kind: 'resize_height',
              startScreenY: e.clientY,
              origHeight: b.visualHeight,
              origSnapshot: JSON.stringify(this.map),
              moved: false,
            };
            return;
          }
        } else if (handleIdx !== null && handleIdx >= 0) {
          const corners = this.getSelectionCorners(this.selection);
          const opp = corners[(handleIdx + 2) % 4];
          if (opp) {
            this.drag = {
              kind: 'resize_corner',
              cornerIdx: handleIdx,
              origSnapshot: JSON.stringify(this.map),
              moved: false,
              anchorX: opp.x,
              anchorZ: opp.z,
            };
            return;
          }
        }
      }

      const picked = this.pickEntityAt(world.x, world.z);
      this.selection = picked;
      this.rebuildGizmos();
      this.ui.renderInspector(this.map, this.selection);

      if (picked) {
        this.drag = {
          kind: 'move',
          startWorldX: world.x,
          startWorldZ: world.z,
          origSnapshot: JSON.stringify(this.map),
          moved: false,
        };
      }
    };

    const onPointerMove = (e: MouseEvent): void => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (this.playtestActive) {
        if (this.drag.kind === 'pan_mmb' && this.playtestCam) {
          this.playtestCam.rotateYaw(-(e.clientX - this.drag.lastX) * 0.006);
          this.drag.lastX = e.clientX;
        }
        return;
      }

      const world = this.screenToWorld(e.clientX, e.clientY);
      this.ptrWorldX = world.x;
      this.ptrWorldZ = world.z;
      this.ui.updateCoords(this.camX, this.camZ, world.x, world.z);

      if (this.drag.kind === 'pan_mmb') {
        const dx = e.clientX - this.drag.lastX;
        const dy = e.clientY - this.drag.lastY;
        this.drag.lastX = e.clientX;
        this.drag.lastY = e.clientY;
        if (this.viewMode === 'blueprint') {
          this.camX -= dx / this.bpZoom;
          this.camZ -= dy / this.bpZoom;
          this.drawBlueprint();
        } else {
          this.camYaw -= dx * 0.006;
          this.applyCameraTransform();
        }
        return;
      }

      if (this.drag.kind === 'rect_paint') {
        this.drag.curX = this.snap(world.x);
        this.drag.curZ = this.snap(world.z);
        if (this.viewMode === 'blueprint') this.drawBlueprint();
        return;
      }

      if (this.drag.kind === 'move' && this.selection) {
        const dx = this.snap(world.x - this.drag.startWorldX);
        const dz = this.snap(world.z - this.drag.startWorldZ);
        if (Math.abs(dx) > 1e-4 || Math.abs(dz) > 1e-4) {
          this.drag.moved = true;
          const orig = JSON.parse(this.drag.origSnapshot) as MapDefinition;
          if (this.selection.kind === 'block') {
            this.map.blocks[this.selection.index].x = orig.blocks[this.selection.index].x + dx;
            this.map.blocks[this.selection.index].z = orig.blocks[this.selection.index].z + dz;
          } else if (this.selection.kind === 'zone') {
            this.map.zones[this.selection.index].x = orig.zones[this.selection.index].x + dx;
            this.map.zones[this.selection.index].z = orig.zones[this.selection.index].z + dz;
          } else if (this.selection.kind === 'loot') {
            this.map.lootSpawns[this.selection.index].x = orig.lootSpawns[this.selection.index].x + dx;
            this.map.lootSpawns[this.selection.index].z = orig.lootSpawns[this.selection.index].z + dz;
          } else if (this.selection.kind === 'pad' && this.map.reservedMegaBuildings) {
            const op = orig.reservedMegaBuildings![this.selection.index];
            this.map.reservedMegaBuildings[this.selection.index].x = op.x + dx;
            this.map.reservedMegaBuildings[this.selection.index].z = op.z + dz;
          } else if (this.selection.kind === 'district' && this.map.districts) {
            const od = orig.districts![this.selection.index];
            this.map.districts[this.selection.index].bounds = {
              minX: od.bounds.minX + dx,
              maxX: od.bounds.maxX + dx,
              minZ: od.bounds.minZ + dz,
              maxZ: od.bounds.maxZ + dz,
            };
          }
          this.rebuildGizmos();
          if (this.viewMode === 'blueprint') this.drawBlueprint();
        }
        return;
      }

      if (this.drag.kind === 'resize_corner' && this.selection) {
        this.drag.moved = true;
        const sx = this.snap(world.x);
        const sz = this.snap(world.z);
        if (this.selection.kind === 'block') {
          const b = this.map.blocks[this.selection.index];
          const cx = (this.drag.anchorX + sx) * 0.5;
          const cz = (this.drag.anchorZ + sz) * 0.5;
          const dx = sx - this.drag.anchorX;
          const dz = sz - this.drag.anchorZ;
          const cos = Math.cos(b.rotationY);
          const sin = Math.sin(b.rotationY);
          const localW = Math.abs(dx * cos - dz * sin);
          const localD = Math.abs(dx * sin + dz * cos);
          b.x = cx;
          b.z = cz;
          b.width = Math.max(0.5, this.snap(localW));
          b.depth = Math.max(0.5, this.snap(localD));
        } else if (this.selection.kind === 'pad' && this.map.reservedMegaBuildings) {
          const p = this.map.reservedMegaBuildings[this.selection.index];
          p.x = (this.drag.anchorX + sx) * 0.5;
          p.z = (this.drag.anchorZ + sz) * 0.5;
          p.width = Math.max(4, Math.abs(sx - this.drag.anchorX));
          p.depth = Math.max(4, Math.abs(sz - this.drag.anchorZ));
        } else if (this.selection.kind === 'district' && this.map.districts) {
          const d = this.map.districts[this.selection.index];
          d.bounds = {
            minX: Math.min(this.drag.anchorX, sx),
            maxX: Math.max(this.drag.anchorX, sx),
            minZ: Math.min(this.drag.anchorZ, sz),
            maxZ: Math.max(this.drag.anchorZ, sz),
          };
        } else if (this.selection.kind === 'zone') {
          const z = this.map.zones[this.selection.index];
          z.radius = Math.max(1, this.snap(Math.hypot(sx - z.x, sz - z.z)));
        }
        this.rebuildGizmos();
        if (this.viewMode === 'blueprint') this.drawBlueprint();
        return;
      }

      if (this.drag.kind === 'resize_height' && this.selection?.kind === 'block') {
        const dy = this.drag.startScreenY - e.clientY;
        const deltaH = Math.round((dy * 0.08) / 0.25) * 0.25;
        const b = this.map.blocks[this.selection.index];
        if (b && Math.abs(deltaH) > 0) {
          this.drag.moved = true;
          b.visualHeight = Math.max(0.5, Number((this.drag.origHeight + deltaH).toFixed(2)));
          this.rebuildGizmos();
        }
      }
    };

    const onPointerUp = (): void => {
      if (this.drag.kind === 'rect_paint') {
        const minX = Math.min(this.drag.startX, this.drag.curX);
        const maxX = Math.max(this.drag.startX, this.drag.curX);
        const minZ = Math.min(this.drag.startZ, this.drag.curZ);
        const maxZ = Math.max(this.drag.startZ, this.drag.curZ);
        if (maxX - minX >= 2 && maxZ - minZ >= 2) {
          this.pushUndo();
          if (this.drag.mode === 'district') {
            this.map.districts ??= [];
            const id = makeUniqueId(
              'district',
              this.map.districts.map((d) => d.id)
            );
            const dist: MapDistrict = {
              id,
              name: id.toUpperCase(),
              dangerTier: 2,
              bounds: { minX, maxX, minZ, maxZ },
              lootTierWeights: { tier1: 40, tier2: 40, tier3: 15, tier4: 5 },
            };
            this.map.districts.push(dist);
            this.selection = { kind: 'district', index: this.map.districts.length - 1 };
          } else {
            this.map.reservedMegaBuildings ??= [];
            const buildingId = makeUniqueId(
              'mega_pad',
              this.map.reservedMegaBuildings.map((p) => p.buildingId)
            );
            const cx = (minX + maxX) * 0.5;
            const cz = (minZ + maxZ) * 0.5;
            const dist = findDistrictAt(this.map, cx, cz);
            const pad: ReservedBuildingPad = {
              buildingId,
              districtId: dist?.id ?? this.map.districts?.[0]?.id ?? 'sector09_outer',
              x: cx,
              z: cz,
              width: maxX - minX,
              depth: maxZ - minZ,
              entrySides: ['N', 'S', 'E', 'W'],
              stories: 2,
              visualHeight: 14,
            };
            this.map.reservedMegaBuildings.push(pad);
            this.selection = { kind: 'pad', index: this.map.reservedMegaBuildings.length - 1 };
            this.rebuildMapScene();
          }
          this.runValidation();
          this.rebuildGizmos();
          this.ui.renderInspector(this.map, this.selection);
        }
        this.drag = { kind: 'none' };
        return;
      }

      if (
        (this.drag.kind === 'move' ||
          this.drag.kind === 'resize_corner' ||
          this.drag.kind === 'resize_height') &&
        this.drag.moved
      ) {
        this.undoStack.push(this.drag.origSnapshot);
        if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
        this.redoStack.length = 0;
        this.rebuildMapScene();
        this.runValidation();
        this.rebuildGizmos();
        this.ui.renderInspector(this.map, this.selection);
      }

      this.drag = { kind: 'none' };
    };

    const onWheel = (e: WheelEvent): void => {
      if (this.playtestActive) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest('#ed-root')) return;
      e.preventDefault();
      if (this.viewMode === 'blueprint') {
        const before = this.screenToGround2D(e.clientX, e.clientY);
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        this.bpZoom = Math.max(0.8, Math.min(30, this.bpZoom * factor));
        const after = this.screenToGround2D(e.clientX, e.clientY);
        this.camX += before.x - after.x;
        this.camZ += before.z - after.z;
        this.drawBlueprint();
      } else {
        this.camHeight = Math.max(8, Math.min(180, this.camHeight * (e.deltaY > 0 ? 1.12 : 0.89)));
        this.applyCameraTransform();
      }
    };

    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.drag = { kind: 'none' };
    });
    window.addEventListener('resize', () => {
      this.resizeBlueprintCanvas();
      this.playtestCam?.resize(window.innerWidth / window.innerHeight);
    });
  }

  public update(dtMs: number, nowMs: number): void {
    const dtSec = dtMs / 1000;

    if (this.playtestActive && this.playtestPred && this.playtestCam && this.playtestEnts && this.playtestAim) {
      if (this.keys.has('KeyQ')) this.playtestCam.rotateYaw(2.1 * dtSec);
      if (this.keys.has('KeyE')) this.playtestCam.rotateYaw(-2.1 * dtSec);
      const fwd = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
      const rgt = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
      const { moveX, moveZ } = this.playtestCam.transformWASD(fwd, rgt);
      const cursor = this.playtestCam.screenToAimPlane(
        this.mouseX,
        this.mouseY,
        window.innerWidth,
        window.innerHeight
      );
      this.playtestPred.advanceFrame(dtMs, moveX, moveZ, () => 0);
      const uPos = this.playtestPred.getInterpolatedPosition();
      this.playtestCam.update(dtSec, uPos.x, uPos.z, cursor.x, cursor.z);
      this.ctx.camera.position.copy(this.playtestCam.camera.position);
      this.ctx.camera.quaternion.copy(this.playtestCam.camera.quaternion);
      this.ctx.updateShadowFocus(uPos.x, uPos.z);

      const renderCursor = this.playtestCam.screenToAimPlane(
        this.mouseX,
        this.mouseY,
        window.innerWidth,
        window.innerHeight
      );
      const aimYaw = dirToYaw(renderCursor.x - uPos.x, renderCursor.z - uPos.z);
      if (this.playtestFullBright) {
        this.visibility.setFullBright();
      } else {
        this.visibility.update(uPos.x, uPos.z, aimYaw, DEFAULT_FOV_DEG, DEFAULT_FOV_RANGE_M);
      }
      this.ctx.sharedUniforms.uFovCenter.value.set(uPos.x, uPos.z);
      this.ctx.sharedUniforms.uCameraPos.value.copy(this.ctx.camera.position);
      this.ctx.sharedUniforms.uPlayerPos.value.set(uPos.x, 1.0, uPos.z);
      this.playtestEnts.updateLocal(uPos.x, uPos.z, aimYaw, false, false);
      this.playtestAim.update(uPos.x, uPos.z, aimYaw, renderCursor.x, renderCursor.z);
      this.mapRenderer.updateCutaway(
        dtSec,
        this.ctx.camera.position,
        this.ctx.sharedUniforms.uPlayerPos.value,
        new THREE.Vector3(renderCursor.x, AIM_PLANE_Y, renderCursor.z)
      );
      this.mapRenderer.updateAtmosphere(dtSec, uPos.x, uPos.z);
      return;
    }

    // Free-cam / Blueprint WASD movement
    if (this.keys.has('KeyQ') && this.viewMode === '3d') {
      this.camYaw += 2.0 * dtSec;
    }
    if (this.keys.has('KeyE') && this.viewMode === '3d') {
      this.camYaw -= 2.0 * dtSec;
    }

    const fwd = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const rgt = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    if (fwd !== 0 || rgt !== 0) {
      const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 35 : 18;
      if (this.viewMode === 'blueprint') {
        const len = Math.hypot(fwd, rgt);
        this.camX += (rgt / len) * speed * dtSec;
        this.camZ -= (fwd / len) * speed * dtSec;
      } else {
        const fwdX = -Math.sin(this.camYaw);
        const fwdZ = -Math.cos(this.camYaw);
        const rgtX = Math.cos(this.camYaw);
        const rgtZ = -Math.sin(this.camYaw);
        let mx = fwdX * fwd + rgtX * rgt;
        let mz = fwdZ * fwd + rgtZ * rgt;
        const len = Math.hypot(mx, mz);
        if (len > 1) {
          mx /= len;
          mz /= len;
        }
        this.camX += mx * speed * dtSec;
        this.camZ += mz * speed * dtSec;
      }
      this.ui.updateCoords(this.camX, this.camZ, this.ptrWorldX, this.ptrWorldZ);
    }

    if (this.viewMode === 'blueprint') {
      this.drawBlueprint();
      return;
    }

    this.applyCameraTransform();
    if (this.lightingMode === 'noir') {
      this.visibility.update(
        this.camX,
        this.camZ,
        -Math.PI * 0.5 - this.camYaw,
        DEFAULT_FOV_DEG,
        DEFAULT_FOV_RANGE_M
      );
      this.ctx.sharedUniforms.uFovCenter.value.set(this.camX, this.camZ);
    }
    this.mapRenderer.updateExtractionZones([], nowMs * 0.001);
    this.mapRenderer.updateAtmosphere(dtSec, this.camX, this.camZ);
    this.mapRenderer.updateCutaway(dtSec, this.ctx.camera.position, this.ctx.sharedUniforms.uPlayerPos.value);
  }
}
