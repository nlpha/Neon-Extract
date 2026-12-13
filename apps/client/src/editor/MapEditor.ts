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
import { BlueprintRenderer } from './BlueprintRenderer.js';
import { EditorInputHandler } from './EditorInputHandler.js';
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

const MAX_HISTORY = 60;

export class MapEditor {
  private readonly ctx: MapEditorContext;
  private readonly ui: EditorUI;
  private readonly blueprint: BlueprintRenderer;
  private readonly input: EditorInputHandler;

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

    // Blueprint canvas renderer
    this.blueprint = new BlueprintRenderer(ctx.appEl);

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

    this.input = new EditorInputHandler({
      isPlaytestActive: () => this.playtestActive,
      togglePlaytestFullBright: () => {
        this.playtestFullBright = !this.playtestFullBright;
        this.applyLightingMode();
      },
      exitPlaytest: () => this.exitPlaytest(),
      rotatePlaytestYaw: (deltaRad) => {
        this.playtestCam?.rotateYaw(deltaRad);
      },
      getViewMode: () => this.viewMode,
      setView: (mode) => this.setView(mode),
      getLightingMode: () => this.lightingMode,
      setLighting: (mode) => this.setLighting(mode),
      undo: () => this.undo(),
      redo: () => this.redo(),
      duplicateSelection: () => this.duplicateSelection(),
      saveToDisk: () => this.saveToDisk(),
      rotateSelection: () => this.rotateSelection(),
      deleteSelection: () => this.deleteSelection(),
      clearToolAndSelection: () => {
        this.activeTool = { kind: 'select' };
        this.selection = null;
        this.ui.renderPalette(this.activeTool);
        this.rebuildGizmos();
        this.ui.renderInspector(this.map, null);
      },
      resetToolToSelect: () => {
        this.activeTool = { kind: 'select' };
        this.ui.renderPalette(this.activeTool);
      },
      getActiveTool: () => this.activeTool,
      getSelection: () => this.selection,
      selectEntity: (sel) => {
        this.selection = sel;
        this.rebuildGizmos();
        this.ui.renderInspector(this.map, this.selection);
      },
      getMap: () => this.map,
      snap: (v) => this.snap(v),
      screenToWorld: (cx, cy) => this.screenToWorld(cx, cy),
      stampAt: (wx, wz) => this.stampAt(wx, wz),
      pickHandleAt: (wx, wz, cx, cy) => this.pickHandleAt(wx, wz, cx, cy),
      getSelectionCorners: (sel) => this.getSelectionCorners(sel),
      pickEntityAt: (wx, wz) => this.pickEntityAt(wx, wz),
      panBlueprint: (dxPx, dyPx) => {
        this.camX -= dxPx / this.bpZoom;
        this.camZ -= dyPx / this.bpZoom;
        this.drawBlueprint();
      },
      rotateFreeCamYaw: (deltaRad) => {
        this.camYaw += deltaRad;
        this.applyCameraTransform();
      },
      zoomBlueprintAt: (clientX, clientY, deltaY) => {
        const before = this.screenToGround2D(clientX, clientY);
        const factor = deltaY < 0 ? 1.15 : 1 / 1.15;
        this.bpZoom = Math.max(0.8, Math.min(30, this.bpZoom * factor));
        const after = this.screenToGround2D(clientX, clientY);
        this.camX += before.x - after.x;
        this.camZ += before.z - after.z;
        this.drawBlueprint();
      },
      zoomFreeCam: (deltaY) => {
        this.camHeight = Math.max(8, Math.min(180, this.camHeight * (deltaY > 0 ? 1.12 : 0.89)));
        this.applyCameraTransform();
      },
      updateCoordsUI: (worldX, worldZ) => {
        this.ui.updateCoords(this.camX, this.camZ, worldX, worldZ);
      },
      drawBlueprintIfActive: () => {
        if (this.viewMode === 'blueprint') this.drawBlueprint();
      },
      onGeometryDragPreview: () => {
        this.rebuildGizmos();
        if (this.viewMode === 'blueprint') this.drawBlueprint();
      },
      onHeightDragPreview: () => {
        this.rebuildGizmos();
      },
      commitRectPaint: (mode, minX, maxX, minZ, maxZ) => {
        this.commitRectPaint(mode, minX, maxX, minZ, maxZ);
      },
      commitTransformDrag: (origSnapshot) => {
        this.undoStack.push(origSnapshot);
        if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
        this.redoStack.length = 0;
        this.rebuildMapScene();
        this.runValidation();
        this.rebuildGizmos();
        this.ui.renderInspector(this.map, this.selection);
      },
      onWindowResize: () => {
        this.blueprint.resize();
        this.playtestCam?.resize(window.innerWidth / window.innerHeight);
      },
    });

    this.runValidation(ctx.initialValidation);
    this.ui.updateToolbar(this.viewMode, this.lightingMode, this.snapM);
    this.ui.renderInspector(this.map, this.selection);
    this.applyLightingMode();
    this.applyCameraTransform();
    this.input.bind();
    this.blueprint.resize();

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
    this.blueprint.setVisible(mode === 'blueprint');
    this.ui.updateToolbar(this.viewMode, this.lightingMode, this.snapM);
    if (mode === 'blueprint') {
      this.blueprint.resize();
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
      this.playtestAim.dispose();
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

  private commitRectPaint(
    mode: 'district' | 'pad',
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ): void {
    this.pushUndo();
    if (mode === 'district') {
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

  private drawBlueprint(): void {
    if (this.viewMode !== 'blueprint') return;
    this.blueprint.draw({
      map: this.map,
      camX: this.camX,
      camZ: this.camZ,
      bpZoom: this.bpZoom,
      validationItems: this.validationItems,
      selection: this.selection,
      selectionCorners: this.selection ? this.getSelectionCorners(this.selection) : [],
      cornerHandles: this.cornerHandles,
      rectPaintPreview: this.input.getRectPaintPreview(),
    });
  }

  public update(dtMs: number, nowMs: number): void {
    const dtSec = dtMs / 1000;
    const { keys, mouseX, mouseY, ptrWorldX, ptrWorldZ } = this.input;

    if (this.playtestActive && this.playtestPred && this.playtestCam && this.playtestEnts && this.playtestAim) {
      if (keys.has('KeyQ')) this.playtestCam.rotateYaw(2.1 * dtSec);
      if (keys.has('KeyE')) this.playtestCam.rotateYaw(-2.1 * dtSec);
      const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const rgt = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const { moveX, moveZ } = this.playtestCam.transformWASD(fwd, rgt);
      const cursor = this.playtestCam.screenToAimPlane(
        mouseX,
        mouseY,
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
        mouseX,
        mouseY,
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
    if (keys.has('KeyQ') && this.viewMode === '3d') {
      this.camYaw += 2.0 * dtSec;
    }
    if (keys.has('KeyE') && this.viewMode === '3d') {
      this.camYaw -= 2.0 * dtSec;
    }

    const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const rgt = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    if (fwd !== 0 || rgt !== 0) {
      const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 35 : 18;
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
      this.ui.updateCoords(this.camX, this.camZ, ptrWorldX, ptrWorldZ);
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
