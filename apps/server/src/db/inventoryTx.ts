import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  getItemSellValue,
  getLoadoutSlot,
  insertIntoGridBackpack,
  isItemValidForSlot,
  moveItemInGrid,
  normalizeGridBackpack,
  setLoadoutSlot,
  stripGridPlacement,
  type LoadoutSlotKey,
} from '@neon-extract/shared';
import {
  DbRpcError,
  findItemInStorage,
  insertIntoSlots,
  type ProfileRepo,
} from './profileRepo.js';

export function createInventoryTx(repo: ProfileRepo) {
  const { tx, requireProfile, saveProfile } = repo;

  const txStashEquip = tx(
    (guestId: string, instanceId: string, targetSlot: LoadoutSlotKey) => {
      const p = requireProfile(guestId);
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

      saveProfile(p);
      return p;
    }
  );

  const txStashUnequip = tx(
    (
      guestId: string,
      sourceSlot: LoadoutSlotKey,
      toBackpack?: { gridX: number; gridY: number; rotated: boolean }
    ) => {
      const p = requireProfile(guestId);
      const current = getLoadoutSlot(p.loadout, sourceSlot);
      if (!current) {
        throw new DbRpcError(400, 'SLOT_EMPTY', 'Loadout slot is already empty');
      }

      if (toBackpack) {
        const bp = normalizeGridBackpack(
          p.raidBackpack,
          BACKPACK_GRID_COLS,
          BACKPACK_GRID_ROWS
        );
        if (
          !insertIntoGridBackpack(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, { ...current }, {
            gridX: toBackpack.gridX,
            gridY: toBackpack.gridY,
            rotated: Boolean(toBackpack.rotated),
          })
        ) {
          throw new DbRpcError(409, 'BACKPACK_FULL', 'Item does not fit at that backpack slot');
        }
        p.raidBackpack = bp;
      } else if (!current.starterBound) {
        if (!insertIntoSlots(p.stash, stripGridPlacement(current))) {
          throw new DbRpcError(409, 'STASH_FULL', 'No free Stash slot available');
        }
      }

      setLoadoutSlot(p.loadout, sourceSlot, null);
      saveProfile(p);
      return p;
    }
  );

  const txMoveToBackpack = tx(
    (
      guestId: string,
      stashSlot: number,
      gridX?: number,
      gridY?: number,
      rotated?: boolean
    ) => {
      const p = requireProfile(guestId);
      if (!Number.isInteger(stashSlot) || stashSlot < 0 || stashSlot >= p.stash.length) {
        throw new DbRpcError(400, 'INVALID_SLOT', 'Invalid stash slot');
      }
      const item = p.stash[stashSlot];
      if (!item) throw new DbRpcError(400, 'EMPTY_SLOT', 'Stash slot is empty');

      const bp = normalizeGridBackpack(p.raidBackpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS);
      const targetPos =
        gridX !== undefined && gridY !== undefined
          ? { gridX, gridY, rotated: Boolean(rotated) }
          : undefined;
      if (
        !insertIntoGridBackpack(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, { ...item }, targetPos)
      ) {
        throw new DbRpcError(409, 'BACKPACK_FULL', 'Raid backpack has no space');
      }
      p.raidBackpack = bp;
      p.stash[stashSlot] = null;
      saveProfile(p);
      return p;
    }
  );

  const txMoveBackpackItem = tx(
    (
      guestId: string,
      instanceId: string,
      gridX: number,
      gridY: number,
      rotated: boolean
    ) => {
      const p = requireProfile(guestId);
      const bp = normalizeGridBackpack(p.raidBackpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS);
      if (
        !moveItemInGrid(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, instanceId, gridX, gridY, rotated)
      ) {
        throw new DbRpcError(400, 'INVALID_GRID_POS', 'Item does not fit at that position');
      }
      p.raidBackpack = bp;
      saveProfile(p);
      return p;
    }
  );

  const txMoveToStash = tx(
    (guestId: string, backpackSlotOrId: number | string, stashSlot?: number) => {
      const p = requireProfile(guestId);
      const idx =
        typeof backpackSlotOrId === 'string'
          ? p.raidBackpack.findIndex((i) => i?.instanceId === backpackSlotOrId)
          : backpackSlotOrId;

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
      saveProfile(p);
      return p;
    }
  );

  const txResolveOverflow = tx(
    (guestId: string, instanceId: string, action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD') => {
      if (action !== 'MOVE_TO_STASH' && action !== 'SELL' && action !== 'DISCARD') {
        throw new DbRpcError(400, 'INVALID_ACTION', 'Invalid overflow resolution action');
      }
      const p = requireProfile(guestId);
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

      saveProfile(p);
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
