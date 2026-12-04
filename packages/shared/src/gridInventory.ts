import { BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS } from './constants.js';
import { getItemDef } from './items.js';
import type { InventoryItemInstance } from './protocol.js';

export function getItemFootprint(
  itemId: string,
  rotated = false
): { w: number; h: number } {
  const def = getItemDef(itemId);
  const baseW = def?.gridW ?? 1;
  const baseH = def?.gridH ?? 1;
  return rotated ? { w: baseH, h: baseW } : { w: baseW, h: baseH };
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

export function canPlaceInGrid(
  items: ReadonlyArray<InventoryItemInstance>,
  cols: number,
  rows: number,
  itemId: string,
  gridX: number,
  gridY: number,
  rotated = false,
  ignoreInstanceId?: string
): boolean {
  if (!Number.isInteger(gridX) || !Number.isInteger(gridY)) return false;
  const { w, h } = getItemFootprint(itemId, rotated);
  if (gridX < 0 || gridY < 0 || gridX + w > cols || gridY + h > rows) {
    return false;
  }

  for (const existing of items) {
    if (ignoreInstanceId && existing.instanceId === ignoreInstanceId) continue;
    const ex = existing.gridX ?? 0;
    const ey = existing.gridY ?? 0;
    const ef = getItemFootprint(existing.itemId, existing.rotated);
    if (rectsOverlap(gridX, gridY, w, h, ex, ey, ef.w, ef.h)) {
      return false;
    }
  }
  return true;
}

export function findFirstFitInGrid(
  items: ReadonlyArray<InventoryItemInstance>,
  cols: number,
  rows: number,
  itemId: string
): { gridX: number; gridY: number; rotated: boolean } | null {
  const def = getItemDef(itemId);
  const canRotate = (def?.gridW ?? 1) !== (def?.gridH ?? 1);
  const orientations = canRotate ? [false, true] : [false];

  for (const rotated of orientations) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (canPlaceInGrid(items, cols, rows, itemId, x, y, rotated)) {
          return { gridX: x, gridY: y, rotated };
        }
      }
    }
  }
  return null;
}

export function insertIntoGridBackpack(
  items: InventoryItemInstance[],
  cols: number,
  rows: number,
  incoming: InventoryItemInstance,
  targetPos?: { gridX: number; gridY: number; rotated?: boolean }
): boolean {
  const def = getItemDef(incoming.itemId);
  const maxStack = def?.maxStack ?? 1;
  const item = { ...incoming };

  // Explicit drop placement first
  if (targetPos) {
    // Check if dropping onto a matching stackable item at that cell
    if (maxStack > 1) {
      const targetAtCell = items.find((ex) => {
        const exX = ex.gridX ?? 0;
        const exY = ex.gridY ?? 0;
        const ef = getItemFootprint(ex.itemId, ex.rotated);
        return (
          targetPos.gridX >= exX &&
          targetPos.gridX < exX + ef.w &&
          targetPos.gridY >= exY &&
          targetPos.gridY < exY + ef.h &&
          ex.itemId === item.itemId &&
          ex.tier === item.tier &&
          ex.starterBound === item.starterBound &&
          ex.quantity < maxStack
        );
      });
      if (targetAtCell && targetAtCell.quantity + item.quantity <= maxStack) {
        targetAtCell.quantity += item.quantity;
        return true;
      }
    }

    const rot = Boolean(targetPos.rotated);
    if (!canPlaceInGrid(items, cols, rows, item.itemId, targetPos.gridX, targetPos.gridY, rot)) {
      return false;
    }
    item.gridX = targetPos.gridX;
    item.gridY = targetPos.gridY;
    item.rotated = rot;
    items.push(item);
    return true;
  }

  // Auto-stack consumables atomically: verify total capacity before mutating any stack
  let fit: { gridX: number; gridY: number; rotated: boolean } | null = null;
  if (maxStack > 1) {
    let availStackSpace = 0;
    for (const ex of items) {
      if (
        ex.itemId === item.itemId &&
        ex.tier === item.tier &&
        ex.starterBound === item.starterBound &&
        ex.quantity < maxStack
      ) {
        availStackSpace += maxStack - ex.quantity;
      }
    }

    const overflowQty = item.quantity - availStackSpace;
    if (overflowQty > 0) {
      fit = findFirstFitInGrid(items, cols, rows, item.itemId);
      if (!fit) return false;
    }

    for (const ex of items) {
      if (
        ex.itemId === item.itemId &&
        ex.tier === item.tier &&
        ex.starterBound === item.starterBound &&
        ex.quantity < maxStack
      ) {
        const add = Math.min(maxStack - ex.quantity, item.quantity);
        ex.quantity += add;
        item.quantity -= add;
        if (item.quantity <= 0) return true;
      }
    }
  } else {
    fit = findFirstFitInGrid(items, cols, rows, item.itemId);
    if (!fit) return false;
  }

  if (!fit) return false;
  item.gridX = fit.gridX;
  item.gridY = fit.gridY;
  item.rotated = fit.rotated;
  items.push(item);
  return true;
}

export function moveItemInGrid(
  items: InventoryItemInstance[],
  cols: number,
  rows: number,
  instanceId: string,
  gridX: number,
  gridY: number,
  rotated: boolean
): boolean {
  if (!Number.isInteger(gridX) || !Number.isInteger(gridY)) return false;
  const idx = items.findIndex((i) => i.instanceId === instanceId);
  if (idx === -1) return false;
  const item = items[idx];
  const def = getItemDef(item.itemId);
  const maxStack = def?.maxStack ?? 1;

  // Allow merging stackables by dropping onto a matching stack
  if (maxStack > 1) {
    const mergeTarget = items.find((ex) => {
      if (ex.instanceId === instanceId) return false;
      const exX = ex.gridX ?? 0;
      const exY = ex.gridY ?? 0;
      const ef = getItemFootprint(ex.itemId, ex.rotated);
      return (
        gridX >= exX &&
        gridX < exX + ef.w &&
        gridY >= exY &&
        gridY < exY + ef.h &&
        ex.itemId === item.itemId &&
        ex.tier === item.tier &&
        ex.starterBound === item.starterBound &&
        ex.quantity < maxStack
      );
    });
    if (mergeTarget) {
      const add = Math.min(maxStack - mergeTarget.quantity, item.quantity);
      mergeTarget.quantity += add;
      item.quantity -= add;
      if (item.quantity <= 0) {
        items.splice(idx, 1);
      }
      return true;
    }
  }

  if (!canPlaceInGrid(items, cols, rows, item.itemId, gridX, gridY, rotated, instanceId)) {
    return false;
  }
  item.gridX = gridX;
  item.gridY = gridY;
  item.rotated = rotated;
  return true;
}

export function normalizeGridBackpack(
  rawItems: ReadonlyArray<InventoryItemInstance | null | undefined>,
  cols = BACKPACK_GRID_COLS,
  rows = BACKPACK_GRID_ROWS
): InventoryItemInstance[] {
  const out: InventoryItemInstance[] = [];
  for (const raw of rawItems) {
    if (!raw) continue;
    const copy: InventoryItemInstance = { ...raw };
    if (
      copy.gridX !== undefined &&
      copy.gridY !== undefined &&
      canPlaceInGrid(out, cols, rows, copy.itemId, copy.gridX, copy.gridY, Boolean(copy.rotated))
    ) {
      copy.rotated = Boolean(copy.rotated);
      out.push(copy);
    } else {
      insertIntoGridBackpack(out, cols, rows, copy);
    }
  }
  return out;
}
