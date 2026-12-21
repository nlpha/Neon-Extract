import crypto from 'node:crypto';
import RAPIER from '@dimforge/rapier2d-compat';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  BASE_PLAYER_HP,
  COMBAT_LOG_LINGER_SEC,
  DRONE_RADIUS_M,
  PLAYER_RADIUS_M,
  SECTOR_CYCLE_SEC,
  SHIELD_REGEN_DELAY_SEC,
  SIM_TICK_MS,
  SPAWN_PROTECT_SEC,
  VAULT_RESTOCK_AT_SEC,
  buildRapierDoorColliders,
  buildRapierMapColliders,
  circleIntersectsOBB,
  collectMapFloors,
  doorToColliderBlock,
  encodeDoorBits,
  getBlockOBB,
  normalizeGridBackpack,
  type ClientActionPacket,
  type ClientInputPacket,
  type CombatEventPacket,
  type ContainerSyncPacket,
  type EnterableTransitShaft,
  type EquippedLoadout,
  type InventoryItemInstance,
  type InventorySyncPacket,
  type MapDefinition,
  type MapZone,
  type OBB2D,
  type RaidLifecyclePacket,
  type RapierDoorHandle,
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

const FLOOR_TRANSIT_MS = 1200;

interface FloorPhysicsPlane {
  floor: number;
  world: RAPIER.World;
  charController: RAPIER.KinematicCharacterController;
}

let rapierInitialized = false;

export class SimulationWorld {
  public readonly map: MapDefinition;
  public readonly instanceId: string;
  public readonly navGrid: NavGrid;

  private readonly world: RAPIER.World;
  private readonly charController: RAPIER.KinematicCharacterController;
  private readonly floorPlanes = new Map<number, FloorPhysicsPlane>();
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
  private patrolWaypointsByFloor = new Map<number, Array<{ x: number; z: number }>>();

  private nextEntityCounter = 1;
  private droneRespawnQueue: Array<{ respawnAtMs: number }> = [];
  private extractBeaconSoundTimerMs = 0;

  private readonly doorHandles: RapierDoorHandle[];
  private readonly doorObbs: OBB2D[];
  private readonly doorIndexById = new Map<string, number>();
  private doorBits: number[];
  private readonly transitEntries: Array<{ shaft: EnterableTransitShaft; obb: OBB2D }> = [];
  private readonly transitById = new Map<string, { shaft: EnterableTransitShaft; obb: OBB2D }>();
  private readonly pendingActionSounds: SoundEventPacket[] = [];

  private readonly simState: SimState;

  public lastTickMs = 0;
  public avgTickMs = 0;
  public maxTickMs = 0;

