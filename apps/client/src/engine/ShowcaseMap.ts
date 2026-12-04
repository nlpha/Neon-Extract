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
    version: 1,
    bounds: { width: 140, depth: 84 },
    navGridCellSize: 1.0,
    blocks: [
      { id: 'sc_b_tower_a', meshId: 'brutalist_tower_a', x: -56, z: -24, width: 10, depth: 10, visualHeight: 14, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_tower_b', meshId: 'brutalist_tower_b', x: -42, z: -24, width: 10, depth: 10, visualHeight: 18, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_corp', meshId: 'corp_block', x: -27, z: -24, width: 12, depth: 8, visualHeight: 10, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_server', meshId: 'server_monolith', x: -13, z: -24, width: 10, depth: 8, visualHeight: 13, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_relay', meshId: 'industrial_relay', x: 1, z: -24, width: 10, depth: 8, visualHeight: 12, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_silo_single', meshId: 'cooling_silo', x: 15, z: -24, width: 9, depth: 9, visualHeight: 15, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_silo_twin', meshId: 'cooling_silo', x: 29, z: -24, width: 12, depth: 10, visualHeight: 16, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_octa', meshId: 'octa_bunker', x: 44, z: -24, width: 10, depth: 10, visualHeight: 15, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_gantry', meshId: 'gantry_hall', x: 59, z: -24, width: 12, depth: 8, visualHeight: 13, rotationY: 0, coverType: 'FULL_WALL' },

      { id: 'sc_b_comp_1', meshId: 'brutalist_tower_b', x: 46, z: 12, width: 8, depth: 8, visualHeight: 16, rotationY: 0, coverType: 'FULL_WALL' },
      { id: 'sc_b_comp_2', meshId: 'corp_block', x: 55, z: 13, width: 10, depth: 6, visualHeight: 11, rotationY: 0, coverType: 'FULL_WALL' },

      { id: 'sc_low_barricade', meshId: 'barricade_low', x: -24, z: 2, width: 4.2, depth: 1.1, visualHeight: 1.1, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_low_sandbag', meshId: 'sandbag_wall_low', x: -8, z: 2, width: 4.0, depth: 1.2, visualHeight: 1.05, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_low_pipe_rack', meshId: 'pipe_rack_low', x: 8, z: 2, width: 4.2, depth: 1.4, visualHeight: 1.05, rotationY: 0, coverType: 'LOW_COVER' },
      { id: 'sc_low_roadblock', meshId: 'roadblock_wedge_low', x: 24, z: 2, width: 4.2, depth: 1.2, visualHeight: 1.05, rotationY: 0, coverType: 'LOW_COVER' },

      { id: 'sc_mid_crate', meshId: 'cargo_crate_low', x: -32, z: -10, width: 4.2, depth: 1.7, visualHeight: 1.85, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_mid_generator', meshId: 'generator_low', x: -16, z: -10, width: 4.0, depth: 1.4, visualHeight: 1.7, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_mid_sedan', meshId: 'armored_sedan', x: 0, z: -10, width: 4.4, depth: 2.0, visualHeight: 1.6, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_mid_van', meshId: 'corp_van', x: 16, z: -10, width: 4.8, depth: 2.1, visualHeight: 2.1, rotationY: 0, coverType: 'MID_COVER' },
      { id: 'sc_mid_truck', meshId: 'cargo_truck', x: 34, z: -10, width: 6.2, depth: 2.4, visualHeight: 2.25, rotationY: 0, coverType: 'MID_COVER' },
    ],
    zones: [
      { id: 'sc_spawn', type: 'SPAWN_AIRLOCK', x: 0, z: 12, radius: 2.5 },
      { id: 'sc_extract', type: 'EXTRACTION_PAD', x: -28, z: 24, radius: 4.5 },
      { id: 'sc_vault', type: 'RD_VAULT', x: 28, z: 24, radius: 3.0 },
    ],
    lootSpawns: [
      { x: 28, z: 24, tier: 3 },
      { x: 0, z: -6, tier: 2 },
    ],
  };

  const sampleEntities: EntitySnapshot[] = [
    {
      id: 'sc_ent_player',
      kind: 'PLAYER',
      x: -18,
      z: 10,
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
      z: 10,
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
      z: 10,
      yaw: 0,
      itemId: 'kestrel_ar',
    },
    {
      id: 'sc_ent_deathbox',
      kind: 'LOOT_CONTAINER',
      x: 18,
      z: 10,
      yaw: 0,
      itemId: 'deathbox',
    },
    {
      id: 'sc_ent_vault',
      kind: 'LOOT_CONTAINER',
      x: 28,
      z: 24,
      yaw: 0,
      itemId: 'VAULT',
    },
  ];

  const labels: ShowcaseLabel[] = [
    { text: 'brutalist_tower_a', x: -56, y: 15, z: -24 },
    { text: 'brutalist_tower_b', x: -42, y: 19, z: -24 },
    { text: 'corp_block', x: -27, y: 11, z: -24 },
    { text: 'server_monolith', x: -13, y: 14, z: -24 },
    { text: 'industrial_relay', x: 1, y: 13, z: -24 },
    { text: 'cooling_silo (single)', x: 15, y: 16, z: -24 },
    { text: 'cooling_silo (twin)', x: 29, y: 17, z: -24 },
    { text: 'octa_bunker', x: 44, y: 16, z: -24 },
    { text: 'gantry_hall', x: 59, y: 14, z: -24 },
    { text: 'Compound L-Building', x: 50, y: 17, z: 12 },
    { text: 'LOW_COVER: barricade_low', x: -24, y: 1.8, z: 2 },
    { text: 'LOW_COVER: sandbag_wall_low', x: -8, y: 1.8, z: 2 },
    { text: 'LOW_COVER: pipe_rack_low', x: 8, y: 1.8, z: 2 },
    { text: 'LOW_COVER: roadblock_wedge_low', x: 24, y: 1.8, z: 2 },
    { text: 'MID_COVER: cargo_crate_low', x: -32, y: 2.5, z: -10 },
    { text: 'MID_COVER: generator_low', x: -16, y: 2.4, z: -10 },
    { text: 'MID_COVER: armored_sedan', x: 0, y: 2.3, z: -10 },
    { text: 'MID_COVER: corp_van', x: 16, y: 2.7, z: -10 },
    { text: 'MID_COVER: cargo_truck', x: 34, y: 2.9, z: -10 },
    { text: 'Remote Proxy', x: -18, y: 2.0, z: 10 },
    { text: 'Corp Security Drone', x: -9, y: 1.8, z: 10 },
    { text: 'Floor Loot Drop', x: 9, y: 1.4, z: 10 },
    { text: 'Death Box', x: 18, y: 1.6, z: 10 },
    { text: 'EXTRACTION_PAD', x: -28, y: 2.2, z: 24 },
    { text: 'Phase 4.5 Reserved Pad', x: 0, y: 1.2, z: 24 },
    { text: 'RD_VAULT + Crate', x: 28, y: 3.4, z: 24 },
  ];

  return { map, sampleEntities, labels };
}
