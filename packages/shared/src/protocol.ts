export type StatusEffect =
  | 'SPAWN_PROTECT'
  | 'OPTIC_REBOOT'
  | 'EMP_DISRUPTED'
  | 'SANDEVISTAN'
  | 'CAMO';

export type ChannelType =
  | 'NONE'
  | 'MED_STIM'
  | 'SHIELD_CELL'
  | 'NEURAL_CACHE'
  | 'FLOOR_TRANSIT';

export type CyberwareSlotKey = 'optics' | 'subdermal' | 'neural' | 'legs' | 'arms';

export type LoadoutSlotKey = 'weapon0' | 'weapon1' | CyberwareSlotKey;

export interface InventoryItemInstance {
  instanceId: string;
  itemId: string;
  tier: 1 | 2 | 3 | 4;
  quantity: number;
  starterBound: boolean; // True => 0 Cr sell value, cannot move to Stash
  gridX?: number;
  gridY?: number;
  rotated?: boolean;
}

export interface EquippedLoadout {
  weapons: [InventoryItemInstance | null, InventoryItemInstance | null];
  implants: Record<CyberwareSlotKey, InventoryItemInstance | null>;
}

/* -------------------------------------------------------------------------- */
/* 1. Out-of-Raid HTTP REST Contracts (Authorization: Bearer <guestJwt>)      */
/* -------------------------------------------------------------------------- */

export interface PlayerProfileDTO {
  guestId: string;
  credits: number;
  stash: Array<InventoryItemInstance | null>; // Fixed length 32
  raidBackpack: Array<InventoryItemInstance | null>; // Fixed length 8 (carried into next raid)
  stashOverflow: InventoryItemInstance[]; // Must be empty before deploying
  loadout: EquippedLoadout;
}

export interface MarketOfferDTO {
  offerId: string;
  itemId: string;
  tier: 1 | 2 | 3;
  priceCr: number;
  isRotatingStock: boolean;
}

/* -------------------------------------------------------------------------- */
/* 2. In-Raid WebSocket Binary Contracts (MessagePack over ws)                */
/* -------------------------------------------------------------------------- */

/** First packet sent by client immediately after WebSocket open. */
export interface ClientJoinPacket {
  type: 'JOIN';
  raidTicket: string;
}

/** Server acknowledgement confirming raid session & map identity. */
export interface ServerJoinAckPacket {
  type: 'JOIN_ACK';
  selfEntityId: string;
  instanceId: string;
  mapId: string;
  tickRateHz: number;
  serverTime: number;
}

/** Server-initiated RTT probe (every 2s) so rewind never trusts client clocks. */
export interface ServerPingPacket {
  type: 'PING';
  pingId: number;
  serverTime: number;
}

export interface ClientPongPacket {
  type: 'PONG';
  pingId: number;
}

/**
 * Sent at 20Hz from client.
 * Edge-triggered booleans (firing, reloading, useOS, useLegs, cancelChannel)
 * MUST be OR-latched client-side between 50ms sends so fast taps are never dropped.
 */
export interface ClientInputPacket {
  type: 'INPUT';
  seq: number;
  renderedSnapshotTick: number; // Exact interpolated float tick aimed at (clamped <= 150ms)
  moveX: number; // Camera-transformed world X (server clamps mag <= 1.0)
  moveZ: number; // Camera-transformed world Z
  aimYaw: number; // Radians facing cursor raycast on y=0
  firing: boolean; // Held OR pressedSinceLastSend
  reloading: boolean; // PressedSinceLastSend
  useOS: boolean; // PressedSinceLastSend
  useLegs: boolean; // PressedSinceLastSend
  cancelChannel: boolean; // PressedSinceLastSend
  activeWeaponSlot: 0 | 1;
}

