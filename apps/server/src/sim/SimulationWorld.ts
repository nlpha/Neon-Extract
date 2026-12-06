import RAPIER from '@dimforge/rapier2d-compat';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  BASE_PLAYER_HP,
  PLAYER_RADIUS_M,
  SECTOR_CYCLE_SEC,
  SHIELD_REGEN_DELAY_SEC,
  SIM_TICK_MS,
  SPAWN_PROTECT_SEC,
  VAULT_RESTOCK_AT_SEC,
  normalizeGridBackpack,
  type ClientActionPacket,
  type ClientInputPacket,
  type CombatEventPacket,
  type ContainerSyncPacket,
  type EquippedLoadout,
  type InventoryItemInstance,
  type InventorySyncPacket,
  type MapDefinition,
  type MapZone,
  type RaidLifecyclePacket,
  type ServerSnapshotPacket,
  type SoundEventPacket,
} from '@neon-extract/shared';
import { AIDrone, type DroneTargetInfo } from './AIDrone.js';
import { killPlayer, resolveDroneShot } from './CombatSystem.js';
import { stepExtractionPads } from './ExtractionSystem.js';
import {
  buildWeaponRuntime,
  getSubdermalMaxShield,
  handlePlayerAction,
  pruneEmptyDeathBoxes,
  restockVaultContainers,
  spawnInitialVaultContainers,
} from './LootSystem.js';
import { NavGrid } from './NavGrid.js';
import { stepPlayers } from './PlayerTickSystem.js';
import { RewindHistory, type RewindEntityState } from './RewindHistory.js';
import {
  type DiedPlayerPayload,
  type ExtractedPlayerPayload,
  type FloorLoot,
  type LootContainer,
  type PlayerSession,
  type SimState,
  type SimulationStepOutput,
} from './SimTypes.js';
import { buildPlayerSnapshot } from './SnapshotBuilder.js';

export type {
  DiedPlayerPayload,
  ExtractedPlayerPayload,
  PlayerSession,
  SimulationStepOutput,
} from './SimTypes.js';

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
  private disposed = false;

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

  private readonly simState: SimState;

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
    const anchorWaypoints = (map.layout?.objectiveAnchors ?? []).map((a) => ({ x: a.x, z: a.z }));
    this.patrolWaypoints = [
      ...map.lootSpawns.map((l) => ({ x: l.x, z: l.z })),
      ...anchorWaypoints,
      ...this.extractPads.map((e) => ({ x: e.x, z: e.z })),
    ];

    this.simState = {
      map: this.map,
      navGrid: this.navGrid,
      world: this.world,
      players: this.players,
      drones: this.drones,
      loots: this.loots,
      containers: this.containers,
      vaultZones: this.vaultZones,
      droneRespawnQueue: this.droneRespawnQueue,
      rewindHistory: this.rewindHistory,
      getTick: () => this.tick,
      getServerTime: () => this.serverTime,
      nextEntityId: (prefix: string) => `${prefix}_${this.nextEntityCounter++}`,
    };

    this.buildStaticColliders();
    spawnInitialVaultContainers(this.simState);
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

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.players.clear();
    this.drones.clear();
    this.loots.clear();
    this.containers.clear();
    this.world.removeCharacterController(this.charController);
    this.world.free();
  }

  private buildStaticColliders(): void {
    for (const block of this.map.blocks) {
      if (block.coverType === 'DECOR_ONLY') continue;
      const halfW = block.width * 0.5;
      const halfD = block.depth * 0.5;
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(block.x, block.z).setRotation(-block.rotationY)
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

  private spawnInitialDrones(): void {
    const initialCount = 4;
    for (let i = 0; i < initialCount; i++) {
      this.spawnDrone();
    }
  }

  private spawnDrone(): void {
    const id = this.simState.nextEntityId('drone');
    const candidates =
      this.map.lootSpawns.length > 0
        ? this.map.lootSpawns
        : this.patrolWaypoints.length > 0
          ? this.patrolWaypoints
          : [{ x: 0, z: -28 }];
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

    const maxShield = getSubdermalMaxShield(loadout);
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
        buildWeaponRuntime(loadout.weapons[0]),
        buildWeaponRuntime(loadout.weapons[1]),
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
    p.combatLogLingerMs = 10_000;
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
    if (!p || !Number.isFinite(sampleRttMs)) return;
    const clamped = Math.max(0, Math.min(1000, sampleRttMs));
    p.rttMs = p.rttMs * 0.7 + clamped * 0.3;
  }

  public enqueueInput(playerId: string, input: ClientInputPacket): void {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return;
    if (typeof input.seq !== 'number' || !Number.isFinite(input.seq)) return;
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

  public handleAction(playerId: string, packet: ClientActionPacket): void {
    handlePlayerAction(this.simState, playerId, packet);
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
      restockVaultContainers(this.simState);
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
    stepPlayers({
      sim: this.simState,
      spawnZones: this.spawnZones,
      dtSec,
      dtMs,
      moveWithController: (body, collider, dx, dz) =>
        this.moveWithController(body, collider, dx, dz),
      globalCombatEvents,
      globalSoundEvents,
      diedPlayers,
      despawnedPlayerIds,
    });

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
        resolveDroneShot(
          this.simState,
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
        killPlayer(this.simState, p, 'Blackout Surge', diedPlayers);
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
    const { extractionStates, nextBeaconSoundTimerMs } = stepExtractionPads({
      sim: this.simState,
      extractPads: this.extractPads,
      dtSec,
      dtMs,
      extractBeaconSoundTimerMs: this.extractBeaconSoundTimerMs,
      extractedPlayers,
      globalSoundEvents,
    });
    this.extractBeaconSoundTimerMs = nextBeaconSoundTimerMs;

    pruneEmptyDeathBoxes(this.simState);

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
        buildPlayerSnapshot(
          this.simState,
          p,
          globalCombatEvents,
          globalSoundEvents,
          extractionStates,
          this.sectorTimeRemainingSec
        )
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
}
