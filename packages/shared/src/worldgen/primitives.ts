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

export const HALF_SIZE = OUTER_LAYER_MAP_SIZE_M * 0.5;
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
  /** Optional angle jitter in radians (default 0.24; set 0 for crisp orthogonal city streets). */
  angleJitter?: number;
}

export interface CityGridConfig {
  blockPitchMin: number;
  blockPitchMax: number;
  streetGap: number;
  minArea: number;
  minInradius: number;
  gridAngle: number;
  /** Probability [0..1] of offsetting cross-streets per strip for organic T-junctions. */
  tJunctionOffsetChance?: number;
  /** Slice V-axis first (e.g. E-W parallel to primary Highway) before slicing U-axis. */
  sliceVFirst?: boolean;
  /** Optional predicate: strips returning true (e.g. bordering a Highway) are kept unbroken with no perpendicular street cuts. */
  keepStripUnbroken?: (strip: readonly Vec2[]) => boolean;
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

export function pick<T>(arr: readonly T[], rng: Rng): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function clipLineToBox(
  origin: Vec2,
  dx: number,
  dz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  minLength = 20
): { a: Vec2; b: Vec2 } | null {
  let tMin = -1e9;
  let tMax = 1e9;
  const clipAxis = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-8) return p >= lo && p <= hi;
    let t1 = (lo - p) / d;
    let t2 = (hi - p) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    return tMin <= tMax;
  };
  if (!clipAxis(origin.x, dx, minX, maxX)) return null;
  if (!clipAxis(origin.z, dz, minZ, maxZ)) return null;
  if (tMax - tMin < minLength) return null;
  return {
    a: { x: round2(origin.x + dx * tMin), z: round2(origin.z + dz * tMin) },
    b: { x: round2(origin.x + dx * tMax), z: round2(origin.z + dz * tMax) },
  };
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

export interface StreetCutSegment {
  a: Vec2;
  b: Vec2;
  width: number;
}

/**
 * Clips an infinite cut line `(p - origin) · (nx, nz) = 0` against a convex polygon,
 * returning the exact `[a, b]` endpoints along the cut or null if shorter than 2m.
 */
export function clipLineToConvexPolygon(
  poly: readonly Vec2[],
  origin: Vec2,
  nx: number,
  nz: number
): [Vec2, Vec2] | null {
  const n = poly.length;
  if (n < 3) return null;
  const tx = -nz;
  const tz = nx;
  const eps = 1e-6;
  let minT = Infinity;
  let maxT = -Infinity;

  for (let i = 0; i < n; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % n];
    const d0 = (p0.x - origin.x) * nx + (p0.z - origin.z) * nz;
    const d1 = (p1.x - origin.x) * nx + (p1.z - origin.z) * nz;

    if (Math.abs(d0) <= eps) {
      const t = (p0.x - origin.x) * tx + (p0.z - origin.z) * tz;
      if (t < minT) minT = t;
      if (t > maxT) maxT = t;
    } else if ((d0 > 0 && d1 < 0) || (d0 < 0 && d1 > 0)) {
      const frac = d0 / (d0 - d1);
      const qx = p0.x + (p1.x - p0.x) * frac;
      const qz = p0.z + (p1.z - p0.z) * frac;
      const t = (qx - origin.x) * tx + (qz - origin.z) * tz;
      if (t < minT) minT = t;
      if (t > maxT) maxT = t;
    }
  }

  if (!Number.isFinite(minT) || !Number.isFinite(maxT) || maxT - minT < 2.0) {
    return null;
  }

  return [
    { x: round2(origin.x + tx * minT), z: round2(origin.z + tz * minT) },
    { x: round2(origin.x + tx * maxT), z: round2(origin.z + tz * maxT) },
  ];
}

export function subdivideBSP(
  sector: Vec2[],
  rng: Rng,
  depth: number,
  cfg: BspConfig,
  out: Vec2[][],
  cutsOut?: StreetCutSegment[]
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
  const maxJitter = cfg.angleJitter ?? 0.24;
  const jitterRad = maxJitter > 0 ? randRange(rng, -maxJitter, maxJitter) : 0;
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

  if (cutsOut) {
    const seg = clipLineToConvexPolygon(sector, origin, nx, nz);
    if (seg) {
      cutsOut.push({ a: seg[0], b: seg[1], width: round2(gapWidth) });
    }
  }

  subdivideBSP(left, rng, depth + 1, cfg, out, cutsOut);
  subdivideBSP(right, rng, depth + 1, cfg, out, cutsOut);
}

function slicePolyAlongAxis(
  poly: Vec2[],
  nx: number,
  nz: number,
  cutPositions: readonly number[],
  gapWidth: number
): Vec2[][] {
  let pieces: Vec2[][] = [poly];
  for (const pos of cutPositions) {
    const nextPieces: Vec2[][] = [];
    const origin: Vec2 = { x: nx * pos, z: nz * pos };
    for (const piece of pieces) {
      const [hi, lo] = splitConvexPolygon(piece, origin, nx, nz, gapWidth);
      if (lo.length >= 3) nextPieces.push(lo);
      if (hi.length >= 3) nextPieces.push(hi);
    }
    pieces = nextPieces;
    if (pieces.length === 0) break;
  }
  return pieces;
}

