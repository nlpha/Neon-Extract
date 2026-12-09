import {
  OUTER_LAYER_MAP_SIZE_M,
  type CardinalSide,
  type CorpTheme,
  type MapColliderBlock,
  type MapDefinition,
  type MapOrientationDeg,
  type SkeletonStyle,
} from './mapSchema.js';
import { generateArteries } from './worldgen/arteries.js';
import { finalizeCityBlocks } from './worldgen/blockFinalization.js';
import { populateCityBlocks } from './worldgen/blockPopulation.js';
import { placeCityUtilities } from './worldgen/cityUtilities.js';
import { selectCompounds } from './worldgen/compounds.js';
import { generateMacroBoundaries } from './worldgen/macroBoundaries.js';
import { carveOrganicSuperDrafts } from './worldgen/organicCarving.js';
import { generateOverheadPipes } from './worldgen/overheadPipes.js';
import { createRng, NAV_CELL_SIZE } from './worldgen/primitives.js';
import { generateSkybridges } from './worldgen/skybridges.js';
import { placeZonesAndAnchors } from './worldgen/zonesAndAnchors.js';

export { populateCityBlocks } from './worldgen/blockPopulation.js';
export { buildCompoundPerimeter } from './worldgen/compounds.js';
export { createRng } from './worldgen/primitives.js';
export { generateSkybridges } from './worldgen/skybridges.js';

export interface WorldGenOptions {
  seed: string | number;
  corpTheme?: CorpTheme;
  orientationDeg?: MapOrientationDeg;
  /** Optional override for QA/testing; if omitted, ~45% of seeds include the Inner-City Bulkhead Wall. */
  hasBulkhead?: boolean;
  /** Optional override for QA/testing; if omitted, deterministically rolled per seed. */
  skeletonStyle?: SkeletonStyle;
  /** Optional override for QA/testing; if omitted, ~62-75% of seeds include a Freight Rail. */
  hasRail?: boolean;
  /** Optional override for QA/testing: true = rail crosses highway, false = parallel non-crossing rail (>=115m apart). */
  railCrossesHighway?: boolean;
}

/**
 * Generates a deterministic 800m x 800m Outer Layer organic city layout (Phase 4A v3 / HK scale).
 * - Always generated in canonical world orientation (Bulkhead on North -Z when present);
 *   `orientationDeg` is preserved as metadata for initial spawn camera yaw / future minimap HUD.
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

  const { hasBulkhead, canonicalBoundaries } = generateMacroBoundaries(
    options.hasBulkhead,
    rng,
    blocks
  );

  const {
    skeletonStyle,
    arteries,
    crossings,
    highway,
    rail,
    railCrossesHighway,
    hwyPoints,
    x1,
    x2,
    z1,
    z2,
    hubPoint,
    tStem,
    focalPoints,
    evacCheckpoint,
  } = generateArteries(
    canonicalBoundaries,
    hasBulkhead,
    rng,
    blocks,
    options.skeletonStyle,
    options.hasRail,
    options.railCrossesHighway
  );

  const { superDrafts, boulevards, collectorCuts } = carveOrganicSuperDrafts(
    {
      skeletonStyle,
      hasBulkhead,
      highway,
      rail,
      railCrossesHighway,
      hwyPoints,
      x1,
      x2,
      z1,
      z2,
      hubPoint,
      tStem,
    },
    rng
  );

  const selectedCompounds = selectCompounds(superDrafts, corpTheme, hasBulkhead, corpRng);

  const cityUtilities = placeCityUtilities(
    superDrafts,
    selectedCompounds,
    corpTheme,
    rail,
    rng,
    blocks
  );

  const overheadPipes = generateOverheadPipes(cityUtilities, selectedCompounds, hasBulkhead, rng);

  const { cityBlocks, plazas, localRoads } = finalizeCityBlocks(
    superDrafts,
    selectedCompounds,
    corpTheme,
    arteries,
    boulevards,
    collectorCuts,
    focalPoints,
    rng,
    corpRng,
    blocks
  );

  populateCityBlocks(cityBlocks, arteries, boulevards, plazas, cityUtilities, corpTheme, rng, corpRng, blocks);

  const skybridges = generateSkybridges(blocks, rng);

  const { zones, objectiveAnchors } = placeZonesAndAnchors({
    blocks,
    cityBlocks,
    cityUtilities,
    evacCheckpoint,
    hasBulkhead,
  });

  const bulkheadEdge: CardinalSide | null = hasBulkhead ? 'N' : null;

  return {
    id: `outer_${corpTheme.toLowerCase()}_${seedStr}_r${orientationDeg}`,
    version: 2,
    bounds: { width: OUTER_LAYER_MAP_SIZE_M, depth: OUTER_LAYER_MAP_SIZE_M },
    navGridCellSize: NAV_CELL_SIZE,
    layout: {
      seed: seedStr,
      corpTheme,
      orientationDeg,
      skeletonStyle,
      bulkheadEdge,
      boundaries: canonicalBoundaries,
      arteries,
      boulevards,
      localRoads,
      crossings,
      cityBlocks,
      plazas,
      cityUtilities,
      overheadPipes,
      skybridges,
      evacCheckpoint,
      objectiveAnchors,
    },
    blocks,
    zones,
    lootSpawns: [],
  };
}