  private constructor(map: MapDefinition, instanceId: string) {
    this.map = map;
    this.instanceId = instanceId;
    this.navGrid = new NavGrid(map);

    const floors = collectMapFloors(map);
    for (const fl of floors) {
      const w = new RAPIER.World({ x: 0, y: 0 });
      const cc = w.createCharacterController(0.02);
      buildRapierMapColliders(RAPIER, w, map, fl);
      this.floorPlanes.set(fl, { floor: fl, world: w, charController: cc });
    }
    const plane0 = this.floorPlanes.get(0)!;
    this.world = plane0.world;
    this.charController = plane0.charController;

    this.spawnZones = map.zones.filter((z) => z.type === 'SPAWN_AIRLOCK');
    this.extractPads = map.zones.filter((z) => z.type === 'EXTRACTION_PAD');
    this.vaultZones = map.zones.filter((z) => z.type === 'RD_VAULT');

    const groundWps: Array<{ x: number; z: number }> = [
      ...map.lootSpawns.filter((l) => (l.floor ?? 0) === 0).map((l) => ({ x: l.x, z: l.z })),
      ...(map.layout?.objectiveAnchors ?? []).map((a) => ({ x: a.x, z: a.z })),
      ...this.extractPads.map((e) => ({ x: e.x, z: e.z })),
    ];
    this.patrolWaypointsByFloor.set(0, groundWps.length > 0 ? groundWps : [{ x: 0, z: -28 }]);

    for (const eb of map.enterableBuildings ?? []) {
      for (const fl of eb.floors) {
        if (fl.floor === 0) continue;
        const list = this.patrolWaypointsByFloor.get(fl.floor) ?? [];
        for (const rm of fl.rooms) {
          if (rm.kind === 'ELEVATOR_CAB' || rm.kind === 'STAIR_LANDING') continue;
          list.push({ x: rm.x, z: rm.z });
        }
        if (list.length > 0) this.patrolWaypointsByFloor.set(fl.floor, list);
      }
    }

    const allTransits =
      map.transits ??
      (map.enterableBuildings ?? []).flatMap((eb) => eb.transits ?? []);
    for (const shaft of allTransits) {
      const obb = getBlockOBB({
        id: shaft.id,
        meshId: 'transit',
        x: shaft.x,
        z: shaft.z,
        width: shaft.width,
        depth: shaft.depth,
        visualHeight: 3.8,
        rotationY: shaft.rotationY,
        coverType: 'DECOR_ONLY',
      });
      const entry = { shaft, obb };
      this.transitEntries.push(entry);
      this.transitById.set(shaft.id, entry);
    }

    this.simState = {
      map: this.map,
      navGrid: this.navGrid,
      world: this.world,
      players: this.players,
      drones: this.drones,
      loots: this.loots,
      containers: this.containers,
      vaultZones: this.vaultZones,
      extractPads: this.extractPads,
      droneRespawnQueue: this.droneRespawnQueue,
      rewindHistory: this.rewindHistory,
      getTick: () => this.tick,
      getServerTime: () => this.serverTime,
      getDoorBits: () => this.doorBits,
      toggleDoor: (player, targetDoorId) => this.toggleDoorForPlayer(player, targetDoorId),
      startTransit: (player, targetTransitId, requestedFloor) =>
        this.startTransitForPlayer(player, targetTransitId, requestedFloor),
      completeTransit: (player) => this.completeTransitForPlayer(player),
      isPlayerInsideTransit: (player, transitId) => this.isPlayerInsideTransit(player, transitId),
      removeBodyFromFloor: (body, floor) => this.getPlane(floor).world.removeRigidBody(body),
      nextEntityId: (prefix: string) => `${prefix}_${this.nextEntityCounter++}`,
      moveWithController: (body, collider, dx, dz, floor = 0) =>
        this.moveWithController(body, collider, dx, dz, floor),
    };

    this.doorHandles = buildRapierDoorColliders(
      RAPIER,
      (fl) => this.getPlane(fl).world,
      this.map.doors
    );
    this.doorObbs = (this.map.doors ?? []).map((d) => getBlockOBB(doorToColliderBlock(d)));
    this.doorHandles.forEach((h, idx) => this.doorIndexById.set(h.door.id, idx));
    this.doorBits = encodeDoorBits(this.doorHandles.map((h) => h.isOpen));
    this.stepAllPhysicsWorlds();

    spawnInitialVaultContainers(this.simState);
    this.spawnInitialFloorLoot();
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

  private getPlane(floor: number): FloorPhysicsPlane {
    let plane = this.floorPlanes.get(floor);
    if (!plane) {
      const w = new RAPIER.World({ x: 0, y: 0 });
      const cc = w.createCharacterController(0.02);
      buildRapierMapColliders(RAPIER, w, this.map, floor);
      plane = { floor, world: w, charController: cc };
      this.floorPlanes.set(floor, plane);
    }
    return plane;
  }

  private stepAllPhysicsWorlds(): void {
    for (const plane of this.floorPlanes.values()) {
      plane.world.step();
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.players.clear();
    this.drones.clear();
    this.loots.clear();
    this.containers.clear();
    for (const plane of this.floorPlanes.values()) {
      plane.world.removeCharacterController(plane.charController);
      plane.world.free();
    }
    this.floorPlanes.clear();
  }

  private spawnInitialFloorLoot(): void {
    for (const ls of this.map.lootSpawns) {
      if (Math.random() > 0.65) continue;
      const floor = ls.floor ?? 0;
      const id = this.simState.nextEntityId('loot');
      const roll = Math.random();
      if (roll < 0.25) {
        this.loots.set(id, {
          id,
          item: null,
          credits: ls.tier === 3 ? 280 : ls.tier === 2 ? 160 : 85,
          x: ls.x,
          z: ls.z,
          floor,
        });
      } else {
        const itemId =
          ls.tier >= 3
            ? roll < 0.6
              ? 'prototype_core_shard'
              : 'corp_ledger_shard'
            : ls.tier === 2
              ? roll < 0.55
                ? 'corp_ledger_shard'
                : roll < 0.8
                  ? 'shield_cell'
                  : 'med_stim'
              : roll < 0.5
                ? 'data_shard_encrypted'
                : 'med_stim';
        this.loots.set(id, {
          id,
          item: {
            instanceId: crypto.randomUUID(),
            itemId,
            tier: itemId === 'med_stim' || itemId === 'shield_cell' ? 1 : ls.tier,
            quantity: 1,
            starterBound: false,
          },
          credits: 0,
          x: ls.x,
          z: ls.z,
          floor,
        });
      }
    }
  }

  private spawnInitialDrones(): void {
    const groundCount = 4;
    for (let i = 0; i < groundCount; i++) {
      this.spawnDrone(0);
    }
    // Spawn up to 2 indoor guardian drones on upper/high-altitude floors when available
    const upperFloors = [...this.patrolWaypointsByFloor.keys()].filter(
      (fl) => fl > 0 && (this.patrolWaypointsByFloor.get(fl)?.length ?? 0) >= 2
    );
    upperFloors.sort((a, b) => b - a);
    for (const fl of upperFloors.slice(0, 2)) {
      this.spawnDrone(fl);
    }
  }

  private spawnDrone(targetFloor = 0): void {
    const id = this.simState.nextEntityId('drone');
    const floorLootCands = this.map.lootSpawns.filter((l) => (l.floor ?? 0) === targetFloor);
    const floorWaypoints =
      this.patrolWaypointsByFloor.get(targetFloor) ?? [{ x: 0, z: -28 }];
    const candidates =
      floorLootCands.length > 0 ? floorLootCands : floorWaypoints;
    let chosen = candidates[Math.floor(Math.random() * candidates.length)];

    if (this.players.size > 0) {
      let bestMinDist = -1;
      for (const c of candidates) {
        let minD = Infinity;
        for (const p of this.players.values()) {
          if (!p.alive || p.floor !== targetFloor) continue;
          minD = Math.min(minD, Math.hypot(p.x - c.x, p.z - c.z));
        }
        if (minD > bestMinDist) {
          bestMinDist = minD;
          chosen = c;
        }
      }
    }

    const jitter = targetFloor === 0 ? 1.6 : 0.4;
    const x = chosen.x + (Math.random() - 0.5) * jitter;
    const z = chosen.z + (Math.random() - 0.5) * jitter;
    const plane = this.getPlane(targetFloor);
    const body = plane.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, z)
    );
    const collider = plane.world.createCollider(RAPIER.ColliderDesc.ball(DRONE_RADIUS_M), body);

    const drone = new AIDrone(id, x, z, floorWaypoints, body, collider, targetFloor);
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
        if (!p.alive || p.floor !== 0) continue;
        minD = Math.min(minD, Math.hypot(p.x - sz.x, p.z - sz.z));
      }
      for (const d of this.drones.values()) {
        if (!d.alive || d.floor !== 0) continue;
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
      floor: 0,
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
      pendingTransitId: null,
      pendingTransitFloor: null,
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
      this.getPlane(p.floor).world.removeRigidBody(p.body);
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

  private isPlayerInsideTransit(player: PlayerSession, transitId: string): boolean {
    const entry = this.transitById.get(transitId);
    if (!entry) return false;
    if (!entry.shaft.floors.includes(player.floor)) return false;
    return circleIntersectsOBB(player.x, player.z, 0.35, entry.obb);
  }

  private resolveDefaultTransitDestination(shaft: EnterableTransitShaft, currentFloor: number): number | null {
    const others = shaft.floors.filter((f) => f !== currentFloor);
    if (others.length === 0) return null;
    if (shaft.kind === 'ELEVATOR') {
      const top = Math.max(...shaft.floors);
      return currentFloor !== top ? top : shaft.floors[0];
    }
    return others[0];
  }

  private startTransitForPlayer(
    player: PlayerSession,
    targetTransitId?: string,
    requestedFloor?: number
  ): boolean {
    if (!player.alive || player.channelType !== 'NONE') return false;

    let entry: { shaft: EnterableTransitShaft; obb: OBB2D } | undefined;
    if (targetTransitId) {
      const cand = this.transitById.get(targetTransitId);
      if (
        cand &&
        cand.shaft.floors.includes(player.floor) &&
        circleIntersectsOBB(player.x, player.z, 0.35, cand.obb)
      ) {
        entry = cand;
      }
    } else {
      for (const cand of this.transitEntries) {
        if (!cand.shaft.floors.includes(player.floor)) continue;
        if (circleIntersectsOBB(player.x, player.z, 0.35, cand.obb)) {
          entry = cand;
          break;
        }
      }
    }
    if (!entry) return false;

    const destFloor =
      requestedFloor !== undefined &&
      entry.shaft.floors.includes(requestedFloor) &&
      requestedFloor !== player.floor
        ? requestedFloor
        : this.resolveDefaultTransitDestination(entry.shaft, player.floor);
    if (destFloor === null) return false;

    player.channelType = 'FLOOR_TRANSIT';
    player.channelTotalMs = FLOOR_TRANSIT_MS;
    player.channelRemainingMs = FLOOR_TRANSIT_MS;
    player.pendingTransitId = entry.shaft.id;
    player.pendingTransitFloor = destFloor;
    player.openContainerId = null;

    this.pendingActionSounds.push({
      x: entry.shaft.x,
      z: entry.shaft.z,
      floor: player.floor,
      type: 'FLOOR_TRANSIT',
    });
    return true;
  }

  public setPlayerFloor(player: PlayerSession, nextFloor: number): void {
    if (!player.alive || player.floor === nextFloor) return;
    const oldPlane = this.getPlane(player.floor);
    oldPlane.world.removeRigidBody(player.body);

    const nextPlane = this.getPlane(nextFloor);
    const body = nextPlane.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(player.x, player.z)
    );
    const collider = nextPlane.world.createCollider(
      RAPIER.ColliderDesc.ball(PLAYER_RADIUS_M),
      body
    );
    nextPlane.world.step();

    player.floor = nextFloor;
    player.body = body;
    player.collider = collider;
    player.openContainerId = null;
  }

