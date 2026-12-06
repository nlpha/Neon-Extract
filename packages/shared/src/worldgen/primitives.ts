import {
  clipPolygonHalfPlane,
  distancePointToSegment,
  ensurePositiveWinding,
  getPolygonAABB,
  isConvexPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import { OUTER_LAYER_MAP_SIZE_M } from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';

export const HALF_SIZE = OUTER_LAYER_MAP_SIZE_M * 0.5; // 270m
export const NAV_CELL_SIZE = 2.0;

export type Rng = () => number;

export interface SuperDraft {
  idx: number;
  sectorId: number;
  quadrant: number; // 0=NW, 1=NE, 2=SW, 3=SE relative to highway & secondary split
  acrossHighway: boolean; // true = far/top side (-Z) across the primary highway from bottom spawns
  poly: Vec2[];
  centroid: Vec2;
  area: number;
  inradius: number;
  bulkheadProximity: number;
  role: 'COMPOUND' | 'CITY_UTILITY' | 'STREET_PARENT';
}

export interface BspConfig {
  minArea: number;
  minInradius: number;
  maxTargetAreaMin: number;
  maxTargetAreaMax: number;
  maxTargetSpanMin: number;
  maxTargetSpanMax: number;
  minSplitExtent: number;
  gapMin: number;
  gapMax: number;
  maxDepth: number;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 0x9e3779b9;
}

export function createRng(seedStr: string): Rng {
  let a = hashSeed(seedStr);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randRange(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function segmentRotationY(dx: number, dz: number): number {
  return Math.atan2(-dz, dx);
}

export function intersectSegments(
  a: Vec2,
  b: Vec2,
  c: Vec2,
  d: Vec2
): { x: number; z: number; t: number; u: number } | null {
  const rX = b.x - a.x;
  const rZ = b.z - a.z;
  const sX = d.x - c.x;
  const sZ = d.z - c.z;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = c.x - a.x;
  const qpz = c.z - a.z;
  const t = (qpx * sZ - qpz * sX) / denom;
  const u = (qpx * rZ - qpz * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return { x: a.x + t * rX, z: a.z + t * rZ, t, u };
  }
  return null;
}

export function polygonInradius(poly: readonly Vec2[]): number {
  const c = polygonCentroid(poly);
  let minD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const d = distancePointToSegment(c.x, c.z, a.x, a.z, b.x, b.z);
    if (d < minD) minD = d;
  }
  return minD;
}

export function polygonMinEdgeLength(poly: readonly Vec2[]): number {
  let minL = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < minL) minL = len;
  }
  return minL;
}

export function splitConvexPolygon(
  poly: readonly Vec2[],
  origin: Vec2,
  nx: number,
  nz: number,
  gapWidth: number
): [Vec2[], Vec2[]] {
  const halfGap = gapWidth * 0.5;
  const baseOffset = nx * origin.x + nz * origin.z;
  const pos = clipPolygonHalfPlane(poly, nx, nz, baseOffset + halfGap);
  const neg = clipPolygonHalfPlane(poly, -nx, -nz, -(baseOffset - halfGap));
  return [pos, neg];
}

export function subdivideBSP(
  sector: Vec2[],
  rng: Rng,
  depth: number,
  cfg: BspConfig,
  out: Vec2[][]
): void {
  const area = polygonArea(sector);
  const aabb = getPolygonAABB(sector);
  const spanX = aabb.maxX - aabb.minX;
  const spanZ = aabb.maxZ - aabb.minZ;
  const maxSpan = Math.max(spanX, spanZ);
  const inradius = polygonInradius(sector);

  if (area < cfg.minArea * 1.15 || inradius < cfg.minInradius * 1.1) {
    if (area >= cfg.minArea && inradius >= cfg.minInradius && isConvexPolygon(sector)) {
      out.push(ensurePositiveWinding(sector));
    }
    return;
  }

  const maxTargetArea = randRange(rng, cfg.maxTargetAreaMin, cfg.maxTargetAreaMax);
  const maxTargetSpan = randRange(rng, cfg.maxTargetSpanMin, cfg.maxTargetSpanMax);

  if ((area <= maxTargetArea && maxSpan <= maxTargetSpan) || depth >= cfg.maxDepth) {
    if (isConvexPolygon(sector)) out.push(ensurePositiveWinding(sector));
    return;
  }

  const baseAngle = spanX >= spanZ ? 0 : Math.PI * 0.5;
  const jitterRad = randRange(rng, -0.24, 0.24);
  const angle = baseAngle + jitterRad;
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);

  let minP = Infinity;
  let maxP = -Infinity;
  for (const p of sector) {
    const proj = p.x * nx + p.z * nz;
    if (proj < minP) minP = proj;
    if (proj > maxP) maxP = proj;
  }
  const extent = maxP - minP;
  if (extent < cfg.minSplitExtent) {
    if (isConvexPolygon(sector)) out.push(ensurePositiveWinding(sector));
    return;
  }

  const ratio = randRange(rng, 0.38, 0.62);
  const splitProj = minP + extent * ratio;
  const gapWidth = randRange(rng, cfg.gapMin, cfg.gapMax);
  const origin: Vec2 = { x: nx * splitProj, z: nz * splitProj };

  const [left, right] = splitConvexPolygon(sector, origin, nx, nz, gapWidth);
  const leftOk =
    left.length >= 3 && polygonArea(left) >= cfg.minArea && polygonInradius(left) >= cfg.minInradius;
  const rightOk =
    right.length >= 3 &&
    polygonArea(right) >= cfg.minArea &&
    polygonInradius(right) >= cfg.minInradius;

  if (!leftOk || !rightOk) {
    if (isConvexPolygon(sector)) out.push(ensurePositiveWinding(sector));
    return;
  }

  subdivideBSP(left, rng, depth + 1, cfg, out);
  subdivideBSP(right, rng, depth + 1, cfg, out);
}