/**
 * Subdivides a macro-sector into crisp, orthogonal rectangular city blocks aligned to `cfg.gridAngle`,
 * creating continuous straight streets across 2-4 blocks (like a real city grid) instead of random
 * crooked BSP trapezoids.
 */
export function subdivideCityGrid(
  sector: Vec2[],
  rng: Rng,
  cfg: CityGridConfig,
  out: Vec2[][],
  cutsOut?: StreetCutSegment[]
): void {
  const ux = Math.cos(cfg.gridAngle);
  const uz = Math.sin(cfg.gridAngle);
  const vx = -uz;
  const vz = ux;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of sector) {
    const pu = p.x * ux + p.z * uz;
    const pv = p.x * vx + p.z * vz;
    if (pu < minU) minU = pu;
    if (pu > maxU) maxU = pu;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }

  const spanU = maxU - minU;
  const spanV = maxV - minV;
  const pitchU = randRange(rng, cfg.blockPitchMin, cfg.blockPitchMax);
  const pitchV = randRange(rng, cfg.blockPitchMin, cfg.blockPitchMax);

  const countU = Math.max(1, Math.round((spanU + cfg.streetGap) / (pitchU + cfg.streetGap)));
  const countV = Math.max(1, Math.round((spanV + cfg.streetGap) / (pitchV + cfg.streetGap)));

  const cutsU: number[] = [];
  for (let i = 1; i < countU; i++) {
    cutsU.push(minU + (spanU * i) / countU);
  }

  const baseCutsV: number[] = [];
  for (let j = 1; j < countV; j++) {
    baseCutsV.push(minV + (spanV * j) / countV);
  }

  const tChance = cfg.tJunctionOffsetChance ?? 0;
  let emitted = 0;

  const emitValidCell = (cell: Vec2[]): void => {
    if (
      cell.length >= 3 &&
      isConvexPolygon(cell) &&
      polygonArea(cell) >= cfg.minArea &&
      polygonInradius(cell) >= cfg.minInradius
    ) {
      out.push(ensurePositiveWinding(cell));
      emitted++;
    }
  };

  const primary = cfg.sliceVFirst
    ? { ax: vx, az: vz, cuts: baseCutsV }
    : { ax: ux, az: uz, cuts: cutsU };
  const secondary = cfg.sliceVFirst
    ? { ax: ux, az: uz, cuts: cutsU, count: countU, span: spanU, min: minU, max: maxU }
    : { ax: vx, az: vz, cuts: baseCutsV, count: countV, span: spanV, min: minV, max: maxV };

  const strips =
    primary.cuts.length > 0
      ? slicePolyAlongAxis(sector, primary.ax, primary.az, primary.cuts, cfg.streetGap)
      : [sector];
  if (cutsOut && primary.cuts.length > 0) {
    for (const c of primary.cuts) {
      const seg = clipLineToConvexPolygon(
        sector,
        { x: primary.ax * c, z: primary.az * c },
        primary.ax,
        primary.az
      );
      if (seg) {
        cutsOut.push({ a: seg[0], b: seg[1], width: round2(cfg.streetGap) });
      }
    }
  }

  for (const strip of strips) {
    if (cfg.keepStripUnbroken?.(strip)) {
      emitValidCell(strip);
      continue;
    }

    let secCuts = secondary.cuts;
    if (tChance > 0 && secondary.count >= 2 && rng() < tChance) {
      const step = secondary.span / secondary.count;
      const shift = (rng() < 0.5 ? 1 : -1) * step * 0.22;
      secCuts = secondary.cuts
        .map((c) => c + shift)
        .filter((c) => c > secondary.min + 18 && c < secondary.max - 18);
    }

    if (cutsOut && secCuts.length > 0) {
      for (const c of secCuts) {
        const seg = clipLineToConvexPolygon(
          strip,
          { x: secondary.ax * c, z: secondary.az * c },
          secondary.ax,
          secondary.az
        );
        if (seg) {
          cutsOut.push({ a: seg[0], b: seg[1], width: round2(cfg.streetGap) });
        }
      }
    }

    const cells =
      secCuts.length > 0
        ? slicePolyAlongAxis(strip, secondary.ax, secondary.az, secCuts, cfg.streetGap)
        : [strip];
    for (const cell of cells) emitValidCell(cell);
  }

  // Fallback: if grid cuts clipped everything too small on a tight wedge sector, keep original sector
  if (
    emitted === 0 &&
    isConvexPolygon(sector) &&
    polygonArea(sector) >= cfg.minArea &&
    polygonInradius(sector) >= cfg.minInradius
  ) {
    out.push(ensurePositiveWinding(sector));
  }
}
