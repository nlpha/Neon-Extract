import { parentPort, workerData } from 'node:worker_threads';
import type {
  EquippedLoadout,
  InventoryItemInstance,
  LoadoutSlotKey,
} from '@neon-extract/shared';
import { createInventoryTx } from './inventoryTx.js';
import { createMarketTx, getMarketStock } from './marketTx.js';
import { DbRpcError, createProfileRepo, openDatabase } from './profileRepo.js';
import { createRaidTx } from './raidTx.js';

const dbPath: string = (workerData as { dbPath?: string })?.dbPath || ':memory:';
const db = openDatabase(dbPath);
const repo = createProfileRepo(db);
const inventoryTx = createInventoryTx(repo);
const marketTx = createMarketTx(repo);
const raidTx = createRaidTx(repo);

export interface DbRpcRequest {
  id: number;
  op: string;
  payload: Record<string, unknown>;
}

function handleRequest(req: DbRpcRequest): unknown {
  const p = req.payload;
  switch (req.op) {
    case 'AUTH_GUEST':
      return repo.txAuthGuest(p.guestId as string);
    case 'GET_PROFILE':
      return repo.requireProfile(p.guestId as string);
    case 'STASH_EQUIP':
      return inventoryTx.txStashEquip(
        p.guestId as string,
        p.instanceId as string,
        p.targetSlot as LoadoutSlotKey
      );
    case 'STASH_UNEQUIP':
      return inventoryTx.txStashUnequip(
        p.guestId as string,
        p.sourceSlot as LoadoutSlotKey,
        p.toBackpack as { gridX: number; gridY: number; rotated: boolean } | undefined
      );
    case 'MOVE_TO_BACKPACK':
      return inventoryTx.txMoveToBackpack(
        p.guestId as string,
        p.stashSlot as number,
        p.gridX as number | undefined,
        p.gridY as number | undefined,
        p.rotated as boolean | undefined
      );
    case 'MOVE_BACKPACK_ITEM':
      return inventoryTx.txMoveBackpackItem(
        p.guestId as string,
        p.instanceId as string,
        p.gridX as number,
        p.gridY as number,
        Boolean(p.rotated)
      );
    case 'MOVE_TO_STASH':
      return inventoryTx.txMoveToStash(
        p.guestId as string,
        {
          backpackSlot: p.backpackSlot as number | undefined,
          instanceId: p.instanceId as string | undefined,
        },
        p.stashSlot as number | undefined
      );
    case 'STASH_SELL':
      return marketTx.txStashSell(p.guestId as string, p.instanceId as string);
    case 'RESOLVE_OVERFLOW':
      return inventoryTx.txResolveOverflow(
        p.guestId as string,
        p.instanceId as string,
        p.action as 'MOVE_TO_STASH' | 'SELL' | 'DISCARD'
      );
    case 'SELL_VALUABLES':
      return marketTx.txSellValuables(p.guestId as string);
    case 'GET_MARKET':
      return getMarketStock();
    case 'MARKET_BUY':
      return marketTx.txMarketBuy(
        p.guestId as string,
        p.offerId as string,
        p.quantity as number | undefined
      );
    case 'PREPARE_DEPLOY':
      return raidTx.txPrepareDeploy(p.guestId as string);
    case 'REFUND_DEPLOY':
      return raidTx.txRefundDeploy(
        p.guestId as string,
        p.loadout as EquippedLoadout,
        p.backpack as Array<InventoryItemInstance | null>
      );
    case 'COMMIT_EXTRACT':
      return raidTx.txCommitExtract(
        p.guestId as string,
        p.creditsEarned as number,
        p.survivingLoadout as EquippedLoadout,
        p.backpack as Array<InventoryItemInstance | null>,
        p.neuralCache as InventoryItemInstance | null
      );
    case 'COMMIT_DEATH':
      return raidTx.txCommitDeath(
        p.guestId as string,
        p.neuralCache as InventoryItemInstance | null
      );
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
