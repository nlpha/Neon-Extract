import * as THREE from 'three';
import {
  getBlockAABB,
  type AABB2D,
  type ExtractionZoneState,
  type MapDefinition,
} from '@neon-extract/shared';
import {
  createCutawayTrimMaterial,
  createCyberpunkWorldMaterial,
  type SharedShaderUniforms,
} from './Shaders.js';

interface ExtractVisual {
  zoneId: string;
  x: number;
  z: number;
  radius: number;
  ringMesh: THREE.Mesh;
  beaconMesh: THREE.Mesh;
  beaconMat: THREE.MeshBasicMaterial;
}

interface FullWallEntry {
  aabb: AABB2D;
  height: number;
  cutFactor: number;
}

function segmentIntersectsAABB3D(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number
): boolean {
  let tmin = 0;
  let tmax = 1;

  const checkAxis = (start: number, delta: number, bmin: number, bmax: number): boolean => {
    if (Math.abs(delta) < 1e-8) {
      return start >= bmin && start <= bmax;
    }
    const inv = 1 / delta;
    let t1 = (bmin - start) * inv;
    let t2 = (bmax - start) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  return (
    checkAxis(p0.x, p1.x - p0.x, minX, maxX) &&
    checkAxis(p0.y, p1.y - p0.y, minY, maxY) &&
    checkAxis(p0.z, p1.z - p0.z, minZ, maxZ)
  );
}

export class MapRenderer {
  public readonly group = new THREE.Group();
  private extractVisuals: ExtractVisual[] = [];
  private fullWallEntries: FullWallEntry[] = [];
  private cutFactorAttr: THREE.InstancedBufferAttribute | null = null;
  private readonly tmpLookPoint = new THREE.Vector3();

  constructor(map: MapDefinition, sharedUniforms: SharedShaderUniforms) {
    this.buildGround(map, sharedUniforms);
    this.buildBlocks(map, sharedUniforms);
    this.buildZones(map);
  }

  private buildGround(map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
    // Procedural dark asphalt grid texture
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0d1320';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.08)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(map.bounds.width / 16, map.bounds.depth / 16);

    const groundGeo = new THREE.PlaneGeometry(map.bounds.width, map.bounds.depth);
    groundGeo.rotateX(-Math.PI / 2);

    const groundMat = createCyberpunkWorldMaterial({
      color: 0xffffff,
      map: tex,
      roughness: 0.9,
      metalness: 0.1,
      cutaway: false,
      fovDimFactor: 0.36,
      sharedUniforms,
    });

    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Outer perimeter containment wall visual
    const hw = map.bounds.width * 0.5;
    const hd = map.bounds.depth * 0.5;
    const borderMat = createCyberpunkWorldMaterial({
      color: 0x0b101b,
      emissive: 0xff2a85,
      emissiveIntensity: 0.35,
      roughness: 0.7,
      cutaway: true,
      useInstanceCutaway: false,
      fovDimFactor: 0.45,
      sharedUniforms,
    });
    const wallSpecs: Array<[number, number, number, number]> = [
      [0, -hd - 1, map.bounds.width + 4, 2],
      [0, hd + 1, map.bounds.width + 4, 2],
      [-hw - 1, 0, 2, map.bounds.depth],
      [hw + 1, 0, 2, map.bounds.depth],
    ];
    for (const [bx, bz, bw, bd] of wallSpecs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, 5, bd), borderMat);
      m.position.set(bx, 2.5, bz);
      this.group.add(m);
    }
  }

  private buildBlocks(map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
    const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
    const lowCovers = map.blocks.filter((b) => b.coverType === 'LOW_COVER');

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();

    if (fullWalls.length > 0) {
      const wallMat = createCyberpunkWorldMaterial({
        color: 0x1a2436,
        roughness: 0.68,
        metalness: 0.35,
        cutaway: true,
        useInstanceCutaway: true,
        fovDimFactor: 0.32,
        sharedUniforms,
      });

      const cutArray = new Float32Array(fullWalls.length);
      this.cutFactorAttr = new THREE.InstancedBufferAttribute(cutArray, 1);
      this.cutFactorAttr.setUsage(THREE.DynamicDrawUsage);

      const wallGeo = unitBox.clone();
      wallGeo.setAttribute('aCutFactor', this.cutFactorAttr);
      const trimGeo = unitBox.clone();
      trimGeo.setAttribute('aCutFactor', this.cutFactorAttr);

      const inst = new THREE.InstancedMesh(wallGeo, wallMat, fullWalls.length);
      const neonTrimMat = createCutawayTrimMaterial(0x00f0ff, sharedUniforms);
      const trimInst = new THREE.InstancedMesh(trimGeo, neonTrimMat, fullWalls.length);

      this.fullWallEntries = fullWalls.map((b) => ({
        aabb: getBlockAABB(b),
        height: b.visualHeight,
        cutFactor: 0,
      }));

      fullWalls.forEach((b, idx) => {
        dummy.position.set(b.x, b.visualHeight * 0.5, b.z);
        dummy.rotation.set(0, b.rotationY, 0);
        dummy.scale.set(b.width, b.visualHeight, b.depth);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);

        // Glowing cyberpunk cornice ring near top of building
        dummy.position.set(b.x, Math.min(b.visualHeight - 0.5, 4.2), b.z);
        dummy.scale.set(b.width + 0.12, 0.18, b.depth + 0.12);
        dummy.updateMatrix();
        trimInst.setMatrixAt(idx, dummy.matrix);
      });

      inst.instanceMatrix.needsUpdate = true;
      trimInst.instanceMatrix.needsUpdate = true;
      this.group.add(inst, trimInst);
    }

    if (lowCovers.length > 0) {
      const coverMat = createCyberpunkWorldMaterial({
        color: 0x2a3852,
        roughness: 0.55,
        metalness: 0.45,
        cutaway: false,
        fovDimFactor: 0.35,
        sharedUniforms,
      });

      const inst = new THREE.InstancedMesh(unitBox, coverMat, lowCovers.length);
      const stripMat = new THREE.MeshBasicMaterial({ color: 0xff9d00 });
      const stripInst = new THREE.InstancedMesh(unitBox, stripMat, lowCovers.length);

      lowCovers.forEach((b, idx) => {
        dummy.position.set(b.x, b.visualHeight * 0.5, b.z);
        dummy.rotation.set(0, b.rotationY, 0);
        dummy.scale.set(b.width, b.visualHeight, b.depth);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(b.x, b.visualHeight - 0.15, b.z);
        dummy.scale.set(b.width + 0.06, 0.1, b.depth + 0.06);
        dummy.updateMatrix();
        stripInst.setMatrixAt(idx, dummy.matrix);
      });

      inst.instanceMatrix.needsUpdate = true;
      stripInst.instanceMatrix.needsUpdate = true;
      this.group.add(inst, stripInst);
    }
  }

  private buildZones(map: MapDefinition): void {
    for (const z of map.zones) {
      if (z.type === 'EXTRACTION_PAD') {
        const ringGeo = new THREE.RingGeometry(z.radius - 0.35, z.radius, 8);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xff9d00,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.position.set(z.x, 0.05, z.z);

        const padFillGeo = new THREE.CircleGeometry(z.radius - 0.35, 8);
        padFillGeo.rotateX(-Math.PI / 2);
        const padFill = new THREE.Mesh(
          padFillGeo,
          new THREE.MeshBasicMaterial({
            color: 0xff9d00,
            transparent: true,
            opacity: 0.12,
          })
        );
        padFill.position.set(z.x, 0.03, z.z);

        const beaconGeo = new THREE.CylinderGeometry(0.45, 0.9, 26, 12, 1, true);
        const beaconMat = new THREE.MeshBasicMaterial({
          color: 0xff9d00,
          transparent: true,
          opacity: 0.14,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
        beaconMesh.position.set(z.x, 13, z.z);

        this.group.add(ringMesh, padFill, beaconMesh);
        this.extractVisuals.push({
          zoneId: z.id,
          x: z.x,
          z: z.z,
          radius: z.radius,
          ringMesh,
          beaconMesh,
          beaconMat,
        });
      } else if (z.type === 'SPAWN_AIRLOCK') {
        const geo = new THREE.RingGeometry(z.radius - 0.2, z.radius, 6);
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color: 0x00ff9d,
            transparent: true,
            opacity: 0.45,
          })
        );
        mesh.position.set(z.x, 0.04, z.z);
        this.group.add(mesh);
      }
    }
  }

  public updateCutaway(
    dtSec: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    aimTargetPos?: THREE.Vector3
  ): void {
    if (!this.cutFactorAttr || this.fullWallEntries.length === 0) return;

    let hasLookPoint = false;
    if (aimTargetPos) {
      this.tmpLookPoint.copy(aimTargetPos).sub(playerPos);
      this.tmpLookPoint.y = 0;
      const len = this.tmpLookPoint.length();
      if (len > 0.1) {
        this.tmpLookPoint.multiplyScalar(Math.min(len, 3.5) / len).add(playerPos);
        this.tmpLookPoint.y = playerPos.y;
        hasLookPoint = true;
      }
    }

    const pad = 2.6;
    const camNearPad = 4.5;
    const damp = 1 - Math.exp(-6.5 * dtSec);
    let dirty = false;

    for (let i = 0; i < this.fullWallEntries.length; i++) {
      const entry = this.fullWallEntries[i];
      const b = entry.aabb;

      let occludes = segmentIntersectsAABB3D(
        cameraPos,
        playerPos,
        b.minX - pad,
        b.maxX + pad,
        0,
        entry.height + 1.5,
        b.minZ - pad,
        b.maxZ + pad
      );

      if (!occludes && hasLookPoint) {
        occludes = segmentIntersectsAABB3D(
          cameraPos,
          this.tmpLookPoint,
          b.minX - pad,
          b.maxX + pad,
          0,
          entry.height + 1.5,
          b.minZ - pad,
          b.maxZ + pad
        );
      }

      if (
        !occludes &&
        cameraPos.x >= b.minX - camNearPad &&
        cameraPos.x <= b.maxX + camNearPad &&
        cameraPos.z >= b.minZ - camNearPad &&
        cameraPos.z <= b.maxZ + camNearPad
      ) {
        occludes = true;
      }

      const target = occludes ? 1.0 : 0.0;
      const next = entry.cutFactor + (target - entry.cutFactor) * damp;
      if (Math.abs(next - entry.cutFactor) > 0.002) {
        entry.cutFactor = next < 0.005 && target === 0 ? 0 : next > 0.995 && target === 1 ? 1 : next;
        this.cutFactorAttr.setX(i, entry.cutFactor);
        dirty = true;
      }
    }

    if (dirty) {
      this.cutFactorAttr.needsUpdate = true;
    }
  }

  public updateExtractionZones(zones: ExtractionZoneState[], timeSec: number): void {
    for (const ev of this.extractVisuals) {
      const state = zones.find((z) => z.zoneId === ev.zoneId);
      const beaconActive = state?.beaconActive ?? false;
      if (beaconActive) {
        const pulse = 0.35 + 0.25 * Math.sin(timeSec * 8);
        ev.beaconMat.opacity = pulse;
        ev.beaconMat.color.setHex(0xff3300);
        ev.beaconMesh.scale.set(1.5, 1.0, 1.5);
      } else {
        ev.beaconMat.opacity = 0.1;
        ev.beaconMat.color.setHex(0xff9d00);
        ev.beaconMesh.scale.set(1.0, 1.0, 1.0);
      }
      ev.ringMesh.rotation.y = timeSec * 0.4;
    }
  }
}
