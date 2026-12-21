import crypto from 'node:crypto';
import {
  CLIENT_INTERP_BUFFER_MS,
  FALLOFF_MAX_MULTIPLIER,
  MAX_HITSCAN_REWIND_MS,
  PLAYER_RADIUS_M,
  SIM_TICK_MS,
  WEAPON_MUZZLE_OFFSET_M,
  computeFalloffDamage,
  isAngleWithinFov,
  rayIntersectCircle,
  type InventoryItemInstance,
} from '@neon-extract/shared';
import type { AIDrone } from './AIDrone.js';
import { cancelPlayerChannel, createDeathBox } from './LootSystem.js';
import type { DiedPlayerPayload, PlayerSession, SimState, TickContext } from './SimTypes.js';

interface HitscanTarget {
  id: string;
  x: number;
  z: number;
  radius: number;
}

function absorbShieldFirst(target: { hp: number; shield: number }, amount: number): boolean {
  let remaining = amount;
  let isShieldHit = false;
  if (target.shield > 0) {
    isShieldHit = true;
    const absorbed = Math.min(target.shield, remaining);
    target.shield -= absorbed;
    remaining -= absorbed;
  }
  if (remaining > 0) {
    target.hp = Math.max(0, target.hp - remaining);
  }
  return isShieldHit;
}

function pushHitConfirm(
  attacker: PlayerSession | undefined,
  attackerId: string,
  hitX: number,
  hitZ: number,
  damage: number,
  isShieldHit: boolean
): void {
  if (!attacker) return;
  attacker.pendingCombatEvents.push({
    kind: 'HIT_CONFIRM',
    sourceId: attackerId,
    fromX: hitX,
    fromZ: hitZ,
    damage,
    isShieldHit,
  });
}

export function killPlayer(
  sim: SimState,
  victim: PlayerSession,
  killerName: string,
  diedPlayers: DiedPlayerPayload[]
): void {
  if (!victim.alive) return;
  victim.alive = false;
  sim.removeBodyFromFloor(victim.body, victim.floor);

  const droppedItems: Array<InventoryItemInstance | null> = [];
  for (const w of victim.loadout.weapons) {
    if (w) droppedItems.push({ ...w });
  }
  for (const imp of Object.values(victim.loadout.implants)) {
    if (imp) droppedItems.push({ ...imp });
  }
  for (const b of victim.backpack) {
    if (b) droppedItems.push({ ...b });
  }

  if (droppedItems.length > 0 || victim.credits > 0) {
    createDeathBox(sim, victim.x, victim.z, victim.credits, droppedItems, 'deathbox', victim.floor);
  }

  victim.pendingLifecycleEvents.push({
    type: 'RAID_EVENT',
    event: 'PLAYER_DIED',
    killerName,
  });

  diedPlayers.push({
    playerId: victim.id,
    guestId: victim.guestId,
    killerName,
    neuralCache: victim.neuralCache ? { ...victim.neuralCache } : null,
    wasDisconnected: victim.combatLogLingerMs !== null,
  });
}

