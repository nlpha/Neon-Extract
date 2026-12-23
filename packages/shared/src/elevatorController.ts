import { circleIntersectsOBB, getBlockOBB, type OBB2D } from './geometry.js';
import {
  STORY_HEIGHT_M,
  floorToElevationY,
  formatFloorLabel,
  type EnterableBuilding,
  type EnterableTransitShaft,
  type MapColliderBlock,
  type MapDefinition,
} from './mapSchema.js';
import type { ElevatorPhase, ElevatorSnapshot } from './protocol.js';
import { resolveTransitOptions } from './interactionHelpers.js';

export const ELEVATOR_DOOR_WALL_OFFSET = 0.31; // Matches HALF_WALL (0.62 * 0.5)
export const ELEVATOR_DOOR_THICKNESS = 0.36;
export const ELEVATOR_DOOR_PHASE_SEC = 0.45;
export const STAIR_SWITCH_UP_T = 0.54;
export const STAIR_SWITCH_DOWN_T = 0.46;

export interface ElevatorDoorGeometry {
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
  outwardNx: number;
  outwardNz: number;
  callZoneX: number;
  callZoneZ: number;
}

export interface ElevatorDoorColliderSpec {
  id: string;
  shaftId: string;
  floor: number;
  initiallyOpen: boolean;
  block: MapColliderBlock;
}

export function getElevatorDoorId(shaftId: string, floor: number): string {
  return `${shaftId}_edoor_f${floor}`;
}

export function isElevatorDoorOpen(snap: ElevatorSnapshot, floor: number): boolean {
  return snap.phase === 'IDLE_OPEN' && snap.currentFloor === floor;
}

/**
 * Collects synthetic FULL_WALL collider blocks for every elevator shaft landing door across
 * all floors served by each elevator shaft. Used by NavGrid, FloorRaycastGridSet, and
 * VisibilitySystem so closed elevator doors block bullets, FOV, and AI LOS/pathing.
 */
export function getMapElevatorDoors(map: Pick<MapDefinition, 'transits' | 'enterableBuildings'>): ElevatorDoorColliderSpec[] {
  const transits =
    map.transits ?? (map.enterableBuildings ?? []).flatMap((eb) => eb.transits ?? []);
  const out: ElevatorDoorColliderSpec[] = [];
  for (const shaft of transits) {
    if (shaft.kind !== 'ELEVATOR' || shaft.floors.length < 2) continue;
    const geom = getElevatorDoorGeometry(shaft);
    const startFloor = shaft.floors[0];
    for (const floor of shaft.floors) {
      const id = getElevatorDoorId(shaft.id, floor);
      out.push({
        id,
        shaftId: shaft.id,
        floor,
        initiallyOpen: floor === startFloor,
        block: {
          id,
          meshId: 'elevator_door',
          x: geom.x,
          z: geom.z,
          width: geom.width,
          depth: geom.depth,
          visualHeight: STORY_HEIGHT_M,
          rotationY: geom.rotationY,
          coverType: 'FULL_WALL',
          floor,
        },
      });
    }
  }
  return out;
}

export interface StairwellEvalResult {
  shaft: EnterableTransitShaft;
  t: number; // 0 at fromFloor, 1 at toFloor
  elevationY: number;
  nextFloor: number;
  insideRamp: boolean;
}

export interface ElevatorDirectoryEntry {
  id: string;
  label: string;
  subtitle: string;
  floor: number | null;
  accessible: boolean;
  isCurrent: boolean;
  hotkey?: 'F' | 'G';
}

export interface BuildingLocationInfo {
  building: EnterableBuilding;
  floor: number;
  label: string;
  hasSkybridgeOnFloor: boolean;
}

