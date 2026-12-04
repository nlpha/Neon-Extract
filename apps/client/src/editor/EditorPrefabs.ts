import {
  OCTANT_ROTATIONS,
  type CoverType,
  type MapColliderBlock,
  type MapZone,
  type OctantRotationY,
  type ReservedBuildingPad,
} from '@neon-extract/shared';

export interface AssetPreset {
  meshId: string;
  label: string;
  coverType: CoverType;
  width: number;
  depth: number;
  visualHeight: number;
}

export const ASSET_PRESETS: readonly AssetPreset[] = [
  // FULL_WALL (8 archetypes)
  { meshId: 'brutalist_tower_a', label: 'Brutalist Tower A', coverType: 'FULL_WALL', width: 10, depth: 10, visualHeight: 14 },
  { meshId: 'brutalist_tower_b', label: 'Brutalist Tower B', coverType: 'FULL_WALL', width: 10, depth: 10, visualHeight: 18 },
  { meshId: 'corp_block', label: 'Corp Block', coverType: 'FULL_WALL', width: 12, depth: 8, visualHeight: 11 },
  { meshId: 'server_monolith', label: 'Server Monolith', coverType: 'FULL_WALL', width: 10, depth: 8, visualHeight: 13 },
  { meshId: 'industrial_relay', label: 'Industrial Relay', coverType: 'FULL_WALL', width: 10, depth: 8, visualHeight: 12 },
  { meshId: 'cooling_silo', label: 'Cooling Silo', coverType: 'FULL_WALL', width: 9, depth: 9, visualHeight: 15 },
  { meshId: 'octa_bunker', label: 'Octa Bunker', coverType: 'FULL_WALL', width: 10, depth: 10, visualHeight: 15 },
  { meshId: 'gantry_hall', label: 'Gantry Hall', coverType: 'FULL_WALL', width: 12, depth: 8, visualHeight: 13 },

  // LOW_COVER (4 archetypes)
  { meshId: 'barricade_low', label: 'Barricade Low', coverType: 'LOW_COVER', width: 4.0, depth: 1.1, visualHeight: 1.1 },
  { meshId: 'sandbag_wall_low', label: 'Sandbag Wall', coverType: 'LOW_COVER', width: 4.0, depth: 1.2, visualHeight: 1.05 },
  { meshId: 'pipe_rack_low', label: 'Pipe Rack Low', coverType: 'LOW_COVER', width: 4.2, depth: 1.4, visualHeight: 1.05 },
  { meshId: 'roadblock_wedge_low', label: 'Roadblock Wedge', coverType: 'LOW_COVER', width: 4.2, depth: 1.2, visualHeight: 1.05 },

  // MID_COVER (6 archetypes including vehicles)
  { meshId: 'cargo_crate_low', label: 'Cargo Crate', coverType: 'MID_COVER', width: 4.2, depth: 1.7, visualHeight: 1.85 },
  { meshId: 'generator_low', label: 'Generator Unit', coverType: 'MID_COVER', width: 4.0, depth: 1.4, visualHeight: 1.7 },
  { meshId: 'server_rack_low', label: 'Server Rack', coverType: 'MID_COVER', width: 3.6, depth: 1.4, visualHeight: 1.9 },
  { meshId: 'armored_sedan', label: 'Armored Sedan', coverType: 'MID_COVER', width: 4.4, depth: 2.0, visualHeight: 1.6 },
  { meshId: 'corp_van', label: 'Corp Van', coverType: 'MID_COVER', width: 4.8, depth: 2.1, visualHeight: 2.1 },
  { meshId: 'cargo_truck', label: 'Cargo Truck', coverType: 'MID_COVER', width: 6.2, depth: 2.4, visualHeight: 2.25 },
];

export interface PrefabBlockTemplate {
  meshId: string;
  dx: number;
  dz: number;
  width: number;
  depth: number;
  visualHeight: number;
  rotationY: OctantRotationY;
  coverType: CoverType;
}

export interface EditorPrefab {
  id: string;
  label: string;
  description: string;
  blocks: PrefabBlockTemplate[];
  zones?: Array<{ type: MapZone['type']; dx: number; dz: number; radius: number }>;
  reservedPad?: Omit<ReservedBuildingPad, 'buildingId' | 'districtId' | 'x' | 'z'> & {
    dx: number;
    dz: number;
  };
}