/** Reliable event packet for one-shot interactions, consumables, and inventory actions. */
export interface ClientActionPacket {
  type: 'ACTION';
  action:
    | 'INTERACT_LOOT'
    | 'OPEN_CONTAINER'
    | 'TAKE_FROM_CONTAINER'
    | 'CLOSE_CONTAINER'
    | 'USE_CONSUMABLE'
    | 'EQUIP_FROM_BACKPACK'
    | 'UNEQUIP_TO_BACKPACK'
    | 'MOVE_TO_CACHE'
    | 'REMOVE_FROM_CACHE'
    | 'DROP_ITEM'
    | 'SWAP_SLOTS'
    | 'MOVE_GRID_ITEM'
    | 'TOGGLE_DOOR'
    | 'USE_TRANSIT';
  targetEntityId?: string; // For INTERACT_LOOT / OPEN_CONTAINER / TAKE_FROM_CONTAINER / TOGGLE_DOOR / USE_TRANSIT
  fromSlot?: number; // Backpack or container slot index
  toSlot?: number; // Destination backpack slot index OR target floor number for USE_TRANSIT
  targetLoadoutSlot?: LoadoutSlotKey; // For EQUIP_FROM_BACKPACK / UNEQUIP_TO_BACKPACK
  consumableKind?: 'MED_STIM' | 'SHIELD_CELL'; // For quick-use hotkeys 3 / 4
  instanceId?: string;
  gridX?: number;
  gridY?: number;
  rotated?: boolean;
}

export interface EntitySnapshot {
  id: string;
  kind:
    | 'PLAYER'
    | 'AI_DRONE'
    | 'AI_TURRET'
    | 'AI_RAIDER'
    | 'AI_CYBORG'
    | 'LOOT'
    | 'LOOT_CONTAINER' // Death Boxes and R&D Vault crates
    | 'DRONE_PET'
    | 'ZONE_EFFECT'; // e.g., Aegis Mist smoke cloud
  x: number;
  z: number;
  floor?: number; // Default 0 (G/F)
  elevationY?: number; // Exact live elevation when climbing stairs or riding an elevator
  vx?: number; // For walk/sprint animation state
  vz?: number;
  yaw: number;
  radius?: number; // Present for ZONE_EFFECT
  effectType?: 'AEGIS_MIST';
  hp?: number;
  maxHp?: number;
  shield?: number;
  maxShield?: number;
  activeWeaponId?: string; // For rendering enemy weapon & muzzle VFX
  channelType?: ChannelType; // For rendering enemy heal/cache animation
  statusEffects?: StatusEffect[]; // For rendering spawn-protect, EMP, optic-reboot VFX
  osActive?: boolean;
  stealthAlpha?: number; // 0.1 for Ghost-Protocol camo, 1.0 normal
  itemId?: string; // Present if kind === 'LOOT'
}

export interface ExtractionZoneState {
  zoneId: string;
  active: boolean;
  closesAtServerTime?: number; // Rotation countdown
  beaconActive: boolean; // True if any Proxy has > 0 progress (visible map-wide)
  maxBeaconProgress: number; // 0..1 highest active progress on pad
}

export interface CombatEventPacket {
  kind: 'TRACER' | 'HIT_CONFIRM' | 'DAMAGE_TAKEN' | 'OS_VFX';
  sourceId: string;
  fromX: number;
  fromZ: number;
  toX?: number;
  toZ?: number;
  weaponId?: string;
  damage?: number;
  isShieldHit?: boolean;
  floor?: number;
}

export interface SoundEventPacket {
  x: number;
  z: number;
  floor?: number;
  type:
    | 'FOOTSTEP'
    | 'GUNSHOT'
    | 'RELOAD'
    | 'OS_PULSE'
    | 'EXTRACT_BEACON'
    | 'VAULT_RESTOCK'
    | 'DOOR_TOGGLE'
    | 'FLOOR_TRANSIT';
  weaponId?: string;
}

/** Transmitted only when the player has a qualifying Optics or Neural OS implant active. */
export interface IntelPingPacket {
  kind: 'ORACLE_OUTLINE' | 'ACOUSTIC_RIPPLE' | 'VAULT_HIGHLIGHT';
  entityId?: string;
  x: number;
  z: number;
  expiresAtServerTime: number;
}

