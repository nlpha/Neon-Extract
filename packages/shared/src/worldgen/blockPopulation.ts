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
  coverClearance: number
): boolean {
  const isWall = cand.coverType === 'FULL_WALL';
  const candOBB = getBlockOBB(cand);
  const candAABB = getBlockAABB(cand);

  for (const existing of placed) {
    const pad =
      isWall && existing.block.coverType === 'FULL_WALL' ? wallClearance : coverClearance;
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
      const insetM = isSprawl ? 1.25 : density === 'HIGH' ? 1.0 : density === 'MEDIUM' ? 1.4 : 1.8;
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
  const isSprawl = cb.neighborhood === 'SPRAWL_MAZE';
  const alleyGap = isSprawl ? 2.8 : density === 'HIGH' ? 2.8 : density === 'MEDIUM' ? 3.2 : 4.0;
  const maxHeroBuildings = isSprawl ? 3 : density === 'HIGH' ? 5 : density === 'MEDIUM' ? 4 : 2;
  const maxFillerGrayboxes = isSprawl ? 2 : density === 'HIGH' ? 3 : density === 'MEDIUM' ? 2 : 1;
  const maxFootprintW = isSprawl ? 22 : density === 'HIGH' ? 42 : density === 'MEDIUM' ? 34 : 26;
  const maxFootprintD = isSprawl ? 18 : density === 'HIGH' ? 34 : density === 'MEDIUM' ? 26 : 20;
  const minHeroDim = isSprawl ? 5.0 : 6.5;

  const localBuildings: MapColliderBlock[] = [];
  let bldgSeq = 1;

  for (let slot = 0; slot < maxHeroBuildings; slot++) {
    const fit = findBestInscribedBuilding(innerPoly, true, 0, frame, lb, placed, undefined, {
      gridSteps: 9,
      maxW: slot === 0 ? maxFootprintW : Math.max(14, maxFootprintW * 0.82),
      maxD: slot === 0 ? maxFootprintD : Math.max(12, maxFootprintD * 0.82),
      minDim: minHeroDim,
      gateClearance: 0,
      wallClearance: alleyGap,
      coverClearance: 1.6,
    });
    if (!fit) break;

    let visualHeight: number;
    if (density === 'HIGH') {
      // High-density downtown core: towering cyberpunk skyscrapers (36-60m, 11-18 stories)
      visualHeight =
        slot === 0 || rng() < 0.65 ? randRange(rng, 36.0, 60.0) : randRange(rng, 24.0, 38.0);
    } else if (density === 'MEDIUM') {
      visualHeight = rng() < 0.3 ? randRange(rng, 32.0, 42.0) : randRange(rng, 18.0, 30.0);
    } else {
      visualHeight = randRange(rng, 10.0, 18.0);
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
      maxW: 24,
      maxD: 18,
      minDim: 5.0,
      maxAspect: 4.2,
      gateClearance: 0,
      wallClearance: alleyGap,
      coverClearance: 1.6,
    });
    if (!fit) break;

    const fillerH =
      density === 'HIGH'
        ? randRange(rng, 22.0, 40.0)
        : density === 'MEDIUM'
          ? randRange(rng, 14.0, 24.0)
          : randRange(rng, 8.0, 14.0);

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
  const edgeMargin = 4.2;

  // Pack towering corporate structures across all wings (higher cap for rare 2-block SUPER_MEGA fortresses)
  const maxStructures = cb.compoundTier === 'SUPER_MEGA' ? 16 : 8;
  const targetStructures = Math.min(maxStructures, Math.max(4, Math.floor(cb.area / 1900)));

  for (let slot = 0; slot < targetStructures; slot++) {
    const isPrimary = slot === 0;
    const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
      gridSteps: 10,
      maxW: isPrimary ? 44 : 28,
      maxD: isPrimary ? 32 : 22,
      minDim: isPrimary ? 9.5 : 6.5,
      maxAspect: 3.8,
      gateClearance: 5.5,
      wallClearance: 3.2,
      coverClearance: 2.0,
    });
    if (!fit) break;

    const visualHeight = isPrimary
      ? randRange(rng, 42.0, 64.0)
      : slot <= 2
        ? randRange(rng, 28.0, 44.0)
        : randRange(rng, 18.0, 30.0);

    const bldg: MapColliderBlock = {
      id: `${cb.id}_hq_${bldgSeq++}`,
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
