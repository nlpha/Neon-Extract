import crypto from 'node:crypto';
import RAPIER from '@dimforge/rapier2d-compat';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  BASE_PLAYER_HP,
  COMBAT_LOG_LINGER_SEC,
  DOOR_REACH_PAD,
  DRONE_RADIUS_M,
  ElevatorSimulation,
  PLAYER_RADIUS_M,
  SECTOR_CYCLE_SEC,
  SHIELD_REGEN_DELAY_SEC,
  SIM_TICK_MS,
  SPAWN_PROTECT_SEC,
  TRANSIT_OCCUPANCY_PAD,
  VAULT_RESTOCK_AT_SEC,
  buildRapierDoorColliders,
  buildRapierElevatorDoorColliders,
  buildRapierMapColliders,
  collectMapFloors,
  doorToColliderBlock,
  encodeDoorBits,
  evaluateStairwellMotion,
  findElevatorCabAt,
  findElevatorCallZoneAt,
  findNearestInteractableDoor,
  floorToElevationY,
  getBlockOBB,
  isPlayerBlockingDoorClose,
  isPointInsideElevatorCab,
  isPointInsideTransit,
  normalizeGridBackpack,
  resolveTransitDestination,
  type ClientActionPacket,
  type ClientInputPacket,
  type CombatEventPacket,
  type ContainerSyncPacket,
  type ElevatorTransitionCallbacks,
  type EnterableTransitShaft,
  type EquippedLoadout,
  type InventoryItemInstance,
  type InventorySyncPacket,
  type MapDefinition,
  type MapZone,
  type OBB2D,
  type RaidLifecyclePacket,
  type RapierDoorHandle,
  type RapierElevatorDoorHandle,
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
  populateVaultContainers,
  pruneEmptyDeathBoxes,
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
  type TickContext,
} from './SimTypes.js';
import { buildPlayerSnapshot } from './SnapshotBuilder.js';