export function getElevatorDoorGeometry(shaft: EnterableTransitShaft): ElevatorDoorGeometry {
  const cos = Math.cos(shaft.rotationY);
  const sin = Math.sin(shaft.rotationY);
  const doorSign = shaft.doorSide === 'S' ? 1 : shaft.doorSide === 'N' ? -1 : 1;
  const isWE = shaft.doorSide === 'E' || shaft.doorSide === 'W';
  const weSign = shaft.doorSide === 'E' ? 1 : -1;

  const doorW = shaft.doorWidth ?? Math.min(3.2, Math.max(2.2, (isWE ? shaft.depth : shaft.width) - 0.3));
  let lu = 0;
  let lv = 0;
  let outU = 0;
  let outV = 0;
  let doorRot = shaft.rotationY;

  if (isWE) {
    lu = weSign * (shaft.width * 0.5 + ELEVATOR_DOOR_WALL_OFFSET);
    outU = weSign;
    doorRot = shaft.rotationY + Math.PI * 0.5;
  } else {
    lv = doorSign * (shaft.depth * 0.5 + ELEVATOR_DOOR_WALL_OFFSET);
    outV = doorSign;
  }

  const x = shaft.x + lu * cos + lv * sin;
  const z = shaft.z - lu * sin + lv * cos;
  const outwardNx = outU * cos + outV * sin;
  const outwardNz = -outU * sin + outV * cos;

  return {
    x,
    z,
    width: doorW,
    depth: ELEVATOR_DOOR_THICKNESS,
    rotationY: doorRot,
    outwardNx,
    outwardNz,
    callZoneX: x + outwardNx * 1.25,
    callZoneZ: z + outwardNz * 1.25,
  };
}

/**
 * Evaluates whether `(px, pz)` is on a physical walkable staircase ramp and computes
 * its continuous elevation Y and hysteresis-guarded floor transition (`fromFloor` <-> `toFloor`).
 */
export function evaluateStairwellMotion(
  transits: readonly EnterableTransitShaft[],
  px: number,
  pz: number,
  currentFloor: number
): StairwellEvalResult | null {
  for (let i = 0; i < transits.length; i++) {
    const shaft = transits[i];
    if (shaft.kind !== 'STAIRS' || !shaft.stairSpec) continue;
    const spec = shaft.stairSpec;
    if (currentFloor !== spec.fromFloor && currentFloor !== spec.toFloor) continue;

    const dx = px - shaft.x;
    const dz = pz - shaft.z;
    const cos = Math.cos(shaft.rotationY);
    const sin = Math.sin(shaft.rotationY);
    const lu = dx * cos - dz * sin;
    const lv = dx * sin + dz * cos;

    const halfW = spec.walkWidth * 0.5 + 0.18;
    const halfRun = spec.runLength * 0.5;
    if (Math.abs(lu) > halfW || Math.abs(lv) > halfRun + 0.35) continue;

    // Along climbDirV: -halfRun is bottom (t = 0), +halfRun is top (t = 1)
    const along = lv * spec.climbDirV;
    const rawT = (along + halfRun) / Math.max(0.5, spec.runLength);
    const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
    const y0 = floorToElevationY(spec.fromFloor);
    const y1 = floorToElevationY(spec.toFloor);
    const elevationY = y0 + (y1 - y0) * t;

    let nextFloor = currentFloor;
    if (currentFloor === spec.fromFloor && t >= STAIR_SWITCH_UP_T) {
      nextFloor = spec.toFloor;
    } else if (currentFloor === spec.toFloor && t <= STAIR_SWITCH_DOWN_T) {
      nextFloor = spec.fromFloor;
    }

    return {
      shaft,
      t,
      elevationY,
      nextFloor,
      insideRamp: Math.abs(lv) <= halfRun + 0.12,
    };
  }
  return null;
}

/**
 * Checks whether `(px, pz)` on `floor` is standing directly in front of a barricaded/sealed
 * upper stair continuation (e.g., 1F -> 2F security shutter).
 */
export function findNearbyBlockedStairFlight(
  transits: readonly EnterableTransitShaft[],
  px: number,
  pz: number,
  floor: number,
  reachPad = 1.65
): { shaft: EnterableTransitShaft; fromFloor: number; toFloor: number } | null {
  for (let i = 0; i < transits.length; i++) {
    const shaft = transits[i];
    const blk = shaft.stairSpec?.blockedUpperFlight;
    if (!blk || blk.blockedFromFloor !== floor) continue;
    const obb = getBlockOBB({
      x: blk.x,
      z: blk.z,
      width: blk.width,
      depth: blk.depth,
      rotationY: shaft.rotationY,
    });
    if (circleIntersectsOBB(px, pz, reachPad, obb)) {
      return { shaft, fromFloor: blk.blockedFromFloor, toFloor: blk.blockedToFloor };
    }
  }
  return null;
}

