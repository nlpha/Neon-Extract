import * as THREE from 'three';
import type { CombatEventPacket, IntelPingPacket } from '@neon-extract/shared';
import { AIM_PLANE_Y } from './CameraController.js';

interface ActiveTracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  lifeSec: number;
  maxLifeSec: number;
}

interface ActiveBurst {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  lifeSec: number;
  maxLifeSec: number;
  expandRate: number;
}

interface ActivePing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  expiresAtMs: number;
}

// Shared static geometries (never disposed per VFX instance)
const TRACER_RIBBON_GEO = new THREE.PlaneGeometry(1, 0.045);
TRACER_RIBBON_GEO.rotateX(-Math.PI / 2);

const HIT_SPHERE_GEO = new THREE.SphereGeometry(0.22, 8, 8);

const OS_RING_GEO = new THREE.RingGeometry(0.4, 0.65, 24);
OS_RING_GEO.rotateX(-Math.PI / 2);

const SANDE_GHOST_GEO = new THREE.CylinderGeometry(0.32, 0.36, 1.1, 8);

const INTEL_PING_GEO = new THREE.OctahedronGeometry(0.55, 0);

export class VfxManager {
  public readonly group = new THREE.Group();
  private tracers: ActiveTracer[] = [];
  private bursts: ActiveBurst[] = [];
  private pings = new Map<string, ActivePing>();
  private ghostTimerSec = 0;

  public spawnCombatEvent(ev: CombatEventPacket): void {
    if (ev.kind === 'TRACER' && ev.toX !== undefined && ev.toZ !== undefined) {
      const dx = ev.toX - ev.fromX;
      const dz = ev.toZ - ev.fromZ;
      const len = Math.max(Math.hypot(dx, dz), 1e-4);
      const color =
        ev.weaponId === 'drone_pulse' || ev.weaponId === 'airlock_turret'
          ? 0xff2e4c
          : 0xff9633;
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(TRACER_RIBBON_GEO, mat);
      mesh.position.set((ev.fromX + ev.toX) * 0.5, AIM_PLANE_Y, (ev.fromZ + ev.toZ) * 0.5);
      mesh.rotation.y = -Math.atan2(dz, dx);
      mesh.scale.set(len, 1, 1);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.tracers.push({ mesh, mat, lifeSec: 0.11, maxLifeSec: 0.11 });
    } else if (ev.kind === 'HIT_CONFIRM' || ev.kind === 'DAMAGE_TAKEN') {
      const color = ev.isShieldHit
        ? 0x38bdf8
        : ev.kind === 'HIT_CONFIRM'
          ? 0xff9633
          : 0xff2e4c;
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new THREE.Mesh(HIT_SPHERE_GEO, mat);
      mesh.position.set(ev.fromX, AIM_PLANE_Y, ev.fromZ);
      this.group.add(mesh);
      this.bursts.push({ mesh, mat, lifeSec: 0.16, maxLifeSec: 0.16, expandRate: 3.5 });
    } else if (ev.kind === 'OS_VFX') {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(OS_RING_GEO, mat);
      mesh.position.set(ev.fromX, 0.18, ev.fromZ);
      this.group.add(mesh);
      this.bursts.push({ mesh, mat, lifeSec: 0.45, maxLifeSec: 0.45, expandRate: 18.0 });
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

    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.4,
      wireframe: true,
    });
    const mesh = new THREE.Mesh(SANDE_GHOST_GEO, mat);
    mesh.position.set(x, 0.65, z);
    mesh.rotation.y = -yaw;
    this.group.add(mesh);
    this.bursts.push({ mesh, mat, lifeSec: 0.28, maxLifeSec: 0.28, expandRate: 0 });
  }

  public clear(): void {
    for (const t of this.tracers) {
      this.group.remove(t.mesh);
      t.mat.dispose();
    }
    this.tracers.length = 0;

    for (const b of this.bursts) {
      this.group.remove(b.mesh);
      b.mat.dispose();
    }
    this.bursts.length = 0;

    for (const p of this.pings.values()) {
      this.group.remove(p.mesh);
      p.mat.dispose();
    }
    this.pings.clear();
    this.ghostTimerSec = 0;
  }

  public update(dtSec: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.lifeSec -= dtSec;
      if (t.lifeSec <= 0) {
        this.group.remove(t.mesh);
        t.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        t.mat.opacity = t.lifeSec / t.maxLifeSec;
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.lifeSec -= dtSec;
      if (b.lifeSec <= 0) {
        this.group.remove(b.mesh);
        b.mat.dispose();
        this.bursts.splice(i, 1);
      } else {
        const s = 1 + (b.maxLifeSec - b.lifeSec) * b.expandRate;
        b.mesh.scale.set(s, 1, s);
        b.mat.opacity = (b.lifeSec / b.maxLifeSec) * 0.85;
      }
    }

    for (const p of this.pings.values()) {
      p.mesh.rotation.y += dtSec * 3.0;
    }
  }
}
