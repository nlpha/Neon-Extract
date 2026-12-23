import {
  BASE_PLAYER_SPEED_MPS,
  NEURAL_OS_CHIPS,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_REGEN_PER_SEC,
  clampMoveInput,
  computeMoveSpeedMultiplier,
  evaluateStairwellMotion,
  floorToElevationY,
  getPlayerFovDegFromLoadout,
  getScaledWeaponStats,
  isAngleWithinFov,
  normalizeAngle,
  type EquippedLoadout,
} from '@neon-extract/shared';
import { resolveMeleeSlash, resolvePlayerShot } from './CombatSystem.js';
import { cancelPlayerChannel, completePlayerChannel } from './LootSystem.js';
import type { PlayerSession, TickContext } from './SimTypes.js';

type ScaledWeaponStats = ReturnType<typeof getScaledWeaponStats>;

interface ParsedPlayerInput {
  moveX: number;
  moveZ: number;
  firing: boolean;
  reloading: boolean;
  useOS: boolean;
  useLegs: boolean;
  cancelChannel: boolean;
  renderedSnapshotTick: number;
}

export function getActiveOsId(loadout: EquippedLoadout): 'stock_os' | 'sandevistan_os' | null {
  const neural = loadout.implants.neural;
  if (!neural) return null;
  if (neural.itemId === 'sandevistan_os') return 'sandevistan_os';
  return 'stock_os';
}

function tickCooldownsAndRegen(p: PlayerSession, dtSec: number, dtMs: number): void {
  if (p.spawnProtectMs > 0) p.spawnProtectMs = Math.max(0, p.spawnProtectMs - dtMs);
  if (p.fireCooldownMs > 0) p.fireCooldownMs = Math.max(0, p.fireCooldownMs - dtMs);
  if (p.osCooldownMs > 0) p.osCooldownMs = Math.max(0, p.osCooldownMs - dtMs);
  if (p.osActiveMs > 0) p.osActiveMs = Math.max(0, p.osActiveMs - dtMs);
  if (p.legsCooldownMs > 0) p.legsCooldownMs = Math.max(0, p.legsCooldownMs - dtMs);
  if (p.dashRemainingMs > 0) p.dashRemainingMs = Math.max(0, p.dashRemainingMs - dtMs);

  if (p.osWindupMs > 0) {
    p.osWindupMs = Math.max(0, p.osWindupMs - dtMs);
    if (p.osWindupMs === 0 && getActiveOsId(p.loadout) === 'sandevistan_os') {
      p.sandevistanMs = NEURAL_OS_CHIPS.sandevistan_os.durationSec * 1000;
      p.osActiveMs = p.sandevistanMs;
    }
  }
  if (p.sandevistanMs > 0) p.sandevistanMs = Math.max(0, p.sandevistanMs - dtMs);

  p.timeSinceDamageMs += dtMs;
  if (p.timeSinceDamageMs >= SHIELD_REGEN_DELAY_SEC * 1000 && p.shield < p.maxShield) {
    p.shield = Math.min(p.maxShield, p.shield + SHIELD_REGEN_PER_SEC * dtSec);
  }
}

function consumePlayerInput(p: PlayerSession, defaultTick: number): ParsedPlayerInput {
  const input = p.inputQueue.shift() ?? null;
  const parsed: ParsedPlayerInput = {
    moveX: 0,
    moveZ: 0,
    firing: false,
    reloading: false,
    useOS: false,
    useLegs: false,
    cancelChannel: false,
    renderedSnapshotTick: defaultTick,
  };
  if (!input) return parsed;

  p.lastProcessedInputSeq = input.seq;
  const clamped = clampMoveInput(input.moveX, input.moveZ);
  parsed.moveX = clamped.moveX;
  parsed.moveZ = clamped.moveZ;
  if (Number.isFinite(input.aimYaw)) {
    p.aimYaw = normalizeAngle(input.aimYaw);
  }
  parsed.firing = Boolean(input.firing);
  parsed.reloading = Boolean(input.reloading);
  parsed.useOS = Boolean(input.useOS);
  parsed.useLegs = Boolean(input.useLegs);
  parsed.cancelChannel = Boolean(input.cancelChannel);
  parsed.renderedSnapshotTick = input.renderedSnapshotTick;

  if (
    (input.activeWeaponSlot === 0 || input.activeWeaponSlot === 1) &&
    input.activeWeaponSlot !== p.activeWeaponSlot
  ) {
    p.activeWeaponSlot = input.activeWeaponSlot;
    p.reloading = false;
    p.reloadRemainingMs = 0;
  }

  return parsed;
}

