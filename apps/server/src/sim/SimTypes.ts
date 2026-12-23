import type RAPIER from '@dimforge/rapier2d-compat';
import type {
  ChannelType,
  ClientInputPacket,
  CombatEventPacket,
  ContainerSyncPacket,
  ElevatorSnapshot,
  EnterableTransitShaft,
  EquippedLoadout,
  IntelPingPacket,
  InventoryItemInstance,
  InventorySyncPacket,
  MapDefinition,
  MapZone,
  RaidLifecyclePacket,
  ServerSnapshotPacket,
  SoundEventPacket,
} from '@neon-extract/shared';
import type { AIDrone } from './AIDrone.js';
import type { NavGrid } from './NavGrid.js';
import type { RewindHistory } from './RewindHistory.js';

export interface WeaponRuntime {
  itemId: string;
  tier: 1 | 2 | 3 | 4;
  ammo: number;
  maxAmmo: number;
}

export interface PlayerSession {
  id: string;
  guestId: string;
  callsign: string;
  x: number;
  z: number;
  floor: number;
  elevationY: number;
  ridingElevatorId: string | null;
  vx: number;
  vz: number;
  aimYaw: number;
  alive: boolean;

  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  timeSinceDamageMs: number;
  spawnProtectMs: number;
  spawnedAtServerTime: number;

  loadout: EquippedLoadout;
  backpack: InventoryItemInstance[];
  neuralCache: InventoryItemInstance | null;
  openContainerId: string | null;

  activeWeaponSlot: 0 | 1;
  weaponRuntimes: [WeaponRuntime, WeaponRuntime];
  reloading: boolean;
  reloadRemainingMs: number;
  fireCooldownMs: number;

  osCooldownMs: number;
  osWindupMs: number;
  osActiveMs: number;
  sandevistanMs: number;

  legsCooldownMs: number;
  dashRemainingMs: number;
  dashDirX: number;
  dashDirZ: number;

  channelType: ChannelType;
  channelRemainingMs: number;
  channelTotalMs: number;
  pendingConsumableId: string | null;
  pendingCacheItemId: string | null;
  pendingTransitId: string | null;
  pendingTransitFloor: number | null;

  credits: number;
  extractProgress: number;
  extractContested: boolean;
  extractThreatAngles: number[];
  footstepAccumM: number;

  combatLogLingerMs: number | null;
  rttMs: number;
  lastProcessedInputSeq: number;
  lastQueuedInputSeq: number;
  inputQueue: ClientInputPacket[];

  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;

  pendingCombatEvents: CombatEventPacket[];
  pendingIntelPings: IntelPingPacket[];
  pendingLifecycleEvents: RaidLifecyclePacket[];
  inventoryDirty: boolean;
}

export interface FloorLoot {
  id: string;
  item: InventoryItemInstance | null;
  credits: number;
  x: number;
  z: number;
  floor: number;
}

export interface LootContainer {
  id: string;
  kind: 'VAULT' | 'DEATH_BOX';
  x: number;
  z: number;
  floor: number;
  credits: number;
  items: Array<InventoryItemInstance | null>;
  dirtyForViewers: boolean;
}

export interface ExtractedPlayerPayload {
  playerId: string;
  guestId: string;
  credits: number;
  loadout: EquippedLoadout;
  backpack: InventoryItemInstance[];
  neuralCache: InventoryItemInstance | null;
}

export interface DiedPlayerPayload {
  playerId: string;
  guestId: string;
  killerName: string;
  neuralCache: InventoryItemInstance | null;
  wasDisconnected: boolean;
}

export interface SimulationStepOutput {
  snapshots: Map<string, ServerSnapshotPacket>;
  inventorySyncs: Map<string, InventorySyncPacket>;
  containerSyncs: Map<string, ContainerSyncPacket>;
  lifecycleEvents: Map<string, RaidLifecyclePacket[]>;
  extractedPlayers: ExtractedPlayerPayload[];
  diedPlayers: DiedPlayerPayload[];
  despawnedPlayerIds: string[];
}

export interface SimState {
  readonly map: MapDefinition;
  readonly navGrid: NavGrid;
  readonly transitShafts: readonly EnterableTransitShaft[];
  readonly players: Map<string, PlayerSession>;
  readonly drones: Map<string, AIDrone>;
  readonly loots: Map<string, FloorLoot>;
  readonly containers: Map<string, LootContainer>;
  readonly vaultZones: MapZone[];
  readonly extractPads: MapZone[];
  readonly droneRespawnQueue: Array<{ respawnAtMs: number }>;
  readonly rewindHistory: RewindHistory;
  getTick(): number;
  getServerTime(): number;
  getDoorBits(): number[];
  getElevatorSnapshots(): ElevatorSnapshot[];
  getElevatorState(shaftId: string): ElevatorSnapshot | null;
  setPlayerFloor(player: PlayerSession, nextFloor: number): void;
  toggleDoor(player: PlayerSession, targetDoorId?: string): boolean;
  startTransit(player: PlayerSession, targetTransitId?: string, requestedFloor?: number): boolean;
  completeTransit(player: PlayerSession): void;
  isPlayerInsideTransit(player: PlayerSession, transitId: string): boolean;
  removeBodyFromFloor(body: RAPIER.RigidBody, floor: number): void;
  nextEntityId(prefix: string): string;
  moveWithController(
    body: RAPIER.RigidBody,
    collider: RAPIER.Collider,
    dx: number,
    dz: number,
    floor?: number
  ): { x: number; z: number };
}

export interface TickContext {
  readonly sim: SimState;
  readonly dtSec: number;
  readonly dtMs: number;
  readonly combatEvents: CombatEventPacket[];
  readonly soundEvents: SoundEventPacket[];
  readonly diedPlayers: DiedPlayerPayload[];
  readonly extractedPlayers: ExtractedPlayerPayload[];
  readonly despawnedPlayerIds: string[];
}
