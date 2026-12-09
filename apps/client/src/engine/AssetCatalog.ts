import type { CoverType } from '@neon-extract/shared';
import type { AssetLoader } from './AssetLoader.js';

export type AssetCategory =
  | 'ENTITIES_ZONES'
  | 'COVER_PROPS'
  | 'VEHICLES_RAIL'
  | 'BOUNDARIES'
  | 'ROAD_HIERARCHY'
  | 'UTILITIES'
  | 'STRUCTURES';

export interface CityscapeAssetSlot {
  /** Exact `meshId` (or entity/set-piece identifier) used by WorldGenerator & MapRenderer. */
  id: string;
  /** Human-readable asset label. */
  label: string;
  /** Gallery category in the Asset Showcase. */
  category: AssetCategory;
  /** Gameplay cover or set-piece role. */
  role: CoverType | 'SET_PIECE' | 'ENTITY' | 'ZONE';
  /** Typical real cityscape footprint/height (W × D × H in meters). */
  typicalSize: string;
  /** True when this slot is intended to receive a future `.glb` model in Phase 5. */
  glbTarget: boolean;
  /** Short architectural / gameplay note for artists & level designers. */
  notes: string;
}

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  ENTITIES_ZONES: 'Entities & Zones',
  COVER_PROPS: 'Cover & Street Props',
  VEHICLES_RAIL: 'Vehicles, Wrecks & Rail',
  BOUNDARIES: 'Perimeter & Boundaries',
  ROAD_HIERARCHY: 'Roads & Infrastructure',
  UTILITIES: 'City Utilities & Pipes',
  STRUCTURES: 'HK-Scale Structures',
};

/**
 * Single source of truth for every real asset slot present in the 800m HK-scale cityscape.
 * Future Phase 5 `.glb` assets registered in `CLIENT_ASSET_MANIFEST` with `id === slot.id`
 * will automatically transition from GRAY-BOX to GLB READY in both the live city and Showcase.
 */
