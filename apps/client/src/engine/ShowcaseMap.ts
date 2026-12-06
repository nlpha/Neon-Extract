import type { EntitySnapshot, MapDefinition } from '@neon-extract/shared';

export interface ShowcaseLabel {
  text: string;
  x: number;
  y: number;
  z: number;
}

export interface ShowcaseSceneData {
  map: MapDefinition;
  sampleEntities: EntitySnapshot[];
  labels: ShowcaseLabel[];
}

export function createShowcaseSceneData(): ShowcaseSceneData {
  const map: MapDefinition = {
    id: 'showcase_v1',
    version: 2,
    bounds: { width: 224, depth: 230 },
    navGridCellSize: 1.0,
    layout: {
      seed: 'showcase_phase5',
      corpTheme: 'KUROGANE',
      orientationDeg: 0,
      skeletonStyle: 'CROSS_GRID',
      bulkheadEdge: 'N',
      boundaries: {
        N: 'BULKHEAD',
        S: 'QUARANTINE_WALL',
        E: 'COLLAPSE_BLOCKADE',
        W: 'JACKKNIFED_CONVOY',
      },
      evacCheckpoint: {
        id: 'sc_evac_cp',
        x: -72,
        z: 96,
        width: 20,
        length: 12,
        rotationY: Math.PI * 0.5,
        edge: 'S',
      },
      arteries: [
        // Row 7 Path Hierarchy Diorama: Tier 1 Highway (20m) on the west side with Evac Checkpoint
        {
          id: 'sc_hier_highway',
          kind: 'HIGHWAY',
          width: 20,
          elevationY: 0,
          points: [
            { x: -72, z: 58 },
            { x: -72, z: 108 },
          ],
        },
        // Freight Rail strip on the east/south diorama
        {
          id: 'sc_art_rail',
          kind: 'FREIGHT_RAIL',
          width: 24,
          elevationY: 0,
          points: [
            { x: -8, z: 102 },
            { x: 92, z: 102 },
          ],
        },
      ],
      boulevards: [
        // Tier 2 Boulevard (14m) branching east off the Highway
        {
          id: 'sc_hier_blvd',
          a: { x: -72, z: 76 },
          b: { x: 24, z: 76 },
          width: 14,
        },
      ],
      localRoads: [
        // Tier 3A: Collector Street (8.5m) branching N-S off Boulevard (crosswalks + rail crossing)
        {
          id: 'sc_hier_collector_n',
          kind: 'COLLECTOR',
          a: { x: -28, z: 58 },
          b: { x: -28, z: 76 },
          width: 8.5,
        },
        {
          id: 'sc_hier_collector_s',
          kind: 'COLLECTOR',
          a: { x: -28, z: 76 },
          b: { x: -28, z: 106 },
          width: 8.5,
        },
        // Tier 3B: Local Street (5.5m) branching N-S off Boulevard
        {
          id: 'sc_hier_local_n',
          kind: 'LOCAL_STREET',
          a: { x: 6, z: 58 },
          b: { x: 6, z: 76 },
          width: 5.5,
        },
        {
          id: 'sc_hier_local_s',
          kind: 'LOCAL_STREET',
          a: { x: 6, z: 76 },
          b: { x: 6, z: 90 },
          width: 5.5,
        },
        // Tier 4: Pedestrian Alley (4.8m) continuing east from Boulevard into Plaza
        {
          id: 'sc_hier_ped_alley',
          kind: 'PEDESTRIAN_ALLEY',
          a: { x: 24, z: 76 },
          b: { x: 56, z: 76 },
          width: 4.8,
        },
      ],
      crossings: [],
      cityBlocks: [
        // Row 1 Skyscraper Plinth
        {
          id: 'sc_blk_skyscrapers',
          archetype: 'STREET',
          polygon: [
            { x: -96, z: -88 },
            { x: 96, z: -88 },
            { x: 96, z: -64 },
            { x: -96, z: -64 },
          ],
          centroid: { x: 0, z: -76 },
          area: 4608,
        },
        // Row 2 Industrial + 3 Corp HQs Plinth
        {
          id: 'sc_blk_industrial',
          archetype: 'STREET',
          polygon: [
            { x: -96, z: -56 },
            { x: 28, z: -56 },
            { x: 28, z: -36 },
            { x: -96, z: -36 },
          ],
          centroid: { x: -34, z: -46 },
          area: 2480,
        },
        {
          id: 'sc_blk_hqs',
          archetype: 'COMPOUND',
          corpTheme: 'KUROGANE',
          polygon: [
            { x: 34, z: -56 },
            { x: 98, z: -56 },
            { x: 98, z: -36 },
            { x: 34, z: -36 },
          ],
          centroid: { x: 66, z: -46 },
          area: 1280,
          gates: [
            { id: 'sc_gate_1', kind: 'GATE', x: 54, z: -36, width: 6, normalX: 0, normalZ: 1 },
            { id: 'sc_breach_1', kind: 'BREACH', x: 78, z: -36, width: 7, normalX: 0, normalZ: 1 },
          ],
        },
        // Row 7 Path Hierarchy Sidewalk Blocks
        {
          id: 'sc_hier_blk_nw',
          archetype: 'STREET',
          neighborhood: 'CANYON_CORE',
          polygon: [
            { x: -60, z: 58 },
            { x: -34, z: 58 },
            { x: -34, z: 68 },
            { x: -60, z: 68 },
          ],
          centroid: { x: -47, z: 63 },
          area: 260,
        },
        {
          id: 'sc_hier_blk_sw',
          archetype: 'STREET',
          neighborhood: 'CANYON_CORE',
          polygon: [
            { x: -60, z: 84 },
            { x: -34, z: 84 },
            { x: -34, z: 96 },
            { x: -60, z: 96 },
          ],
          centroid: { x: -47, z: 90 },
          area: 312,
        },
        {
          id: 'sc_hier_blk_nm',
          archetype: 'STREET',
          neighborhood: 'CANYON_CORE',
          polygon: [
            { x: -22, z: 58 },
            { x: 2, z: 58 },
            { x: 2, z: 68 },
            { x: -22, z: 68 },
          ],
          centroid: { x: -10, z: 63 },
          area: 240,
        },
        {
          id: 'sc_hier_blk_ne',
          archetype: 'STREET',
          neighborhood: 'SPRAWL_MAZE',
          polygon: [
            { x: 10, z: 58 },
            { x: 24, z: 58 },
            { x: 24, z: 68 },
            { x: 10, z: 68 },
          ],
          centroid: { x: 17, z: 63 },
          area: 140,
        },
        {
          id: 'sc_hier_blk_alley_n',
          archetype: 'STREET',
          neighborhood: 'SPRAWL_MAZE',
          polygon: [
            { x: 26, z: 58 },
            { x: 54, z: 58 },
            { x: 54, z: 72.5 },
            { x: 26, z: 72.5 },
          ],
          centroid: { x: 40, z: 65.25 },
          area: 406,
        },
        {
          id: 'sc_hier_blk_alley_s',
          archetype: 'STREET',
          neighborhood: 'SPRAWL_MAZE',
          polygon: [
            { x: 26, z: 79.5 },
            { x: 54, z: 79.5 },
            { x: 54, z: 89 },
            { x: 26, z: 89 },
          ],
          centroid: { x: 40, z: 84.25 },
          area: 266,
        },
      ],
      plazas: [
        {
          id: 'sc_hier_plaza',
          x: 72,
          z: 74,
          radius: 13,
          polygon: [
            { x: 56, z: 58 },
            { x: 88, z: 58 },
            { x: 88, z: 88 },
            { x: 56, z: 88 },
          ],
        },
      ],
      cityUtilities: [
        {
          id: 'sc_util_vent',
          kind: 'VENTILATION_SHAFT',
          x: -72,
          z: 38,
          radius: 9.5,
          pitRadius: 5.5,
          depthY: -18,
          bladeCount: 6,
        },
        {
          id: 'sc_util_incin',
          kind: 'INCINERATOR_PIT',
          x: -46,
          z: 38,
          radius: 9.5,
          pitRadius: 5.2,
          depthY: -14,
        },
        {
          id: 'sc_util_basin',
          kind: 'COOLING_BASIN',
          x: 68,
          z: 38,
          radius: 9.5,
          pitRadius: 0,
          depthY: -1.5,
        },
      ],
      overheadPipes: [
        {
          id: 'sc_pipe_steam',
          kind: 'STEAM_CONDUIT',
          elevationY: 6.5,
          width: 3.4,
          points: [
            { x: -72, z: 38 },
            { x: -46, z: 38 },
          ],
        },
        {
          id: 'sc_monorail_truss',
          kind: 'POWER_TRUSS',
          elevationY: 7.8,
          width: 3.8,
          points: [
            { x: 46, z: 38 },
            { x: 92, z: 38 },
          ],
        },
      ],
      skybridges: [
        {
          id: 'sc_skybridge_1',
          fromBuildingId: 'sc_sky_ziggurat',
          toBuildingId: 'sc_sky_buttressed',
          x: -66,
          z: -76,
          length: 14.0,
          width: 4.2,
          thickness: 3.4,
          elevationY: 16.0,
          rotationY: 0,
        },
        {
          id: 'sc_skybridge_2',
          fromBuildingId: 'sc_sky_server',
          toBuildingId: 'sc_sky_octagonal',
          x: 10,
          z: -76,
          length: 14.0,
          width: 4.0,
          thickness: 3.2,
          elevationY: 18.0,
          rotationY: 0,
        },
      ],
      objectiveAnchors: [
        { id: 'sc_obj_1', kind: 'COMPOUND_CORE', x: 34, z: 38, radius: 4.5 },
      ],
    },
    blocks: [
      // === ROW 1 (z = -76): ALL 7 HIGH-RISE SKYSCRAPER ARCHETYPES (30-44m) ===
      { id: 'sc_sky_ziggurat', meshId: 'ziggurat_tower', x: -80, z: -76, width: 14, depth: 14, visualHeight: 36, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_sky_buttressed', meshId: 'buttressed_megatower', x: -52, z: -76, width: 14, depth: 14, visualHeight: 38, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_sky_blade', meshId: 'blade_monolith', x: -26, z: -76, width: 12, depth: 16, visualHeight: 42, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_sky_server', meshId: 'server_fin_tower', x: -4, z: -76, width: 14, depth: 14, visualHeight: 34, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_sky_octagonal', meshId: 'octagonal_citadel', x: 24, z: -76, width: 14, depth: 14, visualHeight: 36, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_sky_twin', meshId: 'twin_core_tower', x: 52, z: -76, width: 16, depth: 12, visualHeight: 40, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_sky_spire', meshId: 'spire_crown_tower', x: 80, z: -76, width: 14, depth: 14, visualHeight: 44, rotationY: 0, coverType: 'FULL_WALL' },

      // === ROW 2 (z = -46): ALL 6 MID/LOW INDUSTRIAL + ALL 3 CORP HQs ===
      { id: 'sc_ind_foundry', meshId: 'foundry_hall', x: -84, z: -46, width: 14, depth: 11, visualHeight: 16, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_ind_silo', meshId: 'cooling_silo_battery', x: -64, z: -46, width: 14, depth: 10, visualHeight: 18, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_ind_substation', meshId: 'armored_substation', x: -45, z: -46, width: 12, depth: 11, visualHeight: 14, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_ind_warehouse', meshId: 'cargo_warehouse', x: -26, z: -46, width: 14, depth: 11, visualHeight: 12, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_ind_databunker', meshId: 'data_bunker', x: -7, z: -46, width: 12, depth: 11, visualHeight: 13, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_ind_habslab', meshId: 'hab_slab', x: 13, z: -46, width: 14, depth: 11, visualHeight: 20, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hq_kurogane', meshId: 'hq_kurogane', x: 44, z: -46, width: 14, depth: 12, visualHeight: 26, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hq_vanguard', meshId: 'hq_vanguard', x: 66, z: -46, width: 14, depth: 12, visualHeight: 24, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hq_aegis', meshId: 'hq_aegis', x: 88, z: -46, width: 14, depth: 12, visualHeight: 25, rotationY: 0, coverType: 'FULL_WALL' },

      // === ROW 3 (z = -22): PERIMETER, BULKHEAD, QUARANTINE & BLOCKADE WALLS ===
      { id: 'sc_w_pier', meshId: 'manifold_support_pier', x: -84, z: -22, width: 3.2, depth: 3.2, visualHeight: 7.5, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_compound', meshId: 'compound_wall_kurogane', x: -64, z: -22, width: 14, depth: 2.2, visualHeight: 6.2, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_bulkhead', meshId: 'bulkhead_bastion_wall', x: -38, z: -22, width: 16, depth: 4.5, visualHeight: 16.0, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_quarantine', meshId: 'quarantine_wall', x: -12, z: -22, width: 14, depth: 3.0, visualHeight: 8.5, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_convoy', meshId: 'convoy_wreck_barrier', x: 14, z: -22, width: 14, depth: 4.0, visualHeight: 6.5, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_collapse', meshId: 'collapse_rubble_wall', x: 40, z: -22, width: 14, depth: 4.5, visualHeight: 9.5, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_rail_corridor', meshId: 'rail_corridor_wall', x: 66, z: -22, width: 14, depth: 1.5, visualHeight: 4.5, rotationY: 0, coverType: 'FULL_WALL' },

      // === ROW 4A (z = -6): FREIGHT RAIL FLEET (ALL 4 TRAIN CAR TYPES) ===
      { id: 'sc_tr_loco', meshId: 'train_locomotive', x: -72, z: -6, width: 14.5, depth: 3.6, visualHeight: 3.4, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_tr_boxcar', meshId: 'train_boxcar', x: -46, z: -6, width: 14.5, depth: 3.6, visualHeight: 3.2, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_tr_tanker', meshId: 'train_tanker', x: -20, z: -6, width: 14.5, depth: 3.6, visualHeight: 3.2, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_tr_flatbed', meshId: 'train_flatbed', x: 6, z: -6, width: 14.5, depth: 3.6, visualHeight: 2.8, rotationY: 0, coverType: 'MID_COVER' },

      // === ROW 4B (z = 4): VEHICLES & CONVOY WRECKS (10 VARIANTS) ===
      { id: 'sc_v_sedan', meshId: 'veh_sedan', x: -86, z: 4, width: 4.6, depth: 2.0, visualHeight: 1.8, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_police', meshId: 'veh_police', x: -72, z: 4, width: 4.8, depth: 2.1, visualHeight: 1.9, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_hatch', meshId: 'veh_hatchback', x: -58, z: 4, width: 4.4, depth: 2.0, visualHeight: 1.75, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_van', meshId: 'veh_van', x: -44, z: 4, width: 5.2, depth: 2.2, visualHeight: 2.15, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_amb', meshId: 'veh_ambulance', x: -29, z: 4, width: 5.4, depth: 2.2, visualHeight: 2.2, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_suv', meshId: 'veh_suv', x: -14, z: 4, width: 5.0, depth: 2.2, visualHeight: 2.05, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_truck', meshId: 'veh_truck', x: 2, z: 4, width: 6.2, depth: 2.4, visualHeight: 2.5, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_semi', meshId: 'veh_semi', x: 18, z: 4, width: 6.6, depth: 2.5, visualHeight: 2.7, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_flatbed', meshId: 'veh_flatbed', x: 35, z: 4, width: 6.4, depth: 2.4, visualHeight: 2.3, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_v_wreck', meshId: 'highway_convoy_wreck', x: 52, z: 4, width: 6.4, depth: 2.5, visualHeight: 1.95, rotationY: 0.16, coverType: 'MID_COVER' },

      // === ROW 5 (z = 16): ALL TACTICAL COVER & LOW OBSTACLES ===
      { id: 'sc_cov_obs_0', meshId: 'demo_obstacle_low', x: -88, z: 16, width: 3.8, depth: 1.2, visualHeight: 0.55, rotationY: 0, coverType: 'LOW_OBSTACLE' },
      { id: 'sc_cov_obs_1', meshId: 'demo_obstacle_low', x: -76, z: 16, width: 3.8, depth: 1.2, visualHeight: 0.55, rotationY: 0, coverType: 'LOW_OBSTACLE' },
      { id: 'sc_cov_jersey', meshId: 'low_jersey', x: -64, z: 16, width: 3.8, depth: 1.2, visualHeight: 1.15, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_cov_wedge', meshId: 'low_blast_wedge', x: -52, z: 16, width: 3.8, depth: 1.4, visualHeight: 1.2, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_cov_sandbag', meshId: 'low_sandbag', x: -40, z: 16, width: 3.8, depth: 1.2, visualHeight: 1.1, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_cov_piperack', meshId: 'low_pipe_rack', x: -28, z: 16, width: 3.8, depth: 1.2, visualHeight: 1.15, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_cov_dumpster', meshId: 'low_dumpster', x: -16, z: 16, width: 3.2, depth: 1.6, visualHeight: 1.25, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_cov_median', meshId: 'highway_median_barrier', x: -1, z: 16, width: 9.0, depth: 1.4, visualHeight: 1.1, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_cov_cont', meshId: 'mid_container', x: 14, z: 16, width: 5.0, depth: 2.4, visualHeight: 2.3, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_cov_gen', meshId: 'mid_generator', x: 26, z: 16, width: 3.2, depth: 2.2, visualHeight: 2.0, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_cov_srv', meshId: 'mid_server_cabinet', x: 37, z: 16, width: 3.0, depth: 2.0, visualHeight: 2.1, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_cov_crates', meshId: 'mid_supply_crates', x: 48, z: 16, width: 3.2, depth: 2.2, visualHeight: 1.95, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_cov_booth', meshId: 'evac_scanner_booth', x: 62, z: 16, width: 6.5, depth: 2.8, visualHeight: 2.5, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_cov_trans', meshId: 'substation_transformer', x: 76, z: 16, width: 4.4, depth: 3.2, visualHeight: 2.6, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_cov_stack', meshId: 'gantry_container_stack', x: 90, z: 16, width: 5.4, depth: 2.6, visualHeight: 2.8, rotationY: 0, coverType: 'MID_COVER' },

      // === ROW 7 (z = 58..106): PATH HIERARCHY DIORAMA CONTEXT PROPS ===
      { id: 'sc_hier_b_nw', meshId: 'hab_slab', x: -47, z: 63, width: 16, depth: 7, visualHeight: 18, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hier_b_sw', meshId: 'cargo_warehouse', x: -47, z: 90, width: 16, depth: 7, visualHeight: 14, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hier_b_nm', meshId: 'armored_substation', x: -10, z: 63, width: 15, depth: 7, visualHeight: 16, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hier_b_ne', meshId: 'data_bunker', x: 17, z: 63, width: 10, depth: 7, visualHeight: 12, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hier_b_an', meshId: 'foundry_hall', x: 40, z: 65, width: 18, depth: 8, visualHeight: 11, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hier_b_as', meshId: 'hab_slab', x: 40, z: 84, width: 18, depth: 7, visualHeight: 12, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_hier_hwy_med', meshId: 'highway_median_barrier', x: -72, z: 66, width: 1.2, depth: 8, visualHeight: 1.1, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_hier_blvd_veh', meshId: 'veh_police', x: -44, z: 79.5, width: 4.8, depth: 2.1, visualHeight: 1.9, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_hier_loc_veh', meshId: 'veh_van', x: 7.2, z: 84, width: 2.1, depth: 5.0, visualHeight: 2.0, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_hier_plaza_kiosk', meshId: 'mid_server_cabinet', x: 72, z: 74, width: 3.4, depth: 3.4, visualHeight: 2.2, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_hier_rail_car', meshId: 'train_boxcar', x: 38, z: 102, width: 14.5, depth: 3.6, visualHeight: 3.2, rotationY: 0, coverType: 'MID_COVER' },
    ],
    zones: [
      { id: 'sc_spawn', type: 'SPAWN_AIRLOCK', x: 0, z: 27, radius: 2.5 },
      { id: 'sc_extract', type: 'EXTRACTION_PAD', x: -16, z: 38, radius: 4.5 },
      { id: 'sc_vault', type: 'RD_VAULT', x: 10, z: 38, radius: 3.0 },
    ],
    lootSpawns: [
      { x: 10, z: 38, tier: 3 },
      { x: 0, z: 24, tier: 2 },
    ],
  };

  const sampleEntities: EntitySnapshot[] = [
    {
      id: 'sc_ent_player',
      kind: 'PLAYER',
      x: -20,
      z: 27,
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
    {
      id: 'sc_ent_drone',
      kind: 'AI_DRONE',
      x: -10,
      z: 27,
      vx: 0,
      vz: 0,
      yaw: Math.PI * 0.35,
      hp: 55,
      maxHp: 55,
      shield: 20,
      maxShield: 20,
    },
    {
      id: 'sc_ent_loot',
      kind: 'LOOT',
      x: 10,
      z: 27,
      yaw: 0,
      itemId: 'kestrel_ar',
    },
    {
      id: 'sc_ent_deathbox',
      kind: 'LOOT_CONTAINER',
      x: 20,
      z: 27,
      yaw: 0,
      itemId: 'deathbox',
    },
    {
      id: 'sc_ent_vault',
      kind: 'LOOT_CONTAINER',
      x: 10,
      z: 38,
      yaw: 0,
      itemId: 'VAULT',
    },
  ];

  const labels: ShowcaseLabel[] = [
    // Row 1: Skyscrapers + Skybridges
    { text: 'ziggurat_tower', x: -80, y: 37.5, z: -76 },
    { text: 'Truss Skybridge (y=16m)', x: -66, y: 19.5, z: -76 },
    { text: 'buttressed_megatower', x: -52, y: 39.5, z: -76 },
    { text: 'blade_monolith', x: -26, y: 43.5, z: -76 },
    { text: 'server_fin_tower', x: -4, y: 35.5, z: -76 },
    { text: 'octagonal_citadel', x: 24, y: 37.5, z: -76 },
    { text: 'twin_core_tower', x: 52, y: 41.5, z: -76 },
    { text: 'spire_crown_tower', x: 80, y: 45.5, z: -76 },

    // Row 2: Mid/Low Industrial + 3 Corp HQs
    { text: 'foundry_hall', x: -84, y: 17.5, z: -46 },
    { text: 'cooling_silo_battery', x: -64, y: 19.5, z: -46 },
    { text: 'armored_substation', x: -45, y: 15.5, z: -46 },
    { text: 'cargo_warehouse', x: -26, y: 13.5, z: -46 },
    { text: 'data_bunker', x: -7, y: 14.5, z: -46 },
    { text: 'hab_slab', x: 13, y: 21.5, z: -46 },
    { text: 'KUROGANE HQ', x: 44, y: 27.5, z: -46 },
    { text: 'VANGUARD HQ', x: 66, y: 25.5, z: -46 },
    { text: 'AEGIS HQ', x: 88, y: 26.5, z: -46 },

    // Row 3: Perimeter & Boundary Walls
    { text: 'manifold_pier', x: -84, y: 8.6, z: -22 },
    { text: 'compound_wall', x: -64, y: 7.4, z: -22 },
    { text: 'bulkhead_bastion_wall', x: -38, y: 17.2, z: -22 },
    { text: 'quarantine_wall', x: -12, y: 9.8, z: -22 },
    { text: 'convoy_wreck_barrier', x: 14, y: 7.8, z: -22 },
    { text: 'collapse_rubble_wall', x: 40, y: 10.8, z: -22 },
    { text: 'rail_corridor_wall', x: 66, y: 5.8, z: -22 },

    // Row 4A: Rail Fleet
    { text: 'train_locomotive', x: -72, y: 4.2, z: -6 },
    { text: 'train_boxcar', x: -46, y: 4.0, z: -6 },
    { text: 'train_tanker', x: -20, y: 4.0, z: -6 },
    { text: 'train_flatbed', x: 6, y: 3.6, z: -6 },

    // Row 4B: Vehicles & Wrecks
    { text: 'veh_sedan', x: -86, y: 2.6, z: 4 },
    { text: 'veh_police', x: -72, y: 2.7, z: 4 },
    { text: 'veh_hatchback', x: -58, y: 2.5, z: 4 },
    { text: 'veh_van', x: -44, y: 2.9, z: 4 },
    { text: 'veh_ambulance', x: -29, y: 3.0, z: 4 },
    { text: 'veh_suv', x: -14, y: 2.8, z: 4 },
    { text: 'veh_truck', x: 2, y: 3.3, z: 4 },
    { text: 'veh_semi', x: 18, y: 3.5, z: 4 },
    { text: 'veh_flatbed', x: 35, y: 3.1, z: 4 },
    { text: 'highway_convoy_wreck', x: 52, y: 2.8, z: 4 },

    // Row 5: Tactical Cover & Obstacles
    { text: 'LOW_OBSTACLE', x: -82, y: 1.5, z: 16 },
    { text: 'low_jersey', x: -64, y: 2.0, z: 16 },
    { text: 'low_blast_wedge', x: -52, y: 2.0, z: 16 },
    { text: 'low_sandbag', x: -40, y: 2.0, z: 16 },
    { text: 'low_pipe_rack', x: -28, y: 2.0, z: 16 },
    { text: 'low_dumpster', x: -16, y: 2.1, z: 16 },
    { text: 'highway_median', x: -1, y: 2.0, z: 16 },
    { text: 'mid_container', x: 14, y: 3.1, z: 16 },
    { text: 'mid_generator', x: 26, y: 2.8, z: 16 },
    { text: 'mid_server_cabinet', x: 37, y: 2.9, z: 16 },
    { text: 'mid_supply_crates', x: 48, y: 2.8, z: 16 },
    { text: 'evac_scanner_booth', x: 62, y: 3.3, z: 16 },
    { text: 'substation_transformer', x: 76, y: 3.4, z: 16 },
    { text: 'gantry_container_stack', x: 90, y: 3.6, z: 16 },

    // Row 6: Entities, Zones & Recessed Utilities
    { text: 'VENTILATION_SHAFT (y<0) + Steam Pipe', x: -72, y: 7.8, z: 38 },
    { text: 'INCINERATOR_PIT (y<0)', x: -46, y: 2.2, z: 38 },
    { text: 'EXTRACTION_PAD', x: -16, y: 2.2, z: 38 },
    { text: 'RD_VAULT', x: 10, y: 3.4, z: 38 },
    { text: 'Objective Anchor', x: 34, y: 1.6, z: 38 },
    { text: 'COOLING_BASIN + Elevated Monorail', x: 68, y: 9.0, z: 38 },

    // Row 7: 4-Tier Road Hierarchy & Rail Diorama
    { text: 'TIER 1: HIGHWAY + Evac Gantry', x: -72, y: 6.5, z: 96 },
    { text: 'TIER 2: BOULEVARD (median)', x: -47, y: 2.2, z: 76 },
    { text: 'TIER 3A: COLLECTOR (crosswalks)', x: -28, y: 2.2, z: 58 },
    { text: 'TIER 3B: LOCAL STREET', x: 6, y: 2.2, z: 58 },
    { text: 'TIER 4: PEDESTRIAN ALLEY', x: 40, y: 2.2, z: 76 },
    { text: 'CIVIC PLAZA', x: 72, y: 3.4, z: 74 },
    { text: 'MULTI-TRACK FREIGHT RAIL', x: 38, y: 4.2, z: 102 },
  ];

  return { map, sampleEntities, labels };
}
