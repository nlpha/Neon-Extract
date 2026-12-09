import {
  circleIntersectsOBB,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  insetConvexPolygon,
  isConvexPolygon,
  minDistToPolygonEdges,
  obbsStrictOverlap,
  pointInConvexPolygon,
  pointInPolygon,
  type AABB2D,
  type OBB2D,
} from '../geometry.js';
import {
  OUTER_LAYER_MAP_SIZE_M,
  type BoulevardCorridor,
  type CityBlock,
  type CityUtilitySite,
  type CivicPlaza,
  type CompoundGate,
  type CorpTheme,
  type CoverType,
  type MapArtery,
  type MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { randRange, round2, type Rng } from './primitives.js';
import { placeStructuredRoadFurniture, type PlacedEntry } from './roadFurniture.js';

const HALF_MAP = OUTER_LAYER_MAP_SIZE_M * 0.5;

type DensityTier = 'HIGH' | 'MEDIUM' | 'LOW';

interface CoverTemplate {
  meshId: string;
  coverType: 'MID_COVER' | 'LOW_COVER';
  width: number;
  depth: number;
  visualHeight: number;
}

/** Pure demo cover templates (Phase 4B graybox massing — art pass deferred to Phase 5). */
const CONNECTOR_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.8, depth: 2.2, visualHeight: 2.1 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.0, depth: 1.8, visualHeight: 1.95 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.8, depth: 1.4, visualHeight: 1.2 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.1, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.6, depth: 1.1, visualHeight: 1.05 },
];

const COMPOUND_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.2, depth: 2.4, visualHeight: 2.2 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.2, depth: 2.0, visualHeight: 2.0 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.8, depth: 1.1, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 4.4, depth: 1.5, visualHeight: 1.2 },
  { meshId: 'demo_vehicle_mid', coverType: 'MID_COVER', width: 6.4, depth: 2.6, visualHeight: 2.55 },
  { meshId: 'demo_vehicle_mid', coverType: 'MID_COVER', width: 4.8, depth: 2.2, visualHeight: 2.1 },
];

/** Heavy industrial utility housings (generators / conduit manifolds) for SPRAWL_MAZE service trenches. */
const SERVICE_TRENCH_UTILITY_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.8, depth: 1.25, visualHeight: 2.25 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.2, depth: 1.3, visualHeight: 2.45 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.05, visualHeight: 1.15 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.8, depth: 1.1, visualHeight: 1.2 },
];

/** Structured shipping-container cover (MID_COVER) for CARGO_FRINGE industrial yards. */
const SHIPPING_CONTAINER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 6.0, depth: 2.4, visualHeight: 2.45 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 5.6, depth: 2.35, visualHeight: 2.35 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 6.4, depth: 2.45, visualHeight: 2.55 },
];

/**
 * Computes the dominant (longest) edge orientation of a polygon
 * as a Three.js +Y rotation angle (rad) where local +X aligns with that edge.
 */
function dominantEdgeRotationY(poly: readonly Vec2[]): number {
  let bestLenSq = -1;
  let bestDx = 1;
  let bestDz = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq > bestLenSq) {
      bestLenSq = lenSq;
      bestDx = dx;
      bestDz = dz;
    }
  }
  const len = Math.sqrt(Math.max(1e-8, bestLenSq));
  const ux = bestDx / len;
  const uz = bestDz / len;
  let rotY = Math.atan2(-uz, ux);
  if (rotY > Math.PI * 0.5) rotY -= Math.PI;
  if (rotY < -Math.PI * 0.5) rotY += Math.PI;
  return round2(rotY);
}

interface LocalFrame {
  cx: number;
  cz: number;
  rotY: number;
  cos: number;
  sin: number;
}

function toWorld(frame: LocalFrame, lx: number, lz: number): Vec2 {
  return {
    x: round2(frame.cx + lx * frame.cos + lz * frame.sin),
    z: round2(frame.cz - lx * frame.sin + lz * frame.cos),
  };
}

function toLocal(frame: LocalFrame, wx: number, wz: number): Vec2 {
  const dx = wx - frame.cx;
  const dz = wz - frame.cz;
  return {
    x: dx * frame.cos - dz * frame.sin,
    z: dx * frame.sin + dz * frame.cos,
  };
}

function localBoundsOf(localPoly: readonly Vec2[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of localPoly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Checks whether an OBB fits strictly inside either a convex or concave (L-shaped) polygon
 * with at least `edgeMargin` clearance from every polygon edge.
 */
function obbFitsInsideSimplePolygon(
  x: number,
  z: number,
  width: number,
  depth: number,
  rotationY: number,
  poly: readonly Vec2[],
  isConvex: boolean,
  edgeMargin: number
): boolean {
  const corners = getBlockCorners2D({
    x,
    z,
    width: isConvex ? width + 0.24 : width,
    depth: isConvex ? depth + 0.24 : depth,
    rotationY,
  });

  for (const c of corners) {
    if (
      c.x < -HALF_MAP + 1.5 ||
      c.x > HALF_MAP - 1.5 ||
      c.z < -HALF_MAP + 1.5 ||
      c.z > HALF_MAP - 1.5
    ) {
      return false;
    }
    if (isConvex) {
      if (!pointInConvexPolygon(c.x, c.z, poly, 1e-3)) return false;
    } else {
      if (!pointInPolygon(c.x, c.z, poly)) return false;
      if (minDistToPolygonEdges(c.x, c.z, poly) < edgeMargin) return false;
    }
  }

  // For concave L-shapes, also verify center and all 4 edge midpoints stay inside & clear of the reflex corner
  if (!isConvex) {
    if (!pointInPolygon(x, z, poly) || minDistToPolygonEdges(x, z, poly) < edgeMargin) {
      return false;
    }
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      if (!pointInPolygon(mx, mz, poly) || minDistToPolygonEdges(mx, mz, poly) < edgeMargin) {
        return false;
      }
    }
  }

  return true;
}

function isClearOfGates(
  x: number,
  z: number,
  width: number,
  depth: number,
  rotationY: number,
  gates: readonly CompoundGate[] | undefined,
  minClearance: number
): boolean {
  if (!gates || gates.length === 0) return true;
  const obb: OBB2D = {
    cx: x,
    cz: z,
    halfW: width * 0.5,
    halfD: depth * 0.5,
    rotationY,
    cos: Math.cos(rotationY),
    sin: Math.sin(rotationY),
  };
  for (const g of gates) {
    if (circleIntersectsOBB(g.x, g.z, minClearance, obb)) return false;
  }
  return true;
}

function hasOverlap(
  cand: MapColliderBlock,
  placed: readonly PlacedEntry[],
  wallClearance: number,
  coverClearance: number,
  seamPartnerIds?: ReadonlySet<string>,
  coverToWallClearance?: number
): boolean {
  const isWall = cand.coverType === 'FULL_WALL';
  const candOBB = getBlockOBB(cand);
  const candAABB = getBlockAABB(cand);

  for (const existing of placed) {
    const isSeamPartner = seamPartnerIds !== undefined && seamPartnerIds.has(existing.block.id);
    const existingIsWall = existing.block.coverType === 'FULL_WALL';
    const pad = isSeamPartner
      ? 0.04
      : isWall && existingIsWall
        ? wallClearance
        : isWall !== existingIsWall
          ? (coverToWallClearance ?? coverClearance)
          : coverClearance;
    if (
      candAABB.maxX + pad <= existing.aabb.minX ||
      candAABB.minX - pad >= existing.aabb.maxX ||
      candAABB.maxZ + pad <= existing.aabb.minZ ||
      candAABB.minZ - pad >= existing.aabb.maxZ
    ) {
      continue;
    }
    const paddedCand: OBB2D = {
      ...candOBB,
      halfW: candOBB.halfW + pad * 0.5,
      halfD: candOBB.halfD + pad * 0.5,
    };
    const paddedExisting: OBB2D = {
      ...existing.obb,
      halfW: existing.obb.halfW + pad * 0.5,
      halfD: existing.obb.halfD + pad * 0.5,
    };
    if (obbsStrictOverlap(paddedCand, paddedExisting, 1e-3)) {
      return true;
    }
  }
  return false;
}

function pick<T>(arr: readonly T[], rng: Rng): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

/**
 * Neighborhood-driven spatial density zoning:
 * - CANYON_CORE STREET blocks and COMPOUNDs are strictly HIGH density (skyscrapers).
 * - SPRAWL_MAZE blocks form dense low/mid-rise micro-block neighborhoods.
 * - CARGO_FRINGE blocks form mixed industrial MEDIUM/LOW districts.
 */
function assignBlockDensities(cityBlocks: readonly CityBlock[], rng: Rng): Map<string, DensityTier> {
  const result = new Map<string, DensityTier>();

  for (const cb of cityBlocks) {
    if (cb.archetype === 'COMPOUND' || cb.neighborhood === 'CANYON_CORE') {
      result.set(cb.id, 'HIGH');
    } else if (cb.neighborhood === 'SPRAWL_MAZE') {
      result.set(cb.id, rng() < 0.42 ? 'MEDIUM' : 'LOW');
    } else {
      result.set(cb.id, rng() < 0.58 ? 'MEDIUM' : 'LOW');
    }
  }

  return result;
}

interface CandidatePlacement {
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
  area: number;
}

/**
 * Polygon-agnostic inscribed OBB finder supporting both convex street blocks
 * and concave L-shaped mega-compounds.
 */
function findBestInscribedBuilding(
  poly: readonly Vec2[],
  isConvex: boolean,
  edgeMargin: number,
  frame: LocalFrame,
  lb: { minX: number; maxX: number; minZ: number; maxZ: number },
  placed: readonly PlacedEntry[],
  gates: readonly CompoundGate[] | undefined,
  opts: {
    gridSteps: number;
    maxW: number;
    maxD: number;
    minDim: number;
    maxAspect?: number;
    gateClearance: number;
    wallClearance: number;
    coverClearance: number;
  }
): CandidatePlacement | null {
  const {
    gridSteps,
    maxW,
    maxD,
    minDim,
    maxAspect = 3.2,
    gateClearance,
    wallClearance,
    coverClearance,
  } = opts;
  const spanX = lb.maxX - lb.minX;
  const spanZ = lb.maxZ - lb.minZ;
  if (spanX < minDim || spanZ < minDim) return null;

  const sizeCandidates: Array<[number, number]> = [];
  const stepFactors = [1.0, 0.88, 0.76, 0.64, 0.52, 0.42, 0.34, 0.26, 0.2];
  const capW = Math.min(maxW, spanX);
  const capD = Math.min(maxD, spanZ);
  for (const wf of stepFactors) {
    const w = round2(capW * wf);
    if (w < minDim) continue;
    for (const df of stepFactors) {
      const d = round2(capD * df);
      if (d < minDim) continue;
      if (Math.max(w, d) / Math.min(w, d) > maxAspect) continue;
      sizeCandidates.push([w, d]);
    }
  }
  sizeCandidates.sort((a, b) => b[0] * b[1] - a[0] * a[1]);

  const samplePoints: Vec2[] = [];
  for (let ix = 0; ix < gridSteps; ix++) {
    const tx = (ix + 0.5) / gridSteps;
    const lx = lb.minX + spanX * tx;
    for (let iz = 0; iz < gridSteps; iz++) {
      const tz = (iz + 0.5) / gridSteps;
      const lz = lb.minZ + spanZ * tz;
      const wp = toWorld(frame, lx, lz);
      const inside = isConvex
        ? pointInConvexPolygon(wp.x, wp.z, poly, 0.35)
        : pointInPolygon(wp.x, wp.z, poly) && minDistToPolygonEdges(wp.x, wp.z, poly) >= edgeMargin;
      if (inside) samplePoints.push(wp);
    }
  }
  if (samplePoints.length === 0) return null;

  let best: CandidatePlacement | null = null;
  const rotY = frame.rotY;

  for (const [w, d] of sizeCandidates) {
    const area = w * d;
    if (best && area <= best.area) break;

    for (const pt of samplePoints) {
      if (!obbFitsInsideSimplePolygon(pt.x, pt.z, w, d, rotY, poly, isConvex, edgeMargin)) continue;
      if (!isClearOfGates(pt.x, pt.z, w, d, rotY, gates, gateClearance)) continue;

      const probe: MapColliderBlock = {
        id: '_probe',
        meshId: 'demo_building',
        x: pt.x,
        z: pt.z,
        width: w,
        depth: d,
        visualHeight: 20,
        rotationY: rotY,
        coverType: 'FULL_WALL',
      };
      if (hasOverlap(probe, placed, wallClearance, coverClearance)) continue;

      best = { x: pt.x, z: pt.z, width: w, depth: d, rotationY: rotY, area };
      break;
    }
  }

  return best;
}

/**
 * Places tactical connector cover specifically in the alleys / gaps between buildings
 * (or hugging building flanks), never floating randomly in open concrete lots.
 */
function placeBuildingConnectorCover(
  blockId: string,
  localBuildings: readonly MapColliderBlock[],
  poly: readonly Vec2[],
  isConvex: boolean,
  edgeMargin: number,
  gates: readonly CompoundGate[] | undefined,
  templates: readonly CoverTemplate[],
  maxCount: number,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  if (localBuildings.length === 0 || maxCount <= 0) return;

  let coverSeq = 1;
  let placedCount = 0;

  for (let i = 0; i < localBuildings.length && placedCount < maxCount; i++) {
    for (let j = i + 1; j < localBuildings.length && placedCount < maxCount; j++) {
      const a = localBuildings[i];
      const b = localBuildings[j];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 34) continue;

      const mx = round2((a.x + b.x) * 0.5);
      const mz = round2((a.z + b.z) * 0.5);
      const tmpl = pick(templates, rng);
      const rotY = round2(a.rotationY + (rng() < 0.5 ? 0 : Math.PI * 0.5));
      const cand: MapColliderBlock = {
        id: `${blockId}_cov_${coverSeq}`,
        meshId: tmpl.meshId,
        x: mx,
        z: mz,
        width: tmpl.width,
        depth: tmpl.depth,
        visualHeight: tmpl.visualHeight,
        rotationY: rotY,
        coverType: tmpl.coverType as CoverType,
      };
      if (
        obbFitsInsideSimplePolygon(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, poly, isConvex, edgeMargin) &&
        isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, gates, 5.5) &&
        !hasOverlap(cand, placed, 1.8, 1.8)
      ) {
        commitBlock(cand);
        coverSeq++;
        placedCount++;
      }
    }
  }

  for (let i = 0; i < localBuildings.length && placedCount < maxCount; i++) {
    const b = localBuildings[i];
    const cos = Math.cos(b.rotationY);
    const sin = Math.sin(b.rotationY);
    const sideOffsets: Array<[number, number, number]> = [
      [0, b.depth * 0.5 + 2.6, b.rotationY],
      [0, -(b.depth * 0.5 + 2.6), b.rotationY],
      [b.width * 0.5 + 2.6, 0, b.rotationY + Math.PI * 0.5],
      [-(b.width * 0.5 + 2.6), 0, b.rotationY + Math.PI * 0.5],
    ];
    for (const [lx, lz, rot] of sideOffsets) {
      if (placedCount >= maxCount) break;
      if (rng() > 0.55) continue;
      const wx = round2(b.x + lx * cos + lz * sin);
      const wz = round2(b.z - lx * sin + lz * cos);
      const tmpl = pick(templates, rng);
      const cand: MapColliderBlock = {
        id: `${blockId}_cov_${coverSeq}`,
        meshId: tmpl.meshId,
        x: wx,
        z: wz,
        width: tmpl.width,
        depth: tmpl.depth,
        visualHeight: tmpl.visualHeight,
        rotationY: round2(rot),
        coverType: tmpl.coverType as CoverType,
      };
      if (
        obbFitsInsideSimplePolygon(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, poly, isConvex, edgeMargin) &&
        isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, gates, 5.5) &&
        !hasOverlap(cand, placed, 1.6, 2.0)
      ) {
        commitBlock(cand);
        coverSeq++;
        placedCount++;
      }
    }
  }
}

