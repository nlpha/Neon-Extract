import type RAPIER from '@dimforge/rapier2d-compat';
import {
  DRONE_RADIUS_M,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_REGEN_PER_SEC,
  dirToYaw,
  normalizeAngle,
} from '@neon-extract/shared';
import type { NavGrid } from './NavGrid.js';

export type DroneFSMState = 'PATROL' | 'INVESTIGATE' | 'COMBAT';

export interface DroneTargetInfo {
  id: string;
  x: number;
  z: number;
  floor: number;
  camo: boolean;
}

export interface DroneShotIntent {
  aimYaw: number;
  spreadRad: number;
  damage: number;
  effRangeM: number;
}

export class AIDrone {
  public readonly id: string;
  public x: number;
  public z: number;
  public readonly floor: number;
  public vx = 0;
  public vz = 0;
  public yaw = 0;
  public readonly radius = DRONE_RADIUS_M;

  public hp = 55;
  public readonly maxHp = 55;
  public shield = 20;
  public readonly maxShield = 20;
  public alive = true;

  public body: RAPIER.RigidBody;
  public collider: RAPIER.Collider;

  public state: DroneFSMState = 'PATROL';
  private waypoints: Array<{ x: number; z: number }>;
  private patrolIndex = 0;
  private path: Array<{ x: number; z: number }> = [];
  private repathTimerSec = Math.random() * 0.6;
  private investigateTarget: { x: number; z: number } | null = null;
  private investigateTimerSec = 0;

  private targetId: string | null = null;
  private burstRemaining = 0;
  private shotCooldownSec = 0.6;
  private burstPauseSec = 0;
  private strafeSign = 1;
  private strafeFlipTimerSec = 2.0;

  public timeSinceDamageSec = SHIELD_REGEN_DELAY_SEC;

  constructor(
    id: string,
    x: number,
    z: number,
    waypoints: Array<{ x: number; z: number }>,
    body: RAPIER.RigidBody,
    collider: RAPIER.Collider,
    floor = 0
  ) {
    this.id = id;
    this.x = x;
    this.z = z;
    this.floor = floor;
    this.waypoints = waypoints.length > 0 ? waypoints : [{ x, z }];
    this.body = body;
    this.collider = collider;
    this.patrolIndex = Math.floor(Math.random() * this.waypoints.length);
    this.strafeSign = Math.random() < 0.5 ? 1 : -1;
    this.repathTimerSec = Math.random() * 0.65;
  }

  public alertSound(x: number, z: number, distSqThreshold: number): void {
    if (!this.alive || this.state === 'COMBAT') return;
    const dx = x - this.x;
    const dz = z - this.z;
    if (dx * dx + dz * dz <= distSqThreshold) {
      const sameTarget =
        this.state === 'INVESTIGATE' &&
        this.investigateTarget &&
        Math.hypot(this.investigateTarget.x - x, this.investigateTarget.z - z) < 2.5;
      this.state = 'INVESTIGATE';
      this.investigateTarget = { x, z };
      this.investigateTimerSec = 7.0;
      if (!sameTarget) {
        this.repathTimerSec = Math.random() * 0.25;
      }
    }
  }

  public update(
    dtSec: number,
    navGrid: NavGrid,
    players: DroneTargetInfo[]
  ): { desiredDx: number; desiredDz: number; shot: DroneShotIntent | null } {
    if (!this.alive) {
      return { desiredDx: 0, desiredDz: 0, shot: null };
    }

    // Shield regen out of combat
    this.timeSinceDamageSec += dtSec;
    if (this.timeSinceDamageSec >= SHIELD_REGEN_DELAY_SEC && this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + SHIELD_REGEN_PER_SEC * dtSec);
    }

