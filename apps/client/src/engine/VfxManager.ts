import * as THREE from 'three';
import {
  SpatialRaycastGrid,
  getBlockAABB,
  type AABB2D,
  type CombatEventPacket,
  type IntelPingPacket,
  type MapDefinition,
} from '@neon-extract/shared';
import { AIM_PLANE_Y } from './CameraController.js';

interface PooledTracer {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  lifeSec: number;
  maxLifeSec: number;
  baseOpacity: number;
}

interface PooledMuzzleFlash {
  active: boolean;
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  flareMat: THREE.MeshBasicMaterial;
  lifeSec: number;
  maxLifeSec: number;
  baseScale: number;
}

interface PooledSpark {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  lifeSec: number;
  maxLifeSec: number;
  baseLen: number;
  baseWidth: number;
}

interface PooledSmoke {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  drag: number;
  lifeSec: number;
  maxLifeSec: number;
  startScale: number;
  endScale: number;
  maxOpacity: number;
}

interface PooledCasing {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  rotVx: number;
  rotVy: number;
  rotVz: number;
  bounced: boolean;
  lifeSec: number;
  maxLifeSec: number;
}

interface PooledBurst {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  lifeSec: number;
  maxLifeSec: number;
  startScale: number;
  expandRate: number;
  baseOpacity: number;
  scaleY: boolean;
}

interface ActivePing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  expiresAtMs: number;
}

export type CoverImpactCallback = (x: number, z: number, weaponId?: string) => void;

// Shared static geometries (never disposed per VFX instance)
const TRACER_RIBBON_GEO = new THREE.PlaneGeometry(1, 0.05);
TRACER_RIBBON_GEO.rotateX(-Math.PI / 2);

const FLASH_CORE_GEO = new THREE.PlaneGeometry(0.46, 0.22);
FLASH_CORE_GEO.rotateX(-Math.PI / 2);
FLASH_CORE_GEO.translate(0.2, 0, 0);

const FLASH_SPIKE_GEO = new THREE.PlaneGeometry(0.82, 0.14);
FLASH_SPIKE_GEO.rotateX(-Math.PI / 2);
FLASH_SPIKE_GEO.translate(0.38, 0, 0);

const FLASH_VENT_GEO = new THREE.PlaneGeometry(0.12, 0.44);
FLASH_VENT_GEO.rotateX(-Math.PI / 2);
FLASH_VENT_GEO.translate(0.1, 0, 0);

const SPARK_GEO = new THREE.PlaneGeometry(1, 1);
SPARK_GEO.rotateX(-Math.PI / 2);

const SMOKE_GEO = new THREE.OctahedronGeometry(0.13, 0);

const CASING_GEO = new THREE.BoxGeometry(0.11, 0.04, 0.04);

const HIT_CORE_GEO = new THREE.OctahedronGeometry(0.18, 0);

const SHIELD_HEX_GEO = new THREE.RingGeometry(0.2, 0.36, 6);
SHIELD_HEX_GEO.rotateX(-Math.PI / 2);

const OS_RING_GEO = new THREE.RingGeometry(0.4, 0.65, 24);
OS_RING_GEO.rotateX(-Math.PI / 2);

const MELEE_SLASH_GEO = new THREE.RingGeometry(0.75, 1.35, 10, 1, -0.75, 1.5);
MELEE_SLASH_GEO.rotateX(-Math.PI / 2);

const SANDE_GHOST_GEO = new THREE.CylinderGeometry(0.32, 0.36, 1.1, 8);

const INTEL_PING_GEO = new THREE.OctahedronGeometry(0.55, 0);

// Pool capacities sized for intense multi-entity firefights at 60+ FPS with zero GC churn
const TRACER_POOL_SIZE = 56;
const FLASH_POOL_SIZE = 24;
const SPARK_POOL_SIZE = 128;
const SMOKE_POOL_SIZE = 40;
const CASING_POOL_SIZE = 48;
const BURST_POOL_SIZE = 40;

const FLOOR_CASING_Y = 0.03;

function isEnergyWeapon(weaponId?: string): boolean {
  return (
    weaponId === 'helios_rail' ||
    weaponId === 'drone_pulse' ||
    weaponId === 'airlock_turret'
  );
}

function isBallisticWeapon(weaponId?: string): boolean {
  return weaponId !== 'mono_blade' && !isEnergyWeapon(weaponId);
}

export class VfxManager {
  public readonly group = new THREE.Group();

  private solidGrid: SpatialRaycastGrid | null = null;
  private blockById = new Map<string, AABB2D>();

  private readonly tracers: PooledTracer[] = [];
  private tracerCursor = 0;

  private readonly flashes: PooledMuzzleFlash[] = [];
  private flashCursor = 0;

  private readonly sparks: PooledSpark[] = [];
  private sparkCursor = 0;

  private readonly smokes: PooledSmoke[] = [];
  private smokeCursor = 0;

