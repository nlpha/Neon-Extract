import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  canPlaceInGrid,
  getItemDef,
  getItemFootprint,
  normalizeGridBackpack,
  type InventoryItemInstance,
  type LoadoutSlotKey,
} from '@neon-extract/shared';

export interface ActiveDragPayload {
  source: 'backpack' | 'stash' | 'container' | 'loadout';
  itemId: string;
  instanceId: string;
  tier: 1 | 2 | 3 | 4;
  quantity: number;
  starterBound: boolean;
  rotated: boolean;
  stashSlot?: number;
  containerId?: string;
  containerSlot?: number;
  loadoutSlot?: LoadoutSlotKey;
  creditsAmount?: number;
}

let activeDrag: ActiveDragPayload | null = null;
const dragRotateListeners = new Set<() => void>();

export function setActiveDragPayload(payload: ActiveDragPayload | null): void {
  activeDrag = payload;
}

export function getActiveDragPayload(): ActiveDragPayload | null {
  return activeDrag;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyR' && activeDrag && !activeDrag.creditsAmount) {
    activeDrag.rotated = !activeDrag.rotated;
    for (const cb of dragRotateListeners) cb();
  }
});

window.addEventListener('dragend', () => {
  activeDrag = null;
  for (const cb of dragRotateListeners) cb();
});

export interface GridItemAction {
  label: string;
  variant?: 'default' | 'amber' | 'warn';
  onClick: (item: InventoryItemInstance) => void;
}

export interface GridBackpackOptions {
  cols?: number;
  rows?: number;
  cellSizePx?: number;
  onMoveInGrid: (instanceId: string, gridX: number, gridY: number, rotated: boolean) => void;
  onDropExternal?: (
    payload: ActiveDragPayload,
    gridX: number,
    gridY: number,
    rotated: boolean
  ) => void;
  getActionsForItem?: (item: InventoryItemInstance) => GridItemAction[];
}

export class GridBackpackWidget {
  private readonly root: HTMLElement;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellPx: number;
  private readonly opts: GridBackpackOptions;

  private items: InventoryItemInstance[] = [];
  private selectedInstanceId: string | null = null;
  private hoverCell: { x: number; y: number } | null = null;

  private gridEl!: HTMLElement;
  private cellsEl!: HTMLElement;
  private itemsLayerEl!: HTMLElement;
  private inspectorEl!: HTMLElement;
  private cellElements: HTMLElement[] = [];

  private readonly rotateListener = () => this.updatePreview();

  constructor(container: HTMLElement, opts: GridBackpackOptions) {
    this.root = container;
    this.cols = opts.cols ?? BACKPACK_GRID_COLS;
    this.rows = opts.rows ?? BACKPACK_GRID_ROWS;
    this.cellPx = opts.cellSizePx ?? 42;
    this.opts = opts;
    dragRotateListeners.add(this.rotateListener);
    this.buildDom();
  }

  public destroy(): void {
    dragRotateListeners.delete(this.rotateListener);
  }

