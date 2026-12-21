import {
  buildCompoundPerimeter,
  carveEnterableBuildings,
  createRng,
  generateSkybridges,
  populateCityBlocks,
  type AlleyBlockVariant,
  type CityBlock,
  type CompoundLayoutVariant,
  type CorpTheme,
  type EntitySnapshot,
  type MapColliderBlock,
  type MapDefinition,
  type TowerBlockVariant,
  type Vec2,
  type WarehouseYardVariant,
} from '@neon-extract/shared';

export interface ShowcaseLabel {
  text: string;
  x: number;
  y: number;
  z: number;
  /** Optional `meshId` or asset slot ID from `CITYSCAPE_ASSET_SLOTS` for live GLB/GRAY-BOX badge coloring. */
  assetId?: string;
  /** True for large gallery section headers. */
  isSection?: boolean;
}

export interface ShowcaseSection {
  id: string;
  shortLabel: string;
  title: string;
  x: number;
  z: number;
  altitude: number;
}

export interface ShowcaseSlotTarget {
  x: number;
  z: number;
  altitude: number;
}

export interface ShowcaseSceneData {
  map: MapDefinition;
  sampleEntities: EntitySnapshot[];
  labels: ShowcaseLabel[];
  sections: ShowcaseSection[];
  slotTargets: Record<string, ShowcaseSlotTarget>;
}

/**
 * Singleton cache so `populateCityBlocks` + `buildCompoundPerimeter` + `generateSkybridges`
 * only run ONCE per session instead of regenerating every time the user enters the Asset Showcase.
 */
let cachedShowcaseScene: ShowcaseSceneData | null = null;

function makeRectPoly(minX: number, minZ: number, maxX: number, maxZ: number): Vec2[] {
  return [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
  ];
}

