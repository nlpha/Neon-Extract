import crypto from 'node:crypto';
import RAPIER from '@dimforge/rapier2d-compat';
import {
  AIRLOCK_CAMP_GRACE_SEC,
  AIRLOCK_CAMP_RADIUS_M,
  AIRLOCK_SPAWN_GRACE_SEC,
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  BASE_PLAYER_HP,
  BASE_PLAYER_SPEED_MPS,
  CLIENT_INTERP_BUFFER_MS,
  COMBAT_LOG_LINGER_SEC,
  DEFAULT_FOV_DEG,
  EXTRACT_DURATION_SEC,
  EXTRACT_OFF_PAD_DECAY_PER_SEC,
  EXTRACT_PROXIMITY_WARN_M,
  FALLOFF_MAX_MULTIPLIER,
  MAX_HITSCAN_REWIND_MS,
  MED_STIM_CHANNEL_SEC,
  MED_STIM_HEAL_HP,
  NEURAL_CACHE_CHANNEL_SEC,
  NEURAL_OS_CHIPS,
  PLAYER_RADIUS_M,
  SECTOR_CYCLE_SEC,
  SERVER_CULL_FOV_DEG,
  SERVER_CULL_RANGE_M,
  SERVER_PROXIMITY_BUBBLE_M,
  SHIELD_CELL_CHANNEL_SEC,
  SHIELD_CELL_RESTORE,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_REGEN_PER_SEC,
  SIM_TICK_MS,
  SPAWN_PROTECT_SEC,
  SUBDERMALS,
  VAULT_RESTOCK_AT_SEC,
  WEAPON_MUZZLE_OFFSET_M,
  castBulletRay,
  clampMoveInput,
  computeFalloffDamage,
  dirToYaw,
  getBlockExtents,
  getItemDef,
  getScaledWeaponStats,
  hasEntityLOS,
  insertIntoGridBackpack,
  isAngleWithinFov,
  isItemValidForSlot,
  isWeaponItem,
  moveItemInGrid,
  normalizeGridBackpack,
  rayIntersectCircle,
  type ChannelType,
  type ClientActionPacket,
  type ClientInputPacket,
  type CombatEventPacket,
  type ContainerSyncPacket,
  type CyberwareSlotKey,
  type EntitySnapshot,
  type EquippedLoadout,
  type ExtractionZoneState,
  type IntelPingPacket,
  type InventoryItemInstance,
  type InventorySyncPacket,
  type LoadoutSlotKey,
  type MapDefinition,
  type MapZone,
  type RaidLifecyclePacket,
  type ServerSnapshotPacket,
  type SoundEventPacket,
  type StatusEffect,
} from '@neon-extract/shared';
import { AIDrone, type DroneTargetInfo } from './AIDrone.js';
import { NavGrid } from './NavGrid.js';
import { RewindHistory, type RewindEntityState } from './RewindHistory.js';

interface WeaponRuntime {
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
  airlockCampMs: number;
  airlockTurretCooldownMs: number;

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

interface FloorLoot {
  id: string;
  item: InventoryItemInstance | null;
  credits: number;
  x: number;
  z: number;
}

interface LootContainer {
  id: string;
  kind: 'VAULT' | 'DEATH_BOX';
  x: number;
  z: number;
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

let rapierInitialized = false;

export class SimulationWorld {
  public readonly map: MapDefinition;
  public readonly instanceId: string;
  public readonly navGrid: NavGrid;

  private readonly world: RAPIER.World;
  private readonly charController: RAPIER.KinematicCharacterController;
  private readonly rewindHistory = new RewindHistory(32);

  public tick = 0;
  public serverTime = Date.now();
  public sectorTimeRemainingSec = SECTOR_CYCLE_SEC;
  public expired = false;

  private vaultRestocked = false;
  private warned60 = false;
  private warned30 = false;

  private players = new Map<string, PlayerSession>();
  private drones = new Map<string, AIDrone>();
  private loots = new Map<string, FloorLoot>();
  private containers = new Map<string, LootContainer>();

  private spawnZones: MapZone[];
  private extractPads: MapZone[];
  private vaultZones: MapZone[];
  private patrolWaypoints: Array<{ x: number; z: number }>;

  private nextEntityCounter = 1;
  private droneRespawnQueue: Array<{ respawnAtMs: number }> = [];
  private extractBeaconSoundTimerMs = 0;

  public lastTickMs = 0;
  public avgTickMs = 0;
  public maxTickMs = 0;

  private constructor(map: MapDefinition, instanceId: string) {
    this.map = map;
    this.instanceId = instanceId;
    this.navGrid = new NavGrid(map);
    this.world = new RAPIER.World({ x: 0, y: 0 });
    this.charController = this.world.createCharacterController(0.02);

    this.spawnZones = map.zones.filter((z) => z.type === 'SPAWN_AIRLOCK');
    this.extractPads = map.zones.filter((z) => z.type === 'EXTRACTION_PAD');
    this.vaultZones = map.zones.filter((z) => z.type === 'RD_VAULT');
    this.patrolWaypoints = [
      ...map.lootSpawns.map((l) => ({ x: l.x, z: l.z })),
      ...this.extractPads.map((e) => ({ x: e.x + 6, z: e.z + 6 })),
    ];

    this.buildStaticColliders();
    this.spawnInitialVaultContainers();
    this.spawnInitialDrones();
  }

  public static async create(
    map: MapDefinition,
    instanceId = 'sector09-1'
  ): Promise<SimulationWorld> {
    if (!rapierInitialized) {
      await RAPIER.init();
      rapierInitialized = true;
    }
    return new SimulationWorld(map, instanceId);
  }

  private buildStaticColliders(): void {
    for (const block of this.map.blocks) {
      if (block.coverType === 'DECOR_ONLY') continue;
      const { halfW, halfD } = getBlockExtents(block);
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(block.x, block.z)
      );
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(halfW, halfD), body);
    }

