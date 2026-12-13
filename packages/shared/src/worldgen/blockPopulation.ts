import {
  getBlockAABB,
  getBlockOBB,
  insetConvexPolygon,
  isConvexPolygon,
} from '../geometry.js';
import type {
  BoulevardCorridor,
  CityBlock,
  CityUtilitySite,
  CivicPlaza,
  CorpTheme,
  MapArtery,
  MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { randRange, round2, type Rng } from './primitives.js';
import { placeStructuredRoadFurniture } from './roadFurniture.js';
import { populateCompoundBlock } from './population/compound.js';
import { tryPopulateMonolithSlab } from './population/monolith.js';
import {
  CONNECTOR_COVER_TEMPLATES,
  dominantEdgeRotationY,
  findBestInscribedBuilding,
  findLargestInscribedRect,
  localBoundsOf,
  placeBuildingConnectorCover,
  toLocal,
  type DensityTier,
  type LocalBounds,
  type LocalFrame,
  type PlacedEntry,
} from './population/placement.js';
import { tryPopulateServiceTrench } from './population/trench.js';
import { tryPopulateIndustrialYard } from './population/yard.js';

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

function populateStreetBlockGreedy(
  cb: CityBlock,
  density: DensityTier,
  innerPoly: readonly Vec2[],
  frame: LocalFrame,
  lb: LocalBounds,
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

function populateStreetBlock(
  cb: CityBlock,
  density: DensityTier,
  innerPoly: readonly Vec2[],
  frame: LocalFrame,
  lb: LocalBounds,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  const rect = findLargestInscribedRect(innerPoly, frame, lb);
  if (rect) {
    if (cb.neighborhood === 'CANYON_CORE' && tryPopulateMonolithSlab(cb, innerPoly, rect, rng, placed, commitBlock)) {
      cb.blockLayout = 'MONOLITH_SLAB';
      return;
    }
    if (cb.neighborhood === 'SPRAWL_MAZE' && tryPopulateServiceTrench(cb, innerPoly, rect, rng, placed, commitBlock)) {
      cb.blockLayout = 'SERVICE_TRENCH';
      return;
    }
    if (cb.neighborhood === 'CARGO_FRINGE' && tryPopulateIndustrialYard(cb, innerPoly, rect, rng, placed, commitBlock)) {
      cb.blockLayout = 'INDUSTRIAL_YARD';
      return;
    }
  }

  cb.blockLayout = 'GREEDY_FALLBACK';
  populateStreetBlockGreedy(cb, density, innerPoly, frame, lb, rng, placed, commitBlock);
}

/**
 * Stage 7B: Populates STREET and COMPOUND cityBlocks with neighborhood-aware buildings,
 * connector cover, and structured road furniture.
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
