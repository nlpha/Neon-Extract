import { getBlockOBB, type OBB2D } from '../../geometry.js';
import {
  floorToElevationY,
  type CardinalSide,
  type EnterableBuildingRole,
  type EnterableFloorPlan,
  type EnterableRoom,
  type MapColliderBlock,
  type MapDoor,
} from '../../mapSchema.js';
import {
  chooseFloorVariant,
  type CoreLocalPlacement,
  type FloorLocalRect,
  type FloorVariantPlan,
  type SkybridgePortalSlot,
} from '../floorVariants.js';
import { pick, round2, type Rng } from '../primitives.js';
import { toLocal, toWorld, type LocalFrame } from '../population/placement.js';
import {
  ATRIUM_COVER_TEMPLATES,
  BLAST_DOOR_W,
  CEILING_H,
  CORE_PORTAL_W,
  CORNER_GAP,
  DOOR_DEPTH,
  DOOR_HEIGHT,
  DOOR_JAMB_GAP,
  HALF_WALL,
  INDOOR_COVER_TEMPLATES,
  INTERIOR_DOOR_W,
  WALL_T,
  WAREHOUSE_INDOOR_TEMPLATES,
  computeCoreChamberMetrics,
  paddedObbOverlap,
  type ExteriorEntranceSpec,
  type SharedPartitionEdge,
  type WallOpening,
} from './enterableHelpers.js';

export interface FloorWallEmitter {
  frame: LocalFrame;
  bldgId: string;
  floor: number;
  nextWallId: () => string;
  nextDoorId: () => string;
  commitWall: (blk: MapColliderBlock) => void;
  commitDoor: (door: MapDoor) => void;
}

export function emitSegmentedWall(
  emitter: FloorWallEmitter,
  axis: 'H' | 'V',
  coord: number,
  start: number,
  end: number,
  openings: readonly WallOpening[],
  wallMeshId: string
): void {
  if (end - start < 0.28) return;
  const { frame, bldgId, floor, nextWallId, nextDoorId, commitWall, commitDoor } = emitter;

  const emitWallSegment = (segStart: number, segEnd: number): void => {
    if (segEnd - segStart < 0.28) return;
    const segLen = round2(segEnd - segStart);
    const mid = (segStart + segEnd) * 0.5;
    const wp = axis === 'H' ? toWorld(frame, mid, coord) : toWorld(frame, coord, mid);
    commitWall({
      id: nextWallId(),
      meshId: wallMeshId,
      x: wp.x,
      z: wp.z,
      width: axis === 'H' ? segLen : WALL_T,
      depth: axis === 'H' ? WALL_T : segLen,
      visualHeight: CEILING_H,
      rotationY: frame.rotY,
      coverType: 'FULL_WALL',
      ...(floor !== 0 ? { floor } : {}),
    });
  };

  const sorted = [...openings]
    .filter((o) => o.center - o.width * 0.5 >= start + 0.1 && o.center + o.width * 0.5 <= end - 0.1)
    .sort((a, b) => a.center - b.center);

  let cursor = start;
  for (const op of sorted) {
    const gapStart = op.center - op.width * 0.5 - DOOR_JAMB_GAP;
    const gapEnd = op.center + op.width * 0.5 + DOOR_JAMB_GAP;

    emitWallSegment(cursor, gapStart);

    if (op.hasDoor) {
      const dp = axis === 'H' ? toWorld(frame, op.center, coord) : toWorld(frame, coord, op.center);
      const doorRot = axis === 'H' ? frame.rotY : round2(frame.rotY + Math.PI * 0.5);
      commitDoor({
        id: nextDoorId(),
        buildingId: bldgId,
        floor,
        kind: op.doorKind,
        lockKind: 'NONE',
        x: dp.x,
        z: dp.z,
        width: op.width,
        depth: DOOR_DEPTH,
        visualHeight: DOOR_HEIGHT,
        rotationY: doorRot,
        slideDir: op.slideDir,
        isExterior: op.isExterior,
        initiallyOpen: op.initiallyOpen,
      });
    }

    cursor = Math.max(cursor, gapEnd);
  }

  emitWallSegment(cursor, end);
}

