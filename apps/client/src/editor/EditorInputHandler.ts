import type { MapDefinition } from '@neon-extract/shared';
import type { BlueprintRectPreview } from './BlueprintRenderer.js';
import type { EditorSelection, EditorTool } from './EditorUI.js';

export type DragAction =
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

export interface EditorInputDelegate {
  isPlaytestActive(): boolean;
  togglePlaytestFullBright(): void;
  exitPlaytest(): void;
  rotatePlaytestYaw(deltaRad: number): void;

  getViewMode(): '3d' | 'blueprint';
  setView(mode: '3d' | 'blueprint'): void;
  getLightingMode(): 'fullbright' | 'noir';
  setLighting(mode: 'fullbright' | 'noir'): void;

  undo(): void;
  redo(): void;
  duplicateSelection(): void;
  saveToDisk(): Promise<void>;
  rotateSelection(): void;
  deleteSelection(): void;
  clearToolAndSelection(): void;
  resetToolToSelect(): void;

  getActiveTool(): EditorTool;
  getSelection(): EditorSelection | null;
  selectEntity(sel: EditorSelection | null): void;
  getMap(): MapDefinition;
  snap(v: number): number;
  screenToWorld(clientX: number, clientY: number): { x: number; z: number };
  stampAt(wx: number, wz: number): void;
  pickHandleAt(wx: number, wz: number, clientX: number, clientY: number): number | null;
  getSelectionCorners(sel: EditorSelection): Array<{ x: number; z: number }>;
  pickEntityAt(wx: number, wz: number): EditorSelection | null;

  panBlueprint(dxPx: number, dyPx: number): void;
  rotateFreeCamYaw(deltaRad: number): void;
  zoomBlueprintAt(clientX: number, clientY: number, deltaY: number): void;
  zoomFreeCam(deltaY: number): void;
  updateCoordsUI(worldX: number, worldZ: number): void;
  drawBlueprintIfActive(): void;
  onGeometryDragPreview(): void;
  onHeightDragPreview(): void;
  commitRectPaint(mode: 'district' | 'pad', minX: number, maxX: number, minZ: number, maxZ: number): void;
  commitTransformDrag(origSnapshot: string): void;
  onWindowResize(): void;
}

export class EditorInputHandler {
  public readonly keys = new Set<string>();
  public mouseX = window.innerWidth * 0.5;
  public mouseY = window.innerHeight * 0.5;
  public ptrWorldX = 0;
  public ptrWorldZ = 0;

  private drag: DragAction = { kind: 'none' };
  private readonly delegate: EditorInputDelegate;

  constructor(delegate: EditorInputDelegate) {
    this.delegate = delegate;
  }

  public getRectPaintPreview(): BlueprintRectPreview | null {
    if (this.drag.kind !== 'rect_paint') return null;
    return {
      startX: this.drag.startX,
      startZ: this.drag.startZ,
      curX: this.drag.curX,
      curZ: this.drag.curZ,
    };
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    return (
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement
    );
  }

