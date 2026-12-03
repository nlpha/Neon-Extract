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
  expiresAtMs: number;
}

const TRACER_RIBBON_GEO = new THREE.PlaneGeometry(1, 0.045);
TRACER_RIBBON_GEO.rotateX(-Math.PI / 2);

export class VfxManager {
  public readonly group = new THREE.Group();
  private tracers: ActiveTracer[] = [];
  private bursts: ActiveBurst[] = [];
  private pings: ActivePing[] = [];
  private ghostTimerSec = 0;

  public spawnCombatEvent(ev: CombatEventPacket): void {
    if (ev.kind === 'TRACER' && ev.toX !== undefined && ev.toZ !== undefined) {
      const dx = ev.toX - ev.fromX;
      const dz = ev.toZ - ev.fromZ;
      const len = Math.max(Math.hypot(dx, dz), 1e-4);
      const color = ev.weaponId === 'drone_pulse' ? 0xff2e4c : 0xff9633;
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
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), mat);
      mesh.position.set(ev.fromX, AIM_PLANE_Y, ev.fromZ);
      this.group.add(mesh);
      this.bursts.push({ mesh, mat, lifeSec: 0.16, maxLifeSec: 0.16, expandRate: 3.5 });
    } else if (ev.kind === 'OS_VFX') {
      const color = 0x38bdf8;
      const geo = new THREE.RingGeometry(0.4, 0.65, 24);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(ev.fromX, 0.18, ev.fromZ);
      this.group.add(mesh);
      this.bursts.push({ mesh, mat, lifeSec: 0.45, maxLifeSec: 0.45, expandRate: 18.0 });
    }
  }

  public syncIntelPings(pings: IntelPingPacket[], nowServerTime: number): void {
    for (const p of pings) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff2e4c,
        wireframe: true,
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), mat);
      mesh.position.set(p.x, 1.0, p.z);
      this.group.add(mesh);
      this.pings.push({ mesh, expiresAtMs: p.expiresAtServerTime });
    }

    for (let i = this.pings.length - 1; i >= 0; i--) {
      if (this.pings[i].expiresAtMs <= nowServerTime) {
        this.group.remove(this.pings[i].mesh);
        this.pings[i].mesh.geometry.dispose();
        (this.pings[i].mesh.material as THREE.Material).dispose();
        this.pings.splice(i, 1);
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
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 1.1, 8), mat);
    mesh.position.set(x, 0.65, z);
    mesh.rotation.y = -yaw;
    this.group.add(mesh);
    this.bursts.push({ mesh, mat, lifeSec: 0.28, maxLifeSec: 0.28, expandRate: 0 });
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
        b.mesh.geometry.dispose();
        b.mat.dispose();
        this.bursts.splice(i, 1);
      } else {
        const s = 1 + (b.maxLifeSec - b.lifeSec) * b.expandRate;
        b.mesh.scale.set(s, 1, s);
        b.mat.opacity = (b.lifeSec / b.maxLifeSec) * 0.85;
      }
    }

    for (const p of this.pings) {
      p.mesh.rotation.y += dtSec * 3.0;
    }
  }
}