/**
 * Checks whether `(px, pz)` is standing inside the physical elevator cab interior (strictly inside walls).
 */
export function isPointInsideElevatorCab(
  shaft: EnterableTransitShaft,
  px: number,
  pz: number,
  inset = 0.08
): boolean {
  if (shaft.kind !== 'ELEVATOR') return false;
  const dx = px - shaft.x;
  const dz = pz - shaft.z;
  const cos = Math.cos(shaft.rotationY);
  const sin = Math.sin(shaft.rotationY);
  const lu = dx * cos - dz * sin;
  const lv = dx * sin + dz * cos;
  return (
    Math.abs(lu) <= Math.max(0.5, shaft.width * 0.5 - inset) &&
    Math.abs(lv) <= Math.max(0.5, shaft.depth * 0.5 - inset)
  );
}

/**
 * Finds an elevator shaft whose landing call zone (just outside the shaft doors on `floor`)
 * contains `(px, pz)`.
 */
export function findElevatorCallZoneAt(
  transits: readonly EnterableTransitShaft[],
  px: number,
  pz: number,
  floor: number,
  reachRadius = 2.05
): EnterableTransitShaft | null {
  let best: EnterableTransitShaft | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < transits.length; i++) {
    const shaft = transits[i];
    if (shaft.kind !== 'ELEVATOR' || !shaft.floors.includes(floor)) continue;
    const geom = getElevatorDoorGeometry(shaft);
    const dist = Math.hypot(px - geom.callZoneX, pz - geom.callZoneZ);
    if (dist <= reachRadius && dist < bestDist) {
      bestDist = dist;
      best = shaft;
    }
  }
  return best;
}

/**
 * Finds an elevator shaft where the player is currently standing inside the cab on `floor`.
 */
export function findElevatorCabAt(
  transits: readonly EnterableTransitShaft[],
  px: number,
  pz: number,
  floor: number
): EnterableTransitShaft | null {
  for (let i = 0; i < transits.length; i++) {
    const shaft = transits[i];
    if (shaft.kind !== 'ELEVATOR' || !shaft.floors.includes(floor)) continue;
    if (isPointInsideElevatorCab(shaft, px, pz, -0.15)) {
      return shaft;
    }
  }
  return null;
}

/**
 * Returns the EnterableBuilding containing `(px, pz)` on `floor`, if any.
 */
export function findBuildingAtPoint(
  map: Pick<MapDefinition, 'enterableBuildings' | 'layout'>,
  px: number,
  pz: number,
  floor: number
): BuildingLocationInfo | null {
  for (const eb of map.enterableBuildings ?? []) {
    const fl = eb.floors.find((f) => f.floor === floor) ?? (floor === 0 ? eb.floors[0] : undefined);
    if (!fl) continue;
    const cx = fl.x ?? eb.x;
    const cz = fl.z ?? eb.z;
    const hw = (fl.width ?? eb.width) * 0.5;
    const hd = (fl.depth ?? eb.depth) * 0.5;
    const rot = fl.rotationY ?? eb.rotationY;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const dx = px - cx;
    const dz = pz - cz;
    const lu = dx * cos - dz * sin;
    const lv = dx * sin + dz * cos;
    if (Math.abs(lu) <= hw + 0.5 && Math.abs(lv) <= hd + 0.5) {
      const hasSkybridgeOnFloor = Boolean(
        map.layout?.skybridges?.some(
          (sb) =>
            sb.walkable &&
            sb.floor === floor &&
            (sb.fromBuildingId === eb.id || sb.toBuildingId === eb.id)
        )
      );
      const label =
        eb.role === 'COMPOUND_HQ'
          ? 'CORPORATE HQ'
          : eb.role === 'WAREHOUSE'
            ? 'CARGO WAREHOUSE'
            : 'CIVIC TOWER';
      return { building: eb, floor, label, hasSkybridgeOnFloor };
    }
  }
  return null;
}

