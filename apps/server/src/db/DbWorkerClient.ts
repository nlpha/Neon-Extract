import { Worker } from 'node:worker_threads';
import type {
  EquippedLoadout,
  InventoryItemInstance,
  LoadoutSlotKey,
  MarketOfferDTO,
  PlayerProfileDTO,
} from '@neon-extract/shared';

export class DbClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

export class DbWorkerClient {
  private readonly worker: Worker;
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();

  constructor(dbPath = ':memory:') {
    const isTs = import.meta.url.endsWith('.ts');
    const workerUrl = new URL(
      isTs ? '../../dist/db/dbWorker.js' : './dbWorker.js',
      import.meta.url
    );
    this.worker = new Worker(workerUrl, {
      workerData: { dbPath },
      execArgv: [],
    });

    this.worker.on('message', (msg: {
      id: number;
      ok: boolean;
      result?: unknown;
      status?: number;
      code?: string;
      message?: string;
    }) => {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(
          new DbClientError(msg.status ?? 500, msg.code ?? 'DB_ERROR', msg.message ?? 'DB error')
        );
      }
    });

    this.worker.on('error', (err) => {
      for (const entry of this.pending.values()) {
        entry.reject(err);
      }
      this.pending.clear();
    });

    this.worker.on('exit', (code) => {
      if (this.pending.size === 0) return;
      const err = new Error(`DB worker exited unexpectedly with code ${code}`);
      for (const entry of this.pending.values()) {
        entry.reject(err);
      }
      this.pending.clear();
    });
  }

  private call<T>(op: string, payload: Record<string, unknown>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, op, payload });
    });
  }

  public authGuest(guestId: string): Promise<PlayerProfileDTO> {
    return this.call('AUTH_GUEST', { guestId });
  }

  public getProfile(guestId: string): Promise<PlayerProfileDTO> {
    return this.call('GET_PROFILE', { guestId });
  }

  public stashEquip(
    guestId: string,
    instanceId: string,
    targetSlot: LoadoutSlotKey
  ): Promise<PlayerProfileDTO> {
    return this.call('STASH_EQUIP', { guestId, instanceId, targetSlot });
  }

  public stashUnequip(
    guestId: string,
    sourceSlot: LoadoutSlotKey,
    toBackpack?: { gridX: number; gridY: number; rotated: boolean }
  ): Promise<PlayerProfileDTO> {
    return this.call('STASH_UNEQUIP', { guestId, sourceSlot, toBackpack });
  }

  public moveToBackpack(
    guestId: string,
    stashSlot: number,
    gridX?: number,
    gridY?: number,
    rotated?: boolean
  ): Promise<PlayerProfileDTO> {
    return this.call('MOVE_TO_BACKPACK', { guestId, stashSlot, gridX, gridY, rotated });
  }

  public moveBackpackItem(
    guestId: string,
    instanceId: string,
    gridX: number,
    gridY: number,
    rotated: boolean
  ): Promise<PlayerProfileDTO> {
    return this.call('MOVE_BACKPACK_ITEM', { guestId, instanceId, gridX, gridY, rotated });
  }

  public moveToStash(
    guestId: string,
    backpackSlotOrId: number | string,
    stashSlot?: number
  ): Promise<PlayerProfileDTO> {
    return this.call('MOVE_TO_STASH', {
      guestId,
      backpackSlot: typeof backpackSlotOrId === 'number' ? backpackSlotOrId : undefined,
      instanceId: typeof backpackSlotOrId === 'string' ? backpackSlotOrId : undefined,
      stashSlot,
    });
  }

  public stashSell(
    guestId: string,
    instanceId: string
  ): Promise<{ creditsAdded: number; newCredits: number; profile: PlayerProfileDTO }> {
    return this.call('STASH_SELL', { guestId, instanceId });
  }

  public resolveOverflow(
    guestId: string,
    instanceId: string,
    action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD'
  ): Promise<PlayerProfileDTO> {
    return this.call('RESOLVE_OVERFLOW', { guestId, instanceId, action });
  }

  public sellValuables(
    guestId: string
  ): Promise<{ creditsAdded: number; newCredits: number; profile: PlayerProfileDTO }> {
    return this.call('SELL_VALUABLES', { guestId });
  }

  public getMarket(): Promise<{ stock: MarketOfferDTO[]; rotatesAtUnixMs: number }> {
    return this.call('GET_MARKET', {});
  }

  public marketBuy(
    guestId: string,
    offerId: string,
    quantity?: number
  ): Promise<PlayerProfileDTO> {
    return this.call('MARKET_BUY', { guestId, offerId, quantity });
  }

  public prepareDeploy(guestId: string): Promise<{
    loadout: EquippedLoadout;
    backpack: Array<InventoryItemInstance | null>;
  }> {
    return this.call('PREPARE_DEPLOY', { guestId });
  }

  public refundDeploy(
    guestId: string,
    loadout: EquippedLoadout,
    backpack: Array<InventoryItemInstance | null>
  ): Promise<PlayerProfileDTO> {
    return this.call('REFUND_DEPLOY', { guestId, loadout, backpack });
  }

  public commitExtract(
    guestId: string,
    creditsEarned: number,
    survivingLoadout: EquippedLoadout,
    backpack: Array<InventoryItemInstance | null>,
    neuralCache: InventoryItemInstance | null
  ): Promise<{
    creditsExtracted: number;
    itemsExtractedCount: number;
    overflowCount: number;
    profile: PlayerProfileDTO;
  }> {
    return this.call('COMMIT_EXTRACT', {
      guestId,
      creditsEarned,
      survivingLoadout,
      backpack,
      neuralCache,
    });
  }

  public commitDeath(
    guestId: string,
    neuralCache: InventoryItemInstance | null
  ): Promise<PlayerProfileDTO> {
    return this.call('COMMIT_DEATH', { guestId, neuralCache });
  }

  public async close(): Promise<void> {
    await this.worker.terminate();
  }
}
