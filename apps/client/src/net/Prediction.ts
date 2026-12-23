import RAPIER from '@dimforge/rapier2d-compat';
import {
  BASE_PLAYER_SPEED_MPS,
  DOOR_REACH_PAD,
  PLAYER_RADIUS_M,
  SIM_TICK_MS,
  TRANSIT_OCCUPANCY_PAD,
  buildRapierDoorColliders,
  buildRapierElevatorDoorColliders,
  buildRapierMapColliders,
  clampMoveInput,
  collectMapFloors,
  decodeDoorBits,
  doorToColliderBlock,
  evaluateStairwellMotion,
  findNearestInteractableDoor,
  findTransitAtPoint,
  floorToElevationY,
  getBlockOBB,
  isPlayerBlockingDoorClose,
  type ElevatorSnapshot,
  type EnterableTransitShaft,
  type MapDefinition,
  type MapDoor,
  type OBB2D,
  type RapierDoorHandle,
  type RapierElevatorDoorHandle,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';

interface PendingInput {
  seq: number;
  moveX: number;
  moveZ: number;
  moveSpeedMultiplier: number;
}

interface ClientFloorPlane {
  floor: number;
  world: RAPIER.World;
  charController: RAPIER.KinematicCharacterController;
}

export class PredictionEngine {
  private readonly map: MapDefinition;
  private readonly floorPlanes = new Map<number, ClientFloorPlane>();
  private currentFloor = 0;
  private currentElevationY = 0;
  private playerBody: RAPIER.RigidBody;
  private playerCollider: RAPIER.Collider;
  private readonly doors: readonly MapDoor[];
  private readonly doorHandles: RapierDoorHandle[];
  private readonly doorObbs: OBB2D[];
  private readonly doorOpenStates: boolean[];
  private readonly elevatorDoorHandles: RapierElevatorDoorHandle[];
  private readonly transitShafts: EnterableTransitShaft[];
  private readonly transitObbs: OBB2D[];

  private prevPos = { x: 0, z: 0 };
  private currPos = { x: 0, z: 0 };
  private visualOffsetX = 0;
  private visualOffsetZ = 0;
  private accumulatorMs = 0;

  private pendingInputs: PendingInput[] = [];
  private currentMoveSpeedMult = 1.0;

  private constructor(map: MapDefinition) {
    this.map = map;
    for (const fl of collectMapFloors(map)) {
      const world = new RAPIER.World({ x: 0, y: 0 });
      const charController = world.createCharacterController(0.02);
      buildRapierMapColliders(RAPIER, world, map, fl);
      this.floorPlanes.set(fl, { floor: fl, world, charController });
    }

    this.doors = map.doors ?? [];
    this.doorHandles = buildRapierDoorColliders(
      RAPIER,
      (fl) => this.getPlane(fl).world,
      this.doors
    );
    this.doorObbs = this.doors.map((d) => getBlockOBB(doorToColliderBlock(d)));
    this.doorOpenStates = this.doorHandles.map((h) => h.isOpen);

    const allTransits =
      map.transits ?? (map.enterableBuildings ?? []).flatMap((eb) => eb.transits ?? []);
    this.transitShafts = allTransits;
    this.transitObbs = allTransits.map((shaft) => getBlockOBB(shaft));
    this.elevatorDoorHandles = buildRapierElevatorDoorColliders(
      RAPIER,
      (fl) => this.getPlane(fl).world,
      this.transitShafts
    );

    const plane0 = this.getPlane(0);
    this.playerBody = plane0.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0)
    );
    this.playerCollider = plane0.world.createCollider(
      RAPIER.ColliderDesc.ball(PLAYER_RADIUS_M),
      this.playerBody
    );
    for (const p of this.floorPlanes.values()) p.world.step();
  }

  private getPlane(floor: number): ClientFloorPlane {
    let plane = this.floorPlanes.get(floor);
    if (!plane) {
      const world = new RAPIER.World({ x: 0, y: 0 });
      const charController = world.createCharacterController(0.02);
      buildRapierMapColliders(RAPIER, world, this.map, floor);
      plane = { floor, world, charController };
      this.floorPlanes.set(floor, plane);
    }
    return plane;
  }

  public getFloor(): number {
    return this.currentFloor;
  }

  public getElevationY(): number {
    return this.currentElevationY;
  }

  public getTransits(): readonly EnterableTransitShaft[] {
    return this.transitShafts;
  }

  public setLocalPosition(x: number, z: number): void {
    this.playerBody.setTranslation({ x, y: z }, true);
    this.getPlane(this.currentFloor).world.step();
    this.prevPos = { x, z };
    this.currPos = { x, z };
    this.visualOffsetX = 0;
    this.visualOffsetZ = 0;
  }

  public switchFloorSeamless(nextFloor: number, x?: number, z?: number): void {
    const nx = x ?? this.currPos.x;
    const nz = z ?? this.currPos.z;
    if (this.currentFloor === nextFloor) return;
    const oldPlane = this.getPlane(this.currentFloor);
    oldPlane.world.removeRigidBody(this.playerBody);

    const newPlane = this.getPlane(nextFloor);
    this.playerBody = newPlane.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(nx, nz)
    );
    this.playerCollider = newPlane.world.createCollider(
      RAPIER.ColliderDesc.ball(PLAYER_RADIUS_M),
      this.playerBody
    );
    newPlane.world.step();
    this.currentFloor = nextFloor;
  }

  public syncElevators(elevators: readonly ElevatorSnapshot[]): void {
    const dirtyFloors = new Set<number>();
    for (let i = 0; i < this.elevatorDoorHandles.length; i++) {
      const h = this.elevatorDoorHandles[i];
      const snap = elevators.find((e) => e.id === h.shaftId);
      if (!snap) continue;
      const nextOpen = snap.phase === 'IDLE_OPEN' && snap.currentFloor === h.floor;
      if (h.isOpen !== nextOpen) {
        h.setOpen(nextOpen);
        dirtyFloors.add(h.floor);
      }
    }
    for (const fl of dirtyFloors) {
      this.getPlane(fl).world.step();
    }
  }

  public setFloor(nextFloor: number, x?: number, z?: number): void {
    const nx = x ?? this.currPos.x;
    const nz = z ?? this.currPos.z;
    if (this.currentFloor !== nextFloor) {
      const oldPlane = this.getPlane(this.currentFloor);
      oldPlane.world.removeRigidBody(this.playerBody);

      const newPlane = this.getPlane(nextFloor);
      this.playerBody = newPlane.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(nx, nz)
      );
      this.playerCollider = newPlane.world.createCollider(
        RAPIER.ColliderDesc.ball(PLAYER_RADIUS_M),
        this.playerBody
      );
      newPlane.world.step();
      this.currentFloor = nextFloor;
    } else {
      this.playerBody.setTranslation({ x: nx, y: nz }, true);
      this.getPlane(this.currentFloor).world.step();
    }
    this.currentElevationY = floorToElevationY(nextFloor);
    this.prevPos = { x: nx, z: nz };
    this.currPos = { x: nx, z: nz };
    this.visualOffsetX = 0;
    this.visualOffsetZ = 0;
    this.pendingInputs = [];
  }

  public getDoorStates(): readonly boolean[] {
    return this.doorOpenStates;
  }

  public syncDoorStates(openStates: readonly boolean[]): boolean {
    const dirtyFloors = new Set<number>();
    const len = Math.min(this.doorHandles.length, openStates.length);
    for (let i = 0; i < len; i++) {
      const next = openStates[i];
      if (this.doorOpenStates[i] !== next) {
        this.doorOpenStates[i] = next;
        this.doorHandles[i].setOpen(next);
        dirtyFloors.add(this.doors[i].floor);
      }
    }
    for (const fl of dirtyFloors) {
      this.getPlane(fl).world.step();
    }
    return dirtyFloors.size > 0;
  }

  public findNearestInteractableDoor(px: number, pz: number, reachPad = DOOR_REACH_PAD): MapDoor | null {
    return (
      findNearestInteractableDoor(this.map, px, pz, this.currentFloor, {
        reachPad,
        doorObbs: this.doorObbs,
      })?.door ?? null
    );
  }

  public findActiveTransitAt(
    px: number,
    pz: number,
    pad = TRANSIT_OCCUPANCY_PAD
  ): EnterableTransitShaft | null {
    return findTransitAtPoint(
      { transits: this.transitShafts },
      px,
      pz,
      this.currentFloor,
      pad,
      this.transitObbs
    );
  }

  public toggleLocalDoor(doorId: string): MapDoor | null {
    const idx = this.doors.findIndex((d) => d.id === doorId);
    if (idx === -1) return null;
    const door = this.doors[idx];
    if (door.floor !== this.currentFloor || door.lockKind !== 'NONE') return null;
    const nextOpen = !this.doorOpenStates[idx];
    if (!nextOpen) {
      const pos = this.getInterpolatedPosition();
      if (isPlayerBlockingDoorClose(door, pos.x, pos.z, PLAYER_RADIUS_M, this.doorObbs[idx])) {
        return null;
      }
    }
    this.doorOpenStates[idx] = nextOpen;
    this.doorHandles[idx].setOpen(nextOpen);
    this.getPlane(this.currentFloor).world.step();
    return door;
  }

  public static async create(map: MapDefinition): Promise<PredictionEngine> {
    await RAPIER.init();
    return new PredictionEngine(map);
  }

  public resetPosition(x: number, z: number, floor = 0): void {
    this.setFloor(floor, x, z);
    this.accumulatorMs = 0;
  }

  private stepBodyOnce(moveX: number, moveZ: number, speedMult: number): { x: number; z: number } {
    const dtSec = SIM_TICK_MS / 1000;
    const clamped = clampMoveInput(moveX, moveZ);
    const speed = BASE_PLAYER_SPEED_MPS * speedMult;
    const dx = clamped.moveX * speed * dtSec;
    const dz = clamped.moveZ * speed * dtSec;
    const plane = this.getPlane(this.currentFloor);

    if (Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6) {
      plane.charController.computeColliderMovement(this.playerCollider, { x: dx, y: dz });
      const corr = plane.charController.computedMovement();
      const tr = this.playerBody.translation();
      const nx = tr.x + corr.x;
      const nz = tr.y + corr.y;
      this.playerBody.setNextKinematicTranslation({ x: nx, y: nz });
      plane.world.step();
    }
    const after = this.playerBody.translation();
    const stairEval = evaluateStairwellMotion(
      this.transitShafts,
      after.x,
      after.y,
      this.currentFloor
    );
    if (stairEval) {
      if (stairEval.nextFloor !== this.currentFloor) {
        this.switchFloorSeamless(stairEval.nextFloor, after.x, after.y);
      }
      this.currentElevationY = stairEval.elevationY;
    } else {
      this.currentElevationY = floorToElevationY(this.currentFloor);
    }
    return { x: after.x, z: after.y };
  }

  public advanceFrame(
    dtMs: number,
    moveX: number,
    moveZ: number,
    onFixedTick: (moveX: number, moveZ: number) => number
  ): void {
    const decay = Math.exp(-18 * (dtMs / 1000));
    this.visualOffsetX *= decay;
    this.visualOffsetZ *= decay;
    if (Math.hypot(this.visualOffsetX, this.visualOffsetZ) < 1e-4) {
      this.visualOffsetX = 0;
      this.visualOffsetZ = 0;
    }

    this.accumulatorMs = Math.min(this.accumulatorMs + dtMs, SIM_TICK_MS * 4);
    while (this.accumulatorMs >= SIM_TICK_MS) {
      this.accumulatorMs -= SIM_TICK_MS;
      this.prevPos = { ...this.currPos };
      const seq = onFixedTick(moveX, moveZ);
      this.currPos = this.stepBodyOnce(moveX, moveZ, this.currentMoveSpeedMult);
      this.pendingInputs.push({
        seq,
        moveX,
        moveZ,
        moveSpeedMultiplier: this.currentMoveSpeedMult,
      });
      if (this.pendingInputs.length > 40) {
        this.pendingInputs.shift();
      }
    }
  }

  public reconcile(snapshot: ServerSnapshotPacket): void {
    if (snapshot.doorBits && this.doors.length > 0) {
      this.syncDoorStates(decodeDoorBits(snapshot.doorBits, this.doors));
    }
    if (snapshot.elevators && snapshot.elevators.length > 0) {
      this.syncElevators(snapshot.elevators);
    }
    const srvFloor = snapshot.self.floor ?? 0;
    if (srvFloor !== this.currentFloor) {
      this.setFloor(srvFloor, snapshot.self.x, snapshot.self.z);
      if (snapshot.self.elevationY !== undefined) {
        this.currentElevationY = snapshot.self.elevationY;
      }
      return;
    }
    if (snapshot.self.ridingElevatorId) {
      const riding = snapshot.elevators?.find((e) => e.id === snapshot.self.ridingElevatorId);
      this.currentElevationY = riding?.y ?? snapshot.self.elevationY ?? floorToElevationY(srvFloor);
    } else if (snapshot.self.elevationY !== undefined) {
      this.currentElevationY = snapshot.self.elevationY;
    } else {
      const stairEval = evaluateStairwellMotion(
        this.transitShafts,
        this.currPos.x,
        this.currPos.z,
        this.currentFloor
      );
      this.currentElevationY = stairEval ? stairEval.elevationY : floorToElevationY(this.currentFloor);
    }
    this.currentMoveSpeedMult = snapshot.self.moveSpeedMultiplier;
    const ackSeq = snapshot.lastProcessedInputSeq;
    this.pendingInputs = this.pendingInputs.filter((p) => p.seq > ackSeq);

    if (
      this.pendingInputs.length === 0 &&
      Math.abs(snapshot.self.x - this.currPos.x) < 1e-5 &&
      Math.abs(snapshot.self.z - this.currPos.z) < 1e-5
    ) {
      return;
    }

    const plane = this.getPlane(this.currentFloor);
    this.playerBody.setTranslation({ x: snapshot.self.x, y: snapshot.self.z }, true);
    plane.world.step();

    let replayed = { x: snapshot.self.x, z: snapshot.self.z };
    for (const inp of this.pendingInputs) {
      replayed = this.stepBodyOnce(inp.moveX, inp.moveZ, snapshot.self.moveSpeedMultiplier);
    }

    const dx = replayed.x - this.currPos.x;
    const dz = replayed.z - this.currPos.z;
    const err = Math.hypot(dx, dz);
    if (err > 1.5) {
      this.currPos = { ...replayed };
      this.prevPos = { ...replayed };
      this.visualOffsetX = 0;
      this.visualOffsetZ = 0;
    } else if (err > 1e-4) {
      this.prevPos.x += dx;
      this.prevPos.z += dz;
      this.currPos.x = replayed.x;
      this.currPos.z = replayed.z;
      this.visualOffsetX -= dx;
      this.visualOffsetZ -= dz;
    }
  }

  public getInterpolatedPosition(): { x: number; z: number } {
    const alpha = Math.max(0, Math.min(1, this.accumulatorMs / SIM_TICK_MS));
    return {
      x: this.prevPos.x + (this.currPos.x - this.prevPos.x) * alpha + this.visualOffsetX,
      z: this.prevPos.z + (this.currPos.z - this.prevPos.z) * alpha + this.visualOffsetZ,
    };
  }

  public dispose(): void {
    for (const plane of this.floorPlanes.values()) {
      plane.world.removeCharacterController(plane.charController);
      plane.world.free();
    }
    this.floorPlanes.clear();
  }
}