  private buildDom(): void {
    const totalW = this.cols * this.cellPx;
    const totalH = this.rows * this.cellPx;

    this.root.innerHTML = `
      <div class="tarkov-wrap">
        <div class="tarkov-hint">Drag items to move or equip &bull; [R] while dragging to rotate</div>
        <div class="tarkov-grid" style="width:${totalW}px; height:${totalH}px;">
          <div class="tarkov-cells" style="grid-template-columns:repeat(${this.cols}, ${this.cellPx}px); grid-template-rows:repeat(${this.rows}, ${this.cellPx}px);"></div>
          <div class="tarkov-items-layer"></div>
        </div>
        <div class="tarkov-inspector"></div>
      </div>
    `;

    this.gridEl = this.root.querySelector('.tarkov-grid')!;
    this.cellsEl = this.root.querySelector('.tarkov-cells')!;
    this.itemsLayerEl = this.root.querySelector('.tarkov-items-layer')!;
    this.inspectorEl = this.root.querySelector('.tarkov-inspector')!;

    this.cellElements = [];
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const cell = document.createElement('div');
        cell.className = 'tarkov-cell';
        cell.dataset.gx = String(x);
        cell.dataset.gy = String(y);
        this.cellsEl.appendChild(cell);
        this.cellElements.push(cell);
      }
    }

    this.gridEl.addEventListener('dragover', (e) => {
      const drag = getActiveDragPayload();
      if (!drag) return;
      e.preventDefault();
      const rect = this.gridEl.getBoundingClientRect();
      const fp = drag.creditsAmount
        ? { w: 1, h: 1 }
        : getItemFootprint(drag.itemId, drag.rotated);
      const rawX = Math.floor((e.clientX - rect.left) / this.cellPx - (fp.w - 1) * 0.35);
      const rawY = Math.floor((e.clientY - rect.top) / this.cellPx - (fp.h - 1) * 0.35);
      const gx = Math.max(0, Math.min(this.cols - fp.w, rawX));
      const gy = Math.max(0, Math.min(this.rows - fp.h, rawY));
      this.hoverCell = { x: gx, y: gy };
      this.updatePreview();
    });

    this.gridEl.addEventListener('dragleave', (e) => {
      if (!this.gridEl.contains(e.relatedTarget as Node | null)) {
        this.hoverCell = null;
        this.updatePreview();
      }
    });

    this.gridEl.addEventListener('drop', (e) => {
      e.preventDefault();
      const drag = getActiveDragPayload();
      const target = this.hoverCell;
      this.hoverCell = null;
      this.updatePreview();
      if (!drag || !target) return;

      if (drag.source === 'backpack') {
        this.opts.onMoveInGrid(drag.instanceId, target.x, target.y, drag.rotated);
      } else {
        this.opts.onDropExternal?.(drag, target.x, target.y, drag.rotated);
      }
      setActiveDragPayload(null);
    });
  }

  public setItems(rawItems: ReadonlyArray<InventoryItemInstance | null>): void {
    this.items = normalizeGridBackpack(rawItems, this.cols, this.rows);
    if (
      this.selectedInstanceId &&
      !this.items.some((i) => i.instanceId === this.selectedInstanceId)
    ) {
      this.selectedInstanceId = null;
    }
    this.renderItems();
    this.renderInspector();
  }

  private canDropDragAt(drag: ActiveDragPayload, gx: number, gy: number): boolean {
    if (drag.creditsAmount !== undefined) return true;

    const def = getItemDef(drag.itemId);
    const maxStack = def?.maxStack ?? 1;
    if (maxStack > 1) {
      const mergeTarget = this.items.find((ex) => {
        if (drag.source === 'backpack' && ex.instanceId === drag.instanceId) return false;
        const exX = ex.gridX ?? 0;
        const exY = ex.gridY ?? 0;
        const ef = getItemFootprint(ex.itemId, ex.rotated);
        return (
          gx >= exX &&
          gx < exX + ef.w &&
          gy >= exY &&
          gy < exY + ef.h &&
          ex.itemId === drag.itemId &&
          ex.tier === drag.tier &&
          ex.starterBound === drag.starterBound &&
          ex.quantity < maxStack
        );
      });
      if (mergeTarget) return true;
    }

    return canPlaceInGrid(
      this.items,
      this.cols,
      this.rows,
      drag.itemId,
      gx,
      gy,
      drag.rotated,
      drag.source === 'backpack' ? drag.instanceId : undefined
    );
  }

  private updatePreview(): void {
    for (const c of this.cellElements) {
      c.classList.remove('preview-valid', 'preview-invalid');
    }
    const drag = getActiveDragPayload();
    if (!drag || !this.hoverCell) return;

    const { w, h } = drag.creditsAmount
      ? { w: 1, h: 1 }
      : getItemFootprint(drag.itemId, drag.rotated);
    const valid = this.canDropDragAt(drag, this.hoverCell.x, this.hoverCell.y);
    const cls = valid ? 'preview-valid' : 'preview-invalid';

    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const cx = this.hoverCell.x + dx;
        const cy = this.hoverCell.y + dy;
        if (cx >= 0 && cx < this.cols && cy >= 0 && cy < this.rows) {
          this.cellElements[cy * this.cols + cx]?.classList.add(cls);
        }
      }
    }
  }

  private renderItems(): void {
    this.itemsLayerEl.innerHTML = '';

    for (const item of this.items) {
      const def = getItemDef(item.itemId);
      const { w, h } = getItemFootprint(item.itemId, item.rotated);
      const gx = item.gridX ?? 0;
      const gy = item.gridY ?? 0;

      const el = document.createElement('div');
      el.dataset.instId = item.instanceId;
      el.className = `tarkov-item tier-${item.tier}${
        item.instanceId === this.selectedInstanceId ? ' selected' : ''
      }`;
      el.draggable = true;
      el.style.left = `${gx * this.cellPx + 2}px`;
      el.style.top = `${gy * this.cellPx + 2}px`;
      el.style.width = `${w * this.cellPx - 4}px`;
      el.style.height = `${h * this.cellPx - 4}px`;
      el.title = `${def?.name ?? item.itemId} [T${item.tier}] (${w}x${h}) — Drag or click`;

      el.innerHTML = `
        <div class="tarkov-item-name">${def?.name ?? item.itemId}</div>
        <div class="tarkov-item-foot">
          <span>${w}×${h}</span>
          ${item.quantity > 1 ? `<span>×${item.quantity}</span>` : `<span>T${item.tier}</span>`}
        </div>
      `;

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectedInstanceId =
          this.selectedInstanceId === item.instanceId ? null : item.instanceId;
        this.itemsLayerEl.querySelectorAll<HTMLElement>('[data-inst-id]').forEach((node) => {
          node.classList.toggle('selected', node.dataset.instId === this.selectedInstanceId);
        });
        this.renderInspector();
      });

      el.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/plain', item.instanceId);
        setActiveDragPayload({
          source: 'backpack',
          itemId: item.itemId,
          instanceId: item.instanceId,
          tier: item.tier,
          quantity: item.quantity,
          starterBound: item.starterBound,
          rotated: Boolean(item.rotated),
        });
      });

      this.itemsLayerEl.appendChild(el);
    }
  }

  private renderInspector(): void {
    const item = this.items.find((i) => i.instanceId === this.selectedInstanceId);
    if (!item) {
      this.inspectorEl.innerHTML = `<span style="color:var(--muted); font-size:11px;">Drag items across grid (${this.cols}×${this.rows}) or onto Rig/Stash.</span>`;
      return;
    }

    const def = getItemDef(item.itemId);
    const { w, h } = getItemFootprint(item.itemId, item.rotated);
    const canRotate = (def?.gridW ?? 1) !== (def?.gridH ?? 1);
    const actions = this.opts.getActionsForItem ? this.opts.getActionsForItem(item) : [];

    this.inspectorEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-size:11px; font-weight:700;">${def?.name ?? item.itemId} [T${item.tier}] (${w}×${h})</span>
        <div class="item-actions">
          ${canRotate ? `<button type="button" class="btn-small" id="tk-rot">↻ Rotate</button>` : ''}
          ${actions
            .map(
              (a, i) =>
                `<button type="button" class="btn-small ${a.variant && a.variant !== 'default' ? a.variant : ''}" data-tk-act="${i}">${a.label}</button>`
            )
            .join('')}
        </div>
      </div>
    `;

    this.inspectorEl.querySelector('#tk-rot')?.addEventListener('click', () => {
      this.opts.onMoveInGrid(
        item.instanceId,
        item.gridX ?? 0,
        item.gridY ?? 0,
        !item.rotated
      );
    });

    this.inspectorEl.querySelectorAll('[data-tk-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-tk-act'));
        actions[idx]?.onClick(item);
      });
    });
  }
}
