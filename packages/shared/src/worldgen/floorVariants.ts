import type {
  CardinalSide,
  EnterableBuildingRole,
  EnterableRoomKind,
} from '../mapSchema.js';
import { clamp, pick, randRange, round2, type Rng } from './primitives.js';

export const FLOOR_CORRIDOR_W = 4.2;
export const FLOOR_MIN_ROOM_SPAN = 7.8;

export interface FloorLocalRect {
  id: number;
  kind: EnterableRoomKind;
  isCorridor: boolean;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export interface CoreLocalPlacement {
  u: number; // Center U in floor-local frame
  v: number; // Center V in floor-local frame
  w: number; // Outer width along U
  d: number; // Outer depth along V
  expressSide: 'N' | 'S';
  stairSide: 'N' | 'S';
}

export interface SkybridgePortalSlot {
  side: CardinalSide;
  offsetAlong: number; // U coordinate for N/S, V coordinate for W/E in floor-local frame
  width: number;
}

export interface FloorVariantContext {
  floor: number;
  width: number;
  depth: number;
  role: EnterableBuildingRole;
  core: CoreLocalPlacement | null;
  primaryEntrySide?: CardinalSide;
  skybridgePortals?: readonly SkybridgePortalSlot[];
  rng: Rng;
}

export interface FloorVariantPlan {
  variantId: string;
  rects: FloorLocalRect[];
  preferredDoorSlots: Record<CardinalSide, number[]>;
}

export type FloorVariantBuilder = (ctx: FloorVariantContext) => FloorVariantPlan;

/**
 * Recursive BSP room splitter shared across floor variants for subdividing room quadrants
 * while guaranteeing >= 7.8m room spans for 2.0m-clearance navigation around indoor cover.
 */
export function subdivideRoomSectorBSP(
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  rng: Rng,
  nextId: () => number,
  kindPool: readonly EnterableRoomKind[],
  out: FloorLocalRect[],
  maxDepth = 2,
  depth = 0
): void {
  const spanU = u1 - u0;
  const spanV = v1 - v0;
  if (spanU < 3.2 || spanV < 3.2) return;

  const canSplitU = spanU >= FLOOR_MIN_ROOM_SPAN * 2 + 1.4 && spanU >= 17.2;
  const canSplitV = spanV >= FLOOR_MIN_ROOM_SPAN * 2 + 1.4 && spanV >= 17.2;

  if (depth < maxDepth && (canSplitU || canSplitV)) {
    const splitAlongU =
      canSplitU && canSplitV
        ? spanU > spanV * 1.15
          ? true
          : spanV > spanU * 1.15
            ? false
            : rng() < 0.5
        : canSplitU;

    if (splitAlongU) {
      const lo = u0 + FLOOR_MIN_ROOM_SPAN + 0.3;
      const hi = u1 - FLOOR_MIN_ROOM_SPAN - 0.3;
      if (hi > lo) {
        const cut = round2(lo + (hi - lo) * randRange(rng, 0.36, 0.64));
        subdivideRoomSectorBSP(u0, cut, v0, v1, rng, nextId, kindPool, out, maxDepth, depth + 1);
        subdivideRoomSectorBSP(cut, u1, v0, v1, rng, nextId, kindPool, out, maxDepth, depth + 1);
        return;
      }
    } else {
      const lo = v0 + FLOOR_MIN_ROOM_SPAN + 0.3;
      const hi = v1 - FLOOR_MIN_ROOM_SPAN - 0.3;
      if (hi > lo) {
        const cut = round2(lo + (hi - lo) * randRange(rng, 0.36, 0.64));
        subdivideRoomSectorBSP(u0, u1, v0, cut, rng, nextId, kindPool, out, maxDepth, depth + 1);
        subdivideRoomSectorBSP(u0, u1, cut, v1, rng, nextId, kindPool, out, maxDepth, depth + 1);
        return;
      }
    }
  }

  out.push({
    id: nextId(),
    kind: pick(kindPool, rng),
    isCorridor: false,
    u0: round2(u0),
    u1: round2(u1),
    v0: round2(v0),
    v1: round2(v1),
  });
}

function defaultDoorSlots(width: number, depth: number, core?: CoreLocalPlacement | null): Record<CardinalSide, number[]> {
  const cu = core ? round2(clamp(core.u, -width * 0.3, width * 0.3)) : 0;
  const cv = core ? round2(clamp(core.v, -depth * 0.3, depth * 0.3)) : 0;
  return {
    N: [cu, -round2(width * 0.27), round2(width * 0.27)],
    S: [cu, round2(width * 0.27), -round2(width * 0.27)],
    W: [cv, -round2(depth * 0.27), round2(depth * 0.27)],
    E: [cv, round2(depth * 0.27), -round2(depth * 0.27)],
  };
}

/**
 * Emits the 4 Core Ring corridor strips around an offset or centered hollow walk-in Core,
 * returning the outer ring bounding box [rU0..rU1] x [rV0..rV1].
 */
function pushCoreRing(
  core: CoreLocalPlacement,
  hw: number,
  hd: number,
  ringW: number,
  nextId: () => number,
  rects: FloorLocalRect[]
): { cU0: number; cU1: number; cV0: number; cV1: number; rU0: number; rU1: number; rV0: number; rV1: number } {
  const cU0 = round2(core.u - core.w * 0.5);
  const cU1 = round2(core.u + core.w * 0.5);
  const cV0 = round2(core.v - core.d * 0.5);
  const cV1 = round2(core.v + core.d * 0.5);

  let rU0 = round2(Math.max(-hw, cU0 - ringW));
  let rU1 = round2(Math.min(hw, cU1 + ringW));
  let rV0 = round2(Math.max(-hd, cV0 - ringW));
  let rV1 = round2(Math.min(hd, cV1 + ringW));

  // Snap to outer wall if remaining sliver is too narrow to hold a valid room (< FLOOR_MIN_ROOM_SPAN)
  if (rU0 - -hw > 0.05 && rU0 - -hw < FLOOR_MIN_ROOM_SPAN) rU0 = -hw;
  if (hw - rU1 > 0.05 && hw - rU1 < FLOOR_MIN_ROOM_SPAN) rU1 = hw;
  if (rV0 - -hd > 0.05 && rV0 - -hd < FLOOR_MIN_ROOM_SPAN) rV0 = -hd;
  if (hd - rV1 > 0.05 && hd - rV1 < FLOOR_MIN_ROOM_SPAN) rV1 = hd;

  if (cV0 - rV0 >= 2.2) {
    rects.push({ id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: rU0, u1: rU1, v0: rV0, v1: cV0 });
  }
  if (rV1 - cV1 >= 2.2) {
    rects.push({ id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: rU0, u1: rU1, v0: cV1, v1: rV1 });
  }
  if (cU0 - rU0 >= 2.2) {
    rects.push({ id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: rU0, u1: cU0, v0: cV0, v1: cV1 });
  }
  if (rU1 - cU1 >= 2.2) {
    rects.push({ id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: cU1, u1: rU1, v0: cV0, v1: cV1 });
  }

  return { cU0, cU1, cV0, cV1, rU0, rU1, rV0, rV1 };
}

/**
 * Splits a peripheral band around the Core Ring with optional radial corridor Spine and BSP rooms.
 */
function fillBandWithSpineOrRooms(
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  spineAxis: 'U' | 'V' | 'NONE',
  spineCenter: number,
  spineKind: EnterableRoomKind,
  roomKinds: readonly EnterableRoomKind[],
  rng: Rng,
  nextId: () => number,
  rects: FloorLocalRect[],
  maxBspDepth = 2
): void {
  const spanU = u1 - u0;
  const spanV = v1 - v0;
  if (spanU < 3.0 || spanV < 3.0) return;

  const hCorr = FLOOR_CORRIDOR_W * 0.5;
  if (spineAxis === 'V') {
    const s0 = round2(clamp(spineCenter - hCorr, u0, u1));
    const s1 = round2(clamp(spineCenter + hCorr, u0, u1));
    const leftW = s0 - u0;
    const rightW = u1 - s1;
    if (s1 - s0 >= 3.2 && leftW >= FLOOR_MIN_ROOM_SPAN && rightW >= FLOOR_MIN_ROOM_SPAN) {
      rects.push({ id: nextId(), kind: spineKind, isCorridor: true, u0: s0, u1: s1, v0, v1 });
      subdivideRoomSectorBSP(u0, s0, v0, v1, rng, nextId, roomKinds, rects, maxBspDepth);
      subdivideRoomSectorBSP(s1, u1, v0, v1, rng, nextId, roomKinds, rects, maxBspDepth);
      return;
    }
  } else if (spineAxis === 'H' as 'U' | 'V' | 'NONE' || spineAxis === 'U') {
    const s0 = round2(clamp(spineCenter - hCorr, v0, v1));
    const s1 = round2(clamp(spineCenter + hCorr, v0, v1));
    const topD = s0 - v0;
    const botD = v1 - s1;
    if (s1 - s0 >= 3.2 && topD >= FLOOR_MIN_ROOM_SPAN && botD >= FLOOR_MIN_ROOM_SPAN) {
      rects.push({ id: nextId(), kind: spineKind, isCorridor: true, u0, u1, v0: s0, v1: s1 });
      subdivideRoomSectorBSP(u0, u1, v0, s0, rng, nextId, roomKinds, rects, maxBspDepth);
      subdivideRoomSectorBSP(u0, u1, s1, v1, rng, nextId, roomKinds, rects, maxBspDepth);
      return;
    }
  }

  subdivideRoomSectorBSP(u0, u1, v0, v1, rng, nextId, roomKinds, rects, maxBspDepth);
}

/* ========================================================================== */
/* Variant 1: GRAND_LOBBY (0F Corporate Atrium / Reception Concourse)         */
/* ========================================================================== */
export const buildGrandLobbyVariant: FloorVariantBuilder = (ctx) => {
  const { width, depth, role, core, rng } = ctx;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: FloorLocalRect[] = [];
  const backRoomKinds: EnterableRoomKind[] =
    role === 'COMPOUND_HQ'
      ? ['SECURITY', 'SERVER_BAY', 'STORAGE']
      : ['SECURITY', 'OFFICE', 'STORAGE'];

  if (core) {
    const ring = pushCoreRing(core, hw, hd, FLOOR_CORRIDOR_W + 0.6, nextId, rects);
    const northRem = ring.rV0 - -hd;
    const southRem = hd - ring.rV1;
    const westRem = ring.rU0 - -hw;
    const eastRem = hw - ring.rU1;

    // Choose whichever side has the deepest plaza/frontage expanse (or expressSide) as the Grand Atrium Hall!
    const atriumOnSouth =
      southRem >= FLOOR_MIN_ROOM_SPAN &&
      (northRem < FLOOR_MIN_ROOM_SPAN || (core.expressSide === 'S' ? southRem >= northRem * 0.7 : southRem > northRem * 1.25));
    const atriumOnNorth = !atriumOnSouth && northRem >= FLOOR_MIN_ROOM_SPAN;

    if (atriumOnSouth) {
      // Sweeping open Corporate Reception Hall across South frontage (with at most 1 side security wing if very wide)
      if (width >= 44 && rng() < 0.55) {
        const wingW = round2(clamp(width * 0.26, 9.5, 14.0));
        const onLeft = rng() < 0.5;
        if (onLeft) {
          subdivideRoomSectorBSP(-hw, -hw + wingW, ring.rV1, hd, rng, nextId, ['SECURITY', 'STORAGE'], rects, 1);
          rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw + wingW, u1: hw, v0: ring.rV1, v1: hd });
        } else {
          rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw, u1: hw - wingW, v0: ring.rV1, v1: hd });
          subdivideRoomSectorBSP(hw - wingW, hw, ring.rV1, hd, rng, nextId, ['SECURITY', 'STORAGE'], rects, 1);
        }
      } else {
        rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw, u1: hw, v0: ring.rV1, v1: hd });
      }
      if (northRem >= FLOOR_MIN_ROOM_SPAN) {
        fillBandWithSpineOrRooms(-hw, hw, -hd, ring.rV0, 'V', core.u, 'CORRIDOR', backRoomKinds, rng, nextId, rects, 1);
      }
    } else if (atriumOnNorth) {
      if (width >= 44 && rng() < 0.55) {
        const wingW = round2(clamp(width * 0.26, 9.5, 14.0));
        const onLeft = rng() < 0.5;
        if (onLeft) {
          subdivideRoomSectorBSP(-hw, -hw + wingW, -hd, ring.rV0, rng, nextId, ['SECURITY', 'STORAGE'], rects, 1);
          rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw + wingW, u1: hw, v0: -hd, v1: ring.rV0 });
        } else {
          rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw, u1: hw - wingW, v0: -hd, v1: ring.rV0 });
          subdivideRoomSectorBSP(hw - wingW, hw, -hd, ring.rV0, rng, nextId, ['SECURITY', 'STORAGE'], rects, 1);
        }
      } else {
        rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw, u1: hw, v0: -hd, v1: ring.rV0 });
      }
      if (southRem >= FLOOR_MIN_ROOM_SPAN) {
        fillBandWithSpineOrRooms(-hw, hw, ring.rV1, hd, 'V', core.u, 'CORRIDOR', backRoomKinds, rng, nextId, rects, 1);
      }
    }

    // West & East flanks between [rV0 .. rV1]: make the wider flank an open side concourse if neither N/S was atrium
    const hasMainAtrium = atriumOnSouth || atriumOnNorth;
    if (westRem >= FLOOR_MIN_ROOM_SPAN) {
      if (!hasMainAtrium && westRem >= eastRem) {
        rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw, u1: ring.rU0, v0: ring.rV0, v1: ring.rV1 });
      } else {
        fillBandWithSpineOrRooms(-hw, ring.rU0, ring.rV0, ring.rV1, 'U', core.v, 'CORRIDOR', backRoomKinds, rng, nextId, rects, 1);
      }
    }
    if (eastRem >= FLOOR_MIN_ROOM_SPAN) {
      if (!hasMainAtrium && eastRem > westRem) {
        rects.push({ id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: ring.rU1, u1: hw, v0: ring.rV0, v1: ring.rV1 });
      } else {
        fillBandWithSpineOrRooms(ring.rU1, hw, ring.rV0, ring.rV1, 'U', core.v, 'CORRIDOR', backRoomKinds, rng, nextId, rects, 1);
      }
    }
  } else {
    // Compact coreless podium: ~55% open Atrium Hall + side reception room + back corridor & security suites (>= 5 rooms)
    const splitV = round2(depth * 0.08);
    const sideW = round2(clamp(width * 0.28, 7.8, 10.5));
    rects.push(
      { id: nextId(), kind: 'ATRIUM', isCorridor: true, u0: -hw, u1: hw - sideW, v0: -hd, v1: splitV },
      { id: nextId(), kind: 'SECURITY', isCorridor: false, u0: hw - sideW, u1: hw, v0: -hd, v1: splitV },
      { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -FLOOR_CORRIDOR_W * 0.5, u1: FLOOR_CORRIDOR_W * 0.5, v0: splitV, v1: hd },
      { id: nextId(), kind: 'SERVER_BAY', isCorridor: false, u0: -hw, u1: -FLOOR_CORRIDOR_W * 0.5, v0: splitV, v1: hd },
      { id: nextId(), kind: 'STORAGE', isCorridor: false, u0: FLOOR_CORRIDOR_W * 0.5, u1: hw, v0: splitV, v1: hd }
    );
  }

  return {
    variantId: 'GRAND_LOBBY',
    rects,
    preferredDoorSlots: defaultDoorSlots(width, depth, core),
  };
};