  private readonly casings: PooledCasing[] = [];
  private casingCursor = 0;

  private readonly bursts: PooledBurst[] = [];
  private burstCursor = 0;

  private pings = new Map<string, ActivePing>();
  private ghostTimerSec = 0;

  // Scratch collections reused per snapshot batch to avoid allocations
  private readonly firedMuzzlesBatch = new Set<string>();
  private readonly entityHitCoords: Array<{ x: number; z: number }> = [];

  constructor(map?: MapDefinition) {
    this.initPools();
    if (map) {
      this.setMap(map);
    }
  }

  public setMap(map: MapDefinition): void {
    const solidAABBs: AABB2D[] = [];
    this.blockById.clear();
    for (const b of map.blocks) {
      if (b.coverType !== 'DECOR_ONLY' && b.coverType !== 'LOW_OBSTACLE') {
        const aabb = getBlockAABB(b);
        solidAABBs.push(aabb);
        if (aabb.id) this.blockById.set(aabb.id, aabb);
      }
    }
    this.solidGrid = new SpatialRaycastGrid(solidAABBs, map.bounds, 8);
  }

  private initPools(): void {
    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(TRACER_RIBBON_GEO, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 12;
      this.group.add(mesh);
      this.tracers.push({
        active: false,
        mesh,
        mat,
        lifeSec: 0,
        maxLifeSec: 0.1,
        baseOpacity: 0.95,
      });
    }

    for (let i = 0; i < FLASH_POOL_SIZE; i++) {
      const group = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xfff7dc,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const flareMat = new THREE.MeshBasicMaterial({
        color: 0xff9633,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const core = new THREE.Mesh(FLASH_CORE_GEO, coreMat);
      core.position.y = 0.02;
      core.frustumCulled = false;

      const spike = new THREE.Mesh(FLASH_SPIKE_GEO, flareMat);
      spike.frustumCulled = false;

      const vent = new THREE.Mesh(FLASH_VENT_GEO, flareMat);
      vent.position.y = 0.01;
      vent.frustumCulled = false;

      group.add(spike, vent, core);
      group.visible = false;
      group.renderOrder = 14;
      this.group.add(group);
      this.flashes.push({
        active: false,
        group,
        coreMat,
        flareMat,
        lifeSec: 0,
        maxLifeSec: 0.06,
        baseScale: 1,
      });
    }

    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd27d,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(SPARK_GEO, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 13;
      this.group.add(mesh);
      this.sparks.push({
        active: false,
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: -12,
        drag: 5,
        lifeSec: 0,
        maxLifeSec: 0.16,
        baseLen: 0.22,
        baseWidth: 0.04,
      });
    }

    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x8f9aa6,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(SMOKE_GEO, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 10;
      this.group.add(mesh);
      this.smokes.push({
        active: false,
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        drag: 4.5,
        lifeSec: 0,
        maxLifeSec: 0.28,
        startScale: 0.7,
        endScale: 2.1,
        maxOpacity: 0.28,
      });
    }

    for (let i = 0; i < CASING_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe6b84c,
        transparent: true,
        opacity: 0,
      });
      const mesh = new THREE.Mesh(CASING_GEO, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 9;
      this.group.add(mesh);
      this.casings.push({
        active: false,
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        rotVx: 0,
        rotVy: 0,
        rotVz: 0,
        bounced: false,
        lifeSec: 0,
        maxLifeSec: 1.15,
      });
    }

    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff9633,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(HIT_CORE_GEO, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 13;
      this.group.add(mesh);
      this.bursts.push({
        active: false,
        mesh,
        mat,
        lifeSec: 0,
        maxLifeSec: 0.16,
        startScale: 1,
        expandRate: 3,
        baseOpacity: 0.9,
        scaleY: false,
      });
    }
  }

  private acquireTracer(): PooledTracer {
    for (let i = 0; i < this.tracers.length; i++) {
      const idx = (this.tracerCursor + i) % this.tracers.length;
      if (!this.tracers[idx].active) {
        this.tracerCursor = (idx + 1) % this.tracers.length;
        return this.tracers[idx];
      }
    }
    const slot = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    return slot;
  }

  private acquireFlash(): PooledMuzzleFlash {
    for (let i = 0; i < this.flashes.length; i++) {
      const idx = (this.flashCursor + i) % this.flashes.length;
      if (!this.flashes[idx].active) {
        this.flashCursor = (idx + 1) % this.flashes.length;
        return this.flashes[idx];
      }
    }
    const slot = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    return slot;
  }

  private acquireSpark(): PooledSpark {
    for (let i = 0; i < this.sparks.length; i++) {
      const idx = (this.sparkCursor + i) % this.sparks.length;
      if (!this.sparks[idx].active) {
        this.sparkCursor = (idx + 1) % this.sparks.length;
        return this.sparks[idx];
      }
    }
    const slot = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.sparks.length;
    return slot;
  }

  private acquireSmoke(): PooledSmoke {
    for (let i = 0; i < this.smokes.length; i++) {
      const idx = (this.smokeCursor + i) % this.smokes.length;
      if (!this.smokes[idx].active) {
        this.smokeCursor = (idx + 1) % this.smokes.length;
        return this.smokes[idx];
      }
    }
    const slot = this.smokes[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smokes.length;
    return slot;
  }

  private acquireCasing(): PooledCasing {
    for (let i = 0; i < this.casings.length; i++) {
      const idx = (this.casingCursor + i) % this.casings.length;
      if (!this.casings[idx].active) {
        this.casingCursor = (idx + 1) % this.casings.length;
        return this.casings[idx];
      }
    }
    const slot = this.casings[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % this.casings.length;
    return slot;
  }

  private acquireBurst(): PooledBurst {
    for (let i = 0; i < this.bursts.length; i++) {
      const idx = (this.burstCursor + i) % this.bursts.length;
      if (!this.bursts[idx].active) {
        this.burstCursor = (idx + 1) % this.bursts.length;
        return this.bursts[idx];
      }
    }
    const slot = this.bursts[this.burstCursor];
    this.burstCursor = (this.burstCursor + 1) % this.bursts.length;
    return slot;
  }

  public spawnCombatEvents(
    events: CombatEventPacket[],
    onCoverImpact?: CoverImpactCallback
  ): void {
    if (events.length === 0) return;

    this.firedMuzzlesBatch.clear();
    this.entityHitCoords.length = 0;

    // Pass 1: record entity hit locations so tracers terminating on players/drones don't also spawn cover sparks
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.kind === 'HIT_CONFIRM' || ev.kind === 'DAMAGE_TAKEN') {
        this.entityHitCoords.push({ x: ev.fromX, z: ev.fromZ });
      }
    }

    // Pass 2: spawn all VFX
    for (let i = 0; i < events.length; i++) {
      this.handleCombatEvent(events[i], true, onCoverImpact);
    }
  }

  public spawnCombatEvent(
    ev: CombatEventPacket,
    onCoverImpact?: CoverImpactCallback
  ): void {
    this.firedMuzzlesBatch.clear();
    this.entityHitCoords.length = 0;
    this.handleCombatEvent(ev, false, onCoverImpact);
  }

  private isCoLocatedWithEntityHit(x: number, z: number): boolean {
    for (let i = 0; i < this.entityHitCoords.length; i++) {
      const h = this.entityHitCoords[i];
      const dx = h.x - x;
      const dz = h.z - z;
      if (dx * dx + dz * dz <= 0.16) return true;
    }
    return false;
  }

  private computeBlockNormal(
    hitX: number,
    hitZ: number,
    blockId: string | undefined,
    fallbackNx: number,
    fallbackNz: number
  ): { nx: number; nz: number } {
    const aabb = blockId ? this.blockById.get(blockId) : undefined;
    if (!aabb) return { nx: fallbackNx, nz: fallbackNz };

    const dMinX = Math.abs(hitX - aabb.minX);
    const dMaxX = Math.abs(hitX - aabb.maxX);
    const dMinZ = Math.abs(hitZ - aabb.minZ);
    const dMaxZ = Math.abs(hitZ - aabb.maxZ);
    const minD = Math.min(dMinX, dMaxX, dMinZ, dMaxZ);

    if (minD === dMinX) return { nx: -1, nz: 0 };
    if (minD === dMaxX) return { nx: 1, nz: 0 };
    if (minD === dMinZ) return { nx: 0, nz: -1 };
    return { nx: 0, nz: 1 };
  }

  private handleCombatEvent(
    ev: CombatEventPacket,
    inBatch: boolean,
    onCoverImpact?: CoverImpactCallback
  ): void {
    if (ev.kind === 'TRACER' && ev.toX !== undefined && ev.toZ !== undefined) {
      const dx = ev.toX - ev.fromX;
      const dz = ev.toZ - ev.fromZ;
      const len = Math.max(Math.hypot(dx, dz), 1e-4);
      const dirX = dx / len;
      const dirZ = dz / len;
      const yaw = Math.atan2(dirZ, dirX);

      if (ev.weaponId === 'mono_blade') {
        this.spawnMeleeSlash(ev.fromX, ev.fromZ, yaw);
        return;
      }

      // 1. Crisp tracer ribbon
      const tracer = this.acquireTracer();
      let color = 0xffc266;
      let width = 1.0;
      let life = 0.095;

      if (ev.weaponId === 'helios_rail') {
        color = 0xbef8ff;
        width = 1.65;
        life = 0.14;
      } else if (ev.weaponId === 'drone_pulse' || ev.weaponId === 'airlock_turret') {
        color = 0xff3b58;
        width = 1.25;
        life = 0.11;
      } else if (ev.weaponId === 'breacher_shotgun') {
        color = 0xffb347;
        width = 0.9;
        life = 0.08;
      } else if (ev.weaponId === 'kestrel_ar') {
        color = 0xffcc70;
        width = 1.15;
        life = 0.1;
      }

      tracer.active = true;
      tracer.lifeSec = life;
      tracer.maxLifeSec = life;
      tracer.baseOpacity = 0.95;
      tracer.mat.color.setHex(color);
      tracer.mat.opacity = 0.95;
      tracer.mesh.position.set(
        (ev.fromX + ev.toX) * 0.5,
        AIM_PLANE_Y,
        (ev.fromZ + ev.toZ) * 0.5
      );
      tracer.mesh.rotation.set(0, -yaw, 0);
      tracer.mesh.scale.set(len, 1, width);
      tracer.mesh.visible = true;

      // 2. Deduplicated directional muzzle flash + dry gunsmoke + brass casing
      const muzzleKey = `${ev.sourceId}:${ev.weaponId ?? 'default'}`;
      if (!inBatch || !this.firedMuzzlesBatch.has(muzzleKey)) {
        this.firedMuzzlesBatch.add(muzzleKey);
        this.spawnMuzzleFlash(ev.fromX, ev.fromZ, yaw, ev.weaponId);

        if (isBallisticWeapon(ev.weaponId)) {
          this.spawnGunsmoke(ev.fromX, ev.fromZ, dirX, dirZ, ev.weaponId);
          this.spawnBrassCasing(ev.fromX, ev.fromZ, dirX, dirZ, ev.weaponId);
        }
      }

      // 3. Client-side cover/concrete impact detection when tracer terminates on solid cover
      if (this.solidGrid && !this.isCoLocatedWithEntityHit(ev.toX, ev.toZ)) {
        const hit = this.solidGrid.castBulletRay(
          ev.fromX,
          ev.fromZ,
          dirX,
          dirZ,
          len + 0.12
        );
        if (hit && Math.abs(hit.dist - len) <= 0.16) {
          const { nx, nz } = this.computeBlockNormal(
            hit.x,
            hit.z,
            hit.blockId,
            -dirX,
            -dirZ
          );
          this.spawnCoverImpact(hit.x, hit.z, nx, nz, ev.weaponId);
          onCoverImpact?.(hit.x, hit.z, ev.weaponId);
        }
      }
    } else if (ev.kind === 'HIT_CONFIRM' || ev.kind === 'DAMAGE_TAKEN') {
      if (ev.isShieldHit) {
        this.spawnShieldCrack(ev.fromX, ev.fromZ);
      } else {
        this.spawnHpImpact(ev.fromX, ev.fromZ, ev.kind === 'DAMAGE_TAKEN');
      }
    } else if (ev.kind === 'OS_VFX') {
      const b = this.acquireBurst();
      b.active = true;
      b.mesh.geometry = OS_RING_GEO;
      b.mat.color.setHex(0x38bdf8);
      b.mat.wireframe = false;
      b.mat.opacity = 0.85;
      b.mesh.position.set(ev.fromX, 0.18, ev.fromZ);
      b.mesh.rotation.set(0, 0, 0);
      b.mesh.scale.set(1, 1, 1);
      b.mesh.visible = true;
      b.lifeSec = 0.45;
      b.maxLifeSec = 0.45;
      b.startScale = 1;
      b.expandRate = 18.0;
      b.baseOpacity = 0.85;
      b.scaleY = false;
    }
  }

  private spawnMeleeSlash(x: number, z: number, yaw: number): void {
    const b = this.acquireBurst();
    b.active = true;
    b.mesh.geometry = MELEE_SLASH_GEO;
    b.mat.color.setHex(0xbef8ff);
    b.mat.wireframe = false;
    b.mat.opacity = 0.92;
    b.mesh.position.set(x, AIM_PLANE_Y, z);
    b.mesh.rotation.set(0, -yaw, 0);
    b.mesh.scale.set(1.0, 1, 1.0);
    b.mesh.visible = true;
    b.lifeSec = 0.12;
    b.maxLifeSec = 0.12;
    b.startScale = 1.0;
    b.expandRate = 2.8;
    b.baseOpacity = 0.92;
    b.scaleY = false;
  }

  private spawnMuzzleFlash(x: number, z: number, yaw: number, weaponId?: string): void {
    const f = this.acquireFlash();
    let coreHex = 0xfff8de;
    let flareHex = 0xff9633;
    let scale = 1.0;
    let life = 0.058;

    if (weaponId === 'breacher_shotgun') {
      scale = 1.55;
      life = 0.075;
      flareHex = 0xff7b29;
    } else if (weaponId === 'kestrel_ar') {
      scale = 1.18;
      life = 0.064;
    } else if (weaponId === 'vx9_smg') {
      scale = 0.92;
      life = 0.052;
    } else if (weaponId === 'sidearm_9mm') {
      scale = 0.8;
      life = 0.05;
    } else if (weaponId === 'helios_rail') {
      coreHex = 0xe8fdff;
      flareHex = 0x38bdf8;
      scale = 1.35;
      life = 0.08;
    } else if (weaponId === 'drone_pulse' || weaponId === 'airlock_turret') {
      coreHex = 0xffd6de;
      flareHex = 0xff2e4c;
      scale = 1.05;
      life = 0.065;
    }

    const jitter = 0.92 + Math.random() * 0.16;
    f.active = true;
    f.lifeSec = life;
    f.maxLifeSec = life;
    f.baseScale = scale * jitter;
    f.coreMat.color.setHex(coreHex);
    f.coreMat.opacity = 1.0;
    f.flareMat.color.setHex(flareHex);
    f.flareMat.opacity = 0.92;
    f.group.position.set(x, AIM_PLANE_Y, z);
    f.group.rotation.set(0, -yaw + (Math.random() - 0.5) * 0.14, 0);
    f.group.scale.set(f.baseScale, 1, f.baseScale);
    f.group.visible = true;
  }

  private spawnGunsmoke(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    weaponId?: string
  ): void {
    const count = weaponId === 'breacher_shotgun' ? 3 : 1;
    const perpX = -dirZ;
    const perpZ = dirX;

    for (let i = 0; i < count; i++) {
      const s = this.acquireSmoke();
      const spread = (Math.random() - 0.5) * (weaponId === 'breacher_shotgun' ? 1.4 : 0.6);
      const fwdSpeed = (weaponId === 'breacher_shotgun' ? 2.4 : 1.5) + Math.random() * 0.9;
      const life = (weaponId === 'breacher_shotgun' ? 0.34 : 0.24) + Math.random() * 0.08;

      s.active = true;
      s.lifeSec = life;
      s.maxLifeSec = life;
      s.startScale = weaponId === 'breacher_shotgun' ? 0.85 : 0.6;
      s.endScale = weaponId === 'breacher_shotgun' ? 2.3 : 1.55;
      s.maxOpacity = weaponId === 'breacher_shotgun' ? 0.3 : 0.22;
      s.vx = dirX * fwdSpeed + perpX * spread;
      s.vy = 0.45 + Math.random() * 0.35;
      s.vz = dirZ * fwdSpeed + perpZ * spread;
      s.drag = 5.2;

      s.mat.color.setHex(0x8893a0);
      s.mat.opacity = s.maxOpacity;
      s.mesh.position.set(
        x + dirX * (0.12 + i * 0.1),
        AIM_PLANE_Y + 0.02,
        z + dirZ * (0.12 + i * 0.1)
      );
      s.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      s.mesh.scale.setScalar(s.startScale);
      s.mesh.visible = true;
    }
  }

  private spawnBrassCasing(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    weaponId?: string
  ): void {
    const c = this.acquireCasing();
    // Eject right-perpendicular from weapon breech (slightly behind muzzle)
    const rightX = -dirZ;
    const rightZ = dirX;
    const ejectSpeed = 1.8 + Math.random() * 1.1;
    const backSpeed = -(0.5 + Math.random() * 0.5);

    c.active = true;
    c.bounced = false;
    c.lifeSec = 1.1;
    c.maxLifeSec = 1.1;
    c.vx = rightX * ejectSpeed + dirX * backSpeed;
    c.vy = 2.3 + Math.random() * 1.0;
    c.vz = rightZ * ejectSpeed + dirZ * backSpeed;
    c.rotVx = (Math.random() - 0.5) * 20;
    c.rotVy = (Math.random() - 0.5) * 24;
    c.rotVz = (Math.random() - 0.5) * 20;

    const isShotgun = weaponId === 'breacher_shotgun';
    c.mat.color.setHex(isShotgun ? 0xd94848 : 0xe8be54);
    c.mat.opacity = 1.0;
    c.mesh.position.set(x - dirX * 0.22, AIM_PLANE_Y - 0.04, z - dirZ * 0.22);
    c.mesh.rotation.set(0, Math.random() * Math.PI, 0);
    c.mesh.scale.setScalar(isShotgun ? 1.35 : 1.0);
    c.mesh.visible = true;
  }

  private spawnCoverImpact(
    x: number,
    z: number,
    nx: number,
    nz: number,
    weaponId?: string
  ): void {
    const baseAngle = Math.atan2(nz, nx);
    const isRail = weaponId === 'helios_rail';
    const isPlasma = weaponId === 'drone_pulse' || weaponId === 'airlock_turret';
    const sparkCount = weaponId === 'breacher_shotgun' ? 4 : 6;

    // Bright ricochet spark fan off the cover normal
    for (let i = 0; i < sparkCount; i++) {
      const sp = this.acquireSpark();
      const angle = baseAngle + (Math.random() - 0.5) * 1.35;
      const speed = 3.2 + Math.random() * 4.4;
      const life = 0.12 + Math.random() * 0.1;

      sp.active = true;
      sp.lifeSec = life;
      sp.maxLifeSec = life;
      sp.vx = Math.cos(angle) * speed;
      sp.vy = 1.6 + Math.random() * 2.4;
      sp.vz = Math.sin(angle) * speed;
      sp.gravity = -13.5;
      sp.drag = 4.2;
      sp.baseLen = 0.24 + Math.random() * 0.14;
      sp.baseWidth = 0.042;

      const color = isRail
        ? i % 2 === 0
          ? 0xbef8ff
          : 0x38bdf8
        : isPlasma
          ? i % 2 === 0
            ? 0xffccd6
            : 0xff2e4c
          : i % 2 === 0
            ? 0xfff0c2
            : 0xffa73b;

      sp.mat.color.setHex(color);
      sp.mat.opacity = 1.0;
      sp.mesh.position.set(x + nx * 0.04, AIM_PLANE_Y, z + nz * 0.04);
      sp.mesh.rotation.set(0, -angle, 0);
      sp.mesh.scale.set(sp.baseLen, 1, sp.baseWidth);
      sp.mesh.visible = true;
    }

    // Dry concrete chip/dust puff
    const dustCount = weaponId === 'breacher_shotgun' ? 1 : 2;
    for (let i = 0; i < dustCount; i++) {
      const s = this.acquireSmoke();
      const angle = baseAngle + (Math.random() - 0.5) * 0.9;
      const speed = 0.9 + Math.random() * 1.1;
      const life = 0.26 + Math.random() * 0.1;

      s.active = true;
      s.lifeSec = life;
      s.maxLifeSec = life;
      s.startScale = 0.65;
      s.endScale = 1.95;
      s.maxOpacity = 0.34;
      s.vx = Math.cos(angle) * speed;
      s.vy = 0.5 + Math.random() * 0.45;
      s.vz = Math.sin(angle) * speed;
      s.drag = 4.8;

      s.mat.color.setHex(0xa3adb8);
      s.mat.opacity = s.maxOpacity;
      s.mesh.position.set(x + nx * 0.06, AIM_PLANE_Y - 0.05, z + nz * 0.06);
      s.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      s.mesh.scale.setScalar(s.startScale);
      s.mesh.visible = true;
    }
  }

  private spawnShieldCrack(x: number, z: number): void {
    // 1. Fractured cyan hexagonal shield ring
    const ring = this.acquireBurst();
    ring.active = true;
    ring.mesh.geometry = SHIELD_HEX_GEO;
    ring.mat.color.setHex(0x38bdf8);
    ring.mat.wireframe = false;
    ring.mat.opacity = 0.95;
    ring.mesh.position.set(x, AIM_PLANE_Y + 0.03, z);
    ring.mesh.rotation.set(0, Math.random() * Math.PI, 0);
    ring.mesh.scale.set(0.85, 1, 0.85);
    ring.mesh.visible = true;
    ring.lifeSec = 0.19;
    ring.maxLifeSec = 0.19;
    ring.startScale = 0.85;
    ring.expandRate = 6.2;
    ring.baseOpacity = 0.95;
    ring.scaleY = false;

    // 2. Bright cyan-white inner core flash
    const core = this.acquireBurst();
    core.active = true;
    core.mesh.geometry = HIT_CORE_GEO;
    core.mat.color.setHex(0xc8f7ff);
    core.mat.wireframe = false;
    core.mat.opacity = 0.95;
    core.mesh.position.set(x, AIM_PLANE_Y + 0.02, z);
    core.mesh.rotation.set(0, Math.random() * Math.PI, 0);
    core.mesh.scale.set(0.9, 0.9, 0.9);
    core.mesh.visible = true;
    core.lifeSec = 0.09;
    core.maxLifeSec = 0.09;
    core.startScale = 0.9;
    core.expandRate = 3.5;
    core.baseOpacity = 0.95;
    core.scaleY = true;

    // 3. Radial electric arc shards
    const shardCount = 7;
    for (let i = 0; i < shardCount; i++) {
      const sp = this.acquireSpark();
      const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = 3.6 + Math.random() * 2.8;
      const life = 0.13 + Math.random() * 0.06;

      sp.active = true;
      sp.lifeSec = life;
      sp.maxLifeSec = life;
      sp.vx = Math.cos(angle) * speed;
      sp.vy = 0.6 + Math.random() * 1.1;
      sp.vz = Math.sin(angle) * speed;
      sp.gravity = -3.0;
      sp.drag = 6.5;
      sp.baseLen = 0.3 + Math.random() * 0.14;
      sp.baseWidth = 0.048;

      sp.mat.color.setHex(i % 2 === 0 ? 0xa5f3fc : 0x38bdf8);
      sp.mat.opacity = 1.0;
      sp.mesh.position.set(x, AIM_PLANE_Y + 0.02, z);
      sp.mesh.rotation.set(0, -angle, 0);
      sp.mesh.scale.set(sp.baseLen, 1, sp.baseWidth);
      sp.mesh.visible = true;
    }
  }

  private spawnHpImpact(x: number, z: number, isLocalDamage: boolean): void {
    // 1. Tight crimson-amber kinetic burst core
    const core = this.acquireBurst();
    core.active = true;
    core.mesh.geometry = HIT_CORE_GEO;
    core.mat.color.setHex(isLocalDamage ? 0xff2e4c : 0xff5a36);
    core.mat.wireframe = false;
    core.mat.opacity = 0.95;
    core.mesh.position.set(x, AIM_PLANE_Y + 0.02, z);
    core.mesh.rotation.set(Math.random() * 2, Math.random() * 2, 0);
    core.mesh.scale.set(1.0, 1.0, 1.0);
    core.mesh.visible = true;
    core.lifeSec = 0.14;
    core.maxLifeSec = 0.14;
    core.startScale = 1.0;
    core.expandRate = 4.4;
    core.baseOpacity = 0.95;
    core.scaleY = true;

    // 2. Sharp crimson/orange kinetic shards
    const shardCount = 6;
    for (let i = 0; i < shardCount; i++) {
      const sp = this.acquireSpark();
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.8 + Math.random() * 3.4;
      const life = 0.13 + Math.random() * 0.08;

      sp.active = true;
      sp.lifeSec = life;
      sp.maxLifeSec = life;
      sp.vx = Math.cos(angle) * speed;
      sp.vy = 1.2 + Math.random() * 1.8;
      sp.vz = Math.sin(angle) * speed;
      sp.gravity = -11.5;
      sp.drag = 5.0;
      sp.baseLen = 0.24 + Math.random() * 0.12;
      sp.baseWidth = 0.052;

      sp.mat.color.setHex(i % 2 === 0 ? 0xff2e4c : 0xff8c33);
      sp.mat.opacity = 1.0;
      sp.mesh.position.set(x, AIM_PLANE_Y, z);
      sp.mesh.rotation.set(0, -angle, 0);
      sp.mesh.scale.set(sp.baseLen, 1, sp.baseWidth);
      sp.mesh.visible = true;
    }
  }

  public syncIntelPings(pings: IntelPingPacket[], nowServerTime: number): void {
    for (const p of pings) {
      const key = `${p.kind}:${p.entityId ?? `${Math.round(p.x * 2)},${Math.round(p.z * 2)}`}`;
      const existing = this.pings.get(key);
      if (existing) {
        existing.mesh.position.set(p.x, 1.0, p.z);
        existing.expiresAtMs = p.expiresAtServerTime;
      } else {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xff2e4c,
          wireframe: true,
          transparent: true,
          opacity: 0.9,
        });
        const mesh = new THREE.Mesh(INTEL_PING_GEO, mat);
        mesh.position.set(p.x, 1.0, p.z);
        this.group.add(mesh);
        this.pings.set(key, { mesh, mat, expiresAtMs: p.expiresAtServerTime });
      }
    }

