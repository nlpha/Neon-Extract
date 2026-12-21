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
import type { RewindEntityState } from './RewindHistory.js';
import type { DiedPlayerPayload, PlayerSession, SimState, TickContext } from './SimTypes.js';

export function killPlayer(
  sim: SimState,
  victim: PlayerSession,
  killerName: string,
  diedPlayers: DiedPlayerPayload[]
): void {
  if (!victim.alive) return;
  victim.alive = false;
  sim.removeBodyFromFloor(victim.body, victim.floor);

  // Spawn Death Box holding all equipped gear, backpack items & credits (never Neural Cache)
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
    // Taking damage cancels NEURAL_CACHE channel
    if (victimPlayer.channelType === 'NEURAL_CACHE') {
      cancelPlayerChannel(victimPlayer);
    }

    let remaining = amount;
    let isShieldHit = false;
    if (victimPlayer.shield > 0) {
      isShieldHit = true;
      const absorbed = Math.min(victimPlayer.shield, remaining);
      victimPlayer.shield -= absorbed;
      remaining -= absorbed;
    }
    if (remaining > 0) {
      victimPlayer.hp = Math.max(0, victimPlayer.hp - remaining);
    }
    victimPlayer.timeSinceDamageMs = 0;

    if (attackerPlayer) {
      attackerPlayer.pendingCombatEvents.push({
        kind: 'HIT_CONFIRM',
        sourceId: attackerId,
        fromX: hitX,
        fromZ: hitZ,
        damage: amount,
        isShieldHit,
      });
    }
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
    let remaining = amount;
    let isShieldHit = false;
    if (victimDrone.shield > 0) {
      isShieldHit = true;
      const absorbed = Math.min(victimDrone.shield, remaining);
      victimDrone.shield -= absorbed;
      remaining -= absorbed;
    }
    if (remaining > 0) {
      victimDrone.hp = Math.max(0, victimDrone.hp - remaining);
    }
    victimDrone.timeSinceDamageSec = 0;

    if (attackerPlayer) {
      victimDrone.alertSound(attackerPlayer.x, attackerPlayer.z, 100 * 100);
      attackerPlayer.pendingCombatEvents.push({
        kind: 'HIT_CONFIRM',
        sourceId: attackerId,
        fromX: hitX,
        fromZ: hitZ,
        damage: amount,
        isShieldHit,
      });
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

  for (const other of sim.players.values()) {
    if (!other.alive || other.id === shooter.id || other.spawnProtectMs > 0 || other.floor !== shooter.floor) continue;
    const d = Math.hypot(other.x - shooter.x, other.z - shooter.z);
    if (
      d <= bestDist &&
      isAngleWithinFov(shooter.x, shooter.z, shooter.aimYaw, halfCone, other.x, other.z) &&
      sim.navGrid.hasWallLOS(shooter.x, shooter.z, other.x, other.z, shooter.floor)
    ) {
      bestDist = d;
      bestId = other.id;
      hitX = other.x;
      hitZ = other.z;
    }
  }

  for (const drone of sim.drones.values()) {
    if (!drone.alive || drone.floor !== shooter.floor) continue;
    const d = Math.hypot(drone.x - shooter.x, drone.z - shooter.z);
    if (
      d <= bestDist &&
      isAngleWithinFov(shooter.x, shooter.z, shooter.aimYaw, halfCone, drone.x, drone.z) &&
      sim.navGrid.hasWallLOS(shooter.x, shooter.z, drone.x, drone.z, shooter.floor)
    ) {
      bestDist = d;
      bestId = drone.id;
      hitX = drone.x;
      hitZ = drone.z;
    }
  }

  if (bestId) {
    applyDamage(sim, shooter.id, bestId, damage, hitX, hitZ, diedPlayers);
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
  const { sim, combatEvents: globalCombatEvents, soundEvents: globalSoundEvents, diedPlayers } = ctx;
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

  const baseDx = Math.cos(shooter.aimYaw);
  const baseDz = Math.sin(shooter.aimYaw);
  const solidGrid = sim.navGrid.getSolidGrid(shooter.floor);

  const muzzleBlock = solidGrid.castBulletRay(
    shooter.x,
    shooter.z,
    baseDx,
    baseDz,
    WEAPON_MUZZLE_OFFSET_M
  );
  const startX = muzzleBlock
    ? muzzleBlock.x - baseDx * 0.05
    : shooter.x + baseDx * WEAPON_MUZZLE_OFFSET_M;
  const startZ = muzzleBlock
    ? muzzleBlock.z - baseDz * 0.05
    : shooter.z + baseDz * WEAPON_MUZZLE_OFFSET_M;

  const maxRange = effRangeM * FALLOFF_MAX_MULTIPLIER;

  globalSoundEvents.push({
    x: shooter.x,
    z: shooter.z,
    floor: shooter.floor,
    type: 'GUNSHOT',
    weaponId,
  });

  for (let i = 0; i < pellets; i++) {
    const yaw = shooter.aimYaw + (Math.random() - 0.5) * 2 * spreadRad;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);

    const coverHit = solidGrid.castBulletRay(startX, startZ, dx, dz, maxRange);
    let bestDist = coverHit ? coverHit.dist : maxRange;
    let hitTarget: RewindEntityState | null = null;

    for (const candidate of rewound.values()) {
      if (
        !candidate.alive ||
        candidate.id === shooter.id ||
        candidate.spawnProtected ||
        candidate.floor !== shooter.floor
      ) {
        continue;
      }
      const hitDist = rayIntersectCircle(
        startX,
        startZ,
        dx,
        dz,
        bestDist,
        candidate.x,
        candidate.z,
        candidate.radius
      );
      if (hitDist !== null && hitDist < bestDist) {
        bestDist = hitDist;
        hitTarget = candidate;
      }
    }

    const endX = startX + dx * bestDist;
    const endZ = startZ + dz * bestDist;

    globalCombatEvents.push({
      kind: 'TRACER',
      sourceId: shooter.id,
      fromX: startX,
      fromZ: startZ,
      toX: endX,
      toZ: endZ,
      weaponId,
      floor: shooter.floor,
    });

    if (hitTarget) {
      const finalDmg = computeFalloffDamage(damage, bestDist, effRangeM);
      if (finalDmg > 0) {
        applyDamage(sim, shooter.id, hitTarget.id, finalDmg, endX, endZ, diedPlayers);
      }
    }
  }
}

export function resolveDroneShot(
  ctx: TickContext,
  drone: AIDrone,
  aimYaw: number,
  spreadRad: number,
  damage: number,
  effRangeM: number
): void {
  const { sim, combatEvents: globalCombatEvents, soundEvents: globalSoundEvents, diedPlayers } = ctx;
  const yaw = aimYaw + (Math.random() - 0.5) * 2 * spreadRad;
  const dx = Math.cos(yaw);
  const dz = Math.sin(yaw);
  const muzzleOffset = 0.45;
  const solidGrid = sim.navGrid.getSolidGrid(drone.floor);
  const muzzleBlock = solidGrid.castBulletRay(
    drone.x,
    drone.z,
    dx,
    dz,
    muzzleOffset
  );
  const startX = muzzleBlock ? muzzleBlock.x - dx * 0.05 : drone.x + dx * muzzleOffset;
  const startZ = muzzleBlock ? muzzleBlock.z - dz * 0.05 : drone.z + dz * muzzleOffset;
  const maxRange = effRangeM * FALLOFF_MAX_MULTIPLIER;

  const coverHit = solidGrid.castBulletRay(startX, startZ, dx, dz, maxRange);
  let bestDist = coverHit ? coverHit.dist : maxRange;
  let hitPlayer: PlayerSession | null = null;

  for (const p of sim.players.values()) {
    if (!p.alive || p.spawnProtectMs > 0 || p.floor !== drone.floor) continue;
    const d = rayIntersectCircle(startX, startZ, dx, dz, bestDist, p.x, p.z, PLAYER_RADIUS_M);
    if (d !== null && d < bestDist) {
      bestDist = d;
      hitPlayer = p;
    }
  }

  const endX = startX + dx * bestDist;
  const endZ = startZ + dz * bestDist;

  globalSoundEvents.push({
    x: drone.x,
    z: drone.z,
    floor: drone.floor,
    type: 'GUNSHOT',
    weaponId: 'drone_pulse',
  });

  globalCombatEvents.push({
    kind: 'TRACER',
    sourceId: drone.id,
    fromX: startX,
    fromZ: startZ,
    toX: endX,
    toZ: endZ,
    weaponId: 'drone_pulse',
    floor: drone.floor,
  });

  if (hitPlayer) {
    const dmg = computeFalloffDamage(damage, bestDist, effRangeM);
    if (dmg > 0) {
      applyDamage(sim, drone.id, hitPlayer.id, dmg, endX, endZ, diedPlayers);
    }
  }
}
