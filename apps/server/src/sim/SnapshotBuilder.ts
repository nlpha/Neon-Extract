import {
  SERVER_CULL_FOV_DEG,
  SERVER_CULL_RANGE_M,
  SERVER_PROXIMITY_BUBBLE_M,
  computeMoveSpeedMultiplier,
  floorToElevationY,
  getPlayerFovBonusDeg,
  getScaledWeaponStats,
  isAngleWithinFov,
  type CombatEventPacket,
  type EntitySnapshot,
  type ExtractionZoneState,
  type ServerSnapshotPacket,
  type SoundEventPacket,
  type StatusEffect,
} from '@neon-extract/shared';
import type { PlayerSession, SimState } from './SimTypes.js';

const CULL_RANGE_SQ = SERVER_CULL_RANGE_M * SERVER_CULL_RANGE_M;
const PROX_BUBBLE_SQ = SERVER_PROXIMITY_BUBBLE_M * SERVER_PROXIMITY_BUBBLE_M;

function buildPlayerStatuses(p: PlayerSession): StatusEffect[] {
  const statuses: StatusEffect[] = [];
  if (p.spawnProtectMs > 0) statuses.push('SPAWN_PROTECT');
  if (p.sandevistanMs > 0) statuses.push('SANDEVISTAN');
  return statuses;
}

export function isEntityWithinPaddedCull(
  sim: SimState,
  p: PlayerSession,
  ex: number,
  ez: number,
  eFloor = 0
): boolean {
  if (eFloor !== p.floor) return false;
  const dx = ex - p.x;
  const dz = ez - p.z;
  const distSq = dx * dx + dz * dz;
  if (distSq > CULL_RANGE_SQ) return false;

  if (distSq > PROX_BUBBLE_SQ) {
    const cullFovDeg = SERVER_CULL_FOV_DEG + getPlayerFovBonusDeg(p.loadout);
    const halfCullFov = ((cullFovDeg * Math.PI) / 180) / 2;
    if (!isAngleWithinFov(p.x, p.z, p.aimYaw, halfCullFov, ex, ez)) {
      return false;
    }
  }

  return sim.navGrid.getLosGrid(p.floor).hasEntityLOS(p.x, p.z, ex, ez, 0.55);
}

