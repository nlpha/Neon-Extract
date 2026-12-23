import { parentPort, workerData } from 'node:worker_threads';
import { DbRpcError, type DbRpcRequest, type DbRpcResponse } from './dbRpcTypes.js';
import { createInventoryTx } from './inventoryTx.js';
import { createMarketTx } from './marketTx.js';
import { createProfileRepo, openDatabase } from './profileRepo.js';
import { createRaidTx } from './raidTx.js';

const dbPath: string = (workerData as { dbPath?: string })?.dbPath || ':memory:';
const db = openDatabase(dbPath);
const repo = createProfileRepo(db);
const inventoryTx = createInventoryTx(repo);
const marketTx = createMarketTx(repo);
const raidTx = createRaidTx(repo);

function handleRequest(req: DbRpcRequest): unknown {
  switch (req.op) {
    case 'AUTH_GUEST':
      return repo.txAuthGuest(req.payload.guestId);
    case 'GET_PROFILE':
      return repo.requireProfile(req.payload.guestId);
    case 'STASH_EQUIP':
      return inventoryTx.txStashEquip(
        req.payload.guestId,
        req.payload.instanceId,
        req.payload.targetSlot
      );
    case 'STASH_UNEQUIP':
      return inventoryTx.txStashUnequip(
        req.payload.guestId,
        req.payload.sourceSlot,
        req.payload.toBackpack
      );
    case 'MOVE_TO_BACKPACK':
      return inventoryTx.txMoveToBackpack(
        req.payload.guestId,
        req.payload.stashSlot,
        req.payload.gridX,
        req.payload.gridY,
        req.payload.rotated
      );
    case 'MOVE_BACKPACK_ITEM':
      return inventoryTx.txMoveBackpackItem(
        req.payload.guestId,
        req.payload.instanceId,
        req.payload.gridX,
        req.payload.gridY,
        Boolean(req.payload.rotated)
      );
    case 'MOVE_TO_STASH':
      return inventoryTx.txMoveToStash(
        req.payload.guestId,
        {
          backpackSlot: req.payload.backpackSlot,
          instanceId: req.payload.instanceId,
        },
        req.payload.stashSlot
      );
    case 'STASH_SELL':
      return marketTx.txStashSell(req.payload.guestId, req.payload.instanceId);
    case 'RESOLVE_OVERFLOW':
      return inventoryTx.txResolveOverflow(
        req.payload.guestId,
        req.payload.instanceId,
        req.payload.action
      );
    case 'SELL_VALUABLES':
      return marketTx.txSellValuables(req.payload.guestId);
    case 'MARKET_BUY':
      return marketTx.txMarketBuy(
        req.payload.guestId,
        req.payload.offerId,
        req.payload.quantity
      );
    case 'PREPARE_DEPLOY':
      return raidTx.txPrepareDeploy(req.payload.guestId);
    case 'REFUND_DEPLOY':
      return raidTx.txRefundDeploy(
        req.payload.guestId,
        req.payload.loadout,
        req.payload.backpack
      );
    case 'COMMIT_EXTRACT':
      return raidTx.txCommitExtract(
        req.payload.guestId,
        req.payload.creditsEarned,
        req.payload.survivingLoadout,
        req.payload.backpack,
        req.payload.neuralCache
      );
    case 'COMMIT_DEATH':
      return raidTx.txCommitDeath(req.payload.guestId, req.payload.neuralCache);
    default: {
      const exhaustive: never = req;
      throw new DbRpcError(
        400,
        'UNKNOWN_OP',
        `Unknown DB op: ${(exhaustive as { op?: string }).op}`
      );
    }
  }
}

parentPort?.on('message', (req: DbRpcRequest) => {
  try {
    const result = handleRequest(req);
    const res: DbRpcResponse = { id: req.id, ok: true, result };
    parentPort?.postMessage(res);
  } catch (err) {
    const res: DbRpcResponse =
      err instanceof DbRpcError
        ? {
            id: req.id,
            ok: false,
            status: err.status,
            code: err.code,
            message: err.message,
          }
        : {
            id: req.id,
            ok: false,
            status: 500,
            code: 'DB_INTERNAL_ERROR',
            message: err instanceof Error ? err.message : String(err),
          };
    parentPort?.postMessage(res);
  }
});
