import type { CoverType, MapColliderBlock, MapOrientationDeg, Vec2 } from './mapSchema.js';

export type { Vec2 } from './mapSchema.js';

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

export function getBlockOBB(
  block: Pick<MapColliderBlock, 'x' | 'z' | 'width' | 'depth' | 'rotationY'> &
    Partial<Pick<MapColliderBlock, 'id' | 'coverType'>>
): OBB2D {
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

export function makeSegmentOBB(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  thickness: number,
  minLen = 0.4,
  shrinkEnds = 0
): OBB2D | null {
  const dx = bx - ax;
  const dz = bz - az;
  const effLen = Math.hypot(dx, dz) - shrinkEnds * 2;
  if (effLen <= minLen) return null;
  const rotationY = Math.atan2(-dz, dx);
  return {
    cx: (ax + bx) * 0.5,
    cz: (az + bz) * 0.5,
    halfW: effLen * 0.5,
    halfD: thickness * 0.5,
    rotationY,
    cos: Math.cos(rotationY),
    sin: Math.sin(rotationY),
  };
}

export function obbWithinMapBounds(obb: OBB2D, halfSize: number, margin = 0): boolean {
  const limit = halfSize - margin;
  const corners = getBlockCorners2D({
    x: obb.cx,
    z: obb.cz,
    width: obb.halfW * 2,
    depth: obb.halfD * 2,
    rotationY: obb.rotationY,
  });
  for (const c of corners) {
    if (c.x < -limit || c.x > limit || c.z < -limit || c.z > limit) {
      return false;
    }
  }
  return true;
}

export function findNearestWalkableCell(
  navGrid: Uint8Array,
  gridSize: number,
  startGx: number,
  startGz: number,
  maxRadius = 3
): { gx: number; gz: number } | null {
  const cols = gridSize;
  const rows = Math.floor(navGrid.length / cols);
  if (startGx >= 0 && startGx < cols && startGz >= 0 && startGz < rows) {
    if (navGrid[startGz * cols + startGx] === 0) {
      return { gx: startGx, gz: startGz };
    }
  }
  for (let r = 1; r <= maxRadius; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const gx = startGx + dx;
        const gz = startGz + dz;
        if (gx >= 0 && gx < cols && gz >= 0 && gz < rows && navGrid[gz * cols + gx] === 0) {
          return { gx, gz };
        }
      }
    }
  }
  return null;
}

/**
 * Returns the 4 world-space XZ corners of a block in perimeter order
 * using Three.js +Y rotation convention:
 * wx = cx + lx * cos + lz * sin, wz = cz - lx * sin + lz * cos.
 */
export function getBlockCorners2D(
  block: Pick<MapColliderBlock, 'x' | 'z' | 'width' | 'depth' | 'rotationY'>
): Vec2[] {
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

export function yawToDir(yaw: number): Vec2 {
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
 * Exact 90-degree clockwise rotation in XZ (top-down where +X is East, +Z is South):
 * 0°: N->N, 90°: N->E, 180°: N->S, 270°: N->W.
 */
export function rotatePoint90(x: number, z: number, deg: MapOrientationDeg): Vec2 {
  if (deg === 90) return { x: -z, z: x };
  if (deg === 180) return { x: -x, z: -z };
  if (deg === 270) return { x: z, z: -x };
  return { x, z };
}

/**
 * Returns the Three.js +Y rotationY delta corresponding to rotatePoint90(x, z, deg).
 */
export function orientationDeltaRotationY(deg: MapOrientationDeg): number {
  if (deg === 90) return -Math.PI / 2;
  if (deg === 180) return Math.PI;
  if (deg === 270) return Math.PI / 2;
  return 0;
}

/** Signed polygon area in XZ plane (positive for positive orientation). */
export function signedPolygonArea(poly: readonly Vec2[]): number {
  const n = poly.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum * 0.5;
}

export function polygonArea(poly: readonly Vec2[]): number {
  return Math.abs(signedPolygonArea(poly));
}

export function ensurePositiveWinding(poly: readonly Vec2[]): Vec2[] {
  const copy = poly.map((p) => ({ x: p.x, z: p.z }));
  if (signedPolygonArea(copy) < 0) {
    copy.reverse();
  }
  return copy;
}

export function polygonCentroid(poly: readonly Vec2[]): Vec2 {
  const n = poly.length;
  if (n === 0) return { x: 0, z: 0 };
  const area2 = signedPolygonArea(poly) * 2;
  if (Math.abs(area2) < 1e-8) {
    let sx = 0;
    let sz = 0;
    for (const p of poly) {
      sx += p.x;
      sz += p.z;
    }
    return { x: sx / n, z: sz / n };
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const cross = a.x * b.z - b.x * a.z;
    cx += (a.x + b.x) * cross;
    cz += (a.z + b.z) * cross;
  }
  const inv = 1 / (3 * area2);
  return { x: cx * inv, z: cz * inv };
}

export function getPolygonAABB(poly: readonly Vec2[]): AABB2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

export function isConvexPolygon(poly: readonly Vec2[], eps = 1e-4): boolean {
  const n = poly.length;
  if (n < 3) return false;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const c = poly[(i + 2) % n];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) <= eps) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) {
      sign = s;
    } else if (sign !== s) {
      return false;
    }
  }
  return sign !== 0;
}

