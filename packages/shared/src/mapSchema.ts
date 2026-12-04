export type CoverType = 'FULL_WALL' | 'MID_COVER' | 'LOW_COVER' | 'DECOR_ONLY';

/** Locked to axis-aligned rotations for FULL_WALL to keep structural walls orthogonal. */
export type AxisRotationY = 0 | 1.5707963267948966; // 0 or Math.PI / 2

/** 8-direction octant rotations (k * Math.PI / 4, k = 0..7) for cover and decor. */
export type OctantRotationY =
  | 0
  | 0.7853981633974483
  | 1.5707963267948966
  | 2.356194490192345
  | 3.141592653589793
  | 3.9269908169872414
  | 4.71238898038469
  | 5.497787143782138;

export const OCTANT_ROTATIONS: readonly OctantRotationY[] = [
  0,
  0.7853981633974483,
  1.5707963267948966,
  2.356194490192345,
  3.141592653589793,
  3.9269908169872414,
  4.71238898038469,
  5.497787143782138,
];

const TWO_PI = Math.PI * 2;

function normalizePositiveAngle(rad: number): number {
  if (!Number.isFinite(rad)) return Number.NaN;
  const mod = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.abs(mod - TWO_PI) < 1e-4 ? 0 : mod;
}

/** True if rotation matches 0 or Math.PI / 2 (strict FULL_WALL axis alignment). */
export function isAxisAlignedRotation(rad: number): boolean {
  const norm = normalizePositiveAngle(rad);
  if (!Number.isFinite(norm)) return false;
  return Math.abs(norm) < 1e-4 || Math.abs(norm - Math.PI / 2) < 1e-4;
}

/** True if rotation matches one of the 8 octant directions k * Math.PI / 4. */
export function isOctantRotation(rad: number): boolean {
  const norm = normalizePositiveAngle(rad);
  if (!Number.isFinite(norm)) return false;
  const step = Math.PI / 4;
  const k = Math.round(norm / step) % 8;
  return Math.abs(norm - k * step) < 1e-4;
}

/** Snaps any angle (rad) to the nearest 8-direction octant rotation. */
export function snapToOctantRotation(rad: number): OctantRotationY {
  const norm = normalizePositiveAngle(rad);
  if (!Number.isFinite(norm)) return 0;
  const idx = Math.round(norm / (Math.PI / 4)) % 8;
  return OCTANT_ROTATIONS[idx < 0 ? idx + 8 : idx];
}

export type CardinalSide = 'N' | 'S' | 'E' | 'W';

export interface MapDistrict {
  id: string;
  name: string;
  dangerTier: 1 | 2 | 3 | 4;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  lootTierWeights: { tier1: number; tier2: number; tier3: number; tier4: number };
}

export interface ReservedBuildingPad {
  buildingId: string;
  districtId: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  entrySides: CardinalSide[];
  stories?: number;
  visualHeight?: number;
}

export interface MapColliderBlock {
  id: string;
  meshId: string; // InstancedMesh key (e.g., "brutalist_tower_a")
  x: number; // Center X on y=0 plane
  z: number; // Center Z on y=0 plane
  width: number; // X extent (before rotation)
  depth: number; // Z extent (before rotation)
  visualHeight: number; // >= 3.0m FULL_WALL; 1.5-2.8m MID_COVER; 0.85-1.35m LOW_COVER
  rotationY: OctantRotationY; // FULL_WALL restricted to 0 | Math.PI / 2; cover/decor support 8 octants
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
  bounds: { width: number; depth: number }; // 200m x 200m current; 400m x 400m Phase 4B
  navGridCellSize: number; // 1.0m or 2.0m; server rasterizes blocks -> A* & LOS grid
  districts?: MapDistrict[];
  reservedMegaBuildings?: ReservedBuildingPad[];
  blocks: MapColliderBlock[];
  zones: MapZone[];
  lootSpawns: Array<{ x: number; z: number; tier: 1 | 2 | 3 }>;
}

/**
 * Resolves the most specific (smallest-area) district containing (x, z),
 * tie-breaking by highest dangerTier.
 */
export function findDistrictAt(map: MapDefinition, x: number, z: number): MapDistrict | null {
  if (!map.districts || map.districts.length === 0) return null;
  let best: MapDistrict | null = null;
  let bestArea = Infinity;
  for (const d of map.districts) {
    const { minX, maxX, minZ, maxZ } = d.bounds;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      const area = Math.max(0, maxX - minX) * Math.max(0, maxZ - minZ);
      if (
        area < bestArea - 1e-6 ||
        (Math.abs(area - bestArea) <= 1e-6 && (!best || d.dangerTier > best.dangerTier))
      ) {
        best = d;
        bestArea = area;
      }
    }
  }
  return best;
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