export type {
  DiedPlayerPayload,
  ExtractedPlayerPayload,
  PlayerSession,
  SimulationStepOutput,
} from './SimTypes.js';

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
  private groundPatrolWaypoints: Array<{ x: number; z: number }> = [];
  private upperFloorPatrolZones: Array<{
    buildingId: string;
    floor: number;
    waypoints: Array<{ x: number; z: number }>;
  }> = [];

  private nextEntityCounter = 1;
  private droneRespawnQueue: Array<{ respawnAtMs: number }> = [];
  private extractBeaconSoundTimerMs = 0;

  private readonly doorHandles: RapierDoorHandle[];
  private readonly doorObbs: OBB2D[];
  private doorBits: number[];
  private readonly transitShafts: EnterableTransitShaft[] = [];
  private readonly transitObbs: OBB2D[] = [];
  private readonly transitById = new Map<string, { shaft: EnterableTransitShaft; obb: OBB2D }>();
  private readonly elevatorSim: ElevatorSimulation;
  private readonly elevatorDoorHandles: RapierElevatorDoorHandle[];
  private readonly elevatorCallbacks: ElevatorTransitionCallbacks;
  private readonly pendingActionSounds: SoundEventPacket[] = [];

  private readonly simState: SimState;

  public lastTickMs = 0;
  public avgTickMs = 0;
  public maxTickMs = 0;

  private constructor(map: MapDefinition, instanceId: string) {
    this.map = map;
    this.instanceId = instanceId;
    this.navGrid = new NavGrid(map);

    for (const fl of collectMapFloors(map)) {
      this.getPlane(fl);
    }

    this.spawnZones = map.zones.filter((z) => z.type === 'SPAWN_AIRLOCK');
    this.extractPads = map.zones.filter((z) => z.type === 'EXTRACTION_PAD');
    this.vaultZones = map.zones.filter((z) => z.type === 'RD_VAULT');

    const groundWps: Array<{ x: number; z: number }> = [
      ...map.lootSpawns.filter((l) => (l.floor ?? 0) === 0).map((l) => ({ x: l.x, z: l.z })),
      ...(map.layout?.objectiveAnchors ?? []).map((a) => ({ x: a.x, z: a.z })),
      ...this.extractPads.map((e) => ({ x: e.x, z: e.z })),
    ];
    this.groundPatrolWaypoints = groundWps.length > 0 ? groundWps : [{ x: 0, z: -28 }];

    for (const eb of map.enterableBuildings ?? []) {
      for (const fl of eb.floors) {
        if (fl.floor === 0) continue;
        const waypoints: Array<{ x: number; z: number }> = [];
        for (const rm of fl.rooms) {
          if (rm.kind === 'ELEVATOR_CAB' || rm.kind === 'STAIR_LANDING') continue;
          waypoints.push({ x: rm.x, z: rm.z });
        }
        if (waypoints.length >= 2) {
          this.upperFloorPatrolZones.push({ buildingId: eb.id, floor: fl.floor, waypoints });
        }
      }
    }
    this.upperFloorPatrolZones.sort((a, b) => b.floor - a.floor);

    const allTransits =
      map.transits ??
      (map.enterableBuildings ?? []).flatMap((eb) => eb.transits ?? []);
    for (const shaft of allTransits) {
      const obb = getBlockOBB(shaft);
      this.transitShafts.push(shaft);
      this.transitObbs.push(obb);
      this.transitById.set(shaft.id, { shaft, obb });
    }

    this.elevatorSim = new ElevatorSimulation(this.transitShafts);
    this.elevatorCallbacks = {
      onDoorsClosing: (shaft, state) => {
        for (const p of this.players.values()) {
          if (!p.alive || p.floor !== state.fromFloor) continue;
          const nudge = this.elevatorSim.resolveDoorwayNudge(shaft.id, p.x, p.z, PLAYER_RADIUS_M);
          if (!nudge) continue;
          if (Math.hypot(nudge.x - p.x, nudge.z - p.z) > 1e-4) {
            p.x = nudge.x;
            p.z = nudge.z;
            p.body.setTranslation({ x: p.x, y: p.z }, true);
          }
          if (nudge.insideCab) {
            p.ridingElevatorId = shaft.id;
            p.openContainerId = null;
          }
        }
        this.syncElevatorDoorColliders();
        this.pendingActionSounds.push({
          x: shaft.x,
          z: shaft.z,
          floor: state.fromFloor,
          type: 'FLOOR_TRANSIT',
        });
      },
      onArrived: (shaft, state) => {
        for (const p of this.players.values()) {
          if (!p.alive || p.ridingElevatorId !== shaft.id) continue;
          this.setPlayerFloor(p, state.targetFloor);
          p.elevationY = state.y;
        }
        this.pendingActionSounds.push({
          x: shaft.x,
          z: shaft.z,
          floor: state.targetFloor,
          type: 'FLOOR_TRANSIT',
        });
      },
      onDoorsOpened: (shaft) => {
        for (const p of this.players.values()) {
          if (p.ridingElevatorId === shaft.id) {
            p.ridingElevatorId = null;
            p.elevationY = floorToElevationY(p.floor);
          }
        }
        this.syncElevatorDoorColliders();
      },
    };

    this.simState = {
      map: this.map,
      navGrid: this.navGrid,
      transitShafts: this.transitShafts,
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
      getElevatorSnapshots: () => this.elevatorSim.getSnapshots(),
      getElevatorState: (shaftId) => this.elevatorSim.getState(shaftId),
      setPlayerFloor: (player, nextFloor) => this.setPlayerFloor(player, nextFloor),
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
    this.elevatorDoorHandles = buildRapierElevatorDoorColliders(
      RAPIER,
      (fl) => this.getPlane(fl).world,
      this.transitShafts
    );
    this.syncElevatorDoorColliders();
    this.doorObbs = (this.map.doors ?? []).map((d) => getBlockOBB(doorToColliderBlock(d)));
    this.doorBits = encodeDoorBits(this.doorHandles.map((h) => h.isOpen));
    this.stepAllPhysicsWorlds();

    populateVaultContainers(this.simState, false);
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
    for (let i = 0; i < 4; i++) {
      this.spawnDrone(0);
    }
    for (const zone of this.upperFloorPatrolZones.slice(0, 2)) {
      this.spawnDrone(zone.floor, zone.waypoints);
    }
  }

  private pickFarthestSpawnCandidate<T extends { x: number; z: number }>(
    candidates: readonly T[],
    floor: number,
    includeDrones: boolean,
    fallback: T
  ): T {
    let chosen = fallback;
    let bestMinDist = -1;
    for (const c of candidates) {
      let minD = Infinity;
      for (const p of this.players.values()) {
        if (!p.alive || p.floor !== floor) continue;
        minD = Math.min(minD, Math.hypot(p.x - c.x, p.z - c.z));
      }
      if (includeDrones) {
        for (const d of this.drones.values()) {
          if (!d.alive || d.floor !== floor) continue;
          minD = Math.min(minD, Math.hypot(d.x - c.x, d.z - c.z));
        }
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        chosen = c;
      }
    }
    return chosen;
  }

  private selectLocalGroundWaypoints(
    originX: number,
    originZ: number,
    maxRadiusM = 140
  ): Array<{ x: number; z: number }> {
    const nearby = this.groundPatrolWaypoints.filter(
      (wp) => Math.hypot(wp.x - originX, wp.z - originZ) <= maxRadiusM
    );
    if (nearby.length >= 3) return nearby;
    return [...this.groundPatrolWaypoints]
      .sort(
        (a, b) =>
          Math.hypot(a.x - originX, a.z - originZ) - Math.hypot(b.x - originX, b.z - originZ)
      )
      .slice(0, Math.min(6, this.groundPatrolWaypoints.length));
  }

  private spawnDrone(
    targetFloor = 0,
    explicitWaypoints?: Array<{ x: number; z: number }>
  ): void {
    const id = this.simState.nextEntityId('drone');
    let candidates: Array<{ x: number; z: number }>;
    if (targetFloor > 0) {
      const zoneWps =
        explicitWaypoints ??
        this.upperFloorPatrolZones.find((z) => z.floor === targetFloor)?.waypoints ??
        [{ x: 0, z: -28 }];
      candidates = zoneWps;
    } else {
      const groundLootCands = this.map.lootSpawns.filter((l) => (l.floor ?? 0) === 0);
      candidates = groundLootCands.length > 0 ? groundLootCands : this.groundPatrolWaypoints;
    }
    const randomCandidate = candidates[Math.floor(Math.random() * candidates.length)];
    const chosen =
      this.players.size > 0
        ? this.pickFarthestSpawnCandidate(candidates, targetFloor, false, randomCandidate)
        : randomCandidate;

    const jitter = targetFloor === 0 ? 1.6 : 0.4;
    const x = chosen.x + (Math.random() - 0.5) * jitter;
    const z = chosen.z + (Math.random() - 0.5) * jitter;
    const patrolWaypoints =
      targetFloor > 0 ? candidates : this.selectLocalGroundWaypoints(x, z);

    const plane = this.getPlane(targetFloor);
    const body = plane.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, z)
    );
    const collider = plane.world.createCollider(RAPIER.ColliderDesc.ball(DRONE_RADIUS_M), body);

    const drone = new AIDrone(id, x, z, patrolWaypoints, body, collider, targetFloor);
    this.drones.set(id, drone);
  }

  public addPlayer(
    playerId: string,
    guestId: string,
    callsign: string,
    loadout: EquippedLoadout,
    backpack: Array<InventoryItemInstance | null>
  ): PlayerSession {
    const bestSpawn = this.pickFarthestSpawnCandidate(
      this.spawnZones,
      0,
      true,
      this.spawnZones[0]
    );

    const x = bestSpawn.x + (Math.random() - 0.5) * (bestSpawn.radius * 0.5);
    const z = bestSpawn.z + (Math.random() - 0.5) * (bestSpawn.radius * 0.5);

    const plane0 = this.getPlane(0);
    const body = plane0.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, z)
    );
    const collider = plane0.world.createCollider(RAPIER.ColliderDesc.ball(PLAYER_RADIUS_M), body);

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
      elevationY: 0,
      ridingElevatorId: null,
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
    return isPointInsideTransit(entry.shaft, player.x, player.z, TRANSIT_OCCUPANCY_PAD, entry.obb);
  }

  private syncElevatorDoorColliders(): void {
    const dirtyFloors = new Set<number>();
    for (let i = 0; i < this.elevatorDoorHandles.length; i++) {
      const h = this.elevatorDoorHandles[i];
      const nextOpen = this.elevatorSim.isDoorOpenOnFloor(h.shaftId, h.floor);
      if (h.isOpen !== nextOpen) {
        h.setOpen(nextOpen);
        this.navGrid.setElevatorDoorOpen(h.shaftId, h.floor, nextOpen);
        dirtyFloors.add(h.floor);
      }
    }
    for (const fl of dirtyFloors) {
      this.getPlane(fl).world.step();
    }
  }

  private startTransitForPlayer(
    player: PlayerSession,
    targetTransitId?: string,
    requestedFloor?: number
  ): boolean {
    if (!player.alive || player.ridingElevatorId) return false;

    // 1. Check if player is standing inside an open elevator cab (dispatch to requested floor)
    let cabShaft: EnterableTransitShaft | null = null;
    if (targetTransitId) {
      const cand = this.transitById.get(targetTransitId)?.shaft;
      if (
        cand &&
        cand.kind === 'ELEVATOR' &&
        cand.floors.includes(player.floor) &&
        isPointInsideElevatorCab(cand, player.x, player.z, -0.15)
      ) {
        cabShaft = cand;
      }
    } else {
      cabShaft = findElevatorCabAt(this.transitShafts, player.x, player.z, player.floor);
    }

    if (cabShaft) {
      const state = this.elevatorSim.getState(cabShaft.id);
      if (!state || state.phase !== 'IDLE_OPEN' || state.currentFloor !== player.floor) {
        return false;
      }
      const destFloor = resolveTransitDestination(cabShaft, player.floor, requestedFloor);
      if (destFloor === null) return false;
      const res = this.elevatorSim.requestFloor(cabShaft.id, destFloor, this.elevatorCallbacks);
      return res === 'STARTED' || res === 'QUEUED';
    }

    // 2. Check if player is standing outside closed elevator doors at the landing call panel
    let callShaft: EnterableTransitShaft | null = null;
    if (targetTransitId) {
      const cand = this.transitById.get(targetTransitId)?.shaft;
      if (cand && cand.kind === 'ELEVATOR' && cand.floors.includes(player.floor)) {
        const g = this.elevatorSim.getDoorGeometry(cand.id);
        if (g && Math.hypot(player.x - g.callZoneX, player.z - g.callZoneZ) <= 2.25) {
          callShaft = cand;
        }
      }
    } else {
      callShaft = findElevatorCallZoneAt(this.transitShafts, player.x, player.z, player.floor, 2.25);
    }

    if (callShaft) {
      const res = this.elevatorSim.requestFloor(callShaft.id, player.floor, this.elevatorCallbacks);
      return res === 'STARTED' || res === 'QUEUED';
    }

    return false;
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
    if (!isPointInsideTransit(entry.shaft, player.x, player.z, 0.4, entry.obb)) return;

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

    const match = findNearestInteractableDoor(this.map, player.x, player.z, player.floor, {
      reachPad: DOOR_REACH_PAD,
      targetDoorId,
      doorObbs: this.doorObbs,
    });
    if (!match) return false;

    const handle = this.doorHandles[match.index];
    if (handle.door.lockKind !== 'NONE') return false;

    const nextOpen = !handle.isOpen;
    if (!nextOpen) {
      const doorObb = this.doorObbs[match.index];
      const doorFloor = handle.door.floor;
      for (const p of this.players.values()) {
        if (!p.alive || p.floor !== doorFloor) continue;
        if (isPlayerBlockingDoorClose(handle.door, p.x, p.z, PLAYER_RADIUS_M, doorObb)) {
          return false;
        }
      }
      for (const d of this.drones.values()) {
        if (!d.alive || d.floor !== doorFloor) continue;
        if (isPlayerBlockingDoorClose(handle.door, d.x, d.z, DRONE_RADIUS_M, doorObb)) {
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

  private broadcastRaidEvent(event: RaidLifecyclePacket): void {
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      p.pendingLifecycleEvents.push(event);
    }
  }

  private updateSectorMilestones(prevSec: number, globalSoundEvents: SoundEventPacket[]): void {
    if (!this.vaultRestocked && this.sectorTimeRemainingSec <= VAULT_RESTOCK_AT_SEC) {
      this.vaultRestocked = true;
      populateVaultContainers(this.simState, true);
      globalSoundEvents.push({ x: 0, z: 0, type: 'VAULT_RESTOCK' });
      this.broadcastRaidEvent({ type: 'RAID_EVENT', event: 'VAULT_RESTOCKED' });
    }

    if (!this.warned60 && prevSec > 60 && this.sectorTimeRemainingSec <= 60) {
      this.warned60 = true;
      this.broadcastRaidEvent({
        type: 'RAID_EVENT',
        event: 'SECTOR_RESET_WARNING',
        secondsUntilPurge: 60,
      });
    }
    if (!this.warned30 && prevSec > 30 && this.sectorTimeRemainingSec <= 30) {
      this.warned30 = true;
      this.broadcastRaidEvent({
        type: 'RAID_EVENT',
        event: 'SECTOR_RESET_WARNING',
        secondsUntilPurge: 30,
      });
    }
  }

  private respawnDronesIfNeeded(): void {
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
  }

  private stepDronesAndAlerts(tickCtx: TickContext, dtSec: number): void {
    const playerTargets: DroneTargetInfo[] = [];
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      playerTargets.push({ id: p.id, x: p.x, z: p.z, floor: p.floor });
    }

    for (const ev of tickCtx.soundEvents) {
      const alertRangeSq =
        ev.type === 'GUNSHOT'
          ? 22 * 22
          : ev.type === 'DOOR_TOGGLE'
            ? 14 * 14
            : ev.type === 'FLOOR_TRANSIT'
              ? 18 * 18
              : 0;
      if (alertRangeSq === 0) continue;
      const evFloor = ev.floor ?? 0;
      for (const d of this.drones.values()) {
        if (d.floor === evFloor) d.alertSound(ev.x, ev.z, alertRangeSq);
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
  }

  private recordRewindFrame(): void {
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

    this.updateSectorMilestones(prevSec, globalSoundEvents);
    this.respawnDronesIfNeeded();

    const tickCtx: TickContext = {
      sim: this.simState,
      dtSec,
      dtMs,
      combatEvents: globalCombatEvents,
      soundEvents: globalSoundEvents,
      diedPlayers,
      extractedPlayers,
      despawnedPlayerIds,
    };

    this.elevatorSim.step(dtSec, this.elevatorCallbacks);
    stepPlayers(tickCtx);

    this.stepAllPhysicsWorlds();
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const tr = p.body.translation();
      p.x = tr.x;
      p.z = tr.y;
      if (p.ridingElevatorId) {
        p.elevationY = this.elevatorSim.getState(p.ridingElevatorId)?.y ?? floorToElevationY(p.floor);
      } else {
        const stairEval = evaluateStairwellMotion(this.transitShafts, p.x, p.z, p.floor);
        if (stairEval) {
          if (stairEval.nextFloor !== p.floor) {
            this.setPlayerFloor(p, stairEval.nextFloor);
          }
          p.elevationY = stairEval.elevationY;
        } else {
          p.elevationY = floorToElevationY(p.floor);
        }
      }
    }

    this.stepDronesAndAlerts(tickCtx, dtSec);

    if (this.sectorTimeRemainingSec <= 0 && !this.expired) {
      this.expired = true;
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        killPlayer(this.simState, p, 'Blackout Surge', diedPlayers);
      }
    }

    this.recordRewindFrame();

    const { extractionStates, nextBeaconSoundTimerMs } = stepExtractionPads(
      tickCtx,
      this.extractBeaconSoundTimerMs
    );
    this.extractBeaconSoundTimerMs = nextBeaconSoundTimerMs;

    pruneEmptyDeathBoxes(this.simState);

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