/**
 * Stage 7B (Phase 4B): Populates organic STREET and L-shaped COMPOUND cityBlocks with
 * neighborhood-aware graybox demo buildings, building-connector cover, and structured road furniture.
 */
export function populateCityBlocks(
  cityBlocks: readonly CityBlock[],
  arteries: readonly MapArtery[],
  boulevards: readonly BoulevardCorridor[],
  plazas: readonly CivicPlaza[],
  cityUtilities: readonly CityUtilitySite[],
  _corpTheme: CorpTheme,
  rng: Rng,
  corpRng: Rng,
  blocks: MapColliderBlock[]
): void {
  const placed: PlacedEntry[] = blocks.map((b) => ({
    block: b,
    aabb: getBlockAABB(b),
    obb: getBlockOBB(b),
  }));

  const densities = assignBlockDensities(cityBlocks, rng);

  const commitBlock = (block: MapColliderBlock): void => {
    blocks.push(block);
    placed.push({
      block,
      aabb: getBlockAABB(block),
      obb: getBlockOBB(block),
    });
  };

  for (const cb of cityBlocks) {
    const isCompound = cb.archetype === 'COMPOUND';
    const density = densities.get(cb.id) ?? 'MEDIUM';
    const rotY = dominantEdgeRotationY(cb.polygon);
    const frame: LocalFrame = {
      cx: cb.centroid.x,
      cz: cb.centroid.z,
      rotY,
      cos: Math.cos(rotY),
      sin: Math.sin(rotY),
    };

    const localRng = isCompound ? corpRng : rng;

    if (isCompound) {
      const localPoly = cb.polygon.map((p) => toLocal(frame, p.x, p.z));
      const lb = localBoundsOf(localPoly);
      if (lb.maxX - lb.minX < 10 || lb.maxZ - lb.minZ < 10) continue;
      populateCompoundBlock(cb, frame, lb, localRng, placed, commitBlock);
    } else {
      const isSprawl = cb.neighborhood === 'SPRAWL_MAZE';
      // Hong Kong Cap. 123F full-lot street-wall coverage: tight curb setbacks right up to the sidewalk
      const insetM = isSprawl ? 0.7 : density === 'HIGH' ? 0.65 : density === 'MEDIUM' ? 0.85 : 1.0;
      const innerPoly = insetConvexPolygon(cb.polygon, insetM);
      if (innerPoly.length < 3 || !isConvexPolygon(innerPoly)) continue;
      const localPoly = innerPoly.map((p) => toLocal(frame, p.x, p.z));
      const lb = localBoundsOf(localPoly);
      const minSpan = isSprawl ? 6.5 : 8.0;
      if (lb.maxX - lb.minX < minSpan || lb.maxZ - lb.minZ < minSpan) continue;
      populateStreetBlock(cb, density, innerPoly, frame, lb, localRng, placed, commitBlock);
    }
  }

  placeStructuredRoadFurniture(
    cityBlocks,
    arteries,
    boulevards,
    plazas,
    cityUtilities,
    rng,
    placed,
    commitBlock
  );
}

interface InscribedRect {
  frame: LocalFrame;
  spanU: number;
  spanV: number;
}

/**
 * Finds the largest axis-aligned (in `frame`) rectangle inscribed inside a convex `innerPoly`,
 * returning a LocalFrame whose local +X (`U`) always aligns with the longer side (`spanU >= spanV`).
 */
function findLargestInscribedRect(
  innerPoly: readonly Vec2[],
  frame: LocalFrame,
  lb: { minX: number; maxX: number; minZ: number; maxZ: number }
): InscribedRect | null {
  const fullW = round2(lb.maxX - lb.minX);
  const fullD = round2(lb.maxZ - lb.minZ);
  if (fullW < 12 || fullD < 12) return null;

  const makeOriented = (wx: number, wz: number, w: number, d: number): InscribedRect => {
    if (d > w) {
      const rotY = round2(frame.rotY + Math.PI * 0.5);
      return {
        frame: { cx: wx, cz: wz, rotY, cos: Math.cos(rotY), sin: Math.sin(rotY) },
        spanU: d,
        spanV: w,
      };
    }
    return {
      frame: { cx: wx, cz: wz, rotY: frame.rotY, cos: frame.cos, sin: frame.sin },
      spanU: w,
      spanV: d,
    };
  };

  // Fast path for orthogonal rectangular blocks (majority of the city grid)
  const midWorld = toWorld(frame, (lb.minX + lb.maxX) * 0.5, (lb.minZ + lb.maxZ) * 0.5);
  if (obbFitsInsideSimplePolygon(midWorld.x, midWorld.z, fullW, fullD, frame.rotY, innerPoly, true, 0)) {
    return makeOriented(midWorld.x, midWorld.z, fullW, fullD);
  }

  // Fallback search for trapezoids / clipped blocks
  const fit = findBestInscribedBuilding(innerPoly, true, 0, frame, lb, [], undefined, {
    gridSteps: 7,
    maxW: fullW,
    maxD: fullD,
    minDim: 12,
    maxAspect: 6.0,
    gateClearance: 0,
    wallClearance: 0,
    coverClearance: 0,
  });
  if (!fit) return null;
  return makeOriented(fit.x, fit.z, fit.width, fit.depth);
}

function tryCommitLocalBlock(
  subFrame: LocalFrame,
  lu: number,
  lv: number,
  width: number,
  depth: number,
  rotOffset: number,
  spec: {
    id: string;
    meshId: string;
    visualHeight: number;
    coverType: CoverType;
  },
  innerPoly: readonly Vec2[],
  placed: readonly PlacedEntry[],
  wallClearance: number,
  coverClearance: number,
  commitBlock: (block: MapColliderBlock) => void,
  seamPartnerIds?: ReadonlySet<string>,
  coverToWallClearance?: number
): MapColliderBlock | null {
  const w = round2(width);
  const d = round2(depth);
  if (w < 0.8 || d < 0.8) return null;
  const wp = toWorld(subFrame, lu, lv);
  const rotY = round2(subFrame.rotY + rotOffset);
  const cand: MapColliderBlock = {
    id: spec.id,
    meshId: spec.meshId,
    x: wp.x,
    z: wp.z,
    width: w,
    depth: d,
    visualHeight: round2(spec.visualHeight),
    rotationY: rotY,
    coverType: spec.coverType,
  };
  if (!obbFitsInsideSimplePolygon(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, innerPoly, true, 0)) {
    return null;
  }
  if (hasOverlap(cand, placed, wallClearance, coverClearance, seamPartnerIds, coverToWallClearance)) {
    return null;
  }
  commitBlock(cand);
  return cand;
}

/**
 * Priority 2 — Layout 1: MONOLITH_SLAB (CANYON_CORE — BLAME! / Golem City).
 * Splits large blocks into bays along the long axis; each bay rolls one of three brutalist forms:
 *   1. Stepped L-Podium + Chunky Core Tower (~40%): broad brutalist podium (26–42m) + optional
 *      mid-tier shoulder (48–88m) wrapping a chunky near-square monolith tower (88–144m) via 0.12m seams.
 *   2. Tall Block Cluster (~35%): 2–4 chunky near-square high-rise tower blocks (56–140m) separated
 *      by deep 3.8–4.8m urban alleys.
 *   3. Twin Parallel Megastructure Slabs (~25%): two massive parallel slabs (68–136m) framing a
 *      deep shadowed canyon slit (>= 4.2m wide).
 */