  public bind(): void {
    const d = this.delegate;

    window.addEventListener('keydown', (e) => {
      if (this.isTypingInInput(e.target)) return;

      if (d.isPlaytestActive()) {
        this.keys.add(e.code);
        if (e.code === 'KeyV') {
          d.togglePlaytestFullBright();
        } else if (e.code === 'Escape') {
          d.exitPlaytest();
        }
        return;
      }

      if (e.code === 'Tab') {
        e.preventDefault();
        d.setView(d.getViewMode() === '3d' ? 'blueprint' : '3d');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) d.redo();
        else d.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        d.redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
        e.preventDefault();
        d.duplicateSelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        void d.saveToDisk();
        return;
      }

      this.keys.add(e.code);
      if (e.code === 'KeyV') {
        d.setLighting(d.getLightingMode() === 'fullbright' ? 'noir' : 'fullbright');
      } else if (e.code === 'KeyR') {
        d.rotateSelection();
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        d.deleteSelection();
      } else if (e.code === 'Escape') {
        d.clearToolAndSelection();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    const onPointerDown = (e: MouseEvent): void => {
      if (d.isPlaytestActive()) {
        if (e.button === 1) {
          e.preventDefault();
          this.drag = { kind: 'pan_mmb', lastX: e.clientX, lastY: e.clientY };
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && target.closest('#ed-root')) return;

      if (e.button === 1 || (e.button === 2 && d.getViewMode() === 'blueprint')) {
        e.preventDefault();
        this.drag = { kind: 'pan_mmb', lastX: e.clientX, lastY: e.clientY };
        return;
      }
      if (e.button === 2) {
        d.resetToolToSelect();
        return;
      }
      if (e.button !== 0) return;

      const world = d.screenToWorld(e.clientX, e.clientY);
      this.ptrWorldX = world.x;
      this.ptrWorldZ = world.z;

      const activeTool = d.getActiveTool();
      if (activeTool.kind === 'district_rect' || activeTool.kind === 'pad_rect') {
        const sx = d.snap(world.x);
        const sz = d.snap(world.z);
        this.drag = {
          kind: 'rect_paint',
          mode: activeTool.kind === 'district_rect' ? 'district' : 'pad',
          startX: sx,
          startZ: sz,
          curX: sx,
          curZ: sz,
        };
        return;
      }

      if (activeTool.kind !== 'select') {
        d.stampAt(world.x, world.z);
        return;
      }

      // Check selection handles first
      const selection = d.getSelection();
      const map = d.getMap();
      if (selection) {
        const handleIdx = d.pickHandleAt(world.x, world.z, e.clientX, e.clientY);
        if (handleIdx === -1 && selection.kind === 'block') {
          const b = map.blocks[selection.index];
          if (b) {
            this.drag = {
              kind: 'resize_height',
              startScreenY: e.clientY,
              origHeight: b.visualHeight,
              origSnapshot: JSON.stringify(map),
              moved: false,
            };
            return;
          }
        } else if (handleIdx !== null && handleIdx >= 0) {
          const corners = d.getSelectionCorners(selection);
          const opp = corners[(handleIdx + 2) % 4];
          if (opp) {
            this.drag = {
              kind: 'resize_corner',
              cornerIdx: handleIdx,
              origSnapshot: JSON.stringify(map),
              moved: false,
              anchorX: opp.x,
              anchorZ: opp.z,
            };
            return;
          }
        }
      }

      const picked = d.pickEntityAt(world.x, world.z);
      d.selectEntity(picked);

      if (picked) {
        this.drag = {
          kind: 'move',
          startWorldX: world.x,
          startWorldZ: world.z,
          origSnapshot: JSON.stringify(map),
          moved: false,
        };
      }
    };

    const onPointerMove = (e: MouseEvent): void => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (d.isPlaytestActive()) {
        if (this.drag.kind === 'pan_mmb') {
          d.rotatePlaytestYaw(-(e.clientX - this.drag.lastX) * 0.006);
          this.drag.lastX = e.clientX;
        }
        return;
      }

      const world = d.screenToWorld(e.clientX, e.clientY);
      this.ptrWorldX = world.x;
      this.ptrWorldZ = world.z;
      d.updateCoordsUI(world.x, world.z);

      if (this.drag.kind === 'pan_mmb') {
        const dx = e.clientX - this.drag.lastX;
        const dy = e.clientY - this.drag.lastY;
        this.drag.lastX = e.clientX;
        this.drag.lastY = e.clientY;
        if (d.getViewMode() === 'blueprint') {
          d.panBlueprint(dx, dy);
        } else {
          d.rotateFreeCamYaw(-dx * 0.006);
        }
        return;
      }

      if (this.drag.kind === 'rect_paint') {
        this.drag.curX = d.snap(world.x);
        this.drag.curZ = d.snap(world.z);
        d.drawBlueprintIfActive();
        return;
      }

      const selection = d.getSelection();
      const map = d.getMap();

      if (this.drag.kind === 'move' && selection) {
        const dx = d.snap(world.x - this.drag.startWorldX);
        const dz = d.snap(world.z - this.drag.startWorldZ);
        if (Math.abs(dx) > 1e-4 || Math.abs(dz) > 1e-4) {
          this.drag.moved = true;
          const orig = JSON.parse(this.drag.origSnapshot) as MapDefinition;
          if (selection.kind === 'block') {
            map.blocks[selection.index].x = orig.blocks[selection.index].x + dx;
            map.blocks[selection.index].z = orig.blocks[selection.index].z + dz;
          } else if (selection.kind === 'zone') {
            map.zones[selection.index].x = orig.zones[selection.index].x + dx;
            map.zones[selection.index].z = orig.zones[selection.index].z + dz;
          } else if (selection.kind === 'loot') {
            map.lootSpawns[selection.index].x = orig.lootSpawns[selection.index].x + dx;
            map.lootSpawns[selection.index].z = orig.lootSpawns[selection.index].z + dz;
          } else if (selection.kind === 'pad' && map.reservedMegaBuildings) {
            const op = orig.reservedMegaBuildings![selection.index];
            map.reservedMegaBuildings[selection.index].x = op.x + dx;
            map.reservedMegaBuildings[selection.index].z = op.z + dz;
          } else if (selection.kind === 'district' && map.districts) {
            const od = orig.districts![selection.index];
            map.districts[selection.index].bounds = {
              minX: od.bounds.minX + dx,
              maxX: od.bounds.maxX + dx,
              minZ: od.bounds.minZ + dz,
              maxZ: od.bounds.maxZ + dz,
            };
          }
          d.onGeometryDragPreview();
        }
        return;
      }

      if (this.drag.kind === 'resize_corner' && selection) {
        this.drag.moved = true;
        const sx = d.snap(world.x);
        const sz = d.snap(world.z);
        if (selection.kind === 'block') {
          const b = map.blocks[selection.index];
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
          b.width = Math.max(0.5, d.snap(localW));
          b.depth = Math.max(0.5, d.snap(localD));
        } else if (selection.kind === 'pad' && map.reservedMegaBuildings) {
          const p = map.reservedMegaBuildings[selection.index];
          p.x = (this.drag.anchorX + sx) * 0.5;
          p.z = (this.drag.anchorZ + sz) * 0.5;
          p.width = Math.max(4, Math.abs(sx - this.drag.anchorX));
          p.depth = Math.max(4, Math.abs(sz - this.drag.anchorZ));
        } else if (selection.kind === 'district' && map.districts) {
          const dist = map.districts[selection.index];
          dist.bounds = {
            minX: Math.min(this.drag.anchorX, sx),
            maxX: Math.max(this.drag.anchorX, sx),
            minZ: Math.min(this.drag.anchorZ, sz),
            maxZ: Math.max(this.drag.anchorZ, sz),
          };
        } else if (selection.kind === 'zone') {
          const z = map.zones[selection.index];
          z.radius = Math.max(1, d.snap(Math.hypot(sx - z.x, sz - z.z)));
        }
        d.onGeometryDragPreview();
        return;
      }

      if (this.drag.kind === 'resize_height' && selection?.kind === 'block') {
        const dy = this.drag.startScreenY - e.clientY;
        const deltaH = Math.round((dy * 0.08) / 0.25) * 0.25;
        const b = map.blocks[selection.index];
        if (b && Math.abs(deltaH) > 0) {
          this.drag.moved = true;
          b.visualHeight = Math.max(0.5, Number((this.drag.origHeight + deltaH).toFixed(2)));
          d.onHeightDragPreview();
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
          d.commitRectPaint(this.drag.mode, minX, maxX, minZ, maxZ);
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
        d.commitTransformDrag(this.drag.origSnapshot);
      }

      this.drag = { kind: 'none' };
    };

    const onWheel = (e: WheelEvent): void => {
      if (d.isPlaytestActive()) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest('#ed-root')) return;
      e.preventDefault();
      if (d.getViewMode() === 'blueprint') {
        d.zoomBlueprintAt(e.clientX, e.clientY, e.deltaY);
      } else {
        d.zoomFreeCam(e.deltaY);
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
      d.onWindowResize();
    });
  }
}