function stepAbilities(ctx: TickContext, p: PlayerSession, input: ParsedPlayerInput): void {
  const { sim, combatEvents, soundEvents } = ctx;

  if (
    input.useLegs &&
    p.legsCooldownMs <= 0 &&
    p.loadout.implants.legs?.itemId === 'kerenzikov_thrusters'
  ) {
    p.legsCooldownMs = 6000;
    p.dashRemainingMs = 160;
    const dLen = Math.hypot(input.moveX, input.moveZ);
    if (dLen > 0.1) {
      p.dashDirX = input.moveX / dLen;
      p.dashDirZ = input.moveZ / dLen;
    } else {
      p.dashDirX = Math.cos(p.aimYaw);
      p.dashDirZ = Math.sin(p.aimYaw);
    }
  }

  const activeOsId = getActiveOsId(p.loadout);
  if (!input.useOS || !activeOsId || p.osCooldownMs > 0) return;

  const chip = NEURAL_OS_CHIPS[activeOsId];
  p.osCooldownMs = chip.cooldownSec * 1000;
  combatEvents.push({
    kind: 'OS_VFX',
    sourceId: p.id,
    fromX: p.x,
    fromZ: p.z,
    weaponId: activeOsId,
    floor: p.floor,
  });
  soundEvents.push({
    x: p.x,
    z: p.z,
    floor: p.floor,
    type: 'OS_PULSE',
    weaponId: activeOsId,
  });

  if (activeOsId === 'stock_os') {
    p.osActiveMs = chip.durationSec * 1000;
    const halfFov = ((getPlayerFovDegFromLoadout(p.loadout) * Math.PI) / 180) / 2;
    const expiresAt = sim.getServerTime() + chip.durationSec * 1000;
    const losGrid = sim.navGrid.getLosGrid(p.floor);

    const scanOracleTarget = (entityId: string, x: number, z: number) => {
      if (
        Math.hypot(x - p.x, z - p.z) <= chip.pulseRangeM &&
        isAngleWithinFov(p.x, p.z, p.aimYaw, halfFov, x, z) &&
        losGrid.hasEntityLOS(p.x, p.z, x, z, 0.55)
      ) {
        p.pendingIntelPings.push({
          kind: 'ORACLE_OUTLINE',
          entityId,
          x,
          z,
          expiresAtServerTime: expiresAt,
        });
      }
    };

    for (const other of sim.players.values()) {
      if (!other.alive || other.id === p.id || other.floor !== p.floor) continue;
      scanOracleTarget(other.id, other.x, other.z);
    }
    for (const d of sim.drones.values()) {
      if (!d.alive || d.floor !== p.floor) continue;
      scanOracleTarget(d.id, d.x, d.z);
    }
  } else if (activeOsId === 'sandevistan_os') {
    p.osWindupMs = chip.windupSec * 1000;
  }
}

function stepMovementAndChannels(
  ctx: TickContext,
  p: PlayerSession,
  input: ParsedPlayerInput,
  weaponStats: ScaledWeaponStats | null
): void {
  const { sim, dtSec, dtMs, soundEvents } = ctx;
  const moveMult = computeMoveSpeedMultiplier(weaponStats?.def.moveSpeedMult, p.sandevistanMs > 0);
  const speed = BASE_PLAYER_SPEED_MPS * moveMult;

  const stepDx =
    p.dashRemainingMs > 0 ? p.dashDirX * 25.0 * dtSec : input.moveX * speed * dtSec;
  const stepDz =
    p.dashRemainingMs > 0 ? p.dashDirZ * 25.0 * dtSec : input.moveZ * speed * dtSec;

  const prevX = p.x;
  const prevZ = p.z;
  const nextPos = sim.moveWithController(p.body, p.collider, stepDx, stepDz, p.floor);
  p.x = nextPos.x;
  p.z = nextPos.z;
  p.vx = (p.x - prevX) / dtSec;
  p.vz = (p.z - prevZ) / dtSec;

  if (p.ridingElevatorId) {
    const elevState = sim.getElevatorState(p.ridingElevatorId);
    p.elevationY = elevState ? elevState.y : floorToElevationY(p.floor);
  } else {
    const stairEval = evaluateStairwellMotion(sim.transitShafts, p.x, p.z, p.floor);
    if (stairEval) {
      if (stairEval.nextFloor !== p.floor) {
        sim.setPlayerFloor(p, stairEval.nextFloor);
      }
      p.elevationY = stairEval.elevationY;
    } else {
      p.elevationY = floorToElevationY(p.floor);
    }
  }

  const stepDist = Math.hypot(p.x - prevX, p.z - prevZ);
  p.footstepAccumM += stepDist;
  if (p.footstepAccumM >= 2.1) {
    p.footstepAccumM = 0;
    soundEvents.push({ x: p.x, z: p.z, floor: p.floor, type: 'FOOTSTEP' });
  }

  if (p.openContainerId) {
    const c = sim.containers.get(p.openContainerId);
    if (!c || c.floor !== p.floor || Math.hypot(c.x - p.x, c.z - p.z) > 3.5) {
      p.openContainerId = null;
    }
  }

  if (p.channelType === 'NEURAL_CACHE' && stepDist > 0.02) {
    cancelPlayerChannel(p);
  } else if (
    p.channelType === 'FLOOR_TRANSIT' &&
    (!p.pendingTransitId || !sim.isPlayerInsideTransit(p, p.pendingTransitId))
  ) {
    cancelPlayerChannel(p);
  }

  if (p.channelType !== 'NONE') {
    p.channelRemainingMs = Math.max(0, p.channelRemainingMs - dtMs);
    if (p.channelRemainingMs === 0) {
      completePlayerChannel(sim, p);
    }
  }
}