function tryPopulateMonolithSlab(
  cb: CityBlock,
  innerPoly: readonly Vec2[],
  rect: InscribedRect,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): boolean {
  const { frame: subFrame, spanU, spanV } = rect;
  if (spanU < 22 || spanV < 16) return false;

  const bayCount = spanU >= 210 ? 3 : spanU >= 128 ? 2 : 1;
  const bayGap = bayCount > 1 ? round2(randRange(rng, 4.6, 5.6)) : 0;
  const bayU = round2((spanU - bayGap * (bayCount - 1)) / bayCount);
  if (bayU < 22) return false;

  const localBuildings: MapColliderBlock[] = [];
  let bldgSeq = 1;
  let coverSeq = 1;
  const seam = 0.12;
  let primaryVariant: string | undefined;

  const requestedVariant = cb.blockLayoutVariant;

  for (let b = 0; b < bayCount; b++) {
    const bayCenterU = -spanU * 0.5 + bayU * 0.5 + b * (bayU + bayGap);
    const rawRoll = rng();
    const roll =
      requestedVariant === 'ZIGGURAT'
        ? 0.1
        : requestedVariant === 'TWIN_TOWER_PLINTH'
          ? 0.3
          : requestedVariant === 'TWIN_SLABS' || requestedVariant === 'BLOCK_CLUSTER'
            ? 0.9
            : requestedVariant === 'STEPPED_PODIUM'
              ? 0.55
              : rawRoll;

    // Variant 5 (~20%): HK Symmetrical Podium + Central Tower (e.g. Central Plaza / Sun Hung Kai Centre)
    if (roll < 0.2 && bayU >= 32 && spanV >= 20) {
      const effU = round2(Math.min(bayU, 106));
      const effV = round2(Math.min(spanV, 76));
      const coreU = round2(Math.max(18.0, Math.min(52.0, effU * randRange(rng, 0.46, 0.54))));
      const sideSpace = round2((effU - coreU - seam * 2) * 0.5);
      if (sideSpace >= 7.0) {
        const seamIds = new Set<string>();
        const core = tryCommitLocalBlock(
          subFrame,
          bayCenterU,
          0,
          coreU,
          effV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 96.0, 144.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.8,
          1.6,
          commitBlock
        );
        if (core) {
          bldgSeq++;
          localBuildings.push(core);
          seamIds.add(core.id);
          if (!primaryVariant) primaryVariant = 'ZIGGURAT';

          const flipStep = rng() < 0.5 ? 1 : -1;
          const leftH = flipStep > 0 ? randRange(rng, 28.0, 44.0) : randRange(rng, 56.0, 88.0);
          const rightH = flipStep > 0 ? randRange(rng, 56.0, 88.0) : randRange(rng, 28.0, 44.0);
          const wingV = round2(effV * randRange(rng, 0.94, 1.0));

          const leftWing = tryCommitLocalBlock(
            subFrame,
            bayCenterU - coreU * 0.5 - seam - sideSpace * 0.5,
            0,
            sideSpace,
            wingV,
            0,
            {
              id: `${cb.id}_bldg_${bldgSeq}`,
              meshId: 'demo_building',
              visualHeight: leftH,
              coverType: 'FULL_WALL',
            },
            innerPoly,
            placed,
            2.8,
            1.6,
            commitBlock,
            seamIds
          );
          if (leftWing) {
            bldgSeq++;
            localBuildings.push(leftWing);
            seamIds.add(leftWing.id);
          }

          const rightWing = tryCommitLocalBlock(
            subFrame,
            bayCenterU + coreU * 0.5 + seam + sideSpace * 0.5,
            0,
            sideSpace,
            wingV,
            0,
            {
              id: `${cb.id}_bldg_${bldgSeq}`,
              meshId: 'demo_building',
              visualHeight: rightH,
              coverType: 'FULL_WALL',
            },
            innerPoly,
            placed,
            2.8,
            1.6,
            commitBlock,
            seamIds
          );
          if (rightWing) {
            bldgSeq++;
            localBuildings.push(rightWing);
            seamIds.add(rightWing.id);
          }
          continue;
        }
      }
    }

    // Variant 4 (~20%): HK Twin-Tower Podium Estate split by a 4.4–5.4m pedestrian arcade alley
    if (roll >= 0.2 && roll < 0.4 && bayU >= 36 && spanV >= 24) {
      const effU = round2(Math.min(bayU, 108));
      const effV = round2(Math.min(spanV, 78));
      const slitU = round2(randRange(rng, 4.4, 5.4));
      const halfU = round2((effU - slitU) * 0.5);
      const towerV = round2(effV * randRange(rng, 0.58, 0.66));
      const podV = round2(effV - towerV - seam);
      if (halfU >= 15.0 && towerV >= 14.0 && podV >= 8.0) {
        const leftU = bayCenterU - slitU * 0.5 - halfU * 0.5;
        const rightU = bayCenterU + slitU * 0.5 + halfU * 0.5;
        let placedAny = false;

        // Left pair: North tower + South podium (pierces >26m above camera ceiling)
        const leftSeam = new Set<string>();
        const leftTower = tryCommitLocalBlock(
          subFrame,
          leftU,
          -effV * 0.5 + towerV * 0.5,
          halfU,
          towerV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 92.0, 140.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.8,
          1.6,
          commitBlock
        );
        if (leftTower) {
          bldgSeq++;
          localBuildings.push(leftTower);
          leftSeam.add(leftTower.id);
          placedAny = true;
          const leftPod = tryCommitLocalBlock(
            subFrame,
            leftU,
            effV * 0.5 - podV * 0.5,
            halfU,
            podV,
            0,
            {
              id: `${cb.id}_bldg_${bldgSeq}`,
              meshId: 'demo_building',
              visualHeight: randRange(rng, 26.0, 42.0),
              coverType: 'FULL_WALL',
            },
            innerPoly,
            placed,
            2.8,
            1.6,
            commitBlock,
            leftSeam
          );
          if (leftPod) {
            bldgSeq++;
            localBuildings.push(leftPod);
          }
        }

        // Right pair: mirrored (South tower + North podium >=26m)
        const rightSeam = new Set<string>();
        const rightTower = tryCommitLocalBlock(
          subFrame,
          rightU,
          effV * 0.5 - towerV * 0.5,
          halfU,
          towerV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 76.0, 124.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.8,
          1.6,
          commitBlock
        );
        if (rightTower) {
          bldgSeq++;
          localBuildings.push(rightTower);
          rightSeam.add(rightTower.id);
          placedAny = true;
          const rightPod = tryCommitLocalBlock(
            subFrame,
            rightU,
            -effV * 0.5 + podV * 0.5,
            halfU,
            podV,
            0,
            {
              id: `${cb.id}_bldg_${bldgSeq}`,
              meshId: 'demo_building',
              visualHeight: randRange(rng, 26.0, 42.0),
              coverType: 'FULL_WALL',
            },
            innerPoly,
            placed,
            2.8,
            1.6,
            commitBlock,
            rightSeam
          );
          if (rightPod) {
            bldgSeq++;
            localBuildings.push(rightPod);
          }
        }

        if (placedAny) {
          if (!primaryVariant) primaryVariant = 'TWIN_TOWER_PLINTH';
          continue;
        }
      }
    }

    // Variant 3 (~18%): Twin massive full-width HK commercial slabs framing a deep shadowed back lane (>= 4.4m wide)
    if (roll >= 0.82 && spanV >= 34.0) {
      const slitW = round2(randRange(rng, 4.4, Math.min(5.6, spanV - 26.0)));
      const slabAV = round2((spanV - slitW) * randRange(rng, 0.46, 0.54));
      const slabBV = round2(spanV - slitW - slabAV);
      if (slabAV >= 14.0 && slabBV >= 14.0) {
        const effU = Math.min(bayU, 108);
        const stagger = bayU > 34 ? randRange(rng, -2.2, 2.2) : 0;
        const slabA = tryCommitLocalBlock(
          subFrame,
          bayCenterU + stagger * 0.5,
          -spanV * 0.5 + slabAV * 0.5,
          effU - Math.abs(stagger),
          slabAV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 76.0, 136.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.8,
          1.6,
          commitBlock
        );
        if (slabA) {
          bldgSeq++;
          localBuildings.push(slabA);
        }

        const slabB = tryCommitLocalBlock(
          subFrame,
          bayCenterU - stagger * 0.5,
          spanV * 0.5 - slabBV * 0.5,
          effU - Math.abs(stagger),
          slabBV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 68.0, 128.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.8,
          1.6,
          commitBlock
        );
        if (slabB) {
          bldgSeq++;
          localBuildings.push(slabB);
        }

        if (slabA && slabB && slitW >= 4.2) {
          const slitCenterV = -spanV * 0.5 + slabAV + slitW * 0.5;
          const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
          const sideSign = rng() < 0.5 ? -1 : 1;
          const coverV = slitCenterV + sideSign * (slitW * 0.5 - tmpl.depth * 0.5 - 0.35);
          const cov = tryCommitLocalBlock(
            subFrame,
            bayCenterU + randRange(rng, -effU * 0.25, effU * 0.25),
            coverV,
            tmpl.width,
            tmpl.depth,
            0,
            {
              id: `${cb.id}_cov_slit_${coverSeq}`,
              meshId: tmpl.meshId,
              visualHeight: tmpl.visualHeight,
              coverType: tmpl.coverType,
            },
            innerPoly,
            placed,
            0.2,
            1.8,
            commitBlock,
            undefined,
            0.2
          );
          if (cov) coverSeq++;
        }
        if ((slabA || slabB) && !primaryVariant) primaryVariant = 'TWIN_SLABS';
        continue;
      }
    }

    // Variant 2 (~22%): Paired Chunky HK Commercial Towers (2–4 broad ~40-50m square skyscrapers filling the lot)
    if (roll >= 0.6 && bayU >= 42 && spanV >= 26) {
      const alley = round2(randRange(rng, 4.4, 5.2));
      const cols = bayU >= 44 ? 2 : 1;
      const rows = spanV >= 74 ? 2 : 1;
      if (cols * rows >= 2) {
        const cellU = round2((Math.min(bayU, 108) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 78) - alley * (rows - 1)) / rows);
        if (cellU >= 18.5 && cellV >= 18.5) {
          const totalU = cols * cellU + (cols - 1) * alley;
          const totalV = rows * cellV + (rows - 1) * alley;
          let placedInCluster = 0;
          for (let ci = 0; ci < cols; ci++) {
            for (let ri = 0; ri < rows; ri++) {
              const bw = round2(Math.min(cellU, cellV * 1.85) * randRange(rng, 0.96, 1.0));
              const bd = round2(Math.min(cellV, cellU * 1.85) * randRange(rng, 0.96, 1.0));
              const cu = bayCenterU - totalU * 0.5 + cellU * 0.5 + ci * (cellU + alley);
              const cv = -totalV * 0.5 + cellV * 0.5 + ri * (cellV + alley);
              const isHero = ci === 0 && ri === 0;
              const h = isHero ? randRange(rng, 88.0, 140.0) : randRange(rng, 56.0, 108.0);
              const blk = tryCommitLocalBlock(
                subFrame,
                cu,
                cv,
                bw,
                bd,
                0,
                {
                  id: `${cb.id}_bldg_${bldgSeq}`,
                  meshId: 'demo_building',
                  visualHeight: h,
                  coverType: 'FULL_WALL',
                },
                innerPoly,
                placed,
                2.8,
                1.6,
                commitBlock
              );
              if (blk) {
                bldgSeq++;
                localBuildings.push(blk);
                placedInCluster++;
              }
            }
          }
          if (placedInCluster > 0) {
            if (!primaryVariant) primaryVariant = 'BLOCK_CLUSTER';
            continue;
          }
        }
      }
    }

    // Variant 1 (~40%): HK 100%-Coverage Commercial Podium (26–42m) + Stepped Shoulder (48–88m) + Chunky Core Tower (88–144m)
    // Mimics classic Hong Kong Cap. 123F Reg. 20(3) full-lot podium + 45-60m square tower massing.
    const effU = round2(Math.min(bayU, 108));
    const effV = round2(Math.min(spanV, 78));
    const towerU = round2(Math.max(18.0, Math.min(effU - 8.5, effU * randRange(rng, 0.58, 0.68))));
    const towerV = round2(Math.max(16.0, Math.min(effV - 8.5, effV * randRange(rng, 0.58, 0.68))));
    const podiumAV = round2(effV - towerV - seam);
    const shoulderU = round2(effU - towerU - seam);

    if (podiumAV < 7.0 || shoulderU < 7.0) continue;

    const flipU = rng() < 0.5 ? 1 : -1;
    const flipV = rng() < 0.5 ? 1 : -1;
    const seamIds = new Set<string>();

    // Colossal monolith tower core (88–144m) anchored in one quadrant of the footprint
    const towerCenterU = bayCenterU + flipU * (effU * 0.5 - towerU * 0.5);
    const towerCenterV = flipV * (effV * 0.5 - towerV * 0.5);
    const tower = tryCommitLocalBlock(
      subFrame,
      towerCenterU,
      towerCenterV,
      towerU,
      towerV,
      0,
      {
        id: `${cb.id}_bldg_${bldgSeq}`,
        meshId: 'demo_building',
        visualHeight: randRange(rng, 88.0, 144.0),
        coverType: 'FULL_WALL',
      },
      innerPoly,
      placed,
      2.8,
      1.6,
      commitBlock
    );
    if (!tower) continue;
    bldgSeq++;
    localBuildings.push(tower);
    seamIds.add(tower.id);
    if (!primaryVariant) primaryVariant = 'STEPPED_PODIUM';

    // Full-width brutalist podium wing wrapping the front/back face (26–42m, above camera ceiling)
    const podiumH = randRange(rng, 26.0, 42.0);
    const podiumACenterV = -flipV * (effV * 0.5 - podiumAV * 0.5);
    const podiumA = tryCommitLocalBlock(
      subFrame,
      bayCenterU,
      podiumACenterV,
      effU,
      podiumAV,
      0,
      {
        id: `${cb.id}_bldg_${bldgSeq}`,
        meshId: 'demo_building',
        visualHeight: podiumH,
        coverType: 'FULL_WALL',
      },
      innerPoly,
      placed,
      2.8,
      1.6,
      commitBlock,
      seamIds
    );
    if (podiumA) {
      bldgSeq++;
      localBuildings.push(podiumA);
      seamIds.add(podiumA.id);
    }

    // Side wing completing the L-wrap: stepped mid-tier shoulder (48–88m)
    const shoulderH = rng() < 0.72 ? randRange(rng, 48.0, 88.0) : podiumH;
    const shoulderCenterU = bayCenterU - flipU * (effU * 0.5 - shoulderU * 0.5);
    const shoulder = tryCommitLocalBlock(
      subFrame,
      shoulderCenterU,
      towerCenterV,
      shoulderU,
      towerV,
      0,
      {
        id: `${cb.id}_bldg_${bldgSeq}`,
        meshId: 'demo_building',
        visualHeight: shoulderH,
        coverType: 'FULL_WALL',
      },
      innerPoly,
      placed,
      2.8,
      1.6,
      commitBlock,
      seamIds
    );
    if (shoulder) {
      bldgSeq++;
      localBuildings.push(shoulder);
      seamIds.add(shoulder.id);
    }
  }

  if (localBuildings.length === 0) return false;
  cb.blockLayoutVariant = primaryVariant ?? 'STEPPED_PODIUM';

  placeBuildingConnectorCover(
    cb.id,
    localBuildings,
    innerPoly,
    true,
    0,
    undefined,
    CONNECTOR_COVER_TEMPLATES,
    2,
    rng,
    placed,
    commitBlock
  );
  return true;
}

