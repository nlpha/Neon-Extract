import { DEFAULT_FOV_DEG } from './constants.js';
import type { MapDefinition } from './mapSchema.js';
import type { EquippedLoadout } from './protocol.js';

export const WIDE_ANGLE_FOV_BONUS_DEG = 25;
export const UNARMED_MOVE_SPEED_MULT = 1.05;
export const SANDEVISTAN_MOVE_SPEED_MULT = 1.35;
export const MAP_BORDER_THICKNESS_M = 2.0;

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
}

export interface RapierModuleLike {
  RigidBodyDesc: {
    fixed(): RapierRigidBodyDescLike;
  };
  ColliderDesc: {
    cuboid(hx: number, hy: number): unknown;
  };
}

export interface RapierWorldLike {
  createRigidBody(desc: unknown): unknown;
  createCollider(desc: unknown, parent: unknown): unknown;
}

/**
 * Populates a Rapier2D world with static map block colliders and outer boundary walls.
 * Shared between authoritative server simulation and client prediction to guarantee parity.
 */
export function buildRapierMapColliders(
  rapier: RapierModuleLike,
  world: RapierWorldLike,
  map: MapDefinition
): void {
  for (const block of map.blocks) {
    if (block.coverType === 'DECOR_ONLY') continue;
    const body = world.createRigidBody(
      rapier.RigidBodyDesc.fixed().setTranslation(block.x, block.z).setRotation(-block.rotationY)
    );
    world.createCollider(rapier.ColliderDesc.cuboid(block.width * 0.5, block.depth * 0.5), body);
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
    const body = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(bx, bz));
    world.createCollider(rapier.ColliderDesc.cuboid(hx, hz), body);
  }
}
