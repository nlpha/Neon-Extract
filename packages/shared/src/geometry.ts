import type { CoverType, MapColliderBlock } from './mapSchema.js';

export interface OBB2D {
  id?: string;
  coverType?: CoverType;
  cx: number;
  cz: number;
  halfW: number; // Local unrotated width * 0.5
  halfD: number; // Local unrotated depth * 0.5
  rotationY: number;
  cos: number;
  sin: number;
}

export interface AABB2D {
  id?: string;
  coverType?: CoverType;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  obb?: OBB2D;
}

export interface BulletRayHit {
  dist: number;
  x: number;
  z: number;
  blockId?: string;
  coverType?: CoverType;
}

export function isBlockRotatedOffAxis(rotationY: number): boolean {
  return Math.abs(Math.sin(2 * rotationY)) > 1e-4;
}

export function getBlockExtents(block: MapColliderBlock): { halfW: number; halfD: number } {
  const c = Math.abs(Math.cos(block.rotationY));
  const s = Math.abs(Math.sin(block.rotationY));
  return {
    halfW: block.width * 0.5 * c + block.depth * 0.5 * s,
    halfD: block.width * 0.5 * s + block.depth * 0.5 * c,
  };
}

export function getBlockOBB(block: MapColliderBlock): OBB2D {
  return {
    id: block.id,
    coverType: block.coverType,
    cx: block.x,
    cz: block.z,
    halfW: block.width * 0.5,
    halfD: block.depth * 0.5,
    rotationY: block.rotationY,
    cos: Math.cos(block.rotationY),
    sin: Math.sin(block.rotationY),
  };
}

/**
 * Returns the 4 world-space XZ corners of a block in perimeter order
 * using Three.js +Y rotation convention:
 * wx = cx + lx * cos + lz * sin, wz = cz - lx * sin + lz * cos.
 */
export function getBlockCorners2D(
  block: Pick<MapColliderBlock, 'x' | 'z' | 'width' | 'depth' | 'rotationY'>
): Array<{ x: number; z: number }> {
  const hw = block.width * 0.5;
  const hd = block.depth * 0.5;
  const cos = Math.cos(block.rotationY);
  const sin = Math.sin(block.rotationY);
  const local: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, lz]) => ({
    x: block.x + lx * cos + lz * sin,
    z: block.z - lx * sin + lz * cos,
  }));
}

export function getBlockAABB(block: MapColliderBlock): AABB2D {
  const { halfW, halfD } = getBlockExtents(block);
  const aabb: AABB2D = {
    id: block.id,
    coverType: block.coverType,
    minX: block.x - halfW,
    maxX: block.x + halfW,
    minZ: block.z - halfD,
    maxZ: block.z + halfD,
  };
  if (isBlockRotatedOffAxis(block.rotationY)) {
    aabb.obb = getBlockOBB(block);
  }
  return aabb;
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

/**
 * 2D Ray-OBB intersection in XZ plane.
 * Transforms ray origin & direction into OBB local space by -rotationY,
 * then delegates to local-space slab intersection.
 */
export function rayIntersectOBB(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  obb: OBB2D
): number | null {
  const rx = ox - obb.cx;
  const rz = oz - obb.cz;
  const localOx = rx * obb.cos - rz * obb.sin;
  const localOz = rx * obb.sin + rz * obb.cos;
  const localDx = dx * obb.cos - dz * obb.sin;
  const localDz = dx * obb.sin + dz * obb.cos;

  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(localDx) < 1e-8) {
    if (localOx < -obb.halfW || localOx > obb.halfW) return null;
  } else {
    const invD = 1 / localDx;
    let t1 = (-obb.halfW - localOx) * invD;
    let t2 = (obb.halfW - localOx) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(localDz) < 1e-8) {
    if (localOz < -obb.halfD || localOz > obb.halfD) return null;
  } else {
    const invD = 1 / localDz;
    let t1 = (-obb.halfD - localOz) * invD;
    let t2 = (obb.halfD - localOz) * invD;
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

export function pointInOBB(px: number, pz: number, obb: OBB2D, margin = 0): boolean {
  const rx = px - obb.cx;
  const rz = pz - obb.cz;
  const lx = rx * obb.cos - rz * obb.sin;
  const lz = rx * obb.sin + rz * obb.cos;
  return Math.abs(lx) <= obb.halfW + margin && Math.abs(lz) <= obb.halfD + margin;
}

export function circleIntersectsOBB(
  px: number,
  pz: number,
  radius: number,
  obb: OBB2D
): boolean {
  const rx = px - obb.cx;
  const rz = pz - obb.cz;
  const lx = rx * obb.cos - rz * obb.sin;
  const lz = rx * obb.sin + rz * obb.cos;
  const clampedX = Math.max(-obb.halfW, Math.min(obb.halfW, lx));
  const clampedZ = Math.max(-obb.halfD, Math.min(obb.halfD, lz));
  const dx = lx - clampedX;
  const dz = lz - clampedZ;
  return dx * dx + dz * dz < radius * radius;
}

export function pointInBox(px: number, pz: number, box: AABB2D): boolean {
  if (px < box.minX || px > box.maxX || pz < box.minZ || pz > box.maxZ) {
    return false;
  }
  return box.obb ? pointInOBB(px, pz, box.obb) : true;
}

export function rayIntersectBox(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  box: AABB2D
): number | null {
  const broad = rayIntersectAABB(ox, oz, dx, dz, maxDist, box);
  if (broad === null) return null;
  return box.obb ? rayIntersectOBB(ox, oz, dx, dz, maxDist, box.obb) : broad;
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
    return pointInBox(x1, z1, aabb);
  }
  const hit = rayIntersectBox(x1, z1, dx / dist, dz / dist, dist, aabb);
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
    const dist = rayIntersectBox(ox, oz, dx, dz, bestDist, aabb);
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