/**
 * Priority 2 — Layout 2: SERVICE_TRENCH (SPRAWL_MAZE — Golem City / The Ascent).
 * Tight oppressive concrete service passages (3.8–4.5m wide) hemmed in by chunky tall blocks,
 * narrow slabs, and heavy industrial utility housings across 3 distinct variants:
 *   1. CROSS_TRENCH: intersecting '+' of two perpendicular 3.8–4.5m trenches (4-way warren hub)
 *   2. Z_BAFFLE: dogleg chicane trench jogging around an offset central concrete utility bunker
 *   3. LINEAR_TRENCH: single or dual-parallel service corridor segmented with cross-passages
 */
function tryPopulateServiceTrench(
  cb: CityBlock,
  innerPoly: readonly Vec2[],
  rect: InscribedRect,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): boolean {
  const { frame: subFrame, spanU, spanV } = rect;
  if (spanU < 20 || spanV < 15.5) return false;

  const trenchW = round2(randRange(rng, 3.8, 4.5));
  let bldgSeq = 1;
  let coverSeq = 1;
  const localBuildings: MapColliderBlock[] = [];
  const rawVariantRoll = rng();
  const variantRoll =
    cb.blockLayoutVariant === 'CROSS_TRENCH'
      ? 0.15
      : cb.blockLayoutVariant === 'Z_BAFFLE'
        ? 0.5
        : cb.blockLayoutVariant === 'LINEAR_TRENCH'
          ? 0.85
          : rawVariantRoll;
  if (variantRoll < 0.34 && spanU >= 40 && spanV >= 32) {
    const quadU = round2((spanU - trenchW) * 0.5);
    const quadV = round2((spanV - trenchW) * 0.5);
    if (quadU >= 17.5 && quadV >= 13.5) {
      const quadSpecs: Array<[number, number]> = [
        [-spanU * 0.5 + quadU * 0.5, -spanV * 0.5 + quadV * 0.5],
        [spanU * 0.5 - quadU * 0.5, -spanV * 0.5 + quadV * 0.5],
        [-spanU * 0.5 + quadU * 0.5, spanV * 0.5 - quadV * 0.5],
        [spanU * 0.5 - quadU * 0.5, spanV * 0.5 - quadV * 0.5],
      ];
      for (let q = 0; q < quadSpecs.length; q++) {
        const [qu, qv] = quadSpecs[q];
        // Keep each quadrant as one massive composite mansion unless exceptionally wide (>= 62m)
        const subCols = quadU >= 62 ? 2 : 1;
        const subGap = subCols > 1 ? trenchW : 0;
        const bw = round2((quadU - subGap * (subCols - 1)) / subCols);
        for (let sc = 0; sc < subCols; sc++) {
          const cx = qu - quadU * 0.5 + bw * 0.5 + sc * (bw + subGap);
          const isTall = (q + sc) % 2 === 0;
          const h = isTall ? randRange(rng, 56.0, 92.0) : randRange(rng, 40.0, 66.0);
          const blk = tryCommitLocalBlock(
            subFrame,
            cx,
            qv,
            bw,
            quadV,
            0,
            {
              id: `${cb.id}_bldg_${bldgSeq}`,
              meshId: 'demo_building',
              visualHeight: h,
              coverType: 'FULL_WALL',
            },
            innerPoly,
            placed,
            2.6,
            1.4,
            commitBlock
          );
          if (blk) {
            bldgSeq++;
            localBuildings.push(blk);
          }
        }
      }

      if (localBuildings.length >= 2) {
        // Wall-hugging generator/pipe housings along both the U and V arms of the cross trench
        const armUOffsets = [-spanU * 0.28, spanU * 0.28];
        for (let i = 0; i < armUOffsets.length; i++) {
          const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
          if (trenchW - tmpl.depth - 0.3 < 2.2) continue;
          const wallHug = (i % 2 === 0 ? -1 : 1) * (trenchW * 0.5 - tmpl.depth * 0.5 - 0.3);
          const cov = tryCommitLocalBlock(
            subFrame,
            armUOffsets[i],
            wallHug,
            tmpl.width,
            tmpl.depth,
            0,
            {
              id: `${cb.id}_cov_${coverSeq}`,
              meshId: tmpl.meshId,
              visualHeight: tmpl.visualHeight,
              coverType: tmpl.coverType,
            },
            innerPoly,
            placed,
            0.2,
            2.0,
            commitBlock,
            undefined,
            0.2
          );
          if (cov) coverSeq++;
        }
        const armVOffsets = [-spanV * 0.28, spanV * 0.28];
        for (let i = 0; i < armVOffsets.length; i++) {
          const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
          if (trenchW - tmpl.depth - 0.3 < 2.2) continue;
          const wallHug = (i % 2 === 0 ? 1 : -1) * (trenchW * 0.5 - tmpl.depth * 0.5 - 0.3);
          const cov = tryCommitLocalBlock(
            subFrame,
            wallHug,
            armVOffsets[i],
            tmpl.width,
            tmpl.depth,
            Math.PI * 0.5,
            {
              id: `${cb.id}_cov_${coverSeq}`,
              meshId: tmpl.meshId,
              visualHeight: tmpl.visualHeight,
              coverType: tmpl.coverType,
            },
            innerPoly,
            placed,
            0.2,
            2.0,
            commitBlock,
            undefined,
            0.2
          );
          if (cov) coverSeq++;
        }
        cb.blockLayoutVariant = 'CROSS_TRENCH';
        return true;
      }
    }
  }

  // Variant 2 (~33%): Z_BAFFLE — Two massive interlocking L-shaped Hong Kong composite tenements
  // ("Monster Building" / Quarry Bay style, fused at 0.12m seams) framing a 3.8–4.5m dogleg back-alley
  if (variantRoll >= 0.34 && variantRoll < 0.68 && spanU >= 38 && spanV >= 26) {
    const seam = 0.12;
    const midU = round2(Math.max(10.5, Math.min(34.0, spanU * randRange(rng, 0.28, 0.34))));
    const sideU = round2((spanU - midU - trenchW * 2) * 0.5);
    const halfV = round2((spanV - trenchW) * 0.5);
    if (sideU >= 10.0 && halfV >= 10.5) {
      const flip = rng() < 0.5 ? 1 : -1;
      const armW = round2(midU + trenchW - seam);

      // Left L-shaped composite megablock (West full-depth stem + fused arm)
      const leftSeam = new Set<string>();
      const westStem = tryCommitLocalBlock(
        subFrame,
        -spanU * 0.5 + sideU * 0.5,
        0,
        sideU,
        spanV,
        0,
        {
          id: `${cb.id}_bldg_${bldgSeq}`,
          meshId: 'demo_building',
          visualHeight: randRange(rng, 56.0, 92.0),
          coverType: 'FULL_WALL',
        },
        innerPoly,
        placed,
        2.6,
        1.4,
        commitBlock
      );
      if (westStem) {
        bldgSeq++;
        localBuildings.push(westStem);
        leftSeam.add(westStem.id);

        const leftArm = tryCommitLocalBlock(
          subFrame,
          round2((-trenchW + seam) * 0.5),
          round2(flip * (spanV * 0.5 - halfV * 0.5)),
          armW,
          halfV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 40.0, 68.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.6,
          1.4,
          commitBlock,
          leftSeam
        );
        if (leftArm) {
          bldgSeq++;
          localBuildings.push(leftArm);
        }
      }

      // Right L-shaped composite megablock (East full-depth stem + opposing fused arm)
      const rightSeam = new Set<string>();
      const eastStem = tryCommitLocalBlock(
        subFrame,
        spanU * 0.5 - sideU * 0.5,
        0,
        sideU,
        spanV,
        0,
        {
          id: `${cb.id}_bldg_${bldgSeq}`,
          meshId: 'demo_building',
          visualHeight: randRange(rng, 60.0, 96.0),
          coverType: 'FULL_WALL',
        },
        innerPoly,
        placed,
        2.6,
        1.4,
        commitBlock
      );
      if (eastStem) {
        bldgSeq++;
        localBuildings.push(eastStem);
        rightSeam.add(eastStem.id);

        const rightArm = tryCommitLocalBlock(
          subFrame,
          round2((trenchW - seam) * 0.5),
          round2(-flip * (spanV * 0.5 - halfV * 0.5)),
          armW,
          halfV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 44.0, 72.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.6,
          1.4,
          commitBlock,
          rightSeam
        );
        if (rightArm) {
          bldgSeq++;
          localBuildings.push(rightArm);
        }
      }

      if (localBuildings.length >= 2) {
        // Place heavy industrial AC / generator housings inside the Z-shaped back-alley
        const entrySpecs: Array<[number, number]> = [
          [-(midU * 0.5 + trenchW * 0.5), -flip * spanV * 0.26],
          [midU * 0.5 + trenchW * 0.5, flip * spanV * 0.26],
        ];
        for (let i = 0; i < entrySpecs.length; i++) {
          const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
          if (trenchW - tmpl.depth - 0.3 < 2.2) continue;
          const hugU = (i === 0 ? -1 : 1) * (trenchW * 0.5 - tmpl.depth * 0.5 - 0.3);
          const cov = tryCommitLocalBlock(
            subFrame,
            entrySpecs[i][0] + hugU,
            entrySpecs[i][1],
            tmpl.width,
            tmpl.depth,
            Math.PI * 0.5,
            {
              id: `${cb.id}_cov_${coverSeq}`,
              meshId: tmpl.meshId,
              visualHeight: tmpl.visualHeight,
              coverType: tmpl.coverType,
            },
            innerPoly,
            placed,
            0.2,
            2.0,
            commitBlock,
            undefined,
            0.2
          );
          if (cov) coverSeq++;
        }
        cb.blockLayoutVariant = 'Z_BAFFLE';
        return true;
      }
    }
  }

  // Variant 3: LINEAR_TRENCH — Twin massive Hong Kong composite slab blocks separated by 1 narrow back service lane ("hau hong").
  // Flank slabs are wide stepped modules joined seamlessly at 0.12m so each side reads as one huge continuous megablock.
  const dualTrench = spanV >= 76.0;
  const slabBands: Array<{ vCenter: number; vDepth: number }> = [];
  const trenchCentersV: number[] = [];

  if (dualTrench) {
    const bandV = round2((spanV - trenchW * 2) / 3);
    if (bandV < 9.5) return false;
    slabBands.push(
      { vCenter: -spanV * 0.5 + bandV * 0.5, vDepth: bandV },
      { vCenter: 0, vDepth: bandV },
      { vCenter: spanV * 0.5 - bandV * 0.5, vDepth: bandV }
    );
    trenchCentersV.push(
      -spanV * 0.5 + bandV + trenchW * 0.5,
      spanV * 0.5 - bandV - trenchW * 0.5
    );
  } else {
    const sideV = round2((spanV - trenchW) * 0.5);
    if (sideV < 6.5) return false;
    slabBands.push(
      { vCenter: -spanV * 0.5 + sideV * 0.5, vDepth: sideV },
      { vCenter: spanV * 0.5 - sideV * 0.5, vDepth: sideV }
    );
    trenchCentersV.push(0);
  }

  const seam = 0.12;
  for (let bandIdx = 0; bandIdx < slabBands.length; bandIdx++) {
    const band = slabBands[bandIdx];
    // Split only exceptionally long strips (>= 115m) with a cross-lane; keep standard 60-110m HK blocks unbroken!
    const macroBays = spanU >= 175 ? 3 : spanU >= 115 ? 2 : 1;
    const macroGap = macroBays > 1 ? trenchW : 0;
    const baySpanU = round2((spanU - macroGap * (macroBays - 1)) / macroBays);

    for (let mb = 0; mb < macroBays; mb++) {
      const bayStartU = -spanU * 0.5 + mb * (baySpanU + macroGap);
      // Subdivide each continuous slab into wide 25-55m stepped modules (>=26m) fused by 0.12m seams
      const modCount = baySpanU >= 84 ? 3 : baySpanU >= 46 ? 2 : 1;
      const modU = round2((baySpanU - seam * (modCount - 1)) / modCount);
      if (modU < 14.0) continue;

      const baySeamIds = new Set<string>();
      for (let m = 0; m < modCount; m++) {
        const uCenter = bayStartU + modU * 0.5 + m * (modU + seam);
        const h =
          m % 2 === bandIdx % 2
            ? randRange(rng, 56.0, 96.0)
            : randRange(rng, 40.0, 64.0);
        const slab = tryCommitLocalBlock(
          subFrame,
          uCenter,
          band.vCenter,
          modU,
          band.vDepth,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: h,
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.6,
          1.4,
          commitBlock,
          baySeamIds.size > 0 ? baySeamIds : undefined
        );
        if (slab) {
          bldgSeq++;
          localBuildings.push(slab);
          baySeamIds.add(slab.id);
        }
      }
    }
  }

  if (localBuildings.length === 0) return false;

  // Heavy industrial utility blocks (generator/pipe housings) hugging alternating trench walls
  // Always preserves >= 2.2m clear walking lane through the 3.8–4.5m service trench.
  for (const trenchV of trenchCentersV) {
    const stepU = 11.5;
    const count = Math.max(1, Math.min(8, Math.floor((spanU - 4) / stepU)));
    const startU = -((count - 1) * stepU) * 0.5;
    for (let i = 0; i < count; i++) {
      if (rng() < 0.2) continue;
      const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
      const sideSign = i % 2 === 0 ? -1 : 1;
      const wallHugOffset = trenchW * 0.5 - tmpl.depth * 0.5 - 0.3;
      if (trenchW - tmpl.depth - 0.3 < 2.2) continue;

      const uPos = startU + i * stepU + randRange(rng, -1.6, 1.6);
      const cov = tryCommitLocalBlock(
        subFrame,
        uPos,
        trenchV + sideSign * wallHugOffset,
        tmpl.width,
        tmpl.depth,
        0,
        {
          id: `${cb.id}_cov_${coverSeq}`,
          meshId: tmpl.meshId,
          visualHeight: tmpl.visualHeight,
          coverType: tmpl.coverType,
        },
        innerPoly,
        placed,
        0.2,
        2.0,
        commitBlock,
        undefined,
        0.2
      );
      if (cov) coverSeq++;
    }
  }

  cb.blockLayoutVariant = 'LINEAR_TRENCH';
  return true;
}