export type ElevatorPhase = 'IDLE_OPEN' | 'CLOSING' | 'MOVING' | 'OPENING';

export interface ElevatorSnapshot {
  id: string;
  currentFloor: number;
  fromFloor: number;
  targetFloor: number;
  y: number; // Live cab deck elevation in meters
  phase: ElevatorPhase;
  doorOpen: number; // 0 (closed) .. 1 (open) at docked floor
  queuedFloor?: number;
}

/** Broadcast at 20Hz per player after server padded visibility culling. */
export interface ServerSnapshotPacket {
  type: 'SNAPSHOT';
  tick: number;
  serverTime: number;
  lastProcessedInputSeq: number;
  sectorTimeRemainingSec: number; // Counts down from 900s (15 min)
  self: {
    x: number;
    z: number;
    floor?: number; // Authoritative active floor (0 = G/F)
    elevationY?: number; // Exact live Y when climbing stairs or riding an elevator
    ridingElevatorId?: string; // Active elevator shaft ID when enclosed in a moving/closing cab
    transitTargetFloor?: number; // Destination floor while riding an elevator or channeling transit
    vx: number; // Authoritative velocity for prediction reconciliation
    vz: number;
    moveSpeedMultiplier: number; // Weapon + Sandevistan + Legs modifier
    dashRemainingMs: number; // Active Kerenzikov / lunge dash state
    hp: number;
    shield: number;
    ammoInMag: number;
    maxAmmoInMag: number;
    activeWeaponSlot: 0 | 1;
    reloading: boolean;
    osCooldownMs: number;
    legsCooldownMs: number;
    channelType: ChannelType;
    channelProgress: number; // 0..1
    extractProgress: number; // 0..1 (per-player; pauses if contested; decays -2s/sec off-pad)
    extractContested: boolean;
    extractThreatAngles: number[]; // Bearings (rad) of non-camo hostile Proxies within 25m
    credits: number;
    statusEffects: StatusEffect[];
  };
  visibleEntities: EntitySnapshot[];
  combatEvents: CombatEventPacket[];
  soundEvents: SoundEventPacket[];
  intelPings: IntelPingPacket[];
  extractionZones: ExtractionZoneState[];
  doorBits?: number[]; // Packed Uint32 open-state bitfield aligned to map.doors
  elevators?: ElevatorSnapshot[]; // Live shared physical elevator cab states
}

/** Sent on raid join and whenever equipped gear, backpack, or neural cache changes. */
export interface InventorySyncPacket {
  type: 'INVENTORY_SYNC';
  loadout: EquippedLoadout;
  backpack: Array<InventoryItemInstance | null>; // Fixed length 8
  neuralCache: InventoryItemInstance | null; // 1 slot, weapons rejected server-side
}

/** Sent when opening or mutating a Death Box or R&D Vault container. */
export interface ContainerSyncPacket {
  type: 'CONTAINER_SYNC';
  containerId: string;
  credits: number;
  items: Array<InventoryItemInstance | null>;
}

/** Raid lifecycle termination / warning events. */
export interface RaidLifecyclePacket {
  type: 'RAID_EVENT';
  event: 'EXTRACT_SUCCESS' | 'PLAYER_DIED' | 'SECTOR_RESET_WARNING' | 'VAULT_RESTOCKED';
  killerName?: string;
  creditsExtracted?: number;
  itemsExtractedCount?: number;
  overflowCount?: number;
  secondsUntilPurge?: number;
}

export type ClientPacket =
  | ClientJoinPacket
  | ClientPongPacket
  | ClientInputPacket
  | ClientActionPacket;

export type ServerPacket =
  | ServerJoinAckPacket
  | ServerPingPacket
  | ServerSnapshotPacket
  | InventorySyncPacket
  | ContainerSyncPacket
  | RaidLifecyclePacket;