  private completeTransitForPlayer(player: PlayerSession): void {
    if (!player.alive || !player.pendingTransitId || player.pendingTransitFloor === null) return;
    const entry = this.transitById.get(player.pendingTransitId);
    const destFloor = player.pendingTransitFloor;
    if (!entry || !entry.shaft.floors.includes(destFloor)) return;
    if (!circleIntersectsOBB(player.x, player.z, 0.4, entry.obb)) return;

    this.setPlayerFloor(player, destFloor);
    this.pendingActionSounds.push({
      x: entry.shaft.x,
      z: entry.shaft.z,
      floor: destFloor,
      type: 'FLOOR_TRANSIT',
    });
  }

  private toggleDoorForPlayer(player: PlayerSession, targetDoorId?: string): boolean {
    if (!player.alive || this.doorHandles.length === 0) return false;
    const reachPad = 2.65;

    let chosenIdx = -1;
    if (targetDoorId) {
      const idx = this.doorIndexById.get(targetDoorId);
      if (idx === undefined) return false;
      if (this.doorHandles[idx].door.floor !== player.floor) return false;
      if (!circleIntersectsOBB(player.x, player.z, reachPad, this.doorObbs[idx])) {
        return false;
      }
      chosenIdx = idx;
    } else {
      let bestDist = Infinity;
      for (let i = 0; i < this.doorHandles.length; i++) {
        if (this.doorHandles[i].door.floor !== player.floor) continue;
        if (!circleIntersectsOBB(player.x, player.z, reachPad, this.doorObbs[i])) continue;
        const d = Math.hypot(this.doorHandles[i].door.x - player.x, this.doorHandles[i].door.z - player.z);
        if (d < bestDist) {
          bestDist = d;
          chosenIdx = i;
        }
      }
    }

    if (chosenIdx === -1) return false;
    const handle = this.doorHandles[chosenIdx];
    if (handle.door.lockKind !== 'NONE') return false;

    const nextOpen = !handle.isOpen;
    if (!nextOpen) {
      const doorObb = this.doorObbs[chosenIdx];
      const doorFloor = handle.door.floor;
      for (const p of this.players.values()) {
        if (!p.alive || p.floor !== doorFloor) continue;
        if (circleIntersectsOBB(p.x, p.z, PLAYER_RADIUS_M + 0.08, doorObb)) {
          return false;
        }
      }
      for (const d of this.drones.values()) {
        if (!d.alive || d.floor !== doorFloor) continue;
        if (circleIntersectsOBB(d.x, d.z, DRONE_RADIUS_M + 0.08, doorObb)) {
          return false;
        }
      }
    }

    handle.setOpen(nextOpen);
    this.navGrid.setDoorOpen(handle.door.id, nextOpen);
    this.doorBits = encodeDoorBits(this.doorHandles.map((h) => h.isOpen));
    this.pendingActionSounds.push({
      x: handle.door.x,
      z: handle.door.z,
      floor: handle.door.floor,
      type: 'DOOR_TOGGLE',
    });
    return true;
  }