/* ========================================================================== */
/* Variant 2: SECURITY_LABYRINTH (Lockdown CQB Multi-Room Facility)           */
/* ========================================================================== */
export const buildSecurityLabyrinthVariant: FloorVariantBuilder = (ctx) => {
  const { width, depth, role, core, rng } = ctx;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: FloorLocalRect[] = [];
  const roomKinds: EnterableRoomKind[] =
    role === 'COMPOUND_HQ'
      ? ['SECURITY', 'SERVER_BAY', 'OFFICE', 'STORAGE']
      : ['OFFICE', 'LOBBY', 'STORAGE', 'SERVER_BAY'];

  if (core) {
    const ring = pushCoreRing(core, hw, hd, FLOOR_CORRIDOR_W, nextId, rects);
    if (ring.rV0 - -hd >= FLOOR_MIN_ROOM_SPAN) {
      fillBandWithSpineOrRooms(-hw, hw, -hd, ring.rV0, 'V', core.u, 'LOBBY', roomKinds, rng, nextId, rects, 2);
    }
    if (hd - ring.rV1 >= FLOOR_MIN_ROOM_SPAN) {
      fillBandWithSpineOrRooms(-hw, hw, ring.rV1, hd, 'V', core.u, 'LOBBY', roomKinds, rng, nextId, rects, 2);
    }
    if (ring.rU0 - -hw >= FLOOR_MIN_ROOM_SPAN) {
      fillBandWithSpineOrRooms(-hw, ring.rU0, ring.rV0, ring.rV1, 'U', core.v, 'CORRIDOR', roomKinds, rng, nextId, rects, 2);
    }
    if (hw - ring.rU1 >= FLOOR_MIN_ROOM_SPAN) {
      fillBandWithSpineOrRooms(ring.rU1, hw, ring.rV0, ring.rV1, 'U', core.v, 'CORRIDOR', roomKinds, rng, nextId, rects, 2);
    }
  } else {
    const hCorr = FLOOR_CORRIDOR_W * 0.5;
    rects.push(
      { id: nextId(), kind: 'LOBBY', isCorridor: true, u0: -hw, u1: hw, v0: -hCorr, v1: hCorr },
      { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -hCorr, u1: hCorr, v0: -hd, v1: -hCorr },
      { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -hCorr, u1: hCorr, v0: hCorr, v1: hd }
    );
    subdivideRoomSectorBSP(-hw, -hCorr, -hd, -hCorr, rng, nextId, roomKinds, rects, 2);
    subdivideRoomSectorBSP(hCorr, hw, -hd, -hCorr, rng, nextId, roomKinds, rects, 2);
    subdivideRoomSectorBSP(-hw, -hCorr, hCorr, hd, rng, nextId, roomKinds, rects, 2);
    subdivideRoomSectorBSP(hCorr, hw, hCorr, hd, rng, nextId, roomKinds, rects, 2);
  }

  return {
    variantId: 'SECURITY_LABYRINTH',
    rects,
    preferredDoorSlots: defaultDoorSlots(width, depth, core),
  };
};