function findSharedEdges(rects: readonly FloorLocalRect[]): SharedPartitionEdge[] {
  const edges: SharedPartitionEdge[] = [];
  const eps = 0.08;

  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      if (Math.abs(a.v1 - b.v0) <= eps || Math.abs(b.v1 - a.v0) <= eps) {
        const coord = Math.abs(a.v1 - b.v0) <= eps ? (a.v1 + b.v0) * 0.5 : (b.v1 + a.v0) * 0.5;
        const s0 = Math.max(a.u0, b.u0);
        const s1 = Math.min(a.u1, b.u1);
        if (s1 - s0 >= 0.4) {
          edges.push({
            key: `e_${i}_${j}`,
            rectA: a,
            rectB: b,
            axis: 'H',
            coord: round2(coord),
            s0: round2(s0),
            s1: round2(s1),
            open: false,
            hasDoorLeaf: true,
            doorWidth: INTERIOR_DOOR_W,
          });
        }
      }
      if (Math.abs(a.u1 - b.u0) <= eps || Math.abs(b.u1 - a.u0) <= eps) {
        const coord = Math.abs(a.u1 - b.u0) <= eps ? (a.u1 + b.u0) * 0.5 : (b.u1 + a.u0) * 0.5;
        const s0 = Math.max(a.v0, b.v0);
        const s1 = Math.min(a.v1, b.v1);
        if (s1 - s0 >= 0.4) {
          edges.push({
            key: `e_${i}_${j}`,
            rectA: a,
            rectB: b,
            axis: 'V',
            coord: round2(coord),
            s0: round2(s0),
            s1: round2(s1),
            open: false,
            hasDoorLeaf: true,
            doorWidth: INTERIOR_DOOR_W,
          });
        }
      }
    }
  }
  return edges;
}

function connectRectGraph(
  rects: readonly FloorLocalRect[],
  edges: SharedPartitionEdge[],
  hw: number,
  hd: number,
  rng: Rng
): void {
  const connected = new Set<number>();
  const usableSpan = (e: SharedPartitionEdge): number => {
    const limLo = (e.axis === 'H' ? -hw : -hd) + WALL_T + CORNER_GAP;
    const limHi = (e.axis === 'H' ? hw : hd) - WALL_T - CORNER_GAP;
    return Math.min(e.s1 - CORNER_GAP, limHi) - Math.max(e.s0 + CORNER_GAP, limLo);
  };

  for (const e of edges) {
    if (e.rectA.isCorridor && e.rectB.isCorridor && usableSpan(e) >= 2.6) {
      e.open = true;
      e.hasDoorLeaf = false;
      e.doorWidth = round2(Math.max(2.6, usableSpan(e) - 0.1));
    }
  }

  for (const r of rects) {
    if (r.isCorridor) connected.add(r.id);
  }
  if (connected.size === 0 && rects.length > 0) {
    connected.add(rects[0].id);
  }

  const minDoorUsableSpan = INTERIOR_DOOR_W + 0.55;

  let progress = true;
  while (connected.size < rects.length && progress) {
    progress = false;
    const frontier = edges.filter((e) => {
      if (e.open) return false;
      if (usableSpan(e) < minDoorUsableSpan) return false;
      return connected.has(e.rectA.id) !== connected.has(e.rectB.id);
    });
    if (frontier.length === 0) break;

    frontier.sort((a, b) => {
      const aCorr = a.rectA.isCorridor || a.rectB.isCorridor ? 1 : 0;
      const bCorr = b.rectA.isCorridor || b.rectB.isCorridor ? 1 : 0;
      if (aCorr !== bCorr) return bCorr - aCorr;
      return usableSpan(b) - usableSpan(a);
    });

    const chosen = frontier[0];
    chosen.open = true;
    chosen.hasDoorLeaf = true;
    chosen.doorWidth =
      chosen.rectA.kind === 'CARGO_HALL' || chosen.rectB.kind === 'CARGO_HALL'
        ? BLAST_DOOR_W
        : INTERIOR_DOOR_W;
    connected.add(chosen.rectA.id);
    connected.add(chosen.rectB.id);
    progress = true;
  }

  if (connected.size < rects.length) {
    let fallbackProgress = true;
    while (connected.size < rects.length && fallbackProgress) {
      fallbackProgress = false;
      for (const e of edges) {
        if (e.open || usableSpan(e) < 2.95) continue;
        if (connected.has(e.rectA.id) !== connected.has(e.rectB.id)) {
          e.open = true;
          e.hasDoorLeaf = true;
          e.doorWidth = 2.65;
          connected.add(e.rectA.id);
          connected.add(e.rectB.id);
          fallbackProgress = true;
        }
      }
    }
  }

  for (const e of edges) {
    if (e.open || usableSpan(e) < minDoorUsableSpan + 0.25) continue;
    const touchesCargoOrAtrium =
      e.rectA.kind === 'CARGO_HALL' ||
      e.rectB.kind === 'CARGO_HALL' ||
      e.rectA.kind === 'ATRIUM' ||
      e.rectB.kind === 'ATRIUM';
    if (rng() < (touchesCargoOrAtrium ? 0.48 : 0.55)) {
      e.open = true;
      e.hasDoorLeaf = touchesCargoOrAtrium ? true : rng() < 0.86;
      e.doorWidth = INTERIOR_DOOR_W;
    }
  }
}