/**
 * Priority 2 — Layout 3: INDUSTRIAL_YARD (CARGO_FRINGE — RUINER / The Ascent).
 * Heavy monolithic warehouse/factory massing + structured shipping-container cover (MID_COVER)
 * and concrete support piers with >= 3.5m navigable lanes across 3 distinct variants:
 *   1. CORRIDOR_YARD: twin parallel factory slabs framing a central container loading corridor
 *   2. CORNER_STAGE: L-shaped factory + silo complex opening onto a structured concrete pier & container grid
 *   3. SIDE_WAREHOUSE: single heavy warehouse slab + parallel shipping-container rows + outer pier row
 */
function tryPopulateIndustrialYard(
  cb: CityBlock,
  innerPoly: readonly Vec2[],
  rect: InscribedRect,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): boolean {
  const { frame: subFrame, spanU, spanV } = rect;
  if (spanU < 24 || spanV < 20) return false;

  let bldgSeq = 1;
  let pierSeq = 1;
  let coverSeq = 1;
  const localBuildings: MapColliderBlock[] = [];
  const apronGap = round2(randRange(rng, 4.0, 4.8));
  const rawVariantRoll = rng();
  const variantRoll =
    cb.blockLayoutVariant === 'CORRIDOR_YARD'
      ? 0.15
      : cb.blockLayoutVariant === 'CORNER_STAGE'
        ? 0.5
        : cb.blockLayoutVariant === 'SIDE_WAREHOUSE'
          ? 0.85
          : rawVariantRoll;

  // Variant 1 (~33%): CORRIDOR_YARD — Twin massive Kwai Chung Flatted Factories (44-88m) framing a compact central container dock
  if (variantRoll < 0.34 && (spanU >= 52 || spanV >= 46)) {
    const flankAlongU = spanU >= 52;
    let yardMinU = -spanU * 0.5;
    let yardMaxU = spanU * 0.5;
    let yardMinV = -spanV * 0.5;
    let yardMaxV = spanV * 0.5;

    if (flankAlongU) {
      const whU = round2(Math.min(42.0, Math.max(18.0, spanU * randRange(rng, 0.31, 0.36))));
      const whV = round2(Math.min(spanV, 88.0));
      const whLeft = tryCommitLocalBlock(
        subFrame,
        -spanU * 0.5 + whU * 0.5,
        0,
        whU,
        whV,
        0,
        {
          id: `${cb.id}_bldg_${bldgSeq}`,
          meshId: 'demo_building',
          visualHeight: randRange(rng, 44.0, 80.0),
          coverType: 'FULL_WALL',
        },
        innerPoly,
        placed,
        2.8,
        1.6,
        commitBlock
      );
      if (whLeft) {
        bldgSeq++;
        localBuildings.push(whLeft);
        yardMinU = -spanU * 0.5 + whU + apronGap;
      }
      const whRight = tryCommitLocalBlock(
        subFrame,
        spanU * 0.5 - whU * 0.5,
        0,
        whU,
        whV,
        0,
        {
          id: `${cb.id}_bldg_${bldgSeq}`,
          meshId: 'demo_building',
          visualHeight: randRange(rng, 52.0, 88.0),
          coverType: 'FULL_WALL',
        },
        innerPoly,
        placed,
        2.8,
        1.6,
        commitBlock
      );
      if (whRight) {
        bldgSeq++;
        localBuildings.push(whRight);
        yardMaxU = spanU * 0.5 - whU - apronGap;
      }
    } else {
      const whV = round2(Math.min(34.0, Math.max(15.0, spanV * randRange(rng, 0.31, 0.36))));
      const whU = round2(Math.min(spanU, 96.0));
      const whNorth = tryCommitLocalBlock(
        subFrame,
        0,
        -spanV * 0.5 + whV * 0.5,
        whU,
        whV,
        0,
        {
          id: `${cb.id}_bldg_${bldgSeq}`,
          meshId: 'demo_building',
          visualHeight: randRange(rng, 40.0, 72.0),
          coverType: 'FULL_WALL',
        },
        innerPoly,
        placed,
        2.8,
        1.6,
        commitBlock
      );
      if (whNorth) {
        bldgSeq++;
        localBuildings.push(whNorth);
        yardMinV = -spanV * 0.5 + whV + apronGap;
      }
      const whSouth = tryCommitLocalBlock(
        subFrame,
        0,
        spanV * 0.5 - whV * 0.5,
        whU,
        whV,
        0,
        {
          id: `${cb.id}_bldg_${bldgSeq}`,
          meshId: 'demo_building',
          visualHeight: randRange(rng, 44.0, 76.0),
          coverType: 'FULL_WALL',
        },
        innerPoly,
        placed,
        2.8,
        1.6,
        commitBlock
      );
      if (whSouth) {
        bldgSeq++;
        localBuildings.push(whSouth);
        yardMaxV = spanV * 0.5 - whV - apronGap;
      }
    }

    if (localBuildings.length >= 1) {
      const cSpanU = yardMaxU - yardMinU;
      const cSpanV = yardMaxV - yardMinV;
      const cMidU = (yardMinU + yardMaxU) * 0.5;
      const cMidV = (yardMinV + yardMaxV) * 0.5;
      if (cSpanU >= 9 && cSpanV >= 9) {
        const rowsAlongU = cSpanU >= cSpanV;
        const laneW = round2(randRange(rng, 3.7, 4.3));
        const alongS = rowsAlongU ? cSpanU : cSpanV;
        const acrossS = rowsAlongU ? cSpanV : cSpanU;
        const rowPitch = 2.4 + laneW;
        const rCount = Math.max(1, Math.min(4, Math.floor((acrossS + laneW) / rowPitch)));
        const totAcross = rCount * 2.4 + (rCount - 1) * laneW;
        const colStep = 7.4;
        const colCount = Math.max(1, Math.min(5, Math.floor((alongS + 1.4) / colStep)));
        const startAlong = -((colCount - 1) * colStep) * 0.5;

        for (let r = 0; r < rCount; r++) {
          const acrossOff = -totAcross * 0.5 + 1.2 + r * rowPitch;
          for (let c = 0; c < colCount; c++) {
            if (rng() < 0.18) continue;
            const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
            const alongOff = startAlong + c * colStep;
            const cov = tryCommitLocalBlock(
              subFrame,
              cMidU + (rowsAlongU ? alongOff : acrossOff),
              cMidV + (rowsAlongU ? acrossOff : alongOff),
              tmpl.width,
              tmpl.depth,
              rowsAlongU ? 0 : Math.PI * 0.5,
              {
                id: `${cb.id}_cov_${coverSeq}`,
                meshId: tmpl.meshId,
                visualHeight: tmpl.visualHeight,
                coverType: tmpl.coverType,
              },
              innerPoly,
              placed,
              2.0,
              0.6,
              commitBlock,
              undefined,
              3.5
            );
            if (cov) coverSeq++;
          }
        }

        // Flanking support piers at the corridor entrances
        const pierOff = Math.max(2.0, alongS * 0.5 - 1.5);
        for (const endSign of [-1, 1]) {
          for (const sideS of [-1, 1]) {
            const pAlong = endSign * pierOff;
            const pAcross = sideS * Math.max(2.5, acrossS * 0.5 - 1.5);
            const pier = tryCommitLocalBlock(
              subFrame,
              cMidU + (rowsAlongU ? pAlong : pAcross),
              cMidV + (rowsAlongU ? pAcross : pAlong),
              2.4,
              2.4,
              0,
              {
                id: `${cb.id}_pier_${pierSeq}`,
                meshId: 'demo_building',
                visualHeight: randRange(rng, 4.8, 5.8),
                coverType: 'FULL_WALL',
              },
              innerPoly,
              placed,
              3.5,
              3.5,
              commitBlock
            );
            if (pier) pierSeq++;
          }
        }
      }
      cb.blockLayoutVariant = 'CORRIDOR_YARD';
      return true;
    }
  }

  // Variant 2 (~33%): CORNER_STAGE — Fused L-shaped Hong Kong Flatted Factory (~65% lot coverage) + corner container & pier dock
  if (variantRoll >= 0.34 && variantRoll < 0.68 && spanU >= 42 && spanV >= 32) {
    const seam = 0.12;
    const flipU = rng() < 0.5 ? -1 : 1;
    const flipV = rng() < 0.5 ? -1 : 1;
    const hallU = round2(Math.min(78.0, Math.max(24.0, spanU * randRange(rng, 0.56, 0.64))));
    const hallV = round2(Math.min(54.0, Math.max(18.0, spanV * randRange(rng, 0.52, 0.6))));
    const siloU = round2(Math.min(38.0, Math.max(16.0, hallU * 0.58)));
    const siloV = round2(Math.min(38.0, Math.max(10.0, spanV - hallV - seam)));
    const seamIds = new Set<string>();

    const hallCenterU = flipU * (spanU * 0.5 - hallU * 0.5);
    const hallCenterV = flipV * (spanV * 0.5 - hallV * 0.5);
    const hall = tryCommitLocalBlock(
      subFrame,
      hallCenterU,
      hallCenterV,
      hallU,
      hallV,
      0,
      {
        id: `${cb.id}_bldg_${bldgSeq}`,
        meshId: 'demo_building',
        visualHeight: randRange(rng, 42.0, 70.0),
        coverType: 'FULL_WALL',
      },
      innerPoly,
      placed,
      2.8,
      1.6,
      commitBlock
    );
    if (hall) {
      bldgSeq++;
      localBuildings.push(hall);
      seamIds.add(hall.id);

      // Tall industrial silo/annex forming an L-corner via 0.12m seam
      if (siloV >= 8.0) {
        const siloCenterU = flipU * (spanU * 0.5 - siloU * 0.5);
        const siloCenterV = flipV * (spanV * 0.5 - hallV - seam - siloV * 0.5);
        const silo = tryCommitLocalBlock(
          subFrame,
          siloCenterU,
          siloCenterV,
          siloU,
          siloV,
          0,
          {
            id: `${cb.id}_bldg_${bldgSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 56.0, 96.0),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          2.8,
          1.6,
          commitBlock,
          seamIds
        );
        if (silo) {
          bldgSeq++;
          localBuildings.push(silo);
        }
      }

      // Structured concrete gantry pier grid + shipping containers in the open staging yard
      const openMinU = flipU < 0 ? -spanU * 0.5 + hallU + apronGap : -spanU * 0.5;
      const openMaxU = flipU < 0 ? spanU * 0.5 : spanU * 0.5 - hallU - apronGap;
      const openSpanU = openMaxU - openMinU;
      const openMidU = (openMinU + openMaxU) * 0.5;

      if (openSpanU >= 10) {
        const pierPitchU = 11.5;
        const pierPitchV = 11.5;
        const pCols = Math.max(2, Math.min(5, Math.floor((openSpanU - 2) / pierPitchU) + 1));
        const pRows = Math.max(2, Math.min(4, Math.floor((spanV - 2) / pierPitchV) + 1));
        const pStartU = openMidU - ((pCols - 1) * pierPitchU) * 0.5;
        const pStartV = -((pRows - 1) * pierPitchV) * 0.5;

        for (let pc = 0; pc < pCols; pc++) {
          for (let pr = 0; pr < pRows; pr++) {
            const pier = tryCommitLocalBlock(
              subFrame,
              pStartU + pc * pierPitchU,
              pStartV + pr * pierPitchV,
              2.4,
              2.4,
              0,
              {
                id: `${cb.id}_pier_${pierSeq}`,
                meshId: 'demo_building',
                visualHeight: randRange(rng, 4.8, 5.8),
                coverType: 'FULL_WALL',
              },
              innerPoly,
              placed,
              3.6,
              3.6,
              commitBlock
            );
            if (pier) pierSeq++;
          }
        }

        // Slot shipping containers cleanly in the center of each pier bay (>= 3.6m lanes all around)
        for (let pc = 0; pc < pCols - 1; pc++) {
          for (let pr = 0; pr < pRows - 1; pr++) {
            if (rng() < 0.15) continue;
            const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
            const bayU = pStartU + (pc + 0.5) * pierPitchU;
            const bayV = pStartV + (pr + 0.5) * pierPitchV;
            const cov = tryCommitLocalBlock(
              subFrame,
              bayU,
              bayV,
              tmpl.width,
              tmpl.depth,
              rng() < 0.3 ? Math.PI * 0.5 : 0,
              {
                id: `${cb.id}_cov_${coverSeq}`,
                meshId: tmpl.meshId,
                visualHeight: tmpl.visualHeight,
                coverType: tmpl.coverType,
              },
              innerPoly,
              placed,
              2.0,
              0.8,
              commitBlock,
              undefined,
              2.8
            );
            if (cov) coverSeq++;
          }
        }
      }

      cb.blockLayoutVariant = 'CORNER_STAGE';
      return true;
    }
  }

  // Variant 3: SIDE_WAREHOUSE — Massive Kwun Tong Flatted Factory (60-68% of lot) + compact lorry/container apron & canopy piers
  const splitAlongU = spanU >= spanV * 1.45;
  let yardMinU = -spanU * 0.5;
  let yardMaxU = spanU * 0.5;
  let yardMinV = -spanV * 0.5;
  let yardMaxV = spanV * 0.5;

  const sideSign = rng() < 0.5 ? -1 : 1;

  if (splitAlongU) {
    const whU = round2(Math.min(92, Math.max(28, spanU * randRange(rng, 0.56, 0.65))));
    const whV = round2(Math.min(spanV, 82));
    const whCenterU = sideSign < 0 ? -spanU * 0.5 + whU * 0.5 : spanU * 0.5 - whU * 0.5;
    const wh = tryCommitLocalBlock(
      subFrame,
      whCenterU,
      0,
      whU,
      whV,
      0,
      {
        id: `${cb.id}_bldg_${bldgSeq}`,
        meshId: 'demo_building',
        visualHeight: randRange(rng, 48.0, 88.0),
        coverType: 'FULL_WALL',
      },
      innerPoly,
      placed,
      2.8,
      1.6,
      commitBlock
    );
    if (!wh) return false;
    bldgSeq++;
    localBuildings.push(wh);

    if (sideSign < 0) yardMinU = -spanU * 0.5 + whU + apronGap;
    else yardMaxU = spanU * 0.5 - whU - apronGap;

    // On very long blocks, add a 1-story (4.8-5.8m) dispatch gatehouse on the opposite end for human-scale roof contrast
    if (yardMaxU - yardMinU >= 42) {
      const annexU = round2(randRange(rng, 14.0, 19.5));
      const annexV = round2(Math.min(spanV * 0.65, 26.0));
      const annexCenterU = sideSign < 0 ? spanU * 0.5 - annexU * 0.5 : -spanU * 0.5 + annexU * 0.5;
      const annex = tryCommitLocalBlock(
        subFrame,
        annexCenterU,
        0,
        annexU,
        annexV,
        0,
        {
          id: `${cb.id}_bldg_${bldgSeq}`,
          meshId: 'demo_building',
          visualHeight: randRange(rng, 4.8, 5.8),
          coverType: 'FULL_WALL',
        },
        innerPoly,
        placed,
        2.8,
        1.6,
        commitBlock
      );
      if (annex) {
        bldgSeq++;
        localBuildings.push(annex);
        if (sideSign < 0) yardMaxU = spanU * 0.5 - annexU - apronGap;
        else yardMinU = -spanU * 0.5 + annexU + apronGap;
      }
    }
  } else {
    const whV = round2(Math.min(58, Math.max(22.0, spanV * randRange(rng, 0.56, 0.65))));
    const whU = round2(Math.min(spanU, 102));
    const whCenterV = sideSign < 0 ? -spanV * 0.5 + whV * 0.5 : spanV * 0.5 - whV * 0.5;
    const wh = tryCommitLocalBlock(
      subFrame,
      0,
      whCenterV,
      whU,
      whV,
      0,
      {
        id: `${cb.id}_bldg_${bldgSeq}`,
        meshId: 'demo_building',
        visualHeight: randRange(rng, 48.0, 88.0),
        coverType: 'FULL_WALL',
      },
      innerPoly,
      placed,
      2.8,
      1.6,
      commitBlock
    );
    if (!wh) return false;
    bldgSeq++;
    localBuildings.push(wh);

    if (sideSign < 0) yardMinV = -spanV * 0.5 + whV + apronGap;
    else yardMaxV = spanV * 0.5 - whV - apronGap;
  }

  const yardSpanU = yardMaxU - yardMinU;
  const yardSpanV = yardMaxV - yardMinV;
  const yardMidU = (yardMinU + yardMaxU) * 0.5;
  const yardMidV = (yardMinV + yardMaxV) * 0.5;

  if (yardSpanU >= 10 && yardSpanV >= 8) {
    // Structured parallel rows of shipping-container cover (MID_COVER) with >= 3.5m navigable lanes
    const rowsAlongU = yardSpanU >= yardSpanV;
    const laneWidth = round2(randRange(rng, 3.7, 4.4)); // strictly >= 3.5m
    const contW = 6.0;
    const contD = 2.4;
    const rowPitch = contD + laneWidth;
    const colGap = round2(randRange(rng, 1.0, 1.8));
    const crossAisleEvery = 2;

    const alongSpan = rowsAlongU ? yardSpanU : yardSpanV;
    const acrossSpan = rowsAlongU ? yardSpanV : yardSpanU;
    const pierSize = 2.4;
    const reservePierStrip = acrossSpan >= 14.5;
    const pierBand = reservePierStrip ? pierSize + laneWidth : 0;
    const containerAcrossSpan = acrossSpan - pierBand;
    const containerAcrossCenter = reservePierStrip ? -pierBand * 0.5 : 0;

    const rowCount = Math.max(1, Math.min(4, Math.floor((containerAcrossSpan + laneWidth) / rowPitch)));
    const totalAcross = rowCount * contD + (rowCount - 1) * laneWidth;

    // Build column positions along the row with periodic >= 3.6m cross-aisles
    const colCenters: number[] = [];
    let cursor = -alongSpan * 0.5 + contW * 0.5 + 0.5;
    let idxInGroup = 0;
    while (cursor + contW * 0.5 <= alongSpan * 0.5 - 0.5 && colCenters.length < 7) {
      colCenters.push(cursor);
      idxInGroup++;
      const gap = idxInGroup >= crossAisleEvery ? Math.max(3.6, laneWidth) : colGap;
      if (idxInGroup >= crossAisleEvery) idxInGroup = 0;
      cursor += contW + gap;
    }

    for (let r = 0; r < rowCount; r++) {
      const acrossOffset = containerAcrossCenter - totalAcross * 0.5 + contD * 0.5 + r * rowPitch;
      for (const alongOffset of colCenters) {
        if (rng() < 0.16) continue; // organic tactical gaps in container rows
        const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
        const lu = yardMidU + (rowsAlongU ? alongOffset : acrossOffset);
        const lv = yardMidV + (rowsAlongU ? acrossOffset : alongOffset);
        const rotOff = rowsAlongU ? 0 : Math.PI * 0.5;
        const cov = tryCommitLocalBlock(
          subFrame,
          lu,
          lv,
          tmpl.width,
          tmpl.depth,
          rotOff,
          {
            id: `${cb.id}_cov_${coverSeq}`,
            meshId: tmpl.meshId,
            visualHeight: tmpl.visualHeight,
            coverType: tmpl.coverType,
          },
          innerPoly,
          placed,
          2.0,
          0.6,
          commitBlock,
          undefined,
          3.5
        );
        if (cov) coverSeq++;
      }
    }

    // Concrete support piers flanking the outer edge of the yard (clean structural rhythm, >= 3.5m lanes)
    if (reservePierStrip) {
      const pierSpacing = 12.0;
      const pierCount = Math.max(2, Math.min(5, Math.floor((alongSpan - 2) / pierSpacing) + 1));
      const pierStart = -((pierCount - 1) * pierSpacing) * 0.5;
      const outerEdgeOffset = acrossSpan * 0.5 - pierSize * 0.5 - 0.3;
      for (let p = 0; p < pierCount; p++) {
        const alongPos = pierStart + p * pierSpacing;
        const lu = yardMidU + (rowsAlongU ? alongPos : outerEdgeOffset);
        const lv = yardMidV + (rowsAlongU ? outerEdgeOffset : alongPos);
        const pier = tryCommitLocalBlock(
          subFrame,
          lu,
          lv,
          pierSize,
          pierSize,
          0,
          {
            id: `${cb.id}_pier_${pierSeq}`,
            meshId: 'demo_building',
            visualHeight: randRange(rng, 4.8, 5.8),
            coverType: 'FULL_WALL',
          },
          innerPoly,
          placed,
          3.5,
          3.5,
          commitBlock
        );
        if (pier) pierSeq++;
      }
    }
  }

  if (localBuildings.length > 0) {
    cb.blockLayoutVariant = 'SIDE_WAREHOUSE';
    return true;
  }
  return false;
}

function populateStreetBlock(
  cb: CityBlock,
  density: DensityTier,
  innerPoly: readonly Vec2[],
  frame: LocalFrame,
  lb: { minX: number; maxX: number; minZ: number; maxZ: number },
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  // Priority 2: Roll neighborhood-matched brutalist mega-industrial gray-box layout
  // with graceful fallback to the greedy packer on small/wedge blocks.
  const rect = findLargestInscribedRect(innerPoly, frame, lb);
  if (rect) {
    if (cb.neighborhood === 'CANYON_CORE') {
      if (tryPopulateMonolithSlab(cb, innerPoly, rect, rng, placed, commitBlock)) {
        cb.blockLayout = 'MONOLITH_SLAB';
        return;
      }
    } else if (cb.neighborhood === 'SPRAWL_MAZE') {
      if (tryPopulateServiceTrench(cb, innerPoly, rect, rng, placed, commitBlock)) {
        cb.blockLayout = 'SERVICE_TRENCH';
        return;
      }
    } else if (cb.neighborhood === 'CARGO_FRINGE') {
      if (tryPopulateIndustrialYard(cb, innerPoly, rect, rng, placed, commitBlock)) {
        cb.blockLayout = 'INDUSTRIAL_YARD';
        return;
      }
    }
  }

  cb.blockLayout = 'GREEDY_FALLBACK';
  populateStreetBlockGreedy(cb, density, innerPoly, frame, lb, rng, placed, commitBlock);
}

function populateStreetBlockGreedy(
  cb: CityBlock,
  density: DensityTier,
  innerPoly: readonly Vec2[],
  frame: LocalFrame,
  lb: { minX: number; maxX: number; minZ: number; maxZ: number },
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  const isSprawl = cb.neighborhood === 'SPRAWL_MAZE';
  const alleyGap = isSprawl ? 3.2 : density === 'HIGH' ? 3.4 : density === 'MEDIUM' ? 3.8 : 4.2;
  const maxHeroBuildings = isSprawl ? 2 : density === 'HIGH' ? 3 : density === 'MEDIUM' ? 3 : 2;
  const maxFillerGrayboxes = isSprawl ? 1 : density === 'HIGH' ? 2 : density === 'MEDIUM' ? 2 : 1;
  const maxFootprintW = isSprawl ? 64 : density === 'HIGH' ? 96 : density === 'MEDIUM' ? 82 : 68;
  const maxFootprintD = isSprawl ? 48 : density === 'HIGH' ? 72 : density === 'MEDIUM' ? 60 : 48;
  const minHeroDim = isSprawl ? 11.5 : 13.0;

  const localBuildings: MapColliderBlock[] = [];
  let bldgSeq = 1;

  for (let slot = 0; slot < maxHeroBuildings; slot++) {
    const fit = findBestInscribedBuilding(innerPoly, true, 0, frame, lb, placed, undefined, {
      gridSteps: 9,
      maxW: slot === 0 ? maxFootprintW : Math.max(20, maxFootprintW * 0.85),
      maxD: slot === 0 ? maxFootprintD : Math.max(16, maxFootprintD * 0.85),
      minDim: minHeroDim,
      gateClearance: 0,
      wallClearance: alleyGap,
      coverClearance: 1.6,
    });
    if (!fit) break;

    let visualHeight: number;
    if (density === 'HIGH') {
      // High-density downtown core: towering cyberpunk skyscrapers piercing above camera ceiling
      visualHeight =
        slot === 0 || rng() < 0.7 ? randRange(rng, 76.0, 136.0) : randRange(rng, 44.0, 84.0);
    } else if (density === 'MEDIUM') {
      visualHeight = rng() < 0.45 ? randRange(rng, 54.0, 96.0) : randRange(rng, 40.0, 68.0);
    } else {
      visualHeight = slot === 0 ? randRange(rng, 40.0, 68.0) : randRange(rng, 4.6, 5.8);
    }

    const bldg: MapColliderBlock = {
      id: `${cb.id}_bldg_${bldgSeq++}`,
      meshId: 'demo_building',
      x: fit.x,
      z: fit.z,
      width: fit.width,
      depth: fit.depth,
      visualHeight: round2(visualHeight),
      rotationY: fit.rotationY,
      coverType: 'FULL_WALL',
    };
    commitBlock(bldg);
    localBuildings.push(bldg);
  }

  for (let slot = 0; slot < maxFillerGrayboxes; slot++) {
    const fit = findBestInscribedBuilding(innerPoly, true, 0, frame, lb, placed, undefined, {
      gridSteps: 9,
      maxW: 28,
      maxD: 20,
      minDim: 5.5,
      maxAspect: 4.2,
      gateClearance: 0,
      wallClearance: alleyGap,
      coverClearance: 1.6,
    });
    if (!fit) break;

    // Bimodal: either a full multi-story annex (>=34m) or a 1-story utility outbuilding (4.5-5.8m)
    const fillerH =
      density === 'HIGH'
        ? randRange(rng, 36.0, 76.0)
        : fit.width >= 14 && fit.depth >= 12
          ? randRange(rng, 34.0, 60.0)
          : randRange(rng, 4.5, 5.8);

    const bldg: MapColliderBlock = {
      id: `${cb.id}_bldg_${bldgSeq++}`,
      meshId: 'demo_building',
      x: fit.x,
      z: fit.z,
      width: fit.width,
      depth: fit.depth,
      visualHeight: round2(fillerH),
      rotationY: fit.rotationY,
      coverType: 'FULL_WALL',
    };
    commitBlock(bldg);
    localBuildings.push(bldg);
  }

  const maxConnectorCover = density === 'HIGH' ? 2 : density === 'MEDIUM' ? 2 : 3;
  placeBuildingConnectorCover(
    cb.id,
    localBuildings,
    innerPoly,
    true,
    0,
    undefined,
    CONNECTOR_COVER_TEMPLATES,
    maxConnectorCover,
    rng,
    placed,
    commitBlock
  );
}

function tryCommitCompoundLocalBlock(
  cb: CityBlock,
  subFrame: LocalFrame,
  lu: number,
  lv: number,
  width: number,
  depth: number,
  rotOffset: number,
  spec: {
    id: string;
    meshId: string;
    visualHeight: number;
    coverType: CoverType;
  },
  edgeMargin: number,
  gateClearance: number,
  placed: readonly PlacedEntry[],
  wallClearance: number,
  coverClearance: number,
  commitBlock: (block: MapColliderBlock) => void,
  seamPartnerIds?: ReadonlySet<string>,
  coverToWallClearance?: number
): MapColliderBlock | null {
  const w = round2(width);
  const d = round2(depth);
  if (w < 1.0 || d < 1.0) return null;
  const wp = toWorld(subFrame, lu, lv);
  const rotY = round2(subFrame.rotY + rotOffset);
  const cand: MapColliderBlock = {
    id: spec.id,
    meshId: spec.meshId,
    x: wp.x,
    z: wp.z,
    width: w,
    depth: d,
    visualHeight: round2(spec.visualHeight),
    rotationY: rotY,
    coverType: spec.coverType,
  };
  if (
    !obbFitsInsideSimplePolygon(
      cand.x,
      cand.z,
      cand.width,
      cand.depth,
      cand.rotationY,
      cb.polygon,
      false,
      edgeMargin
    )
  ) {
    return null;
  }
  if (!isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, cb.gates, gateClearance)) {
    return null;
  }
  if (hasOverlap(cand, placed, wallClearance, coverClearance, seamPartnerIds, coverToWallClearance)) {
    return null;
  }
  commitBlock(cand);
  return cand;
}

function findCompoundCoreRect(
  cb: CityBlock,
  frame: LocalFrame,
  lb: { minX: number; maxX: number; minZ: number; maxZ: number },
  placed: readonly PlacedEntry[],
  edgeMargin: number
): InscribedRect | null {
  const spanX = lb.maxX - lb.minX;
  const spanZ = lb.maxZ - lb.minZ;
  const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
    gridSteps: 8,
    maxW: Math.min(spanX, 175),
    maxD: Math.min(spanZ, 132),
    minDim: 24,
    maxAspect: 4.0,
    gateClearance: 5.5,
    wallClearance: 2.8,
    coverClearance: 1.8,
  });
  if (!fit) return null;
  if (fit.depth > fit.width) {
    const rotY = round2(fit.rotationY + Math.PI * 0.5);
    return {
      frame: { cx: fit.x, cz: fit.z, rotY, cos: Math.cos(rotY), sin: Math.sin(rotY) },
      spanU: fit.depth,
      spanV: fit.width,
    };
  }
  return {
    frame: {
      cx: fit.x,
      cz: fit.z,
      rotY: fit.rotationY,
      cos: Math.cos(fit.rotationY),
      sin: Math.sin(fit.rotationY),
    },
    spanU: fit.width,
    spanV: fit.depth,
  };
}

function placeSteppedCitadelAt(
  cb: CityBlock,
  subFrame: LocalFrame,
  centerU: number,
  centerV: number,
  effU: number,
  effV: number,
  towerMinH: number,
  towerMaxH: number,
  edgeMargin: number,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void,
  localBuildings: MapColliderBlock[],
  nextHqId: () => string
): boolean {
  const seam = 0.12;
  const coreSide = Math.min(effU * 0.62, effV * 0.64, 54.0);
  const towerU = round2(Math.max(18.0, Math.min(effU - 8.5, coreSide * randRange(rng, 0.94, 1.1))));
  const towerV = round2(Math.max(16.0, Math.min(effV - 8.5, coreSide * randRange(rng, 0.9, 1.08))));
  const podAV = round2(effV - towerV - seam);
  const shU = round2(effU - towerU - seam);
  if (podAV < 6.0 || shU < 6.0) return false;

  const flipU = rng() < 0.5 ? 1 : -1;
  const flipV = rng() < 0.5 ? 1 : -1;
  const seamIds = new Set<string>();

  const tU = centerU + flipU * (effU * 0.5 - towerU * 0.5);
  const tV = centerV + flipV * (effV * 0.5 - towerV * 0.5);
  const tower = tryCommitCompoundLocalBlock(
    cb,
    subFrame,
    tU,
    tV,
    towerU,
    towerV,
    0,
    {
      id: nextHqId(),
      meshId: 'demo_hq',
      visualHeight: randRange(rng, towerMinH, towerMaxH),
      coverType: 'FULL_WALL',
    },
    edgeMargin,
    5.5,
    placed,
    3.0,
    1.8,
    commitBlock
  );
  if (!tower) return false;
  localBuildings.push(tower);
  seamIds.add(tower.id);

  const podH = randRange(rng, 28.0, 44.0);
  const podA = tryCommitCompoundLocalBlock(
    cb,
    subFrame,
    centerU,
    centerV - flipV * (effV * 0.5 - podAV * 0.5),
    effU,
    podAV,
    0,
    {
      id: nextHqId(),
      meshId: 'demo_hq',
      visualHeight: podH,
      coverType: 'FULL_WALL',
    },
    edgeMargin,
    5.5,
    placed,
    3.0,
    1.8,
    commitBlock,
    seamIds
  );
  if (podA) {
    localBuildings.push(podA);
    seamIds.add(podA.id);
  }

  const sh = tryCommitCompoundLocalBlock(
    cb,
    subFrame,
    centerU - flipU * (effU * 0.5 - shU * 0.5),
    tV,
    shU,
    towerV,
    0,
    {
      id: nextHqId(),
      meshId: 'demo_hq',
      visualHeight: randRange(rng, 52.0, 88.0),
      coverType: 'FULL_WALL',
    },
    edgeMargin,
    5.5,
    placed,
    3.0,
    1.8,
    commitBlock,
    seamIds
  );
  if (sh) {
    localBuildings.push(sh);
    seamIds.add(sh.id);
  }
  return true;
}

function populateCompoundBlock(
  cb: CityBlock,
  frame: LocalFrame,
  lb: { minX: number; maxX: number; minZ: number; maxZ: number },
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  const localBuildings: MapColliderBlock[] = [];
  let bldgSeq = 1;
  let pierSeq = 1;
  let compCovSeq = 1;
  const edgeMargin = 4.2;
  const tier = cb.compoundTier ?? 'STANDARD';
  const nextHqId = (): string => `${cb.id}_hq_${bldgSeq++}`;

  const coreRect = findCompoundCoreRect(cb, frame, lb, placed, edgeMargin);
  let structuredPlaced = false;

  if (coreRect && coreRect.spanU >= 24 && coreRect.spanV >= 20) {
    const { frame: subFrame, spanU, spanV } = coreRect;
    const rawRoll = rng();
    const reqVar = cb.blockLayoutVariant;
    const roll =
      reqVar === 'MEGACORP_ARCOLOGY'
        ? 0.2
        : reqVar === 'BLACKSITE_GRID'
          ? 0.8
          : reqVar === 'FORTRESS_CITADEL' || reqVar === 'CITADEL_COURTYARD'
            ? 0.15
            : reqVar === 'DATA_VAULT_CAMPUS' || reqVar === 'TWIN_WING_HQ'
              ? 0.5
              : reqVar === 'REACTOR_FOUNDRY' || reqVar === 'LOGISTICS_DEPOT'
                ? 0.85
                : rawRoll;

    if (tier === 'SUPER_MEGA') {
      // SUPER_MEGA (2-block fortress): MEGACORP_ARCOLOGY vs BLACKSITE_GRID
      if (roll < 0.5 && spanU >= 48) {
        // MEGACORP_ARCOLOGY: twin colossal stepped citadels (100–148m) flanking a central fortified plaza spine
        const plazaGap = round2(randRange(rng, 10.0, 14.0));
        const halfU = round2(Math.min(72.0, (spanU - plazaGap) * 0.5));
        const effV = round2(Math.min(spanV, 76.0));
        const okL = placeSteppedCitadelAt(
          cb, subFrame, -(plazaGap * 0.5 + halfU * 0.5), 0, halfU, effV,
          100.0, 148.0, edgeMargin, rng, placed, commitBlock, localBuildings, nextHqId
        );
        const okR = placeSteppedCitadelAt(
          cb, subFrame, plazaGap * 0.5 + halfU * 0.5, 0, halfU, effV,
          92.0, 140.0, edgeMargin, rng, placed, commitBlock, localBuildings, nextHqId
        );
        if (okL || okR) {
          // Fortified vehicle & barricade spine between the twin citadels
          for (const vOff of [-effV * 0.25, 0, effV * 0.25]) {
            const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
            const cov = tryCommitCompoundLocalBlock(
              cb, subFrame, 0, vOff, tmpl.width, tmpl.depth, Math.PI * 0.5,
              { id: `${cb.id}_cov_arc_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
              3.5, 5.2, placed, 2.2, 2.2, commitBlock
            );
            if (cov) compCovSeq++;
          }
          cb.blockLayoutVariant = 'MEGACORP_ARCOLOGY';
          structuredPlaced = true;
        }
      }

      if (!structuredPlaced) {
        // BLACKSITE_GRID: towering central command monolith surrounded by a structured mega-vault grid
        const alley = 5.2;
        const cols = spanU >= 82 ? 3 : 2;
        const rows = spanV >= 68 ? 3 : 2;
        const cellU = round2((Math.min(spanU, 112) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 84) - alley * (rows - 1)) / rows);
        const totU = cols * cellU + (cols - 1) * alley;
        const totV = rows * cellV + (rows - 1) * alley;
        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            const isCenter = c === Math.floor(cols / 2) && r === Math.floor(rows / 2);
            const h = isCenter ? randRange(rng, 96.0, 144.0) : randRange(rng, 44.0, 88.0);
            const blk = tryCommitCompoundLocalBlock(
              cb, subFrame,
              -totU * 0.5 + cellU * 0.5 + c * (cellU + alley),
              -totV * 0.5 + cellV * 0.5 + r * (cellV + alley),
              cellU * 0.94, cellV * 0.94, 0,
              { id: nextHqId(), meshId: 'demo_hq', visualHeight: h, coverType: 'FULL_WALL' },
              edgeMargin, 5.5, placed, 3.0, 1.8, commitBlock
            );
            if (blk) localBuildings.push(blk);
          }
        }
        if (localBuildings.length > 0) {
          cb.blockLayoutVariant = 'BLACKSITE_GRID';
          structuredPlaced = true;
        }
      }
    } else if (tier === 'MEGA') {
      // MEGA (annexed fortress): FORTRESS_CITADEL | DATA_VAULT_CAMPUS | REACTOR_FOUNDRY
      if (roll < 0.34) {
        // FORTRESS_CITADEL: colossal stepped L-citadel (92–140m) + open fortified courtyard
        const effU = round2(Math.min(spanU * 0.84, 86.0));
        const effV = round2(Math.min(spanV * 0.86, 70.0));
        if (
          placeSteppedCitadelAt(
            cb, subFrame, 0, 0, effU, effV,
            92.0, 140.0, edgeMargin, rng, placed, commitBlock, localBuildings, nextHqId
          )
        ) {
          cb.blockLayoutVariant = 'FORTRESS_CITADEL';
          structuredPlaced = true;
        }
      } else if (roll < 0.67) {
        // DATA_VAULT_CAMPUS: tight grid of broad monolithic server-vault blocks + kill corridors
        const alley = round2(randRange(rng, 4.6, 5.6));
        const cols = spanU >= 68 ? 3 : 2;
        const rows = spanV >= 40 ? 2 : 1;
        const cellU = round2((Math.min(spanU, 96) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 64) - alley * (rows - 1)) / rows);
        if (cellU >= 13.5 && cellV >= 13.5) {
          const totU = cols * cellU + (cols - 1) * alley;
          const totV = rows * cellV + (rows - 1) * alley;
          for (let c = 0; c < cols; c++) {
            for (let r = 0; r < rows; r++) {
              const isPrimary = c === 0 && r === 0;
              const blk = tryCommitCompoundLocalBlock(
                cb, subFrame,
                -totU * 0.5 + cellU * 0.5 + c * (cellU + alley),
                -totV * 0.5 + cellV * 0.5 + r * (cellV + alley),
                round2(cellU * 0.94), round2(cellV * 0.94), 0,
                {
                  id: nextHqId(),
                  meshId: 'demo_hq',
                  visualHeight: isPrimary ? randRange(rng, 80.0, 128.0) : randRange(rng, 44.0, 84.0),
                  coverType: 'FULL_WALL',
                },
                edgeMargin, 5.5, placed, 3.0, 1.8, commitBlock
              );
              if (blk) localBuildings.push(blk);
            }
          }
          if (localBuildings.length >= 2) {
            cb.blockLayoutVariant = 'DATA_VAULT_CAMPUS';
            structuredPlaced = true;
          }
        }
      } else {
        // REACTOR_FOUNDRY: twin parallel heavy industrial halls framing a gantry pier & container staging yard
        const hallU = round2(Math.min(30.0, Math.max(15.0, spanU * 0.28)));
        const hallV = round2(Math.min(spanV, 58.0));
        const apron = 4.4;
        const leftHall = tryCommitCompoundLocalBlock(
          cb, subFrame, -spanU * 0.5 + hallU * 0.5, 0, hallU, hallV, 0,
          { id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 52.0, 92.0), coverType: 'FULL_WALL' },
          edgeMargin, 5.5, placed, 3.0, 1.8, commitBlock
        );
        if (leftHall) localBuildings.push(leftHall);
        const rightHall = tryCommitCompoundLocalBlock(
          cb, subFrame, spanU * 0.5 - hallU * 0.5, 0, hallU, hallV, 0,
          { id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 44.0, 84.0), coverType: 'FULL_WALL' },
          edgeMargin, 5.5, placed, 3.0, 1.8, commitBlock
        );
        if (rightHall) localBuildings.push(rightHall);

        if (localBuildings.length > 0) {
          const midSpanU = spanU - hallU * 2 - apron * 2;
          if (midSpanU >= 9.0) {
            const laneW = 4.0;
            const rows = Math.max(1, Math.min(3, Math.floor((hallV - 4) / (2.4 + laneW))));
            const totV = rows * 2.4 + (rows - 1) * laneW;
            for (let r = 0; r < rows; r++) {
              const vPos = -totV * 0.5 + 1.2 + r * (2.4 + laneW);
              const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
              const cov = tryCommitCompoundLocalBlock(
                cb, subFrame, 0, vPos, tmpl.width, tmpl.depth, 0,
                { id: `${cb.id}_cov_fnd_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
                3.5, 5.2, placed, 2.0, 1.2, commitBlock, undefined, 3.5
              );
              if (cov) compCovSeq++;
            }
            for (const sU of [-1, 1]) {
              for (const sV of [-1, 1]) {
                const pier = tryCommitCompoundLocalBlock(
                  cb, subFrame, sU * Math.min(midSpanU * 0.4, 8.5), sV * Math.min(hallV * 0.42, 14.0), 2.4, 2.4, 0,
                  { id: `${cb.id}_pier_${pierSeq}`, meshId: 'demo_hq', visualHeight: randRange(rng, 4.8, 5.8), coverType: 'FULL_WALL' },
                  edgeMargin, 5.2, placed, 3.5, 3.5, commitBlock
                );
                if (pier) pierSeq++;
              }
            }
          }
          cb.blockLayoutVariant = 'REACTOR_FOUNDRY';
          structuredPlaced = true;
        }
      }
    } else {
      // STANDARD compound: CITADEL_COURTYARD | TWIN_WING_HQ | LOGISTICS_DEPOT
      if (roll < 0.34) {
        // CITADEL_COURTYARD: stepped central corporate citadel (84–132m) + open security courtyard
        const effU = round2(Math.min(spanU * 0.84, 72.0));
        const effV = round2(Math.min(spanV * 0.86, 60.0));
        if (
          placeSteppedCitadelAt(
            cb, subFrame, 0, 0, effU, effV,
            84.0, 132.0, edgeMargin, rng, placed, commitBlock, localBuildings, nextHqId
          )
        ) {
          cb.blockLayoutVariant = 'CITADEL_COURTYARD';
          structuredPlaced = true;
        }
      } else if (roll < 0.67 && spanV >= 26) {
        // TWIN_WING_HQ: two parallel dark-steel HQ slabs framing a fortified 7–9m loading corridor
        const corrW = round2(randRange(rng, 6.8, 8.8));
        const wingV = round2((spanV - corrW) * 0.5);
        const wingU = round2(Math.min(spanU, 86.0));
        if (wingV >= 8.5) {
          const wN = tryCommitCompoundLocalBlock(
            cb, subFrame, 0, -spanV * 0.5 + wingV * 0.5, wingU, wingV, 0,
            { id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 68.0, 112.0), coverType: 'FULL_WALL' },
            edgeMargin, 5.5, placed, 3.0, 1.8, commitBlock
          );
          if (wN) localBuildings.push(wN);
          const wS = tryCommitCompoundLocalBlock(
            cb, subFrame, 0, spanV * 0.5 - wingV * 0.5, wingU, wingV, 0,
            { id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 52.0, 92.0), coverType: 'FULL_WALL' },
            edgeMargin, 5.5, placed, 3.0, 1.8, commitBlock
          );
          if (wS) localBuildings.push(wS);
          if (localBuildings.length > 0) {
            for (const uOff of [-wingU * 0.25, 0, wingU * 0.25]) {
              const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
              const cov = tryCommitCompoundLocalBlock(
                cb, subFrame, uOff, randRange(rng, -1.2, 1.2), tmpl.width, tmpl.depth, 0,
                { id: `${cb.id}_cov_tw_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
                3.5, 5.2, placed, 2.0, 2.2, commitBlock
              );
              if (cov) compCovSeq++;
            }
            cb.blockLayoutVariant = 'TWIN_WING_HQ';
            structuredPlaced = true;
          }
        }
      } else {
        // LOGISTICS_DEPOT: heavy rear command HQ slab + structured container & vehicle staging yard
        const whU = round2(Math.min(34.0, Math.max(15.0, spanU * 0.42)));
        const whV = round2(Math.min(spanV, 52.0));
        const sideS = rng() < 0.5 ? -1 : 1;
        const wh = tryCommitCompoundLocalBlock(
          cb, subFrame, sideS * (spanU * 0.5 - whU * 0.5), 0, whU, whV, 0,
          { id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 52.0, 92.0), coverType: 'FULL_WALL' },
          edgeMargin, 5.5, placed, 3.0, 1.8, commitBlock
        );
        if (wh) {
          localBuildings.push(wh);
          const openU = spanU - whU - 4.4;
          const openMidU = -sideS * (whU * 0.5 + 2.2);
          if (openU >= 9.0) {
            const laneW = 4.0;
            const rows = Math.max(1, Math.min(3, Math.floor((whV - 3) / (2.4 + laneW))));
            const totV = rows * 2.4 + (rows - 1) * laneW;
            for (let r = 0; r < rows; r++) {
              const vPos = -totV * 0.5 + 1.2 + r * (2.4 + laneW);
              const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
              const cov = tryCommitCompoundLocalBlock(
                cb, subFrame, openMidU, vPos, tmpl.width, tmpl.depth, 0,
                { id: `${cb.id}_cov_dep_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
                3.5, 5.2, placed, 2.0, 1.2, commitBlock, undefined, 3.5
              );
              if (cov) compCovSeq++;
            }
          }
          cb.blockLayoutVariant = 'LOGISTICS_DEPOT';
          structuredPlaced = true;
        }
      }
    }
  }

  // Secondary wing-filler pass (populates annexed L-wings on MEGA / SUPER_MEGA, or acts as full fallback)
  const maxStructures = tier === 'SUPER_MEGA' ? 14 : tier === 'MEGA' ? 8 : 5;
  const targetStructures = structuredPlaced
    ? Math.min(maxStructures, localBuildings.length + (tier === 'SUPER_MEGA' ? 6 : tier === 'MEGA' ? 3 : 1))
    : Math.min(maxStructures, Math.max(4, Math.floor(cb.area / 1900)));

  for (let slot = localBuildings.length; slot < targetStructures; slot++) {
    const isPrimary = slot === 0;
    const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
      gridSteps: 9,
      maxW: isPrimary ? 58 : 38,
      maxD: isPrimary ? 44 : 28,
      minDim: isPrimary ? 12.0 : 8.5,
      maxAspect: 3.6,
      gateClearance: 5.5,
      wallClearance: 3.2,
      coverClearance: 2.0,
    });
    if (!fit) break;

    const visualHeight = isPrimary
      ? randRange(rng, 80.0, 132.0)
      : slot <= 2
        ? randRange(rng, 52.0, 92.0)
        : fit.width >= 14 && fit.depth >= 12
          ? randRange(rng, 38.0, 68.0)
          : randRange(rng, 4.8, 5.8);

    const bldg: MapColliderBlock = {
      id: nextHqId(),
      meshId: 'demo_hq',
      x: fit.x,
      z: fit.z,
      width: fit.width,
      depth: fit.depth,
      visualHeight: round2(visualHeight),
      rotationY: fit.rotationY,
      coverType: 'FULL_WALL',
    };
    commitBlock(bldg);
    localBuildings.push(bldg);
  }

  if (!cb.blockLayoutVariant) {
    cb.blockLayoutVariant = tier === 'SUPER_MEGA' ? 'BLACKSITE_GRID' : tier === 'MEGA' ? 'FORTRESS_CITADEL' : 'CITADEL_COURTYARD';
  }

  // Security checkpoint & loading yard cover inside compound gate approaches
  let yardSeq = 1;
  for (const g of cb.gates ?? []) {
    const inNx = -g.normalX;
    const inNz = -g.normalZ;
    const tangX = -inNz;
    const tangZ = inNx;
    const gateRot = Math.atan2(-tangZ, tangX);

    const yardOffsets: Array<[number, number, boolean]> = [
      [randRange(rng, 8.0, 11.5), randRange(rng, -6.5, -3.5), false],
      [randRange(rng, 8.0, 11.5), randRange(rng, 3.5, 6.5), true],
    ];
    for (const [inDist, sideOff, perpendicular] of yardOffsets) {
      const wx = round2(g.x + inNx * inDist + tangX * sideOff);
      const wz = round2(g.z + inNz * inDist + tangZ * sideOff);
      const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
      const rotY = round2(gateRot + (perpendicular ? Math.PI * 0.5 : 0));
      const cand: MapColliderBlock = {
        id: `${cb.id}_yard_${yardSeq}`,
        meshId: tmpl.meshId,
        x: wx,
        z: wz,
        width: tmpl.width,
        depth: tmpl.depth,
        visualHeight: tmpl.visualHeight,
        rotationY: rotY,
        coverType: tmpl.coverType,
      };
      if (
        obbFitsInsideSimplePolygon(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, cb.polygon, false, 3.2) &&
        isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, cb.gates, 5.2) &&
        !hasOverlap(cand, placed, 2.2, 2.2)
      ) {
        commitBlock(cand);
        yardSeq++;
      }
    }
  }

  const maxConnectorCover = Math.min(6, Math.max(3, localBuildings.length + 1));
  placeBuildingConnectorCover(
    cb.id,
    localBuildings,
    cb.polygon,
    false,
    3.5,
    cb.gates,
    COMPOUND_COVER_TEMPLATES,
    maxConnectorCover,
    rng,
    placed,
    commitBlock
  );
}