export function applyDamage(
  sim: SimState,
  attackerId: string,
  victimId: string,
  amount: number,
  hitX: number,
  hitZ: number,
  diedPlayers: DiedPlayerPayload[]
): void {
  const attackerPlayer = sim.players.get(attackerId);
  const victimPlayer = sim.players.get(victimId);
  if (victimPlayer && victimPlayer.alive) {
    if (victimPlayer.channelType === 'NEURAL_CACHE') {
      cancelPlayerChannel(victimPlayer);
    }

    const isShieldHit = absorbShieldFirst(victimPlayer, amount);
    victimPlayer.timeSinceDamageMs = 0;

    pushHitConfirm(attackerPlayer, attackerId, hitX, hitZ, amount, isShieldHit);
    victimPlayer.pendingCombatEvents.push({
      kind: 'DAMAGE_TAKEN',
      sourceId: attackerId,
      fromX: hitX,
      fromZ: hitZ,
      damage: amount,
      isShieldHit,
    });

    if (victimPlayer.hp <= 0) {
      const killerName = attackerPlayer ? attackerPlayer.callsign : 'Corp Security Drone';
      killPlayer(sim, victimPlayer, killerName, diedPlayers);
    }
    return;
  }

  const victimDrone = sim.drones.get(victimId);
  if (victimDrone && victimDrone.alive) {
    const isShieldHit = absorbShieldFirst(victimDrone, amount);
    victimDrone.timeSinceDamageSec = 0;

    if (attackerPlayer) {
      victimDrone.alertSound(attackerPlayer.x, attackerPlayer.z, 100 * 100);
      pushHitConfirm(attackerPlayer, attackerId, hitX, hitZ, amount, isShieldHit);
    }

    if (victimDrone.hp <= 0) {
      victimDrone.alive = false;
      sim.removeBodyFromFloor(victimDrone.body, victimDrone.floor);
      sim.drones.delete(victimDrone.id);

      const droneItems: Array<InventoryItemInstance | null> = [
        {
          instanceId: crypto.randomUUID(),
          itemId: 'data_shard_encrypted',
          tier: 1,
          quantity: 1,
          starterBound: false,
        },
      ];
      if (Math.random() < 0.35) {
        droneItems.push({
          instanceId: crypto.randomUUID(),
          itemId: Math.random() < 0.5 ? 'med_stim' : 'shield_cell',
          tier: 1,
          quantity: 1,
          starterBound: false,
        });
      }
      createDeathBox(sim, victimDrone.x, victimDrone.z, 120, droneItems, 'dronebox', victimDrone.floor);
      sim.droneRespawnQueue.push({ respawnAtMs: sim.getServerTime() + 30000 });
    }
  }
}

export function resolveMeleeSlash(
  ctx: TickContext,
  shooter: PlayerSession,
  damage: number,
  rangeM: number
): void {
  const { sim, combatEvents: globalCombatEvents, diedPlayers } = ctx;
  const fx = Math.cos(shooter.aimYaw);
  const fz = Math.sin(shooter.aimYaw);
  globalCombatEvents.push({
    kind: 'TRACER',
    sourceId: shooter.id,
    fromX: shooter.x,
    fromZ: shooter.z,
    toX: shooter.x + fx * rangeM,
    toZ: shooter.z + fz * rangeM,
    weaponId: 'mono_blade',
    floor: shooter.floor,
  });

  const halfCone = (55 * Math.PI) / 180;
  let bestId: string | null = null;
  let bestDist = rangeM + 0.4;
  let hitX = shooter.x + fx * rangeM;
  let hitZ = shooter.z + fz * rangeM;

  const scanTarget = (id: string, x: number, z: number) => {
    const d = Math.hypot(x - shooter.x, z - shooter.z);
    if (
      d <= bestDist &&
      isAngleWithinFov(shooter.x, shooter.z, shooter.aimYaw, halfCone, x, z) &&
      sim.navGrid.hasWallLOS(shooter.x, shooter.z, x, z, shooter.floor)
    ) {
      bestDist = d;
      bestId = id;
      hitX = x;
      hitZ = z;
    }
  };

  for (const other of sim.players.values()) {
    if (!other.alive || other.id === shooter.id || other.spawnProtectMs > 0 || other.floor !== shooter.floor) {
      continue;
    }
    scanTarget(other.id, other.x, other.z);
  }

  for (const drone of sim.drones.values()) {
    if (!drone.alive || drone.floor !== shooter.floor) continue;
    scanTarget(drone.id, drone.x, drone.z);
  }

  if (bestId) {
    applyDamage(sim, shooter.id, bestId, damage, hitX, hitZ, diedPlayers);
  }
}