    // Acquire closest visible player on the same floor within 17m
    let bestTarget: DroneTargetInfo | null = null;
    let bestDist = 17.0;
    for (const p of players) {
      if (p.camo || p.floor !== this.floor) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d <= bestDist && navGrid.hasWallLOS(this.x, this.z, p.x, p.z, this.floor)) {
        bestDist = d;
        bestTarget = p;
      }
    }

    if (bestTarget) {
      this.state = 'COMBAT';
      this.targetId = bestTarget.id;
    } else if (this.state === 'COMBAT') {
      // Lost LOS: switch to investigating last known position if target is still on same floor
      const prev = players.find((p) => p.id === this.targetId && !p.camo && p.floor === this.floor);
      if (prev) {
        this.state = 'INVESTIGATE';
        this.investigateTarget = { x: prev.x, z: prev.z };
        this.investigateTimerSec = 5.0;
        this.repathTimerSec = 0;
      } else {
        this.state = 'PATROL';
      }
      this.targetId = null;
    }

    let moveX = 0;
    let moveZ = 0;
    let shot: DroneShotIntent | null = null;
    const speed = 2.9;

    if (this.state === 'COMBAT' && bestTarget) {
      const dx = bestTarget.x - this.x;
      const dz = bestTarget.z - this.z;
      const dist = Math.hypot(dx, dz) || 1;
      this.yaw = dirToYaw(dx, dz);

      this.strafeFlipTimerSec -= dtSec;
      if (this.strafeFlipTimerSec <= 0) {
        this.strafeSign *= -1;
        this.strafeFlipTimerSec = 1.6 + Math.random() * 1.4;
      }

      const nx = dx / dist;
      const nz = dz / dist;
      // Maintain 7m - 12m combat distance while strafing
      let radial = 0;
      if (dist > 12.0) radial = 0.85;
      else if (dist < 6.5) radial = -0.8;

      const sx = -nz * this.strafeSign * 0.65;
      const sz = nx * this.strafeSign * 0.65;
      moveX = nx * radial + sx;
      moveZ = nz * radial + sz;
      const mLen = Math.hypot(moveX, moveZ);
      if (mLen > 1e-4) {
        moveX = (moveX / mLen) * speed * dtSec;
        moveZ = (moveZ / mLen) * speed * dtSec;
      }

      // Burst fire logic (3-round burst @ 4 RPS, 1.7s pause)
      if (this.burstPauseSec > 0) {
        this.burstPauseSec -= dtSec;
      } else {
        this.shotCooldownSec -= dtSec;
        if (this.shotCooldownSec <= 0 && dist <= 16.5) {
          if (this.burstRemaining <= 0) {
            this.burstRemaining = 3;
          }
          shot = {
            aimYaw: normalizeAngle(this.yaw),
            spreadRad: 0.13,
            damage: 4.5,
            effRangeM: 16,
          };
          this.burstRemaining--;
          if (this.burstRemaining <= 0) {
            this.burstPauseSec = 1.7;
            this.shotCooldownSec = 0.25;
          } else {
            this.shotCooldownSec = 0.25;
          }
        }
      }
    } else {
      let goal = this.waypoints[this.patrolIndex];
      if (this.state === 'INVESTIGATE' && this.investigateTarget) {
        goal = this.investigateTarget;
        this.investigateTimerSec -= dtSec;
        if (
          this.investigateTimerSec <= 0 ||
          Math.hypot(goal.x - this.x, goal.z - this.z) < 2.2
        ) {
          this.state = 'PATROL';
          this.investigateTarget = null;
          this.repathTimerSec = 0;
        }
      } else {
        if (Math.hypot(goal.x - this.x, goal.z - this.z) < 2.2) {
          this.patrolIndex = (this.patrolIndex + 1) % this.waypoints.length;
          goal = this.waypoints[this.patrolIndex];
          this.repathTimerSec = 0;
        }
      }

      this.repathTimerSec -= dtSec;
      if (this.repathTimerSec <= 0) {
        this.path = navGrid.findPath(this.x, this.z, goal.x, goal.z, this.floor);
        this.repathTimerSec = 0.75;
      }

      if (this.path.length > 0) {
        const nextWp = this.path[0];
        const dx = nextWp.x - this.x;
        const dz = nextWp.z - this.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.8) {
          this.path.shift();
          if (this.path.length === 0) this.repathTimerSec = 0;
        } else {
          this.yaw = dirToYaw(dx, dz);
          const step = Math.min(dist, speed * 0.78 * dtSec);
          moveX = (dx / dist) * step;
          moveZ = (dz / dist) * step;
        }
      }
    }

    return { desiredDx: moveX, desiredDz: moveZ, shot };
  }
}