    const hw = this.map.bounds.width * 0.5;
    const hd = this.map.bounds.depth * 0.5;
    const thick = 2.0;
    const borders: Array<[number, number, number, number]> = [
      [0, -hd - thick, hw + thick * 2, thick],
      [0, hd + thick, hw + thick * 2, thick],
      [-hw - thick, 0, thick, hd + thick * 2],
      [hw + thick, 0, thick, hd + thick * 2],
    ];
    for (const [bx, bz, hx, hz] of borders) {
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(bx, bz));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hz), body);
    }
  }

  private rollVaultLoot(): { credits: number; items: Array<InventoryItemInstance | null> } {
    const valuablePool: Array<{ itemId: string; tier: 1 | 2 | 3 | 4 }> = [
      { itemId: 'corp_ledger_shard', tier: 2 },
      { itemId: 'prototype_core_shard', tier: 3 },
      { itemId: 'blacktech_cipher', tier: 4 },
    ];
    const gearPool: Array<{ itemId: string; tier: 1 | 2 | 3 | 4 }> = [
      { itemId: 'kestrel_ar', tier: 2 },
      { itemId: 'helios_rail', tier: 3 },
      { itemId: 'subdermal_plating', tier: 3 },
      { itemId: 'sandevistan_os', tier: 2 },
      { itemId: 'kerenzikov_thrusters', tier: 2 },
      { itemId: 'smart_link_grip', tier: 2 },
      { itemId: 'wide_angle_lens', tier: 2 },
      { itemId: 'vx9_smg', tier: 4 },
    ];

    const vPick = valuablePool[Math.floor(Math.random() * valuablePool.length)];
    const gPick = gearPool[Math.floor(Math.random() * gearPool.length)];

    return {
      credits: 350 + Math.floor(Math.random() * 250),
      items: [
        {
          instanceId: crypto.randomUUID(),
          itemId: vPick.itemId,
          tier: vPick.tier,
          quantity: 1,
          starterBound: false,
        },
        {
          instanceId: crypto.randomUUID(),
          itemId: gPick.itemId,
          tier: gPick.tier,
          quantity: 1,
          starterBound: false,
        },
        {
          instanceId: crypto.randomUUID(),
          itemId: Math.random() < 0.5 ? 'med_stim' : 'shield_cell',
          tier: 1,
          quantity: 1,
          starterBound: false,
        },
        null,
        null,
        null,
      ],
    };
  }

  private spawnInitialVaultContainers(): void {
    for (const vz of this.vaultZones) {
      const id = `vault_${vz.id}`;
      const rolled = this.rollVaultLoot();
      this.containers.set(id, {
        id,
        kind: 'VAULT',
        x: vz.x,
        z: vz.z,
        credits: rolled.credits,
        items: rolled.items,
        dirtyForViewers: false,
      });
    }
  }

  private restockVaultContainers(): void {
    for (const vz of this.vaultZones) {
      const id = `vault_${vz.id}`;
      const rolled = this.rollVaultLoot();
      this.containers.set(id, {
        id,
        kind: 'VAULT',
        x: vz.x,
        z: vz.z,
        credits: rolled.credits,
        items: rolled.items,
        dirtyForViewers: true,
      });
    }
  }

  private spawnInitialDrones(): void {
    const initialCount = 4;
    for (let i = 0; i < initialCount; i++) {
      this.spawnDrone();
    }
  }

  private spawnDrone(): void {
    const id = `drone_${this.nextEntityCounter++}`;
    const candidates =
      this.map.lootSpawns.length > 0 ? this.map.lootSpawns : [{ x: 0, z: -28, tier: 1 }];
    let chosen = candidates[Math.floor(Math.random() * candidates.length)];

    if (this.players.size > 0) {
      let bestMinDist = -1;
      for (const c of candidates) {
        let minD = Infinity;
        for (const p of this.players.values()) {
          if (!p.alive) continue;
          minD = Math.min(minD, Math.hypot(p.x - c.x, p.z - c.z));
        }
        if (minD > bestMinDist) {
          bestMinDist = minD;
          chosen = c;
        }
      }
    }

    const x = chosen.x + (Math.random() - 0.5) * 2.0;
    const z = chosen.z + (Math.random() - 0.5) * 2.0;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, z)
    );
    const collider = this.world.createCollider(RAPIER.ColliderDesc.ball(0.42), body);

    const drone = new AIDrone(id, x, z, this.patrolWaypoints, body, collider);
    this.drones.set(id, drone);
  }

  private buildWeaponRuntime(item: InventoryItemInstance | null): WeaponRuntime {
    if (!item) {
      return { itemId: '', tier: 1, ammo: 0, maxAmmo: 0 };
    }
    const stats = getScaledWeaponStats(item.itemId, item.tier);
    return {
      itemId: item.itemId,
      tier: item.tier,
      ammo: stats.magSize,
      maxAmmo: stats.magSize,
    };
  }

  private getSubdermalMaxShield(loadout: EquippedLoadout): number {
    const sub = loadout.implants.subdermal;
    if (!sub) return 0;
    const def = SUBDERMALS[sub.itemId] ?? SUBDERMALS.subdermal_plating;
    return def.shieldByTier[sub.tier - 1] ?? 50;
  }

  private getActiveOsId(loadout: EquippedLoadout): 'stock_os' | 'sandevistan_os' | null {
    const neural = loadout.implants.neural;
    if (!neural) return null;
    if (neural.itemId === 'sandevistan_os') return 'sandevistan_os';
    return 'stock_os';
  }

  private getPlayerFovDeg(p: PlayerSession): number {
    let fov = DEFAULT_FOV_DEG;
    if (p.loadout.implants.optics?.itemId === 'wide_angle_lens') {
      fov += 25;
    }
    return fov;
  }

  public addPlayer(
    playerId: string,
    guestId: string,
    callsign: string,
    loadout: EquippedLoadout,
    backpack: Array<InventoryItemInstance | null>
  ): PlayerSession {
    let bestSpawn = this.spawnZones[0];
    let bestMinDist = -1;
    for (const sz of this.spawnZones) {
      let minD = Infinity;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        minD = Math.min(minD, Math.hypot(p.x - sz.x, p.z - sz.z));
      }
      for (const d of this.drones.values()) {
        if (!d.alive) continue;
        minD = Math.min(minD, Math.hypot(d.x - sz.x, d.z - sz.z));
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        bestSpawn = sz;
      }
    }

    const x = bestSpawn.x + (Math.random() - 0.5) * (bestSpawn.radius * 0.5);
    const z = bestSpawn.z + (Math.random() - 0.5) * (bestSpawn.radius * 0.5);

    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, z)
    );
    const collider = this.world.createCollider(RAPIER.ColliderDesc.ball(PLAYER_RADIUS_M), body);

    const maxShield = this.getSubdermalMaxShield(loadout);
    const normalizedBackpack = normalizeGridBackpack(
      backpack,
      BACKPACK_GRID_COLS,
      BACKPACK_GRID_ROWS
    );
    const activeSlot: 0 | 1 = loadout.weapons[0] ? 0 : loadout.weapons[1] ? 1 : 0;

    const session: PlayerSession = {
      id: playerId,
      guestId,
      callsign,
      x,
      z,
      vx: 0,
      vz: 0,
      aimYaw: Math.atan2(-z, -x),
      alive: true,
      hp: BASE_PLAYER_HP,
      maxHp: BASE_PLAYER_HP,
      shield: maxShield,
      maxShield,
      timeSinceDamageMs: SHIELD_REGEN_DELAY_SEC * 1000,
      spawnProtectMs: SPAWN_PROTECT_SEC * 1000,
      spawnedAtServerTime: this.serverTime,
      airlockCampMs: 0,
      airlockTurretCooldownMs: 0,
      loadout: structuredClone(loadout),
      backpack: normalizedBackpack,
      neuralCache: null,
      openContainerId: null,
      activeWeaponSlot: activeSlot,
      weaponRuntimes: [
        this.buildWeaponRuntime(loadout.weapons[0]),
        this.buildWeaponRuntime(loadout.weapons[1]),
      ],
      reloading: false,
      reloadRemainingMs: 0,
      fireCooldownMs: 0,
      osCooldownMs: 0,
      osWindupMs: 0,
      osActiveMs: 0,
      sandevistanMs: 0,
      legsCooldownMs: 0,
      dashRemainingMs: 0,
      dashDirX: 0,
      dashDirZ: 0,
      channelType: 'NONE',
      channelRemainingMs: 0,
      channelTotalMs: 0,
      pendingConsumableId: null,
      pendingCacheItemId: null,
      credits: 0,
      extractProgress: 0,
      extractContested: false,
      extractThreatAngles: [],
      footstepAccumM: 0,
      combatLogLingerMs: null,
      rttMs: 40,
      lastProcessedInputSeq: 0,
      lastQueuedInputSeq: 0,
      inputQueue: [],
      body,
      collider,
      pendingCombatEvents: [],
      pendingIntelPings: [],
      pendingLifecycleEvents: [],
      inventoryDirty: true,
    };

    this.players.set(playerId, session);
    return session;
  }

  public startCombatLogLinger(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return;
    p.combatLogLingerMs = COMBAT_LOG_LINGER_SEC * 1000;
    p.inputQueue.length = 0;
  }

  public resumePlayerSession(playerId: string): PlayerSession | undefined {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return undefined;
    p.combatLogLingerMs = null;
    p.inputQueue.length = 0;
    p.lastProcessedInputSeq = 0;
    p.lastQueuedInputSeq = 0;
    p.inventoryDirty = true;
    return p;
  }

  public findPlayerByGuestId(guestId: string): PlayerSession | undefined {
    for (const p of this.players.values()) {
      if (p.alive && p.guestId === guestId) return p;
    }
    return undefined;
  }

  public removePlayerImmediately(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (p.alive) {
      this.world.removeRigidBody(p.body);
    }
    this.players.delete(playerId);
  }

  public getPlayerCount(): number {
    return this.players.size;
  }

  public getDroneCount(): number {
    return this.drones.size;
  }

  public getPlayer(playerId: string): PlayerSession | undefined {
    return this.players.get(playerId);
  }

  public getInventorySyncForPlayer(p: PlayerSession): InventorySyncPacket {
    return {
      type: 'INVENTORY_SYNC',
      loadout: structuredClone(p.loadout),
      backpack: p.backpack.map((b) => (b ? { ...b } : null)),
      neuralCache: p.neuralCache ? { ...p.neuralCache } : null,
    };
  }

  public getContainerSync(containerId: string): ContainerSyncPacket | null {
    const c = this.containers.get(containerId);
    if (!c) return null;
    return {
      type: 'CONTAINER_SYNC',
      containerId: c.id,
      credits: c.credits,
      items: c.items.map((i) => (i ? { ...i } : null)),
    };
  }

  public forceSectorTimeRemaining(sec: number): void {
    this.sectorTimeRemainingSec = Math.max(0, sec);
  }

  public updatePlayerRtt(playerId: string, sampleRttMs: number): void {
    const p = this.players.get(playerId);
    if (!p) return;
    const clamped = Math.max(0, Math.min(1000, sampleRttMs));
    p.rttMs = p.rttMs * 0.7 + clamped * 0.3;
  }

  public enqueueInput(playerId: string, input: ClientInputPacket): void {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return;
    if (input.seq <= p.lastQueuedInputSeq) return;

    p.lastQueuedInputSeq = input.seq;
    p.inputQueue.push({ ...input });

    while (p.inputQueue.length > 6) {
      const dropped = p.inputQueue.shift()!;
      const next = p.inputQueue[0];
      next.firing = next.firing || dropped.firing;
      next.reloading = next.reloading || dropped.reloading;
      next.useOS = next.useOS || dropped.useOS;
      next.useLegs = next.useLegs || dropped.useLegs;
      next.cancelChannel = next.cancelChannel || dropped.cancelChannel;
    }
  }

  private cancelPlayerChannel(p: PlayerSession): void {
    p.channelType = 'NONE';
    p.channelRemainingMs = 0;
    p.channelTotalMs = 0;
    p.pendingConsumableId = null;
    p.pendingCacheItemId = null;
  }

  private insertItemIntoBackpack(
    backpack: InventoryItemInstance[],
    item: InventoryItemInstance,
    targetPos?: { gridX: number; gridY: number; rotated?: boolean }
  ): boolean {
    return insertIntoGridBackpack(
      backpack,
      BACKPACK_GRID_COLS,
      BACKPACK_GRID_ROWS,
      item,
      targetPos
    );
  }

  private findBackpackIndex(
    backpack: InventoryItemInstance[],
    packet: ClientActionPacket
  ): number {
    if (packet.instanceId) {
      return backpack.findIndex((i) => i.instanceId === packet.instanceId);
    }
    if (
      packet.fromSlot !== undefined &&
      packet.fromSlot >= 0 &&
      packet.fromSlot < backpack.length
    ) {
      return packet.fromSlot;
    }
    return -1;
  }

  private setLoadoutSlot(
    p: PlayerSession,
    slot: LoadoutSlotKey,
    item: InventoryItemInstance | null
  ): void {
    if (slot === 'weapon0') {
      p.loadout.weapons[0] = item;
      p.weaponRuntimes[0] = this.buildWeaponRuntime(item);
      if (p.activeWeaponSlot === 0) {
        p.reloading = false;
        p.reloadRemainingMs = 0;
      }
    } else if (slot === 'weapon1') {
      p.loadout.weapons[1] = item;
      p.weaponRuntimes[1] = this.buildWeaponRuntime(item);
      if (p.activeWeaponSlot === 1) {
        p.reloading = false;
        p.reloadRemainingMs = 0;
      }
    } else {
      p.loadout.implants[slot as CyberwareSlotKey] = item;
      if (slot === 'subdermal') {
        const newMax = this.getSubdermalMaxShield(p.loadout);
        p.maxShield = newMax;
        p.shield = Math.min(p.shield, newMax);
        p.timeSinceDamageMs = 0; // Reset 5s regen delay
      }
    }
    p.inventoryDirty = true;
  }

  private getLoadoutSlot(p: PlayerSession, slot: LoadoutSlotKey): InventoryItemInstance | null {
    if (slot === 'weapon0') return p.loadout.weapons[0];
    if (slot === 'weapon1') return p.loadout.weapons[1];
    return p.loadout.implants[slot as CyberwareSlotKey];
  }

  public handleAction(playerId: string, packet: ClientActionPacket): void {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return;

    switch (packet.action) {
      case 'INTERACT_LOOT': {
        let targetLoot: FloorLoot | null = null;
        let bestDist = 2.8;
        for (const loot of this.loots.values()) {
          const d = Math.hypot(loot.x - p.x, loot.z - p.z);
          if (d <= bestDist && (!packet.targetEntityId || packet.targetEntityId === loot.id)) {
            bestDist = d;
            targetLoot = loot;
          }
        }
        if (targetLoot) {
          if (targetLoot.item) {
            if (!this.insertItemIntoBackpack(p.backpack, { ...targetLoot.item })) {
              return; // Backpack full
            }
            p.inventoryDirty = true;
          }
          p.credits += targetLoot.credits;
          this.loots.delete(targetLoot.id);
        }
        break;
      }

      case 'OPEN_CONTAINER': {
        let target: LootContainer | null = null;
        let bestDist = 3.5;
        for (const c of this.containers.values()) {
          const d = Math.hypot(c.x - p.x, c.z - p.z);
          if (d <= bestDist && (!packet.targetEntityId || packet.targetEntityId === c.id)) {
            bestDist = d;
            target = c;
          }
        }
        if (target) {
          p.openContainerId = target.id;
          target.dirtyForViewers = true;
        }
        break;
      }

      case 'CLOSE_CONTAINER': {
        p.openContainerId = null;
        break;
      }

      case 'TAKE_FROM_CONTAINER': {
        const cid = packet.targetEntityId ?? p.openContainerId;
        if (!cid) return;
        const c = this.containers.get(cid);
        if (!c || Math.hypot(c.x - p.x, c.z - p.z) > 3.5) return;

        if (packet.fromSlot === -1) {
          if (c.credits > 0) {
            p.credits += c.credits;
            c.credits = 0;
            c.dirtyForViewers = true;
          }
          return;
        }

        const idx = packet.fromSlot ?? -1;
        if (idx < 0 || idx >= c.items.length) return;
        const item = c.items[idx];
        if (!item) return;
        const targetPos =
          packet.gridX !== undefined && packet.gridY !== undefined
            ? { gridX: packet.gridX, gridY: packet.gridY, rotated: Boolean(packet.rotated) }
            : undefined;
        if (this.insertItemIntoBackpack(p.backpack, { ...item }, targetPos)) {
          c.items[idx] = null;
          c.dirtyForViewers = true;
          p.inventoryDirty = true;
        }
        break;
      }

      case 'MOVE_GRID_ITEM': {
        if (
          !packet.instanceId ||
          packet.gridX === undefined ||
          packet.gridY === undefined
        ) {
          return;
        }
        if (
          moveItemInGrid(
            p.backpack,
            BACKPACK_GRID_COLS,
            BACKPACK_GRID_ROWS,
            packet.instanceId,
            packet.gridX,
            packet.gridY,
            Boolean(packet.rotated)
          )
        ) {
          p.inventoryDirty = true;
        }
        break;
      }

      case 'USE_CONSUMABLE': {
        if (p.channelType !== 'NONE') return;
        let idx = this.findBackpackIndex(p.backpack, packet);
        if (idx === -1 && packet.consumableKind) {
          const wantedId = packet.consumableKind === 'MED_STIM' ? 'med_stim' : 'shield_cell';
          idx = p.backpack.findIndex((i) => i.itemId === wantedId);
        }
        if (idx === -1) return;
        const item = p.backpack[idx];
        if (item.itemId === 'med_stim') {
          p.channelType = 'MED_STIM';
          p.channelTotalMs = MED_STIM_CHANNEL_SEC * 1000;
          p.channelRemainingMs = p.channelTotalMs;
          p.pendingConsumableId = item.instanceId;
        } else if (item.itemId === 'shield_cell') {
          p.channelType = 'SHIELD_CELL';
          p.channelTotalMs = SHIELD_CELL_CHANNEL_SEC * 1000;
          p.channelRemainingMs = p.channelTotalMs;
          p.pendingConsumableId = item.instanceId;
        }
        break;
      }

      case 'EQUIP_FROM_BACKPACK': {
        const idx = this.findBackpackIndex(p.backpack, packet);
        const target = packet.targetLoadoutSlot;
        if (idx === -1 || !target) return;
        const item = p.backpack[idx];
        if (!isItemValidForSlot(item.itemId, target)) return;

        const prior = this.getLoadoutSlot(p, target);
        p.backpack.splice(idx, 1);
        if (prior) {
          const priorCopy = {
            ...prior,
            gridX: undefined,
            gridY: undefined,
            rotated: undefined,
          };
          if (!this.insertItemIntoBackpack(p.backpack, priorCopy)) {
            // Revert if swapped item cannot fit in remaining grid space
            p.backpack.push(item);
            return;
          }
        }
        this.setLoadoutSlot(p, target, {
          ...item,
          gridX: undefined,
          gridY: undefined,
          rotated: undefined,
        });
        break;
      }

      case 'UNEQUIP_TO_BACKPACK': {
        const target = packet.targetLoadoutSlot;
        if (!target) return;
        const current = this.getLoadoutSlot(p, target);
        if (!current) return;
        const targetPos =
          packet.gridX !== undefined && packet.gridY !== undefined
            ? { gridX: packet.gridX, gridY: packet.gridY, rotated: Boolean(packet.rotated) }
            : undefined;
        if (!this.insertItemIntoBackpack(p.backpack, { ...current }, targetPos)) return;
        this.setLoadoutSlot(p, target, null);
        break;
      }

      case 'MOVE_TO_CACHE': {
        const idx = this.findBackpackIndex(p.backpack, packet);
        if (idx === -1) return;
        const item = p.backpack[idx];
        // Locked anti-cheese rule: weapons cannot be placed in Neural Cache
        if (isWeaponItem(item.itemId)) return;
        if (p.channelType !== 'NONE') return;

        p.channelType = 'NEURAL_CACHE';
        p.channelTotalMs = NEURAL_CACHE_CHANNEL_SEC * 1000;
        p.channelRemainingMs = p.channelTotalMs;
        p.pendingCacheItemId = item.instanceId;
        break;
      }

      case 'REMOVE_FROM_CACHE': {
        if (!p.neuralCache) return;
        const targetPos =
          packet.gridX !== undefined && packet.gridY !== undefined
            ? { gridX: packet.gridX, gridY: packet.gridY, rotated: Boolean(packet.rotated) }
            : undefined;
        if (!this.insertItemIntoBackpack(p.backpack, { ...p.neuralCache }, targetPos)) return;
        p.neuralCache = null;
        p.inventoryDirty = true;
        break;
      }

      case 'DROP_ITEM': {
        const idx = this.findBackpackIndex(p.backpack, packet);
        if (idx === -1) return;
        const [item] = p.backpack.splice(idx, 1);
        p.inventoryDirty = true;
        const lootId = `loot_${this.nextEntityCounter++}`;
        this.loots.set(lootId, {
          id: lootId,
          item: { ...item, gridX: undefined, gridY: undefined, rotated: undefined },
          credits: 0,
          x: p.x + Math.cos(p.aimYaw) * 0.8,
          z: p.z + Math.sin(p.aimYaw) * 0.8,
        });
        break;
      }

      case 'SWAP_SLOTS': {
        break;
      }
    }
  }

  private moveWithController(
    body: RAPIER.RigidBody,
    collider: RAPIER.Collider,
    dx: number,
    dz: number
  ): { x: number; z: number } {
    if (Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6) {
      this.charController.computeColliderMovement(collider, { x: dx, y: dz });
      const corrected = this.charController.computedMovement();
      const cur = body.translation();
      const nx = cur.x + corrected.x;
      const nz = cur.y + corrected.y;
      body.setNextKinematicTranslation({ x: nx, y: nz });
      return { x: nx, z: nz };
    }
    const cur = body.translation();
    return { x: cur.x, z: cur.y };
  }

  private getTargetDroneDensity(): number {
    const humans = this.players.size;
    return Math.max(2, 4 - Math.max(0, humans - 1));
  }

  public stepTick(): SimulationStepOutput {
    const tStart = performance.now();
    this.tick++;
    this.serverTime = Date.now();
    const dtSec = SIM_TICK_MS / 1000;
    const dtMs = SIM_TICK_MS;

    const prevSec = this.sectorTimeRemainingSec;
    this.sectorTimeRemainingSec = Math.max(0, this.sectorTimeRemainingSec - dtSec);

    const globalCombatEvents: CombatEventPacket[] = [];
    const globalSoundEvents: SoundEventPacket[] = [];
    const extractedPlayers: ExtractedPlayerPayload[] = [];
    const diedPlayers: DiedPlayerPayload[] = [];
    const despawnedPlayerIds: string[] = [];

    // 0. Sector lifecycle milestones: 7:30 Vault Restock & Purge Warnings
    if (!this.vaultRestocked && this.sectorTimeRemainingSec <= VAULT_RESTOCK_AT_SEC) {
      this.vaultRestocked = true;
      this.restockVaultContainers();
      globalSoundEvents.push({ x: 0, z: 0, type: 'VAULT_RESTOCK' });
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        p.pendingLifecycleEvents.push({
          type: 'RAID_EVENT',
          event: 'VAULT_RESTOCKED',
        });
      }
    }

    if (!this.warned60 && prevSec > 60 && this.sectorTimeRemainingSec <= 60) {
      this.warned60 = true;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        p.pendingLifecycleEvents.push({
          type: 'RAID_EVENT',
          event: 'SECTOR_RESET_WARNING',
          secondsUntilPurge: 60,
        });
      }
    }
    if (!this.warned30 && prevSec > 30 && this.sectorTimeRemainingSec <= 30) {
      this.warned30 = true;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        p.pendingLifecycleEvents.push({
          type: 'RAID_EVENT',
          event: 'SECTOR_RESET_WARNING',
          secondsUntilPurge: 30,
        });
      }
    }

    // 1. Drone respawn management
    const targetDrones = this.getTargetDroneDensity();
    while (
      this.droneRespawnQueue.length > 0 &&
      this.droneRespawnQueue[0].respawnAtMs <= this.serverTime
    ) {
      this.droneRespawnQueue.shift();
      if (this.drones.size < targetDrones) {
        this.spawnDrone();
      }
    }

    // 2. Process players
    for (const p of this.players.values()) {
      if (!p.alive) continue;

      if (p.combatLogLingerMs !== null) {
        p.combatLogLingerMs -= dtMs;
        if (p.combatLogLingerMs <= 0) {
          p.alive = false;
          this.world.removeRigidBody(p.body);
          despawnedPlayerIds.push(p.id);
          continue;
        }
      }

      if (p.spawnProtectMs > 0) p.spawnProtectMs = Math.max(0, p.spawnProtectMs - dtMs);
      if (p.fireCooldownMs > 0) p.fireCooldownMs = Math.max(0, p.fireCooldownMs - dtMs);
      if (p.osCooldownMs > 0) p.osCooldownMs = Math.max(0, p.osCooldownMs - dtMs);
      if (p.osActiveMs > 0) p.osActiveMs = Math.max(0, p.osActiveMs - dtMs);
      if (p.legsCooldownMs > 0) p.legsCooldownMs = Math.max(0, p.legsCooldownMs - dtMs);
      if (p.dashRemainingMs > 0) p.dashRemainingMs = Math.max(0, p.dashRemainingMs - dtMs);

      if (p.osWindupMs > 0) {
        p.osWindupMs = Math.max(0, p.osWindupMs - dtMs);
        if (p.osWindupMs === 0 && this.getActiveOsId(p.loadout) === 'sandevistan_os') {
          p.sandevistanMs = NEURAL_OS_CHIPS.sandevistan_os.durationSec * 1000;
          p.osActiveMs = p.sandevistanMs;
        }
      }
      if (p.sandevistanMs > 0) p.sandevistanMs = Math.max(0, p.sandevistanMs - dtMs);

      p.timeSinceDamageMs += dtMs;
      if (p.timeSinceDamageMs >= SHIELD_REGEN_DELAY_SEC * 1000 && p.shield < p.maxShield) {
        p.shield = Math.min(p.maxShield, p.shield + SHIELD_REGEN_PER_SEC * dtSec);
      }

      const input = p.inputQueue.shift() ?? null;
      let moveX = 0;
      let moveZ = 0;
      let firing = false;
      let reloading = false;
      let useOS = false;
      let useLegs = false;
      let cancelChannel = false;

      if (input) {
        p.lastProcessedInputSeq = input.seq;
        const clamped = clampMoveInput(input.moveX, input.moveZ);
        moveX = clamped.moveX;
        moveZ = clamped.moveZ;
        if (Number.isFinite(input.aimYaw)) {
          p.aimYaw = input.aimYaw;
        }
        firing = input.firing;
        reloading = input.reloading;
        useOS = input.useOS;
        useLegs = input.useLegs;
        cancelChannel = input.cancelChannel;

        if (input.activeWeaponSlot !== p.activeWeaponSlot) {
          p.activeWeaponSlot = input.activeWeaponSlot;
          p.reloading = false;
          p.reloadRemainingMs = 0;
        }
      }

      if ((cancelChannel || firing) && p.channelType !== 'NONE') {
        this.cancelPlayerChannel(p);
      }

      // Legs Kerenzikov Dash
      if (
        useLegs &&
        p.legsCooldownMs <= 0 &&
        p.loadout.implants.legs?.itemId === 'kerenzikov_thrusters'
      ) {
        p.legsCooldownMs = 6000;
        p.dashRemainingMs = 160;
        const dLen = Math.hypot(moveX, moveZ);
        if (dLen > 0.1) {
          p.dashDirX = moveX / dLen;
          p.dashDirZ = moveZ / dLen;
        } else {
          p.dashDirX = Math.cos(p.aimYaw);
          p.dashDirZ = Math.sin(p.aimYaw);
        }
      }

      // OS activation
      const activeOsId = this.getActiveOsId(p.loadout);
      if (useOS && activeOsId && p.osCooldownMs <= 0) {
        const chip = NEURAL_OS_CHIPS[activeOsId];
        p.osCooldownMs = chip.cooldownSec * 1000;
        globalCombatEvents.push({
          kind: 'OS_VFX',
          sourceId: p.id,
          fromX: p.x,
          fromZ: p.z,
          weaponId: activeOsId,
        });
        globalSoundEvents.push({
          x: p.x,
          z: p.z,
          type: 'OS_PULSE',
          weaponId: activeOsId,
        });

        if (activeOsId === 'stock_os') {
          p.osActiveMs = chip.durationSec * 1000;
          const halfFov = ((this.getPlayerFovDeg(p) * Math.PI) / 180) / 2;
          const expiresAt = this.serverTime + chip.durationSec * 1000;
          for (const other of this.players.values()) {
            if (!other.alive || other.id === p.id) continue;
            if (
              Math.hypot(other.x - p.x, other.z - p.z) <= chip.pulseRangeM &&
              isAngleWithinFov(p.x, p.z, p.aimYaw, halfFov, other.x, other.z) &&
              this.navGrid.hasWallLOS(p.x, p.z, other.x, other.z)
            ) {
              p.pendingIntelPings.push({
                kind: 'ORACLE_OUTLINE',
                entityId: other.id,
                x: other.x,
                z: other.z,
                expiresAtServerTime: expiresAt,
              });
            }
          }
          for (const d of this.drones.values()) {
            if (!d.alive) continue;
            if (
              Math.hypot(d.x - p.x, d.z - p.z) <= chip.pulseRangeM &&
              isAngleWithinFov(p.x, p.z, p.aimYaw, halfFov, d.x, d.z) &&
              this.navGrid.hasWallLOS(p.x, p.z, d.x, d.z)
            ) {
              p.pendingIntelPings.push({
                kind: 'ORACLE_OUTLINE',
                entityId: d.id,
                x: d.x,
                z: d.z,
                expiresAtServerTime: expiresAt,
              });
            }
          }
        } else if (activeOsId === 'sandevistan_os') {
          p.osWindupMs = chip.windupSec * 1000;
        }
      }

      // Movement
      const activeRuntime = p.weaponRuntimes[p.activeWeaponSlot];
      const weaponStats = activeRuntime.itemId
        ? getScaledWeaponStats(activeRuntime.itemId, activeRuntime.tier)
        : null;
      const sandeActive = p.sandevistanMs > 0;
      const baseMult = weaponStats ? weaponStats.def.moveSpeedMult : 1.05;
      const moveMult = baseMult * (sandeActive ? 1.35 : 1.0);
      const speed = BASE_PLAYER_SPEED_MPS * moveMult;

      const stepDx =
        p.dashRemainingMs > 0 ? p.dashDirX * 25.0 * dtSec : moveX * speed * dtSec;
      const stepDz =
        p.dashRemainingMs > 0 ? p.dashDirZ * 25.0 * dtSec : moveZ * speed * dtSec;

      const prevX = p.x;
      const prevZ = p.z;
      const nextPos = this.moveWithController(p.body, p.collider, stepDx, stepDz);
      p.x = nextPos.x;
      p.z = nextPos.z;
      p.vx = (p.x - prevX) / dtSec;
      p.vz = (p.z - prevZ) / dtSec;

      const stepDist = Math.hypot(p.x - prevX, p.z - prevZ);
      p.footstepAccumM += stepDist;
      if (p.footstepAccumM >= 2.1) {
        p.footstepAccumM = 0;
        globalSoundEvents.push({ x: p.x, z: p.z, type: 'FOOTSTEP' });
      }

      // Close container if player walks away
      if (p.openContainerId) {
        const c = this.containers.get(p.openContainerId);
        if (!c || Math.hypot(c.x - p.x, c.z - p.z) > 3.5) {
          p.openContainerId = null;
        }
      }

      // Channel progression (NEURAL_CACHE cancels on movement)
      if (p.channelType === 'NEURAL_CACHE' && stepDist > 0.02) {
        this.cancelPlayerChannel(p);
      }

      if (p.channelType !== 'NONE') {
        p.channelRemainingMs = Math.max(0, p.channelRemainingMs - dtMs);
        if (p.channelRemainingMs === 0) {
          this.completePlayerChannel(p);
        }
      }

      // Anti-airlock camp turret
      const timeSinceSpawnSec = (this.serverTime - p.spawnedAtServerTime) / 1000;
      const nearAirlock = this.spawnZones.some(
        (sz) => Math.hypot(p.x - sz.x, p.z - sz.z) <= AIRLOCK_CAMP_RADIUS_M
      );
      if (timeSinceSpawnSec > AIRLOCK_SPAWN_GRACE_SEC && nearAirlock) {
        p.airlockCampMs += dtMs;
        if (p.airlockCampMs > AIRLOCK_CAMP_GRACE_SEC * 1000) {
          p.airlockTurretCooldownMs -= dtMs;
          if (p.airlockTurretCooldownMs <= 0) {
            p.airlockTurretCooldownMs = 800;
            this.applyDamage('airlock_turret', p.id, 15, p.x, p.z, diedPlayers);
          }
        }
      } else {
        p.airlockCampMs = 0;
      }

      if (!p.alive) continue;

      // Weapon reload & firing
      if (weaponStats && !weaponStats.def.isMelee) {
        const hasSmartGrip = p.loadout.implants.arms?.itemId === 'smart_link_grip';
        if (
          (reloading || (firing && activeRuntime.ammo <= 0)) &&
          !p.reloading &&
          activeRuntime.ammo < activeRuntime.maxAmmo
        ) {
          p.reloading = true;
          const reloadMult = (sandeActive ? 1 / 1.25 : 1.0) * (hasSmartGrip ? 0.8 : 1.0);
          p.reloadRemainingMs = weaponStats.reloadSec * 1000 * reloadMult;
          globalSoundEvents.push({
            x: p.x,
            z: p.z,
            type: 'RELOAD',
            weaponId: weaponStats.def.id,
          });
        }

        if (p.reloading) {
          p.reloadRemainingMs -= dtMs;
          if (p.reloadRemainingMs <= 0) {
            p.reloading = false;
            p.reloadRemainingMs = 0;
            activeRuntime.ammo = activeRuntime.maxAmmo;
          }
        }

        if (firing && !p.reloading && p.fireCooldownMs <= 0 && activeRuntime.ammo > 0) {
          p.spawnProtectMs = 0;
          activeRuntime.ammo--;
          const fireRateMult = sandeActive ? 1.15 : 1.0;
          p.fireCooldownMs = 1000 / (weaponStats.def.fireRateRps * fireRateMult);

          const spreadMult = hasSmartGrip ? 0.75 : 1.0;
          const renderedTick = input ? input.renderedSnapshotTick : this.tick;
          this.resolvePlayerShot(
            p,
            renderedTick,
            weaponStats.def.id,
            weaponStats.damage,
            weaponStats.def.effRangeM,
            weaponStats.def.spreadRad * spreadMult,
            weaponStats.def.pellets,
            globalCombatEvents,
            globalSoundEvents,
            diedPlayers
          );
        }
      } else if (weaponStats && weaponStats.def.isMelee && firing && p.fireCooldownMs <= 0) {
        p.spawnProtectMs = 0;
        p.fireCooldownMs = 1000 / weaponStats.def.fireRateRps;
        this.resolveMeleeSlash(
          p,
          weaponStats.damage,
          weaponStats.def.effRangeM,
          globalCombatEvents,
          diedPlayers
        );
      }
    }

    // 3. Step Rapier world for players
    this.world.step();
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const tr = p.body.translation();
      p.x = tr.x;
      p.z = tr.y;
    }

    // 4. Update AI Drones
    const playerTargets: DroneTargetInfo[] = [];
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      playerTargets.push({ id: p.id, x: p.x, z: p.z, camo: false });
    }

    for (const ev of globalSoundEvents) {
      if (ev.type === 'GUNSHOT') {
        for (const d of this.drones.values()) {
          d.alertSound(ev.x, ev.z, 22 * 22);
        }
      }
    }

    for (const d of this.drones.values()) {
      if (!d.alive) continue;
      const { desiredDx, desiredDz, shot } = d.update(dtSec, this.navGrid, playerTargets);
      const prevX = d.x;
      const prevZ = d.z;
      const nextPos = this.moveWithController(d.body, d.collider, desiredDx, desiredDz);
      d.x = nextPos.x;
      d.z = nextPos.z;
      d.vx = (d.x - prevX) / dtSec;
      d.vz = (d.z - prevZ) / dtSec;

      if (shot) {
        this.resolveDroneShot(
          d,
          shot.aimYaw,
          shot.spreadRad,
          shot.damage,
          shot.effRangeM,
          globalCombatEvents,
          globalSoundEvents,
          diedPlayers
        );
      }
    }

    this.world.step();
    for (const d of this.drones.values()) {
      if (!d.alive) continue;
      const tr = d.body.translation();
      d.x = tr.x;
      d.z = tr.y;
    }

    // 5. Blackout Surge purge at sectorTimeRemainingSec === 0
    if (this.sectorTimeRemainingSec <= 0 && !this.expired) {
      this.expired = true;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        this.killPlayer(p, 'Blackout Surge', diedPlayers);
      }
    }

    // 6. Record RewindHistory frame
    const rewindEntities: RewindEntityState[] = [];
    for (const p of this.players.values()) {
      rewindEntities.push({
        id: p.id,
        kind: 'PLAYER',
        x: p.x,
        z: p.z,
        radius: PLAYER_RADIUS_M,
        alive: p.alive,
        spawnProtected: p.spawnProtectMs > 0,
      });
    }
    for (const d of this.drones.values()) {
      rewindEntities.push({
        id: d.id,
        kind: 'AI_DRONE',
        x: d.x,
        z: d.z,
        radius: d.radius,
        alive: d.alive,
        spawnProtected: false,
      });
    }
    this.rewindHistory.record(this.tick, this.serverTime, rewindEntities);

    // 7. Extraction Pads
    const extractionStates: ExtractionZoneState[] = [];
    let anyBeaconActive = false;

    for (const pad of this.extractPads) {
      const playersOnPad: PlayerSession[] = [];
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        if (Math.hypot(p.x - pad.x, p.z - pad.z) <= pad.radius) {
          playersOnPad.push(p);
        }
      }

      const contested = playersOnPad.length >= 2;
      for (const p of playersOnPad) {
        p.extractContested = contested;
        if (!contested) {
          p.extractProgress = Math.min(1, p.extractProgress + dtSec / EXTRACT_DURATION_SEC);
        }
        const threatAngles: number[] = [];
        for (const other of this.players.values()) {
          if (!other.alive || other.id === p.id) continue;
          const d = Math.hypot(other.x - p.x, other.z - p.z);
          if (d <= EXTRACT_PROXIMITY_WARN_M) {
            threatAngles.push(dirToYaw(other.x - p.x, other.z - p.z));
          }
        }
        p.extractThreatAngles = threatAngles;
      }
    }

    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const onAnyPad = this.extractPads.some(
        (pad) => Math.hypot(p.x - pad.x, p.z - pad.z) <= pad.radius
      );
      if (!onAnyPad) {
        p.extractContested = false;
        p.extractThreatAngles = [];
        if (p.extractProgress > 0) {
          p.extractProgress = Math.max(
            0,
            p.extractProgress - (EXTRACT_OFF_PAD_DECAY_PER_SEC / EXTRACT_DURATION_SEC) * dtSec
          );
        }
      }

      if (p.extractProgress >= 1.0) {
        p.alive = false;
        this.world.removeRigidBody(p.body);
        extractedPlayers.push({
          playerId: p.id,
          guestId: p.guestId,
          credits: p.credits,
          loadout: structuredClone(p.loadout),
          backpack: p.backpack.map((b) => ({ ...b })),
          neuralCache: p.neuralCache ? { ...p.neuralCache } : null,
        });
      }
    }

    for (const pad of this.extractPads) {
      let maxProg = 0;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        if (p.extractProgress > 0 && Math.hypot(p.x - pad.x, p.z - pad.z) <= pad.radius + 10) {
          maxProg = Math.max(maxProg, p.extractProgress);
        }
      }
      const beaconActive = maxProg > 0;
      if (beaconActive) anyBeaconActive = true;
      extractionStates.push({
        zoneId: pad.id,
        active: true,
        beaconActive,
        maxBeaconProgress: maxProg,
      });
    }

    if (anyBeaconActive) {
      this.extractBeaconSoundTimerMs -= dtMs;
      if (this.extractBeaconSoundTimerMs <= 0) {
        this.extractBeaconSoundTimerMs = 2000;
        const pad = this.extractPads[0];
        if (pad) {
          globalSoundEvents.push({ x: pad.x, z: pad.z, type: 'EXTRACT_BEACON' });
          const nearby = Array.from(this.drones.values())
            .filter((d) => d.alive && d.state !== 'COMBAT')
            .map((d) => ({ d, distSq: (d.x - pad.x) ** 2 + (d.z - pad.z) ** 2 }))
            .filter((entry) => entry.distSq <= 28 * 28)
            .sort((a, b) => a.distSq - b.distSq)
            .slice(0, 2);
          for (const entry of nearby) {
            entry.d.alertSound(pad.x, pad.z, 28 * 28);
          }
        }
      }
    } else {
      this.extractBeaconSoundTimerMs = 0;
    }

    // 8. Build outputs
    const snapshots = new Map<string, ServerSnapshotPacket>();
    const inventorySyncs = new Map<string, InventorySyncPacket>();
    const containerSyncs = new Map<string, ContainerSyncPacket>();
    const lifecycleEvents = new Map<string, RaidLifecyclePacket[]>();

    for (const p of this.players.values()) {
      if (p.pendingLifecycleEvents.length > 0) {
        lifecycleEvents.set(p.id, [...p.pendingLifecycleEvents]);
        p.pendingLifecycleEvents.length = 0;
      }
      if (!p.alive) continue;

      if (p.inventoryDirty) {
        p.inventoryDirty = false;
        inventorySyncs.set(p.id, this.getInventorySyncForPlayer(p));
      }

      if (p.openContainerId) {
        const cont = this.containers.get(p.openContainerId);
        if (cont && cont.dirtyForViewers) {
          const sync = this.getContainerSync(cont.id);
          if (sync) containerSyncs.set(p.id, sync);
        }
      }

      snapshots.set(
        p.id,
        this.buildPlayerSnapshot(p, globalCombatEvents, globalSoundEvents, extractionStates)
      );
    }

    for (const cont of this.containers.values()) {
      cont.dirtyForViewers = false;
    }

    // Remove dead, extracted, and combat-log-despawned players
    for (const ep of extractedPlayers) {
      this.players.delete(ep.playerId);
    }
    for (const dp of diedPlayers) {
      this.players.delete(dp.playerId);
    }
    for (const id of despawnedPlayerIds) {
      this.players.delete(id);
    }

    const elapsedMs = performance.now() - tStart;
    this.lastTickMs = elapsedMs;
    this.avgTickMs = this.tick === 1 ? elapsedMs : this.avgTickMs * 0.9 + elapsedMs * 0.1;
    this.maxTickMs = Math.max(this.maxTickMs, elapsedMs);

    return {
      snapshots,
      inventorySyncs,
      containerSyncs,
      lifecycleEvents,
      extractedPlayers,
      diedPlayers,
      despawnedPlayerIds,
    };
  }

  private completePlayerChannel(p: PlayerSession): void {
    const type = p.channelType;
    if (type === 'MED_STIM' && p.pendingConsumableId !== null) {
      const idx = p.backpack.findIndex((i) => i.instanceId === p.pendingConsumableId);
      const item = idx !== -1 ? p.backpack[idx] : undefined;
      if (item && item.itemId === 'med_stim') {
        p.hp = Math.min(p.maxHp, p.hp + MED_STIM_HEAL_HP);
        item.quantity--;
        if (item.quantity <= 0) p.backpack.splice(idx, 1);
        p.inventoryDirty = true;
      }
    } else if (type === 'SHIELD_CELL' && p.pendingConsumableId !== null) {
      const idx = p.backpack.findIndex((i) => i.instanceId === p.pendingConsumableId);
      const item = idx !== -1 ? p.backpack[idx] : undefined;
      if (item && item.itemId === 'shield_cell') {
        p.shield = Math.min(p.maxShield, p.shield + SHIELD_CELL_RESTORE);
        item.quantity--;
        if (item.quantity <= 0) p.backpack.splice(idx, 1);
        p.inventoryDirty = true;
      }
    } else if (type === 'NEURAL_CACHE' && p.pendingCacheItemId !== null) {
      const idx = p.backpack.findIndex((i) => i.instanceId === p.pendingCacheItemId);
      const item = idx !== -1 ? p.backpack[idx] : undefined;
      if (item && !isWeaponItem(item.itemId)) {
        const prev = p.neuralCache;
        p.backpack.splice(idx, 1);
        p.neuralCache = { ...item, gridX: undefined, gridY: undefined, rotated: undefined };
        if (prev) {
          if (!this.insertItemIntoBackpack(p.backpack, { ...prev })) {
            // Put swapped-out cache item on floor if grid full
            const lootId = `loot_${this.nextEntityCounter++}`;
            this.loots.set(lootId, {
              id: lootId,
              item: { ...prev },
              credits: 0,
              x: p.x,
              z: p.z,
            });
          }
        }
        p.inventoryDirty = true;
      }
    }
    this.cancelPlayerChannel(p);
  }

  private resolveMeleeSlash(
    shooter: PlayerSession,
    damage: number,
    rangeM: number,
    globalCombatEvents: CombatEventPacket[],
    diedPlayers: DiedPlayerPayload[]
  ): void {
    const fx = Math.cos(shooter.aimYaw);
    const fz = Math.sin(shooter.aimYaw);
    globalCombatEvents.push({
      kind: 'TRACER',
      sourceId: shooter.id,
      fromX: shooter.x,
      fromZ: shooter.z,
      toX: shooter.x + fx * rangeM,
      toZ: shooter.z + fz * rangeM,
      weaponId: 'mono_blade',
    });

    const halfCone = (55 * Math.PI) / 180;
    let bestId: string | null = null;
    let bestDist = rangeM + 0.4;
    let hitX = shooter.x + fx * rangeM;
    let hitZ = shooter.z + fz * rangeM;

    for (const other of this.players.values()) {
      if (!other.alive || other.id === shooter.id || other.spawnProtectMs > 0) continue;
      const d = Math.hypot(other.x - shooter.x, other.z - shooter.z);
      if (
        d <= bestDist &&
        isAngleWithinFov(shooter.x, shooter.z, shooter.aimYaw, halfCone, other.x, other.z) &&
        this.navGrid.hasWallLOS(shooter.x, shooter.z, other.x, other.z)
      ) {
        bestDist = d;
        bestId = other.id;
        hitX = other.x;
        hitZ = other.z;
      }
    }

    for (const drone of this.drones.values()) {
      if (!drone.alive) continue;
      const d = Math.hypot(drone.x - shooter.x, drone.z - shooter.z);
      if (
        d <= bestDist &&
        isAngleWithinFov(shooter.x, shooter.z, shooter.aimYaw, halfCone, drone.x, drone.z) &&
        this.navGrid.hasWallLOS(shooter.x, shooter.z, drone.x, drone.z)
      ) {
        bestDist = d;
        bestId = drone.id;
        hitX = drone.x;
        hitZ = drone.z;
      }
    }

    if (bestId) {
      this.applyDamage(shooter.id, bestId, damage, hitX, hitZ, diedPlayers);
    }
  }

  private resolvePlayerShot(
    shooter: PlayerSession,
    renderedTick: number,
    weaponId: string,
    damage: number,
    effRangeM: number,
    spreadRad: number,
    pellets: number,
    globalCombatEvents: CombatEventPacket[],
    globalSoundEvents: SoundEventPacket[],
    diedPlayers: DiedPlayerPayload[]
  ): void {
    const maxAllowedRewindMs = Math.min(
      MAX_HITSCAN_REWIND_MS,
      shooter.rttMs * 0.5 + CLIENT_INTERP_BUFFER_MS + 60
    );
    const rawRewindMs = Math.max(0, (this.tick - renderedTick) * SIM_TICK_MS);
    const clampedRewindMs = Math.min(rawRewindMs, maxAllowedRewindMs);
    const sampleTick = Math.max(1, this.tick - clampedRewindMs / SIM_TICK_MS);
    const rewound = this.rewindHistory.sampleAtTick(sampleTick);

    const baseDx = Math.cos(shooter.aimYaw);
    const baseDz = Math.sin(shooter.aimYaw);

    const muzzleBlock = castBulletRay(
      shooter.x,
      shooter.z,
      baseDx,
      baseDz,
      WEAPON_MUZZLE_OFFSET_M,
      this.navGrid.allSolidAABBs
    );
    const startX = muzzleBlock
      ? muzzleBlock.x - baseDx * 0.05
      : shooter.x + baseDx * WEAPON_MUZZLE_OFFSET_M;
    const startZ = muzzleBlock
      ? muzzleBlock.z - baseDz * 0.05
      : shooter.z + baseDz * WEAPON_MUZZLE_OFFSET_M;

    const maxRange = effRangeM * FALLOFF_MAX_MULTIPLIER;

    globalSoundEvents.push({
      x: shooter.x,
      z: shooter.z,
      type: 'GUNSHOT',
      weaponId,
    });

    for (let i = 0; i < pellets; i++) {
      const yaw = shooter.aimYaw + (Math.random() - 0.5) * 2 * spreadRad;
      const dx = Math.cos(yaw);
      const dz = Math.sin(yaw);

      const coverHit = castBulletRay(startX, startZ, dx, dz, maxRange, this.navGrid.allSolidAABBs);
      let bestDist = coverHit ? coverHit.dist : maxRange;
      let hitTarget: RewindEntityState | null = null;

      for (const candidate of rewound.values()) {
        if (!candidate.alive || candidate.id === shooter.id || candidate.spawnProtected) {
          continue;
        }
        const hitDist = rayIntersectCircle(
          startX,
          startZ,
          dx,
          dz,
          bestDist,
          candidate.x,
          candidate.z,
          candidate.radius
        );
        if (hitDist !== null && hitDist < bestDist) {
          bestDist = hitDist;
          hitTarget = candidate;
        }
      }

      const endX = startX + dx * bestDist;
      const endZ = startZ + dz * bestDist;

      globalCombatEvents.push({
        kind: 'TRACER',
        sourceId: shooter.id,
        fromX: startX,
        fromZ: startZ,
        toX: endX,
        toZ: endZ,
        weaponId,
      });

      if (hitTarget) {
        const finalDmg = computeFalloffDamage(damage, bestDist, effRangeM);
        if (finalDmg > 0) {
          this.applyDamage(shooter.id, hitTarget.id, finalDmg, endX, endZ, diedPlayers);
        }
      }
    }
  }

  private resolveDroneShot(
    drone: AIDrone,
    aimYaw: number,
    spreadRad: number,
    damage: number,
    effRangeM: number,
    globalCombatEvents: CombatEventPacket[],
    globalSoundEvents: SoundEventPacket[],
    diedPlayers: DiedPlayerPayload[]
  ): void {
    const yaw = aimYaw + (Math.random() - 0.5) * 2 * spreadRad;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const startX = drone.x + dx * 0.45;
    const startZ = drone.z + dz * 0.45;
    const maxRange = effRangeM * FALLOFF_MAX_MULTIPLIER;

    const coverHit = castBulletRay(startX, startZ, dx, dz, maxRange, this.navGrid.allSolidAABBs);
    let bestDist = coverHit ? coverHit.dist : maxRange;
    let hitPlayer: PlayerSession | null = null;

    for (const p of this.players.values()) {
      if (!p.alive || p.spawnProtectMs > 0) continue;
      const d = rayIntersectCircle(startX, startZ, dx, dz, bestDist, p.x, p.z, PLAYER_RADIUS_M);
      if (d !== null && d < bestDist) {
        bestDist = d;
        hitPlayer = p;
      }
    }

    const endX = startX + dx * bestDist;
    const endZ = startZ + dz * bestDist;

    globalSoundEvents.push({
      x: drone.x,
      z: drone.z,
      type: 'GUNSHOT',
      weaponId: 'drone_pulse',
    });

    globalCombatEvents.push({
      kind: 'TRACER',
      sourceId: drone.id,
      fromX: startX,
      fromZ: startZ,
      toX: endX,
      toZ: endZ,
      weaponId: 'drone_pulse',
    });

    if (hitPlayer) {
      const dmg = computeFalloffDamage(damage, bestDist, effRangeM);
      if (dmg > 0) {
        this.applyDamage(drone.id, hitPlayer.id, dmg, endX, endZ, diedPlayers);
      }
    }
  }

  private killPlayer(
    victim: PlayerSession,
    killerName: string,
    diedPlayers: DiedPlayerPayload[]
  ): void {
    if (!victim.alive) return;
    victim.alive = false;
    this.world.removeRigidBody(victim.body);

    // Spawn Death Box holding all equipped gear, backpack items & credits (never Neural Cache)
    const droppedItems: Array<InventoryItemInstance | null> = [];
    for (const w of victim.loadout.weapons) {
      if (w) droppedItems.push({ ...w });
    }
    for (const imp of Object.values(victim.loadout.implants)) {
      if (imp) droppedItems.push({ ...imp });
    }
    for (const b of victim.backpack) {
      if (b) droppedItems.push({ ...b });
    }

    if (droppedItems.length > 0 || victim.credits > 0) {
      const boxId = `deathbox_${this.nextEntityCounter++}`;
      this.containers.set(boxId, {
        id: boxId,
        kind: 'DEATH_BOX',
        x: victim.x,
        z: victim.z,
        credits: victim.credits,
        items: droppedItems,
        dirtyForViewers: false,
      });
    }

    victim.pendingLifecycleEvents.push({
      type: 'RAID_EVENT',
      event: 'PLAYER_DIED',
      killerName,
    });

    diedPlayers.push({
      playerId: victim.id,
      guestId: victim.guestId,
      killerName,
      neuralCache: victim.neuralCache ? { ...victim.neuralCache } : null,
      wasDisconnected: victim.combatLogLingerMs !== null,
    });
  }

  private applyDamage(
    attackerId: string,
    victimId: string,
    amount: number,
    hitX: number,
    hitZ: number,
    diedPlayers: DiedPlayerPayload[]
  ): void {
    const attackerPlayer = this.players.get(attackerId);
    const victimPlayer = this.players.get(victimId);
    if (victimPlayer && victimPlayer.alive) {
      // Taking damage cancels NEURAL_CACHE channel
      if (victimPlayer.channelType === 'NEURAL_CACHE') {
        this.cancelPlayerChannel(victimPlayer);
      }

      let remaining = amount;
      let isShieldHit = false;
      if (victimPlayer.shield > 0) {
        isShieldHit = true;
        const absorbed = Math.min(victimPlayer.shield, remaining);
        victimPlayer.shield -= absorbed;
        remaining -= absorbed;
      }
      if (remaining > 0) {
        victimPlayer.hp = Math.max(0, victimPlayer.hp - remaining);
      }
      victimPlayer.timeSinceDamageMs = 0;

      if (attackerPlayer) {
        attackerPlayer.pendingCombatEvents.push({
          kind: 'HIT_CONFIRM',
          sourceId: attackerId,
          fromX: hitX,
          fromZ: hitZ,
          damage: amount,
          isShieldHit,
        });
      }
      victimPlayer.pendingCombatEvents.push({
        kind: 'DAMAGE_TAKEN',
        sourceId: attackerId,
        fromX: hitX,
        fromZ: hitZ,
        damage: amount,
        isShieldHit,
      });

      if (victimPlayer.hp <= 0) {
        const killerName = attackerPlayer
          ? attackerPlayer.callsign
          : attackerId === 'airlock_turret'
            ? 'Perimeter Anti-Camp Turret'
            : 'Corp Security Drone';
        this.killPlayer(victimPlayer, killerName, diedPlayers);
      }
      return;
    }

    const victimDrone = this.drones.get(victimId);
    if (victimDrone && victimDrone.alive) {
      let remaining = amount;
      let isShieldHit = false;
      if (victimDrone.shield > 0) {
        isShieldHit = true;
        const absorbed = Math.min(victimDrone.shield, remaining);
        victimDrone.shield -= absorbed;
        remaining -= absorbed;
      }
      if (remaining > 0) {
        victimDrone.hp = Math.max(0, victimDrone.hp - remaining);
      }
      victimDrone.timeSinceDamageSec = 0;

      if (attackerPlayer) {
        victimDrone.alertSound(attackerPlayer.x, attackerPlayer.z, 100 * 100);
        attackerPlayer.pendingCombatEvents.push({
          kind: 'HIT_CONFIRM',
          sourceId: attackerId,
          fromX: hitX,
          fromZ: hitZ,
          damage: amount,
          isShieldHit,
        });
      }

      if (victimDrone.hp <= 0) {
        victimDrone.alive = false;
        this.world.removeRigidBody(victimDrone.body);
        this.drones.delete(victimDrone.id);

        const droneItems: Array<InventoryItemInstance | null> = [
          {
            instanceId: crypto.randomUUID(),
            itemId: 'data_shard_encrypted',
            tier: 1,
            quantity: 1,
            starterBound: false,
          },
        ];
        if (Math.random() < 0.35) {
          droneItems.push({
            instanceId: crypto.randomUUID(),
            itemId: Math.random() < 0.5 ? 'med_stim' : 'shield_cell',
            tier: 1,
            quantity: 1,
            starterBound: false,
          });
        }
        const boxId = `dronebox_${this.nextEntityCounter++}`;
        this.containers.set(boxId, {
          id: boxId,
          kind: 'DEATH_BOX',
          x: victimDrone.x,
          z: victimDrone.z,
          credits: 120,
          items: droneItems,
          dirtyForViewers: false,
        });

        this.droneRespawnQueue.push({ respawnAtMs: this.serverTime + 30000 });
      }
    }
  }

  private isEntityWithinPaddedCull(p: PlayerSession, ex: number, ez: number): boolean {
    const dist = Math.hypot(ex - p.x, ez - p.z);
    const hasWide = p.loadout.implants.optics?.itemId === 'wide_angle_lens';
    const cullRange = SERVER_CULL_RANGE_M;
    const cullFovDeg = SERVER_CULL_FOV_DEG + (hasWide ? 25 : 0);

    if (dist > cullRange) return false;
    if (!hasEntityLOS(p.x, p.z, ex, ez, 0.55, this.navGrid.fullWallAABBs)) return false;
    if (dist <= SERVER_PROXIMITY_BUBBLE_M) return true;
    const halfCullFov = ((cullFovDeg * Math.PI) / 180) / 2;
    return isAngleWithinFov(p.x, p.z, p.aimYaw, halfCullFov, ex, ez);
  }

  private buildPlayerSnapshot(
    p: PlayerSession,
    globalCombatEvents: CombatEventPacket[],
    globalSoundEvents: SoundEventPacket[],
    extractionStates: ExtractionZoneState[]
  ): ServerSnapshotPacket {
    const visibleEntities: EntitySnapshot[] = [];

    for (const other of this.players.values()) {
      if (!other.alive || other.id === p.id) continue;
      if (!this.isEntityWithinPaddedCull(p, other.x, other.z)) continue;
      const statuses: StatusEffect[] = [];
      if (other.spawnProtectMs > 0) statuses.push('SPAWN_PROTECT');
      if (other.sandevistanMs > 0) statuses.push('SANDEVISTAN');
      visibleEntities.push({
        id: other.id,
        kind: 'PLAYER',
        x: other.x,
        z: other.z,
        vx: other.vx,
        vz: other.vz,
        yaw: other.aimYaw,
        hp: other.hp,
        maxHp: other.maxHp,
        shield: other.shield,
        maxShield: other.maxShield,
        activeWeaponId: other.weaponRuntimes[other.activeWeaponSlot].itemId,
        channelType: other.channelType,
        statusEffects: statuses,
        osActive: other.osActiveMs > 0,
        stealthAlpha: 1.0,
      });
    }

    for (const d of this.drones.values()) {
      if (!d.alive) continue;
      if (!this.isEntityWithinPaddedCull(p, d.x, d.z)) continue;
      visibleEntities.push({
        id: d.id,
        kind: 'AI_DRONE',
        x: d.x,
        z: d.z,
        vx: d.vx,
        vz: d.vz,
        yaw: d.yaw,
        hp: d.hp,
        maxHp: d.maxHp,
        shield: d.shield,
        maxShield: d.maxShield,
      });
    }

    for (const loot of this.loots.values()) {
      if (!this.isEntityWithinPaddedCull(p, loot.x, loot.z)) continue;
      visibleEntities.push({
        id: loot.id,
        kind: 'LOOT',
        x: loot.x,
        z: loot.z,
        yaw: 0,
        itemId: loot.item?.itemId ?? 'cred_stick',
      });
    }

    for (const cont of this.containers.values()) {
      if (!this.isEntityWithinPaddedCull(p, cont.x, cont.z)) continue;
      visibleEntities.push({
        id: cont.id,
        kind: 'LOOT_CONTAINER',
        x: cont.x,
        z: cont.z,
        yaw: 0,
        itemId: cont.kind,
      });
    }

    const combatEvents: CombatEventPacket[] = [...p.pendingCombatEvents];
    p.pendingCombatEvents.length = 0;

    for (const ev of globalCombatEvents) {
      const nearOrigin = Math.hypot(ev.fromX - p.x, ev.fromZ - p.z) <= SERVER_CULL_RANGE_M;
      const nearEnd =
        ev.toX !== undefined &&
        ev.toZ !== undefined &&
        Math.hypot(ev.toX - p.x, ev.toZ - p.z) <= SERVER_CULL_RANGE_M;
      if (nearOrigin || nearEnd) {
        combatEvents.push(ev);
      }
    }

    const soundEvents: SoundEventPacket[] = [];
    for (const sev of globalSoundEvents) {
      const d = Math.hypot(sev.x - p.x, sev.z - p.z);
      let radius = 24;
      if (sev.type === 'FOOTSTEP') radius = 14;
      else if (sev.type === 'RELOAD') radius = 12;
      else if (sev.type === 'OS_PULSE') radius = 22;
      else if (sev.type === 'GUNSHOT') radius = 42;
      else if (sev.type === 'EXTRACT_BEACON' || sev.type === 'VAULT_RESTOCK') radius = Infinity;
      if (d <= radius) {
        soundEvents.push(sev);
      }
    }

    const intelPings = p.pendingIntelPings.filter((ip) => ip.expiresAtServerTime > this.serverTime);
    p.pendingIntelPings = intelPings;

    const selfStatuses: StatusEffect[] = [];
    if (p.spawnProtectMs > 0) selfStatuses.push('SPAWN_PROTECT');
    if (p.sandevistanMs > 0) selfStatuses.push('SANDEVISTAN');

    const activeRuntime = p.weaponRuntimes[p.activeWeaponSlot];
    const weaponStats = activeRuntime.itemId
      ? getScaledWeaponStats(activeRuntime.itemId, activeRuntime.tier)
      : null;
    const baseMult = weaponStats ? weaponStats.def.moveSpeedMult : 1.05;
    const moveSpeedMultiplier = baseMult * (p.sandevistanMs > 0 ? 1.35 : 1.0);

    const channelProgress =
      p.channelType === 'NONE' || p.channelTotalMs <= 0
        ? 0
        : Math.max(0, Math.min(1, 1 - p.channelRemainingMs / p.channelTotalMs));

    return {
      type: 'SNAPSHOT',
      tick: this.tick,
      serverTime: this.serverTime,
      lastProcessedInputSeq: p.lastProcessedInputSeq,
      sectorTimeRemainingSec: this.sectorTimeRemainingSec,
      self: {
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        moveSpeedMultiplier,
        dashRemainingMs: p.dashRemainingMs,
        hp: p.hp,
        shield: p.shield,
        ammoInMag: activeRuntime.ammo,
        maxAmmoInMag: activeRuntime.maxAmmo,
        activeWeaponSlot: p.activeWeaponSlot,
        reloading: p.reloading,
        osCooldownMs: p.osCooldownMs,
        legsCooldownMs: p.legsCooldownMs,
        channelType: p.channelType,
        channelProgress,
        extractProgress: p.extractProgress,
        extractContested: p.extractContested,
        extractThreatAngles: p.extractThreatAngles,
        credits: p.credits,
        statusEffects: selfStatuses,
      },
      visibleEntities,
      combatEvents,
      soundEvents,
      intelPings,
      extractionZones: extractionStates,
    };
  }
}
