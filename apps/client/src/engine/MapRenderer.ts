import * as THREE from 'three';
import {
  getBlockAABB,
  type AABB2D,
  type ExtractionZoneState,
  type MapDefinition,
} from '@neon-extract/shared';
import {
  createAirlockPadTexture,
  createChevronStripTexture,
  createConcreteWallBumpMap,
  createConcreteWallRoughnessMap,
  createConcreteWallTexture,
  createDryAsphaltBumpMap,
  createDryAsphaltRoughnessMap,
  createDryAsphaltTexture,
  createDustWispTexture,
  createExtractionPadTexture,
  createLowCoverBumpMap,
  createLowCoverRoughnessMap,
  createLowCoverTexture,
  createRoadDashTexture,
  createSec09StencilTexture,
  createVaultPadTexture,
} from './ProceduralTextures.js';
import {
  createCyberpunkWorldMaterial,
  createNoirDecalMaterial,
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
  lastActive: boolean | null;
}

interface FullWallEntry {
  aabb: AABB2D;
  height: number;
  wallMatrix: THREE.Matrix4;
  trimMatrix: THREE.Matrix4;
  ghostGroup: THREE.Group;
  ghostBodyMat: THREE.MeshStandardMaterial;
  ghostTrimMat: THREE.MeshStandardMaterial;
  fadeFactor: number;
  holdTimerSec: number;
  isGhostVisible: boolean;
}

interface BorderWallEntry {
  aabb: AABB2D;
  height: number;
  opaqueMesh: THREE.Mesh;
  ghostMesh: THREE.Mesh;
  ghostMat: THREE.MeshStandardMaterial;
  fadeFactor: number;
  holdTimerSec: number;
  isGhostVisible: boolean;
}

interface DustWispEntry {
  mesh: THREE.Mesh;
  baseY: number;
  vx: number;
  vz: number;
  rotSpeed: number;
  phase: number;
}

const BUILDING_SHADE_PALETTE = [0xdbe2ea, 0xe6ebf0, 0xf2f4f7, 0xffffff, 0xeeeae4] as const;
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

function hashBlockId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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
): { hit: boolean; tmin: number; tmax: number } {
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

  const hit =
    checkAxis(p0.x, p1.x - p0.x, minX, maxX) &&
    checkAxis(p0.y, p1.y - p0.y, minY, maxY) &&
    checkAxis(p0.z, p1.z - p0.z, minZ, maxZ);

  return { hit, tmin, tmax };
}

export class MapRenderer {
  public readonly group = new THREE.Group();
  private extractVisuals: ExtractVisual[] = [];
  private fullWallEntries: FullWallEntry[] = [];
  private borderWallEntries: BorderWallEntry[] = [];
  private wallInst: THREE.InstancedMesh | null = null;
  private trimInst: THREE.InstancedMesh | null = null;

  private dustPoints: THREE.Points | null = null;
  private dustPosAttr: THREE.BufferAttribute | null = null;
  private dustBaseY = new Float32Array(0);
  private dustPhase = new Float32Array(0);
  private dustSpeed = new Float32Array(0);
  private dustTimeSec = 0;

  private dustWisps: DustWispEntry[] = [];

  constructor(map: MapDefinition, sharedUniforms: SharedShaderUniforms) {
    const asphaltTex = createDryAsphaltTexture();
    const asphaltBump = createDryAsphaltBumpMap();
    const asphaltRough = createDryAsphaltRoughnessMap();
    const concreteTex = createConcreteWallTexture();
    const concreteBump = createConcreteWallBumpMap();
    const concreteRough = createConcreteWallRoughnessMap();
    const lowCoverTex = createLowCoverTexture();
    const lowCoverBump = createLowCoverBumpMap();
    const lowCoverRough = createLowCoverRoughnessMap();

    this.buildGround(
      map,
      sharedUniforms,
      asphaltTex,
      asphaltBump,
      asphaltRough,
      concreteTex,
      concreteBump,
      concreteRough
    );
    this.buildBlocks(
      map,
      sharedUniforms,
      concreteTex,
      concreteBump,
      concreteRough,
      lowCoverTex,
      lowCoverBump,
      lowCoverRough
    );
    this.buildStreetMarkings(map, sharedUniforms);
    this.buildZones(map, sharedUniforms);
    this.buildLightingPools(map);
    this.buildDustMotes();
    this.buildDustWisps();
  }