/**
 * Clips a convex polygon against the half-plane nx * x + nz * z >= offset
 * (Sutherland-Hodgman). Returns [] if completely clipped away.
 */
export function clipPolygonHalfPlane(
  poly: readonly Vec2[],
  nx: number,
  nz: number,
  offset: number
): Vec2[] {
  const n = poly.length;
  if (n < 3) return [];
  const out: Vec2[] = [];
  const eps = 1e-7;

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const da = nx * a.x + nz * a.z - offset;
    const db = nx * b.x + nz * b.z - offset;
    const aIn = da >= -eps;
    const bIn = db >= -eps;

    if (aIn && bIn) {
      out.push({ x: b.x, z: b.z });
    } else if (aIn && !bIn) {
      const denom = da - db;
      if (Math.abs(denom) > 1e-12) {
        const t = da / denom;
        out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    } else if (!aIn && bIn) {
      const denom = da - db;
      if (Math.abs(denom) > 1e-12) {
        const t = da / denom;
        out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
      out.push({ x: b.x, z: b.z });
    }
  }

  // Deduplicate near-identical consecutive vertices
  const cleaned: Vec2[] = [];
  for (const p of out) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 1e-4) {
      cleaned.push(p);
    }
  }
  if (
    cleaned.length >= 2 &&
    Math.hypot(
      cleaned[0].x - cleaned[cleaned.length - 1].x,
      cleaned[0].z - cleaned[cleaned.length - 1].z
    ) <= 1e-4
  ) {
    cleaned.pop();
  }
  return cleaned.length >= 3 ? cleaned : [];
}

/**
 * Insets a convex polygon inward by `inset` meters along every edge normal.
 */
export function insetConvexPolygon(poly: readonly Vec2[], inset: number): Vec2[] {
  if (poly.length < 3) return [];
  if (inset <= 0) return ensurePositiveWinding(poly);
  let cur = ensurePositiveWinding(poly);
  const orig = cur;
  for (let i = 0; i < orig.length; i++) {
    const a = orig[i];
    const b = orig[(i + 1) % orig.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len = Math.hypot(ex, ez);
    if (len < 1e-6) continue;
    // For positive signed area (x_i*z_{i+1} - x_{i+1}*z_i > 0), inward normal is (-ez, ex) / len
    const nx = -ez / len;
    const nz = ex / len;
    const offset = nx * a.x + nz * a.z + inset;
    cur = clipPolygonHalfPlane(cur, nx, nz, offset);
    if (cur.length < 3) return [];
  }
  return cur;
}

export function pointInConvexPolygon(
  px: number,
  pz: number,
  poly: readonly Vec2[],
  margin = 0
): boolean {
  const n = poly.length;
  if (n < 3) return false;
  const sign = signedPolygonArea(poly) >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len = Math.hypot(ex, ez);
    if (len < 1e-8) continue;
    const nx = (-ez / len) * sign;
    const nz = (ex / len) * sign;
    const dist = (px - a.x) * nx + (pz - a.z) * nz;
    if (dist < -margin) return false;
  }
  return true;
}

/**
 * Even-odd ray-casting point-in-polygon test supporting both convex and concave (e.g. L-shaped) simple polygons.
 */