/* ========================================================================== */
/* Variant 3: WAREHOUSE_CARGO (0F Cargo Bay + Dispatch & Cage Wing)           */
/* ========================================================================== */
export const buildWarehouseCargoVariant: FloorVariantBuilder = (ctx) => {
  const { width, depth, rng } = ctx;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: FloorLocalRect[] = [];
  const hCorr = FLOOR_CORRIDOR_W * 0.5;
  const roomKinds: EnterableRoomKind[] = ['STORAGE', 'OFFICE', 'SECURITY'];

  if (width >= depth) {
    const splitU = round2(width * randRange(rng, -0.02, 0.08));
    const cargoCenterU = round2((-hw + splitU) * 0.5);
    const officeCenterU = round2((splitU + hw) * 0.5);
    rects.push({ id: nextId(), kind: 'CARGO_HALL', isCorridor: true, u0: -hw, u1: splitU, v0: -hd, v1: hd });
    rects.push({ id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: splitU, u1: hw, v0: -hCorr, v1: hCorr });
    subdivideRoomSectorBSP(splitU, hw, -hd, -hCorr, rng, nextId, roomKinds, rects, 2);
    subdivideRoomSectorBSP(splitU, hw, hCorr, hd, rng, nextId, roomKinds, rects, 2);
    return {
      variantId: 'WAREHOUSE_CARGO',
      rects,
      preferredDoorSlots: {
        N: [cargoCenterU, officeCenterU, 0],
        S: [cargoCenterU, officeCenterU, 0],
        W: [0, -round2(depth * 0.25), round2(depth * 0.25)],
        E: [0, round2(depth * 0.25), -round2(depth * 0.25)],
      },
    };
  }

  const splitV = round2(depth * randRange(rng, -0.02, 0.08));
  const cargoCenterV = round2((-hd + splitV) * 0.5);
  const officeCenterV = round2((splitV + hd) * 0.5);
  rects.push({ id: nextId(), kind: 'CARGO_HALL', isCorridor: true, u0: -hw, u1: hw, v0: -hd, v1: splitV });
  rects.push({ id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -hCorr, u1: hCorr, v0: splitV, v1: hd });
  subdivideRoomSectorBSP(-hw, -hCorr, splitV, hd, rng, nextId, roomKinds, rects, 2);
  subdivideRoomSectorBSP(hCorr, hw, splitV, hd, rng, nextId, roomKinds, rects, 2);
  return {
    variantId: 'WAREHOUSE_CARGO',
    rects,
    preferredDoorSlots: {
      N: [0, -round2(width * 0.25), round2(width * 0.25)],
      S: [0, round2(width * 0.25), -round2(width * 0.25)],
      W: [cargoCenterV, officeCenterV, 0],
      E: [cargoCenterV, officeCenterV, 0],
    },
  };
};

