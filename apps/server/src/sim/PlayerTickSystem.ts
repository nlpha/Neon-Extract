import type RAPIER from '@dimforge/rapier2d-compat';
import {
  AIRLOCK_CAMP_GRACE_SEC,
  AIRLOCK_CAMP_RADIUS_M,
  AIRLOCK_SPAWN_GRACE_SEC,
  DEFAULT_FOV_DEG,
  NEURAL_OS_CHIPS,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_REGEN_PER_SEC,
  BASE_PLAYER_SPEED_MPS,
  clampMoveInput,
  getScaledWeaponStats,
  hasEntityLOS,
  isAngleWithinFov,
  normalizeAngle,
  type CombatEventPacket,
  type EquippedLoadout,
  type MapZone,
  type SoundEventPacket,
} from '@neon-extract/shared';
import { applyDamage, resolveMeleeSlash, resolvePlayerShot } from './CombatSystem.js';
import { cancelPlayerChannel, completePlayerChannel } from './LootSystem.js';
import type { DiedPlayerPayload, PlayerSession, SimState } from './SimTypes.js';

export function getActiveOsId(loadout: EquippedLoadout): 'stock_os' | 'sandevistan_os' | null {
  const neural = loadout.implants.neural;
  if (!neural) return null;
  if (neural.itemId === 'sandevistan_os') return 'sandevistan_os';
  return 'stock_os';
}

export function getPlayerFovDeg(p: PlayerSession): number {
  let fov = DEFAULT_FOV_DEG;
  if (p.loadout.implants.optics?.itemId === 'wide_angle_lens') {
    fov += 25;
  }
  return fov;
}

export interface StepPlayersParams {
  sim: SimState;
  spawnZones: MapZone[];
  dtSec: number;
  dtMs: number;
  moveWithController: (
    body: RAPIER.RigidBody,
    collider: RAPIER.Collider,
    dx: number,
    dz: number
  ) => { x: number; z: number };
  globalCombatEvents: CombatEventPacket[];
  globalSoundEvents: SoundEventPacket[];
  diedPlayers: DiedPlayerPayload[];
  despawnedPlayerIds: string[];
}