function emitPartitionSpans(
  emitter: FloorWallEmitter,
  axis: 'H' | 'V',
  coord: number,
  e: SharedPartitionEdge,
  subSpans: ReadonlyArray<[number, number]>,
  rng: Rng,
  onEmitted?: (a: number, b: number) => void
): void {
  let bestSubIdx = -1;
  let bestSubLen = 0;
  for (let si = 0; si < subSpans.length; si++) {
    const len = subSpans[si][1] - subSpans[si][0];
    if (len > bestSubLen) {
      bestSubLen = len;
      bestSubIdx = si;
    }
  }

  for (let si = 0; si < subSpans.length; si++) {
    const [a, b] = subSpans[si];
    const spanLen = b - a;
    const ops: WallOpening[] = [];
    if (e.open && si === bestSubIdx && spanLen >= 2.95) {
      ops.push({
        center: round2((a + b) * 0.5),
        width: round2(Math.max(2.6, Math.min(e.doorWidth, spanLen - 0.34))),
        hasDoor: e.hasDoorLeaf,
        doorKind:
          e.rectA.kind === 'CARGO_HALL' || e.rectB.kind === 'CARGO_HALL'
            ? 'BLAST_DOOR'
            : 'INTERIOR_DOOR',
        isExterior: false,
        initiallyOpen: rng() < 0.28,
        slideDir: rng() < 0.5 ? 1 : -1,
      });
    }
    emitSegmentedWall(emitter, axis, coord, a, b, ops, 'enterable_wall');
    onEmitted?.(a, b);
  }
}

function emitCoreForFloor(
  emitter: FloorWallEmitter,
  flCore: CoreLocalPlacement,
  coreMeshId: string,
  hasElevHere: boolean,
  hasStairsHere: boolean,
  dualShaftCore: boolean,
  doorLocals: Array<{ u: number; v: number; clearR: number }>
): EnterableRoom[] {
  const { frame, bldgId, floor, nextWallId, commitWall } = emitter;
  const extraCoreRooms: EnterableRoom[] = [];

  if (!hasElevHere && !hasStairsHere) {
    const coreWp = toWorld(frame, flCore.u, flCore.v);
    commitWall({
      id: nextWallId(),
      meshId: coreMeshId,
      x: coreWp.x,
      z: coreWp.z,
      width: flCore.w,
      depth: flCore.d,
      visualHeight: CEILING_H,
      rotationY: frame.rotY,
      coverType: 'FULL_WALL',
      ...(floor !== 0 ? { floor } : {}),
    });
    return extraCoreRooms;
  }

  const cHW = flCore.w * 0.5;
  const cHD = flCore.d * 0.5;
  const cNorthV = round2(flCore.v - cHD + HALF_WALL);
  const cSouthV = round2(flCore.v + cHD - HALF_WALL);
  const cWestU = round2(flCore.u - cHW + HALF_WALL);
  const cEastU = round2(flCore.u + cHW - HALF_WALL);

  const isSideOpen = (side: 'N' | 'S'): boolean =>
    (flCore.expressSide === side && hasElevHere) || (flCore.stairSide === side && hasStairsHere);

  const makePortalOps = (open: boolean): WallOpening[] =>
    open
      ? [
          {
            center: flCore.u,
            width: CORE_PORTAL_W,
            hasDoor: false,
            doorKind: 'BLAST_DOOR',
            isExterior: false,
            initiallyOpen: true,
            slideDir: 1,
          },
        ]
      : [];

  const northOpen = isSideOpen('N');
  const southOpen = isSideOpen('S');

  emitSegmentedWall(emitter, 'H', cNorthV, flCore.u - cHW, flCore.u + cHW, makePortalOps(northOpen), coreMeshId);
  emitSegmentedWall(emitter, 'H', cSouthV, flCore.u - cHW, flCore.u + cHW, makePortalOps(southOpen), coreMeshId);
  emitSegmentedWall(
    emitter,
    'V',
    cWestU,
    flCore.v - cHD + WALL_T + CORNER_GAP,
    flCore.v + cHD - WALL_T - CORNER_GAP,
    [],
    coreMeshId
  );
  emitSegmentedWall(
    emitter,
    'V',
    cEastU,
    flCore.v - cHD + WALL_T + CORNER_GAP,
    flCore.v + cHD - WALL_T - CORNER_GAP,
    [],
    coreMeshId
  );
  if (dualShaftCore) {
    emitSegmentedWall(
      emitter,
      'H',
      flCore.v,
      flCore.u - cHW + WALL_T + CORNER_GAP,
      flCore.u + cHW - WALL_T - CORNER_GAP,
      [],
      coreMeshId
    );
  }

  const { chamberClearW, chamberClearD, chamberOffsetV } = computeCoreChamberMetrics(flCore, dualShaftCore);
  const portalSpecs: ReadonlyArray<{ side: 'N' | 'S'; open: boolean; wallV: number; sign: -1 | 1 }> = [
    { side: 'N', open: northOpen, wallV: cNorthV, sign: -1 },
    { side: 'S', open: southOpen, wallV: cSouthV, sign: 1 },
  ];

  for (const spec of portalSpecs) {
    if (!spec.open) continue;
    doorLocals.push({ u: flCore.u, v: spec.wallV, clearR: 3.1 });
    const wp = toWorld(frame, flCore.u, flCore.v + spec.sign * chamberOffsetV);
    const isExpress = flCore.expressSide === spec.side;
    extraCoreRooms.push({
      id: `${bldgId}_f${floor}_${isExpress ? 'cab' : 'stair'}`,
      kind: isExpress ? 'ELEVATOR_CAB' : 'STAIR_LANDING',
      x: wp.x,
      z: wp.z,
      width: chamberClearW,
      depth: chamberClearD,
      rotationY: frame.rotY,
    });
  }

  return extraCoreRooms;
}