/* ========================================================================== */
/* Variant 4: PODIUM_OPERATIONS (1F Mezzanine Operations Bullpen & Suites)    */
/* ========================================================================== */
export const buildPodiumOperationsVariant: FloorVariantBuilder = (ctx) => {
  const { width, depth, role, core, rng } = ctx;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: FloorLocalRect[] = [];
  const suiteKinds: EnterableRoomKind[] =
    role === 'COMPOUND_HQ'
      ? ['SERVER_BAY', 'SECURITY', 'LAB', 'OFFICE']
      : ['OFFICE', 'SERVER_BAY', 'STORAGE'];

  if (core) {
    const ring = pushCoreRing(core, hw, hd, FLOOR_CORRIDOR_W, nextId, rects);
    const northRem = ring.rV0 - -hd;
    const southRem = hd - ring.rV1;
    const westRem = ring.rU0 - -hw;
    const eastRem = hw - ring.rU1;

    // Give 1F one wide Operations Bullpen / Gallery room + partitioned tech suites on the other flanks
    if (westRem >= eastRem && westRem >= FLOOR_MIN_ROOM_SPAN) {
      rects.push({ id: nextId(), kind: 'OFFICE', isCorridor: false, u0: -hw, u1: ring.rU0, v0: ring.rV0, v1: ring.rV1 });
      if (eastRem >= FLOOR_MIN_ROOM_SPAN) {
        subdivideRoomSectorBSP(ring.rU1, hw, ring.rV0, ring.rV1, rng, nextId, suiteKinds, rects, 2);
      }
    } else if (eastRem >= FLOOR_MIN_ROOM_SPAN) {
      rects.push({ id: nextId(), kind: 'OFFICE', isCorridor: false, u0: ring.rU1, u1: hw, v0: ring.rV0, v1: ring.rV1 });
      if (westRem >= FLOOR_MIN_ROOM_SPAN) {
        subdivideRoomSectorBSP(-hw, ring.rU0, ring.rV0, ring.rV1, rng, nextId, suiteKinds, rects, 2);
      }
    }

    if (northRem >= FLOOR_MIN_ROOM_SPAN) {
      fillBandWithSpineOrRooms(-hw, hw, -hd, ring.rV0, 'V', core.u, 'CORRIDOR', suiteKinds, rng, nextId, rects, 2);
    }
    if (southRem >= FLOOR_MIN_ROOM_SPAN) {
      fillBandWithSpineOrRooms(-hw, hw, ring.rV1, hd, 'V', core.u, 'CORRIDOR', suiteKinds, rng, nextId, rects, 2);
    }
  } else {
    return buildSecurityLabyrinthVariant(ctx);
  }

  return {
    variantId: 'PODIUM_OPERATIONS',
    rects,
    preferredDoorSlots: defaultDoorSlots(width, depth, core),
  };
};

