import type { CoverType, MapColliderBlock } from './mapSchema.js';

export interface AABB2D {
  id?: string;
  coverType?: CoverType;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface BulletRayHit {
  dist: number;
  x: number;
  z: number;
  blockId?: string;
  coverType?: CoverType;
}

export function getBlockExtents(block: MapColliderBlock): { halfW: number; halfD: number } {
  const rotated = Math.abs(block.rotationY - Math.PI / 2) < 1e-4;
  const w = rotated ? block.depth : block.width;
  const d = rotated ? block.width : block.depth;
  return { halfW: w * 0.5, halfD: d * 0.5 };
}

export function getBlockAABB(block: MapColliderBlock): AABB2D {
  const { halfW, halfD } = getBlockExtents(block);
  return {
    id: block.id,
    coverType: block.coverType,
    minX: block.x - halfW,
    maxX: block.x + halfW,
    minZ: block.z - halfD,
    maxZ: block.z + halfD,
  };
}

export function dirToYaw(dx: number, dz: number): number {
  return Math.atan2(dz, dx);
}

export function yawToDir(yaw: number): { x: number; z: number } {
  return { x: Math.cos(yaw), z: Math.sin(yaw) };
}

export function normalizeAngle(a: number): number {
  if (!Number.isFinite(a)) return 0;
  const twoPi = Math.PI * 2;
  let angle = ((((a + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  if (angle <= -Math.PI) angle += twoPi;
  return angle;
}

export function angleDiff(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

export function isAngleWithinFov(
  originX: number,
  originZ: number,
  facingYaw: number,
  halfFovRad: number,
  targetX: number,
  targetZ: number
): boolean {
  const dx = targetX - originX;
  const dz = targetZ - originZ;
  if (dx * dx + dz * dz < 1e-6) return true;
  const targetYaw = Math.atan2(dz, dx);
  return angleDiff(facingYaw, targetYaw) <= halfFovRad;
}

export function clampMoveInput(moveX: number, moveZ: number): { moveX: number; moveZ: number } {
  if (!Number.isFinite(moveX) || !Number.isFinite(moveZ)) {
    return { moveX: 0, moveZ: 0 };
  }
  const lenSq = moveX * moveX + moveZ * moveZ;
  if (lenSq <= 1.0) {
    return { moveX, moveZ };
  }
  const len = Math.sqrt(lenSq);
  return { moveX: moveX / len, moveZ: moveZ / len };
}

/**
 * Slab ray-AABB intersection in 2D (XZ plane).
 * Returns entry distance t in [0, maxDist] or null if no intersection.
 */
export function rayIntersectAABB(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  aabb: AABB2D
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < aabb.minX || ox > aabb.maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (aabb.minX - ox) * invD;
    let t2 = (aabb.maxX - ox) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < aabb.minZ || oz > aabb.maxZ) return null;
  } else {
    const invD = 1 / dz;
    let t1 = (aabb.minZ - oz) * invD;
    let t2 = (aabb.maxZ - oz) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

export function rayIntersectCircle(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  cx: number,
  cz: number,
  radius: number
): number | null {
  const fx = ox - cx;
  const fz = oz - cz;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;
  if (c <= 0) return 0; // Ray starts inside circle
  const disc = b * b - 4 * c; // a = 1 since (dx, dz) is unit
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  const t = (-b - sqrtDisc) * 0.5;
  if (t >= 0 && t <= maxDist) return t;
  return null;
}

export function segmentIntersectsAABB(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  aabb: AABB2D
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) {
    return x1 >= aabb.minX && x1 <= aabb.maxX && z1 >= aabb.minZ && z1 <= aabb.maxZ;
  }
  const hit = rayIntersectAABB(x1, z1, dx / dist, dz / dist, dist, aabb);
  return hit !== null && hit < dist - 1e-4;
}

export function hasLineOfSight(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  wallAABBs: AABB2D[]
): boolean {
  for (let i = 0; i < wallAABBs.length; i++) {
    if (segmentIntersectsAABB(x1, z1, x2, z2, wallAABBs[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Checks wall LOS against an entity's center and two perpendicular body edges
 * so entities hugging corners never flicker in and out of visibility.
 */
export function hasEntityLOS(
  ox: number,
  oz: number,
  tx: number,
  tz: number,
  entityRadius: number,
  wallAABBs: AABB2D[]
): boolean {
  if (hasLineOfSight(ox, oz, tx, tz, wallAABBs)) return true;
  if (entityRadius <= 0) return false;
  const dx = tx - ox;
  const dz = tz - oz;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return true;
  const px = (-dz / dist) * entityRadius;
  const pz = (dx / dist) * entityRadius;
  return (
    hasLineOfSight(ox, oz, tx + px, tz + pz, wallAABBs) ||
    hasLineOfSight(ox, oz, tx - px, tz - pz, wallAABBs)
  );
}

export function castBulletRay(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  solidAABBs: AABB2D[]
): BulletRayHit | null {
  let bestDist = maxDist;
  let bestHit: BulletRayHit | null = null;

  for (let i = 0; i < solidAABBs.length; i++) {
    const aabb = solidAABBs[i];
    const dist = rayIntersectAABB(ox, oz, dx, dz, bestDist, aabb);
    if (dist !== null && dist < bestDist) {
      bestDist = dist;
      bestHit = {
        dist,
        x: ox + dx * dist,
        z: oz + dz * dist,
        blockId: aabb.id,
        coverType: aabb.coverType,
      };
    }
  }

  return bestHit;
}