function fireHitscanVolley(
  ctx: TickContext,
  opts: {
    sourceId: string;
    originX: number;
    originZ: number;
    floor: number;
    aimYaw: number;
    muzzleOffset: number;
    weaponId: string;
    damage: number;
    effRangeM: number;
    spreadRad: number;
    pellets: number;
    targets: readonly HitscanTarget[];
  }
): void {
  const { sim, combatEvents, soundEvents, diedPlayers } = ctx;
  const solidGrid = sim.navGrid.getSolidGrid(opts.floor);
  const baseDx = Math.cos(opts.aimYaw);
  const baseDz = Math.sin(opts.aimYaw);
  const muzzleBlock = solidGrid.castBulletRay(
    opts.originX,
    opts.originZ,
    baseDx,
    baseDz,
    opts.muzzleOffset
  );
  const startX = muzzleBlock
    ? muzzleBlock.x - baseDx * 0.05
    : opts.originX + baseDx * opts.muzzleOffset;
  const startZ = muzzleBlock
    ? muzzleBlock.z - baseDz * 0.05
    : opts.originZ + baseDz * opts.muzzleOffset;
  const maxRange = opts.effRangeM * FALLOFF_MAX_MULTIPLIER;

  soundEvents.push({
    x: opts.originX,
    z: opts.originZ,
    floor: opts.floor,
    type: 'GUNSHOT',
    weaponId: opts.weaponId,
  });

  for (let i = 0; i < opts.pellets; i++) {
    const yaw = opts.aimYaw + (Math.random() - 0.5) * 2 * opts.spreadRad;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);

    const coverHit = solidGrid.castBulletRay(startX, startZ, dx, dz, maxRange);
    let bestDist = coverHit ? coverHit.dist : maxRange;
    let hitTargetId: string | null = null;

    for (const target of opts.targets) {
      const hitDist = rayIntersectCircle(
        startX,
        startZ,
        dx,
        dz,
        bestDist,
        target.x,
        target.z,
        target.radius
      );
      if (hitDist !== null && hitDist < bestDist) {
        bestDist = hitDist;
        hitTargetId = target.id;
      }
    }

    const endX = startX + dx * bestDist;
    const endZ = startZ + dz * bestDist;

    combatEvents.push({
      kind: 'TRACER',
      sourceId: opts.sourceId,
      fromX: startX,
      fromZ: startZ,
      toX: endX,
      toZ: endZ,
      weaponId: opts.weaponId,
      floor: opts.floor,
    });

    if (hitTargetId) {
      const finalDmg = computeFalloffDamage(opts.damage, bestDist, opts.effRangeM);
      if (finalDmg > 0) {
        applyDamage(sim, opts.sourceId, hitTargetId, finalDmg, endX, endZ, diedPlayers);
      }
    }
  }
}

export function resolvePlayerShot(
  ctx: TickContext,
  shooter: PlayerSession,
  renderedTick: number,
  weaponId: string,
  damage: number,
  effRangeM: number,
  spreadRad: number,
  pellets: number
): void {
  const { sim } = ctx;
  const tick = sim.getTick();
  const safeRenderedTick = Number.isFinite(renderedTick) ? renderedTick : tick;
  const maxAllowedRewindMs = Math.min(
    MAX_HITSCAN_REWIND_MS,
    shooter.rttMs * 0.5 + CLIENT_INTERP_BUFFER_MS + 60
  );
  const rawRewindMs = Math.max(0, (tick - safeRenderedTick) * SIM_TICK_MS);
  const clampedRewindMs = Math.min(rawRewindMs, maxAllowedRewindMs);
  const sampleTick = Math.max(1, tick - clampedRewindMs / SIM_TICK_MS);
  const rewound = sim.rewindHistory.sampleAtTick(sampleTick);

  const targets: HitscanTarget[] = [];
  for (const candidate of rewound.values()) {
    if (
      !candidate.alive ||
      candidate.id === shooter.id ||
      candidate.spawnProtected ||
      candidate.floor !== shooter.floor
    ) {
      continue;
    }
    targets.push(candidate);
  }

  fireHitscanVolley(ctx, {
    sourceId: shooter.id,
    originX: shooter.x,
    originZ: shooter.z,
    floor: shooter.floor,
    aimYaw: shooter.aimYaw,
    muzzleOffset: WEAPON_MUZZLE_OFFSET_M,
    weaponId,
    damage,
    effRangeM,
    spreadRad,
    pellets,
    targets,
  });
}

export function resolveDroneShot(
  ctx: TickContext,
  drone: AIDrone,
  aimYaw: number,
  spreadRad: number,
  damage: number,
  effRangeM: number
): void {
  const targets: HitscanTarget[] = [];
  for (const p of ctx.sim.players.values()) {
    if (!p.alive || p.spawnProtectMs > 0 || p.floor !== drone.floor) continue;
    targets.push({ id: p.id, x: p.x, z: p.z, radius: PLAYER_RADIUS_M });
  }

  fireHitscanVolley(ctx, {
    sourceId: drone.id,
    originX: drone.x,
    originZ: drone.z,
    floor: drone.floor,
    aimYaw,
    muzzleOffset: 0.45,
    weaponId: 'drone_pulse',
    damage,
    effRangeM,
    spreadRad,
    pellets: 1,
    targets,
  });
}