/* ========================================================================== */
/* Variant 5: EXECUTIVE_VAULT (High-Altitude 24F-36F Vault & Boardroom Deck)  */
/* ========================================================================== */
export const buildExecutiveVaultVariant: FloorVariantBuilder = (ctx) => {
  const { width, depth, core, skybridgePortals = [], rng } = ctx;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: FloorLocalRect[] = [];

  if (!core) return buildSecurityLabyrinthVariant(ctx);

  const ring = pushCoreRing(core, hw, hd, FLOOR_CORRIDOR_W, nextId, rects);
  const northRem = ring.rV0 - -hd;
  const southRem = hd - ring.rV1;
  const westRem = ring.rU0 - -hw;
  const eastRem = hw - ring.rU1;

  const portalOnSide = (side: CardinalSide): SkybridgePortalSlot | undefined =>
    skybridgePortals.find((p) => p.side === side);

  // Opposite side from the Express Lift gets the signature high-value VAULT_HALL / Executive Boardroom
  const vaultSide = core.expressSide === 'S' ? 'N' : 'S';

  if (northRem >= FLOOR_MIN_ROOM_SPAN) {
    const pN = portalOnSide('N');
    if (pN) {
      fillBandWithSpineOrRooms(-hw, hw, -hd, ring.rV0, 'V', pN.offsetAlong, 'CORRIDOR', ['VAULT_HALL', 'SERVER_BAY', 'SECURITY'], rng, nextId, rects, 1);
    } else if (vaultSide === 'N') {
      rects.push({ id: nextId(), kind: 'VAULT_HALL', isCorridor: false, u0: -hw, u1: hw, v0: -hd, v1: ring.rV0 });
    } else {
      subdivideRoomSectorBSP(-hw, hw, -hd, ring.rV0, rng, nextId, ['SECURITY', 'SERVER_BAY', 'OFFICE'], rects, 1);
    }
  }

  if (southRem >= FLOOR_MIN_ROOM_SPAN) {
    const pS = portalOnSide('S');
    if (pS) {
      fillBandWithSpineOrRooms(-hw, hw, ring.rV1, hd, 'V', pS.offsetAlong, 'CORRIDOR', ['VAULT_HALL', 'SERVER_BAY', 'SECURITY'], rng, nextId, rects, 1);
    } else if (vaultSide === 'S') {
      rects.push({ id: nextId(), kind: 'VAULT_HALL', isCorridor: false, u0: -hw, u1: hw, v0: ring.rV1, v1: hd });
    } else {
      subdivideRoomSectorBSP(-hw, hw, ring.rV1, hd, rng, nextId, ['SECURITY', 'SERVER_BAY', 'OFFICE'], rects, 1);
    }
  }

  if (westRem >= FLOOR_MIN_ROOM_SPAN) {
    const pW = portalOnSide('W');
    if (pW) {
      fillBandWithSpineOrRooms(-hw, ring.rU0, ring.rV0, ring.rV1, 'U', pW.offsetAlong, 'CORRIDOR', ['VAULT_HALL', 'SERVER_BAY'], rng, nextId, rects, 1);
    } else {
      subdivideRoomSectorBSP(-hw, ring.rU0, ring.rV0, ring.rV1, rng, nextId, ['VAULT_HALL', 'SERVER_BAY', 'SECURITY'], rects, 1);
    }
  }

  if (eastRem >= FLOOR_MIN_ROOM_SPAN) {
    const pE = portalOnSide('E');
    if (pE) {
      fillBandWithSpineOrRooms(ring.rU1, hw, ring.rV0, ring.rV1, 'U', pE.offsetAlong, 'CORRIDOR', ['VAULT_HALL', 'SERVER_BAY'], rng, nextId, rects, 1);
    } else {
      subdivideRoomSectorBSP(ring.rU1, hw, ring.rV0, ring.rV1, rng, nextId, ['SERVER_BAY', 'OFFICE', 'SECURITY'], rects, 1);
    }
  }

  return {
    variantId: 'EXECUTIVE_VAULT',
    rects,
    preferredDoorSlots: defaultDoorSlots(width, depth, core),
  };
};

