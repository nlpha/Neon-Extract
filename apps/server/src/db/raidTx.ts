import crypto from 'node:crypto';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  createEmptyLoadout,
  createStarterKit,
  getItemDef,
  insertIntoGridBackpack,
  isLoadoutEmpty,
  stripGridPlacement,
  type EquippedLoadout,
  type InventoryItemInstance,
  type PlayerProfileDTO,
} from '@neon-extract/shared';
import { DbRpcError, insertIntoSlots, type ProfileRepo } from './profileRepo.js';

function bankItemToStash(profile: PlayerProfileDTO, item: InventoryItemInstance): boolean {
  const clean = stripGridPlacement(item);
  if (insertIntoSlots(profile.stash, clean)) {
    return true;
  }
  profile.stashOverflow.push(clean);
  return false;
}

export function createRaidTx(repo: ProfileRepo) {
  const { tx, requireProfile, saveProfile } = repo;

  const txPrepareDeploy = tx((guestId: string) => {
    const p = requireProfile(guestId);
    if (p.stashOverflow.length > 0) {
      throw new DbRpcError(
        409,
        'STASH_OVERFLOW_BLOCKED',
        'Resolve extraction overflow items before deploying'
      );
    }

    let loadout = p.loadout;
    const backpack = p.raidBackpack;

    if (isLoadoutEmpty(loadout)) {
      const starter = createStarterKit(() => crypto.randomUUID());
      loadout = starter.loadout;
      for (const c of starter.consumables) {
        insertIntoGridBackpack(backpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, c);
      }
    }

    p.loadout = createEmptyLoadout();
    p.raidBackpack = [];
    saveProfile(p);

    return { loadout, backpack };
  });

  const txRefundDeploy = tx(
    (
      guestId: string,
      loadout: EquippedLoadout,
      backpack: Array<InventoryItemInstance | null>
    ) => {
      const p = requireProfile(guestId);

      const bankIfOwned = (item: InventoryItemInstance) => {
        if (!item.starterBound) bankItemToStash(p, item);
      };

      if (isLoadoutEmpty(p.loadout)) {
        const restored = createEmptyLoadout();
        if (loadout.weapons[0] && !loadout.weapons[0].starterBound) {
          restored.weapons[0] = stripGridPlacement(loadout.weapons[0]);
        }
        if (loadout.weapons[1] && !loadout.weapons[1].starterBound) {
          restored.weapons[1] = stripGridPlacement(loadout.weapons[1]);
        }
        for (const slot of ['optics', 'subdermal', 'neural', 'legs', 'arms'] as const) {
          const imp = loadout.implants[slot];
          if (imp && !imp.starterBound) {
            restored.implants[slot] = stripGridPlacement(imp);
          }
        }
        p.loadout = restored;
      } else {
        for (const w of loadout.weapons) {
          if (w) bankIfOwned(w);
        }
        for (const imp of Object.values(loadout.implants)) {
          if (imp) bankIfOwned(imp);
        }
      }

      for (const item of backpack) {
        if (!item || item.starterBound) continue;
        if (
          !insertIntoGridBackpack(p.raidBackpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, {
            ...item,
          })
        ) {
          bankIfOwned(item);
        }
      }

      saveProfile(p);
      return p;
    }
  );

  const txCommitExtract = tx(
    (
      guestId: string,
      creditsEarned: number,
      survivingLoadout: EquippedLoadout,
      backpack: Array<InventoryItemInstance | null>,
      neuralCache: InventoryItemInstance | null
    ) => {
      const p = requireProfile(guestId);
      const safeCredits = Number.isFinite(creditsEarned)
        ? Math.max(0, Math.floor(creditsEarned))
        : 0;
      p.credits += safeCredits;
      p.loadout = survivingLoadout;

      const itemsToBank: InventoryItemInstance[] = [];
      const leftoverStarterConsumables: InventoryItemInstance[] = [];

      for (const item of backpack) {
        if (!item) continue;
        if (item.starterBound) {
          if (getItemDef(item.itemId)?.category === 'CONSUMABLE') {
            leftoverStarterConsumables.push(item);
          }
        } else {
          itemsToBank.push(item);
        }
      }

      if (neuralCache && !neuralCache.starterBound) {
        itemsToBank.push(neuralCache);
      }

      let overflowCount = 0;
      for (const item of itemsToBank) {
        if (!bankItemToStash(p, item)) {
          overflowCount++;
        }
      }

      for (const c of leftoverStarterConsumables) {
        insertIntoGridBackpack(p.raidBackpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, { ...c });
      }

      saveProfile(p);
      return {
        creditsExtracted: safeCredits,
        itemsExtractedCount: itemsToBank.length,
        overflowCount,
        profile: p,
      };
    }
  );

  const txCommitDeath = tx(
    (guestId: string, neuralCache: InventoryItemInstance | null) => {
      const p = requireProfile(guestId);
      if (neuralCache && !neuralCache.starterBound) {
        bankItemToStash(p, neuralCache);
      }
      saveProfile(p);
      return p;
    }
  );

  return {
    txPrepareDeploy,
    txRefundDeploy,
    txCommitExtract,
    txCommitDeath,
  };
}
