import {
  clipPolygonHalfPlane,
  distancePointToSegment,
  ensurePositiveWinding,
  getBlockOBB,
  getPolygonAABB,
  insetConvexPolygon,
  isConvexPolygon,
  obbsStrictOverlap,
  orientationDeltaRotationY,
  polygonArea,
  polygonCentroid,
  rotatePoint90,
  type Vec2,
} from './geometry.js';
import {
  OUTER_LAYER_MAP_SIZE_M,
  type ArteryCrossing,
  type BoundaryKind,
  type CardinalSide,
  type CityBlock,
  type CityUtilityKind,
  type CityUtilitySite,
  type CompoundGate,
  type CorpTheme,
  type EvacCheckpoint,
  type MapArtery,
  type MapColliderBlock,
  type MapDefinition,
  type MapOrientationDeg,
  type MapZone,
  type ObjectiveAnchor,
  type OverheadPipeRun,
} from './mapSchema.js';
import { gridToWorld, rasterizeNavGrid, worldToGrid } from './validateMap.js';

export interface WorldGenOptions {
  seed: string | number;
  corpTheme?: CorpTheme;
  orientationDeg?: MapOrientationDeg;
  /** Optional override for QA/testing; if omitted, ~45% of seeds include the Inner-City Bulkhead Wall. */
  hasBulkhead?: boolean;
}

const HALF_SIZE = OUTER_LAYER_MAP_SIZE_M * 0.5; // 270m
const NAV_CELL_SIZE = 2.0;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 0x9e3779b9;
}