function stepWeaponActions(
  ctx: TickContext,
  p: PlayerSession,
  input: ParsedPlayerInput,
  weaponStats: ScaledWeaponStats | null
): void {
  if (!weaponStats) return;
  const { dtMs, soundEvents } = ctx;
  const activeRuntime = p.weaponRuntimes[p.activeWeaponSlot];

  if (!weaponStats.def.isMelee) {
    const sandeActive = p.sandevistanMs > 0;
    const hasSmartGrip = p.loadout.implants.arms?.itemId === 'smart_link_grip';
    if (
      (input.reloading || (input.firing && activeRuntime.ammo <= 0)) &&
      !p.reloading &&
      activeRuntime.ammo < activeRuntime.maxAmmo
    ) {
      p.reloading = true;
      const reloadMult =
        (sandeActive ? 1 / NEURAL_OS_CHIPS.sandevistan_os.reloadSpeedMult : 1.0) *
        (hasSmartGrip ? 0.8 : 1.0);
      p.reloadRemainingMs = weaponStats.reloadSec * 1000 * reloadMult;
      soundEvents.push({
        x: p.x,
        z: p.z,
        floor: p.floor,
        type: 'RELOAD',
        weaponId: weaponStats.def.id,
      });
    }

    if (p.reloading) {
      p.reloadRemainingMs -= dtMs;
      if (p.reloadRemainingMs <= 0) {
        p.reloading = false;
        p.reloadRemainingMs = 0;
        activeRuntime.ammo = activeRuntime.maxAmmo;
      }
    }

    if (input.firing && !p.reloading && p.fireCooldownMs <= 0 && activeRuntime.ammo > 0) {
      p.spawnProtectMs = 0;
      activeRuntime.ammo--;
      const fireRateMult = sandeActive ? NEURAL_OS_CHIPS.sandevistan_os.fireRateMult : 1.0;
      p.fireCooldownMs = 1000 / (weaponStats.def.fireRateRps * fireRateMult);

      const spreadMult = hasSmartGrip ? 0.75 : 1.0;
      resolvePlayerShot(
        ctx,
        p,
        input.renderedSnapshotTick,
        weaponStats.def.id,
        weaponStats.damage,
        weaponStats.def.effRangeM,
        weaponStats.def.spreadRad * spreadMult,
        weaponStats.def.pellets
      );
    }
  } else if (input.firing && p.fireCooldownMs <= 0) {
    p.spawnProtectMs = 0;
    p.fireCooldownMs = 1000 / weaponStats.def.fireRateRps;
    resolveMeleeSlash(ctx, p, weaponStats.damage, weaponStats.def.effRangeM);
  }
}

export function stepPlayers(ctx: TickContext): void {
  const { sim, dtSec, dtMs, despawnedPlayerIds } = ctx;
  const tick = sim.getTick();

  for (const p of sim.players.values()) {
    if (!p.alive) continue;

    if (p.combatLogLingerMs !== null) {
      p.combatLogLingerMs -= dtMs;
      if (p.combatLogLingerMs <= 0) {
        p.alive = false;
        sim.removeBodyFromFloor(p.body, p.floor);
        despawnedPlayerIds.push(p.id);
        continue;
      }
    }

    tickCooldownsAndRegen(p, dtSec, dtMs);
    const input = consumePlayerInput(p, tick);

    if ((input.cancelChannel || input.firing) && p.channelType !== 'NONE') {
      cancelPlayerChannel(p);
    }

    stepAbilities(ctx, p, input);

    const activeRuntime = p.weaponRuntimes[p.activeWeaponSlot];
    const weaponStats = activeRuntime.itemId
      ? getScaledWeaponStats(activeRuntime.itemId, activeRuntime.tier)
      : null;

    stepMovementAndChannels(ctx, p, input, weaponStats);
    if (!p.alive) continue;

    stepWeaponActions(ctx, p, input, weaponStats);
  }
}