function populateIndoorCoverAndLoot(
  bldgPrefix: string,
  floor: number,
  role: EnterableBuildingRole,
  frame: LocalFrame,
  rects: readonly FloorLocalRect[],
  doorLocals: ReadonlyArray<{ u: number; v: number; clearR: number }>,
  floorWallObbs: readonly OBB2D[],
  rng: Rng,
  commitCover: (blk: MapColliderBlock) => void,
  commitLoot: (ls: { x: number; z: number; tier: 1 | 2 | 3; floor?: number }) => void
): void {
  let covSeq = 1;
  const placedCoverObbs: OBB2D[] = [];

  const isClear = (lu: number, lv: number, w: number, d: number, rotOff: number, wallPad = 3.55): boolean => {
    const rCheck = Math.hypot(w, d) * 0.5;
    for (const dl of doorLocals) {
      if (Math.hypot(lu - dl.u, lv - dl.v) < dl.clearR + rCheck) return false;
    }
    const wp = toWorld(frame, lu, lv);
    const candObb = getBlockOBB({ x: wp.x, z: wp.z, width: w, depth: d, rotationY: frame.rotY + rotOff });
    for (const wObb of floorWallObbs) {
      if (paddedObbOverlap(candObb, wObb, wallPad)) return false;
    }
    for (const pObb of placedCoverObbs) {
      if (paddedObbOverlap(candObb, pObb, 3.55)) return false;
    }
    return true;
  };

  let lootCountOnFloor = 0;
  const maxLootOnFloor = floor > 1 ? 3 : 2;
  const baseTier: 1 | 2 | 3 = floor > 1 ? 3 : floor === 1 ? 2 : role === 'COMPOUND_HQ' ? 2 : 1;

  for (const r of rects) {
    const spanU = r.u1 - r.u0;
    const spanV = r.v1 - r.v0;
    const midU = (r.u0 + r.u1) * 0.5;
    const midV = (r.v0 + r.v1) * 0.5;

    if (r.kind === 'CARGO_HALL' && spanU >= 13 && spanV >= 13) {
      const rowsAlongU = spanU >= spanV;
      const along = rowsAlongU ? spanU : spanV;
      const across = rowsAlongU ? spanV : spanU;
      const stepAlong = 8.2;
      const stepAcross = 6.2;
      const nAlong = Math.min(4, Math.max(1, Math.floor((along - 6.0) / stepAlong)));
      const nAcross = Math.min(3, Math.max(1, Math.floor((across - 6.0) / stepAcross)));

      for (let ia = 0; ia < nAlong; ia++) {
        const offA = -((nAlong - 1) * stepAlong) * 0.5 + ia * stepAlong;
        for (let ic = 0; ic < nAcross; ic++) {
          if (rng() < 0.25) continue;
          const offC = -((nAcross - 1) * stepAcross) * 0.5 + ic * stepAcross;
          const lu = midU + (rowsAlongU ? offA : offC);
          const lv = midV + (rowsAlongU ? offC : offA);
          const tmpl = pick(WAREHOUSE_INDOOR_TEMPLATES, rng);
          const rotOff = rowsAlongU ? 0 : Math.PI * 0.5;
          if (!isClear(lu, lv, tmpl.width, tmpl.depth, rotOff)) continue;
          const wp = toWorld(frame, lu, lv);
          const cand: MapColliderBlock = {
            id: `${bldgPrefix}_f${floor}_icov_${covSeq++}`,
            meshId: tmpl.meshId,
            x: wp.x,
            z: wp.z,
            width: tmpl.width,
            depth: tmpl.depth,
            visualHeight: tmpl.visualHeight,
            rotationY: round2(frame.rotY + rotOff),
            coverType: tmpl.coverType,
            ...(floor !== 0 ? { floor } : {}),
          };
          placedCoverObbs.push(getBlockOBB(cand));
          commitCover(cand);
        }
      }
      continue;
    }

    if (r.kind === 'ATRIUM' && spanU >= 14 && spanV >= 11) {
      const alongU = spanU >= spanV;
      const spanLong = alongU ? spanU : spanV;
      const slots = spanLong >= 28 ? [-spanLong * 0.24, spanLong * 0.24] : [0];
      for (const s of slots) {
        const lu = midU + (alongU ? s : 0);
        const lv = midV + (alongU ? 0 : s);
        const tmpl = pick(ATRIUM_COVER_TEMPLATES, rng);
        const rotOff = alongU ? 0 : Math.PI * 0.5;
        if (!isClear(lu, lv, tmpl.width, tmpl.depth, rotOff, 3.85)) continue;
        const wp = toWorld(frame, lu, lv);
        const cand: MapColliderBlock = {
          id: `${bldgPrefix}_f${floor}_icov_${covSeq++}`,
          meshId: tmpl.meshId,
          x: wp.x,
          z: wp.z,
          width: tmpl.width,
          depth: tmpl.depth,
          visualHeight: tmpl.visualHeight,
          rotationY: round2(frame.rotY + rotOff),
          coverType: tmpl.coverType,
          ...(floor !== 0 ? { floor } : {}),
        };
        placedCoverObbs.push(getBlockOBB(cand));
        commitCover(cand);
      }
      continue;
    }

    if (r.isCorridor) continue;

    let placedPropAtMid = false;
    if (spanU >= 9.6 && spanV >= 9.2 && rng() >= 0.22) {
      const tmpl = pick(INDOOR_COVER_TEMPLATES, rng);
      const rotOff = spanU >= spanV ? 0 : Math.PI * 0.5;
      if (isClear(midU, midV, tmpl.width, tmpl.depth, rotOff)) {
        const wp = toWorld(frame, midU, midV);
        const cand: MapColliderBlock = {
          id: `${bldgPrefix}_f${floor}_icov_${covSeq++}`,
          meshId: tmpl.meshId,
          x: wp.x,
          z: wp.z,
          width: tmpl.width,
          depth: tmpl.depth,
          visualHeight: tmpl.visualHeight,
          rotationY: round2(frame.rotY + rotOff),
          coverType: tmpl.coverType,
          ...(floor !== 0 ? { floor } : {}),
        };
        placedCoverObbs.push(getBlockOBB(cand));
        commitCover(cand);
        placedPropAtMid = true;
      }
    }

    const highValueRoom =
      r.kind === 'VAULT_HALL' || r.kind === 'LAB' || r.kind === 'SERVER_BAY' || r.kind === 'SECURITY';
    if (lootCountOnFloor < maxLootOnFloor && (highValueRoom || rng() < 0.45) && spanU >= 7.2 && spanV >= 7.2) {
      const lU = placedPropAtMid ? midU + (spanU >= spanV ? 2.2 : 0) : midU;
      const lV = placedPropAtMid ? midV + (spanU >= spanV ? 0 : 2.2) : midV;
      if (isClear(lU, lV, 0.9, 0.9, 0, 1.4)) {
        const wp = toWorld(frame, lU, lV);
        commitLoot({
          x: wp.x,
          z: wp.z,
          tier: highValueRoom ? baseTier : (Math.max(1, baseTier - 1) as 1 | 2 | 3),
          ...(floor !== 0 ? { floor } : {}),
        });
        lootCountOnFloor++;
      }
    }
  }
}