function createRng(seedStr: string): () => number {
  let a = hashSeed(seedStr);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function segmentRotationY(dx: number, dz: number): number {
  return Math.atan2(-dz, dx);
}

function intersectSegments(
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

function polygonInradius(poly: readonly Vec2[]): number {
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

function polygonMinEdgeLength(poly: readonly Vec2[]): number {
  let minL = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < minL) minL = len;
  }
  return minL;
}

function splitConvexPolygon(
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

function subdivideBSP(
  sector: Vec2[],
  rng: () => number,
  depth: number,
  cfg: {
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
  },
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

/**
 * Builds perimeter walls & 2-3 entries (clean GATEs + optional blown-out rubble BREACH) for a mega-COMPOUND.
 */
function buildCompoundPerimeter(
  blockId: string,
  poly: Vec2[],
  corpTheme: CorpTheme,
  arteries: readonly MapArtery[],
  allowBreach: boolean,
  rng: () => number
): { walls: MapColliderBlock[]; gates: CompoundGate[] } {
  const wallPoly = insetConvexPolygon(poly, 2.0);
  if (wallPoly.length < 3) return { walls: [], gates: [] };

  const n = wallPoly.length;
  const wallThickness = corpTheme === 'VANGUARD' ? 2.6 : 2.1;
  const wallHeight = corpTheme === 'KUROGANE' ? 6.2 : corpTheme === 'VANGUARD' ? 6.0 : 5.6;
  const meshId = `compound_wall_${corpTheme.toLowerCase()}`;

  interface EdgeInfo {
    idx: number;
    a: Vec2;
    b: Vec2;
    len: number;
    mid: Vec2;
    outNx: number;
    outNz: number;
    score: number;
  }

  const edges: EdgeInfo[] = [];
  for (let i = 0; i < n; i++) {
    const a = wallPoly[i];
    const b = wallPoly[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const outNx = dz / len;
    const outNz = -dx / len;
    const mid: Vec2 = { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };
    const probeX = mid.x + outNx * 11;
    const probeZ = mid.z + outNz * 11;

    let score = len;
    if (probeZ < -238 || probeZ > 240 || Math.abs(probeX) > 248) {
      score -= 120;
    }
    for (const art of arteries) {
      for (let k = 0; k < art.points.length - 1; k++) {
        const d = distancePointToSegment(
          probeX,
          probeZ,
          art.points[k].x,
          art.points[k].z,
          art.points[k + 1].x,
          art.points[k + 1].z
        );
        if (d < art.width * 0.5 + 8) score -= 50;
      }
    }
    edges.push({ idx: i, a, b, len, mid, outNx, outNz, score });
  }

  const area = polygonArea(wallPoly);
  const desiredGates = area >= 8500 ? 3 : 2;
  const gateCandidates = edges.filter((e) => e.len >= 20).sort((a, b) => b.score - a.score);
  const gateEdgeSet = new Set<number>();
  const gates: CompoundGate[] = [];

  for (const cand of gateCandidates) {
    if (gateEdgeSet.size >= desiredGates) break;
    if (gateEdgeSet.size >= 1 && cand.score < -40) continue;
    gateEdgeSet.add(cand.idx);
    const isBreach = allowBreach && gates.length === 1 && cand.len >= 26;
    const gateWidth = isBreach
      ? round2(randRange(rng, 11.5, 13.5))
      : round2(randRange(rng, 8.5, 10.2));
    gates.push({
      id: `${blockId}_${isBreach ? 'breach' : 'gate'}_${gates.length + 1}`,
      kind: isBreach ? 'BREACH' : 'GATE',
      x: round2(cand.mid.x),
      z: round2(cand.mid.z),
      width: gateWidth,
      normalX: round2(cand.outNx),
      normalZ: round2(cand.outNz),
    });
  }

  if (gates.length === 0 && edges.length > 0) {
    const longest = [...edges].sort((a, b) => b.len - a.len)[0];
    gateEdgeSet.add(longest.idx);
    gates.push({
      id: `${blockId}_gate_1`,
      kind: 'GATE',
      x: round2(longest.mid.x),
      z: round2(longest.mid.z),
      width: round2(Math.min(8.5, longest.len * 0.55)),
      normalX: round2(longest.outNx),
      normalZ: round2(longest.outNz),
    });
  }

  const cornerTrim: number[] = new Array(n).fill(1.5);
  for (let i = 0; i < n; i++) {
    const prev = wallPoly[(i - 1 + n) % n];
    const curr = wallPoly[i];
    const next = wallPoly[(i + 1) % n];
    const ux = prev.x - curr.x;
    const uz = prev.z - curr.z;
    const vx = next.x - curr.x;
    const vz = next.z - curr.z;
    const uLen = Math.hypot(ux, uz);
    const vLen = Math.hypot(vx, vz);
    if (uLen < 1e-4 || vLen < 1e-4) continue;
    const cosTheta = clamp((ux * vx + uz * vz) / (uLen * vLen), -0.96, 0.96);
    const halfTheta = Math.acos(cosTheta) * 0.5;
    const tanHalf = Math.max(0.15, Math.tan(halfTheta));
    cornerTrim[i] = clamp((wallThickness * 0.5) / tanHalf + 0.35, 0.75, 7.0);
  }

  const walls: MapColliderBlock[] = [];
  let segSeq = 1;
  for (const e of edges) {
    const tStart = cornerTrim[e.idx];
    const tEnd = cornerTrim[(e.idx + 1) % n];
    const usableStart = tStart;
    const usableEnd = e.len - tEnd;
    if (usableEnd - usableStart < 2.5) continue;

    const ux = (e.b.x - e.a.x) / e.len;
    const uz = (e.b.z - e.a.z) / e.len;
    const rotY = segmentRotationY(ux, uz);

    const gateIdx = [...gateEdgeSet].indexOf(e.idx);
    const gate = gateIdx >= 0 ? gates[gateIdx] : undefined;
    const subSpans: Array<[number, number]> = [];
    if (gate) {
      const midS = e.len * 0.5;
      const gHalf = gate.width * 0.5;
      if (midS - gHalf - usableStart >= 2.2) subSpans.push([usableStart, midS - gHalf]);
      if (usableEnd - (midS + gHalf) >= 2.2) subSpans.push([midS + gHalf, usableEnd]);
    } else {
      subSpans.push([usableStart, usableEnd]);
    }

    for (let [s0, s1] of subSpans) {
      let candidate: MapColliderBlock | null = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        const segLen = s1 - s0;
        if (segLen < 2.0) {
          candidate = null;
          break;
        }
        const mid = (s0 + s1) * 0.5;
        const blk: MapColliderBlock = {
          id: `${blockId}_w${segSeq}`,
          meshId,
          x: round2(e.a.x + ux * mid),
          z: round2(e.a.z + uz * mid),
          width: round2(segLen),
          depth: wallThickness,
          visualHeight: wallHeight,
          rotationY: rotY,
          coverType: 'FULL_WALL',
        };
        const obb = getBlockOBB(blk);
        const overlaps = walls.some((w) => obbsStrictOverlap(obb, getBlockOBB(w), 5e-3));
        if (!overlaps) {
          candidate = blk;
          break;
        }
        s0 += 0.6;
        s1 -= 0.6;
      }
      if (candidate) {
        segSeq++;
        walls.push(candidate);
      }
    }
  }

  return { walls, gates };
}

function buildEdgeBoundary(
  side: 'N' | 'S' | 'E' | 'W',
  kind: BoundaryKind,
  rng: () => number,
  blocks: MapColliderBlock[]
): void {
  const isHoriz = side === 'N' || side === 'S';
  const sign = side === 'N' || side === 'W' ? -1 : 1;

  if (kind === 'BULKHEAD') {
    const segCount = 6;
    const segW = OUTER_LAYER_MAP_SIZE_M / segCount;
    for (let i = 0; i < segCount; i++) {
      const cx = -HALF_SIZE + (i + 0.5) * segW;
      blocks.push({
        id: `bulkhead_wall_${i + 1}`,
        meshId: 'bulkhead_bastion_wall',
        x: round2(cx),
        z: -263,
        width: round2(segW - 0.1),
        depth: 13.8,
        visualHeight: 24.0,
        rotationY: 0,
        coverType: 'FULL_WALL',
      });
      if (i > 0) {
        blocks.push({
          id: `bulkhead_buttress_${i}`,
          meshId: 'bulkhead_buttress',
          x: round2(-HALF_SIZE + i * segW),
          z: -253.5,
          width: 16,
          depth: 4.8,
          visualHeight: 18.0,
          rotationY: 0,
          coverType: 'FULL_WALL',
        });
      }
    }
    return;
  }

  const spanStart = isHoriz ? -262 : -255;
  const spanEnd = isHoriz ? 262 : 255;
  const totalSpan = spanEnd - spanStart;
  const segCount = 6;
  const segLen = totalSpan / segCount;
  const meshBase =
    kind === 'COLLAPSE_BLOCKADE'
      ? 'collapse_rubble_wall'
      : kind === 'JACKKNIFED_CONVOY'
        ? 'convoy_wreck_barrier'
        : 'quarantine_perimeter_wall';

  for (let i = 0; i < segCount; i++) {
    const centerAlong = spanStart + (i + 0.5) * segLen;
    const thickness =
      kind === 'COLLAPSE_BLOCKADE'
        ? round2(randRange(rng, 5.5, 9.0))
        : kind === 'JACKKNIFED_CONVOY'
          ? round2(randRange(rng, 4.8, 7.2))
          : 5.5;
    const edgePos = sign * (HALF_SIZE - thickness * 0.5 - 0.2);

    blocks.push({
      id: `bound_${side.toLowerCase()}_${i + 1}`,
      meshId: meshBase,
      x: round2(isHoriz ? centerAlong : edgePos),
      z: round2(isHoriz ? edgePos : centerAlong),
      width: round2(isHoriz ? segLen - 0.3 : thickness),
      depth: round2(isHoriz ? thickness : segLen - 0.3),
      visualHeight: kind === 'COLLAPSE_BLOCKADE' ? 9.5 : 6.5,
      rotationY: 0,
      coverType: 'FULL_WALL',
    });

    if ((kind === 'COLLAPSE_BLOCKADE' || kind === 'JACKKNIFED_CONVOY') && i % 2 === 1) {
      const spurDepth = round2(randRange(rng, 3.0, 5.0));
      const spurPos = sign * (HALF_SIZE - thickness - spurDepth * 0.5 - 0.8);
      blocks.push({
        id: `bound_${side.toLowerCase()}_debris_${i}`,
        meshId: kind === 'COLLAPSE_BLOCKADE' ? 'rubble_pile_edge' : 'jackknifed_hauler',
        x: round2(isHoriz ? centerAlong + randRange(rng, -12, 12) : spurPos),
        z: round2(isHoriz ? spurPos : centerAlong + randRange(rng, -12, 12)),
        width: round2(isHoriz ? randRange(rng, 10, 16) : spurDepth),
        depth: round2(isHoriz ? spurDepth : randRange(rng, 10, 16)),
        visualHeight: 2.2,
        rotationY: randRange(rng, -0.25, 0.25),
        coverType: 'MID_COVER',
      });
    }
  }
}

function rotateCardinal(side: CardinalSide, deg: MapOrientationDeg): CardinalSide {
  const order: CardinalSide[] = ['N', 'E', 'S', 'W'];
  const idx = order.indexOf(side);
  return order[(idx + (deg / 90)) % 4];
}

/**
 * Generates a deterministic 540m x 540m Outer Layer organic city layout (Phase 4A v3).
 * - Open at-grade ruined Highway & Freight Rail with intermittent wrecks/medians & natural intersections (NO overpasses).
 * - Optional Inner-City Bulkhead Wall (~45% of seeds) vs chaotic collapse/convoy boundaries on all 4 edges.
 * - Abandoned Evacuation Checkpoint at the highway mouth.
 * - 3-5 Mega-COMPOUND super-blocks (with gates + blown-out breaches) + organic STREET blocks.
 * - 2-4 monumental CITY_UTILITIES sites (ventilation fan shafts, turbine wells, incinerator pits,
 *   sinkhole chasms, substation yards, pipe manifold hubs, cargo gantry yards, cooling basins).
 * - 2-3 visual-only Overhead Industrial Pipe Runs (y > 4m) connecting utilities to compounds / bulkhead.
 */
export function generateOuterLayerMap(options: WorldGenOptions): MapDefinition {
  const seedStr = String(options.seed);
  const corpTheme: CorpTheme = options.corpTheme ?? 'KUROGANE';
  const orientationDeg: MapOrientationDeg = options.orientationDeg ?? 0;

  const rng = createRng(`neon-extract:4a-v3:${seedStr}`);
  const corpRng = createRng(`neon-extract:4a-v3:${seedStr}:${corpTheme}`);

  const blocks: MapColliderBlock[] = [];

  // ---------------------------------------------------------------------------
  // 1. Macro-Boundaries: Optional Bulkhead + Chaotic Outer-District Blockages
  // ---------------------------------------------------------------------------
  const hasBulkhead = options.hasBulkhead !== undefined ? options.hasBulkhead : rng() < 0.45;
  const chaoticKinds: BoundaryKind[] = ['COLLAPSE_BLOCKADE', 'JACKKNIFED_CONVOY', 'QUARANTINE_WALL'];
  const pickChaotic = (): BoundaryKind => chaoticKinds[Math.floor(rng() * chaoticKinds.length)];

  const canonicalBoundaries: Record<CardinalSide, BoundaryKind> = {
    N: hasBulkhead ? 'BULKHEAD' : pickChaotic(),
    S: pickChaotic(),
    E: pickChaotic(),
    W: pickChaotic(),
  };

  buildEdgeBoundary('N', canonicalBoundaries.N, rng, blocks);
  buildEdgeBoundary('S', canonicalBoundaries.S, rng, blocks);
  buildEdgeBoundary('W', canonicalBoundaries.W, rng, blocks);
  buildEdgeBoundary('E', canonicalBoundaries.E, rng, blocks);

  // ---------------------------------------------------------------------------
  // 2. Open At-Grade Arteries (NO OVERPASS): Ruined Highway + Optional Freight Rail
  // ---------------------------------------------------------------------------
  const arteries: MapArtery[] = [];
  const crossings: ArteryCrossing[] = [];

  const highwayWidth = round2(randRange(rng, 22, 26));
  const x1 = round2(randRange(rng, -105, -45));
  const x2 = round2(randRange(rng, 45, 105));
  const z0 = round2(randRange(rng, -52, 46));
  const z1 = round2(clamp(z0 + randRange(rng, -40, 40), -68, 60));
  const z2 = round2(clamp(z1 + randRange(rng, -40, 40), -68, 60));
  const z3 = round2(clamp(z2 + randRange(rng, -40, 40), -52, 50));

  const hwyPoints: Vec2[] = [
    { x: -260, z: z0 },
    { x: x1, z: z1 },
    { x: x2, z: z2 },
    { x: 260, z: z3 },
  ];
  const highway: MapArtery = {
    id: 'artery_highway',
    kind: 'HIGHWAY',
    width: highwayWidth,
    elevationY: 0,
    points: hwyPoints,
  };
  arteries.push(highway);

  const hasFreightRail = rng() < 0.78;
  let rail: MapArtery | null = null;
  let railHwyHit: { x: number; z: number; hwySegIdx: number; railT: number; hwySegT: number } | null =
    null;

  if (hasFreightRail) {
    const railWidth = round2(randRange(rng, 14, 17));
    const railDir = rng() < 0.5 ? 1 : -1;
    const xTop = round2(randRange(rng, -110, 110));
    const xBot = round2(clamp(xTop + railDir * randRange(rng, 90, 175), -160, 160));
    const railA: Vec2 = { x: xTop, z: -248 };
    const railB: Vec2 = { x: xBot, z: 256 };

    rail = {
      id: 'artery_freight_rail',
      kind: 'FREIGHT_RAIL',
      width: railWidth,
      elevationY: 0,
      points: [railA, railB],
    };
    arteries.push(rail);

    for (let s = 0; s < hwyPoints.length - 1; s++) {
      const hit = intersectSegments(hwyPoints[s], hwyPoints[s + 1], railA, railB);
      if (hit) {
        railHwyHit = { x: hit.x, z: hit.z, hwySegIdx: s, hwySegT: hit.t, railT: hit.u };
        break;
      }
    }
  }

  let crossingSeq = 1;
  let coverSeq = 1;

  for (let s = 0; s < hwyPoints.length - 1; s++) {
    const a = hwyPoints[s];
    const b = hwyPoints[s + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / segLen;
    const uz = (b.z - a.z) / segLen;
    const nx = -uz;
    const nz = ux;
    const rotY = segmentRotationY(ux, uz);

    const intDist = segLen * randRange(rng, 0.42, 0.58);
    crossings.push({
      id: `hwy_int_${crossingSeq++}`,
      arteryId: highway.id,
      kind: 'INTERSECTION',
      x: round2(a.x + ux * intDist),
      z: round2(a.z + uz * intDist),
      width: 20.0,
      length: round2(highway.width + 4.0),
      rotationY: rotY,
    });

    for (let d = 28; d < segLen - 28; d += randRange(rng, 32, 44)) {
      if (Math.abs(d - intDist) < 18) continue;
      if (rail && railHwyHit && railHwyHit.hwySegIdx === s) {
        if (Math.abs(d - railHwyHit.hwySegT * segLen) < 22) continue;
      }
      blocks.push({
        id: `hwy_median_${coverSeq++}`,
        meshId: 'highway_median_barrier',
        x: round2(a.x + ux * d),
        z: round2(a.z + uz * d),
        width: round2(randRange(rng, 9.0, 13.0)),
        depth: 1.4,
        visualHeight: 1.1,
        rotationY: rotY,
        coverType: 'LOW_COVER',
      });
      if (rng() < 0.6) {
        const laneOff = (rng() < 0.5 ? 1 : -1) * randRange(rng, 4.5, 6.8);
        blocks.push({
          id: `hwy_wreck_${coverSeq++}`,
          meshId: 'highway_convoy_wreck',
          x: round2(a.x + ux * (d + randRange(rng, -4, 4)) + nx * laneOff),
          z: round2(a.z + uz * (d + randRange(rng, -4, 4)) + nz * laneOff),
          width: round2(randRange(rng, 5.2, 7.6)),
          depth: 2.5,
          visualHeight: 1.9,
          rotationY: rotY + randRange(rng, -0.35, 0.35),
          coverType: 'MID_COVER',
        });
      }
    }
  }

  // Abandoned Evacuation Checkpoint at one mouth of the Highway
  const cpOnWest = canonicalBoundaries.W === 'JACKKNIFED_CONVOY' || (canonicalBoundaries.E !== 'JACKKNIFED_CONVOY' && rng() < 0.5);
  const cpSegA = cpOnWest ? hwyPoints[0] : hwyPoints[3];
  const cpSegB = cpOnWest ? hwyPoints[1] : hwyPoints[2];
  const cpLen = Math.hypot(cpSegB.x - cpSegA.x, cpSegB.z - cpSegA.z);
  const cpUx = (cpSegB.x - cpSegA.x) / cpLen;
  const cpUz = (cpSegB.z - cpSegA.z) / cpLen;
  const cpNx = -cpUz;
  const cpNz = cpUx;
  const cpRot = segmentRotationY(cpUx, cpUz);
  const cpX = round2(cpSegA.x + cpUx * 26);
  const cpZ = round2(cpSegA.z + cpUz * 26);

  const evacCheckpoint: EvacCheckpoint = {
    id: 'evac_checkpoint_hwy',
    x: cpX,
    z: cpZ,
    width: round2(highway.width + 8.0),
    length: 30.0,
    rotationY: cpRot,
    edge: cpOnWest ? 'W' : 'E',
  };

  for (const sideSign of [-1, 1]) {
    blocks.push({
      id: `evac_booth_${sideSign > 0 ? 'a' : 'b'}`,
      meshId: 'evac_scanner_booth',
      x: round2(cpX + cpNx * sideSign * (highway.width * 0.42)),
      z: round2(cpZ + cpNz * sideSign * (highway.width * 0.42)),
      width: 6.5,
      depth: 2.8,
      visualHeight: 2.4,
      rotationY: cpRot,
      coverType: 'MID_COVER',
    });
  }

  if (rail) {
    const a = rail.points[0];
    const b = rail.points[1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / segLen;
    const uz = (b.z - a.z) / segLen;
    const rotY = segmentRotationY(ux, uz);
    const intDist = railHwyHit ? railHwyHit.railT * segLen : segLen * 0.5;

    const railCrossDists = [
      clamp(intDist * 0.48, 50, intDist - 36),
      clamp(intDist + (segLen - intDist) * 0.52, intDist + 36, segLen - 50),
    ];
    for (const dist of railCrossDists) {
      crossings.push({
        id: `rail_xing_${crossingSeq++}`,
        arteryId: rail.id,
        kind: 'GRADE_CROSSING',
        x: round2(a.x + ux * dist),
        z: round2(a.z + uz * dist),
        width: 18.0,
        length: round2(rail.width + 4.0),
        rotationY: rotY,
      });
    }

    for (let d = 34; d < segLen - 34; d += randRange(rng, 34, 48)) {
      if (Math.abs(d - intDist) < 26) continue;
      if (railCrossDists.some((cd) => Math.abs(d - cd) < 20)) continue;
      blocks.push({
        id: `rail_boxcar_${coverSeq++}`,
        meshId: 'derailed_freight_car',
        x: round2(a.x + ux * d),
        z: round2(a.z + uz * d),
        width: round2(randRange(rng, 12.5, 16.5)),
        depth: 3.4,
        visualHeight: 2.5,
        rotationY: rotY + randRange(rng, -0.14, 0.14),
        coverType: 'MID_COVER',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Two-Tier Organic Carving
  // ---------------------------------------------------------------------------
  const playableRect: Vec2[] = [
    { x: -248, z: hasBulkhead ? -240 : -246 },
    { x: 248, z: hasBulkhead ? -240 : -246 },
    { x: 248, z: 246 },
    { x: -248, z: 246 },
  ];

  const tilt1 = randRange(rng, -0.09, 0.09);
  const tilt2 = randRange(rng, -0.09, 0.09);
  const [midEast, westStrip] = splitConvexPolygon(
    playableRect,
    { x: x1, z: z1 },
    Math.cos(tilt1),
    Math.sin(tilt1),
    11.0
  );
  const [eastStrip, midStrip] = splitConvexPolygon(
    midEast,
    { x: x2, z: z2 },
    Math.cos(tilt2),
    Math.sin(tilt2),
    11.0
  );

  const stripSpecs: Array<{ poly: Vec2[]; segIdx: number }> = [
    { poly: westStrip, segIdx: 0 },
    { poly: midStrip, segIdx: 1 },
    { poly: eastStrip, segIdx: 2 },
  ];

  let macroSectors: Vec2[][] = [];
  const hwyRoadGap = highway.width + 14.0;
  for (const spec of stripSpecs) {
    if (spec.poly.length < 3) continue;
    const a = hwyPoints[spec.segIdx];
    const b = hwyPoints[spec.segIdx + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const [southHalf, northHalf] = splitConvexPolygon(spec.poly, a, nx, nz, hwyRoadGap);
    if (northHalf.length >= 3) macroSectors.push(northHalf);
    if (southHalf.length >= 3) macroSectors.push(southHalf);
  }

  if (rail) {
    const a = rail.points[0];
    const b = rail.points[1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const railRoadGap = rail.width + 14.0;
    const splitSectors: Vec2[][] = [];
    for (const sec of macroSectors) {
      const [sideA, sideB] = splitConvexPolygon(sec, a, nx, nz, railRoadGap);
      if (sideA.length >= 3) splitSectors.push(sideA);
      if (sideB.length >= 3) splitSectors.push(sideB);
    }
    macroSectors = splitSectors;
  }

  const superBlocks: Vec2[][] = [];
  for (const sec of macroSectors) {
    subdivideBSP(
      sec,
      rng,
      0,
      {
        minArea: 4200,
        minInradius: 24,
        maxTargetAreaMin: 9000,
        maxTargetAreaMax: 14500,
        maxTargetSpanMin: 125,
        maxTargetSpanMax: 165,
        minSplitExtent: 105,
        gapMin: 10.5,
        gapMax: 13.0,
        maxDepth: 3,
      },
      superBlocks
    );
  }

  interface SuperDraft {
    idx: number;
    poly: Vec2[];
    centroid: Vec2;
    area: number;
    inradius: number;
    bulkheadProximity: number;
    role: 'COMPOUND' | 'CITY_UTILITY' | 'STREET_PARENT';
  }

  const superDrafts: SuperDraft[] = superBlocks
    .map((poly, idx) => {
      const inset = insetConvexPolygon(poly, 0.8);
      if (inset.length < 3 || !isConvexPolygon(inset)) return null;
      const c = polygonCentroid(inset);
      return {
        idx,
        poly: inset.map((p) => ({ x: round2(p.x), z: round2(p.z) })),
        centroid: { x: round2(c.x), z: round2(c.z) },
        area: round2(polygonArea(inset)),
        inradius: polygonInradius(inset),
        bulkheadProximity: clamp((246 - c.z) / 490, 0, 1),
        role: 'STREET_PARENT' as SuperDraft['role'],
      };
    })
    .filter((d): d is SuperDraft => d !== null);

  // ---------------------------------------------------------------------------
  // 4. Select 3-5 Mega-COMPOUND Super-Blocks
  // ---------------------------------------------------------------------------
  const targetCompounds = corpTheme === 'VANGUARD' ? 5 : corpTheme === 'KUROGANE' ? 4 : corpRng() < 0.5 ? 4 : 3;
  const compoundPool = [...superDrafts]
    .filter((d) => d.area >= 4800 && d.inradius >= 24)
    .sort((a, b) => {
      const bhBiasA = hasBulkhead ? a.bulkheadProximity * 0.35 : 0;
      const bhBiasB = hasBulkhead ? b.bulkheadProximity * 0.35 : 0;
      return bhBiasB + (b.area / 14000) * 0.65 - (bhBiasA + (a.area / 14000) * 0.65);
    });

  const selectedCompounds: SuperDraft[] = [];
  for (const cand of compoundPool) {
    if (selectedCompounds.length >= targetCompounds) break;
    const tooClose = selectedCompounds.some(
      (s) => Math.hypot(s.centroid.x - cand.centroid.x, s.centroid.z - cand.centroid.z) < 125
    );
    if (!tooClose) {
      cand.role = 'COMPOUND';
      selectedCompounds.push(cand);
    }
  }
  for (const cand of compoundPool) {
    if (selectedCompounds.length >= Math.min(3, compoundPool.length)) break;
    if (cand.role === 'COMPOUND') continue;
    cand.role = 'COMPOUND';
    selectedCompounds.push(cand);
  }

  // ---------------------------------------------------------------------------
  // 5. Select 2-4 Monumental CITY_UTILITIES Sites
  // ---------------------------------------------------------------------------
  const cityUtilities: CityUtilitySite[] = [];
  const primaryComp = selectedCompounds[0];

  const utilityPalette: CityUtilityKind[] =
    corpTheme === 'AEGIS'
      ? ['TURBINE_WELL', 'SUBSTATION_YARD', 'VENTILATION_SHAFT', 'COOLING_BASIN']
      : corpTheme === 'VANGUARD'
        ? [
            'INCINERATOR_PIT',
            rail ? 'CARGO_GANTRY_YARD' : 'VENTILATION_SHAFT',
            'VENTILATION_SHAFT',
            'SINKHOLE_CHASM',
          ]
        : ['VENTILATION_SHAFT', 'PIPE_MANIFOLD_HUB', 'COOLING_BASIN', 'SINKHOLE_CHASM'];

  const utilPool = superDrafts
    .filter((d) => d.role === 'STREET_PARENT' && d.inradius >= 23)
    .sort((a, b) => {
      if (corpTheme === 'AEGIS' && primaryComp) {
        const da = Math.hypot(a.centroid.x - primaryComp.centroid.x, a.centroid.z - primaryComp.centroid.z);
        const db = Math.hypot(b.centroid.x - primaryComp.centroid.x, b.centroid.z - primaryComp.centroid.z);
        return da - db;
      }
      return b.inradius - a.inradius;
    });

  const targetUtilities = Math.min(rng() < 0.55 ? 4 : 3, utilPool.length);

  for (const cand of utilPool) {
    if (cityUtilities.length >= targetUtilities) break;
    const tooClose = cityUtilities.some(
      (v) => Math.hypot(v.x - cand.centroid.x, v.z - cand.centroid.z) < 115
    );
    if (tooClose) continue;

    cand.role = 'CITY_UTILITY';
    const kind = utilityPalette[cityUtilities.length % utilityPalette.length];
    const outerRadius = round2(clamp(cand.inradius - 3.0, 20, 38));
    const isPit =
      kind === 'VENTILATION_SHAFT' ||
      kind === 'TURBINE_WELL' ||
      kind === 'INCINERATOR_PIT' ||
      kind === 'SINKHOLE_CHASM';
    const pitRadius = isPit ? round2(clamp(outerRadius * 0.56, 11, 21)) : 0;
    const depthY =
      kind === 'VENTILATION_SHAFT'
        ? -22
        : kind === 'TURBINE_WELL'
          ? -16
          : kind === 'INCINERATOR_PIT'
            ? -14
            : kind === 'SINKHOLE_CHASM'
              ? -14
              : kind === 'COOLING_BASIN'
                ? -1.5
                : 0;
    const bladeCount =
      kind === 'VENTILATION_SHAFT' ? 6 : kind === 'TURBINE_WELL' ? 10 : undefined;

    const utilId = `util_${cityUtilities.length + 1}_${kind.toLowerCase()}`;
    cityUtilities.push({
      id: utilId,
      kind,
      x: cand.centroid.x,
      z: cand.centroid.z,
      radius: outerRadius,
      pitRadius,
      depthY,
      ...(bladeCount ? { bladeCount } : {}),
      polygon: cand.poly,
    });

    if (isPit && pitRadius > 0) {
      const boxSpan = round2(pitRadius * 1.48);
      blocks.push(
        {
          id: `${utilId}_rim_a`,
          meshId: 'pit_void_barrier',
          x: cand.centroid.x,
          z: cand.centroid.z,
          width: boxSpan,
          depth: boxSpan,
          visualHeight: 1.0,
          rotationY: 0,
          coverType: 'LOW_COVER',
        },
        {
          id: `${utilId}_rim_b`,
          meshId: 'pit_void_barrier',
          x: cand.centroid.x,
          z: cand.centroid.z,
          width: boxSpan,
          depth: boxSpan,
          visualHeight: 1.0,
          rotationY: Math.PI / 4,
          coverType: 'LOW_COVER',
        }
      );
    } else if (kind === 'PIPE_MANIFOLD_HUB') {
      const off = round2(Math.min(11, outerRadius * 0.42));
      const piers: Array<[number, number]> = [
        [-off, -off],
        [off, -off],
        [off, off],
        [-off, off],
      ];
      piers.forEach(([px, pz], idx) => {
        blocks.push({
          id: `${utilId}_pier_${idx + 1}`,
          meshId: 'manifold_support_pier',
          x: round2(cand.centroid.x + px),
          z: round2(cand.centroid.z + pz),
          width: 3.2,
          depth: 3.2,
          visualHeight: 7.5,
          rotationY: 0,
          coverType: 'FULL_WALL',
        });
      });
    } else if (kind === 'SUBSTATION_YARD') {
      for (let row = -1; row <= 1; row++) {
        blocks.push({
          id: `${utilId}_xfmr_${row + 2}`,
          meshId: 'substation_transformer',
          x: cand.centroid.x,
          z: round2(cand.centroid.z + row * 9.5),
          width: 9.0,
          depth: 2.8,
          visualHeight: 2.2,
          rotationY: 0,
          coverType: 'MID_COVER',
        });
      }
    } else if (kind === 'CARGO_GANTRY_YARD') {
      for (const sx of [-10, 10]) {
        blocks.push({
          id: `${utilId}_cargo_${sx < 0 ? 'w' : 'e'}`,
          meshId: 'gantry_container_stack',
          x: round2(cand.centroid.x + sx),
          z: cand.centroid.z,
          width: 3.0,
          depth: 11.0,
          visualHeight: 2.6,
          rotationY: 0,
          coverType: 'MID_COVER',
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Overhead Industrial Pipe Runs (y > 4m Visual-Only Infrastructure)
  // ---------------------------------------------------------------------------
  const overheadPipes: OverheadPipeRun[] = [];
  const pipeKinds: OverheadPipeRun['kind'][] = ['STEAM_CONDUIT', 'COOLANT_MAIN', 'POWER_TRUSS'];

  const addPipeRun = (from: Vec2, to: Vec2, kind: OverheadPipeRun['kind'], elevY: number) => {
    const mid: Vec2 =
      Math.abs(to.x - from.x) > Math.abs(to.z - from.z)
        ? { x: round2((from.x + to.x) * 0.5), z: round2(from.z) }
        : { x: round2(from.x), z: round2((from.z + to.z) * 0.5) };
    const mid2: Vec2 =
      Math.abs(to.x - from.x) > Math.abs(to.z - from.z)
        ? { x: mid.x, z: round2(to.z) }
        : { x: round2(to.x), z: mid.z };
    overheadPipes.push({
      id: `pipe_${overheadPipes.length + 1}_${kind.toLowerCase()}`,
      kind,
      elevationY: elevY,
      width: 3.4,
      points: [
        { x: round2(from.x), z: round2(from.z) },
        mid,
        mid2,
        { x: round2(to.x), z: round2(to.z) },
      ],
    });
  };

  for (let i = 0; i < Math.min(2, cityUtilities.length); i++) {
    const u = cityUtilities[i];
    if (selectedCompounds.length === 0) break;
    const nearestComp = [...selectedCompounds].sort(
      (a, b) =>
        Math.hypot(a.centroid.x - u.x, a.centroid.z - u.z) -
        Math.hypot(b.centroid.x - u.x, b.centroid.z - u.z)
    )[0];
    addPipeRun(
      { x: u.x, z: u.z },
      nearestComp.centroid,
      pipeKinds[i % pipeKinds.length],
      round2(randRange(rng, 5.5, 7.2))
    );
  }

  if (cityUtilities.length >= 1 && hasBulkhead) {
    const northUtil = [...cityUtilities].sort((a, b) => a.z - b.z)[0];
    addPipeRun(
      { x: northUtil.x, z: northUtil.z },
      { x: northUtil.x, z: -256 },
      'POWER_TRUSS',
      7.5
    );
  } else if (cityUtilities.length >= 2) {
    addPipeRun(
      { x: cityUtilities[0].x, z: cityUtilities[0].z },
      { x: cityUtilities[cityUtilities.length - 1].x, z: cityUtilities[cityUtilities.length - 1].z },
      'COOLANT_MAIN',
      6.4
    );
  }

  // ---------------------------------------------------------------------------
  // 7. Finalize CityBlocks
  // ---------------------------------------------------------------------------
  const cityBlocks: CityBlock[] = [];
  let blockSeq = 1;

  selectedCompounds.forEach((comp, idx) => {
    const id = `cmp_${String(blockSeq++).padStart(2, '0')}`;
    const allowBreach = idx === 0 || (selectedCompounds.length >= 4 && idx === 2);
    const { walls, gates } = buildCompoundPerimeter(
      id,
      comp.poly,
      corpTheme,
      arteries,
      allowBreach,
      corpRng
    );
    blocks.push(...walls);
    cityBlocks.push({
      id,
      archetype: 'COMPOUND',
      polygon: comp.poly,
      centroid: comp.centroid,
      area: comp.area,
      corpTheme,
      gates,
    });
  });

  for (const parent of superDrafts) {
    if (parent.role !== 'STREET_PARENT') continue;
    const finePolys: Vec2[][] = [];
    subdivideBSP(
      parent.poly,
      rng,
      0,
      {
        minArea: 1200,
        minInradius: 11,
        maxTargetAreaMin: 2800,
        maxTargetAreaMax: 4400,
        maxTargetSpanMin: 68,
        maxTargetSpanMax: 88,
        minSplitExtent: 48,
        gapMin: 7.5,
        gapMax: 9.5,
        maxDepth: 4,
      },
      finePolys
    );

    for (const poly of finePolys) {
      const inset = insetConvexPolygon(poly, 0.6);
      if (
        inset.length >= 3 &&
        isConvexPolygon(inset) &&
        polygonArea(inset) >= 950 &&
        polygonInradius(inset) >= 10 &&
        polygonMinEdgeLength(inset) >= 10
      ) {
        const rounded = inset.map((p) => ({ x: round2(p.x), z: round2(p.z) }));
        const c = polygonCentroid(rounded);
        cityBlocks.push({
          id: `str_${String(blockSeq++).padStart(2, '0')}`,
          archetype: 'STREET',
          polygon: rounded,
          centroid: { x: round2(c.x), z: round2(c.z) },
          area: round2(polygonArea(rounded)),
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 8. Place Verified Walkable Zones & 2-4 Reserved Objective Anchors
  // ---------------------------------------------------------------------------
  const tempMapForNav: MapDefinition = {
    id: 'tmp',
    version: 2,
    bounds: { width: OUTER_LAYER_MAP_SIZE_M, depth: OUTER_LAYER_MAP_SIZE_M },
    navGridCellSize: NAV_CELL_SIZE,
    blocks,
    zones: [],
    lootSpawns: [],
  };
  const nav = rasterizeNavGrid(tempMapForNav, 1.0, true);

  const snapWalkable = (wx: number, wz: number, maxRadius = 24): Vec2 => {
    const start = worldToGrid(wx, wz, nav);
    const idx0 = start.row * nav.cols + start.col;
    if (nav.blocked[idx0] === 0) {
      const p = gridToWorld(start.col, start.row, nav);
      return { x: round2(p.x), z: round2(p.z) };
    }
    for (let r = 1; r <= maxRadius; r++) {
      for (let dr = -r; dr <= r; dr++) {
        for (let dc = -r; dc <= r; dc++) {
          if (Math.abs(dr) !== r && Math.abs(dc) !== r) continue;
          const nc = start.col + dc;
          const nr = start.row + dr;
          if (nc >= 1 && nc < nav.cols - 1 && nr >= 1 && nr < nav.rows - 1) {
            if (nav.blocked[nr * nav.cols + nc] === 0) {
              const p = gridToWorld(nc, nr, nav);
              return { x: round2(p.x), z: round2(p.z) };
            }
          }
        }
      }
    }
    return { x: round2(wx), z: round2(wz) };
  };

  const zones: MapZone[] = [];
  const spawnXs = [-190, -65, 65, 190];
  for (let i = 0; i < spawnXs.length; i++) {
    const p = snapWalkable(spawnXs[i], 250);
    zones.push({ id: `spawn_${i + 1}`, type: 'SPAWN_AIRLOCK', x: p.x, z: p.z, radius: 4.0 });
  }

  const extractTargets: Array<{ id: string; x: number; z: number }> = [
    { id: 'extract_n', x: 0, z: hasBulkhead ? -242 : -248 },
    { id: 'extract_w', x: -246, z: -130 },
    { id: 'extract_e', x: 246, z: -130 },
  ];
  for (const et of extractTargets) {
    const p = snapWalkable(et.x, et.z);
    zones.push({ id: et.id, type: 'EXTRACTION_PAD', x: p.x, z: p.z, radius: 5.0 });
  }

  const objectiveAnchors: ObjectiveAnchor[] = [];
  const addAnchor = (
    kind: ObjectiveAnchor['kind'],
    wx: number,
    wz: number,
    radius: number,
    blockId?: string
  ): boolean => {
    const p = snapWalkable(wx, wz);
    if (objectiveAnchors.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < 95)) return false;
    objectiveAnchors.push({
      id: `obj_${objectiveAnchors.length + 1}_${kind.toLowerCase()}`,
      kind,
      x: p.x,
      z: p.z,
      radius,
      ...(blockId ? { blockId } : {}),
    });
    return true;
  };

  const compoundBlocks = cityBlocks.filter((b) => b.archetype === 'COMPOUND');
  for (const comp of compoundBlocks.slice(0, 2)) {
    addAnchor('COMPOUND_CORE', comp.centroid.x, comp.centroid.z, 9.0, comp.id);
  }
  if (cityUtilities.length > 0) {
    const u = cityUtilities[0];
    const offset = u.pitRadius > 0 ? u.pitRadius + 7 : 0;
    addAnchor('UTILITY_HUB', u.x + offset, u.z, 7.5);
  }
  if (objectiveAnchors.length < 4) {
    addAnchor('CHECKPOINT', evacCheckpoint.x, evacCheckpoint.z, 7.0);
  }

  // ---------------------------------------------------------------------------
  // 9. Exact 0° / 90° / 180° / 270° Rigid Rotation Transform
  // ---------------------------------------------------------------------------
  const rotDelta = orientationDeltaRotationY(orientationDeg);
  const xformPt = (p: Vec2): Vec2 => {
    const r = rotatePoint90(p.x, p.z, orientationDeg);
    return { x: round2(r.x), z: round2(r.z) };
  };

  const finalBlocks: MapColliderBlock[] = blocks.map((b) => {
    const p = xformPt({ x: b.x, z: b.z });
    return { ...b, x: p.x, z: p.z, rotationY: b.rotationY + rotDelta };
  });

  const finalArteries: MapArtery[] = arteries.map((a) => ({
    ...a,
    points: a.points.map(xformPt),
  }));

  const finalCrossings: ArteryCrossing[] = crossings.map((cr) => {
    const p = xformPt({ x: cr.x, z: cr.z });
    return { ...cr, x: p.x, z: p.z, rotationY: cr.rotationY + rotDelta };
  });

  const finalCityBlocks: CityBlock[] = cityBlocks.map((cb) => ({
    ...cb,
    polygon: ensurePositiveWinding(cb.polygon.map(xformPt)),
    centroid: xformPt(cb.centroid),
    ...(cb.gates
      ? {
          gates: cb.gates.map((g) => {
            const gp = xformPt({ x: g.x, z: g.z });
            const gn = rotatePoint90(g.normalX, g.normalZ, orientationDeg);
            return { ...g, x: gp.x, z: gp.z, normalX: round2(gn.x), normalZ: round2(gn.z) };
          }),
        }
      : {}),
  }));

  const finalUtilities: CityUtilitySite[] = cityUtilities.map((u) => {
    const p = xformPt({ x: u.x, z: u.z });
    return {
      ...u,
      x: p.x,
      z: p.z,
      ...(u.polygon ? { polygon: ensurePositiveWinding(u.polygon.map(xformPt)) } : {}),
    };
  });

  const finalPipes: OverheadPipeRun[] = overheadPipes.map((pipe) => ({
    ...pipe,
    points: pipe.points.map(xformPt),
  }));

  const cpPt = xformPt({ x: evacCheckpoint.x, z: evacCheckpoint.z });
  const finalEvacCheckpoint: EvacCheckpoint = {
    ...evacCheckpoint,
    x: cpPt.x,
    z: cpPt.z,
    rotationY: evacCheckpoint.rotationY + rotDelta,
    edge: rotateCardinal(evacCheckpoint.edge, orientationDeg),
  };

  const finalAnchors: ObjectiveAnchor[] = objectiveAnchors.map((a) => {
    const p = xformPt({ x: a.x, z: a.z });
    return { ...a, x: p.x, z: p.z };
  });

  const finalZones: MapZone[] = zones.map((z) => {
    const p = xformPt({ x: z.x, z: z.z });
    return { ...z, x: p.x, z: p.z };
  });

  const finalBoundaries: Record<CardinalSide, BoundaryKind> = {
    N: 'QUARANTINE_WALL',
    S: 'QUARANTINE_WALL',
    E: 'QUARANTINE_WALL',
    W: 'QUARANTINE_WALL',
  };
  for (const side of ['N', 'S', 'E', 'W'] as CardinalSide[]) {
    finalBoundaries[rotateCardinal(side, orientationDeg)] = canonicalBoundaries[side];
  }
  const bulkheadEdge = hasBulkhead ? rotateCardinal('N', orientationDeg) : null;

  return {
    id: `outer_${corpTheme.toLowerCase()}_${seedStr}_r${orientationDeg}`,
    version: 2,
    bounds: { width: OUTER_LAYER_MAP_SIZE_M, depth: OUTER_LAYER_MAP_SIZE_M },
    navGridCellSize: NAV_CELL_SIZE,
    layout: {
      seed: seedStr,
      corpTheme,
      orientationDeg,
      bulkheadEdge,
      boundaries: finalBoundaries,
      arteries: finalArteries,
      crossings: finalCrossings,
      cityBlocks: finalCityBlocks,
      cityUtilities: finalUtilities,
      overheadPipes: finalPipes,
      evacCheckpoint: finalEvacCheckpoint,
      objectiveAnchors: finalAnchors,
    },
    blocks: finalBlocks,
    zones: finalZones,
    lootSpawns: [],
  };
}
