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
    bounds: { width: 164, depth: 112 },
    navGridCellSize: 1.0,
    layout: {
      seed: 'showcase',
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
      arteries: [
        {
          id: 'sc_art_highway',
          kind: 'HIGHWAY',
          width: 14,
          elevationY: 0,
          points: [
            { x: -66, z: 36 },
            { x: -16, z: 36 },
          ],
        },
        {
          id: 'sc_art_rail',
          kind: 'FREIGHT_RAIL',
          width: 14,
          elevationY: 0,
          points: [
            { x: 16, z: 36 },
            { x: 66, z: 36 },
          ],
        },
      ],
      crossings: [],
      cityBlocks: [
        {
          id: 'sc_blk_street',
          archetype: 'STREET',
          polygon: [
            { x: -66, z: -40 },
            { x: -14, z: -40 },
            { x: -14, z: -22 },
            { x: -66, z: -22 },
          ],
          centroid: { x: -40, z: -31 },
          area: 936,
        },
        {
          id: 'sc_blk_compound',
          archetype: 'COMPOUND',
          corpTheme: 'KUROGANE',
          polygon: [
            { x: -8, z: -40 },
            { x: 14, z: -40 },
            { x: 14, z: -22 },
            { x: -8, z: -22 },
          ],
          centroid: { x: 3, z: -31 },
          area: 396,
          gates: [
            { id: 'sc_gate_1', kind: 'GATE', x: -2, z: -22, width: 6, normalX: 0, normalZ: 1 },
            { id: 'sc_breach_1', kind: 'BREACH', x: 8, z: -22, width: 7, normalX: 0, normalZ: 1 },
          ],
        },
      ],
      plazas: [
        {
          id: 'sc_plaza_1',
          x: 0,
          z: 36,
          radius: 10,
          polygon: [
            { x: -10, z: 28 },
            { x: 10, z: 28 },
            { x: 10, z: 44 },
            { x: -10, z: 44 },
          ],
        },
      ],
      cityUtilities: [
        {
          id: 'sc_util_vent',
          kind: 'VENTILATION_SHAFT',
          x: -54,
          z: 14,
          radius: 9,
          pitRadius: 5.5,
          depthY: -22,
          bladeCount: 6,
        },
        {
          id: 'sc_util_incin',
          kind: 'INCINERATOR_PIT',
          x: -32,
          z: 14,
          radius: 9,
          pitRadius: 5.2,
          depthY: -14,
        },
        {
          id: 'sc_util_basin',
          kind: 'COOLING_BASIN',
          x: 52,
          z: 14,
          radius: 9,
          pitRadius: 0,
          depthY: -1.5,
        },
      ],
      overheadPipes: [
        {
          id: 'sc_pipe_1',
          kind: 'STEAM_CONDUIT',
          elevationY: 6.5,
          width: 3.4,
          points: [
            { x: -54, z: 14 },
            { x: -32, z: 14 },
          ],
        },
      ],
      skybridges: [
        {
          id: 'sc_skybridge_1',
          fromBuildingId: 'sc_b_highrise_a',
          toBuildingId: 'sc_b_highrise_b',
          x: -31,
          z: -31,
          length: 11.4,
          width: 4.0,
          thickness: 3.2,
          elevationY: 14.0,
          rotationY: 0,
        },
      ],
      objectiveAnchors: [
        { id: 'sc_obj_1', kind: 'COMPOUND_CORE', x: 30, z: 14, radius: 4.5 },
      ],
    },
    blocks: [
      // Row 1 (Back, z = -31): Real Phase 4B FULL_WALL buildings & perimeter walls
      { id: 'sc_b_midrise', meshId: 'demo_building', x: -56, z: -31, width: 10, depth: 10, visualHeight: 14, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_highrise_a', meshId: 'demo_building', x: -41, z: -31, width: 10, depth: 10, visualHeight: 30, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_highrise_b', meshId: 'demo_building', x: -21, z: -31, width: 10, depth: 10, visualHeight: 28, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_hq', meshId: 'demo_hq', x: 3, z: -31, width: 12, depth: 10, visualHeight: 24, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_compound', meshId: 'compound_wall_kurogane', x: 22, z: -31, width: 10, depth: 2.2, visualHeight: 6.2, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_bulkhead', meshId: 'bulkhead_bastion_wall', x: 37, z: -31, width: 12, depth: 4.5, visualHeight: 16.0, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_convoy', meshId: 'convoy_wreck_barrier', x: 52, z: -31, width: 10, depth: 4.0, visualHeight: 6.5, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_collapse', meshId: 'collapse_rubble_wall', x: 66, z: -31, width: 10, depth: 4.5, visualHeight: 9.5, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_w_pier', meshId: 'manifold_support_pier', x: -69, z: -31, width: 3.2, depth: 3.2, visualHeight: 7.5, rotationY: 0, coverType: 'FULL_WALL' },

      // Row 2 (z = -11): Real Phase 4B matte gray-box LOW_OBSTACLE, LOW_COVER & MID_COVER props
      { id: 'sc_c_obs', meshId: 'demo_obstacle_low', x: -68, z: -11, width: 3.8, depth: 1.2, visualHeight: 0.55, rotationY: 0, coverType: 'LOW_OBSTACLE' },
      { id: 'sc_c_low', meshId: 'demo_cover_low', x: -54, z: -11, width: 3.8, depth: 1.2, visualHeight: 1.15, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_c_median', meshId: 'highway_median_barrier', x: -38, z: -11, width: 10.0, depth: 1.4, visualHeight: 1.1, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_c_mid', meshId: 'demo_cover_mid', x: -18, z: -11, width: 3.2, depth: 2.2, visualHeight: 2.1, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_c_booth', meshId: 'evac_scanner_booth', x: 0, z: -11, width: 6.5, depth: 2.8, visualHeight: 2.4, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_c_veh', meshId: 'demo_vehicle_mid', x: 18, z: -11, width: 5.0, depth: 2.2, visualHeight: 2.1, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_c_wreck', meshId: 'highway_convoy_wreck', x: 36, z: -11, width: 6.4, depth: 2.5, visualHeight: 1.9, rotationY: 0.18, coverType: 'MID_COVER' },
      { id: 'sc_c_boxcar', meshId: 'derailed_freight_car', x: 56, z: -11, width: 14.5, depth: 3.6, visualHeight: 2.6, rotationY: 0, coverType: 'MID_COVER' },
    ],
    zones: [
      { id: 'sc_spawn', type: 'SPAWN_AIRLOCK', x: 0, z: 2, radius: 2.5 },
      { id: 'sc_extract', type: 'EXTRACTION_PAD', x: -12, z: 14, radius: 4.5 },
      { id: 'sc_vault', type: 'RD_VAULT', x: 12, z: 14, radius: 3.0 },
    ],
    lootSpawns: [
      { x: 12, z: 14, tier: 3 },
      { x: 0, z: -4, tier: 2 },
    ],
  };

  const sampleEntities: EntitySnapshot[] = [
    {
      id: 'sc_ent_player',
      kind: 'PLAYER',
      x: -18,
      z: 2,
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
      x: -9,
      z: 2,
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
      x: 9,
      z: 2,
      yaw: 0,
      itemId: 'kestrel_ar',
    },
    {
      id: 'sc_ent_deathbox',
      kind: 'LOOT_CONTAINER',
      x: 18,
      z: 2,
      yaw: 0,
      itemId: 'deathbox',
    },
    {
      id: 'sc_ent_vault',
      kind: 'LOOT_CONTAINER',
      x: 12,
      z: 14,
      yaw: 0,
      itemId: 'VAULT',
    },
  ];

  const labels: ShowcaseLabel[] = [
    // Row 1: Buildings, Walls & Skybridge
    { text: 'manifold_support_pier', x: -69, y: 8.6, z: -31 },
    { text: 'demo_building (Mid-Rise)', x: -56, y: 15.2, z: -31 },
    { text: 'demo_building (High-Rise)', x: -41, y: 31.2, z: -31 },
    { text: 'Skybridge (y=14m)', x: -31, y: 16.8, z: -31 },
    { text: 'demo_building (High-Rise)', x: -21, y: 29.2, z: -31 },
    { text: 'demo_hq (Compound HQ)', x: 3, y: 25.2, z: -31 },
    { text: 'compound_wall', x: 22, y: 7.4, z: -31 },
    { text: 'bulkhead_bastion_wall', x: 37, y: 17.2, z: -31 },
    { text: 'convoy_wreck_barrier', x: 52, y: 7.8, z: -31 },
    { text: 'collapse_rubble_wall', x: 66, y: 10.8, z: -31 },

    // Row 2: Real Gray-Box Cover Props
    { text: 'LOW_OBSTACLE: demo_obstacle_low (shoot-over)', x: -68, y: 1.4, z: -11 },
    { text: 'LOW: demo_cover_low', x: -54, y: 2.0, z: -11 },
    { text: 'LOW: highway_median_barrier', x: -38, y: 2.0, z: -11 },
    { text: 'MID: demo_cover_mid', x: -18, y: 2.8, z: -11 },
    { text: 'MID: evac_scanner_booth', x: 0, y: 3.1, z: -11 },
    { text: 'MID: demo_vehicle_mid', x: 18, y: 2.8, z: -11 },
    { text: 'MID: highway_convoy_wreck', x: 36, y: 2.7, z: -11 },
    { text: 'MID: derailed_freight_car', x: 56, y: 3.4, z: -11 },

    // Row 3: Entities & Zones
    { text: 'Remote Proxy', x: -18, y: 2.0, z: 2 },
    { text: 'Corp Security Drone', x: -9, y: 1.8, z: 2 },
    { text: 'Floor Loot Drop', x: 9, y: 1.4, z: 2 },
    { text: 'Death Box', x: 18, y: 1.6, z: 2 },
    { text: 'EXTRACTION_PAD', x: -12, y: 2.2, z: 14 },
    { text: 'RD_VAULT + Crate', x: 12, y: 3.4, z: 14 },
    { text: 'Objective Anchor', x: 30, y: 1.4, z: 14 },

    // Row 4: Organic Layout Set-Pieces
    { text: 'VENTILATION_SHAFT + Overhead Pipe', x: -54, y: 7.6, z: 14 },
    { text: 'INCINERATOR_PIT', x: -32, y: 1.8, z: 14 },
    { text: 'COOLING_BASIN', x: 52, y: 1.8, z: 14 },
    { text: 'At-Grade HIGHWAY', x: -41, y: 1.4, z: 36 },
    { text: 'Civic Plaza', x: 0, y: 1.4, z: 36 },
    { text: 'At-Grade FREIGHT_RAIL', x: 41, y: 1.4, z: 36 },
  ];

  return { map, sampleEntities, labels };
}
