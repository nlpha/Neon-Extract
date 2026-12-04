export type CoverType = 'FULL_WALL' | 'MID_COVER' | 'LOW_COVER' | 'DECOR_ONLY';

/** Locked to axis-aligned rotations in v1.0 to keep AABB overlap & nav-grid rasterization exact. */
export type AxisRotationY = 0 | 1.5707963267948966; // 0 or Math.PI / 2

export interface MapColliderBlock {
  id: string;
  meshId: string; // InstancedMesh key (e.g., "brutalist_tower_a")
  x: number; // Center X on y=0 plane
  z: number; // Center Z on y=0 plane
  width: number; // X extent (before rotation)
  depth: number; // Z extent (before rotation)
  visualHeight: number; // >= 3.0m FULL_WALL; 1.5-2.8m MID_COVER; 0.85-1.35m LOW_COVER
  rotationY: AxisRotationY; // Axis-aligned in v1.0
  coverType: CoverType; // FULL_WALL blocks FOV+bullets+cutaway; MID_COVER blocks FOV+bullets; LOW_COVER blocks bullets only
}

export interface MapZone {
  id: string;
  type: 'SPAWN_AIRLOCK' | 'EXTRACTION_PAD' | 'RD_VAULT';
  x: number;
  z: number;
  radius: number;
}

/**
 * Coordinate convention (Locked v1.5):
 * The playable ground plane y=0 is centered at (0, 0),
 * spanning x in [-bounds.width / 2, +bounds.width / 2]
 * and z in [-bounds.depth / 2, +bounds.depth / 2].
 */
export interface MapDefinition {
  id: string;
  version: number;
  bounds: { width: number; depth: number }; // 160m x 160m full; 100m x 100m Phase 1
  navGridCellSize: number; // 1.0m or 2.0m; server rasterizes blocks -> A* & LOS grid
  blocks: MapColliderBlock[];
  zones: MapZone[];
  lootSpawns: Array<{ x: number; z: number; tier: 1 | 2 | 3 }>;
}

/**
 * Required startup validator in packages/shared/src/validateMap.ts:
 * 1. All blocks, zones, and lootSpawns lie inside bounds.
 * 2. No overlapping FULL_WALL colliders (AABB check).
 * 3. Every SPAWN_AIRLOCK has a walkable nav-grid path to every EXTRACTION_PAD (min 2.0m clearance).
 */
export interface MapValidationResult {
  valid: boolean;
  errors: string[];
}