export const CITYSCAPE_ASSET_SLOTS: readonly CityscapeAssetSlot[] = [
  // Entities & Zones
  {
    id: 'entity_player',
    label: 'Operator Proxy (1.56m)',
    category: 'ENTITIES_ZONES',
    role: 'ENTITY',
    typicalSize: '0.8 × 0.8 × 1.56m',
    glbTarget: true,
    notes: 'Human-scale datum reference against 4.6m plinths & cover heights.',
  },
  {
    id: 'entity_drone',
    label: 'Corp Security Drone',
    category: 'ENTITIES_ZONES',
    role: 'ENTITY',
    typicalSize: '0.9 × 0.9 × 1.1m',
    glbTarget: true,
    notes: 'Hovering patrol AI unit with shield & visor telemetry.',
  },
  {
    id: 'entity_loot',
    label: 'Floor Loot & Containers',
    category: 'ENTITIES_ZONES',
    role: 'ENTITY',
    typicalSize: '0.6–1.4m',
    glbTarget: true,
    notes: 'Weapon drops, death boxes, and R&D Vault loot crates.',
  },
  {
    id: 'zone_extraction',
    label: 'Extraction Pad & Vault',
    category: 'ENTITIES_ZONES',
    role: 'ZONE',
    typicalSize: 'Ø 6–9m pad',
    glbTarget: false,
    notes: 'Procedural holographic pad rings, beacon column, and spawn airlock.',
  },

  // Cover & Street Props
  {
    id: 'demo_obstacle_low',
    label: 'Low Obstacle (Shoot-Over)',
    category: 'COVER_PROPS',
    role: 'LOW_OBSTACLE',
    typicalSize: '3.2–3.8 × 1.2 × 0.55m',
    glbTarget: true,
    notes: 'Planters, curbs, bollards; blocks movement but not gunfire.',
  },
  {
    id: 'demo_cover_low',
    label: 'Low Cover (Jersey / Crate)',
    category: 'COVER_PROPS',
    role: 'LOW_COVER',
    typicalSize: '2.8–4.4 × 1.1–1.5 × 1.15m',
    glbTarget: true,
    notes: 'Chest-high street barriers, concrete planters, and waist cover.',
  },
  {
    id: 'highway_median_barrier',
    label: 'Highway Median Barrier',
    category: 'COVER_PROPS',
    role: 'LOW_COVER',
    typicalSize: '10.0 × 1.4 × 1.1m',
    glbTarget: true,
    notes: 'Continuous concrete highway divider segments.',
  },
  {
    id: 'demo_cover_mid',
    label: 'Mid Cover (Container / Kiosk)',
    category: 'COVER_PROPS',
    role: 'MID_COVER',
    typicalSize: '2.8–6.4 × 1.3–2.4 × 2.1–2.5m',
    glbTarget: true,
    notes: 'Shipping containers, utility housings, kiosks, and power cabinets.',
  },
  {
    id: 'evac_scanner_booth',
    label: 'Evac Checkpoint Scanner',
    category: 'COVER_PROPS',
    role: 'MID_COVER',
    typicalSize: '6.5 × 2.8 × 2.4m',
    glbTarget: true,
    notes: 'Abandoned quarantine highway mouth checkpoint scanner booth.',
  },
  {
    id: 'substation_transformer',
    label: 'Substation Transformer',
    category: 'COVER_PROPS',
    role: 'MID_COVER',
    typicalSize: '9.0 × 2.8 × 2.2m',
    glbTarget: true,
    notes: 'High-voltage transformer banks inside SUBSTATION_YARD sites.',
  },
  {
    id: 'gantry_container_stack',
    label: 'Gantry Container Stack',
    category: 'COVER_PROPS',
    role: 'MID_COVER',
    typicalSize: '3.0 × 11.0 × 2.6m',
    glbTarget: true,
    notes: 'Heavy rail-yard cargo stacks inside CARGO_GANTRY_YARD sites.',
  },

  // Vehicles, Wrecks & Rail
  {
    id: 'demo_vehicle_mid',
    label: 'Street Vehicle (Sedan/Van/Truck)',
    category: 'VEHICLES_RAIL',
    role: 'MID_COVER',
    typicalSize: '4.6–6.4 × 2.0–2.6 × 1.9–2.5m',
    glbTarget: true,
    notes: 'Abandoned sedans, corporate vans, and armored utility trucks.',
  },
  {
    id: 'highway_convoy_wreck',
    label: 'Highway Convoy Wreck',
    category: 'VEHICLES_RAIL',
    role: 'MID_COVER',
    typicalSize: '6.4 × 2.5 × 1.9m',
    glbTarget: true,
    notes: 'Angled burned-out evacuation convoy hulls along highways.',
  },
  {
    id: 'jackknifed_hauler',
    label: 'Jackknifed Hauler',
    category: 'VEHICLES_RAIL',
    role: 'FULL_WALL',
    typicalSize: '12.0 × 3.8 × 4.2m',
    glbTarget: true,
    notes: 'Massive articulated freight truck blocking JACKKNIFED_CONVOY edges.',
  },
  {
    id: 'derailed_freight_car',
    label: 'Derailed Freight Car',
    category: 'VEHICLES_RAIL',
    role: 'MID_COVER',
    typicalSize: '14.5 × 3.6 × 2.6m',
    glbTarget: true,
    notes: 'Derailed cargo rolling stock resting on FREIGHT_RAIL corridors.',
  },
  {
    id: 'rubble_pile_edge',
    label: 'Collapse Rubble Pile',
    category: 'VEHICLES_RAIL',
    role: 'MID_COVER',
    typicalSize: '6.5 × 3.5 × 2.2m',
    glbTarget: true,
    notes: 'Concrete debris mounds flanking COLLAPSE_BLOCKADE boundaries.',
  },
  {
    id: 'rail_wall_rubble',
    label: 'Rail Wall Breach Rubble',
    category: 'VEHICLES_RAIL',
    role: 'LOW_COVER',
    typicalSize: '4.0 × 1.8 × 1.2m',
    glbTarget: true,
    notes: 'Broken concrete chunks at rail corridor wall breaches.',
  },

  // Perimeter & Boundaries
  {
    id: 'compound_wall_kurogane',
    label: 'Corporate Compound Wall',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '12–60 × 2.2 × 6.2m',
    glbTarget: false,
    notes: 'Fortified compound perimeter wall (themed per KUROGANE/VANGUARD/AEGIS).',
  },
  {
    id: 'bulkhead_bastion_wall',
    label: 'Inner-City Bulkhead Wall',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '18 × 4.5 × 16.0m',
    glbTarget: false,
    notes: 'Monumental 16m dark-steel quarantine bulkhead with crimson warning stripe.',
  },
  {
    id: 'bulkhead_buttress',
    label: 'Bulkhead Buttress Pier',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '4.5 × 6.0 × 14.0m',
    glbTarget: true,
    notes: 'Reinforced structural buttress bracing the Inner-City Bulkhead.',
  },
  {
    id: 'convoy_wreck_barrier',
    label: 'Convoy Wreck Boundary',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '14 × 4.0 × 6.5m',
    glbTarget: true,
    notes: 'Weathered rust-alloy barricade along JACKKNIFED_CONVOY borders.',
  },
  {
    id: 'collapse_rubble_wall',
    label: 'Collapse Blockade Wall',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '14 × 4.5 × 9.5m',
    glbTarget: true,
    notes: 'Collapsed megastructure concrete barrier along map perimeter.',
  },
  {
    id: 'quarantine_wall',
    label: 'Quarantine Perimeter Wall',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '14 × 3.2 × 8.0m',
    glbTarget: false,
    notes: 'Standard outer-layer quarantine concrete containment wall.',
  },
  {
    id: 'rail_corridor_wall',
    label: 'Rail Corridor Wall',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '14 × 1.35 × 4.5m',
    glbTarget: false,
    notes: '4.5m acoustic/security concrete wall lining freight rail tracks.',
  },
  {
    id: 'manifold_support_pier',
    label: 'Manifold Support Pier',
    category: 'BOUNDARIES',
    role: 'FULL_WALL',
    typicalSize: '3.2 × 3.2 × 7.5m',
    glbTarget: true,
    notes: 'Overhead pipe & manifold concrete support column.',
  },

  // Roads & Infrastructure
  {
    id: 'road_hierarchy',
    label: '4-Tier Road & Rail Network',
    category: 'ROAD_HIERARCHY',
    role: 'SET_PIECE',
    typicalSize: '22m Hwy → 14m Blvd → 8.5m Coll → 5.5m Loc → 4.8m Alley',
    glbTarget: false,
    notes: 'Includes Grade Crossing, Intersection, Evac Checkpoint, and Civic Plaza.',
  },

  // City Utilities & Pipes
  {
    id: 'utility_set_pieces',
    label: 'All 8 City Utilities + 3 Pipes',
    category: 'UTILITIES',
    role: 'SET_PIECE',
    typicalSize: 'R = 12–38m sites + y=6.5–9m pipes',
    glbTarget: false,
    notes: 'Ventilation, Turbine, Incinerator, Sinkhole, Manifold, Substation, Gantry, Basin.',
  },

  // HK-Scale Structures
  {
    id: 'demo_building',
    label: 'HK-Scale Street Tower',
    category: 'STRUCTURES',
    role: 'FULL_WALL',
    typicalSize: '24–60 × 18–40 × 30–95m',
    glbTarget: false,
    notes: '4.6m plinth, 4.2m floor spandrels, 11.5m pilasters, 0.12m fused seams.',
  },
  {
    id: 'demo_hq',
    label: 'Corporate Compound Citadel',
    category: 'STRUCTURES',
    role: 'FULL_WALL',
    typicalSize: '20–56 × 16–38 × 40–110m',
    glbTarget: false,
    notes: 'Dark-steel megacorp arcology & fortress towers with elevated skybridges.',
  },
];

export interface AssetReadinessSummary {
  loadedGlbCount: number;
  glbTargetCount: number;
  totalSlotCount: number;
}

export function getAssetReadinessSummary(assetLoader?: AssetLoader): AssetReadinessSummary {
  let loadedGlbCount = 0;
  let glbTargetCount = 0;
  for (const slot of CITYSCAPE_ASSET_SLOTS) {
    if (slot.glbTarget) {
      glbTargetCount++;
      if (assetLoader?.hasLoaded(slot.id)) {
        loadedGlbCount++;
      }
    }
  }
  return {
    loadedGlbCount,
    glbTargetCount,
    totalSlotCount: CITYSCAPE_ASSET_SLOTS.length,
  };
}