  private moveWithController(
    body: RAPIER.RigidBody,
    collider: RAPIER.Collider,
    dx: number,
    dz: number,
    floor = 0
  ): { x: number; z: number } {
    if (Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6) {
      const plane = this.getPlane(floor);
      plane.charController.computeColliderMovement(collider, { x: dx, y: dz });
      const corrected = plane.charController.computedMovement();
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
    const globalSoundEvents: SoundEventPacket[] = [...this.pendingActionSounds];
    this.pendingActionSounds.length = 0;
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

    const tickCtx = {
      sim: this.simState,
      dtSec,
      dtMs,
      combatEvents: globalCombatEvents,
      soundEvents: globalSoundEvents,
      diedPlayers,
      extractedPlayers,
      despawnedPlayerIds,
    };

    stepPlayers(tickCtx);

    // 3. Step Rapier worlds for players across all active floors
    this.stepAllPhysicsWorlds();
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
      playerTargets.push({ id: p.id, x: p.x, z: p.z, floor: p.floor, camo: false });
    }

    for (const ev of globalSoundEvents) {
      const evFloor = ev.floor ?? 0;
      if (ev.type === 'GUNSHOT') {
        for (const d of this.drones.values()) {
          if (d.floor === evFloor) d.alertSound(ev.x, ev.z, 22 * 22);
        }
      } else if (ev.type === 'DOOR_TOGGLE') {
        for (const d of this.drones.values()) {
          if (d.floor === evFloor) d.alertSound(ev.x, ev.z, 14 * 14);
        }
      } else if (ev.type === 'FLOOR_TRANSIT') {
        for (const d of this.drones.values()) {
          if (d.floor === evFloor) d.alertSound(ev.x, ev.z, 18 * 18);
        }
      }
    }

    for (const d of this.drones.values()) {
      if (!d.alive) continue;
      const { desiredDx, desiredDz, shot } = d.update(dtSec, this.navGrid, playerTargets);
      const prevX = d.x;
      const prevZ = d.z;
      const nextPos = this.moveWithController(d.body, d.collider, desiredDx, desiredDz, d.floor);
      d.x = nextPos.x;
      d.z = nextPos.z;
      d.vx = (d.x - prevX) / dtSec;
      d.vz = (d.z - prevZ) / dtSec;

      if (shot) {
        resolveDroneShot(
          tickCtx,
          d,
          shot.aimYaw,
          shot.spreadRad,
          shot.damage,
          shot.effRangeM
        );
      }
    }

    this.stepAllPhysicsWorlds();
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
        floor: p.floor,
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
        floor: d.floor,
        radius: d.radius,
        alive: d.alive,
        spawnProtected: false,
      });
    }
    this.rewindHistory.record(this.tick, this.serverTime, rewindEntities);

    // 7. Extraction Pads
    const { extractionStates, nextBeaconSoundTimerMs } = stepExtractionPads(
      tickCtx,
      this.extractBeaconSoundTimerMs
    );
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
