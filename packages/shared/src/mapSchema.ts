export interface Vec2 {
  x: number;
  z: number;
}

export type CoverType = 'FULL_WALL' | 'MID_COVER' | 'LOW_COVER' | 'LOW_OBSTACLE' | 'DECOR_ONLY';

export const OUTER_LAYER_MAP_SIZE_M = 800;

export type CorpTheme = 'KUROGANE' | 'VANGUARD' | 'AEGIS';
export const CORP_THEMES: readonly CorpTheme[] = ['KUROGANE', 'VANGUARD', 'AEGIS'];

export const CORP_ACCENT_HEX: Record<CorpTheme, string> = {
  KUROGANE: '#22d3ee',
  VANGUARD: '#f97316',
  AEGIS: '#eab308',
};

export const CORP_ACCENT_INT: Record<CorpTheme, number> = {
  KUROGANE: 0x22d3ee,
  VANGUARD: 0xf97316,
  AEGIS: 0xeab308,
};

export type MapOrientationDeg = 0 | 90 | 180 | 270;
export const MAP_ORIENTATIONS: readonly MapOrientationDeg[] = [0, 90, 180, 270];

export type BlockArchetype = 'STREET' | 'COMPOUND';
export type DistrictStyle = 'DOWNTOWN' | 'RESIDENTIAL' | 'INDUSTRIAL';
export type StreetBlockLayout =
  | 'TOWER_BLOCK'
  | 'ALLEY_BLOCK'
  | 'WAREHOUSE_YARD'
  | 'AUTO_FILL';
export type TowerBlockVariant =
  | 'STEPPED_TOWER'
  | 'CENTER_TOWER'
  | 'TWIN_TOWERS'
  | 'PARALLEL_TOWERS'
  | 'TOWER_GRID';
export type AlleyBlockVariant = 'STRAIGHT_ALLEY' | 'CROSS_ALLEY' | 'Z_ALLEY';
export type WarehouseYardVariant =
  | 'SINGLE_WAREHOUSE'
  | 'DUAL_WAREHOUSE'
  | 'CORNER_WAREHOUSE';
export type CompoundLayoutVariant =
  | 'TWIN_TOWER_PLAZA'
  | 'HQ_GRID'
  | 'MAIN_TOWER'
  | 'OFFICE_GRID'
  | 'FACTORY_YARD'
  | 'CENTER_HQ'
  | 'TWIN_WINGS'
  | 'CARGO_DEPOT';
export type BlockLayoutVariant =
  | TowerBlockVariant
  | AlleyBlockVariant
  | WarehouseYardVariant
  | CompoundLayoutVariant;
export type SkeletonStyle = 'CROSS_ROAD' | 'T_ROAD';
export const SKELETON_STYLES: readonly SkeletonStyle[] = [
  'CROSS_ROAD',
  'T_ROAD',
];
export type ArteryKind = 'HIGHWAY' | 'FREIGHT_RAIL';
export type CrossingKind = 'INTERSECTION' | 'GRADE_CROSSING';
export type BorderKind =
  | 'CITY_WALL'
  | 'RUBBLE_WALL'
  | 'TRUCK_WRECK_WALL'
  | 'SECURITY_WALL';

export type CityUtilityKind =
  | 'FAN_PIT'
  | 'TURBINE_PIT'
  | 'FURNACE_PIT'
  | 'SINKHOLE_PIT'
  | 'PIPE_STATION'
  | 'POWER_YARD'
  | 'CRANE_YARD'
  | 'WATER_BASIN';

export type CompoundEntryKind = 'GATE' | 'BREACH';
export type CompoundTier = 'STANDARD' | 'LARGE' | 'GIANT';
export type ObjectiveAnchorKind = 'COMPOUND_CORE' | 'UTILITY_HUB' | 'CHECKPOINT' | 'TRANSIT';

/** Locked to axis-aligned rotations for legacy FULL_WALL blocks. */
export type AxisRotationY = 0 | 1.5707963267948966; // 0 or Math.PI / 2

export const OCTANT_ROTATIONS = [
  0,
  0.7853981633974483,
  1.5707963267948966,
  2.356194490192345,
  3.141592653589793,
  3.9269908169872414,
  4.71238898038469,
  5.497787143782138,
] as const;

export type OctantRotationY = (typeof OCTANT_ROTATIONS)[number];

const TWO_PI = Math.PI * 2;

function normalizePositiveAngle(rad: number): number {
  if (!Number.isFinite(rad)) return Number.NaN;
  const mod = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.abs(mod - TWO_PI) < 1e-4 ? 0 : mod;
}

