import Database from 'better-sqlite3';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  STASH_SIZE,
  createEmptyLoadout,
  getItemDef,
  normalizeGridBackpack,
  type EquippedLoadout,
  type InventoryItemInstance,
  type PlayerProfileDTO,
} from '@neon-extract/shared';

import { DbRpcError } from './dbRpcTypes.js';

export { DbRpcError } from './dbRpcTypes.js';

interface ProfileRow {
  guest_id: string;
  credits: number;
  stash_json: string;
  raid_backpack_json: string;
  stash_overflow_json: string;
  loadout_json: string;
  updated_at: number;
}

export interface StoredPlayerProfile extends PlayerProfileDTO {
  raidBackpack: InventoryItemInstance[];
}

export interface ProfileRepo {
  readonly db: Database.Database;
  tx<TArgs extends unknown[], TRes>(fn: (...args: TArgs) => TRes): (...args: TArgs) => TRes;
  withProfileTx<TArgs extends unknown[], TRes>(
    fn: (profile: StoredPlayerProfile, ...args: TArgs) => TRes
  ): (guestId: string, ...args: TArgs) => TRes;
  getOrCreateProfile(guestId: string): StoredPlayerProfile;
  requireProfile(guestId: string): StoredPlayerProfile;
  saveProfile(profile: PlayerProfileDTO): void;
  txAuthGuest(guestId: string): StoredPlayerProfile;
}

function emptyArray<T>(len: number): Array<T | null> {
  return Array.from({ length: len }, () => null);
}

function rowToProfile(row: ProfileRow): StoredPlayerProfile {
  const rawBp = JSON.parse(row.raid_backpack_json) as Array<InventoryItemInstance | null>;
  return {
    guestId: row.guest_id,
    credits: row.credits,
    stash: JSON.parse(row.stash_json) as Array<InventoryItemInstance | null>,
    raidBackpack: normalizeGridBackpack(rawBp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS),
    stashOverflow: JSON.parse(row.stash_overflow_json) as InventoryItemInstance[],
    loadout: JSON.parse(row.loadout_json) as EquippedLoadout,
  };
}

export function openDatabase(dbPath: string): Database.Database {
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      guest_id TEXT PRIMARY KEY,
      credits INTEGER NOT NULL DEFAULT 0,
      stash_json TEXT NOT NULL,
      raid_backpack_json TEXT NOT NULL,
      stash_overflow_json TEXT NOT NULL,
      loadout_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  return db;
}

export function createProfileRepo(db: Database.Database): ProfileRepo {
  const stmtGet = db.prepare('SELECT * FROM profiles WHERE guest_id = ?');
  const stmtUpsert = db.prepare(
    `INSERT INTO profiles (guest_id, credits, stash_json, raid_backpack_json, stash_overflow_json, loadout_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(guest_id) DO UPDATE SET
       credits = excluded.credits,
       stash_json = excluded.stash_json,
       raid_backpack_json = excluded.raid_backpack_json,
       stash_overflow_json = excluded.stash_overflow_json,
       loadout_json = excluded.loadout_json,
       updated_at = excluded.updated_at`
  );

  function saveProfile(p: PlayerProfileDTO): void {
    stmtUpsert.run(
      p.guestId,
      p.credits,
      JSON.stringify(p.stash),
      JSON.stringify(p.raidBackpack),
      JSON.stringify(p.stashOverflow),
      JSON.stringify(p.loadout),
      Date.now()
    );
  }

  function getOrCreateProfile(guestId: string): StoredPlayerProfile {
    const row = stmtGet.get(guestId) as ProfileRow | undefined;
    if (row) return rowToProfile(row);

    const profile: StoredPlayerProfile = {
      guestId,
      credits: 0,
      stash: emptyArray(STASH_SIZE),
      raidBackpack: [],
      stashOverflow: [],
      loadout: createEmptyLoadout(),
    };
    saveProfile(profile);
    return profile;
  }

  function requireProfile(guestId: string): StoredPlayerProfile {
    const row = stmtGet.get(guestId) as ProfileRow | undefined;
    if (!row) throw new DbRpcError(404, 'PROFILE_NOT_FOUND', 'Guest profile not found');
    return rowToProfile(row);
  }

  function withProfileTx<TArgs extends unknown[], TRes>(
    fn: (profile: StoredPlayerProfile, ...args: TArgs) => TRes
  ): (guestId: string, ...args: TArgs) => TRes {
    return db.transaction((guestId: string, ...args: TArgs) => {
      const p = requireProfile(guestId);
      const result = fn(p, ...args);
      saveProfile(p);
      return result;
    });
  }

  const txAuthGuest = db.transaction((guestId: string) => getOrCreateProfile(guestId));

  return {
    db,
    tx: (fn) => db.transaction(fn),
    withProfileTx,
    getOrCreateProfile,
    requireProfile,
    saveProfile,
    txAuthGuest,
  };
}

export function insertIntoSlots(
  slots: Array<InventoryItemInstance | null>,
  item: InventoryItemInstance,
  preferredIndex?: number
): boolean {
  const def = getItemDef(item.itemId);
  const maxStack = def?.maxStack ?? 1;

  if (preferredIndex !== undefined) {
    if (preferredIndex < 0 || preferredIndex >= slots.length) return false;
    const existing = slots[preferredIndex];
    if (!existing) {
      slots[preferredIndex] = { ...item };
      return true;
    }
    if (
      maxStack > 1 &&
      existing.itemId === item.itemId &&
      existing.tier === item.tier &&
      existing.starterBound === item.starterBound &&
      existing.quantity + item.quantity <= maxStack
    ) {
      existing.quantity += item.quantity;
      return true;
    }
    return false;
  }

  if (maxStack > 1) {
    for (let i = 0; i < slots.length; i++) {
      const existing = slots[i];
      if (
        existing &&
        existing.itemId === item.itemId &&
        existing.tier === item.tier &&
        existing.starterBound === item.starterBound &&
        existing.quantity < maxStack
      ) {
        const space = maxStack - existing.quantity;
        const add = Math.min(space, item.quantity);
        existing.quantity += add;
        item.quantity -= add;
        if (item.quantity <= 0) return true;
      }
    }
  }

  for (let i = 0; i < slots.length; i++) {
    if (!slots[i]) {
      slots[i] = { ...item };
      return true;
    }
  }

  return false;
}

export function findItemInStorage(
  p: PlayerProfileDTO,
  instanceId: string
): { source: 'stash' | 'backpack'; index: number; item: InventoryItemInstance } {
  for (let i = 0; i < p.stash.length; i++) {
    const item = p.stash[i];
    if (item?.instanceId === instanceId) {
      return { source: 'stash', index: i, item };
    }
  }
  for (let i = 0; i < p.raidBackpack.length; i++) {
    const item = p.raidBackpack[i];
    if (item?.instanceId === instanceId) {
      return { source: 'backpack', index: i, item };
    }
  }
  throw new DbRpcError(404, 'ITEM_NOT_FOUND', 'Item not found in stash or backpack');
}