  private buildGround(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    asphaltTex: THREE.CanvasTexture,
    asphaltBump: THREE.CanvasTexture,
    asphaltRough: THREE.CanvasTexture,
    concreteTex: THREE.CanvasTexture,
    concreteBump: THREE.CanvasTexture,
    concreteRough: THREE.CanvasTexture
  ): void {
    const repX = map.bounds.width / 8;
    const repZ = map.bounds.depth / 8;
    asphaltTex.repeat.set(repX, repZ);
    asphaltBump.repeat.set(repX, repZ);
    asphaltRough.repeat.set(repX, repZ);

    const groundGeo = new THREE.PlaneGeometry(map.bounds.width, map.bounds.depth);
    groundGeo.rotateX(-Math.PI / 2);

    const groundMat = createCyberpunkWorldMaterial({
      color: 0xffffff,
      map: asphaltTex,
      bumpMap: asphaltBump,
      bumpScale: 0.035,
      roughnessMap: asphaltRough,
      roughness: 1.0,
      metalness: 0.04,
      groundVariation: true,
      fovDimFactor: 0.34,
      sharedUniforms,
    });

    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Outer perimeter containment walls (opaque FrontSide + seamless matte ghost pair)
    const hw = map.bounds.width * 0.5;
    const hd = map.bounds.depth * 0.5;
    const borderMat = createCyberpunkWorldMaterial({
      color: 0xffffff,
      map: concreteTex,
      bumpMap: concreteBump,
      bumpScale: 0.045,
      roughnessMap: concreteRough,
      emissive: 0x000000,
      roughness: 1.0,
      metalness: 0.08,
      topSideContrast: true,
      contactAO: true,
      side: THREE.FrontSide,
      fovDimFactor: 0.36,
      sharedUniforms,
    });

    const wallSpecs: Array<[number, number, number, number]> = [
      [0, -hd - 1, map.bounds.width + 4, 2],
      [0, hd + 1, map.bounds.width + 4, 2],
      [-hw - 1, 0, 2, map.bounds.depth],
      [hw + 1, 0, 2, map.bounds.depth],
    ];
    for (const [bx, bz, bw, bd] of wallSpecs) {
      const geo = new THREE.BoxGeometry(bw, 5, bd);
      const opaqueMesh = new THREE.Mesh(geo, borderMat);
      opaqueMesh.position.set(bx, 2.5, bz);
      opaqueMesh.castShadow = true;
      opaqueMesh.receiveShadow = true;

      const ghostMat = createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: concreteTex,
        bumpMap: concreteBump,
        bumpScale: 0.045,
        roughnessMap: concreteRough,
        emissive: 0x000000,
        roughness: 1.0,
        metalness: 0.08,
        topSideContrast: true,
        contactAO: true,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      });
      const ghostMesh = new THREE.Mesh(geo, ghostMat);
      ghostMesh.position.set(bx, 2.5, bz);
      ghostMesh.castShadow = true;
      ghostMesh.receiveShadow = true;
      ghostMesh.renderOrder = 5;
      ghostMesh.visible = false;