/** True if rotation matches 0 or Math.PI / 2 (strict legacy FULL_WALL axis alignment). */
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

export interface MapArtery {
  id: string;
  kind: ArteryKind;
  width: number;
  elevationY: number; // 0 for open at-grade ruined highways & railbeds
  points: Vec2[];
}

export interface ArteryCrossing {
  id: string;
  arteryId: string;
  kind: CrossingKind;
  x: number;
  z: number;
  width: number; // Clear debris-free crossing width
  length: number; // Span across artery
  rotationY: number;
}

export interface CompoundGate {
  id: string;
  kind: CompoundEntryKind; // Intact GATE or blown-out rubble BREACH
  x: number;
  z: number;
  width: number;
  normalX: number;
  normalZ: number;
}

export interface BoulevardCorridor {
  id: string;
  a: Vec2;
  b: Vec2;
  width: number;
}

export type LocalRoadKind = 'COLLECTOR' | 'LOCAL_STREET' | 'PEDESTRIAN_ALLEY';

export interface LocalRoadSegment {
  id: string;
  kind: LocalRoadKind;
  a: Vec2;
  b: Vec2;
  width: number;
}

export interface CityBlock {
  id: string;
  archetype: BlockArchetype;
  polygon: Vec2[];
  centroid: Vec2;
  area: number;
  neighborhood?: DistrictStyle;
  blockLayout?: StreetBlockLayout;
  blockLayoutVariant?: BlockLayoutVariant;
  corpTheme?: CorpTheme;
  compoundTier?: CompoundTier;
  gates?: CompoundGate[];
}

export interface CityUtilitySite {
  id: string;
  kind: CityUtilityKind;
  x: number;
  z: number;
  radius: number; // Outer reserved clearing radius
  pitRadius: number; // Impassable y<0 shaft/chasm radius (0 for walkable utility yards)
  depthY: number; // Visual depth below y=0 (negative for pits, 0 for at-grade yards)
  bladeCount?: number; // Turbine blades for FAN_PIT / TURBINE_PIT
  polygon?: Vec2[]; // Reserved open parcel polygon
}

export interface OverheadPipeRun {
  id: string;
  kind: 'STEAM_PIPE' | 'COOLANT_PIPE' | 'POWER_BRIDGE';
  elevationY: number; // > 4.0m visual-only overhead infrastructure (zero y=0 collision)
  width: number;
  points: Vec2[];
}

export interface CivicPlaza {
  id: string;
  x: number;
  z: number;
  radius: number;
  polygon: Vec2[];
}

export interface Skybridge {
  id: string;
  fromBuildingId: string;
  toBuildingId: string;
  x: number;
  z: number;
  length: number;
  width: number;
  thickness: number;
  elevationY: number; // > 4.0m tower-to-tower skybridge (visual-only or walkable high-altitude floor link)
  rotationY: number;
  walkable?: boolean;
  floor?: number;
  doorIds?: string[];
}

export interface EvacCheckpoint {
  id: string;
  x: number;
  z: number;
  width: number;
  length: number;
  rotationY: number;
  edge: CardinalSide;
}

export interface ObjectiveAnchor {
  id: string;
  kind: ObjectiveAnchorKind;
  x: number;
  z: number;
  radius: number;
  blockId?: string;
}

export interface MapLayoutMetadata {
  seed: string;
  corpTheme: CorpTheme;
  orientationDeg: MapOrientationDeg;
  skeletonStyle: SkeletonStyle;
  bulkheadEdge: CardinalSide | null;
  boundaries: Record<CardinalSide, BorderKind>;
  arteries: MapArtery[];
  boulevards?: BoulevardCorridor[];
  localRoads?: LocalRoadSegment[];
  crossings: ArteryCrossing[];
  cityBlocks: CityBlock[];
  plazas: CivicPlaza[];
  cityUtilities: CityUtilitySite[];
  overheadPipes: OverheadPipeRun[];
  skybridges: Skybridge[];
  evacCheckpoint?: EvacCheckpoint;
  objectiveAnchors: ObjectiveAnchor[];
}

export interface MapColliderBlock {
  id: string;
  meshId: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  visualHeight: number;
  rotationY: number;
  coverType: CoverType;
  floor?: number; // Default 0 (G/F); > 0 for upper-floor walls, cores, skybridges & indoor props
}

export interface MapZone {
  id: string;
  type: 'SPAWN_AIRLOCK' | 'EXTRACTION_PAD' | 'RD_VAULT';
  x: number;
  z: number;
  radius: number;
}

export const STORY_HEIGHT_M = 3.8;

export function floorToElevationY(floor: number): number {
  return Math.round(floor * STORY_HEIGHT_M * 100) / 100;
}

