import {
  OUTER_LAYER_MAP_SIZE_M,
  type CardinalSide,
  type CorpTheme,
  type MapColliderBlock,
  type MapDefinition,
  type MapOrientationDeg,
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
import { placeZonesAndAnchors } from './worldgen/zonesAndAnchors.js';

export interface WorldGenOptions {
  seed: string | number;
  corpTheme?: CorpTheme;
  orientationDeg?: MapOrientationDeg;
  /** Optional override for QA/testing; if omitted, ~45% of seeds include the Inner-City Bulkhead Wall. */
  hasBulkhead?: boolean;
}

/**
 * Generates a deterministic 540m x 540m Outer Layer organic city layout (Phase 4A v3).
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

  const { arteries, crossings, highway, rail, hwyPoints, x1, x2, z1, z2, evacCheckpoint } =
    generateArteries(canonicalBoundaries, rng, blocks);

  const superDrafts = carveOrganicSuperDrafts(
    { hasBulkhead, highway, rail, hwyPoints, x1, x2, z1, z2 },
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

  const cityBlocks = finalizeCityBlocks(
    superDrafts,
    selectedCompounds,
    corpTheme,
    arteries,
    rng,
    corpRng,
    blocks
  );

  populateCityBlocks(cityBlocks, corpTheme, rng, corpRng, blocks);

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
      bulkheadEdge,
      boundaries: canonicalBoundaries,
      arteries,
      crossings,
      cityBlocks,
      cityUtilities,
      overheadPipes,
      evacCheckpoint,
      objectiveAnchors,
    },
    blocks,
    zones,
    lootSpawns: [],
  };
}