export interface EmitFloorParams {
  ebId: string;
  idPrefix: string;
  role: EnterableBuildingRole;
  flNum: number;
  flFrame: LocalFrame;
  flW: number;
  flD: number;
  flCore: CoreLocalPlacement | null;
  coreMeshId: string;
  hasElevHere: boolean;
  hasStairsHere: boolean;
  dualShaftCore: boolean;
  plan0F: FloorVariantPlan;
  entrances0F: readonly ExteriorEntranceSpec[];
  sbPortalsOnFloor: ReadonlyArray<SkybridgePortalSlot & { pairIdx: number; end: 'A' | 'B' }>;
  skybridgeDoorIdsByPair: Map<number, { doorA?: string; doorB?: string }>;
  rng: Rng;
  nextWallId: () => string;
  nextDoorId: () => string;
  commitWallBlock: (blk: MapColliderBlock) => void;
  commitDoorRecord: (door: MapDoor) => void;
  commitCoverBlock: (blk: MapColliderBlock) => void;
  commitLoot: (ls: { x: number; z: number; tier: 1 | 2 | 3; floor?: number }) => void;
}

export function emitEnterableFloor(params: EmitFloorParams): EnterableFloorPlan {
  const {
    ebId,
    idPrefix,
    role,
    flNum,
    flFrame,
    flW,
    flD,
    flCore,
    coreMeshId,
    hasElevHere,
    hasStairsHere,
    dualShaftCore,
    plan0F,
    entrances0F,
    sbPortalsOnFloor,
    skybridgeDoorIdsByPair,
    rng,
    nextWallId,
    nextDoorId,
    commitWallBlock,
    commitDoorRecord,
    commitCoverBlock,
    commitLoot,
  } = params;

  const fhw = flW * 0.5;
  const fhd = flD * 0.5;

  const plan =
    flNum === 0
      ? plan0F
      : chooseFloorVariant({
          floor: flNum,
          width: flW,
          depth: flD,
          role,
          core: flCore,
          skybridgePortals: sbPortalsOnFloor,
          rng,
        });

  const floorWallObbs: OBB2D[] = [];
  const floorDoors: MapDoor[] = [];
  const doorLocals: Array<{ u: number; v: number; clearR: number }> = [];

  const emitter: FloorWallEmitter = {
    frame: flFrame,
    bldgId: ebId,
    floor: flNum,
    nextWallId,
    nextDoorId,
    commitWall: (blk) => {
      commitWallBlock(blk);
      floorWallObbs.push(getBlockOBB(blk));
    },
    commitDoor: (door) => {
      commitDoorRecord(door);
      floorDoors.push(door);
      const loc = toLocal(flFrame, door.x, door.z);
      doorLocals.push({ u: loc.x, v: loc.z, clearR: door.width * 0.5 + 1.8 });
    },
  };

  const edges = findSharedEdges(plan.rects);
  connectRectGraph(plan.rects, edges, fhw, fhd, rng);

  const perpWallHitsOnSide = (side: CardinalSide, coord: number, halfSpan: number): boolean => {
    for (const e of edges) {
      if (e.open && !e.hasDoorLeaf && e.rectA.isCorridor && e.rectB.isCorridor) continue;
      if ((side === 'N' || side === 'S') && e.axis === 'V') {
        const touchesFace = side === 'N' ? Math.abs(e.s0 - -fhd) < 0.2 : Math.abs(e.s1 - fhd) < 0.2;
        if (touchesFace && Math.abs(e.coord - coord) < halfSpan + HALF_WALL + 0.35) return true;
      }
      if ((side === 'W' || side === 'E') && e.axis === 'H') {
        const touchesFace = side === 'W' ? Math.abs(e.s0 - -fhw) < 0.2 : Math.abs(e.s1 - fhw) < 0.2;
        if (touchesFace && Math.abs(e.coord - coord) < halfSpan + HALF_WALL + 0.35) return true;
      }
    }
    return false;
  };

  for (const sbp of sbPortalsOnFloor) {
    for (const e of edges) {
      const hitNS =
        (sbp.side === 'N' || sbp.side === 'S') &&
        e.axis === 'V' &&
        (sbp.side === 'N' ? Math.abs(e.s0 - -fhd) < 0.2 : Math.abs(e.s1 - fhd) < 0.2);
      const hitWE =
        (sbp.side === 'W' || sbp.side === 'E') &&
        e.axis === 'H' &&
        (sbp.side === 'W' ? Math.abs(e.s0 - -fhw) < 0.2 : Math.abs(e.s1 - fhw) < 0.2);
      if ((hitNS || hitWE) && Math.abs(e.coord - sbp.offsetAlong) < sbp.width * 0.5 + HALF_WALL + 0.45) {
        e.open = true;
        e.hasDoorLeaf = false;
        e.rectA.isCorridor = true;
        e.rectB.isCorridor = true;
      }
    }
  }

  const perimeterEntrances: Array<ExteriorEntranceSpec & { pairIdx?: number; end?: 'A' | 'B' }> = [];
  if (flNum === 0) {
    for (const ent of entrances0F) {
      let off = ent.offsetAlong;
      if (perpWallHitsOnSide(ent.side, off, ent.width * 0.5)) {
        const sideRects = plan.rects.filter((r) =>
          ent.side === 'N'
            ? Math.abs(r.v0 - -fhd) < 0.15 && r.u1 - r.u0 >= ent.width + 1.4
            : ent.side === 'S'
              ? Math.abs(r.v1 - fhd) < 0.15 && r.u1 - r.u0 >= ent.width + 1.4
              : ent.side === 'W'
                ? Math.abs(r.u0 - -fhw) < 0.15 && r.v1 - r.v0 >= ent.width + 1.4
                : Math.abs(r.u1 - fhw) < 0.15 && r.v1 - r.v0 >= ent.width + 1.4
        );
        if (sideRects.length > 0) {
          const isNS = ent.side === 'N' || ent.side === 'S';
          sideRects.sort((a, b) => {
            const ca = isNS ? (a.u0 + a.u1) * 0.5 : (a.v0 + a.v1) * 0.5;
            const cbMid = isNS ? (b.u0 + b.u1) * 0.5 : (b.v0 + b.v1) * 0.5;
            return Math.abs(ca - off) - Math.abs(cbMid - off);
          });
          const bestR = sideRects[0];
          off = round2(isNS ? (bestR.u0 + bestR.u1) * 0.5 : (bestR.v0 + bestR.v1) * 0.5);
        }
      }
      perimeterEntrances.push({ ...ent, offsetAlong: off });
    }
  } else {
    for (const sbp of sbPortalsOnFloor) {
      perimeterEntrances.push({
        side: sbp.side,
        offsetAlong: sbp.offsetAlong,
        width: sbp.width,
        kind: 'BLAST_DOOR',
        pairIdx: sbp.pairIdx,
        end: sbp.end,
      });
    }
  }

  const extraCoreRooms = flCore
    ? emitCoreForFloor(emitter, flCore, coreMeshId, hasElevHere, hasStairsHere, dualShaftCore, doorLocals)
    : [];

  const northCoord = round2(-fhd + HALF_WALL);
  const southCoord = round2(fhd - HALF_WALL);
  const westCoord = round2(-fhw + HALF_WALL);
  const eastCoord = round2(fhw - HALF_WALL);

  const emitPerimeterSide = (
    side: CardinalSide,
    axis: 'H' | 'V',
    coord: number,
    start: number,
    end: number
  ): void => {
    const sideEnts = perimeterEntrances.filter((e) => e.side === side);
    const ops: WallOpening[] = sideEnts.map((e, idx) => ({
      center: e.offsetAlong,
      width: e.width,
      hasDoor: true,
      doorKind: e.kind,
      isExterior: true,
      initiallyOpen: flNum === 0 ? rng() < 0.28 : rng() < 0.35,
      slideDir: idx % 2 === 0 ? 1 : -1,
    }));
    const beforeCount = floorDoors.length;
    emitSegmentedWall(emitter, axis, coord, start, end, ops, 'enterable_wall');
    const sortedEnts = [...sideEnts].sort((a, b) => a.offsetAlong - b.offsetAlong);
    for (let di = 0; di < sortedEnts.length; di++) {
      const ent = sortedEnts[di];
      const emittedDoor = floorDoors[beforeCount + di];
      if (ent.pairIdx !== undefined && emittedDoor) {
        const rec = skybridgeDoorIdsByPair.get(ent.pairIdx) ?? {};
        if (ent.end === 'A') rec.doorA = emittedDoor.id;
        else rec.doorB = emittedDoor.id;
        skybridgeDoorIdsByPair.set(ent.pairIdx, rec);
      }
    }
  };

  emitPerimeterSide('N', 'H', northCoord, -fhw, fhw);
  emitPerimeterSide('S', 'H', southCoord, -fhw, fhw);
  emitPerimeterSide('W', 'V', westCoord, -fhd + WALL_T + CORNER_GAP, fhd - WALL_T - CORNER_GAP);
  emitPerimeterSide('E', 'V', eastCoord, -fhd + WALL_T + CORNER_GAP, fhd - WALL_T - CORNER_GAP);

  const hGroups = new Map<number, SharedPartitionEdge[]>();
  const vGroups = new Map<number, SharedPartitionEdge[]>();
  const coreU0 = flCore ? flCore.u - flCore.w * 0.5 - CORNER_GAP : 1;
  const coreU1 = flCore ? flCore.u + flCore.w * 0.5 + CORNER_GAP : -1;
  const coreV0 = flCore ? flCore.v - flCore.d * 0.5 - CORNER_GAP : 1;
  const coreV1 = flCore ? flCore.v + flCore.d * 0.5 + CORNER_GAP : -1;

  for (const e of edges) {
    if (e.open && !e.hasDoorLeaf && e.rectA.isCorridor && e.rectB.isCorridor) continue;
    const key = Math.round(e.coord * 20);
    const target = e.axis === 'H' ? hGroups : vGroups;
    const list = target.get(key);
    if (list) list.push(e);
    else target.set(key, [e]);
  }

  const innerMinU = -fhw + WALL_T + CORNER_GAP;
  const innerMaxU = fhw - WALL_T - CORNER_GAP;
  const innerMinV = -fhd + WALL_T + CORNER_GAP;
  const innerMaxV = fhd - WALL_T - CORNER_GAP;
  const placedHIntervals: Array<{ coord: number; s0: number; s1: number }> = [];

  for (const group of hGroups.values()) {
    const coord = group[0].coord;
    if (Math.abs(coord - northCoord) < WALL_T + 0.2 || Math.abs(coord - southCoord) < WALL_T + 0.2) {
      continue;
    }
    for (const e of group) {
      const s0 = Math.max(innerMinU, e.s0 + CORNER_GAP);
      const s1 = Math.min(innerMaxU, e.s1 - CORNER_GAP);
      if (s1 - s0 < 0.35) continue;

      const hitsCoreV = flCore !== null && coord > coreV0 - HALF_WALL && coord < coreV1 + HALF_WALL;
      const subSpans: Array<[number, number]> =
        hitsCoreV && s0 < coreU1 && s1 > coreU0
          ? (
              [
                [s0, Math.min(s1, coreU0)],
                [Math.max(s0, coreU1), s1],
              ] as Array<[number, number]>
            ).filter(([a, b]) => b - a >= 0.35)
          : [[s0, s1]];

      emitPartitionSpans(emitter, 'H', coord, e, subSpans, rng, (a, b) => {
        placedHIntervals.push({ coord, s0: a, s1: b });
      });
    }
  }

  for (const group of vGroups.values()) {
    const coord = group[0].coord;
    if (Math.abs(coord - westCoord) < WALL_T + 0.2 || Math.abs(coord - eastCoord) < WALL_T + 0.2) {
      continue;
    }
    for (const e of group) {
      const base0 = Math.max(innerMinV, e.s0 + CORNER_GAP);
      const base1 = Math.min(innerMaxV, e.s1 - CORNER_GAP);
      if (base1 - base0 < 0.35) continue;

      const cuts: Array<[number, number]> = [];
      if (flCore !== null && coord > coreU0 - HALF_WALL && coord < coreU1 + HALF_WALL) {
        cuts.push([coreV0, coreV1]);
      }
      for (const hInt of placedHIntervals) {
        if (coord >= hInt.s0 - HALF_WALL - 0.03 && coord <= hInt.s1 + HALF_WALL + 0.03) {
          cuts.push([hInt.coord - HALF_WALL - CORNER_GAP, hInt.coord + HALF_WALL + CORNER_GAP]);
        }
      }
      cuts.sort((x, y) => x[0] - y[0]);

      const subSpans: Array<[number, number]> = [];
      let cur = base0;
      for (const [c0, c1] of cuts) {
        if (c1 <= cur) continue;
        if (c0 > cur) {
          const segEnd = Math.min(base1, c0);
          if (segEnd - cur >= 0.35) subSpans.push([cur, segEnd]);
        }
        cur = Math.max(cur, c1);
        if (cur >= base1) break;
      }
      if (base1 - cur >= 0.35) subSpans.push([cur, base1]);

      emitPartitionSpans(emitter, 'V', coord, e, subSpans, rng);
    }
  }

  if (flNum === 0) {
    const extDoors0F = floorDoors.filter((d) => d.isExterior);
    if (extDoors0F.length > 0 && extDoors0F.every((d) => d.initiallyOpen)) {
      extDoors0F[0].initiallyOpen = false;
    }
  }
  if (floorDoors.length >= 4 && floorDoors.every((d) => !d.initiallyOpen)) {
    floorDoors[floorDoors.length - 1].initiallyOpen = true;
  }

  populateIndoorCoverAndLoot(
    idPrefix,
    flNum,
    role,
    flFrame,
    plan.rects,
    doorLocals,
    floorWallObbs,
    rng,
    commitCoverBlock,
    commitLoot
  );

  const rooms: EnterableRoom[] = [
    ...plan.rects.map((r, rIdx) => {
      const wp = toWorld(flFrame, (r.u0 + r.u1) * 0.5, (r.v0 + r.v1) * 0.5);
      return {
        id: `${ebId}_f${flNum}_rm_${rIdx + 1}`,
        kind: r.kind,
        x: wp.x,
        z: wp.z,
        width: round2(r.u1 - r.u0),
        depth: round2(r.v1 - r.v0),
        rotationY: flFrame.rotY,
      };
    }),
    ...extraCoreRooms,
  ];

  return {
    floor: flNum,
    elevationY: floorToElevationY(flNum),
    ceilingHeight: CEILING_H,
    variant: plan.variantId,
    x: flFrame.cx,
    z: flFrame.cz,
    width: flW,
    depth: flD,
    rotationY: flFrame.rotY,
    rooms,
  };
}
