import crypto from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  MARKET_ROTATION_SEC,
  STASH_SIZE,
  createEmptyLoadout,
  createStarterKit,
  getItemDef,
  getItemSellValue,
  getLoadoutSlot,
  insertIntoGridBackpack,
  isItemValidForSlot,
  isLoadoutEmpty,
  moveItemInGrid,
  normalizeGridBackpack,
  setLoadoutSlot,
  stripGridPlacement,
  type EquippedLoadout,
  type InventoryItemInstance,
  type LoadoutSlotKey,
  type MarketOfferDTO,
  type PlayerProfileDTO,
} from '@neon-extract/shared';

export class DbRpcError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const dbPath: string = (workerData as { dbPath?: string })?.dbPath || ':memory:';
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

function emptyArray<T>(len: number): Array<T | null> {
  return Array.from({ length: len }, () => null);
}

interface ProfileRow {
  guest_id: string;
  credits: number;
  stash_json: string;
  raid_backpack_json: string;
  stash_overflow_json: string;
  loadout_json: string;
  updated_at: number;
}

function rowToProfile(row: ProfileRow): PlayerProfileDTO {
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

function getOrCreateProfile(guestId: string): PlayerProfileDTO {
  const row = stmtGet.get(guestId) as ProfileRow | undefined;
  if (row) return rowToProfile(row);

  const profile: PlayerProfileDTO = {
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

function requireProfile(guestId: string): PlayerProfileDTO {
  const row = stmtGet.get(guestId) as ProfileRow | undefined;
  if (!row) throw new DbRpcError(404, 'PROFILE_NOT_FOUND', 'Guest profile not found');
  return rowToProfile(row);
}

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

function insertIntoSlots(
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

  // Try stacking first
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

  // Find empty slot
  for (let i = 0; i < slots.length; i++) {
    if (!slots[i]) {
      slots[i] = { ...item };
      return true;
    }
  }

  return false;
}

const PERMANENT_MARKET_OFFERS: MarketOfferDTO[] = [
  { offerId: 'mkt_med_stim', itemId: 'med_stim', tier: 1, priceCr: 150, isRotatingStock: false },
  { offerId: 'mkt_shield_cell', itemId: 'shield_cell', tier: 1, priceCr: 150, isRotatingStock: false },
  { offerId: 'mkt_kestrel_t1', itemId: 'kestrel_ar', tier: 1, priceCr: 800, isRotatingStock: false },
  { offerId: 'mkt_breacher_t1', itemId: 'breacher_shotgun', tier: 1, priceCr: 750, isRotatingStock: false },
  { offerId: 'mkt_blade_t1', itemId: 'mono_blade', tier: 1, priceCr: 650, isRotatingStock: false },
  { offerId: 'mkt_sandevistan_t1', itemId: 'sandevistan_os', tier: 1, priceCr: 1000, isRotatingStock: false },
  { offerId: 'mkt_wide_lens_t1', itemId: 'wide_angle_lens', tier: 1, priceCr: 900, isRotatingStock: false },
  { offerId: 'mkt_kerenzikov_t1', itemId: 'kerenzikov_thrusters', tier: 1, priceCr: 1200, isRotatingStock: false },
  { offerId: 'mkt_smart_grip_t1', itemId: 'smart_link_grip', tier: 1, priceCr: 950, isRotatingStock: false },
  { offerId: 'mkt_subdermal_t2', itemId: 'subdermal_plating', tier: 2, priceCr: 1100, isRotatingStock: false },
  { offerId: 'mkt_helios_t2', itemId: 'helios_rail', tier: 2, priceCr: 1800, isRotatingStock: false },
];

const ROTATING_T3_POOL: Array<{ itemId: string; priceCr: number }> = [
  { itemId: 'kestrel_ar', priceCr: 2800 },
  { itemId: 'helios_rail', priceCr: 3400 },
  { itemId: 'breacher_shotgun', priceCr: 2600 },
  { itemId: 'subdermal_plating', priceCr: 3100 },
  { itemId: 'vx9_smg', priceCr: 2400 },
];

function getMarketStock(nowUnixMs = Date.now()): {
  stock: MarketOfferDTO[];
  rotatesAtUnixMs: number;
} {
  const rotMs = MARKET_ROTATION_SEC * 1000;
  const epoch = Math.floor(nowUnixMs / rotMs);
  const rotatesAtUnixMs = (epoch + 1) * rotMs;

  const idx1 = epoch % ROTATING_T3_POOL.length;
  const idx2 = (epoch + 2) % ROTATING_T3_POOL.length;
  const rot1 = ROTATING_T3_POOL[idx1];
  const rot2 = ROTATING_T3_POOL[idx2];

  const stock: MarketOfferDTO[] = [
    ...PERMANENT_MARKET_OFFERS,
    {
      offerId: `rot_${epoch}_0_${rot1.itemId}`,
      itemId: rot1.itemId,
      tier: 3,
      priceCr: rot1.priceCr,
      isRotatingStock: true,
    },
    {
      offerId: `rot_${epoch}_1_${rot2.itemId}`,
      itemId: rot2.itemId,
      tier: 3,
      priceCr: rot2.priceCr,
      isRotatingStock: true,
    },
  ];
  return { stock, rotatesAtUnixMs };
}

// Atomic transaction handlers
const txAuthGuest = db.transaction((guestId: string) => getOrCreateProfile(guestId));

const txStashEquip = db.transaction(
  (guestId: string, instanceId: string, targetSlot: LoadoutSlotKey) => {
    const p = requireProfile(guestId);

    let sourceType: 'stash' | 'backpack' | null = null;
    let sourceIdx = -1;
    let item: InventoryItemInstance | null = null;

    for (let i = 0; i < p.stash.length; i++) {
      if (p.stash[i]?.instanceId === instanceId) {
        sourceType = 'stash';
        sourceIdx = i;
        item = p.stash[i];
        break;
      }
    }
    if (!item) {
      for (let i = 0; i < p.raidBackpack.length; i++) {
        if (p.raidBackpack[i]?.instanceId === instanceId) {
          sourceType = 'backpack';
          sourceIdx = i;
          item = p.raidBackpack[i];
          break;
        }
      }
    }

    if (!item || !sourceType) {
      throw new DbRpcError(404, 'ITEM_NOT_FOUND', 'Item not found in stash or backpack');
    }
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

const txStashUnequip = db.transaction(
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

const txMoveToBackpack = db.transaction(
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
    if (!insertIntoGridBackpack(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, { ...item }, targetPos)) {
      throw new DbRpcError(409, 'BACKPACK_FULL', 'Raid backpack has no space');
    }
    p.raidBackpack = bp;
    p.stash[stashSlot] = null;
    saveProfile(p);
    return p;
  }
);

const txMoveBackpackItem = db.transaction(
  (
    guestId: string,
    instanceId: string,
    gridX: number,
    gridY: number,
    rotated: boolean
  ) => {
    const p = requireProfile(guestId);
    const bp = normalizeGridBackpack(p.raidBackpack, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS);
    if (!moveItemInGrid(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, instanceId, gridX, gridY, rotated)) {
      throw new DbRpcError(400, 'INVALID_GRID_POS', 'Item does not fit at that position');
    }
    p.raidBackpack = bp;
    saveProfile(p);
    return p;
  }
);

const txMoveToStash = db.transaction(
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

    if (stashSlot !== undefined && (!Number.isInteger(stashSlot) || stashSlot < 0 || stashSlot >= p.stash.length)) {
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

const txStashSell = db.transaction((guestId: string, instanceId: string) => {
  const p = requireProfile(guestId);

  let foundIn: 'stash' | 'backpack' | null = null;
  let foundIdx = -1;
  let item: InventoryItemInstance | null = null;

  for (let i = 0; i < p.stash.length; i++) {
    if (p.stash[i]?.instanceId === instanceId) {
      foundIn = 'stash';
      foundIdx = i;
      item = p.stash[i];
      break;
    }
  }
  if (!item) {
    for (let i = 0; i < p.raidBackpack.length; i++) {
      if (p.raidBackpack[i]?.instanceId === instanceId) {
        foundIn = 'backpack';
        foundIdx = i;
        item = p.raidBackpack[i];
        break;
      }
    }
  }

  if (!item || !foundIn) {
    throw new DbRpcError(404, 'ITEM_NOT_FOUND', 'Item not found in stash or backpack');
  }
  if (item.starterBound) {
    throw new DbRpcError(400, 'STARTER_BOUND', 'Starter Kit items have 0 Cr sell value');
  }

  const creditsAdded = getItemSellValue(item);
  p.credits += creditsAdded;
  if (foundIn === 'stash') p.stash[foundIdx] = null;
  else p.raidBackpack.splice(foundIdx, 1);

  saveProfile(p);
  return { creditsAdded, newCredits: p.credits, profile: p };
});

const txResolveOverflow = db.transaction(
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

const txSellValuables = db.transaction((guestId: string) => {
  const p = requireProfile(guestId);
  let creditsAdded = 0;
  for (let i = 0; i < p.stash.length; i++) {
    const item = p.stash[i];
    if (!item) continue;
    const def = getItemDef(item.itemId);
    if (def?.category === 'VALUABLE') {
      creditsAdded += getItemSellValue(item);
      p.stash[i] = null;
    }
  }
  p.credits += creditsAdded;
  saveProfile(p);
  return { creditsAdded, newCredits: p.credits, profile: p };
});

const txMarketBuy = db.transaction((guestId: string, offerId: string, quantity = 1) => {
  if (
    quantity !== undefined &&
    (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 1)
  ) {
    throw new DbRpcError(400, 'INVALID_QUANTITY', 'Invalid purchase quantity');
  }
  const qty = Math.max(1, Math.min(10, Math.floor(quantity ?? 1)));
  const p = requireProfile(guestId);
  const { stock } = getMarketStock();
  const offer = stock.find((o) => o.offerId === offerId);
  if (!offer) {
    throw new DbRpcError(404, 'OFFER_NOT_FOUND', 'Market offer not found or rotated');
  }

  const totalCost = offer.priceCr * qty;
  if (p.credits < totalCost) {
    throw new DbRpcError(400, 'INSUFFICIENT_CREDITS', 'Not enough Credits');
  }

  const def = getItemDef(offer.itemId);
  const maxStack = def?.maxStack ?? 1;
  let remaining = qty;
  while (remaining > 0) {
    const stackQty = Math.min(maxStack, remaining);
    remaining -= stackQty;
    const item: InventoryItemInstance = {
      instanceId: crypto.randomUUID(),
      itemId: offer.itemId,
      tier: offer.tier,
      quantity: stackQty,
      starterBound: false,
    };
    if (!insertIntoSlots(p.stash, item)) {
      throw new DbRpcError(409, 'STASH_FULL', 'Insufficient Stash space');
    }
  }

  p.credits -= totalCost;
  saveProfile(p);
  return p;
});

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

export interface DbRpcRequest {
  id: number;
  op: string;
  payload: Record<string, unknown>;
}

function handleRequest(req: DbRpcRequest): unknown {
  const p = req.payload;
  switch (req.op) {
    case 'AUTH_GUEST':
      return txAuthGuest(p.guestId as string);
    case 'GET_PROFILE':
      return requireProfile(p.guestId as string);
    case 'STASH_EQUIP':
      return txStashEquip(
        p.guestId as string,
        p.instanceId as string,
        p.targetSlot as LoadoutSlotKey
      );
    case 'STASH_UNEQUIP':
      return txStashUnequip(
        p.guestId as string,
        p.sourceSlot as LoadoutSlotKey,
        p.toBackpack as { gridX: number; gridY: number; rotated: boolean } | undefined
      );
    case 'MOVE_TO_BACKPACK':
      return txMoveToBackpack(
        p.guestId as string,
        p.stashSlot as number,
        p.gridX as number | undefined,
        p.gridY as number | undefined,
        p.rotated as boolean | undefined
      );
    case 'MOVE_BACKPACK_ITEM':
      return txMoveBackpackItem(
        p.guestId as string,
        p.instanceId as string,
        p.gridX as number,
        p.gridY as number,
        Boolean(p.rotated)
      );
    case 'MOVE_TO_STASH':
      return txMoveToStash(
        p.guestId as string,
        (p.instanceId as string | undefined) ?? (p.backpackSlot as number),
        p.stashSlot as number | undefined
      );
    case 'STASH_SELL':
      return txStashSell(p.guestId as string, p.instanceId as string);
    case 'RESOLVE_OVERFLOW':
      return txResolveOverflow(
        p.guestId as string,
        p.instanceId as string,
        p.action as 'MOVE_TO_STASH' | 'SELL' | 'DISCARD'
      );
    case 'SELL_VALUABLES':
      return txSellValuables(p.guestId as string);
    case 'GET_MARKET':
      return getMarketStock();
    case 'MARKET_BUY':
      return txMarketBuy(p.guestId as string, p.offerId as string, p.quantity as number | undefined);
    case 'PREPARE_DEPLOY':
      return txPrepareDeploy(p.guestId as string);
    case 'REFUND_DEPLOY':
      return txRefundDeploy(
        p.guestId as string,
        p.loadout as EquippedLoadout,
        p.backpack as Array<InventoryItemInstance | null>
      );
    case 'COMMIT_EXTRACT':
      return txCommitExtract(
        p.guestId as string,
        p.creditsEarned as number,
        p.survivingLoadout as EquippedLoadout,
        p.backpack as Array<InventoryItemInstance | null>,
        p.neuralCache as InventoryItemInstance | null
      );
    case 'COMMIT_DEATH':
      return txCommitDeath(p.guestId as string, p.neuralCache as InventoryItemInstance | null);
    default:
      throw new DbRpcError(400, 'UNKNOWN_OP', `Unknown DB op: ${req.op}`);
  }
}

parentPort?.on('message', (req: DbRpcRequest) => {
  try {
    const result = handleRequest(req);
    parentPort?.postMessage({ id: req.id, ok: true, result });
  } catch (err) {
    if (err instanceof DbRpcError) {
      parentPort?.postMessage({
        id: req.id,
        ok: false,
        status: err.status,
        code: err.code,
        message: err.message,
      });
    } else {
      parentPort?.postMessage({
        id: req.id,
        ok: false,
        status: 500,
        code: 'DB_INTERNAL_ERROR',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
});
