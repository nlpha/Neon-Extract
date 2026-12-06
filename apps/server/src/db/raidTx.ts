import crypto from 'node:crypto';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  createEmptyLoadout,
  createStarterKit,
  getItemDef,
  insertIntoGridBackpack,
  isLoadoutEmpty,
  normalizeGridBackpack,
  stripGridPlacement,
  type EquippedLoadout,
  type InventoryItemInstance,
  type PlayerProfileDTO,
} from '@neon-extract/shared';
import { DbRpcError, insertIntoSlots, type ProfileRepo } from './profileRepo.js';

export interface RaidTxHandlers {
  txPrepareDeploy(guestId: string): {
    loadout: EquippedLoadout;
    backpack: Array<InventoryItemInstance | null>;
  };
  txRefundDeploy(
    guestId: string,
    loadout: EquippedLoadout,
    backpack: Array<InventoryItemInstance | null>
  ): PlayerProfileDTO;
  txCommitExtract(
    guestId: string,
    creditsEarned: number,
    survivingLoadout: EquippedLoadout,
    backpack: Array<InventoryItemInstance | null>,
    neuralCache: InventoryItemInstance | null
  ): {
    creditsExtracted: number;
    itemsExtractedCount: number;
    overflowCount: number;
    profile: PlayerProfileDTO;
  };
  txCommitDeath(
    guestId: string,
    neuralCache: InventoryItemInstance | null
  ): PlayerProfileDTO;
}

export function createRaidTx(repo: ProfileRepo): RaidTxHandlers {
  const { db, requireProfile, saveProfile } = repo;

  const txPrepareDeploy = db.transaction((guestId: string) => {
    const p = requireProfile(guestId);
    if (p.stashOverflow.length > 0) {
      throw new DbRpcError(
        409,
        'STASH_OVERFLOW_BLOCKED',
        'Resolve extraction overflow items before deploying'
      );
    }

    let loadout = p.loadout;
    const backpack = normalizeGridBackpack(
      p.raidBackpack,
      BACKPACK_GRID_COLS,
      BACKPACK_GRID_ROWS
    );

    if (isLoadoutEmpty(loadout)) {
      const starter = createStarterKit(() => crypto.randomUUID());
      loadout = starter.loadout;
      for (const c of starter.consumables) {
        insertIntoGridBackpack(backpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, c);
      }
    }

    // Commit gear into active raid (clear persisted loadout & raidBackpack atomically)
    p.loadout = createEmptyLoadout();
    p.raidBackpack = [];
    saveProfile(p);

    return { loadout, backpack };
  });

  const txRefundDeploy = db.transaction(
    (
      guestId: string,
      loadout: EquippedLoadout,
      backpack: Array<InventoryItemInstance | null>
    ) => {
      const p = requireProfile(guestId);

      const pushToStashOrOverflow = (item: InventoryItemInstance) => {
        if (item.starterBound) return;
        const clean = stripGridPlacement(item);
        if (!insertIntoSlots(p.stash, clean)) {
          p.stashOverflow.push(clean);
        }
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
          if (w) pushToStashOrOverflow(w);
        }
        for (const imp of Object.values(loadout.implants)) {
          if (imp) pushToStashOrOverflow(imp);
        }
      }

      const nextBp = normalizeGridBackpack(p.raidBackpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS);
      for (const item of backpack) {
        if (!item || item.starterBound) continue;
        if (!insertIntoGridBackpack(nextBp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, { ...item })) {
          pushToStashOrOverflow(item);
        }
      }
      p.raidBackpack = nextBp;

      saveProfile(p);
      return p;
    }
  );

  const txCommitExtract = db.transaction(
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
          itemsToBank.push(stripGridPlacement(item));
        }
      }

      if (neuralCache && !neuralCache.starterBound) {
        itemsToBank.push(stripGridPlacement(neuralCache));
      }

      let overflowCount = 0;
      for (const item of itemsToBank) {
        const copy = { ...item };
        if (!insertIntoSlots(p.stash, copy)) {
          p.stashOverflow.push(copy);
          overflowCount++;
        }
      }

      const nextBp = normalizeGridBackpack(
        p.raidBackpack,
        BACKPACK_GRID_COLS,
        BACKPACK_GRID_ROWS
      );
      for (const c of leftoverStarterConsumables) {
        insertIntoGridBackpack(nextBp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, { ...c });
      }
      p.raidBackpack = nextBp;

      saveProfile(p);
      return {
        creditsExtracted: safeCredits,
        itemsExtractedCount: itemsToBank.length,
        overflowCount,
        profile: p,
      };
    }
  );

  const txCommitDeath = db.transaction(
    (guestId: string, neuralCache: InventoryItemInstance | null) => {
      const p = requireProfile(guestId);
      if (neuralCache && !neuralCache.starterBound) {
        const copy = stripGridPlacement(neuralCache);
        if (!insertIntoSlots(p.stash, copy)) {
          p.stashOverflow.push(copy);
        }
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
