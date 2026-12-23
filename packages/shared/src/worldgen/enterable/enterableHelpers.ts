import { paddedObbOverlap, type OBB2D } from '../../geometry.js';
export { paddedObbOverlap };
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

export const STAIR_RAIL_T = 0.24;

export interface CirculationBoxLocal {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  cx: number;
  cz: number;
  w: number;
  d: number;
}

export interface CoreCirculationLayout {
  elevator?: {
    outer: CirculationBoxLocal;
    clear: CirculationBoxLocal;
    doorSide: 'N' | 'S';
    doorWidth: number;
  };
  stairs?: {
    bay: CirculationBoxLocal;
    walkCenterU: number;
    walkCenterV: number;
    walkWidth: number;
    runLength: number;
    climbDirV: 1 | -1;
    blockedUpper?: CirculationBoxLocal;
  };
  /** Auxiliary support/riser box behind elevator on 0F (underneath the 1F blocked upper stair). */
  utilityCore?: CirculationBoxLocal;
  /** Open foyer strip replacing the stair bay on high express floors where stairs don't reach. */
  highFloorFoyer?: CirculationBoxLocal;
}

function makeBox(u0: number, u1: number, v0: number, v1: number): CirculationBoxLocal {
  const ru0 = round2(u0);
  const ru1 = round2(u1);
  const rv0 = round2(v0);
  const rv1 = round2(v1);
  return {
    u0: ru0,
    u1: ru1,
    v0: rv0,
    v1: rv1,
    cx: round2((ru0 + ru1) * 0.5),
    cz: round2((rv0 + rv1) * 0.5),
    w: round2(ru1 - ru0),
    d: round2(rv1 - rv0),
  };
}

/**
 * Computes deterministic non-overlapping local geometry inside the building's central
 * circulation core for the physical Elevator Shaft, Open Grand Stairwell (G/F <-> 1F),
 * and Sealed 1F -> 2F Upper Continuation Barricade.
 */
export function computeCirculationLayout(
  core: CoreLocalPlacement,
  hasElevator: boolean,
  hasStairs: boolean,
  hasBlockedUpperAbove1F: boolean
): CoreCirculationLayout {
  const cU0 = round2(core.u - core.w * 0.5);
  const cU1 = round2(core.u + core.w * 0.5);
  const cV0 = round2(core.v - core.d * 0.5);
  const cV1 = round2(core.v + core.d * 0.5);
  const gap = 0.14;

  // Climb from stairSide toward expressSide so stepping off 1F lands beside the elevator lobby
  const climbDirV: 1 | -1 = core.stairSide === 'N' ? 1 : -1;

  if (hasElevator && hasStairs) {
    const elevOuterW = round2(Math.min(5.1, Math.max(4.65, core.w * 0.48)));
    const elevOuterD = round2(Math.min(5.4, Math.max(4.5, core.d * 0.6)));
    const elevU0 = cU0;
    const elevU1 = round2(cU0 + elevOuterW);
    const elevV0 = core.expressSide === 'S' ? round2(cV1 - elevOuterD) : cV0;
    const elevV1 = core.expressSide === 'S' ? cV1 : round2(cV0 + elevOuterD);

    const elevOuter = makeBox(elevU0, elevU1, elevV0, elevV1);
    const elevClear = makeBox(
      elevU0 + WALL_T,
      elevU1 - WALL_T,
      elevV0 + WALL_T,
      elevV1 - WALL_T
    );
    const doorWidth = round2(Math.min(3.45, Math.max(3.25, elevClear.w - 0.06)));

    const stairU0 = round2(elevU1 + gap);
    const stairU1 = cU1;
    const stairBay = makeBox(stairU0, stairU1, cV0, cV1);
    const walkWidth = round2(Math.min(3.4, Math.max(2.95, stairBay.w - STAIR_RAIL_T * 2 - 0.06)));
    const runLength = round2(Math.min(6.6, Math.max(5.4, core.d - 1.1)));

    // Space behind the elevator shaft inside [elevU0..elevU1] hosts the blocked 1F->2F continuation
    const backV0 = core.expressSide === 'S' ? cV0 : round2(elevV1 + gap);
    const backV1 = core.expressSide === 'S' ? round2(elevV0 - gap) : cV1;
    const backSpan = round2(backV1 - backV0);
    const backBox = backSpan >= 1.55 ? makeBox(elevU0 + 0.12, elevU1 - 0.12, backV0 + 0.08, backV1 - 0.08) : undefined;

    return {
      elevator: {
        outer: elevOuter,
        clear: elevClear,
        doorSide: core.expressSide,
        doorWidth,
      },
      stairs: {
        bay: stairBay,
        walkCenterU: stairBay.cx,
        walkCenterV: stairBay.cz,
        walkWidth,
        runLength,
        climbDirV,
        ...(hasBlockedUpperAbove1F && backBox ? { blockedUpper: backBox } : {}),
      },
      ...(backBox ? { utilityCore: backBox } : {}),
      highFloorFoyer: makeBox(elevU1, cU1, cV0, cV1),
    };
  }

  if (hasStairs) {
    const blockedStripW = hasBlockedUpperAbove1F && core.w >= 6.8 ? round2(Math.min(2.5, core.w * 0.34)) : 0;
    const stairU0 = blockedStripW > 0 ? round2(cU0 + blockedStripW + gap) : cU0;
    const stairU1 = cU1;
    const stairBay = makeBox(stairU0, stairU1, cV0, cV1);
    const walkWidth = round2(Math.min(3.6, Math.max(2.8, stairBay.w - STAIR_RAIL_T * 2 - 0.12)));
    const runLength = round2(Math.min(6.6, Math.max(5.4, core.d - 1.1)));
    const blockedBox =
      blockedStripW > 0
        ? makeBox(cU0 + 0.12, cU0 + blockedStripW - 0.1, cV0 + 0.6, cV1 - 0.6)
        : undefined;

    return {
      stairs: {
        bay: stairBay,
        walkCenterU: stairBay.cx,
        walkCenterV: stairBay.cz,
        walkWidth,
        runLength,
        climbDirV,
        ...(blockedBox ? { blockedUpper: blockedBox } : {}),
      },
      ...(blockedBox ? { utilityCore: blockedBox } : {}),
    };
  }

  // Elevator only
  const elevOuterW = round2(Math.min(5.4, Math.max(4.7, core.w)));
  const elevOuterD = round2(Math.min(5.6, Math.max(4.5, core.d)));
  const elevU0 = round2(core.u - elevOuterW * 0.5);
  const elevU1 = round2(core.u + elevOuterW * 0.5);
  const elevV0 = round2(core.v - elevOuterD * 0.5);
  const elevV1 = round2(core.v + elevOuterD * 0.5);
  const elevOuter = makeBox(elevU0, elevU1, elevV0, elevV1);
  const elevClear = makeBox(elevU0 + WALL_T, elevU1 - WALL_T, elevV0 + WALL_T, elevV1 - WALL_T);

  return {
    elevator: {
      outer: elevOuter,
      clear: elevClear,
      doorSide: core.expressSide,
      doorWidth: round2(Math.min(3.5, Math.max(3.25, elevClear.w - 0.06))),
    },
  };
}