export function formatFloorLabel(floor: number): string {
  return floor === 0 ? 'G/F' : `${floor}F`;
}

export type DoorKind = 'BLAST_DOOR' | 'CARGO_DOOR' | 'INTERIOR_DOOR';
export type DoorLockKind = 'NONE' | 'HACKABLE';
export type EnterableBuildingRole = 'COMPOUND_HQ' | 'WAREHOUSE' | 'CIVIC_PODIUM';
export type EnterableTransitKind = 'ELEVATOR' | 'STAIRS';
export type EnterableRoomKind =
  | 'LOBBY'
  | 'ATRIUM'
  | 'CORRIDOR'
  | 'CORE_RING'
  | 'OFFICE'
  | 'SERVER_BAY'
  | 'SECURITY'
  | 'STORAGE'
  | 'CARGO_HALL'
  | 'VAULT_HALL'
  | 'LAB'
  | 'ELEVATOR_CAB'
  | 'STAIR_LANDING';

export interface MapDoor {
  id: string;
  buildingId: string;
  floor: number;
  kind: DoorKind;
  lockKind: DoorLockKind;
  x: number;
  z: number;
  width: number;
  depth: number;
  visualHeight: number;
  rotationY: number;
  slideDir: 1 | -1;
  isExterior: boolean;
  initiallyOpen: boolean;
}

export interface EnterableUpperWing {
  id: string;
  meshId: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  baseY: number;
  topY: number;
  rotationY: number;
}

export interface EnterableRoom {
  id: string;
  kind: EnterableRoomKind;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
}

export interface EnterableFloorPlan {
  floor: number;
  elevationY: number;
  ceilingHeight: number;
  variant?: string;
  x?: number; // Defaults to parent EnterableBuilding.x when omitted
  z?: number;
  width?: number;
  depth?: number;
  rotationY?: number;
  rooms: EnterableRoom[];
}

export interface EnterableTransitShaft {
  id: string;
  buildingId: string;
  kind: EnterableTransitKind;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
  doorSide: CardinalSide;
  floors: number[]; // Sorted ascending floors connected by this physical cab / stairwell
}

export interface EnterableCore {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  visualHeight: number;
  rotationY: number;
  expressDoorSide: CardinalSide;
  stairDoorSide?: CardinalSide;
  floors?: number[];
}

export interface EnterableBuilding {
  id: string;
  cityBlockId: string;
  role: EnterableBuildingRole;
  meshId: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  ceilingHeight: number;
  rotationY: number;
  core?: EnterableCore;
  transits?: EnterableTransitShaft[];
  floors: EnterableFloorPlan[];
  upperWings: EnterableUpperWing[];
  wallBlockIds: string[];
  doorIds: string[];
}

export interface MapDefinition {
  id: string;
  version: number;
  bounds: { width: number; depth: number };
  navGridCellSize: number;
  layout?: MapLayoutMetadata;
  districts?: MapDistrict[];
  reservedMegaBuildings?: ReservedBuildingPad[];
  enterableBuildings?: EnterableBuilding[];
  doors?: MapDoor[];
  transits?: EnterableTransitShaft[];
  blocks: MapColliderBlock[];
  zones: MapZone[];
  lootSpawns: Array<{ x: number; z: number; tier: 1 | 2 | 3; floor?: number }>;
}

export function doorToColliderBlock(door: MapDoor): MapColliderBlock {
  return {
    id: door.id,
    meshId: 'interactive_door',
    x: door.x,
    z: door.z,
    width: door.width,
    depth: door.depth,
    visualHeight: door.visualHeight,
    rotationY: door.rotationY,
    coverType: 'FULL_WALL',
    floor: door.floor,
  };
}

export function encodeDoorBits(openStates: readonly boolean[]): number[] {
  const words = Math.ceil(openStates.length / 32);
  const out = new Array<number>(words).fill(0);
  for (let i = 0; i < openStates.length; i++) {
    if (openStates[i]) {
      out[i >>> 5] = (out[i >>> 5] | (1 << (i & 31))) >>> 0;
    }
  }
  return out;
}

export function decodeDoorBits(
  bits: readonly number[] | undefined,
  doors: readonly MapDoor[]
): boolean[] {
  if (!bits) {
    return doors.map((d) => d.initiallyOpen);
  }
  return doors.map((d, i) => {
    const word = bits[i >>> 5];
    if (word === undefined) return d.initiallyOpen;
    return ((word >>> (i & 31)) & 1) === 1;
  });
}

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

export interface MapValidationResult {
  valid: boolean;
  errors: string[];
}
