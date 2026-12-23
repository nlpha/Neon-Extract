import * as THREE from 'three';
import { createDustWispTexture } from '../textures/propTextures.js';
import type { DustWispEntry, LightAnchor, MapResourceTracker } from './MeshGeometryUtils.js';

export interface LightPoolSpec {
  maxCount: number;
  color: number;
  intensity: number;
  distance: number;
  decay: number;
}

export class AtmosphereController {
  public readonly sodiumAnchors: LightAnchor[] = [];
  public readonly vaultAnchors: LightAnchor[] = [];
  public readonly sodiumLightPool: THREE.PointLight[] = [];
  public readonly vaultLightPool: THREE.PointLight[] = [];

  private readonly anchorDistScratch: number[] = [];
  private readonly chosenIndicesScratch: number[] = [];
  private lastLightFocusX = Number.NaN;
  private lastLightFocusZ = Number.NaN;
  private dustTimeSec = 0;
  private dustWisps: DustWispEntry[] = [];

  public initLightPools(
    group: THREE.Group,
    opts: { sodium: LightPoolSpec; vault: LightPoolSpec }
  ): void {
    const populate = (
      anchors: readonly LightAnchor[],
      pool: THREE.PointLight[],
      spec: LightPoolSpec
    ): void => {
      const count = Math.min(spec.maxCount, anchors.length);
      for (let i = 0; i < count; i++) {
        const pt = new THREE.PointLight(spec.color, spec.intensity, spec.distance, spec.decay);
        group.add(pt);
        pool.push(pt);
      }
    };
    populate(this.sodiumAnchors, this.sodiumLightPool, opts.sodium);
    populate(this.vaultAnchors, this.vaultLightPool, opts.vault);
  }

  private assignClosestLights(
    anchors: LightAnchor[],
    pool: THREE.PointLight[],
    focusX: number,
    focusZ: number
  ): void {
    if (pool.length === 0 || anchors.length === 0) return;
    this.anchorDistScratch.length = anchors.length;
    for (let i = 0; i < anchors.length; i++) {
      const dx = anchors[i].x - focusX;
      const dz = anchors[i].z - focusZ;
      this.anchorDistScratch[i] = dx * dx + dz * dz;
    }

    this.chosenIndicesScratch.length = 0;
    for (let k = 0; k < pool.length; k++) {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        if (this.chosenIndicesScratch.includes(i)) continue;
        if (this.anchorDistScratch[i] < bestDist) {
          bestDist = this.anchorDistScratch[i];
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        this.chosenIndicesScratch.push(bestIdx);
        const a = anchors[bestIdx];
        pool[k].position.set(a.x, a.y, a.z);
      }
    }
  }

  public updatePooledLights(focusX: number, focusZ: number): void {
    if (
      Math.abs(focusX - this.lastLightFocusX) < 1.5 &&
      Math.abs(focusZ - this.lastLightFocusZ) < 1.5
    ) {
      return;
    }
    this.lastLightFocusX = focusX;
    this.lastLightFocusZ = focusZ;
    this.assignClosestLights(this.sodiumAnchors, this.sodiumLightPool, focusX, focusZ);
    this.assignClosestLights(this.vaultAnchors, this.vaultLightPool, focusX, focusZ);
  }

  public buildDustWisps(group: THREE.Group, tracker: MapResourceTracker): void {
    const wispTex = tracker.trackTex(createDustWispTexture());
    const sharedGeo = tracker.trackGeo(new THREE.PlaneGeometry(1, 1));
    sharedGeo.rotateX(-Math.PI / 2);

    const wispMats = [0.035, 0.042, 0.05].map((opacity) =>
      tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x7d8b99,
          map: wispTex,
          transparent: true,
          opacity,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      )
    );

    let s = 0x09e15912;
    const rand = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < 12; i++) {
      const size = 8.0 + rand() * 4.5;
      const aspect = 0.65 + rand() * 0.35;
      const mat = wispMats[i % wispMats.length];
      const mesh = new THREE.Mesh(sharedGeo, mat);
      const y = 0.55 + rand() * 1.1;
      mesh.scale.set(size, 1, size * aspect);
      mesh.position.set((rand() - 0.5) * 56, y, (rand() - 0.5) * 56);
      mesh.rotation.y = rand() * Math.PI * 2;
      mesh.frustumCulled = false;
      group.add(mesh);

      this.dustWisps.push({
        mesh,
        baseY: y,
        vx: 0.42 + rand() * 0.3,
        vz: 0.14 + rand() * 0.1,
        rotSpeed: (rand() - 0.5) * 0.06,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  public updateAtmosphere(dtSec: number, focusX: number, focusZ: number): void {
    this.updatePooledLights(focusX, focusZ);
    this.dustTimeSec += dtSec;

    const wispSpan = 56;
    const wispMinX = focusX - 28;
    const wispMinZ = focusZ - 28;
    for (const w of this.dustWisps) {
      let wx = w.mesh.position.x + w.vx * dtSec;
      let wz = w.mesh.position.z + w.vz * dtSec;
      wx = ((((wx - wispMinX) % wispSpan) + wispSpan) % wispSpan) + wispMinX;
      wz = ((((wz - wispMinZ) % wispSpan) + wispSpan) % wispSpan) + wispMinZ;
      w.mesh.position.set(
        wx,
        w.baseY + Math.sin(this.dustTimeSec * 0.55 + w.phase) * 0.12,
        wz
      );
      w.mesh.rotation.y += w.rotSpeed * dtSec;
    }
  }

  public clear(): void {
    this.dustWisps.length = 0;
  }
}