/* ========================================================================== */
/* Variant 6: SKY_RESEARCH_LAB (High-Altitude Clean-Room R&D Ring)            */
/* ========================================================================== */
export const buildSkyResearchLabVariant: FloorVariantBuilder = (ctx) => {
  const { width, depth, core, skybridgePortals = [], rng } = ctx;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: FloorLocalRect[] = [];

  if (!core) return buildSecurityLabyrinthVariant(ctx);

  const ring = pushCoreRing(core, hw, hd, FLOOR_CORRIDOR_W, nextId, rects);
  const labKinds: EnterableRoomKind[] = ['LAB', 'SERVER_BAY', 'VAULT_HALL', 'SECURITY'];

  const portalOnSide = (side: CardinalSide): SkybridgePortalSlot | undefined =>
    skybridgePortals.find((p) => p.side === side);

  if (ring.rV0 - -hd >= FLOOR_MIN_ROOM_SPAN) {
    const pN = portalOnSide('N');
    fillBandWithSpineOrRooms(-hw, hw, -hd, ring.rV0, 'V', pN ? pN.offsetAlong : core.u, 'CORRIDOR', labKinds, rng, nextId, rects, 1);
  }
  if (hd - ring.rV1 >= FLOOR_MIN_ROOM_SPAN) {
    const pS = portalOnSide('S');
    fillBandWithSpineOrRooms(-hw, hw, ring.rV1, hd, 'V', pS ? pS.offsetAlong : core.u, 'CORRIDOR', labKinds, rng, nextId, rects, 1);
  }
  if (ring.rU0 - -hw >= FLOOR_MIN_ROOM_SPAN) {
    const pW = portalOnSide('W');
    fillBandWithSpineOrRooms(-hw, ring.rU0, ring.rV0, ring.rV1, 'U', pW ? pW.offsetAlong : core.v, 'CORRIDOR', labKinds, rng, nextId, rects, 1);
  }
  if (hw - ring.rU1 >= FLOOR_MIN_ROOM_SPAN) {
    const pE = portalOnSide('E');
    fillBandWithSpineOrRooms(ring.rU1, hw, ring.rV0, ring.rV1, 'U', pE ? pE.offsetAlong : core.v, 'CORRIDOR', labKinds, rng, nextId, rects, 1);
  }

  return {
    variantId: 'SKY_RESEARCH_LAB',
    rects,
    preferredDoorSlots: defaultDoorSlots(width, depth, core),
  };
};

