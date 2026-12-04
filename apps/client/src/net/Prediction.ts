import RAPIER from '@dimforge/rapier2d-compat';
import {
  BASE_PLAYER_SPEED_MPS,
  PLAYER_RADIUS_M,
  SIM_TICK_MS,
  clampMoveInput,
  type MapDefinition,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';

interface PendingInput {
  seq: number;
  moveX: number;
  moveZ: number;
  moveSpeedMultiplier: number;
}

export class PredictionEngine {
  private world: RAPIER.World;
  private charController: RAPIER.KinematicCharacterController;
  private playerBody: RAPIER.RigidBody;
  private playerCollider: RAPIER.Collider;

  private prevPos = { x: 0, z: 0 };
  private currPos = { x: 0, z: 0 };
  private visualOffsetX = 0;
  private visualOffsetZ = 0;
  private accumulatorMs = 0;

  private pendingInputs: PendingInput[] = [];
  private currentMoveSpeedMult = 1.0;

  private constructor(map: MapDefinition) {
    this.world = new RAPIER.World({ x: 0, y: 0 });
    this.charController = this.world.createCharacterController(0.02);

    for (const block of map.blocks) {
      if (block.coverType === 'DECOR_ONLY') continue;
      const halfW = block.width * 0.5;
      const halfD = block.depth * 0.5;
      const b = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(block.x, block.z).setRotation(-block.rotationY)
      );
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(halfW, halfD), b);
    }

    const hw = map.bounds.width * 0.5;
    const hd = map.bounds.depth * 0.5;
    const thick = 2.0;
    for (const [bx, bz, hx, hz] of [
      [0, -hd - thick, hw + thick * 2, thick],
      [0, hd + thick, hw + thick * 2, thick],
      [-hw - thick, 0, thick, hd + thick * 2],
      [hw + thick, 0, thick, hd + thick * 2],
    ]) {
      const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(bx, bz));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hz), b);
    }

    this.playerBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0)
    );
    this.playerCollider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(PLAYER_RADIUS_M),
      this.playerBody
    );
  }

  public static async create(map: MapDefinition): Promise<PredictionEngine> {
    await RAPIER.init();
    return new PredictionEngine(map);
  }

  public resetPosition(x: number, z: number): void {
    this.prevPos = { x, z };
    this.currPos = { x, z };
    this.visualOffsetX = 0;
    this.visualOffsetZ = 0;
    this.playerBody.setTranslation({ x, y: z }, true);
    this.world.step();
    this.pendingInputs = [];
    this.accumulatorMs = 0;
  }

  private stepBodyOnce(moveX: number, moveZ: number, speedMult: number): { x: number; z: number } {
    const dtSec = SIM_TICK_MS / 1000;
    const clamped = clampMoveInput(moveX, moveZ);
    const speed = BASE_PLAYER_SPEED_MPS * speedMult;
    const dx = clamped.moveX * speed * dtSec;
    const dz = clamped.moveZ * speed * dtSec;

    if (Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6) {
      this.charController.computeColliderMovement(this.playerCollider, { x: dx, y: dz });
      const corr = this.charController.computedMovement();
      const tr = this.playerBody.translation();
      const nx = tr.x + corr.x;
      const nz = tr.y + corr.y;
      this.playerBody.setNextKinematicTranslation({ x: nx, y: nz });
      this.world.step();
    }
    const after = this.playerBody.translation();
    return { x: after.x, z: after.y };
  }

  /**
   * Advances fixed 50ms prediction accumulator, invoking onFixedStep(seqMove) for each 20Hz tick.
   */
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

    // Rewind local collider to authoritative server position, replay unacked inputs
    this.playerBody.setTranslation({ x: snapshot.self.x, y: snapshot.self.z }, true);
    this.world.step();

    let replayed = { x: snapshot.self.x, z: snapshot.self.z };
    for (const inp of this.pendingInputs) {
      replayed = this.stepBodyOnce(inp.moveX, inp.moveZ, snapshot.self.moveSpeedMultiplier);
    }

    const dx = replayed.x - this.currPos.x;
    const dz = replayed.z - this.currPos.z;
    const err = Math.hypot(dx, dz);
    if (err > 1.5) {
      // Snap on large divergence (e.g., initial spawn)
      this.currPos = { ...replayed };
      this.prevPos = { ...replayed };
      this.visualOffsetX = 0;
      this.visualOffsetZ = 0;
    } else if (err > 1e-4) {
      // Absorb reconciliation delta into visualOffset so rendering remains continuous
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
    this.world.removeCharacterController(this.charController);
    this.world.free();
  }
}