/**
 * Builds the full top-to-bottom elevator floor directory, including both accessible floors
 * and explicitly blocked/restricted floor ranges so players can see where they can and cannot go.
 */
export function buildElevatorDirectory(
  shaft: EnterableTransitShaft,
  currentFloor: number,
  hasSkybridgeOnFloor?: (fl: number) => boolean
): ElevatorDirectoryEntry[] {
  const sorted = [...shaft.floors].sort((a, b) => a - b);
  const topAccessible = sorted[sorted.length - 1] ?? 0;
  const maxFloor = Math.max(shaft.maxBuildingFloor ?? topAccessible, topAccessible);
  const { primary, secondary } = resolveTransitOptions(shaft, currentFloor);
  const entries: ElevatorDirectoryEntry[] = [];

  if (maxFloor > topAccessible) {
    const lo = topAccessible + 1;
    entries.push({
      id: `locked_top_${lo}_${maxFloor}`,
      label: lo === maxFloor ? formatFloorLabel(lo) : `${formatFloorLabel(lo)}–${formatFloorLabel(maxFloor)}`,
      subtitle: 'RESTRICTED • CORP LOCKDOWN',
      floor: null,
      accessible: false,
      isCurrent: false,
    });
  }

  for (let i = sorted.length - 1; i >= 0; i--) {
    const fl = sorted[i];
    let subtitle = 'GRAND LOBBY';
    if (fl === 1) subtitle = 'OPERATIONS PODIUM';
    else if (fl > 1) {
      subtitle = hasSkybridgeOnFloor?.(fl) ? 'EXECUTIVE SUITE • SKYBRIDGE' : 'EXECUTIVE VAULT';
    }
    const hotkey: 'F' | 'G' | undefined =
      fl === primary ? 'F' : fl === secondary ? 'G' : undefined;
    entries.push({
      id: `fl_${fl}`,
      label: formatFloorLabel(fl),
      subtitle,
      floor: fl,
      accessible: true,
      isCurrent: fl === currentFloor,
      ...(hotkey ? { hotkey } : {}),
    });

    if (i > 0) {
      const prev = sorted[i - 1];
      if (fl - prev > 1) {
        const lo = prev + 1;
        const hi = fl - 1;
        entries.push({
          id: `locked_mid_${lo}_${hi}`,
          label: lo === hi ? formatFloorLabel(lo) : `${formatFloorLabel(lo)}–${formatFloorLabel(hi)}`,
          subtitle: 'RESTRICTED • SEALED FLOORS',
          floor: null,
          accessible: false,
          isCurrent: false,
        });
      }
    }
  }

  return entries;
}

