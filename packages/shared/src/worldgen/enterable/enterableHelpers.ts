import { obbsStrictOverlap, type OBB2D } from '../../geometry.js';
import {
  STORY_HEIGHT_M,
  type CardinalSide,
  type CityBlock,
  type DoorKind,
  type EnterableBuilding,
  type EnterableBuildingRole,
  type EnterableTransitShaft,
  type MapColliderBlock,
  type MapDoor,
  type Skybridge,
  type Vec2,
} from '../../mapSchema.js';
import type { CoreLocalPlacement, FloorLocalRect } from '../floorVariants.js';
import { round2 } from '../primitives.js';
import type { CoverTemplate, LocalFrame } from '../population/placement.js';

export const CEILING_H = STORY_HEIGHT_M;
export const WALL_T = 0.62;
export const HALF_WALL = WALL_T * 0.5;
export const CORNER_GAP = 0.025;
export const DOOR_JAMB_GAP = 0.025;
export const DOOR_DEPTH = 0.36;
export const DOOR_HEIGHT = 3.25;
export const BLAST_DOOR_W = 3.2;
export const INTERIOR_DOOR_W = 3.2;
export const CARGO_DOOR_W = 4.6;
export const CORE_PORTAL_W = 3.6;
export const SKYBRIDGE_CLEAR_W = 3.8;
export const SKYBRIDGE_PARAPET_T = 0.52;

export const INDOOR_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.6, depth: 1.2, visualHeight: 2.05 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.2, depth: 1.1, visualHeight: 1.95 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.8, depth: 1.05, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.2, depth: 1.0, visualHeight: 1.05 },
];

export const ATRIUM_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 4.2, depth: 1.3, visualHeight: 1.15 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.4, depth: 2.4, visualHeight: 2.2 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.2, depth: 1.2, visualHeight: 1.1 },
];

export const WAREHOUSE_INDOOR_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 5.2, depth: 2.2, visualHeight: 2.35 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.4, depth: 1.8, visualHeight: 2.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.2, visualHeight: 1.15 },
];

export interface PrimaryTowerBounds {
  wing: MapColliderBlock;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  width: number;
  depth: number;
  centerU: number;
  centerV: number;
  worldFrame: LocalFrame;
  topY: number;
}

export interface WingClusterCandidate {
  idKey: string;
  cityBlock: CityBlock;
  role: EnterableBuildingRole;
  wings: MapColliderBlock[];
  frame: LocalFrame;
  width: number;
  depth: number;
  area: number;
  meshId: string;
  displacedCoverIds: Set<string>;
  primaryTower: PrimaryTowerBounds | null;
  coreInBase: CoreLocalPlacement | null;
  score: number;
}

export interface WallOpening {
  center: number;
  width: number;
  hasDoor: boolean;
  doorKind: DoorKind;
  isExterior: boolean;
  initiallyOpen: boolean;
  slideDir: 1 | -1;
}

export interface ExteriorEntranceSpec {
  side: CardinalSide;
  offsetAlong: number;
  width: number;
  kind: DoorKind;
}

export interface SharedPartitionEdge {
  key: string;
  rectA: FloorLocalRect;
  rectB: FloorLocalRect;
  axis: 'H' | 'V';
  coord: number;
  s0: number;
  s1: number;
  open: boolean;
  hasDoorLeaf: boolean;
  doorWidth: number;
}

export interface HighSkybridgePairing {
  candAIdx: number;
  candBIdx: number;
  sharedFloor: number;
  sideA: CardinalSide;
  offsetA: number;
  facePtA: Vec2;
  sideB: CardinalSide;
  offsetB: number;
  facePtB: Vec2;
  nx: number;
  nz: number;
  span: number;
  endInset: number;
  rotationY: number;
}

export interface CarveEnterableResult {
  enterableBuildings: EnterableBuilding[];
  doors: MapDoor[];
  transits: EnterableTransitShaft[];
  walkableSkybridges: Skybridge[];
  lootSpawns: Array<{ x: number; z: number; tier: 1 | 2 | 3; floor?: number }>;
}

export interface FrameFace {
  side: CardinalSide;
  cx: number;
  cz: number;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  span: number;
}

export function paddedObbOverlap(a: OBB2D, b: OBB2D, pad: number): boolean {
  return obbsStrictOverlap(
    { ...a, halfW: a.halfW + pad * 0.5, halfD: a.halfD + pad * 0.5 },
    { ...b, halfW: b.halfW + pad * 0.5, halfD: b.halfD + pad * 0.5 },
    1e-3
  );
}

/** Extracts the 4 cardinal faces of a LocalFrame footprint (local +U = (cos, -sin), +V = (sin, cos)). */
export function getLocalFrameFaces(frame: LocalFrame, width: number, depth: number): FrameFace[] {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const ux = frame.cos;
  const uz = -frame.sin;
  const vx = frame.sin;
  const vz = frame.cos;
  return [
    { side: 'N', cx: frame.cx - vx * hd, cz: frame.cz - vz * hd, nx: -vx, nz: -vz, tx: ux, tz: uz, span: width },
    { side: 'S', cx: frame.cx + vx * hd, cz: frame.cz + vz * hd, nx: vx, nz: vz, tx: ux, tz: uz, span: width },
    { side: 'W', cx: frame.cx - ux * hw, cz: frame.cz - uz * hw, nx: -ux, nz: -uz, tx: vx, tz: vz, span: depth },
    { side: 'E', cx: frame.cx + ux * hw, cz: frame.cz + uz * hw, nx: ux, nz: uz, tx: vx, tz: vz, span: depth },
  ];
}

export function computeCoreChamberMetrics(
  core: Pick<CoreLocalPlacement, 'w' | 'd'>,
  dualShaftCore: boolean
): { chamberClearW: number; chamberClearD: number; chamberOffsetV: number } {
  const cHD = core.d * 0.5;
  return {
    chamberClearW: round2(core.w - WALL_T * 2),
    chamberClearD: dualShaftCore ? round2(cHD - WALL_T - HALF_WALL) : round2(core.d - WALL_T * 2),
    chamberOffsetV: dualShaftCore ? round2((HALF_WALL + (cHD - WALL_T)) * 0.5) : 0,
  };
}