      this.group.add(opaqueMesh, ghostMesh);
      this.borderWallEntries.push({
        aabb: {
          minX: bx - bw * 0.5,
          maxX: bx + bw * 0.5,
          minZ: bz - bd * 0.5,
          maxZ: bz + bd * 0.5,
        },
        height: 5,
        opaqueMesh,
        ghostMesh,
        ghostMat,
        fadeFactor: 0,
        holdTimerSec: 0,
        isGhostVisible: false,
      });
    }
  }

  private buildBlocks(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    concreteTex: THREE.CanvasTexture,
    concreteBump: THREE.CanvasTexture,
    concreteRough: THREE.CanvasTexture,
    lowCoverTex: THREE.CanvasTexture,
    lowCoverBump: THREE.CanvasTexture,
    lowCoverRough: THREE.CanvasTexture
  ): void {
    const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
    const lowCovers = map.blocks.filter((b) => b.coverType === 'LOW_COVER');

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();

    if (fullWalls.length > 0) {
      const wallMat = createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: concreteTex,
        bumpMap: concreteBump,
        bumpScale: 0.045,
        roughnessMap: concreteRough,
        roughness: 1.0,
        metalness: 0.12,
        topSideContrast: true,
        contactAO: true,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      });

      const inst = new THREE.InstancedMesh(unitBox, wallMat, fullWalls.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      this.wallInst = inst;

      const trimMat = createCyberpunkWorldMaterial({
        color: 0x8c9baa,
        roughness: 0.65,
        metalness: 0.38,
        side: THREE.FrontSide,
        fovDimFactor: 0.38,
        sharedUniforms,
      });
      const trimInst = new THREE.InstancedMesh(unitBox, trimMat, fullWalls.length);
      trimInst.castShadow = false;
      trimInst.receiveShadow = true;
      this.trimInst = trimInst;

      fullWalls.forEach((b, idx) => {
        dummy.position.set(b.x, b.visualHeight * 0.5, b.z);
        dummy.rotation.set(0, b.rotationY, 0);
        dummy.scale.set(b.width, b.visualHeight, b.depth);
        dummy.updateMatrix();
        const wallMatrix = dummy.matrix.clone();
        inst.setMatrixAt(idx, wallMatrix);

        const shadeHex =
          BUILDING_SHADE_PALETTE[hashBlockId(b.id) % BUILDING_SHADE_PALETTE.length];
        tmpColor.setHex(shadeHex);
        inst.setColorAt(idx, tmpColor);

        const trimY = Math.min(b.visualHeight - 0.5, 4.2);
        dummy.position.set(b.x, trimY, b.z);
        dummy.rotation.set(0, b.rotationY, 0);
        dummy.scale.set(b.width + 0.12, 0.18, b.depth + 0.12);
        dummy.updateMatrix();
        const trimMatrix = dummy.matrix.clone();
        trimInst.setMatrixAt(idx, trimMatrix);

        // Pre-built ghost clone shown only when this building strictly occludes the player
        const ghostBodyMat = createCyberpunkWorldMaterial({
          color: shadeHex,
          map: concreteTex,
          bumpMap: concreteBump,
          bumpScale: 0.045,
          roughnessMap: concreteRough,
          roughness: 1.0,
          metalness: 0.12,
          topSideContrast: true,
          contactAO: true,
          transparent: true,
          opacity: 1.0,
          depthWrite: false,
          side: THREE.FrontSide,
          fovDimFactor: 0.36,
          sharedUniforms,
        });
        const ghostBody = new THREE.Mesh(unitBox, ghostBodyMat);
        ghostBody.position.set(b.x, b.visualHeight * 0.5, b.z);
        ghostBody.rotation.set(0, b.rotationY, 0);
        ghostBody.scale.set(b.width, b.visualHeight, b.depth);
        ghostBody.castShadow = true;
        ghostBody.receiveShadow = true;
        ghostBody.renderOrder = 5;

        const ghostTrimMat = createCyberpunkWorldMaterial({
          color: 0x8c9baa,
          roughness: 0.65,
          metalness: 0.38,
          transparent: true,
          opacity: 1.0,
          depthWrite: false,
          side: THREE.FrontSide,
          fovDimFactor: 0.38,
          sharedUniforms,
        });
        const ghostTrim = new THREE.Mesh(unitBox, ghostTrimMat);
        ghostTrim.position.set(b.x, trimY, b.z);
        ghostTrim.rotation.set(0, b.rotationY, 0);
        ghostTrim.scale.set(b.width + 0.12, 0.18, b.depth + 0.12);
        ghostTrim.castShadow = false;
        ghostTrim.receiveShadow = true;
        ghostTrim.renderOrder = 5;

        const ghostGroup = new THREE.Group();
        ghostGroup.add(ghostBody, ghostTrim);
        ghostGroup.visible = false;
        this.group.add(ghostGroup);

        this.fullWallEntries.push({
          aabb: getBlockAABB(b),
          height: b.visualHeight,
          wallMatrix,
          trimMatrix,
          ghostGroup,
          ghostBodyMat,
          ghostTrimMat,
          fadeFactor: 0,
          holdTimerSec: 0,
          isGhostVisible: false,
        });
      });

      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      trimInst.instanceMatrix.needsUpdate = true;
      this.group.add(inst, trimInst);
    }

    if (lowCovers.length > 0) {
      const coverMat = createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: lowCoverTex,
        bumpMap: lowCoverBump,
        bumpScale: 0.04,
        roughnessMap: lowCoverRough,
        roughness: 1.0,
        metalness: 0.28,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      });

      const inst = new THREE.InstancedMesh(unitBox, coverMat, lowCovers.length);
      inst.castShadow = true;
      inst.receiveShadow = true;

      const stripMat = createCyberpunkWorldMaterial({
        color: 0x9aa9b8,
        roughness: 0.6,
        metalness: 0.4,
        fovDimFactor: 0.38,
        sharedUniforms,
      });
      const stripInst = new THREE.InstancedMesh(unitBox, stripMat, lowCovers.length);
      stripInst.castShadow = false;
      stripInst.receiveShadow = true;

      lowCovers.forEach((b, idx) => {
        dummy.position.set(b.x, b.visualHeight * 0.5, b.z);
        dummy.rotation.set(0, b.rotationY, 0);
        dummy.scale.set(b.width, b.visualHeight, b.depth);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);

        const shadeHex =
          BUILDING_SHADE_PALETTE[hashBlockId(b.id) % BUILDING_SHADE_PALETTE.length];
        tmpColor.setHex(shadeHex);
        inst.setColorAt(idx, tmpColor);

        dummy.position.set(b.x, b.visualHeight - 0.15, b.z);
        dummy.scale.set(b.width + 0.06, 0.1, b.depth + 0.06);
        dummy.updateMatrix();
        stripInst.setMatrixAt(idx, dummy.matrix);
      });

      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      stripInst.instanceMatrix.needsUpdate = true;
      this.group.add(inst, stripInst);
    }
  }

  private buildStreetMarkings(map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
    const dashTex = createRoadDashTexture();
    const dashMat = createNoirDecalMaterial(dashTex, sharedUniforms, { fovDimFactor: 0.34 });
    const dashGeo = new THREE.PlaneGeometry(1.1, 2.4);
    dashGeo.rotateX(-Math.PI / 2);

    const addDecal = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      z: number,
      rotY = 0
    ): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, 0.015, z);
      m.rotation.y = rotY;
      m.receiveShadow = true;
      this.group.add(m);
    };

    // N-S corridor lane dashes
    for (const z of [-24, 20, 38]) {
      addDecal(dashGeo, dashMat, 0, z, 0);
    }
    for (const x of [-21, 21]) {
      for (const z of [-30, -8, 10, 30]) {
        addDecal(dashGeo, dashMat, x, z, 0);
      }
    }

    // E-W corridor lane dashes
    for (const x of [-34, -28, 28, 34]) {
      addDecal(dashGeo, dashMat, x, -4, Math.PI * 0.5);
    }
    for (const x of [-12, 12]) {
      addDecal(dashGeo, dashMat, x, -21, Math.PI * 0.5);
      addDecal(dashGeo, dashMat, x, 22, Math.PI * 0.5);
    }

    // Muted SEC-09 street stencils on courtyard approaches
    const secTex = createSec09StencilTexture();
    const secMat = createNoirDecalMaterial(secTex, sharedUniforms, { fovDimFactor: 0.34 });
    const secGeo = new THREE.PlaneGeometry(3.4, 1.7);
    secGeo.rotateX(-Math.PI / 2);
    addDecal(secGeo, secMat, 0, -12.5, 0);
    addDecal(secGeo, secMat, 0, 7.5, Math.PI);
    addDecal(secGeo, secMat, -8.8, -4, Math.PI * 0.5);
    addDecal(secGeo, secMat, 8.8, -4, -Math.PI * 0.5);

    // Hazard chevron approach strips flanking Extraction Pad (#ff9633) and R&D Vaults (#38bdf8)
    const extractChevMat = createNoirDecalMaterial(
      createChevronStripTexture('#ff9633'),
      sharedUniforms,
      { fovDimFactor: 0.36 }
    );
    const vaultChevMat = createNoirDecalMaterial(
      createChevronStripTexture('#38bdf8'),
      sharedUniforms,
      { fovDimFactor: 0.36 }
    );
    const chevGeo = new THREE.PlaneGeometry(3.8, 0.9);
    chevGeo.rotateX(-Math.PI / 2);

    const extractPad = map.zones.find((z) => z.type === 'EXTRACTION_PAD');
    if (extractPad) {
      addDecal(chevGeo, extractChevMat, extractPad.x, extractPad.z - 6.8, 0);
      addDecal(chevGeo, extractChevMat, extractPad.x, extractPad.z + 6.8, Math.PI);
    }

    for (const z of map.zones) {
      if (z.type !== 'RD_VAULT') continue;
      addDecal(chevGeo, vaultChevMat, z.x, z.z - 3.6, 0);
      addDecal(chevGeo, vaultChevMat, z.x, z.z + 3.6, Math.PI);
    }
  }

  private buildZones(map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
    const extractDeckMat = createNoirDecalMaterial(createExtractionPadTexture(), sharedUniforms, {
      fovDimFactor: 0.38,
    });
    const airlockDeckMat = createNoirDecalMaterial(createAirlockPadTexture(), sharedUniforms, {
      fovDimFactor: 0.36,
    });
    const vaultDeckMat = createNoirDecalMaterial(createVaultPadTexture(), sharedUniforms, {
      fovDimFactor: 0.38,
    });

    for (const z of map.zones) {
      const deckSize = z.radius * 2.15;
      const deckGeo = new THREE.PlaneGeometry(deckSize, deckSize);
      deckGeo.rotateX(-Math.PI / 2);

      if (z.type === 'EXTRACTION_PAD') {
        const deckMesh = new THREE.Mesh(deckGeo, extractDeckMat);
        deckMesh.position.set(z.x, 0.025, z.z);
        deckMesh.receiveShadow = true;

        const ringGeo = new THREE.RingGeometry(0.45, 0.62, 8);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMesh = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color: 0xff9633,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          })
        );
        ringMesh.position.set(z.x, 0.045, z.z);

        const beaconGeo = new THREE.CylinderGeometry(0.22, 0.48, 24, 10, 1, true);
        const beaconMat = new THREE.MeshBasicMaterial({
          color: 0xff9633,
          transparent: true,
          opacity: 0.05,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
        beaconMesh.position.set(z.x, 12, z.z);

        this.group.add(deckMesh, ringMesh, beaconMesh);
        this.extractVisuals.push({
          zoneId: z.id,
          x: z.x,
          z: z.z,
          radius: z.radius,
          ringMesh,
          beaconMesh,
          beaconMat,
          lastActive: null,
        });
      } else if (z.type === 'SPAWN_AIRLOCK') {
        const deckMesh = new THREE.Mesh(deckGeo, airlockDeckMat);
        deckMesh.position.set(z.x, 0.022, z.z);
        deckMesh.receiveShadow = true;
        this.group.add(deckMesh);
      } else if (z.type === 'RD_VAULT') {
        const deckMesh = new THREE.Mesh(deckGeo, vaultDeckMat);
        deckMesh.position.set(z.x, 0.024, z.z);
        deckMesh.receiveShadow = true;
        this.group.add(deckMesh);
      }
    }
  }

  private buildLightingPools(map: MapDefinition): void {
    const extractPad = map.zones.find((z) => z.type === 'EXTRACTION_PAD');
    const padLight = new THREE.PointLight(0xff9633, 30, 28, 1.15);
    padLight.position.set(extractPad?.x ?? 0, 5.8, extractPad?.z ?? -4);
    this.group.add(padLight);

    const cornerCoords: Array<[number, number]> = [
      [-22, -18],
      [22, -18],
      [-22, 18],
      [22, 18],
    ];
    for (const [lx, lz] of cornerCoords) {
      const lamp = new THREE.PointLight(0xff9633, 24, 26, 1.15);
      lamp.position.set(lx, 5.8, lz);
      this.group.add(lamp);
    }

    for (const z of map.zones) {
      if (z.type !== 'RD_VAULT') continue;
      const vaultLight = new THREE.PointLight(0x38bdf8, 22, 20, 1.15);
      vaultLight.position.set(z.x, 4.5, z.z);
      this.group.add(vaultLight);
    }
  }

  private buildDustWisps(): void {
    const wispTex = createDustWispTexture();
    const sharedGeo = new THREE.PlaneGeometry(1, 1);
    sharedGeo.rotateX(-Math.PI / 2);

    const wispMats = [0.065, 0.08, 0.095].map(
      (opacity) =>
        new THREE.MeshBasicMaterial({
          color: 0x8c9baa,
          map: wispTex,
          transparent: true,
          opacity,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
    );

    let s = 0x09e15912;
    const rand = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < 16; i++) {
      const size = 7.0 + rand() * 4.0;
      const aspect = 0.65 + rand() * 0.35;
      const mat = wispMats[i % wispMats.length];
      const mesh = new THREE.Mesh(sharedGeo, mat);
      const y = 0.55 + rand() * 1.1;
      mesh.scale.set(size, 1, size * aspect);
      mesh.position.set((rand() - 0.5) * 56, y, (rand() - 0.5) * 56);
      mesh.rotation.y = rand() * Math.PI * 2;
      mesh.frustumCulled = false;
      this.group.add(mesh);

      this.dustWisps.push({
        mesh,
        baseY: y,
        vx: 0.5 + rand() * 0.35,
        vz: 0.16 + rand() * 0.1,
        rotSpeed: (rand() - 0.5) * 0.08,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  private buildDustMotes(): void {
    const count = 250;
    const positions = new Float32Array(count * 3);
    this.dustBaseY = new Float32Array(count);
    this.dustPhase = new Float32Array(count);
    this.dustSpeed = new Float32Array(count);

    let s = 0x09d057a5;
    const rand = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const x = (rand() - 0.5) * 64;
      const y = 0.8 + rand() * 9.0;
      const z = (rand() - 0.5) * 64;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.dustBaseY[i] = y;
      this.dustPhase[i] = rand() * Math.PI * 2;
      this.dustSpeed[i] = 0.7 + rand() * 0.6;
    }

    const geo = new THREE.BufferGeometry();
    this.dustPosAttr = new THREE.BufferAttribute(positions, 3);
    this.dustPosAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.dustPosAttr);

    const mat = new THREE.PointsMaterial({
      color: 0x9aa9b8,
      size: 0.14,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);
  }

  public updateAtmosphere(dtSec: number, focusX: number, focusZ: number): void {
    if (!this.dustPosAttr) return;
    this.dustTimeSec += dtSec;
    const arr = this.dustPosAttr.array as Float32Array;
    const halfSpan = 32;
    const span = 64;
    const minX = focusX - halfSpan;
    const minZ = focusZ - halfSpan;

    for (let i = 0; i < this.dustBaseY.length; i++) {
      const idx = i * 3;
      const spd = this.dustSpeed[i];
      let x = arr[idx] + 0.35 * spd * dtSec;
      let z = arr[idx + 2] + 0.18 * spd * dtSec;

      x = ((((x - minX) % span) + span) % span) + minX;
      z = ((((z - minZ) % span) + span) % span) + minZ;

      arr[idx] = x;
      arr[idx + 1] = this.dustBaseY[i] + Math.sin(this.dustTimeSec * 0.9 + this.dustPhase[i]) * 0.28;
      arr[idx + 2] = z;
    }
    this.dustPosAttr.needsUpdate = true;

    // Low-hugging dry dust wisps drift & wrap around focus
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

  private evaluateStrictOcclusion(
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    b: AABB2D,
    height: number,
    fadeFactor: number
  ): boolean {
    const basePad = 0.6;
    const hysteresis = fadeFactor > 0.05 ? 0.35 : 0;
    const effPad = basePad + hysteresis;

    const res = segmentIntersectsAABB3D(
      cameraPos,
      playerPos,
      b.minX - effPad,
      b.maxX + effPad,
      0,
      height,
      b.minZ - effPad,
      b.maxZ + effPad
    );

    if (res.hit && res.tmin < 0.95 && res.tmax > 0.02) {
      return true;
    }

    // Camera-inside-tower protection
    if (
      cameraPos.y <= height + 1.5 &&
      cameraPos.x >= b.minX - 1.2 &&
      cameraPos.x <= b.maxX + 1.2 &&
      cameraPos.z >= b.minZ - 1.2 &&
      cameraPos.z <= b.maxZ + 1.2
    ) {
      return true;
    }

    return false;
  }

  private stepOcclusionFade(
    entry: { fadeFactor: number; holdTimerSec: number },
    occludes: boolean,
    dtSec: number,
    damp: number
  ): number {
    let target = 0;
    if (occludes) {
      entry.holdTimerSec = 0.25;
      target = 1.0;
    } else if (entry.holdTimerSec > 0) {
      entry.holdTimerSec = Math.max(0, entry.holdTimerSec - dtSec);
      target = 1.0;
    }

    let next = entry.fadeFactor + (target - entry.fadeFactor) * damp;
    if (next < 0.005 && target === 0) next = 0;
    else if (next > 0.995 && target === 1) next = 1;
    entry.fadeFactor = next;
    return next;
  }

  public updateCutaway(
    dtSec: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    _aimTargetPos?: THREE.Vector3
  ): void {
    const damp = 1 - Math.exp(-8.5 * dtSec);
    let matrixDirty = false;

    if (this.wallInst && this.trimInst && this.fullWallEntries.length > 0) {
      for (let i = 0; i < this.fullWallEntries.length; i++) {
        const entry = this.fullWallEntries[i];
        const occludes = this.evaluateStrictOcclusion(
          cameraPos,
          playerPos,
          entry.aabb,
          entry.height,
          entry.fadeFactor
        );
        const fade = this.stepOcclusionFade(entry, occludes, dtSec, damp);

        if (fade > 0.002) {
          if (!entry.isGhostVisible) {
            this.wallInst.setMatrixAt(i, ZERO_MATRIX);
            this.trimInst.setMatrixAt(i, ZERO_MATRIX);
            matrixDirty = true;
            entry.ghostGroup.visible = true;
            entry.isGhostVisible = true;
          }
          entry.ghostBodyMat.opacity = 1.0 - 0.82 * fade;
          entry.ghostTrimMat.opacity = 1.0 - 0.85 * fade;
        } else if (entry.isGhostVisible) {
          this.wallInst.setMatrixAt(i, entry.wallMatrix);
          this.trimInst.setMatrixAt(i, entry.trimMatrix);
          matrixDirty = true;
          entry.ghostGroup.visible = false;
          entry.isGhostVisible = false;
        }
      }

      if (matrixDirty) {
        this.wallInst.instanceMatrix.needsUpdate = true;
        this.trimInst.instanceMatrix.needsUpdate = true;
      }
    }

    for (const entry of this.borderWallEntries) {
      const occludes = this.evaluateStrictOcclusion(
        cameraPos,
        playerPos,
        entry.aabb,
        entry.height,
        entry.fadeFactor
      );
      const fade = this.stepOcclusionFade(entry, occludes, dtSec, damp);

      if (fade > 0.002) {
        if (!entry.isGhostVisible) {
          entry.opaqueMesh.visible = false;
          entry.ghostMesh.visible = true;
          entry.isGhostVisible = true;
        }
        entry.ghostMat.opacity = 1.0 - 0.82 * fade;
      } else if (entry.isGhostVisible) {
        entry.opaqueMesh.visible = true;
        entry.ghostMesh.visible = false;
        entry.isGhostVisible = false;
      }
    }
  }

  public updateExtractionZones(zones: ExtractionZoneState[], timeSec: number): void {
    for (const ev of this.extractVisuals) {
      const state = zones.find((z) => z.zoneId === ev.zoneId);
      const beaconActive = state?.beaconActive ?? false;
      if (beaconActive) {
        const pulse = 0.24 + 0.18 * (0.5 + 0.5 * Math.sin(timeSec * 8));
        ev.beaconMat.opacity = pulse;
        if (ev.lastActive !== true) {
          ev.beaconMesh.scale.set(1.35, 1.0, 1.35);
          ev.lastActive = true;
        }
      } else if (ev.lastActive !== false) {
        ev.beaconMat.opacity = 0.05;
        ev.beaconMesh.scale.set(1.0, 1.0, 1.0);
        ev.lastActive = false;
      }
      ev.ringMesh.rotation.y = timeSec * 0.4;
    }
  }
}
