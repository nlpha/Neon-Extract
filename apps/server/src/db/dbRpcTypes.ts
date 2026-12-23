import type {
  EquippedLoadout,
  InventoryItemInstance,
  LoadoutSlotKey,
  PlayerProfileDTO,
} from '@neon-extract/shared';

export class DbRpcError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'DbRpcError';
  }
}

export interface DbRpcMap {
  AUTH_GUEST: {
    params: { guestId: string };
    result: PlayerProfileDTO;
  };
  GET_PROFILE: {
    params: { guestId: string };
    result: PlayerProfileDTO;
  };
  STASH_EQUIP: {
    params: { guestId: string; instanceId: string; targetSlot: LoadoutSlotKey };
    result: PlayerProfileDTO;
  };
  STASH_UNEQUIP: {
    params: {
      guestId: string;
      sourceSlot: LoadoutSlotKey;
      toBackpack?: { gridX: number; gridY: number; rotated: boolean };
    };
    result: PlayerProfileDTO;
  };
  MOVE_TO_BACKPACK: {
    params: {
      guestId: string;
      stashSlot: number;
      gridX?: number;
      gridY?: number;
      rotated?: boolean;
    };
    result: PlayerProfileDTO;
  };
  MOVE_BACKPACK_ITEM: {
    params: {
      guestId: string;
      instanceId: string;
      gridX: number;
      gridY: number;
      rotated: boolean;
    };
    result: PlayerProfileDTO;
  };
  MOVE_TO_STASH: {
    params: {
      guestId: string;
      backpackSlot?: number;
      instanceId?: string;
      stashSlot?: number;
    };
    result: PlayerProfileDTO;
  };
  STASH_SELL: {
    params: { guestId: string; instanceId: string };
    result: { creditsAdded: number; newCredits: number; profile: PlayerProfileDTO };
  };
  RESOLVE_OVERFLOW: {
    params: {
      guestId: string;
      instanceId: string;
      action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD';
    };
    result: PlayerProfileDTO;
  };
  SELL_VALUABLES: {
    params: { guestId: string };
    result: { creditsAdded: number; newCredits: number; profile: PlayerProfileDTO };
  };
  MARKET_BUY: {
    params: { guestId: string; offerId: string; quantity?: number };
    result: PlayerProfileDTO;
  };
  PREPARE_DEPLOY: {
    params: { guestId: string };
    result: {
      loadout: EquippedLoadout;
      backpack: Array<InventoryItemInstance | null>;
    };
  };
  REFUND_DEPLOY: {
    params: {
      guestId: string;
      loadout: EquippedLoadout;
      backpack: Array<InventoryItemInstance | null>;
    };
    result: PlayerProfileDTO;
  };
  COMMIT_EXTRACT: {
    params: {
      guestId: string;
      creditsEarned: number;
      survivingLoadout: EquippedLoadout;
      backpack: Array<InventoryItemInstance | null>;
      neuralCache: InventoryItemInstance | null;
    };
    result: {
      creditsExtracted: number;
      itemsExtractedCount: number;
      overflowCount: number;
      profile: PlayerProfileDTO;
    };
  };
  COMMIT_DEATH: {
    params: {
      guestId: string;
      neuralCache: InventoryItemInstance | null;
    };
    result: PlayerProfileDTO;
  };
}

export type DbRpcOp = keyof DbRpcMap;

export type DbRpcRequest = {
  [K in DbRpcOp]: { id: number; op: K; payload: DbRpcMap[K]['params'] };
}[DbRpcOp];

export type DbRpcResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; status: number; code: string; message: string };