function buildShowcaseSceneData(): ShowcaseSceneData {
  // All galleries sit inside [-380, +380] × [-380, +380] (800×800m, matching real Outer Layer bounds)
  // so `populateCityBlocks` HALF_MAP (400m) checks accept every street block and GIANT compound.
  const sections: ShowcaseSection[] = [
    { id: 'entities', shortLabel: '1. ENTITIES', title: 'Entities, Zones & Human Scale (1.56m vs 65m HK Tower)', x: -205, z: -275, altitude: 48 },
    { id: 'cover', shortLabel: '2. PROPS', title: 'Cover Props, Vehicles & Rail', x: -205, z: -318, altitude: 58 },
    { id: 'boundaries', shortLabel: '3. WALLS', title: 'Perimeter & All 3 Corp Walls', x: -205, z: -358, altitude: 72 },
    { id: 'roads', shortLabel: '4. ROADS', title: '4-Tier Road Hierarchy, Rail Crossing & Evac (Roads Only)', x: -215, z: -222, altitude: 105 },
    { id: 'utilities', shortLabel: '5. UTILITIES', title: 'All 8 City Utilities (R=28m) & 3 Pipes', x: 185, z: -278, altitude: 175 },
    { id: 'downtown', shortLabel: '6A. DOWNTOWN', title: 'DOWNTOWN: All 4 TOWER_BLOCK Variants', x: 0, z: -142, altitude: 220 },
    { id: 'residential', shortLabel: '6B. RESIDENTIAL', title: 'RESIDENTIAL: All 3 ALLEY_BLOCK Variants', x: 0, z: -61, altitude: 185 },
    { id: 'industrial', shortLabel: '6C. INDUSTRIAL', title: 'INDUSTRIAL: All 3 WAREHOUSE_YARD Variants', x: 0, z: 22, altitude: 205 },
    { id: 'large', shortLabel: '7A. LARGE', title: 'LARGE Compounds (KUROGANE / VANGUARD / AEGIS)', x: 0, z: 144, altitude: 290 },
    { id: 'giant', shortLabel: '7B. GIANT', title: 'GIANT Compounds (TWIN_TOWER_PLAZA / HQ_GRID)', x: 0, z: 299, altitude: 290 },
  ];

  const blocks: MapColliderBlock[] = [
    // =========================================================================
    // GALLERY 3 (z = -358, x = -360..-55): Perimeter, Boundaries & All 3 Corp Walls
    // =========================================================================
    { id: 'sc_w_kurogane', meshId: 'compound_wall_kurogane', x: -358, z: -358, width: 16, depth: 2.2, visualHeight: 6.2, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_vanguard', meshId: 'compound_wall_vanguard', x: -332, z: -358, width: 16, depth: 2.6, visualHeight: 6.0, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_aegis', meshId: 'compound_wall_aegis', x: -306, z: -358, width: 16, depth: 2.1, visualHeight: 5.6, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_bulkhead', meshId: 'bulkhead_bastion_wall', x: -274, z: -358, width: 18, depth: 4.5, visualHeight: 16.0, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_buttress', meshId: 'bulkhead_buttress', x: -259, z: -358, width: 4.5, depth: 6.0, visualHeight: 14.0, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_convoy', meshId: 'convoy_wreck_barrier', x: -232, z: -358, width: 14, depth: 4.0, visualHeight: 6.5, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_collapse', meshId: 'collapse_rubble_wall', x: -202, z: -358, width: 14, depth: 4.5, visualHeight: 9.5, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_quarantine', meshId: 'quarantine_wall', x: -172, z: -358, width: 14, depth: 3.2, visualHeight: 8.0, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_rail_corridor', meshId: 'rail_corridor_wall', x: -142, z: -358, width: 14, depth: 1.35, visualHeight: 4.5, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_pier', meshId: 'manifold_support_pier', x: -116, z: -358, width: 3.2, depth: 3.2, visualHeight: 7.5, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_w_hauler', meshId: 'jackknifed_hauler', x: -86, z: -358, width: 12.0, depth: 3.8, visualHeight: 4.2, rotationY: 0.22, coverType: 'FULL_WALL' },
    { id: 'sc_w_rubble_edge', meshId: 'rubble_pile_edge', x: -56, z: -358, width: 6.5, depth: 3.5, visualHeight: 2.2, rotationY: -0.15, coverType: 'MID_COVER' },

    // =========================================================================
    // GALLERY 2 (z = -318, x = -335..-75): Cover Props, Vehicles & Rail
    // =========================================================================
    { id: 'sc_c_obs', meshId: 'demo_obstacle_low', x: -332, z: -318, width: 3.8, depth: 1.2, visualHeight: 0.55, rotationY: 0, coverType: 'LOW_OBSTACLE' },
    { id: 'sc_c_low', meshId: 'demo_cover_low', x: -312, z: -318, width: 3.8, depth: 1.2, visualHeight: 1.15, rotationY: 0, coverType: 'LOW_COVER' },
    { id: 'sc_c_median', meshId: 'highway_median_barrier', x: -288, z: -318, width: 10.0, depth: 1.4, visualHeight: 1.1, rotationY: 0, coverType: 'LOW_COVER' },
    { id: 'sc_c_rail_rubble', meshId: 'rail_wall_rubble', x: -264, z: -318, width: 4.0, depth: 1.8, visualHeight: 1.2, rotationY: 0.12, coverType: 'LOW_COVER' },
    { id: 'sc_c_mid', meshId: 'demo_cover_mid', x: -244, z: -318, width: 3.4, depth: 2.2, visualHeight: 2.2, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_c_booth', meshId: 'evac_scanner_booth', x: -220, z: -318, width: 6.5, depth: 2.8, visualHeight: 2.4, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_c_xfmr', meshId: 'substation_transformer', x: -194, z: -318, width: 9.0, depth: 2.8, visualHeight: 2.2, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_c_gantry', meshId: 'gantry_container_stack', x: -170, z: -318, width: 3.0, depth: 11.0, visualHeight: 2.6, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_c_veh', meshId: 'demo_vehicle_mid', x: -146, z: -318, width: 5.2, depth: 2.2, visualHeight: 2.1, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_c_wreck', meshId: 'highway_convoy_wreck', x: -122, z: -318, width: 6.4, depth: 2.5, visualHeight: 1.9, rotationY: 0.2, coverType: 'MID_COVER' },
    { id: 'sc_c_boxcar', meshId: 'derailed_freight_car', x: -90, z: -318, width: 14.5, depth: 3.6, visualHeight: 2.6, rotationY: 0, coverType: 'MID_COVER' },

    // =========================================================================
    // GALLERY 1 (z = -275, x = -205): Human Scale Datum Structures beside Spawn Hub
    // =========================================================================
    { id: 'sc_datum_gatehouse', meshId: 'demo_building', x: -269, z: -275, width: 10, depth: 8, visualHeight: 5.2, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_datum_hk_tower', meshId: 'demo_building', x: -309, z: -275, width: 34, depth: 22, visualHeight: 65, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_datum_hq_tower', meshId: 'demo_hq', x: -101, z: -275, width: 38, depth: 28, visualHeight: 64, rotationY: 0, coverType: 'FULL_WALL' },

    // =========================================================================
    // GALLERY 4 (z = -248..-196, x = -355..-70): 4-Tier Road Hierarchy — ROADS ONLY (no buildings)
    // =========================================================================
    { id: 'sc_rd_evac_w', meshId: 'evac_scanner_booth', x: -314, z: -230, width: 5.5, depth: 2.6, visualHeight: 2.4, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_rd_evac_e', meshId: 'evac_scanner_booth', x: -302, z: -230, width: 5.5, depth: 2.6, visualHeight: 2.4, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_rd_hwy_med', meshId: 'highway_median_barrier', x: -308, z: -206, width: 1.4, depth: 10.0, visualHeight: 1.1, rotationY: 0, coverType: 'LOW_COVER' },
    { id: 'sc_rd_rail_car', meshId: 'derailed_freight_car', x: -332, z: -242, width: 14.5, depth: 3.6, visualHeight: 2.6, rotationY: 0.08, coverType: 'MID_COVER' },
    { id: 'sc_rd_blvd_veh', meshId: 'demo_vehicle_mid', x: -274, z: -218.5, width: 5.0, depth: 2.2, visualHeight: 2.0, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_rd_loc_veh', meshId: 'demo_vehicle_mid', x: -199, z: -208, width: 2.1, depth: 4.8, visualHeight: 1.9, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_rd_plaza_kiosk', meshId: 'demo_cover_mid', x: -102, z: -222, width: 3.6, depth: 3.6, visualHeight: 2.3, rotationY: 0, coverType: 'MID_COVER' },

    // =========================================================================
    // GALLERY 5 (z = -318 & z = -238, x = +65..+305): Real-Scale Utility Colliders (R=28m)
    // =========================================================================
    // PIPE_STATION at (65, -238)
    { id: 'sc_u_man_p1', meshId: 'manifold_support_pier', x: 54, z: -249, width: 3.2, depth: 3.2, visualHeight: 7.5, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_u_man_p2', meshId: 'manifold_support_pier', x: 76, z: -249, width: 3.2, depth: 3.2, visualHeight: 7.5, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_u_man_p3', meshId: 'manifold_support_pier', x: 76, z: -227, width: 3.2, depth: 3.2, visualHeight: 7.5, rotationY: 0, coverType: 'FULL_WALL' },
    { id: 'sc_u_man_p4', meshId: 'manifold_support_pier', x: 54, z: -227, width: 3.2, depth: 3.2, visualHeight: 7.5, rotationY: 0, coverType: 'FULL_WALL' },
    // POWER_YARD at (145, -238)
    { id: 'sc_u_sub_1', meshId: 'substation_transformer', x: 145, z: -247.5, width: 9.0, depth: 2.8, visualHeight: 2.2, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_u_sub_2', meshId: 'substation_transformer', x: 145, z: -238.0, width: 9.0, depth: 2.8, visualHeight: 2.2, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_u_sub_3', meshId: 'substation_transformer', x: 145, z: -228.5, width: 9.0, depth: 2.8, visualHeight: 2.2, rotationY: 0, coverType: 'MID_COVER' },
    // CRANE_YARD at (225, -238)
    { id: 'sc_u_gan_w', meshId: 'gantry_container_stack', x: 215, z: -238, width: 3.0, depth: 11.0, visualHeight: 2.6, rotationY: 0, coverType: 'MID_COVER' },
    { id: 'sc_u_gan_e', meshId: 'gantry_container_stack', x: 235, z: -238, width: 3.0, depth: 11.0, visualHeight: 2.6, rotationY: 0, coverType: 'MID_COVER' },
  ];

  // ===========================================================================
  // GALLERY 6: ALL 10 REAL-SCALE STREET BLOCK VARIATIONS (`populateCityBlocks`)
  // ===========================================================================
  const genRng = createRng('neon-extract:showcase-v2-all-variants:fixed');

  // 6A. DOWNTOWN — TOWER_BLOCK (all 4 showcase variants, 100×72m each, z = -178..-106)
  const downtownSpecs: Array<{ id: string; variant: TowerBlockVariant; minX: number; maxX: number }> = [
    { id: 'sc_gen_twr_stepped', variant: 'STEPPED_TOWER', minX: -234, maxX: -134 },
    { id: 'sc_gen_twr_center', variant: 'CENTER_TOWER', minX: -114, maxX: -14 },
    { id: 'sc_gen_twr_twin', variant: 'TWIN_TOWERS', minX: 14, maxX: 114 },
    { id: 'sc_gen_twr_parallel', variant: 'PARALLEL_TOWERS', minX: 134, maxX: 234 },
  ];
  const downtownBlocks: CityBlock[] = downtownSpecs.map((s) => ({
    id: s.id,
    archetype: 'STREET',
    neighborhood: 'DOWNTOWN',
    blockLayoutVariant: s.variant,
    polygon: makeRectPoly(s.minX, -178, s.maxX, -106),
    centroid: { x: (s.minX + s.maxX) * 0.5, z: -142 },
    area: 7200,
  }));

  // 6B. RESIDENTIAL — ALLEY_BLOCK (all 3 variants, 84×62m each, z = -92..-30)
  const residentialSpecs: Array<{ id: string; variant: AlleyBlockVariant; minX: number; maxX: number }> = [
    { id: 'sc_gen_aly_straight', variant: 'STRAIGHT_ALLEY', minX: -148, maxX: -64 },
    { id: 'sc_gen_aly_cross', variant: 'CROSS_ALLEY', minX: -42, maxX: 42 },
    { id: 'sc_gen_aly_z', variant: 'Z_ALLEY', minX: 64, maxX: 148 },
  ];
  const residentialBlocks: CityBlock[] = residentialSpecs.map((s) => ({
    id: s.id,
    archetype: 'STREET',
    neighborhood: 'RESIDENTIAL',
    blockLayoutVariant: s.variant,
    polygon: makeRectPoly(s.minX, -92, s.maxX, -30),
    centroid: { x: (s.minX + s.maxX) * 0.5, z: -61 },
    area: 5208,
  }));

  // 6C. INDUSTRIAL — WAREHOUSE_YARD (all 3 variants, 100×76m each, z = -16..+60)
  const industrialSpecs: Array<{ id: string; variant: WarehouseYardVariant; minX: number; maxX: number }> = [
    { id: 'sc_gen_wrh_single', variant: 'SINGLE_WAREHOUSE', minX: -170, maxX: -70 },
    { id: 'sc_gen_wrh_dual', variant: 'DUAL_WAREHOUSE', minX: -50, maxX: 50 },
    { id: 'sc_gen_wrh_corner', variant: 'CORNER_WAREHOUSE', minX: 70, maxX: 170 },
  ];
  const industrialBlocks: CityBlock[] = industrialSpecs.map((s) => ({
    id: s.id,
    archetype: 'STREET',
    neighborhood: 'INDUSTRIAL',
    blockLayoutVariant: s.variant,
    polygon: makeRectPoly(s.minX, -16, s.maxX, 60),
    centroid: { x: (s.minX + s.maxX) * 0.5, z: 22 },
    area: 7600,
  }));

  // ===========================================================================
  // GALLERY 7: ALL 3 CORP THEMES + ALL LARGE & GIANT COMPOUND VARIANTS
  // Strictly inside [-380, +380] so `populateCityBlocks` HALF_MAP (400m) populates every tower!
  // ===========================================================================
  const makeCompound = (
    id: string,
    corpTheme: CorpTheme,
    compoundTier: 'LARGE' | 'GIANT',
    variant: CompoundLayoutVariant,
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number
  ): CityBlock => {
    const cRng = createRng(`neon-extract:showcase-comp:${id}:${corpTheme}`);
    const perim = buildCompoundPerimeter(
      id,
      makeRectPoly(minX, minZ, maxX, maxZ),
      corpTheme,
      [],
      true,
      cRng,
      true
    );
    blocks.push(...perim.walls);
    return {
      id,
      archetype: 'COMPOUND',
      corpTheme,
      compoundTier,
      blockLayoutVariant: variant,
      polygon: perim.compoundPoly,
      centroid: perim.centroid,
      area: perim.area,
      gates: perim.gates,
    };
  };

  // 7A. LARGE Compounds (176×136m = 23,936 m² each, z = +76..+212): KUROGANE, VANGUARD, AEGIS
  const largeBlocks: CityBlock[] = [
    makeCompound('sc_gen_large_kurogane', 'KUROGANE', 'LARGE', 'MAIN_TOWER', -284, 76, -108, 212),
    makeCompound('sc_gen_large_vanguard', 'VANGUARD', 'LARGE', 'FACTORY_YARD', -88, 76, 88, 212),
    makeCompound('sc_gen_large_aegis', 'AEGIS', 'LARGE', 'OFFICE_GRID', 108, 76, 284, 212),
  ];

  // 7B. GIANT Compounds (240×150m = 36,000 m² each, z = +224..+374): TWIN_TOWER_PLAZA & HQ_GRID
  const giantBlocks: CityBlock[] = [
    makeCompound('sc_gen_giant_plaza', 'KUROGANE', 'GIANT', 'TWIN_TOWER_PLAZA', -256, 224, -16, 374),
    makeCompound('sc_gen_giant_grid', 'VANGUARD', 'GIANT', 'HQ_GRID', 16, 224, 256, 374),
  ];

  const allGeneratedBlocks: CityBlock[] = [
    ...downtownBlocks,
    ...residentialBlocks,
    ...industrialBlocks,
    ...largeBlocks,
    ...giantBlocks,
  ];

  const blocksBeforeGen = blocks.length;
  for (const cb of allGeneratedBlocks) {
    const theme: CorpTheme = cb.corpTheme ?? 'KUROGANE';
    const cRng = createRng(`neon-extract:showcase-pop:${cb.id}:${theme}`);
    populateCityBlocks([cb], [], [], [], [], theme, genRng, cRng, blocks);
  }
  const generatedBuildingBlocks = blocks.slice(blocksBeforeGen);
  const ambientSkybridges = generateSkybridges(generatedBuildingBlocks, genRng);
  const { enterableBuildings, doors, transits, walkableSkybridges } = carveEnterableBuildings(
    allGeneratedBlocks,
    [],
    [],
    genRng,
    blocks
  );
  const skybridges = [
    ...walkableSkybridges,
    ...ambientSkybridges.slice(0, Math.max(0, 14 - walkableSkybridges.length)),
  ];

  const staticCityBlocks: CityBlock[] = [
    {
      id: 'sc_apron_walls',
      archetype: 'STREET',
      polygon: makeRectPoly(-374, -371, -38, -345),
      centroid: { x: -206, z: -358 },
      area: 8736,
    },
    {
      id: 'sc_apron_props',
      archetype: 'STREET',
      polygon: makeRectPoly(-348, -332, -68, -304),
      centroid: { x: -208, z: -318 },
      area: 7840,
    },
    // Gallery 4 Road Hierarchy sidewalks ONLY (no buildings)
    { id: 'sc_rd_blk_nw', archetype: 'STREET', neighborhood: 'DOWNTOWN', polygon: makeRectPoly(-295, -238, -257.5, -229.5), centroid: { x: -276.25, z: -233.75 }, area: 318 },
    { id: 'sc_rd_blk_sw', archetype: 'STREET', neighborhood: 'DOWNTOWN', polygon: makeRectPoly(-295, -214.5, -257.5, -198), centroid: { x: -276.25, z: -206.25 }, area: 618 },
    { id: 'sc_rd_blk_nm', archetype: 'STREET', neighborhood: 'DOWNTOWN', polygon: makeRectPoly(-246.5, -246, -205.5, -229.5), centroid: { x: -226, z: -237.75 }, area: 676 },
    { id: 'sc_rd_blk_sm', archetype: 'STREET', neighborhood: 'DOWNTOWN', polygon: makeRectPoly(-246.5, -214.5, -205.5, -198), centroid: { x: -226, z: -206.25 }, area: 676 },
    { id: 'sc_rd_blk_ne', archetype: 'STREET', neighborhood: 'RESIDENTIAL', polygon: makeRectPoly(-198.5, -246, -169, -229.5), centroid: { x: -183.75, z: -237.75 }, area: 486 },
    { id: 'sc_rd_blk_se', archetype: 'STREET', neighborhood: 'RESIDENTIAL', polygon: makeRectPoly(-198.5, -214.5, -169, -198), centroid: { x: -183.75, z: -206.25 }, area: 486 },
    { id: 'sc_rd_blk_an', archetype: 'STREET', neighborhood: 'RESIDENTIAL', polygon: makeRectPoly(-166, -240, -124, -225), centroid: { x: -145, z: -232.5 }, area: 630 },
    { id: 'sc_rd_blk_as', archetype: 'STREET', neighborhood: 'RESIDENTIAL', polygon: makeRectPoly(-166, -219, -124, -202), centroid: { x: -145, z: -210.5 }, area: 714 },
  ];

  const map: MapDefinition = {
    id: 'showcase_v2_all',
    version: 2,
    bounds: { width: 800, depth: 800 },
    navGridCellSize: 1.0,
    layout: {
      seed: 'showcase_all',
      corpTheme: 'KUROGANE',
      orientationDeg: 0,
      skeletonStyle: 'CROSS_ROAD',
      bulkheadEdge: 'N',
      boundaries: {
        N: 'CITY_WALL',
        S: 'SECURITY_WALL',
        E: 'RUBBLE_WALL',
        W: 'TRUCK_WRECK_WALL',
      },
      arteries: [
        {
          id: 'sc_art_highway',
          kind: 'HIGHWAY',
          width: 22,
          elevationY: 0,
          points: [
            { x: -308, z: -252 },
            { x: -308, z: -194 },
          ],
        },
        {
          id: 'sc_art_rail',
          kind: 'FREIGHT_RAIL',
          width: 14,
          elevationY: 0,
          points: [
            { x: -352, z: -242 },
            { x: -264, z: -242 },
          ],
        },
      ],
      boulevards: [
        { id: 'sc_blvd_main', a: { x: -308, z: -222 }, b: { x: -168, z: -222 }, width: 14 },
      ],
      localRoads: [
        { id: 'sc_col_n', kind: 'COLLECTOR', a: { x: -252, z: -248 }, b: { x: -252, z: -222 }, width: 8.5 },
        { id: 'sc_col_s', kind: 'COLLECTOR', a: { x: -252, z: -222 }, b: { x: -252, z: -196 }, width: 8.5 },
        { id: 'sc_loc_n', kind: 'LOCAL_STREET', a: { x: -202, z: -248 }, b: { x: -202, z: -222 }, width: 5.5 },
        { id: 'sc_loc_s', kind: 'LOCAL_STREET', a: { x: -202, z: -222 }, b: { x: -202, z: -196 }, width: 5.5 },
        { id: 'sc_ped_alley', kind: 'PEDESTRIAN_ALLEY', a: { x: -168, z: -222 }, b: { x: -120, z: -222 }, width: 4.8 },
      ],
      crossings: [
        { id: 'sc_cross_grade', arteryId: 'sc_art_rail', kind: 'GRADE_CROSSING', x: -308, z: -242, width: 22, length: 14, rotationY: 0 },
        { id: 'sc_cross_inter', arteryId: 'sc_art_highway', kind: 'INTERSECTION', x: -308, z: -222, width: 14, length: 22, rotationY: 0 },
      ],
      evacCheckpoint: { id: 'sc_evac_ckpt', x: -308, z: -230, width: 22, length: 10, rotationY: 0, edge: 'N' },
      cityBlocks: [...staticCityBlocks, ...allGeneratedBlocks],
      plazas: [
        { id: 'sc_spawn_plaza', x: -205, z: -275, radius: 18, polygon: makeRectPoly(-253, -293, -141, -257) },
        { id: 'sc_rd_plaza', x: -102, z: -222, radius: 14, polygon: makeRectPoly(-118, -240, -86, -204) },
      ],
      cityUtilities: [
        { id: 'sc_u_vent', kind: 'FAN_PIT', x: 65, z: -318, radius: 28, pitRadius: 15.5, depthY: -22, bladeCount: 6 },
        { id: 'sc_u_turb', kind: 'TURBINE_PIT', x: 145, z: -318, radius: 28, pitRadius: 15.5, depthY: -16, bladeCount: 10 },
        { id: 'sc_u_incin', kind: 'FURNACE_PIT', x: 225, z: -318, radius: 28, pitRadius: 15.0, depthY: -14 },
        { id: 'sc_u_sink', kind: 'SINKHOLE_PIT', x: 305, z: -318, radius: 28, pitRadius: 15.5, depthY: -14 },
        { id: 'sc_u_man', kind: 'PIPE_STATION', x: 65, z: -238, radius: 28, pitRadius: 0, depthY: 0 },
        { id: 'sc_u_sub', kind: 'POWER_YARD', x: 145, z: -238, radius: 28, pitRadius: 0, depthY: 0 },
        { id: 'sc_u_gan', kind: 'CRANE_YARD', x: 225, z: -238, radius: 28, pitRadius: 0, depthY: 0 },
        { id: 'sc_u_basin', kind: 'WATER_BASIN', x: 305, z: -238, radius: 28, pitRadius: 0, depthY: -1.5 },
      ],
      overheadPipes: [
        { id: 'sc_pipe_steam', kind: 'STEAM_PIPE', elevationY: 6.5, width: 3.4, points: [{ x: 65, z: -318 }, { x: 145, z: -318 }] },
        { id: 'sc_pipe_coolant', kind: 'COOLANT_PIPE', elevationY: 7.8, width: 3.8, points: [{ x: 65, z: -238 }, { x: 145, z: -238 }] },
        { id: 'sc_pipe_power', kind: 'POWER_BRIDGE', elevationY: 9.0, width: 4.2, points: [{ x: 145, z: -238 }, { x: 225, z: -238 }] },
      ],
      skybridges,
      objectiveAnchors: [
        { id: 'sc_obj_core', kind: 'COMPOUND_CORE', x: -153, z: -275, radius: 4.5 },
      ],
    },
    enterableBuildings,
    doors,
    transits,
    blocks,
    zones: [
      { id: 'sc_spawn', type: 'SPAWN_AIRLOCK', x: -205, z: -275, radius: 2.5 },
      { id: 'sc_extract', type: 'EXTRACTION_PAD', x: -239, z: -275, radius: 4.5 },
      { id: 'sc_vault', type: 'RD_VAULT', x: -171, z: -275, radius: 3.0 },
    ],
    lootSpawns: [
      { x: -171, z: -275, tier: 3 },
      { x: -196, z: -275, tier: 2 },
    ],
  };

  const sampleEntities: EntitySnapshot[] = [
    {
      id: 'sc_ent_player',
      kind: 'PLAYER',
      x: -223,
      z: -275,
      vx: 0,
      vz: 0,
      yaw: -Math.PI * 0.25,
      hp: 100,
      maxHp: 100,
      shield: 50,
      maxShield: 50,
      activeWeaponId: 'kestrel_ar',
      channelType: 'NONE',
      statusEffects: [],
      osActive: false,
      stealthAlpha: 1,
    },
    { id: 'sc_ent_drone', kind: 'AI_DRONE', x: -214, z: -275, vx: 0, vz: 0, yaw: Math.PI * 0.35, hp: 55, maxHp: 55, shield: 20, maxShield: 20 },
    { id: 'sc_ent_loot', kind: 'LOOT', x: -196, z: -275, yaw: 0, itemId: 'kestrel_ar' },
    { id: 'sc_ent_deathbox', kind: 'LOOT_CONTAINER', x: -187, z: -275, yaw: 0, itemId: 'deathbox' },
    { id: 'sc_ent_vault', kind: 'LOOT_CONTAINER', x: -171, z: -275, yaw: 0, itemId: 'VAULT' },
  ];

  const labels: ShowcaseLabel[] = [
    // Gallery 3: Boundaries + All 3 Corp Walls
    { text: 'GALLERY 3 // PERIMETER, MACRO BOUNDARIES & ALL 3 CORP WALLS', x: -206, y: 14.0, z: -369, isSection: true },
    { text: 'compound_wall_kurogane (6.2m)', x: -358, y: 7.4, z: -358, assetId: 'compound_wall_kurogane' },
    { text: 'compound_wall_vanguard (6.0m)', x: -332, y: 7.2, z: -358, assetId: 'compound_wall_kurogane' },
    { text: 'compound_wall_aegis (5.6m)', x: -306, y: 6.8, z: -358, assetId: 'compound_wall_kurogane' },
    { text: 'bulkhead_bastion_wall (16m)', x: -274, y: 17.2, z: -358, assetId: 'bulkhead_bastion_wall' },
    { text: 'bulkhead_buttress (14m)', x: -259, y: 15.2, z: -358, assetId: 'bulkhead_buttress' },
    { text: 'convoy_wreck_barrier', x: -232, y: 7.8, z: -358, assetId: 'convoy_wreck_barrier' },
    { text: 'collapse_rubble_wall (9.5m)', x: -202, y: 10.8, z: -358, assetId: 'collapse_rubble_wall' },
    { text: 'quarantine_wall (8m)', x: -172, y: 9.2, z: -358, assetId: 'quarantine_wall' },
    { text: 'rail_corridor_wall (4.5m)', x: -142, y: 5.8, z: -358, assetId: 'rail_corridor_wall' },
    { text: 'manifold_support_pier (7.5m)', x: -116, y: 8.8, z: -358, assetId: 'manifold_support_pier' },
    { text: 'jackknifed_hauler (12m)', x: -86, y: 5.4, z: -358, assetId: 'jackknifed_hauler' },
    { text: 'rubble_pile_edge', x: -56, y: 3.4, z: -358, assetId: 'rubble_pile_edge' },

    // Gallery 2: Cover & Street Props
    { text: 'GALLERY 2 // COVER PROPS, VEHICLES & RAIL', x: -208, y: 8.0, z: -330, isSection: true },
    { text: 'LOW_OBSTACLE: demo_obstacle_low', x: -332, y: 1.5, z: -318, assetId: 'demo_obstacle_low' },
    { text: 'LOW: demo_cover_low', x: -312, y: 2.1, z: -318, assetId: 'demo_cover_low' },
    { text: 'LOW: highway_median_barrier', x: -288, y: 2.1, z: -318, assetId: 'highway_median_barrier' },
    { text: 'LOW: rail_wall_rubble', x: -264, y: 2.2, z: -318, assetId: 'rail_wall_rubble' },
    { text: 'MID: demo_cover_mid', x: -244, y: 3.1, z: -318, assetId: 'demo_cover_mid' },
    { text: 'MID: evac_scanner_booth', x: -220, y: 3.3, z: -318, assetId: 'evac_scanner_booth' },
    { text: 'MID: substation_transformer', x: -194, y: 3.1, z: -318, assetId: 'substation_transformer' },
    { text: 'MID: gantry_container_stack', x: -170, y: 3.5, z: -318, assetId: 'gantry_container_stack' },
    { text: 'VEH: demo_vehicle_mid', x: -146, y: 3.0, z: -318, assetId: 'demo_vehicle_mid' },
    { text: 'VEH: highway_convoy_wreck', x: -122, y: 2.9, z: -318, assetId: 'highway_convoy_wreck' },
    { text: 'RAIL: derailed_freight_car', x: -90, y: 3.6, z: -318, assetId: 'derailed_freight_car' },

    // Gallery 1: Entities, Zones & Human Scale
    { text: 'GALLERY 1 // ENTITIES, ZONES & HUMAN SCALE (1.56m vs REAL p50 TOWERS)', x: -205, y: 8.0, z: -290, isSection: true },
    { text: 'Real p50 HK Tower (34×22×65m)', x: -309, y: 16.0, z: -275, assetId: 'demo_building' },
    { text: '1F Gatehouse (5.2m)', x: -269, y: 6.4, z: -275, assetId: 'demo_building' },
    { text: 'EXTRACTION_PAD', x: -239, y: 2.6, z: -275, assetId: 'zone_extraction' },
    { text: 'Operator Proxy (1.56m)', x: -223, y: 2.2, z: -275, assetId: 'entity_player' },
    { text: 'Corp Security Drone', x: -214, y: 2.0, z: -275, assetId: 'entity_drone' },
    { text: 'SPAWN_AIRLOCK', x: -205, y: 1.8, z: -275, assetId: 'zone_extraction' },
    { text: 'Floor Loot', x: -196, y: 1.5, z: -275, assetId: 'entity_loot' },
    { text: 'Death Box', x: -187, y: 1.8, z: -275, assetId: 'entity_loot' },
    { text: 'RD_VAULT + Crate', x: -171, y: 3.4, z: -275, assetId: 'zone_extraction' },
    { text: 'Objective Anchor', x: -153, y: 1.8, z: -275 },
    { text: 'Real p50 Corp HQ (38×28×64m)', x: -101, y: 16.0, z: -275, assetId: 'demo_hq' },

    // Gallery 4: Road Hierarchy (Roads Only)
    { text: 'GALLERY 4 // 4-TIER ROAD HIERARCHY, RAIL & EVAC (ROADS ONLY)', x: -215, y: 8.0, z: -252, isSection: true },
    { text: 'GRADE CROSSING (Rail × Highway)', x: -308, y: 3.0, z: -242, assetId: 'road_hierarchy' },
    { text: 'EVAC CHECKPOINT', x: -308, y: 3.6, z: -230, assetId: 'evac_scanner_booth' },
    { text: 'TIER 1: HIGHWAY (22m)', x: -308, y: 2.6, z: -202, assetId: 'road_hierarchy' },
    { text: 'TIER 2: BOULEVARD (14m)', x: -276, y: 2.6, z: -222, assetId: 'road_hierarchy' },
    { text: 'TIER 3A: COLLECTOR (8.5m)', x: -252, y: 2.6, z: -200, assetId: 'road_hierarchy' },
    { text: 'TIER 3B: LOCAL STREET (5.5m)', x: -202, y: 2.6, z: -200, assetId: 'road_hierarchy' },
    { text: 'TIER 4: PEDESTRIAN ALLEY (4.8m)', x: -145, y: 2.6, z: -222, assetId: 'road_hierarchy' },
    { text: 'CIVIC PLAZA', x: -102, y: 3.6, z: -222, assetId: 'road_hierarchy' },

    // Gallery 5: All 8 City Utilities
    { text: 'GALLERY 5 // ALL 8 CITY UTILITIES (REAL R=28m, PIT=15.5m) & 3 PIPES', x: 185, y: 14.0, z: -355, isSection: true },
    { text: 'FAN_PIT (R=28m, Pit=15.5m)', x: 65, y: 3.2, z: -318, assetId: 'utility_set_pieces' },
    { text: 'STEAM_PIPE (y=6.5m)', x: 105, y: 8.2, z: -318, assetId: 'utility_set_pieces' },
    { text: 'TURBINE_PIT (R=28m, 10 blades)', x: 145, y: 3.2, z: -318, assetId: 'utility_set_pieces' },
    { text: 'FURNACE_PIT (R=28m, -14m)', x: 225, y: 3.2, z: -318, assetId: 'utility_set_pieces' },
    { text: 'SINKHOLE_PIT (R=28m, -14m)', x: 305, y: 3.2, z: -318, assetId: 'utility_set_pieces' },
    { text: 'PIPE_STATION (R=28m)', x: 65, y: 8.8, z: -238, assetId: 'utility_set_pieces' },
    { text: 'COOLANT_PIPE (y=7.8m)', x: 105, y: 9.5, z: -238, assetId: 'utility_set_pieces' },
    { text: 'POWER_YARD (R=28m)', x: 145, y: 3.4, z: -238, assetId: 'utility_set_pieces' },
    { text: 'POWER_BRIDGE (y=9.0m)', x: 185, y: 10.6, z: -238, assetId: 'utility_set_pieces' },
    { text: 'CRANE_YARD (R=28m)', x: 225, y: 3.6, z: -238, assetId: 'utility_set_pieces' },
    { text: 'WATER_BASIN (R=28m)', x: 305, y: 3.2, z: -238, assetId: 'utility_set_pieces' },

    // Gallery 6A: DOWNTOWN — all 4 TOWER_BLOCK variants
    { text: 'GALLERY 6A // DOWNTOWN — ALL 4 TOWER_BLOCK VARIANTS (100×72m)', x: 0, y: 24.0, z: -184, isSection: true },
    ...downtownBlocks.map((cb) => ({
      text: `TOWER_BLOCK: ${cb.blockLayoutVariant ?? 'STEPPED_TOWER'} (100×72m)`,
      x: cb.centroid.x,
      y: 26.0,
      z: cb.centroid.z,
      assetId: 'demo_building',
    })),

    // Gallery 6B: RESIDENTIAL — all 3 ALLEY_BLOCK variants
    { text: 'GALLERY 6B // RESIDENTIAL — ALL 3 ALLEY_BLOCK VARIANTS (84×62m)', x: 0, y: 20.0, z: -98, isSection: true },
    ...residentialBlocks.map((cb) => ({
      text: `ALLEY_BLOCK: ${cb.blockLayoutVariant ?? 'STRAIGHT_ALLEY'} (84×62m)`,
      x: cb.centroid.x,
      y: 18.0,
      z: cb.centroid.z,
      assetId: 'demo_building',
    })),

    // Gallery 6C: INDUSTRIAL — all 3 WAREHOUSE_YARD variants
    { text: 'GALLERY 6C // INDUSTRIAL — ALL 3 WAREHOUSE_YARD VARIANTS (100×76m)', x: 0, y: 20.0, z: -22, isSection: true },
    ...industrialBlocks.map((cb) => ({
      text: `WAREHOUSE_YARD: ${cb.blockLayoutVariant ?? 'SINGLE_WAREHOUSE'} (100×76m)`,
      x: cb.centroid.x,
      y: 18.0,
      z: cb.centroid.z,
      assetId: 'demo_building',
    })),

    // Gallery 7A: LARGE Compounds (all 3 Corp Themes + all 3 LARGE variants)
    { text: 'GALLERY 7A // LARGE COMPOUNDS — KUROGANE / VANGUARD / AEGIS (176×136m)', x: 0, y: 26.0, z: 68, isSection: true },
    ...largeBlocks.map((cb) => ({
      text: `${cb.corpTheme} LARGE • ${cb.blockLayoutVariant ?? ''} (23,936m²)`,
      x: cb.centroid.x,
      y: 28.0,
      z: cb.centroid.z,
      assetId: 'demo_hq',
    })),

    // Gallery 7B: GIANT Compounds
    { text: 'GALLERY 7B // GIANT COMPOUNDS — TWIN_TOWER_PLAZA & HQ_GRID (240×150m)', x: 0, y: 28.0, z: 218, isSection: true },
    ...giantBlocks.map((cb) => ({
      text: `${cb.corpTheme} GIANT • ${cb.blockLayoutVariant ?? ''} (36,000m²)`,
      x: cb.centroid.x,
      y: 32.0,
      z: cb.centroid.z,
      assetId: 'demo_hq',
    })),
  ];

  const slotTargets: Record<string, ShowcaseSlotTarget> = {
    entity_player: { x: -223, z: -275, altitude: 28 },
    entity_drone: { x: -214, z: -275, altitude: 28 },
    entity_loot: { x: -191, z: -275, altitude: 28 },
    zone_extraction: { x: -239, z: -275, altitude: 36 },
    demo_obstacle_low: { x: -332, z: -318, altitude: 26 },
    demo_cover_low: { x: -312, z: -318, altitude: 26 },
    highway_median_barrier: { x: -288, z: -318, altitude: 32 },
    rail_wall_rubble: { x: -264, z: -318, altitude: 26 },
    demo_cover_mid: { x: -244, z: -318, altitude: 28 },
    evac_scanner_booth: { x: -220, z: -318, altitude: 32 },
    substation_transformer: { x: -194, z: -318, altitude: 32 },
    gantry_container_stack: { x: -170, z: -318, altitude: 36 },
    demo_vehicle_mid: { x: -146, z: -318, altitude: 28 },
    highway_convoy_wreck: { x: -122, z: -318, altitude: 30 },
    derailed_freight_car: { x: -90, z: -318, altitude: 38 },
    compound_wall_kurogane: { x: -332, z: -358, altitude: 48 },
    bulkhead_bastion_wall: { x: -274, z: -358, altitude: 52 },
    bulkhead_buttress: { x: -259, z: -358, altitude: 48 },
    convoy_wreck_barrier: { x: -232, z: -358, altitude: 42 },
    collapse_rubble_wall: { x: -202, z: -358, altitude: 44 },
    quarantine_wall: { x: -172, z: -358, altitude: 42 },
    rail_corridor_wall: { x: -142, z: -358, altitude: 38 },
    manifold_support_pier: { x: -116, z: -358, altitude: 38 },
    jackknifed_hauler: { x: -86, z: -358, altitude: 38 },
    rubble_pile_edge: { x: -56, z: -358, altitude: 34 },
    road_hierarchy: { x: -215, z: -222, altitude: 105 },
    utility_set_pieces: { x: 185, z: -278, altitude: 175 },
    demo_building: { x: 0, z: -142, altitude: 200 },
    demo_hq: { x: 0, z: 144, altitude: 260 },
  };

  return { map, sampleEntities, labels, sections, slotTargets };
}

/**
 * Returns the singleton cached HK-scale Asset Showcase scene containing all 3 Corp Themes
 * and all real-scale district/compound variants populated once via `populateCityBlocks`.
 */
export function createShowcaseSceneData(): ShowcaseSceneData {
  if (!cachedShowcaseScene) {
    cachedShowcaseScene = buildShowcaseSceneData();
  }
  return cachedShowcaseScene;
}