export function pointInPolygon(px: number, pz: number, poly: readonly Vec2[]): boolean {
  const n = poly.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersects = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Minimum Euclidean distance from (px, pz) to any edge of `poly`. */
export function minDistToPolygonEdges(px: number, pz: number, poly: readonly Vec2[]): number {
  const n = poly.length;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const d = distancePointToSegment(px, pz, a.x, a.z, b.x, b.z);
    if (d < best) best = d;
  }
  return best;
}

/**
 * 2D Separating Axis Theorem (SAT) strict overlap test for two convex polygons.
 * Returns true if their interiors overlap by more than `eps` meters.
 */
export function polygonsStrictOverlap(
  polyA: readonly Vec2[],
  polyB: readonly Vec2[],
  eps = 1e-3
): boolean {
  if (polyA.length < 3 || polyB.length < 3) return false;

  const testAxes = (poly: readonly Vec2[]): boolean => {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len = Math.hypot(ex, ez);
      if (len < 1e-8) continue;
      const ax = -ez / len;
      const az = ex / len;

      let minA = Infinity;
      let maxA = -Infinity;
      for (const p of polyA) {
        const proj = p.x * ax + p.z * az;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }

      let minB = Infinity;
      let maxB = -Infinity;
      for (const p of polyB) {
        const proj = p.x * ax + p.z * az;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }

      if (maxA <= minB + eps || maxB <= minA + eps) {
        return false; // Separating axis found
      }
    }
    return true;
  };

  return testAxes(polyA) && testAxes(polyB);
}

export function obbsStrictOverlap(a: OBB2D, b: OBB2D, eps = 1e-3): boolean {
  const cornersA = getBlockCorners2D({
    x: a.cx,
    z: a.cz,
    width: a.halfW * 2,
    depth: a.halfD * 2,
    rotationY: a.rotationY,
  });
  const cornersB = getBlockCorners2D({
    x: b.cx,
    z: b.cz,
    width: b.halfW * 2,
    depth: b.halfD * 2,
    rotationY: b.rotationY,
  });
  return polygonsStrictOverlap(cornersA, cornersB, eps);
}

export function paddedObbOverlap(a: OBB2D, b: OBB2D, pad: number): boolean {
  return obbsStrictOverlap(
    { ...a, halfW: a.halfW + pad * 0.5, halfD: a.halfD + pad * 0.5 },
    { ...b, halfW: b.halfW + pad * 0.5, halfD: b.halfD + pad * 0.5 },
    1e-3
  );
}

export function distancePointToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-10) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Allocation-free 2D slab ray-box intersection. Returns entry t in [0, maxDist] or null.
 */
function rayIntersectSlab(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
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
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const invD = 1 / dz;
    let t1 = (minZ - oz) * invD;
    let t2 = (maxZ - oz) * invD;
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

export function rayIntersectAABB(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  aabb: AABB2D
): number | null {
  return rayIntersectSlab(ox, oz, dx, dz, maxDist, aabb.minX, aabb.maxX, aabb.minZ, aabb.maxZ);
}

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
  return rayIntersectSlab(
    localOx,
    localOz,
    localDx,
    localDz,
    maxDist,
    -obb.halfW,
    obb.halfW,
    -obb.halfD,
    obb.halfD
  );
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

export function checkEntityLOS(
  ox: number,
  oz: number,
  tx: number,
  tz: number,
  entityRadius: number,
  hasLOS: (x1: number, z1: number, x2: number, z2: number) => boolean
): boolean {
  if (hasLOS(ox, oz, tx, tz)) return true;
  if (entityRadius <= 0) return false;
  const dx = tx - ox;
  const dz = tz - oz;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return true;
  const px = (-dz / dist) * entityRadius;
  const pz = (dx / dist) * entityRadius;
  return hasLOS(ox, oz, tx + px, tz + pz) || hasLOS(ox, oz, tx - px, tz - pz);
}

export function hasEntityLOS(
  ox: number,
  oz: number,
  tx: number,
  tz: number,
  entityRadius: number,
  wallAABBs: AABB2D[]
): boolean {
  return checkEntityLOS(ox, oz, tx, tz, entityRadius, (x1, z1, x2, z2) =>
    hasLineOfSight(x1, z1, x2, z2, wallAABBs)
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