    for (const [key, entry] of this.pings) {
      if (entry.expiresAtMs <= nowServerTime) {
        this.group.remove(entry.mesh);
        entry.mat.dispose();
        this.pings.delete(key);
      }
    }
  }

  public spawnSandevistanGhost(dtSec: number, x: number, z: number, yaw: number): void {
    this.ghostTimerSec -= dtSec;
    if (this.ghostTimerSec > 0) return;
    this.ghostTimerSec = 0.08;

    const b = this.acquireBurst();
    b.active = true;
    b.mesh.geometry = SANDE_GHOST_GEO;
    b.mat.color.setHex(0x38bdf8);
    b.mat.wireframe = true;
    b.mat.opacity = 0.4;
    b.mesh.position.set(x, 0.65, z);
    b.mesh.rotation.set(0, -yaw, 0);
    b.mesh.scale.set(1, 1, 1);
    b.mesh.visible = true;
    b.lifeSec = 0.28;
    b.maxLifeSec = 0.28;
    b.startScale = 1;
    b.expandRate = 0;
    b.baseOpacity = 0.4;
    b.scaleY = false;
  }

  public clear(): void {
    for (const t of this.tracers) {
      t.active = false;
      t.mesh.visible = false;
    }
    for (const f of this.flashes) {
      f.active = false;
      f.group.visible = false;
    }
    for (const sp of this.sparks) {
      sp.active = false;
      sp.mesh.visible = false;
    }
    for (const s of this.smokes) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const c of this.casings) {
      c.active = false;
      c.mesh.visible = false;
    }
    for (const b of this.bursts) {
      b.active = false;
      b.mesh.visible = false;
    }
    for (const p of this.pings.values()) {
      this.group.remove(p.mesh);
      p.mat.dispose();
    }
    this.pings.clear();
    this.ghostTimerSec = 0;
  }

  public update(dtSec: number): void {
    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      if (!t.active) continue;
      t.lifeSec -= dtSec;
      if (t.lifeSec <= 0) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        t.mat.opacity = (t.lifeSec / t.maxLifeSec) * t.baseOpacity;
      }
    }

    for (let i = 0; i < this.flashes.length; i++) {
      const f = this.flashes[i];
      if (!f.active) continue;
      f.lifeSec -= dtSec;
      if (f.lifeSec <= 0) {
        f.active = false;
        f.group.visible = false;
      } else {
        const ratio = f.lifeSec / f.maxLifeSec;
        const sc = f.baseScale * (0.55 + ratio * 0.55);
        f.group.scale.set(sc, 1, sc);
        f.coreMat.opacity = ratio;
        f.flareMat.opacity = ratio * 0.92;
      }
    }

    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.lifeSec -= dtSec;
      if (sp.lifeSec <= 0) {
        sp.active = false;
        sp.mesh.visible = false;
      } else {
        const damp = Math.exp(-sp.drag * dtSec);
        sp.vx *= damp;
        sp.vz *= damp;
        sp.vy += sp.gravity * dtSec;

        sp.mesh.position.x += sp.vx * dtSec;
        sp.mesh.position.y = Math.max(0.03, sp.mesh.position.y + sp.vy * dtSec);
        sp.mesh.position.z += sp.vz * dtSec;

        const ratio = sp.lifeSec / sp.maxLifeSec;
        sp.mesh.scale.set(sp.baseLen * (0.35 + ratio * 0.85), 1, sp.baseWidth);
        sp.mat.opacity = ratio;
      }
    }

    for (let i = 0; i < this.smokes.length; i++) {
      const s = this.smokes[i];
      if (!s.active) continue;
      s.lifeSec -= dtSec;
      if (s.lifeSec <= 0) {
        s.active = false;
        s.mesh.visible = false;
      } else {
        const damp = Math.exp(-s.drag * dtSec);
        s.vx *= damp;
        s.vz *= damp;
        s.mesh.position.x += s.vx * dtSec;
        s.mesh.position.y += s.vy * dtSec;
        s.mesh.position.z += s.vz * dtSec;

        const progress = 1 - s.lifeSec / s.maxLifeSec;
        const sc = s.startScale + (s.endScale - s.startScale) * progress;
        s.mesh.scale.setScalar(sc);
        s.mat.opacity = (1 - progress) * s.maxOpacity;
      }
    }

    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      if (!c.active) continue;
      c.lifeSec -= dtSec;
      if (c.lifeSec <= 0) {
        c.active = false;
        c.mesh.visible = false;
      } else {
        if (!c.bounced || c.mesh.position.y > FLOOR_CASING_Y || Math.abs(c.vy) > 0.05) {
          c.vy -= 14.5 * dtSec;
          c.mesh.position.x += c.vx * dtSec;
          c.mesh.position.y += c.vy * dtSec;
          c.mesh.position.z += c.vz * dtSec;

          c.mesh.rotation.x += c.rotVx * dtSec;
          c.mesh.rotation.y += c.rotVy * dtSec;
          c.mesh.rotation.z += c.rotVz * dtSec;

          if (c.mesh.position.y <= FLOOR_CASING_Y) {
            c.mesh.position.y = FLOOR_CASING_Y;
            if (!c.bounced) {
              c.bounced = true;
              c.vy = Math.abs(c.vy) * 0.34;
              c.vx *= 0.48;
              c.vz *= 0.48;
              c.rotVx *= 0.4;
              c.rotVy *= 0.4;
              c.rotVz *= 0.4;
            } else {
              c.vy = 0;
              c.vx = 0;
              c.vz = 0;
              c.rotVx = 0;
              c.rotVy = 0;
              c.rotVz = 0;
              c.mesh.rotation.x = 0;
              c.mesh.rotation.z = 0;
            }
          }
        }

        // Fade smoothly during final 0.35s on the floor
        if (c.lifeSec < 0.35) {
          c.mat.opacity = c.lifeSec / 0.35;
        }
      }
    }

    for (let i = 0; i < this.bursts.length; i++) {
      const b = this.bursts[i];
      if (!b.active) continue;
      b.lifeSec -= dtSec;
      if (b.lifeSec <= 0) {
        b.active = false;
        b.mesh.visible = false;
      } else {
        const s = b.startScale + (b.maxLifeSec - b.lifeSec) * b.expandRate;
        b.mesh.scale.set(s, b.scaleY ? s : 1, s);
        b.mat.opacity = (b.lifeSec / b.maxLifeSec) * b.baseOpacity;
      }
    }

    for (const p of this.pings.values()) {
      p.mesh.rotation.y += dtSec * 3.0;
    }
  }
}
