import { PLAYER_RADIUS_M } from './constants.js';
import {
  circleIntersectsOBB,
  findNearestWalkableCell,
  getBlockOBB,
  type OBB2D,
} from './geometry.js';
import type { EnterableTransitShaft, MapDefinition, MapDoor } from './mapSchema.js';
import { gridToWorld, worldToGrid, type RasterizedGrid } from './validateMap.js';

export const DOOR_REACH_PAD = 2.65;
export const DOOR_CLOSE_CLEARANCE_PAD = 0.08;
export const TRANSIT_OCCUPANCY_PAD = 0.35;

export interface DoorInteractionMatch {
  door: MapDoor;
  index: number;
  id: string;
  dist: number;
}

export interface FindNearestDoorOptions {
  reachPad?: number;
  targetDoorId?: string;
  doorObbs?: readonly OBB2D[];
}

export interface TransitFloorOptions {
  primary: number | null;
  secondary: number | null;
}

/**
 * Finds the nearest door on `floor` whose OBB intersects the reach circle around `(px, pz)`.
 * When `opts.targetDoorId` is provided, checks only that specific door.
 */
export function findNearestInteractableDoor(
  map: Pick<MapDefinition, 'doors'>,
  px: number,
  pz: number,
  floor: number,
  opts?: FindNearestDoorOptions
): DoorInteractionMatch | null {
  const doors = map.doors ?? [];
  if (doors.length === 0) return null;

  const reachPad = opts?.reachPad ?? DOOR_REACH_PAD;
  const doorObbs = opts?.doorObbs;

  if (opts?.targetDoorId !== undefined) {
    const idx = doors.findIndex((d) => d.id === opts.targetDoorId);
    if (idx === -1) return null;
    const door = doors[idx];
    if (door.floor !== floor) return null;
    const obb = doorObbs?.[idx] ?? getBlockOBB(door);
    if (!circleIntersectsOBB(px, pz, reachPad, obb)) return null;
    return {
      door,
      index: idx,
      id: door.id,
      dist: Math.hypot(door.x - px, door.z - pz),
    };
  }

  let best: DoorInteractionMatch | null = null;
  for (let i = 0; i < doors.length; i++) {
    const door = doors[i];
    if (door.floor !== floor) continue;
    const obb = doorObbs?.[i] ?? getBlockOBB(door);
    if (!circleIntersectsOBB(px, pz, reachPad, obb)) continue;
    const dist = Math.hypot(door.x - px, door.z - pz);
    if (!best || dist < best.dist) {
      best = { door, index: i, id: door.id, dist };
    }
  }
  return best;
}

/**
 * Returns true if an entity of `playerRadius` at `(px, pz)` would be pinched by closing `door`.
 */
export function isPlayerBlockingDoorClose(
  door: MapDoor,
  px: number,
  pz: number,
  playerRadius = PLAYER_RADIUS_M,
  doorObb?: OBB2D
): boolean {
  return circleIntersectsOBB(
    px,
    pz,
    playerRadius + DOOR_CLOSE_CLEARANCE_PAD,
    doorObb ?? getBlockOBB(door)
  );
}

/**
 * Returns true if `(px, pz)` lies within `pad` meters of a transit shaft's OBB.
 */
export function isPointInsideTransit(
  transit: EnterableTransitShaft,
  px: number,
  pz: number,
  pad = TRANSIT_OCCUPANCY_PAD,
  transitObb?: OBB2D
): boolean {
  return circleIntersectsOBB(px, pz, pad, transitObb ?? getBlockOBB(transit));
}

/**
 * Finds the first transit shaft servicing `floor` that contains `(px, pz)` within `pad` meters.
 */
export function findTransitAtPoint(
  map: Pick<MapDefinition, 'transits'>,
  px: number,
  pz: number,
  floor: number,
  pad = TRANSIT_OCCUPANCY_PAD,
  transitObbs?: readonly OBB2D[]
): EnterableTransitShaft | null {
  const transits = map.transits ?? [];
  for (let i = 0; i < transits.length; i++) {
    const shaft = transits[i];
    if (!shaft.floors.includes(floor)) continue;
    if (isPointInsideTransit(shaft, px, pz, pad, transitObbs?.[i])) {
      return shaft;
    }
  }
  return null;
}

/**
 * Resolves primary and secondary destination floors for a transit shaft from `currentFloor`.
 * Elevators prioritize the top floor when not already there (returning to lowest floor from top);
 * stairs select the first other connected floor in ascending order.
 */
export function resolveTransitOptions(
  transit: EnterableTransitShaft,
  currentFloor: number
): TransitFloorOptions {
  const others = transit.floors.filter((f) => f !== currentFloor);
  if (others.length === 0) return { primary: null, secondary: null };
  if (transit.kind === 'ELEVATOR') {
    const top = Math.max(...transit.floors);
    const primary = currentFloor !== top ? top : transit.floors[0];
    const secondary = others.find((f) => f !== primary) ?? null;
    return { primary, secondary };
  }
  return { primary: others[0], secondary: others[1] ?? null };
}

/**
 * Resolves the target destination floor for a transit interaction, honoring `requestedFloor`
 * when it is a valid distinct floor on `transit`, otherwise falling back to the primary destination.
 */
export function resolveTransitDestination(
  transit: EnterableTransitShaft,
  currentFloor: number,
  requestedFloor?: number
): number | null {
  if (
    requestedFloor !== undefined &&
    transit.floors.includes(requestedFloor) &&
    requestedFloor !== currentFloor
  ) {
    return requestedFloor;
  }
  return resolveTransitOptions(transit, currentFloor).primary;
}

/**
 * Snaps a world point `(x, z)` to the nearest walkable cell center on `nav` if the point
 * currently falls on a blocked cell or outer grid border.
 */
export function snapPointToWalkable(
  nav: RasterizedGrid,
  x: number,
  z: number,
  maxRadius = 28
): { x: number; z: number } {
  const start = worldToGrid(x, z, nav);
  if (
    start.col >= 1 &&
    start.col < nav.cols - 1 &&
    start.row >= 1 &&
    start.row < nav.rows - 1 &&
    nav.blocked[start.row * nav.cols + start.col] === 0
  ) {
    return { x, z };
  }
  const cell = findNearestWalkableCell(nav.blocked, nav.cols, start.col, start.row, maxRadius);
  return cell ? gridToWorld(cell.gx, cell.gz, nav) : { x, z };
}
