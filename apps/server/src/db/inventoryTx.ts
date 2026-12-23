import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  getItemSellValue,
  getLoadoutSlot,
  insertIntoGridBackpack,
  isItemValidForSlot,
  moveItemInGrid,
  setLoadoutSlot,
  stripGridPlacement,
  type LoadoutSlotKey,
} from '@neon-extract/shared';
import { DbRpcError } from './dbRpcTypes.js';
import {
  findItemInStorage,
  insertIntoSlots,
  type ProfileRepo,
} from './profileRepo.js';

export function createInventoryTx(repo: ProfileRepo) {
  const { withProfileTx } = repo;

  const txStashEquip = withProfileTx(
    (p, instanceId: string, targetSlot: LoadoutSlotKey) => {
      const { source: sourceType, index: sourceIdx, item } = findItemInStorage(p, instanceId);
      if (!isItemValidForSlot(item.itemId, targetSlot)) {
        throw new DbRpcError(400, 'INVALID_SLOT', 'Item cannot be equipped into target slot');
      }

      const prior = getLoadoutSlot(p.loadout, targetSlot);
      if (sourceType === 'stash') p.stash[sourceIdx] = null;
      else p.raidBackpack.splice(sourceIdx, 1);

      setLoadoutSlot(p.loadout, targetSlot, stripGridPlacement(item));

      if (prior && !prior.starterBound) {
        const cleanPrior = stripGridPlacement(prior);
        if (sourceType === 'stash') {
          p.stash[sourceIdx] = cleanPrior;
        } else if (!insertIntoSlots(p.stash, cleanPrior)) {
          throw new DbRpcError(409, 'STASH_FULL', 'Stash is full; cannot swap equipped item');
        }
      }

      return p;
    }
  );

  const txStashUnequip = withProfileTx(
    (
      p,
      sourceSlot: LoadoutSlotKey,
      toBackpack?: { gridX: number; gridY: number; rotated: boolean }
    ) => {
      const current = getLoadoutSlot(p.loadout, sourceSlot);
      if (!current) {
        throw new DbRpcError(400, 'SLOT_EMPTY', 'Loadout slot is already empty');
      }

      if (toBackpack) {
        if (
          !insertIntoGridBackpack(p.raidBackpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, { ...current }, {
            gridX: toBackpack.gridX,
            gridY: toBackpack.gridY,
            rotated: Boolean(toBackpack.rotated),
          })
        ) {
          throw new DbRpcError(409, 'BACKPACK_FULL', 'Item does not fit at that backpack slot');
        }
      } else if (!current.starterBound) {
        if (!insertIntoSlots(p.stash, stripGridPlacement(current))) {
          throw new DbRpcError(409, 'STASH_FULL', 'No free Stash slot available');
        }
      }

      setLoadoutSlot(p.loadout, sourceSlot, null);
      return p;
    }
  );

  const txMoveToBackpack = withProfileTx(
    (
      p,
      stashSlot: number,
      gridX?: number,
      gridY?: number,
      rotated?: boolean
    ) => {
      if (!Number.isInteger(stashSlot) || stashSlot < 0 || stashSlot >= p.stash.length) {
        throw new DbRpcError(400, 'INVALID_SLOT', 'Invalid stash slot');
      }
      const item = p.stash[stashSlot];
      if (!item) throw new DbRpcError(400, 'EMPTY_SLOT', 'Stash slot is empty');

      const targetPos =
        gridX !== undefined && gridY !== undefined
          ? { gridX, gridY, rotated: Boolean(rotated) }
          : undefined;
      if (
        !insertIntoGridBackpack(
          p.raidBackpack,
          BACKPACK_GRID_COLS,
          BACKPACK_GRID_ROWS,
          { ...item },
          targetPos
        )
      ) {
        throw new DbRpcError(409, 'BACKPACK_FULL', 'Raid backpack has no space');
      }
      p.stash[stashSlot] = null;
      return p;
    }
  );

  const txMoveBackpackItem = withProfileTx(
    (
      p,
      instanceId: string,
      gridX: number,
      gridY: number,
      rotated: boolean
    ) => {
      if (
        !moveItemInGrid(
          p.raidBackpack,
          BACKPACK_GRID_COLS,
          BACKPACK_GRID_ROWS,
          instanceId,
          gridX,
          gridY,
          rotated
        )
      ) {
        throw new DbRpcError(400, 'INVALID_GRID_POS', 'Item does not fit at that position');
      }
      return p;
    }
  );

  const txMoveToStash = withProfileTx(
    (
      p,
      source: { backpackSlot?: number; instanceId?: string },
      stashSlot?: number
    ) => {
      const idx =
        typeof source.instanceId === 'string'
          ? p.raidBackpack.findIndex((i) => i.instanceId === source.instanceId)
          : (source.backpackSlot ?? -1);

      if (idx < 0 || idx >= p.raidBackpack.length) {
        throw new DbRpcError(400, 'INVALID_SLOT', 'Invalid backpack item');
      }
      const item = p.raidBackpack[idx];
      if (!item) throw new DbRpcError(400, 'EMPTY_SLOT', 'Backpack item not found');
      if (item.starterBound) {
        throw new DbRpcError(
          400,
          'STARTER_BOUND',
          'Starter Kit items cannot be moved into Stash'
        );
      }

      if (
        stashSlot !== undefined &&
        (!Number.isInteger(stashSlot) || stashSlot < 0 || stashSlot >= p.stash.length)
      ) {
        throw new DbRpcError(400, 'INVALID_SLOT', 'Invalid target stash slot');
      }

      const copy = stripGridPlacement(item);
      if (!insertIntoSlots(p.stash, copy, stashSlot)) {
        throw new DbRpcError(409, 'STASH_FULL', 'Stash has no space');
      }
      p.raidBackpack.splice(idx, 1);
      return p;
    }
  );

  const txResolveOverflow = withProfileTx(
    (p, instanceId: string, action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD') => {
      if (action !== 'MOVE_TO_STASH' && action !== 'SELL' && action !== 'DISCARD') {
        throw new DbRpcError(400, 'INVALID_ACTION', 'Invalid overflow resolution action');
      }
      const idx = p.stashOverflow.findIndex((i) => i.instanceId === instanceId);
      if (idx === -1) {
        throw new DbRpcError(404, 'OVERFLOW_NOT_FOUND', 'Overflow item not found');
      }
      const item = p.stashOverflow[idx];

      if (action === 'MOVE_TO_STASH') {
        if (item.starterBound) {
          throw new DbRpcError(400, 'STARTER_BOUND', 'Starter Kit items cannot move to Stash');
        }
        if (!insertIntoSlots(p.stash, stripGridPlacement(item))) {
          throw new DbRpcError(409, 'STASH_FULL', 'No free Stash slot available');
        }
        p.stashOverflow.splice(idx, 1);
      } else if (action === 'SELL') {
        p.credits += getItemSellValue(item);
        p.stashOverflow.splice(idx, 1);
      } else {
        p.stashOverflow.splice(idx, 1);
      }

      return p;
    }
  );

  return {
    txStashEquip,
    txStashUnequip,
    txMoveToBackpack,
    txMoveBackpackItem,
    txMoveToStash,
    txResolveOverflow,
  };
}