export const EDITOR_PREFABS: readonly EditorPrefab[] = [
  {
    id: 'l_brutalist_block',
    label: 'L-Shaped Brutalist Block',
    description: 'Two flush orthogonal building wings',
    blocks: [
      {
        meshId: 'brutalist_tower_b',
        dx: -4,
        dz: 0,
        width: 8,
        depth: 16,
        visualHeight: 16,
        rotationY: 0,
        coverType: 'FULL_WALL',
      },
      {
        meshId: 'corp_block',
        dx: 5,
        dz: 4,
        width: 10,
        depth: 8,
        visualHeight: 11,
        rotationY: 0,
        coverType: 'FULL_WALL',
      },
    ],
  },
  {
    id: 'evac_pileup_45',
    label: '45° Evacuation Pileup',
    description: 'Angled sedan, van & roadblocks',
    blocks: [
      {
        meshId: 'armored_sedan',
        dx: -3,
        dz: -2,
        width: 4.4,
        depth: 2.0,
        visualHeight: 1.6,
        rotationY: OCTANT_ROTATIONS[1],
        coverType: 'MID_COVER',
      },
      {
        meshId: 'corp_van',
        dx: 3,
        dz: 1,
        width: 4.8,
        depth: 2.1,
        visualHeight: 2.1,
        rotationY: OCTANT_ROTATIONS[7],
        coverType: 'MID_COVER',
      },
      {
        meshId: 'roadblock_wedge_low',
        dx: -2,
        dz: 4,
        width: 4.2,
        depth: 1.2,
        visualHeight: 1.05,
        rotationY: OCTANT_ROTATIONS[1],
        coverType: 'LOW_COVER',
      },
      {
        meshId: 'barricade_low',
        dx: 5,
        dz: -4,
        width: 4.0,
        depth: 1.1,
        visualHeight: 1.1,
        rotationY: OCTANT_ROTATIONS[3],
        coverType: 'LOW_COVER',
      },
    ],
  },
  {
    id: 'extract_checkpoint',
    label: 'Extraction Checkpoint',
    description: 'Extract pad + 3 sightline walls + cover',
    zones: [{ type: 'EXTRACTION_PAD', dx: 0, dz: 0, radius: 4.5 }],
    blocks: [
      {
        meshId: 'octa_bunker',
        dx: -12,
        dz: 0,
        width: 8,
        depth: 10,
        visualHeight: 14,
        rotationY: 0,
        coverType: 'FULL_WALL',
      },
      {
        meshId: 'corp_block',
        dx: 0,
        dz: -12,
        width: 12,
        depth: 6,
        visualHeight: 11,
        rotationY: 0,
        coverType: 'FULL_WALL',
      },
      {
        meshId: 'industrial_relay',
        dx: 12,
        dz: 0,
        width: 8,
        depth: 10,
        visualHeight: 12,
        rotationY: 0,
        coverType: 'FULL_WALL',
      },
      {
        meshId: 'barricade_low',
        dx: -4,
        dz: 6,
        width: 4.0,
        depth: 1.1,
        visualHeight: 1.1,
        rotationY: OCTANT_ROTATIONS[1],
        coverType: 'LOW_COVER',
      },
      {
        meshId: 'cargo_crate_low',
        dx: 5,
        dz: 5,
        width: 4.2,
        depth: 1.7,
        visualHeight: 1.85,
        rotationY: OCTANT_ROTATIONS[7],
        coverType: 'MID_COVER',
      },
    ],
  },
  {
    id: 'reserved_pad_shell',
    label: 'Reserved Phase 4.5 Pad Shell',
    description: '24x20 reserved mega pad + perimeter cover',
    reservedPad: {
      dx: 0,
      dz: 0,
      width: 24,
      depth: 20,
      entrySides: ['N', 'S', 'E', 'W'],
      stories: 2,
      visualHeight: 14,
    },
    blocks: [
      {
        meshId: 'barricade_low',
        dx: -10,
        dz: -12,
        width: 4.0,
        depth: 1.1,
        visualHeight: 1.1,
        rotationY: 0,
        coverType: 'LOW_COVER',
      },
      {
        meshId: 'barricade_low',
        dx: 10,
        dz: 12,
        width: 4.0,
        depth: 1.1,
        visualHeight: 1.1,
        rotationY: 0,
        coverType: 'LOW_COVER',
      },
    ],
  },
];

export function makeUniqueId(prefix: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  let idx = 1;
  while (taken.has(`${prefix}_${idx}`)) {
    idx++;
  }
  return `${prefix}_${idx}`;
}

export function createBlockFromPreset(
  preset: AssetPreset,
  x: number,
  z: number,
  existingIds: Iterable<string>
): MapColliderBlock {
  return {
    id: makeUniqueId(preset.meshId, existingIds),
    meshId: preset.meshId,
    x,
    z,
    width: preset.width,
    depth: preset.depth,
    visualHeight: preset.visualHeight,
    rotationY: 0,
    coverType: preset.coverType,
  };
}