export function stepPlayers({
  sim,
  spawnZones,
  dtSec,
  dtMs,
  moveWithController,
  globalCombatEvents,
  globalSoundEvents,
  diedPlayers,
  despawnedPlayerIds,
}: StepPlayersParams): void {
  const tick = sim.getTick();
  const serverTime = sim.getServerTime();

  for (const p of sim.players.values()) {
    if (!p.alive) continue;

    if (p.combatLogLingerMs !== null) {
      p.combatLogLingerMs -= dtMs;
      if (p.combatLogLingerMs <= 0) {
        p.alive = false;
        sim.world.removeRigidBody(p.body);
        despawnedPlayerIds.push(p.id);
        continue;
      }
    }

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

    const input = p.inputQueue.shift() ?? null;
    let moveX = 0;
    let moveZ = 0;
    let firing = false;
    let reloading = false;
    let useOS = false;
    let useLegs = false;
    let cancelChannel = false;

    if (input) {
      p.lastProcessedInputSeq = input.seq;
      const clamped = clampMoveInput(input.moveX, input.moveZ);
      moveX = clamped.moveX;
      moveZ = clamped.moveZ;
      if (Number.isFinite(input.aimYaw)) {
        p.aimYaw = normalizeAngle(input.aimYaw);
      }
      firing = Boolean(input.firing);
      reloading = Boolean(input.reloading);
      useOS = Boolean(input.useOS);
      useLegs = Boolean(input.useLegs);
      cancelChannel = Boolean(input.cancelChannel);

      if (
        (input.activeWeaponSlot === 0 || input.activeWeaponSlot === 1) &&
        input.activeWeaponSlot !== p.activeWeaponSlot
      ) {
        p.activeWeaponSlot = input.activeWeaponSlot;
        p.reloading = false;
        p.reloadRemainingMs = 0;
      }
    }

    if ((cancelChannel || firing) && p.channelType !== 'NONE') {
      cancelPlayerChannel(p);
    }

    // Legs Kerenzikov Dash
    if (
      useLegs &&
      p.legsCooldownMs <= 0 &&
      p.loadout.implants.legs?.itemId === 'kerenzikov_thrusters'
    ) {
      p.legsCooldownMs = 6000;
      p.dashRemainingMs = 160;
      const dLen = Math.hypot(moveX, moveZ);
      if (dLen > 0.1) {
        p.dashDirX = moveX / dLen;
        p.dashDirZ = moveZ / dLen;
      } else {
        p.dashDirX = Math.cos(p.aimYaw);
        p.dashDirZ = Math.sin(p.aimYaw);
      }
    }

    // OS activation
    const activeOsId = getActiveOsId(p.loadout);
    if (useOS && activeOsId && p.osCooldownMs <= 0) {
      const chip = NEURAL_OS_CHIPS[activeOsId];
      p.osCooldownMs = chip.cooldownSec * 1000;
      globalCombatEvents.push({
        kind: 'OS_VFX',
        sourceId: p.id,
        fromX: p.x,
        fromZ: p.z,
        weaponId: activeOsId,
      });
      globalSoundEvents.push({
        x: p.x,
        z: p.z,
        type: 'OS_PULSE',
        weaponId: activeOsId,
      });

      if (activeOsId === 'stock_os') {
        p.osActiveMs = chip.durationSec * 1000;
        const halfFov = ((getPlayerFovDeg(p) * Math.PI) / 180) / 2;
        const expiresAt = serverTime + chip.durationSec * 1000;
        for (const other of sim.players.values()) {
          if (!other.alive || other.id === p.id) continue;
          if (
            Math.hypot(other.x - p.x, other.z - p.z) <= chip.pulseRangeM &&
            isAngleWithinFov(p.x, p.z, p.aimYaw, halfFov, other.x, other.z) &&
            hasEntityLOS(p.x, p.z, other.x, other.z, 0.55, sim.navGrid.fullWallAABBs)
          ) {
            p.pendingIntelPings.push({
              kind: 'ORACLE_OUTLINE',
              entityId: other.id,
              x: other.x,
              z: other.z,
              expiresAtServerTime: expiresAt,
            });
          }
        }
        for (const d of sim.drones.values()) {
          if (!d.alive) continue;
          if (
            Math.hypot(d.x - p.x, d.z - p.z) <= chip.pulseRangeM &&
            isAngleWithinFov(p.x, p.z, p.aimYaw, halfFov, d.x, d.z) &&
            hasEntityLOS(p.x, p.z, d.x, d.z, 0.55, sim.navGrid.fullWallAABBs)
          ) {
            p.pendingIntelPings.push({
              kind: 'ORACLE_OUTLINE',
              entityId: d.id,
              x: d.x,
              z: d.z,
              expiresAtServerTime: expiresAt,
            });
          }
        }
      } else if (activeOsId === 'sandevistan_os') {
        p.osWindupMs = chip.windupSec * 1000;
      }
    }

    // Movement
    const activeRuntime = p.weaponRuntimes[p.activeWeaponSlot];
    const weaponStats = activeRuntime.itemId
      ? getScaledWeaponStats(activeRuntime.itemId, activeRuntime.tier)
      : null;
    const sandeActive = p.sandevistanMs > 0;
    const baseMult = weaponStats ? weaponStats.def.moveSpeedMult : 1.05;
    const moveMult = baseMult * (sandeActive ? 1.35 : 1.0);
    const speed = BASE_PLAYER_SPEED_MPS * moveMult;

    const stepDx =
      p.dashRemainingMs > 0 ? p.dashDirX * 25.0 * dtSec : moveX * speed * dtSec;
    const stepDz =
      p.dashRemainingMs > 0 ? p.dashDirZ * 25.0 * dtSec : moveZ * speed * dtSec;

    const prevX = p.x;
    const prevZ = p.z;
    const nextPos = moveWithController(p.body, p.collider, stepDx, stepDz);
    p.x = nextPos.x;
    p.z = nextPos.z;
    p.vx = (p.x - prevX) / dtSec;
    p.vz = (p.z - prevZ) / dtSec;

    const stepDist = Math.hypot(p.x - prevX, p.z - prevZ);
    p.footstepAccumM += stepDist;
    if (p.footstepAccumM >= 2.1) {
      p.footstepAccumM = 0;
      globalSoundEvents.push({ x: p.x, z: p.z, type: 'FOOTSTEP' });
    }

    // Close container if player walks away
    if (p.openContainerId) {
      const c = sim.containers.get(p.openContainerId);
      if (!c || Math.hypot(c.x - p.x, c.z - p.z) > 3.5) {
        p.openContainerId = null;
      }
    }

    // Channel progression (NEURAL_CACHE cancels on movement)
    if (p.channelType === 'NEURAL_CACHE' && stepDist > 0.02) {
      cancelPlayerChannel(p);
    }

    if (p.channelType !== 'NONE') {
      p.channelRemainingMs = Math.max(0, p.channelRemainingMs - dtMs);
      if (p.channelRemainingMs === 0) {
        completePlayerChannel(sim, p);
      }
    }

    // Anti-airlock camp turret
    const timeSinceSpawnSec = (serverTime - p.spawnedAtServerTime) / 1000;
    const nearAirlock = spawnZones.some(
      (sz) => Math.hypot(p.x - sz.x, p.z - sz.z) <= AIRLOCK_CAMP_RADIUS_M
    );
    if (timeSinceSpawnSec > AIRLOCK_SPAWN_GRACE_SEC && nearAirlock) {
      p.airlockCampMs += dtMs;
      if (p.airlockCampMs > AIRLOCK_CAMP_GRACE_SEC * 1000) {
        p.airlockTurretCooldownMs -= dtMs;
        if (p.airlockTurretCooldownMs <= 0) {
          p.airlockTurretCooldownMs = 800;
          applyDamage(sim, 'airlock_turret', p.id, 15, p.x, p.z, diedPlayers);
        }
      }
    } else {
      p.airlockCampMs = 0;
    }

    if (!p.alive) continue;

    // Weapon reload & firing
    if (weaponStats && !weaponStats.def.isMelee) {
      const hasSmartGrip = p.loadout.implants.arms?.itemId === 'smart_link_grip';
      if (
        (reloading || (firing && activeRuntime.ammo <= 0)) &&
        !p.reloading &&
        activeRuntime.ammo < activeRuntime.maxAmmo
      ) {
        p.reloading = true;
        const reloadMult = (sandeActive ? 1 / 1.25 : 1.0) * (hasSmartGrip ? 0.8 : 1.0);
        p.reloadRemainingMs = weaponStats.reloadSec * 1000 * reloadMult;
        globalSoundEvents.push({
          x: p.x,
          z: p.z,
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

      if (firing && !p.reloading && p.fireCooldownMs <= 0 && activeRuntime.ammo > 0) {
        p.spawnProtectMs = 0;
        activeRuntime.ammo--;
        const fireRateMult = sandeActive ? 1.15 : 1.0;
        p.fireCooldownMs = 1000 / (weaponStats.def.fireRateRps * fireRateMult);

        const spreadMult = hasSmartGrip ? 0.75 : 1.0;
        const renderedTick = input ? input.renderedSnapshotTick : tick;
        resolvePlayerShot(
          sim,
          p,
          renderedTick,
          weaponStats.def.id,
          weaponStats.damage,
          weaponStats.def.effRangeM,
          weaponStats.def.spreadRad * spreadMult,
          weaponStats.def.pellets,
          globalCombatEvents,
          globalSoundEvents,
          diedPlayers
        );
      }
    } else if (weaponStats && weaponStats.def.isMelee && firing && p.fireCooldownMs <= 0) {
      p.spawnProtectMs = 0;
      p.fireCooldownMs = 1000 / weaponStats.def.fireRateRps;
      resolveMeleeSlash(
        sim,
        p,
        weaponStats.damage,
        weaponStats.def.effRangeM,
        globalCombatEvents,
        diedPlayers
      );
    }
  }
}