/**
 * Extensible Floor Variant Registry: future agents can register additional floor builders here
 * and include them in `chooseFloorVariant` without modifying wall/door/core emission or physics.
 */
export const FLOOR_VARIANT_BUILDERS: Record<string, FloorVariantBuilder> = {
  GRAND_LOBBY: buildGrandLobbyVariant,
  SECURITY_LABYRINTH: buildSecurityLabyrinthVariant,
  WAREHOUSE_CARGO: buildWarehouseCargoVariant,
  PODIUM_OPERATIONS: buildPodiumOperationsVariant,
  EXECUTIVE_VAULT: buildExecutiveVaultVariant,
  SKY_RESEARCH_LAB: buildSkyResearchLabVariant,
};

export function chooseFloorVariant(ctx: FloorVariantContext): FloorVariantPlan {
  if (ctx.role === 'WAREHOUSE') {
    return FLOOR_VARIANT_BUILDERS.WAREHOUSE_CARGO(ctx);
  }
  if (ctx.floor === 0) {
    // ~68% Grand Corporate Lobby / Atrium Hall on G/F, ~32% CQB Security Lockdown Labyrinth
    const key = ctx.rng() < 0.68 ? 'GRAND_LOBBY' : 'SECURITY_LABYRINTH';
    return FLOOR_VARIANT_BUILDERS[key](ctx);
  }
  if (ctx.floor === 1) {
    const key = ctx.rng() < 0.72 ? 'PODIUM_OPERATIONS' : 'SECURITY_LABYRINTH';
    return FLOOR_VARIANT_BUILDERS[key](ctx);
  }
  // High-altitude Express floors (14F-36F)
  const key = ctx.rng() < 0.52 ? 'EXECUTIVE_VAULT' : 'SKY_RESEARCH_LAB';
  return FLOOR_VARIANT_BUILDERS[key](ctx);
}
