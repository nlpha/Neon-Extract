import { DEFAULT_FOV_DEG } from './constants.js';
import { getElevatorDoorGeometry } from './elevatorController.js';
import type { EnterableTransitShaft, MapDefinition, MapDoor } from './mapSchema.js';
import type { EquippedLoadout } from './protocol.js';

export const WIDE_ANGLE_FOV_BONUS_DEG = 25;
export const UNARMED_MOVE_SPEED_MULT = 1.05;
export const SANDEVISTAN_MOVE_SPEED_MULT = 1.35;
export const MAP_BORDER_THICKNESS_M = 2.0;

/**
 * Returns sorted unique floor numbers present in a MapDefinition (always including floor 0).
 */
export function collectMapFloors(map: MapDefinition): number[] {
  const floors = new Set<number>([0]);
  for (const b of map.blocks) {
    if (b.floor !== undefined) floors.add(b.floor);
  }
  for (const d of map.doors ?? []) {
    floors.add(d.floor);
  }
  for (const eb of map.enterableBuildings ?? []) {
    for (const fl of eb.floors) {
      floors.add(fl.floor);
    }
  }
  return [...floors].sort((a, b) => a - b);
}

export function getPlayerFovBonusDeg(loadout: EquippedLoadout): number {
  return loadout.implants.optics?.itemId === 'wide_angle_lens' ? WIDE_ANGLE_FOV_BONUS_DEG : 0;
}

export function getPlayerFovDegFromLoadout(loadout: EquippedLoadout): number {
  return DEFAULT_FOV_DEG + getPlayerFovBonusDeg(loadout);
}

export function computeMoveSpeedMultiplier(
  weaponMoveSpeedMult: number | null | undefined,
  sandevistanActive: boolean
): number {
  const baseMult = weaponMoveSpeedMult ?? UNARMED_MOVE_SPEED_MULT;
  return baseMult * (sandevistanActive ? SANDEVISTAN_MOVE_SPEED_MULT : 1.0);
}

export interface RapierRigidBodyDescLike {
  setTranslation(x: number, y: number): this;
  setRotation(angle: number): this;
  setEnabled(enabled: boolean): this;
}

export interface RapierRigidBodyLike {
  setEnabled(enabled: boolean): void;
}

export interface RapierColliderDescLike {
  setTranslation(x: number, y: number): this;
  setRotation(angle: number): this;
  setEnabled(enabled: boolean): this;
}

export interface RapierColliderLike {
  setEnabled(enabled: boolean): void;
}

export interface RapierModuleLike {
  RigidBodyDesc: {
    fixed(): RapierRigidBodyDescLike;
  };
  ColliderDesc: {
    cuboid(hx: number, hy: number): RapierColliderDescLike;
  };
}

export interface RapierWorldLike {
  createRigidBody(desc: unknown): RapierRigidBodyLike;
  createCollider(desc: unknown, parent?: unknown): RapierColliderLike;
}

export interface RapierDoorHandle {
  door: MapDoor;
  index: number;
  body: RapierRigidBodyLike;
  collider: RapierColliderLike;
  isOpen: boolean;
  setOpen(open: boolean): void;
}

/**
 * Populates a Rapier2D world with static map block colliders for a given floor (default 0)
 * and outer boundary walls attached to a single static RigidBody to keep WASM memory minimal.
 * Shared between authoritative server simulation and client prediction to guarantee parity.
 */
export function buildRapierMapColliders(
  rapier: RapierModuleLike,
  world: RapierWorldLike,
  map: MapDefinition,
  targetFloor = 0
): void {
  const staticRoot = world.createRigidBody(rapier.RigidBodyDesc.fixed());

  for (const block of map.blocks) {
    if (block.coverType === 'DECOR_ONLY') continue;
    if ((block.floor ?? 0) !== targetFloor) continue;
    world.createCollider(
      rapier.ColliderDesc.cuboid(block.width * 0.5, block.depth * 0.5)
        .setTranslation(block.x, block.z)
        .setRotation(-block.rotationY),
      staticRoot
    );
  }

  const hw = map.bounds.width * 0.5;
  const hd = map.bounds.depth * 0.5;
  const t = MAP_BORDER_THICKNESS_M;
  const borders: ReadonlyArray<readonly [number, number, number, number]> = [
    [0, -hd - t, hw + t * 2, t],
    [0, hd + t, hw + t * 2, t],
    [-hw - t, 0, t, hd + t * 2],
    [hw + t, 0, t, hd + t * 2],
  ];
  for (const [bx, bz, hx, hz] of borders) {
    world.createCollider(rapier.ColliderDesc.cuboid(hx, hz).setTranslation(bx, bz), staticRoot);
  }
}