export function computeElevatorTravelSec(fromFloor: number, toFloor: number): number {
  const span = Math.abs(toFloor - fromFloor);
  if (span <= 0) return 0;
  if (span === 1) return 1.35;
  return Math.max(1.5, Math.min(3.3, 1.35 + span * 0.08));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export interface ElevatorTransitionCallbacks {
  onDoorsClosing?: (shaft: EnterableTransitShaft, state: ElevatorSnapshot) => void;
  onDeparting?: (shaft: EnterableTransitShaft, state: ElevatorSnapshot) => void;
  onArrived?: (shaft: EnterableTransitShaft, state: ElevatorSnapshot) => void;
  onDoorsOpened?: (shaft: EnterableTransitShaft, state: ElevatorSnapshot) => void;
}

interface ElevatorInternal {
  shaft: EnterableTransitShaft;
  doorGeom: ElevatorDoorGeometry;
  doorObb: OBB2D;
  currentFloor: number;
  fromFloor: number;
  targetFloor: number;
  y: number;
  phase: ElevatorPhase;
  phaseElapsedSec: number;
  phaseDurationSec: number;
  doorOpen: number;
  queuedFloor: number | null;
}

/**
 * Shared deterministic physical elevator simulation used by both authoritative server
 * (`SimulationWorld`) and client local-walk / showcase modes.
 */
export class ElevatorSimulation {
  private readonly entries = new Map<string, ElevatorInternal>();
  private readonly ordered: ElevatorInternal[] = [];

  constructor(transits: readonly EnterableTransitShaft[]) {
    for (const shaft of transits) {
      if (shaft.kind !== 'ELEVATOR' || shaft.floors.length < 2) continue;
      const startFloor = shaft.floors[0];
      const doorGeom = getElevatorDoorGeometry(shaft);
      const doorObb = getBlockOBB({
        x: doorGeom.x,
        z: doorGeom.z,
        width: doorGeom.width,
        depth: doorGeom.depth,
        rotationY: doorGeom.rotationY,
      });
      const rec: ElevatorInternal = {
        shaft,
        doorGeom,
        doorObb,
        currentFloor: startFloor,
        fromFloor: startFloor,
        targetFloor: startFloor,
        y: floorToElevationY(startFloor),
        phase: 'IDLE_OPEN',
        phaseElapsedSec: 0,
        phaseDurationSec: 0,
        doorOpen: 1,
        queuedFloor: null,
      };
      this.entries.set(shaft.id, rec);
      this.ordered.push(rec);
    }
  }

  public getShaft(shaftId: string): EnterableTransitShaft | null {
    return this.entries.get(shaftId)?.shaft ?? null;
  }

  public getDoorGeometry(shaftId: string): ElevatorDoorGeometry | null {
    return this.entries.get(shaftId)?.doorGeom ?? null;
  }

  public getState(shaftId: string): ElevatorSnapshot | null {
    const rec = this.entries.get(shaftId);
    return rec ? this.toSnapshot(rec) : null;
  }

  public getSnapshots(): ElevatorSnapshot[] {
    return this.ordered.map((r) => this.toSnapshot(r));
  }

  public isDoorOpenOnFloor(shaftId: string, floor: number): boolean {
    const rec = this.entries.get(shaftId);
    if (!rec) return false;
    return rec.phase === 'IDLE_OPEN' && rec.currentFloor === floor;
  }

  /**
   * Requests the elevator to travel to `targetFloor` (either called from a landing or
   * dispatched from inside the cab). Returns `'STARTED' | 'QUEUED' | 'ALREADY_HERE' | 'INVALID'`.
   */
  public requestFloor(
    shaftId: string,
    targetFloor: number,
    callbacks?: ElevatorTransitionCallbacks
  ): 'STARTED' | 'QUEUED' | 'ALREADY_HERE' | 'INVALID' {
    const rec = this.entries.get(shaftId);
    if (!rec || !rec.shaft.floors.includes(targetFloor)) return 'INVALID';

    if (rec.phase === 'IDLE_OPEN') {
      if (rec.currentFloor === targetFloor) return 'ALREADY_HERE';
      this.beginClosing(rec, targetFloor, callbacks);
      return 'STARTED';
    }

    if (rec.targetFloor === targetFloor) return 'QUEUED';
    rec.queuedFloor = targetFloor;
    return 'QUEUED';
  }

  public step(dtSec: number, callbacks?: ElevatorTransitionCallbacks): void {
    for (let i = 0; i < this.ordered.length; i++) {
      const rec = this.ordered[i];
      if (rec.phase === 'IDLE_OPEN') {
        if (rec.queuedFloor !== null && rec.queuedFloor !== rec.currentFloor) {
          const next = rec.queuedFloor;
          rec.queuedFloor = null;
          this.beginClosing(rec, next, callbacks);
        }
        continue;
      }

      rec.phaseElapsedSec += dtSec;
      const frac =
        rec.phaseDurationSec > 0
          ? Math.min(1, rec.phaseElapsedSec / rec.phaseDurationSec)
          : 1;

      if (rec.phase === 'CLOSING') {
        rec.doorOpen = 1 - frac;
        if (frac >= 1) {
          rec.doorOpen = 0;
          rec.phase = 'MOVING';
          rec.phaseElapsedSec = 0;
          rec.phaseDurationSec = computeElevatorTravelSec(rec.fromFloor, rec.targetFloor);
          callbacks?.onDeparting?.(rec.shaft, this.toSnapshot(rec));
        }
      } else if (rec.phase === 'MOVING') {
        const y0 = floorToElevationY(rec.fromFloor);
        const y1 = floorToElevationY(rec.targetFloor);
        rec.y = y0 + (y1 - y0) * easeInOutCubic(frac);
        rec.currentFloor = Math.max(0, Math.round(rec.y / STORY_HEIGHT_M));
        rec.doorOpen = 0;
        if (frac >= 1) {
          rec.y = y1;
          rec.currentFloor = rec.targetFloor;
          rec.fromFloor = rec.targetFloor;
          rec.phase = 'OPENING';
          rec.phaseElapsedSec = 0;
          rec.phaseDurationSec = ELEVATOR_DOOR_PHASE_SEC;
          callbacks?.onArrived?.(rec.shaft, this.toSnapshot(rec));
        }
      } else if (rec.phase === 'OPENING') {
        rec.doorOpen = frac;
        if (frac >= 1) {
          rec.doorOpen = 1;
          rec.phase = 'IDLE_OPEN';
          rec.phaseElapsedSec = 0;
          rec.phaseDurationSec = 0;
          callbacks?.onDoorsOpened?.(rec.shaft, this.toSnapshot(rec));
        }
      }
    }
  }

  /**
   * Computes a safe nudge position for an entity straddling the elevator doorway line
   * right when doors close, ensuring nobody gets pinched inside the shaft door collider.
   */
  public resolveDoorwayNudge(
    shaftId: string,
    px: number,
    pz: number,
    entityRadius: number
  ): { x: number; z: number; insideCab: boolean } | null {
    const rec = this.entries.get(shaftId);
    if (!rec) return null;
    if (!circleIntersectsOBB(px, pz, entityRadius + 0.14, rec.doorObb)) {
      return { x: px, z: pz, insideCab: isPointInsideElevatorCab(rec.shaft, px, pz, -0.05) };
    }

    const g = rec.doorGeom;
    const relX = px - g.x;
    const relZ = pz - g.z;
    const signedOut = relX * g.outwardNx + relZ * g.outwardNz;
    const clearDist = g.depth * 0.5 + entityRadius + 0.22;
    if (signedOut < 0) {
      // Center is on the cab side -> pull cleanly inside cab
      const shift = clearDist + signedOut;
      return {
        x: px - g.outwardNx * Math.max(0, shift),
        z: pz - g.outwardNz * Math.max(0, shift),
        insideCab: true,
      };
    }
    // Center is on the lobby side -> push cleanly outside closed doors
    const shift = clearDist - signedOut;
    return {
      x: px + g.outwardNx * Math.max(0, shift),
      z: pz + g.outwardNz * Math.max(0, shift),
      insideCab: false,
    };
  }

  private beginClosing(
    rec: ElevatorInternal,
    targetFloor: number,
    callbacks?: ElevatorTransitionCallbacks
  ): void {
    rec.fromFloor = rec.currentFloor;
    rec.targetFloor = targetFloor;
    rec.phase = 'CLOSING';
    rec.phaseElapsedSec = 0;
    rec.phaseDurationSec = ELEVATOR_DOOR_PHASE_SEC;
    rec.doorOpen = 1;
    callbacks?.onDoorsClosing?.(rec.shaft, this.toSnapshot(rec));
  }

  private toSnapshot(rec: ElevatorInternal): ElevatorSnapshot {
    return {
      id: rec.shaft.id,
      currentFloor: rec.currentFloor,
      fromFloor: rec.fromFloor,
      targetFloor: rec.targetFloor,
      y: Math.round(rec.y * 100) / 100,
      phase: rec.phase,
      doorOpen: Math.round(rec.doorOpen * 1000) / 1000,
      ...(rec.queuedFloor !== null ? { queuedFloor: rec.queuedFloor } : {}),
    };
  }
}