export function buildPlayerSnapshot(
  sim: SimState,
  p: PlayerSession,
  globalCombatEvents: CombatEventPacket[],
  globalSoundEvents: SoundEventPacket[],
  extractionStates: ExtractionZoneState[],
  sectorTimeRemainingSec: number
): ServerSnapshotPacket {
  const visibleEntities: EntitySnapshot[] = [];

  for (const other of sim.players.values()) {
    if (!other.alive || other.id === p.id) continue;
    if (!isEntityWithinPaddedCull(sim, p, other.x, other.z, other.floor)) continue;
    const statuses = buildPlayerStatuses(other);
    const otherBaseY = floorToElevationY(other.floor);
    visibleEntities.push({
      id: other.id,
      kind: 'PLAYER',
      x: other.x,
      z: other.z,
      ...(other.floor !== 0 ? { floor: other.floor } : {}),
      ...(Math.abs(other.elevationY - otherBaseY) > 0.02 ? { elevationY: other.elevationY } : {}),
      vx: other.vx,
      vz: other.vz,
      yaw: other.aimYaw,
      hp: other.hp,
      maxHp: other.maxHp,
      shield: other.shield,
      maxShield: other.maxShield,
      activeWeaponId: other.weaponRuntimes[other.activeWeaponSlot].itemId,
      channelType: other.channelType,
      statusEffects: statuses,
      osActive: other.osActiveMs > 0,
      stealthAlpha: 1.0,
    });
  }

  for (const d of sim.drones.values()) {
    if (!d.alive) continue;
    if (!isEntityWithinPaddedCull(sim, p, d.x, d.z, d.floor)) continue;
    visibleEntities.push({
      id: d.id,
      kind: 'AI_DRONE',
      x: d.x,
      z: d.z,
      ...(d.floor !== 0 ? { floor: d.floor } : {}),
      vx: d.vx,
      vz: d.vz,
      yaw: d.yaw,
      hp: d.hp,
      maxHp: d.maxHp,
      shield: d.shield,
      maxShield: d.maxShield,
    });
  }

  for (const loot of sim.loots.values()) {
    if (!isEntityWithinPaddedCull(sim, p, loot.x, loot.z, loot.floor)) continue;
    visibleEntities.push({
      id: loot.id,
      kind: 'LOOT',
      x: loot.x,
      z: loot.z,
      ...(loot.floor !== 0 ? { floor: loot.floor } : {}),
      yaw: 0,
      itemId: loot.item?.itemId ?? 'cred_stick',
    });
  }

  for (const cont of sim.containers.values()) {
    if (!isEntityWithinPaddedCull(sim, p, cont.x, cont.z, cont.floor)) continue;
    visibleEntities.push({
      id: cont.id,
      kind: 'LOOT_CONTAINER',
      x: cont.x,
      z: cont.z,
      ...(cont.floor !== 0 ? { floor: cont.floor } : {}),
      yaw: 0,
      itemId: cont.kind,
    });
  }

  const combatEvents: CombatEventPacket[] = [...p.pendingCombatEvents];
  p.pendingCombatEvents.length = 0;

  for (const ev of globalCombatEvents) {
    if ((ev.floor ?? 0) !== p.floor) continue;
    const nearOrigin = Math.hypot(ev.fromX - p.x, ev.fromZ - p.z) <= SERVER_CULL_RANGE_M;
    const nearEnd =
      ev.toX !== undefined &&
      ev.toZ !== undefined &&
      Math.hypot(ev.toX - p.x, ev.toZ - p.z) <= SERVER_CULL_RANGE_M;
    if (nearOrigin || nearEnd) {
      combatEvents.push(ev);
    }
  }

  const soundEvents: SoundEventPacket[] = [];
  for (const sev of globalSoundEvents) {
    const isGlobalAlert = sev.type === 'EXTRACT_BEACON' || sev.type === 'VAULT_RESTOCK';
    if (!isGlobalAlert && (sev.floor ?? 0) !== p.floor) continue;
    const d = Math.hypot(sev.x - p.x, sev.z - p.z);
    let radius = 24;
    if (sev.type === 'FOOTSTEP') radius = 14;
    else if (sev.type === 'RELOAD') radius = 12;
    else if (sev.type === 'OS_PULSE') radius = 22;
    else if (sev.type === 'GUNSHOT') radius = 42;
    else if (sev.type === 'DOOR_TOGGLE') radius = 18;
    else if (sev.type === 'FLOOR_TRANSIT') radius = 22;
    else if (isGlobalAlert) radius = Infinity;
    if (d <= radius) {
      soundEvents.push(sev);
    }
  }

  const serverTime = sim.getServerTime();
  const intelPings = p.pendingIntelPings.filter((ip) => ip.expiresAtServerTime > serverTime);
  p.pendingIntelPings = intelPings;

  const selfStatuses = buildPlayerStatuses(p);

  const activeRuntime = p.weaponRuntimes[p.activeWeaponSlot];
  const weaponStats = activeRuntime.itemId
    ? getScaledWeaponStats(activeRuntime.itemId, activeRuntime.tier)
    : null;
  const moveSpeedMultiplier = computeMoveSpeedMultiplier(
    weaponStats?.def.moveSpeedMult,
    p.sandevistanMs > 0
  );

  const channelProgress =
    p.channelType === 'NONE' || p.channelTotalMs <= 0
      ? 0
      : Math.max(0, Math.min(1, 1 - p.channelRemainingMs / p.channelTotalMs));

  const ridingElev = p.ridingElevatorId ? sim.getElevatorState(p.ridingElevatorId) : null;
  const selfBaseY = floorToElevationY(p.floor);
  const transitTargetFloor =
    ridingElev !== null
      ? ridingElev.targetFloor
      : p.channelType === 'FLOOR_TRANSIT' && p.pendingTransitFloor !== null
        ? p.pendingTransitFloor
        : undefined;

  return {
    type: 'SNAPSHOT',
    tick: sim.getTick(),
    serverTime,
    lastProcessedInputSeq: p.lastProcessedInputSeq,
    sectorTimeRemainingSec,
    self: {
      x: p.x,
      z: p.z,
      floor: p.floor,
      ...(Math.abs(p.elevationY - selfBaseY) > 0.02 ? { elevationY: p.elevationY } : {}),
      ...(p.ridingElevatorId ? { ridingElevatorId: p.ridingElevatorId } : {}),
      ...(transitTargetFloor !== undefined ? { transitTargetFloor } : {}),
      vx: p.vx,
      vz: p.vz,
      moveSpeedMultiplier,
      dashRemainingMs: p.dashRemainingMs,
      hp: p.hp,
      shield: p.shield,
      ammoInMag: activeRuntime.ammo,
      maxAmmoInMag: activeRuntime.maxAmmo,
      activeWeaponSlot: p.activeWeaponSlot,
      reloading: p.reloading,
      osCooldownMs: p.osCooldownMs,
      legsCooldownMs: p.legsCooldownMs,
      channelType: p.channelType,
      channelProgress,
      extractProgress: p.extractProgress,
      extractContested: p.extractContested,
      extractThreatAngles: p.extractThreatAngles,
      credits: p.credits,
      statusEffects: selfStatuses,
    },
    visibleEntities,
    combatEvents,
    soundEvents,
    intelPings,
    extractionZones: extractionStates,
    doorBits: sim.getDoorBits(),
    elevators: sim.getElevatorSnapshots(),
  };
}
