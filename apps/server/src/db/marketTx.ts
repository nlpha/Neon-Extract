import crypto from 'node:crypto';
import {
  MARKET_ROTATION_SEC,
  getItemDef,
  getItemSellValue,
  type InventoryItemInstance,
  type MarketOfferDTO,
  type PlayerProfileDTO,
} from '@neon-extract/shared';
import { DbRpcError, insertIntoSlots, type ProfileRepo } from './profileRepo.js';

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

export function getMarketStock(nowUnixMs = Date.now()): {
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

export interface MarketTxHandlers {
  txStashSell(
    guestId: string,
    instanceId: string
  ): { creditsAdded: number; newCredits: number; profile: PlayerProfileDTO };
  txSellValuables(
    guestId: string
  ): { creditsAdded: number; newCredits: number; profile: PlayerProfileDTO };
  txMarketBuy(guestId: string, offerId: string, quantity?: number): PlayerProfileDTO;
}

export function createMarketTx(repo: ProfileRepo): MarketTxHandlers {
  const { db, requireProfile, saveProfile } = repo;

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

  return {
    txStashSell,
    txSellValuables,
    txMarketBuy,
  };
}