/**
 * Creates toggleable Rapier2D OBB colliders for interactive doors at their true map coordinates,
 * routing each door to its floor's Rapier world when `worldOrResolver` is a floor lookup function.
 */
export function buildRapierDoorColliders(
  rapier: RapierModuleLike,
  worldOrResolver: RapierWorldLike | ((floor: number) => RapierWorldLike),
  doors: readonly MapDoor[] = []
): RapierDoorHandle[] {
  const resolveWorld =
    typeof worldOrResolver === 'function' ? worldOrResolver : () => worldOrResolver;

  return doors.map((door, index) => {
    const world = resolveWorld(door.floor);
    const enabled = !door.initiallyOpen;
    const body = world.createRigidBody(
      rapier.RigidBodyDesc.fixed()
        .setTranslation(door.x, door.z)
        .setRotation(-door.rotationY)
        .setEnabled(enabled)
    );
    const collider = world.createCollider(
      rapier.ColliderDesc.cuboid(door.width * 0.5, door.depth * 0.5).setEnabled(enabled),
      body
    );

    const handle: RapierDoorHandle = {
      door,
      index,
      body,
      collider,
      isOpen: door.initiallyOpen,
      setOpen(open: boolean): void {
        if (handle.isOpen === open) return;
        handle.isOpen = open;
        const active = !open;
        body.setEnabled(active);
        collider.setEnabled(active);
      },
    };
    return handle;
  });
}

export interface RapierElevatorDoorHandle {
  shaftId: string;
  floor: number;
  body: RapierRigidBodyLike;
  collider: RapierColliderLike;
  isOpen: boolean;
  setOpen(open: boolean): void;
}

/**
 * Creates toggleable Rapier2D OBB colliders for elevator shaft landing doorways across
 * all floors served by each elevator shaft. Initially open on the cab's starting floor
 * (`shaft.floors[0]`) and closed (blocking entry into the empty shaft) on all other floors.
 */
export function buildRapierElevatorDoorColliders(
  rapier: RapierModuleLike,
  worldOrResolver: RapierWorldLike | ((floor: number) => RapierWorldLike),
  transits: readonly EnterableTransitShaft[] = []
): RapierElevatorDoorHandle[] {
  const resolveWorld =
    typeof worldOrResolver === 'function' ? worldOrResolver : () => worldOrResolver;
  const handles: RapierElevatorDoorHandle[] = [];

  for (const shaft of transits) {
    if (shaft.kind !== 'ELEVATOR' || shaft.floors.length < 2) continue;
    const geom = getElevatorDoorGeometry(shaft);
    const startFloor = shaft.floors[0];

    for (const floor of shaft.floors) {
      const world = resolveWorld(floor);
      const initiallyOpen = floor === startFloor;
      const enabled = !initiallyOpen;
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.fixed()
          .setTranslation(geom.x, geom.z)
          .setRotation(-geom.rotationY)
          .setEnabled(enabled)
      );
      const collider = world.createCollider(
        rapier.ColliderDesc.cuboid(geom.width * 0.5, geom.depth * 0.5).setEnabled(enabled),
        body
      );
      const handle: RapierElevatorDoorHandle = {
        shaftId: shaft.id,
        floor,
        body,
        collider,
        isOpen: initiallyOpen,
        setOpen(open: boolean): void {
          if (handle.isOpen === open) return;
          handle.isOpen = open;
          const active = !open;
          body.setEnabled(active);
          collider.setEnabled(active);
        },
      };
      handles.push(handle);
    }
  }

  return handles;
}
