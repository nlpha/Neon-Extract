import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getBlockAABB,
  getBlockExtents,
  type AABB2D,
  type ExtractionZoneState,
  type MapColliderBlock,
  type MapDefinition,
} from '@neon-extract/shared';
import {
  createBallastBagBumpMap,
  createBallastBagRoughnessMap,
  createBallastBagTexture,
  createChevronStripTexture,
  createConcreteWallBumpMap,
  createConcreteWallRoughnessMap,
  createConcreteWallTexture,
  createCorrugatedMetalBumpMap,
  createCorrugatedMetalRoughnessMap,
  createCorrugatedMetalTexture,
  createDarkSteelCladdingBumpMap,
  createDarkSteelCladdingRoughnessMap,
  createDarkSteelCladdingTexture,
  createDryAsphaltBumpMap,
  createDryAsphaltRoughnessMap,
  createDryAsphaltTexture,
  createDustWispTexture,
  createExtractionPadTexture,
  createGeneratorBumpMap,
  createGeneratorRoughnessMap,
  createGeneratorTexture,
  createLowCoverBumpMap,
  createLowCoverRoughnessMap,
  createLowCoverTexture,
  createPrecastBoneConcreteBumpMap,
  createPrecastBoneConcreteRoughnessMap,
  createPrecastBoneConcreteTexture,
  createReservedPadTexture,
  createRoadDashTexture,
  createRoadblockBumpMap,
  createRoadblockRoughnessMap,
  createRoadblockTexture,
  createRoofDeckTexture,
  createSec09StencilTexture,
  createVaultPadTexture,
  createVehicleArmorBumpMap,
  createVehicleArmorRoughnessMap,
  createVehicleArmorTexture,
  createWallStencil09Texture,
  createWeatheredRustAlloyBumpMap,
  createWeatheredRustAlloyRoughnessMap,
  createWeatheredRustAlloyTexture,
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

interface MergedBuildingEntry {
  wings: Array<{ aabb: AABB2D; height: number }>;
  solidMesh: THREE.Mesh;
  prepassMesh: THREE.Mesh;
  stencilMesh: THREE.Mesh | null;
  opaqueMats: THREE.Material[];
  poolKeys: Array<{ poolIdx: number; shadeIdx: number }>;
  ghostMats: THREE.Material[] | null;
  ghostStencilMat: THREE.MeshStandardMaterial | null;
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

interface LightAnchor {
  x: number;
  y: number;
  z: number;
}

const POOL_CONCRETE = 0;
const POOL_ROOF = 1;
const POOL_ALLOY = 2;
const POOL_LOUVER = 3;
const POOL_PIPE = 4;
const POOL_STENCIL = 5;
const POOL_CONCRETE_CYL = 6;
const POOL_OCTAGON = 7;
const POOL_DARK_STEEL = 8;
const POOL_DARK_STEEL_OCT = 9;
const POOL_BONE_CONCRETE = 10;
const POOL_BONE_CYL = 11;
const POOL_RUST_ALLOY = 12;
const POOL_ACCENT_AMBER = 13;
const POOL_ACCENT_TEAL = 14;
const POOL_ACCENT_CRIMSON = 15;
const POOL_ACCENT_TEAL_OCT = 16;

interface PartSpec {
  poolIdx: number;
  matrix: THREE.Matrix4;
  shadeHex?: number;
  castShadow?: boolean;
}

const BUILDING_SHADE_PALETTE = [0xdbe2ea, 0xe6ebf0, 0xf2f4f7, 0xffffff, 0xeeeae4] as const;

const RESERVED_PHASE45_PADS: ReadonlyArray<{ x: number; z: number; w: number; d: number }> = [
  { x: 0, z: 0, w: 20, d: 16 },
  { x: -62, z: -58, w: 18, d: 14 },
  { x: 62, z: 58, w: 18, d: 14 },
];

const SHOWCASE_RESERVED_PADS: ReadonlyArray<{ x: number; z: number; w: number; d: number }> = [
  { x: 0, z: 24, w: 16, d: 12 },
];

function getReservedPadsForMap(
  map: MapDefinition
): ReadonlyArray<{ x: number; z: number; w: number; d: number }> {
  return map.id === 'showcase_v1' ? SHOWCASE_RESERVED_PADS : RESERVED_PHASE45_PADS;
}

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
  private mergedBuildings: MergedBuildingEntry[] = [];
  private borderWallEntries: BorderWallEntry[] = [];
  private sharedStencilMat: THREE.MeshStandardMaterial | null = null;
  private makeGhostMat: ((poolIdx: number, shadeIdx: number) => THREE.Material) | null = null;
  private makeGhostStencilMat: (() => THREE.MeshStandardMaterial) | null = null;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstancedMeshes: THREE.InstancedMesh[] = [];

  private readonly blockAABBs: AABB2D[] = [];
  private readonly sodiumAnchors: LightAnchor[] = [];
  private readonly vaultAnchors: LightAnchor[] = [];
  private readonly sodiumLightPool: THREE.PointLight[] = [];
  private readonly vaultLightPool: THREE.PointLight[] = [];
  private readonly anchorDistScratch: number[] = [];
  private readonly chosenIndicesScratch: number[] = [];
  private readonly tmpAimLook = new THREE.Vector3();
  private readonly tmpCursorPoint = new THREE.Vector3();
  private lastLightFocusX = Number.NaN;
  private lastLightFocusZ = Number.NaN;

  private dustPoints: THREE.Points | null = null;
  private dustPosAttr: THREE.BufferAttribute | null = null;
  private dustBaseY = new Float32Array(0);
  private dustPhase = new Float32Array(0);
  private dustSpeed = new Float32Array(0);
  private dustTimeSec = 0;

  private dustWisps: DustWispEntry[] = [];
  private disposed = false;

  constructor(map: MapDefinition, sharedUniforms: SharedShaderUniforms) {
    for (const b of map.blocks) {
      if (b.coverType !== 'DECOR_ONLY') {
        this.blockAABBs.push(getBlockAABB(b));
      }
    }

    const asphaltTex = this.trackTex(createDryAsphaltTexture());
    const asphaltBump = this.trackTex(createDryAsphaltBumpMap());
    const asphaltRough = this.trackTex(createDryAsphaltRoughnessMap());
    const concreteTex = this.trackTex(createConcreteWallTexture());
    const concreteBump = this.trackTex(createConcreteWallBumpMap());
    const concreteRough = this.trackTex(createConcreteWallRoughnessMap());
    const darkSteelTex = this.trackTex(createDarkSteelCladdingTexture());
    const darkSteelBump = this.trackTex(createDarkSteelCladdingBumpMap());
    const darkSteelRough = this.trackTex(createDarkSteelCladdingRoughnessMap());
    const boneTex = this.trackTex(createPrecastBoneConcreteTexture());
    const boneBump = this.trackTex(createPrecastBoneConcreteBumpMap());
    const boneRough = this.trackTex(createPrecastBoneConcreteRoughnessMap());
    const rustTex = this.trackTex(createWeatheredRustAlloyTexture());
    const rustBump = this.trackTex(createWeatheredRustAlloyBumpMap());
    const rustRough = this.trackTex(createWeatheredRustAlloyRoughnessMap());
    const lowCoverTex = this.trackTex(createLowCoverTexture());
    const lowCoverBump = this.trackTex(createLowCoverBumpMap());
    const lowCoverRough = this.trackTex(createLowCoverRoughnessMap());
    const crateTex = this.trackTex(createCorrugatedMetalTexture());
    const crateBump = this.trackTex(createCorrugatedMetalBumpMap());
    const crateRough = this.trackTex(createCorrugatedMetalRoughnessMap());
    const genTex = this.trackTex(createGeneratorTexture());
    const genBump = this.trackTex(createGeneratorBumpMap());
    const genRough = this.trackTex(createGeneratorRoughnessMap());
    const ballastTex = this.trackTex(createBallastBagTexture());
    const ballastBump = this.trackTex(createBallastBagBumpMap());
    const ballastRough = this.trackTex(createBallastBagRoughnessMap());
    const roadblockTex = this.trackTex(createRoadblockTexture());
    const roadblockBump = this.trackTex(createRoadblockBumpMap());
    const roadblockRough = this.trackTex(createRoadblockRoughnessMap());
    const vehicleTex = this.trackTex(createVehicleArmorTexture());
    const vehicleBump = this.trackTex(createVehicleArmorBumpMap());
    const vehicleRough = this.trackTex(createVehicleArmorRoughnessMap());
    const roofTex = this.trackTex(createRoofDeckTexture());
    const stencil09Tex = this.trackTex(createWallStencil09Texture());

    const shadowProxyMat = this.trackMat(
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    );

    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const unitCylinder = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 12));
    const unitOctagon = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
    const unitPlane = this.trackGeo(new THREE.PlaneGeometry(1, 1));

    this.buildGround(
      map,
      sharedUniforms,
      unitBox,
      shadowProxyMat,
      asphaltTex,
      asphaltBump,
      asphaltRough,
      concreteTex,
      concreteBump,
      concreteRough
    );
    this.buildFullWallBuildings(
      map,
      sharedUniforms,
      shadowProxyMat,
      unitBox,
      unitCylinder,
      unitOctagon,
      unitPlane,
      concreteTex,
      concreteBump,
      concreteRough,
      darkSteelTex,
      darkSteelBump,
      darkSteelRough,
      boneTex,
      boneBump,
      boneRough,
      rustTex,
      rustBump,
      rustRough,
      genTex,
      genBump,
      genRough,
      roofTex,
      stencil09Tex
    );
    this.buildCovers(
      map,
      sharedUniforms,
      unitBox,
      unitCylinder,
      unitPlane,
      lowCoverTex,
      lowCoverBump,
      lowCoverRough,
      crateTex,
      crateBump,
      crateRough,
      genTex,
      genBump,
      genRough,
      ballastTex,
      ballastBump,
      ballastRough,
      roadblockTex,
      roadblockBump,
      roadblockRough,
      vehicleTex,
      vehicleBump,
      vehicleRough,
      boneTex,
      boneBump,
      boneRough,
      rustTex,
      rustBump,
      rustRough,
      stencil09Tex
    );
    this.buildReservedPads(map, sharedUniforms);
    this.buildStreetMarkings(map, sharedUniforms);
    this.buildZones(map, sharedUniforms, unitBox, unitCylinder);
    this.buildStreetFurnitureAndLights(map, sharedUniforms, unitBox, unitCylinder);
    this.buildDustMotes();
    this.buildDustWisps();
    this.updatePooledLights(0, 0);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.ownedMaterials.push(m);
    return m;
  }

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.ownedTextures.push(t);
    return t;
  }

  private trackInst(inst: THREE.InstancedMesh): THREE.InstancedMesh {
    this.ownedInstancedMeshes.push(inst);
    return inst;
  }

  private isClearOfBlocks(x: number, z: number, padRadius: number): boolean {
    for (let i = 0; i < this.blockAABBs.length; i++) {
      const b = this.blockAABBs[i];
      if (
        x + padRadius > b.minX &&
        x - padRadius < b.maxX &&
        z + padRadius > b.minZ &&
        z - padRadius < b.maxZ
      ) {
        return false;
      }
    }
    return true;
  }

  private isClearOfZones(map: MapDefinition, x: number, z: number, padRadius: number): boolean {
    for (const zZone of map.zones) {
      const d = Math.hypot(x - zZone.x, z - zZone.z);
      if (d < zZone.radius + padRadius) return false;
    }
    return true;
  }

  private buildGround(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    unitBox: THREE.BoxGeometry,
    shadowProxyMat: THREE.MeshBasicMaterial,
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

    const groundGeo = this.trackGeo(new THREE.PlaneGeometry(map.bounds.width, map.bounds.depth));
    groundGeo.rotateX(-Math.PI / 2);

    const groundMat = this.trackMat(
      createCyberpunkWorldMaterial({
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
      })
    );

    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    const hw = map.bounds.width * 0.5;
    const hd = map.bounds.depth * 0.5;
    const borderMat = this.trackMat(
      createCyberpunkWorldMaterial({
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
      })
    );

    const wallSpecs: Array<[number, number, number, number]> = [
      [0, -hd - 1, map.bounds.width + 4, 2],
      [0, hd + 1, map.bounds.width + 4, 2],
      [-hw - 1, 0, 2, map.bounds.depth],
      [hw + 1, 0, 2, map.bounds.depth],
    ];
    for (const [bx, bz, bw, bd] of wallSpecs) {
      const shadowMesh = new THREE.Mesh(unitBox, shadowProxyMat);
      shadowMesh.position.set(bx, 2.5, bz);
      shadowMesh.scale.set(bw, 5, bd);
      shadowMesh.castShadow = true;
      shadowMesh.receiveShadow = false;

      const opaqueMesh = new THREE.Mesh(unitBox, borderMat);
      opaqueMesh.position.set(bx, 2.5, bz);
      opaqueMesh.scale.set(bw, 5, bd);
      opaqueMesh.castShadow = false;
      opaqueMesh.receiveShadow = true;

      const ghostMat = this.trackMat(
        createCyberpunkWorldMaterial({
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
        })
      );
      const ghostMesh = new THREE.Mesh(unitBox, ghostMat);
      ghostMesh.position.set(bx, 2.5, bz);
      ghostMesh.scale.set(bw, 5, bd);
      ghostMesh.castShadow = false;
      ghostMesh.receiveShadow = true;
      ghostMesh.renderOrder = 5;
      ghostMesh.visible = false;

      this.group.add(shadowMesh, opaqueMesh, ghostMesh);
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

  private composeBuildingParts(block: MapColliderBlock, shadeHex: number): PartSpec[] {
    const parts: PartSpec[] = [];
    const { halfW, halfD } = getBlockExtents(block);
    const w = halfW * 2;
    const d = halfD * 2;
    const h = block.visualHeight;
    const cx = block.x;
    const cz = block.z;
    const arch = block.meshId;

    const dummy = new THREE.Object3D();
    const pushBox = (
      poolIdx: number,
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      useShade = false,
      castShadow?: boolean
    ): void => {
      dummy.position.set(cx + lx, ly, cz + lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      parts.push({
        poolIdx,
        matrix: dummy.matrix.clone(),
        shadeHex: useShade ? shadeHex : undefined,
        castShadow,
      });
    };

    const pushCyl = (
      poolIdx: number,
      lx: number,
      ly: number,
      lz: number,
      radius: number,
      length: number,
      rotX: number,
      rotZ: number,
      rotY = 0,
      useShade = false,
      castShadow?: boolean
    ): void => {
      dummy.position.set(cx + lx, ly, cz + lz);
      dummy.rotation.set(rotX, rotY, rotZ);
      dummy.scale.set(radius * 2, length, radius * 2);
      dummy.updateMatrix();
      parts.push({
        poolIdx,
        matrix: dummy.matrix.clone(),
        shadeHex: useShade ? shadeHex : undefined,
        castShadow,
      });
    };

    const pushStencil = (
      lx: number,
      ly: number,
      lz: number,
      sw: number,
      sh: number,
      rotY: number
    ): void => {
      dummy.position.set(cx + lx, ly, cz + lz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sw, sh, 1);
      dummy.updateMatrix();
      parts.push({ poolIdx: POOL_STENCIL, matrix: dummy.matrix.clone(), castShadow: false });
    };

    const addParapetAndRoof = (
      rw: number,
      rd: number,
      topY: number,
      parapetH = 0.65,
      parapetThick = 0.42,
      wallPool = POOL_CONCRETE,
      useShade = true
    ): void => {
      const capH = 0.08;
      const wallH = Math.max(0.2, parapetH - capH);
      const wallY = topY - capH - wallH * 0.5;
      const deckY = topY - parapetH * 0.58;
      pushBox(
        POOL_ROOF,
        0,
        deckY,
        0,
        Math.max(0.5, rw - parapetThick * 2 - 0.04),
        0.14,
        Math.max(0.5, rd - parapetThick * 2 - 0.04),
        false,
        false
      );
      pushBox(wallPool, 0, wallY, -rd * 0.5 + parapetThick * 0.5, rw - 0.02, wallH, parapetThick, useShade);
      pushBox(wallPool, 0, wallY, rd * 0.5 - parapetThick * 0.5, rw - 0.02, wallH, parapetThick, useShade);
      pushBox(
        wallPool,
        -rw * 0.5 + parapetThick * 0.5,
        wallY,
        0,
        parapetThick,
        wallH,
        Math.max(0.2, rd - parapetThick * 2 - 0.02),
        useShade
      );
      pushBox(
        wallPool,
        rw * 0.5 - parapetThick * 0.5,
        wallY,
        0,
        parapetThick,
        wallH,
        Math.max(0.2, rd - parapetThick * 2 - 0.02),
        useShade
      );
      const capY = topY - capH * 0.5;
      pushBox(POOL_ALLOY, 0, capY, -rd * 0.5 + parapetThick * 0.5, rw, capH, parapetThick + 0.02);
      pushBox(POOL_ALLOY, 0, capY, rd * 0.5 - parapetThick * 0.5, rw, capH, parapetThick + 0.02);
      pushBox(
        POOL_ALLOY,
        -rw * 0.5 + parapetThick * 0.5,
        capY,
        0,
        parapetThick + 0.02,
        capH,
        Math.max(0.2, rd - parapetThick * 2 - 0.06)
      );
      pushBox(
        POOL_ALLOY,
        rw * 0.5 - parapetThick * 0.5,
        capY,
        0,
        parapetThick + 0.02,
        capH,
        Math.max(0.2, rd - parapetThick * 2 - 0.06)
      );
    };

    const addCornerBeams = (
      bw: number,
      bd: number,
      beamH: number,
      beamSize = 0.48,
      poolIdx = POOL_ALLOY
    ): void => {
      const ox = bw * 0.5 - beamSize * 0.5;
      const oz = bd * 0.5 - beamSize * 0.5;
      const bh = beamH - 0.04;
      const by = bh * 0.5;
      pushBox(poolIdx, -ox, by, -oz, beamSize, bh, beamSize);
      pushBox(poolIdx, ox, by, -oz, beamSize, bh, beamSize);
      pushBox(poolIdx, -ox, by, oz, beamSize, bh, beamSize);
      pushBox(poolIdx, ox, by, oz, beamSize, bh, beamSize);
    };

    if (arch === 'brutalist_tower_b') {
      // 3-Tier Dark Steel & Concrete Ziggurat Spire with Twin Comms Masts (strictly stacked, zero coplanar faces)
      const tier1H = h * 0.44;
      const tier2H = h * 0.34;
      const tier3H = Math.max(1.8, h - tier1H - tier2H);
      const t2W = w * 0.78;
      const t2D = d * 0.78;
      const t3W = w * 0.52;
      const t3D = d * 0.52;

      // Tier 1 podium (0 .. tier1H - 0.20) + collar (tier1H - 0.20 .. tier1H)
      const t1BodyH = tier1H - 0.2;
      pushBox(POOL_DARK_STEEL, 0, t1BodyH * 0.5, 0, w - 0.16, t1BodyH, d - 0.16);
      addCornerBeams(w, d, t1BodyH, 0.54, POOL_ALLOY);
      pushBox(POOL_ALLOY, 0, t1BodyH + 0.1, 0, w - 0.02, 0.2, d - 0.02);

      // Tier 2 mid-tower (tier1H .. t2Top - 0.18) + exoskeleton ribs + collar (t2Top - 0.18 .. t2Top)
      const t2Base = tier1H;
      const t2BodyH = tier2H - 0.18;
      const t2Top = t2Base + tier2H;
      pushBox(POOL_CONCRETE, 0, t2Base + t2BodyH * 0.5, 0, t2W - 0.18, t2BodyH, t2D - 0.18, true);
      const ribH = t2BodyH - 0.04;
      for (const s of [-1, 1]) {
        pushBox(POOL_ALLOY, s * (t2W * 0.5 - 0.19), t2Base + ribH * 0.5, 0, 0.34, ribH, t2D * 0.62);
        pushBox(POOL_ALLOY, 0, t2Base + ribH * 0.5, s * (t2D * 0.5 - 0.19), t2W * 0.62, ribH, 0.34);
      }
      pushBox(POOL_ALLOY, 0, t2Top - 0.09, 0, t2W, 0.18, t2D);

      // Tier 3 armored penthouse (t2Top .. h - 0.18) + collar (h - 0.18 .. h) + raised roof cap (h .. h + 0.12)
      const t3Base = t2Top;
      const t3BodyH = Math.max(1.2, tier3H - 0.18);
      pushBox(POOL_DARK_STEEL, 0, t3Base + t3BodyH * 0.5, 0, t3W - 0.06, t3BodyH, t3D - 0.06);
      pushBox(POOL_ALLOY, 0, h - 0.09, 0, t3W + 0.08, 0.18, t3D + 0.08);
      pushBox(POOL_ROOF, 0, h + 0.06, 0, t3W - 0.32, 0.12, t3D - 0.32, false, false);
      const mastOff = Math.min(t3W * 0.25, 1.2);
      pushCyl(POOL_PIPE, -mastOff, h + 1.22, 0, 0.1, 2.2, 0, 0, 0, false, false);
      pushCyl(POOL_PIPE, mastOff, h + 0.87, 0, 0.09, 1.5, 0, 0, 0, false, false);
      pushBox(POOL_ACCENT_CRIMSON, -mastOff, h + 2.38, 0, 0.22, 0.16, 0.22, false, false);
      pushStencil(0, Math.min(t1BodyH * 0.55, 3.0), d * 0.5 - 0.07, 2.3, 1.15, 0);
    } else if (arch === 'corp_block') {
      // Sawtooth Skylight Factory Hall (Concrete Plinth + Rust-Alloy Hall + Distinct Layered Pilasters)
      const plinthH = Math.min(2.0, h * 0.25);
      const sawH = Math.min(1.4, h * 0.18);
      const hallH = Math.max(2.4, h - plinthH - sawH);
      const alongX = w >= d;

      pushBox(POOL_CONCRETE, 0, plinthH * 0.5, 0, w - 0.12, plinthH, d - 0.12, true);
      pushBox(POOL_ALLOY, 0, plinthH + 0.09, 0, w, 0.18, d);

      const hallBase = plinthH + 0.18;
      const hallSpanH = hallH - 0.18;
      pushBox(POOL_RUST_ALLOY, 0, hallBase + hallSpanH * 0.5, 0, w - 0.26, hallSpanH, d - 0.26);
      pushBox(POOL_LOUVER, 0, hallBase + hallSpanH * 0.52, 0, w - 0.14, Math.min(1.1, hallSpanH * 0.36), d - 0.14, false, false);

      // Exterior structural steel I-beam pilasters stopping below hall top (zero coplanar top)
      const pilH = Math.max(1.2, hallSpanH - 0.08);
      const pilCount = (alongX ? w : d) >= 12 ? 3 : 2;
      for (let i = 0; i < pilCount; i++) {
        const pos = pilCount === 2 ? (i === 0 ? -1 : 1) * ((alongX ? w : d) * 0.34) : (i - 1) * ((alongX ? w : d) * 0.36);
        if (alongX) {
          pushBox(POOL_ALLOY, pos, hallBase + pilH * 0.5, 0, 0.44, pilH, d - 0.02);
        } else {
          pushBox(POOL_ALLOY, 0, hallBase + pilH * 0.5, pos, w - 0.02, pilH, 0.44);
        }
      }

      // 3 Stepped sawtooth roof monitors + raised hoods + amber clerestory strips
      const sawBase = plinthH + hallH;
      const monCount = 3;
      const spanLen = alongX ? w - 0.8 : d - 0.8;
      const monStep = spanLen / monCount;
      for (let i = 0; i < monCount; i++) {
        const off = (i - 1) * monStep;
        const mw = alongX ? monStep * 0.72 : w - 0.6;
        const md = alongX ? d - 0.6 : monStep * 0.72;
        const mh = i === 1 ? sawH : sawH * 0.78;
        const mx = alongX ? off : 0;
        const mz = alongX ? 0 : off;
        pushBox(POOL_RUST_ALLOY, mx, sawBase + mh * 0.5, mz, mw, mh, md);
        pushBox(POOL_ALLOY, mx, sawBase + mh + 0.07, mz, mw + 0.12, 0.14, md + 0.12);
        pushBox(
          POOL_ACCENT_AMBER,
          alongX ? mx + mw * 0.5 + 0.02 : mx,
          sawBase + mh * 0.58,
          alongX ? mz : mz + md * 0.5 + 0.02,
          alongX ? 0.06 : mw * 0.72,
          0.18,
          alongX ? md * 0.72 : 0.06,
          false,
          false
        );
      }
      const stackOff = Math.min((alongX ? w : d) * 0.32, 3.4);
      pushCyl(POOL_PIPE, alongX ? -stackOff : 0, h - 0.1, alongX ? 0 : -stackOff, 0.28, 1.8, 0, 0, 0, false, false);
      pushCyl(POOL_PIPE, alongX ? stackOff : 0, h - 0.1, alongX ? 0 : stackOff, 0.28, 1.8, 0, 0, 0, false, false);
      pushStencil(0, Math.min(plinthH * 0.52, h * 0.35), d * 0.5 - 0.05, 2.2, 1.1, 0);
    } else if (arch === 'server_monolith') {
      // Dark Gunmetal Cryo Data Vault (Strict >=0.05m shell clearances)
      const bodyH = h - 0.65;
      pushBox(POOL_DARK_STEEL, 0, bodyH * 0.5, 0, w - 0.28, bodyH, d - 0.28);
      addCornerBeams(w, d, bodyH - 0.04, 0.5, POOL_ALLOY);

      // Dense titanium heat-sink radiator fins
      const finH = bodyH - 0.08;
      const finSpan = w >= d ? w : d;
      const finSteps = finSpan >= 12 ? 4 : 3;
      for (let i = 0; i < finSteps; i++) {
        const t = (i / (finSteps - 1) - 0.5) * 0.62;
        if (w >= d) {
          pushBox(POOL_ALLOY, w * t, finH * 0.5, 0, 0.32, finH, d - 0.02);
        } else {
          pushBox(POOL_ALLOY, 0, finH * 0.5, d * t, w - 0.02, finH, 0.32);
        }
      }

      // Concentric louver band (w-0.18) and proud ice-teal slit (w-0.10), both inside fins (w-0.02)
      const bandY = Math.min(bodyH * 0.52, 3.8);
      pushBox(POOL_LOUVER, 0, bandY, 0, w - 0.18, 1.7, d - 0.18, false, false);
      pushBox(POOL_ACCENT_TEAL, 0, bandY, 0, w - 0.1, 0.16, d - 0.1, false, false);

      addParapetAndRoof(w, d, h, 0.65, 0.4, POOL_DARK_STEEL, false);

      // Twin horizontal cylindrical cryo-condenser drums on roof deck
      const alongX = w >= d;
      const drumOff = (alongX ? d : w) * 0.18;
      const drumLen = Math.max(2.2, (alongX ? w : d) * 0.62);
      for (const s of [-1, 1]) {
        pushCyl(
          POOL_PIPE,
          alongX ? 0 : s * drumOff,
          h - 0.02,
          alongX ? s * drumOff : 0,
          0.42,
          drumLen,
          alongX ? 0 : Math.PI * 0.5,
          alongX ? Math.PI * 0.5 : 0,
          0,
          false,
          false
        );
      }
      pushStencil(0, Math.min(bodyH * 0.24, 2.1), d * 0.5 - 0.13, 2.2, 1.1, 0);
    } else if (arch === 'industrial_relay' || arch === 'neon_hub') {
      // Lower Fortified Substation Bunker + Open-Air 4-Leg Steel Truss Tower
      const bunkerH = Math.max(3.6, h * 0.54);
      const trussH = Math.max(2.4, h - bunkerH);
      const bunkerBodyH = bunkerH - 0.2;

      pushBox(POOL_RUST_ALLOY, 0, bunkerBodyH * 0.5, 0, w - 0.24, bunkerBodyH, d - 0.24);
      addCornerBeams(w, d, bunkerBodyH, 0.52, POOL_DARK_STEEL);
      pushBox(POOL_ACCENT_AMBER, 0, bunkerBodyH - 0.18, 0, w - 0.12, 0.12, d - 0.12, false, false);
      pushBox(POOL_ALLOY, 0, bunkerBodyH + 0.1, 0, w, 0.2, d);
      pushBox(POOL_ROOF, 0, bunkerH + 0.06, 0, w - 0.56, 0.12, d - 0.56, false, false);

      // Open-air 4-leg truss tower with two non-overlapping ring collars
      const legSpanW = Math.max(2.6, w * 0.64);
      const legSpanD = Math.max(2.6, d * 0.64);
      const lxOff = legSpanW * 0.5 - 0.22;
      const lzOff = legSpanD * 0.5 - 0.22;
      const trussCY = bunkerH + 0.12 + trussH * 0.5;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          pushBox(POOL_ALLOY, sx * lxOff, trussCY, sz * lzOff, 0.36, trussH - 0.12, 0.36);
        }
      }
      for (const frac of [0.36, 0.72]) {
        const cy = bunkerH + trussH * frac;
        pushBox(POOL_ALLOY, 0, cy, -lzOff, legSpanW - 0.42, 0.22, 0.24);
        pushBox(POOL_ALLOY, 0, cy, lzOff, legSpanW - 0.42, 0.22, 0.24);
        pushBox(POOL_ALLOY, -lxOff, cy, 0, 0.24, 0.22, Math.max(0.4, legSpanD - 0.44));
        pushBox(POOL_ALLOY, lxOff, cy, 0, 0.24, 0.22, Math.max(0.4, legSpanD - 0.44));
      }
      pushCyl(POOL_PIPE, 0, trussCY, 0, 0.26, trussH - 0.12, 0, 0, 0, false, false);

      // Upper equipment platform + microwave drum/dish + amber beacon
      pushBox(POOL_DARK_STEEL, 0, h - 0.22, 0, legSpanW + 0.5, 0.44, legSpanD + 0.5);
      pushCyl(POOL_PIPE, -legSpanW * 0.2, h + 0.52, 0, 0.58, 0.45, Math.PI * 0.5, 0, 0.45, false, false);
      pushCyl(POOL_PIPE, legSpanW * 0.22, h + 0.85, 0, 0.11, 1.7, 0, 0, 0, false, false);
      pushBox(POOL_ACCENT_AMBER, legSpanW * 0.22, h + 1.74, 0, 0.22, 0.16, 0.22, false, false);
      pushStencil(0, Math.min(bunkerBodyH * 0.52, 2.8), d * 0.5 - 0.11, 2.2, 1.1, 0);
    } else if (arch === 'cooling_silo') {
      // Oxidized Containment Plinth + Pale Bone-Concrete Refinery Silos + Catwalk Bridge
      const plinthH = 2.4;
      const plinthBodyH = plinthH - 0.16;
      pushBox(POOL_RUST_ALLOY, 0, plinthBodyH * 0.5, 0, w - 0.2, plinthBodyH, d - 0.2);
      addCornerBeams(w, d, plinthBodyH, 0.52, POOL_DARK_STEEL);
      pushBox(POOL_ACCENT_AMBER, 0, plinthBodyH - 0.2, 0, w - 0.1, 0.12, d - 0.1, false, false);
      pushBox(POOL_ALLOY, 0, plinthBodyH + 0.08, 0, w, 0.16, d);

      const siloH = Math.max(4.0, h - plinthH - 0.25);
      const siloY = plinthH + 0.08 + siloH * 0.5;
      const longDim = Math.max(w, d);
      const shortDim = Math.min(w, d);
      const twin = longDim >= 11.5;
      if (twin) {
        const r = Math.min((longDim - 0.8) * 0.25, (shortDim - 0.6) * 0.5);
        const off = Math.min(longDim * 0.25, longDim * 0.5 - r - 0.22);
        const alongX = w >= d;
        for (const s of [-1, 1]) {
          const sx = alongX ? s * off : 0;
          const sz = alongX ? 0 : s * off;
          pushCyl(POOL_BONE_CYL, sx, siloY, sz, r, siloH, 0, 0, 0, false, true);
          pushCyl(POOL_PIPE, sx, plinthH + siloH * 0.34, sz, r + 0.14, 0.24, 0, 0, 0, false, false);
          pushCyl(POOL_PIPE, sx, plinthH + siloH * 0.68, sz, r + 0.14, 0.24, 0, 0, 0, false, false);
          pushCyl(POOL_PIPE, sx, h - 0.12, sz, r * 0.72, 0.32, 0, 0, 0, false, false);
        }
        pushBox(
          POOL_ALLOY,
          0,
          h - 0.58,
          0,
          alongX ? Math.max(0.6, off * 2 - r * 1.4) : Math.max(1.2, r * 0.75),
          0.18,
          alongX ? Math.max(1.2, r * 0.75) : Math.max(0.6, off * 2 - r * 1.4)
        );
        pushCyl(
          POOL_PIPE,
          0,
          h - 0.22,
          0,
          0.22,
          off * 2,
          alongX ? 0 : Math.PI * 0.5,
          alongX ? Math.PI * 0.5 : 0,
          0,
          false,
          false
        );
      } else {
        const r = Math.max(1.2, shortDim * 0.5 - 0.34);
        pushCyl(POOL_BONE_CYL, 0, siloY, 0, r, siloH, 0, 0, 0, false, true);
        pushCyl(POOL_PIPE, 0, plinthH + siloH * 0.34, 0, r + 0.15, 0.26, 0, 0, 0, false, false);
        pushCyl(POOL_PIPE, 0, plinthH + siloH * 0.68, 0, r + 0.15, 0.26, 0, 0, 0, false, false);
        pushCyl(POOL_PIPE, 0, h - 0.1, 0, r * 0.68, 0.34, 0, 0, 0, false, false);
      }
      pushStencil(0, 1.25, d * 0.5 - 0.09, 2.2, 1.1, 0);
    } else if (arch === 'octa_bunker') {
      // Pale Bone-Concrete Chamfered Plinth + Cantilevered Dark-Steel Octagonal ATC Watchtower
      const baseH = Math.min(4.6, h * 0.42);
      pushBox(POOL_BONE_CONCRETE, 0, (baseH - 0.16) * 0.5, 0, w - 0.12, baseH - 0.16, d * 0.72);
      pushBox(POOL_BONE_CONCRETE, 0, (baseH - 0.08) * 0.5, 0, w * 0.72, baseH - 0.08, d - 0.12);
      const octR = Math.min(w, d) * 0.49;
      pushCyl(POOL_OCTAGON, 0, baseH * 0.5, 0, octR, baseH, 0, 0, Math.PI / 8, true);
      pushBox(POOL_ALLOY, 0, baseH + 0.1, 0, w * 0.84, 0.2, d * 0.84);

      const capH = 0.16;
      const totalUpperH = Math.max(2.6, h - baseH - 0.2 - capH);
      const deckH = Math.min(2.0, totalUpperH * 0.46);
      const neckH = Math.max(1.0, totalUpperH - deckH);
      const neckR = octR * 0.62;
      const deckR = octR * 0.86;

      // Slimmer dark-steel octagonal neck (baseH + 0.2 .. deckBottom)
      const neckBottom = baseH + 0.2;
      const deckBottom = neckBottom + neckH;
      pushCyl(POOL_DARK_STEEL_OCT, 0, neckBottom + neckH * 0.5, 0, neckR, neckH, 0, 0, Math.PI / 8);

      // Cantilevered wider 360 observation pod + recessed teal ATC visor slit (deckBottom .. h - capH)
      const deckY = deckBottom + deckH * 0.5;
      pushCyl(POOL_DARK_STEEL_OCT, 0, deckY, 0, deckR, deckH, 0, 0, Math.PI / 8);
      pushCyl(POOL_ACCENT_TEAL_OCT, 0, deckY + 0.12, 0, deckR + 0.06, 0.24, 0, 0, Math.PI / 8, false, false);
      pushCyl(POOL_PIPE, 0, deckBottom - 0.1, 0, deckR + 0.04, 0.16, 0, 0, 0, false, false);

      // Roof cap sitting strictly on top of deck + radar crossbar
      pushBox(POOL_ALLOY, 0, h - capH * 0.5, 0, deckR * 1.45, capH, deckR * 1.45);
      pushCyl(POOL_PIPE, 0, h + 0.7, 0, 0.14, 1.4, 0, 0, 0, false, false);
      pushBox(POOL_ALLOY, 0, h + 1.32, 0, 1.8, 0.2, 0.28);
      pushBox(POOL_ACCENT_CRIMSON, 0, h + 1.5, 0, 0.2, 0.14, 0.2, false, false);
      pushStencil(0, baseH * 0.52, d * 0.5 - 0.05, 2.2, 1.1, 0);
    } else if (arch === 'gantry_hall') {
      // Weathered Rust-Alloy Freight Hangar + 3 Titanium Portal Arches + Traveling Crane Carriage
      const hallH = h * 0.66;
      const baseH = Math.min(1.5, hallH * 0.24);
      const coreInset = 0.28;
      pushBox(POOL_CONCRETE, 0, baseH * 0.5, 0, w - coreInset, baseH, d - coreInset, true);
      pushBox(
        POOL_RUST_ALLOY,
        0,
        baseH + (hallH - baseH) * 0.5,
        0,
        w - coreInset,
        hallH - baseH,
        d - coreInset
      );
      pushBox(POOL_LOUVER, 0, hallH * 0.44, 0, w - 0.16, 1.1, d - 0.16, false, false);
      pushBox(POOL_ACCENT_AMBER, 0, hallH * 0.78, 0, w - 0.16, 0.16, d - 0.16, false, false);
      pushBox(POOL_ROOF, 0, hallH + 0.06, 0, w - 0.36, 0.12, d - 0.36, false, false);

      // 3 Portal gantry arches rising cleanly above the hall
      const alongX = w >= d;
      const spanLen = alongX ? w : d;
      const frameSpan = alongX ? d : w;
      const archCount = 3;
      const legH = h - 0.3;
      for (let i = 0; i < archCount; i++) {
        const pos = (i - 1) * (spanLen * 0.38);
        const legOff = frameSpan * 0.5 - 0.24;
        if (alongX) {
          pushBox(POOL_ALLOY, pos, legH * 0.5, -legOff, 0.5, legH, 0.5);
          pushBox(POOL_ALLOY, pos, legH * 0.5, legOff, 0.5, legH, 0.5);
          pushBox(POOL_ALLOY, pos, h - 0.15, 0, 0.54, 0.3, frameSpan);
        } else {
          pushBox(POOL_ALLOY, -legOff, legH * 0.5, pos, 0.5, legH, 0.5);
          pushBox(POOL_ALLOY, legOff, legH * 0.5, pos, 0.5, legH, 0.5);
          pushBox(POOL_ALLOY, 0, h - 0.15, pos, frameSpan, 0.3, 0.54);
        }
      }
      const railOff = frameSpan * 0.24;
      for (const s of [-1, 1]) {
        pushCyl(
          POOL_PIPE,
          alongX ? 0 : s * railOff,
          h - 0.48,
          alongX ? s * railOff : 0,
          0.18,
          spanLen * 0.86,
          alongX ? 0 : Math.PI * 0.5,
          alongX ? Math.PI * 0.5 : 0,
          0,
          false,
          false
        );
      }
      const carriagePos = spanLen * 0.14;
      pushBox(
        POOL_DARK_STEEL,
        alongX ? carriagePos : 0,
        h - 0.65,
        alongX ? 0 : carriagePos,
        alongX ? 1.1 : frameSpan * 0.64,
        0.42,
        alongX ? frameSpan * 0.64 : 1.1
      );
      pushBox(
        POOL_ACCENT_AMBER,
        alongX ? carriagePos : 0,
        h - 0.98,
        alongX ? 0 : carriagePos,
        0.85,
        0.22,
        0.85,
        false,
        false
      );
      pushStencil(0, Math.min(hallH * 0.48, 2.8), d * 0.5 - coreInset * 0.5 + 0.02, 2.4, 1.2, 0);
    } else {
      // brutalist_tower_a: Pale Bone-Concrete Citadel with Non-Coplanar Tapered Corner Armor Piers
      const bodyH = h - 0.65;
      const coreInset = 0.24;
      pushBox(POOL_BONE_CONCRETE, 0, bodyH * 0.5, 0, w - coreInset, bodyH, d - coreInset);

      const lowerPierH = bodyH * 0.52;
      const corniceH = 0.26;
      const corniceY = bodyH - corniceH * 0.5 - 0.04;
      const upperPierTop = bodyH - corniceH - 0.08;
      const upperPierH = Math.max(0.4, upperPierTop - lowerPierH);
      const lbx = w * 0.5 - 0.48;
      const lbz = d * 0.5 - 0.48;
      const ubx = w * 0.5 - 0.45;
      const ubz = d * 0.5 - 0.45;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          pushBox(POOL_DARK_STEEL, sx * lbx, lowerPierH * 0.5, sz * lbz, 0.96, lowerPierH, 0.96);
          pushBox(
            POOL_DARK_STEEL,
            sx * ubx,
            lowerPierH + upperPierH * 0.5,
            sz * ubz,
            0.78,
            upperPierH,
            0.78
          );
        }
      }

      pushBox(POOL_LOUVER, 0, Math.min(bodyH * 0.44, 3.4), 0, w - 0.14, 1.1, d - 0.14, false, false);
      pushBox(POOL_DARK_STEEL, 0, corniceY, 0, w - 0.02, corniceH, d - 0.02);
      addParapetAndRoof(w, d, h, 0.65, 0.44, POOL_BONE_CONCRETE, false);

      const fanOff = Math.min(w * 0.2, 2.0);
      pushBox(POOL_DARK_STEEL, -fanOff, h - 0.14, -d * 0.1, 1.4, 0.52, 1.4);
      pushCyl(POOL_PIPE, -fanOff, h + 0.18, -d * 0.1, 0.48, 0.24, 0, 0, 0, false, false);
      pushBox(POOL_DARK_STEEL, fanOff, h - 0.14, d * 0.1, 1.4, 0.52, 1.4);
      pushCyl(POOL_PIPE, fanOff, h + 0.18, d * 0.1, 0.48, 0.24, 0, 0, 0, false, false);
      pushStencil(0, Math.min(bodyH * 0.24, 2.1), d * 0.5 - coreInset * 0.5 + 0.02, 2.4, 1.2, 0);
    }

    return parts;
  }

  private buildFullWallBuildings(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    shadowProxyMat: THREE.MeshBasicMaterial,
    unitBox: THREE.BoxGeometry,
    unitCylinder: THREE.CylinderGeometry,
    unitOctagon: THREE.CylinderGeometry,
    unitPlane: THREE.PlaneGeometry,
    concreteTex: THREE.CanvasTexture,
    concreteBump: THREE.CanvasTexture,
    concreteRough: THREE.CanvasTexture,
    darkSteelTex: THREE.CanvasTexture,
    darkSteelBump: THREE.CanvasTexture,
    darkSteelRough: THREE.CanvasTexture,
    boneTex: THREE.CanvasTexture,
    boneBump: THREE.CanvasTexture,
    boneRough: THREE.CanvasTexture,
    rustTex: THREE.CanvasTexture,
    rustBump: THREE.CanvasTexture,
    rustRough: THREE.CanvasTexture,
    genTex: THREE.CanvasTexture,
    genBump: THREE.CanvasTexture,
    genRough: THREE.CanvasTexture,
    roofTex: THREE.CanvasTexture,
    stencil09Tex: THREE.CanvasTexture
  ): void {
    const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
    if (fullWalls.length === 0) return;

    const makePoolMaterial = (
      poolIdx: number,
      shadeIdx: number,
      transparent: boolean
    ): THREE.Material => {
      const shadeColor =
        shadeIdx >= 0 ? BUILDING_SHADE_PALETTE[shadeIdx] : 0xffffff;
      let mat: THREE.Material;
      if (poolIdx === POOL_CONCRETE) {
        mat = createCyberpunkWorldMaterial({
          color: shadeColor,
          map: concreteTex,
          bumpMap: concreteBump,
          bumpScale: 0.045,
          roughnessMap: concreteRough,
          roughness: 1.0,
          metalness: 0.12,
          topSideContrast: true,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.36,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_ROOF) {
        mat = createCyberpunkWorldMaterial({
          color: 0xffffff,
          map: roofTex,
          roughness: 0.94,
          metalness: 0.06,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.36,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_ALLOY) {
        mat = createCyberpunkWorldMaterial({
          color: 0x8c9baa,
          roughness: 0.58,
          metalness: 0.46,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.38,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_LOUVER) {
        mat = createCyberpunkWorldMaterial({
          color: 0xffffff,
          map: genTex,
          bumpMap: genBump,
          bumpScale: 0.04,
          roughnessMap: genRough,
          roughness: 1.0,
          metalness: 0.25,
          topSideContrast: true,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.36,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_PIPE) {
        mat = createCyberpunkWorldMaterial({
          color: 0x768494,
          roughness: 0.54,
          metalness: 0.48,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.38,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_DARK_STEEL) {
        mat = createCyberpunkWorldMaterial({
          color: 0xffffff,
          map: darkSteelTex,
          bumpMap: darkSteelBump,
          bumpScale: 0.045,
          roughnessMap: darkSteelRough,
          roughness: 1.0,
          metalness: 0.38,
          topSideContrast: true,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.38,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_BONE_CONCRETE) {
        mat = createCyberpunkWorldMaterial({
          color: 0xffffff,
          map: boneTex,
          bumpMap: boneBump,
          bumpScale: 0.045,
          roughnessMap: boneRough,
          roughness: 1.0,
          metalness: 0.08,
          topSideContrast: true,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.36,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_RUST_ALLOY) {
        mat = createCyberpunkWorldMaterial({
          color: 0xffffff,
          map: rustTex,
          bumpMap: rustBump,
          bumpScale: 0.045,
          roughnessMap: rustRough,
          roughness: 1.0,
          metalness: 0.24,
          topSideContrast: true,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.36,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_ACCENT_AMBER) {
        mat = createCyberpunkWorldMaterial({
          color: 0xff9633,
          emissive: 0xff9633,
          emissiveIntensity: 0.5,
          roughness: 0.45,
          metalness: 0.2,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.42,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_ACCENT_TEAL) {
        mat = createCyberpunkWorldMaterial({
          color: 0x38bdf8,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.48,
          roughness: 0.42,
          metalness: 0.22,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.42,
          sharedUniforms,
        });
      } else {
        // POOL_ACCENT_CRIMSON
        mat = createCyberpunkWorldMaterial({
          color: 0xff2e4c,
          emissive: 0xff2e4c,
          emissiveIntensity: 0.58,
          roughness: 0.38,
          metalness: 0.2,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.42,
          sharedUniforms,
        });
      }
      mat.depthFunc = THREE.LessEqualDepth;
      return this.trackMat(mat);
    };

    const opaqueMatCache = new Map<string, THREE.Material>();
    const getOpaqueMat = (poolIdx: number, shadeIdx: number): THREE.Material => {
      const key = `${poolIdx}:${shadeIdx}`;
      const existing = opaqueMatCache.get(key);
      if (existing) return existing;
      const mat = makePoolMaterial(poolIdx, shadeIdx, false);
      opaqueMatCache.set(key, mat);
      return mat;
    };

    const depthPrepassMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        transparent: true,
      })
    );

    const stencilMat = this.trackMat(
      createNoirDecalMaterial(stencil09Tex, sharedUniforms, { fovDimFactor: 0.36 })
    );
    this.sharedStencilMat = stencilMat;
    this.makeGhostMat = (poolIdx, shadeIdx) => makePoolMaterial(poolIdx, shadeIdx, true);
    this.makeGhostStencilMat = () =>
      this.trackMat(createNoirDecalMaterial(stencil09Tex, sharedUniforms, { fovDimFactor: 0.36 }));

    interface BuildingBuildItem {
      block: MapColliderBlock;
      aabb: AABB2D;
      shadeIdx: number;
      parts: PartSpec[];
    }

    const perBuildingParts: BuildingBuildItem[] = [];
    const shadowBoxMatrices: THREE.Matrix4[] = [];
    const shadowCylMatrices: THREE.Matrix4[] = [];
    const shadowOctMatrices: THREE.Matrix4[] = [];

    for (const b of fullWalls) {
      const shadeIdx = hashBlockId(b.id) % BUILDING_SHADE_PALETTE.length;
      const shadeHex = BUILDING_SHADE_PALETTE[shadeIdx];
      const parts = this.composeBuildingParts(b, shadeHex);
      for (const p of parts) {
        if (p.castShadow !== false) {
          if (p.poolIdx === POOL_CONCRETE_CYL || p.poolIdx === POOL_BONE_CYL) {
            shadowCylMatrices.push(p.matrix);
          } else if (p.poolIdx === POOL_OCTAGON || p.poolIdx === POOL_DARK_STEEL_OCT) {
            shadowOctMatrices.push(p.matrix);
          } else if (
            p.poolIdx === POOL_CONCRETE ||
            p.poolIdx === POOL_ALLOY ||
            p.poolIdx === POOL_DARK_STEEL ||
            p.poolIdx === POOL_BONE_CONCRETE ||
            p.poolIdx === POOL_RUST_ALLOY
          ) {
            shadowBoxMatrices.push(p.matrix);
          }
        }
      }
      perBuildingParts.push({ block: b, aabb: getBlockAABB(b), shadeIdx, parts });
    }

    // Permanent shadow proxy InstancedMeshes (never hidden during ghost cutaway)
    const buildShadowProxyInst = (geo: THREE.BufferGeometry, matrices: THREE.Matrix4[]): void => {
      if (matrices.length === 0) return;
      const inst = this.trackInst(new THREE.InstancedMesh(geo, shadowProxyMat, matrices.length));
      inst.castShadow = true;
      inst.receiveShadow = false;
      for (let i = 0; i < matrices.length; i++) {
        inst.setMatrixAt(i, matrices[i]);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
    };
    buildShadowProxyInst(unitBox, shadowBoxMatrices);
    buildShadowProxyInst(unitCylinder, shadowCylMatrices);
    buildShadowProxyInst(unitOctagon, shadowOctMatrices);

    // Group flush-touching compound FULL_WALL wings (L/T/U buildings) via union-find
    const nItems = perBuildingParts.length;
    const parent = new Int32Array(nItems);
    for (let i = 0; i < nItems; i++) parent[i] = i;
    const findRoot = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    for (let i = 0; i < nItems; i++) {
      const a = perBuildingParts[i].aabb;
      for (let j = i + 1; j < nItems; j++) {
        const b = perBuildingParts[j].aabb;
        if (
          a.minX <= b.maxX + 0.15 &&
          a.maxX >= b.minX - 0.15 &&
          a.minZ <= b.maxZ + 0.15 &&
          a.maxZ >= b.minZ - 0.15
        ) {
          const ri = findRoot(i);
          const rj = findRoot(j);
          if (ri !== rj) parent[rj] = ri;
        }
      }
    }

    const groupedItems = new Map<number, BuildingBuildItem[]>();
    for (let i = 0; i < nItems; i++) {
      const r = findRoot(i);
      let list = groupedItems.get(r);
      if (!list) {
        list = [];
        groupedItems.set(r, list);
      }
      list.push(perBuildingParts[i]);
    }

    const getSourceGeometry = (poolIdx: number): THREE.BufferGeometry => {
      if (
        poolIdx === POOL_PIPE ||
        poolIdx === POOL_CONCRETE_CYL ||
        poolIdx === POOL_BONE_CYL
      ) {
        return unitCylinder;
      }
      if (
        poolIdx === POOL_OCTAGON ||
        poolIdx === POOL_DARK_STEEL_OCT ||
        poolIdx === POOL_ACCENT_TEAL_OCT
      ) {
        return unitOctagon;
      }
      if (poolIdx === POOL_STENCIL) {
        return unitPlane;
      }
      return unitBox;
    };

    const normalizeMaterialPool = (poolIdx: number): number => {
      if (poolIdx === POOL_CONCRETE_CYL || poolIdx === POOL_OCTAGON) return POOL_CONCRETE;
      if (poolIdx === POOL_BONE_CYL) return POOL_BONE_CONCRETE;
      if (poolIdx === POOL_DARK_STEEL_OCT) return POOL_DARK_STEEL;
      if (poolIdx === POOL_ACCENT_TEAL_OCT) return POOL_ACCENT_TEAL;
      return poolIdx;
    };

    // Merge each building (or compound L/T/U building) into ONE unified entity
    for (const groupWings of groupedItems.values()) {
      const buckets = new Map<
        string,
        { poolIdx: number; shadeIdx: number; geos: THREE.BufferGeometry[] }
      >();
      const stencilGeos: THREE.BufferGeometry[] = [];
      const wings: Array<{ aabb: AABB2D; height: number }> = [];

      for (const wing of groupWings) {
        wings.push({ aabb: wing.aabb, height: wing.block.visualHeight });
        for (const p of wing.parts) {
          const srcGeo = getSourceGeometry(p.poolIdx);
          const transformed = srcGeo.clone();
          transformed.applyMatrix4(p.matrix);

          if (p.poolIdx === POOL_STENCIL) {
            stencilGeos.push(transformed);
            continue;
          }

          const matPoolIdx = normalizeMaterialPool(p.poolIdx);
          const shadeIdx = matPoolIdx === POOL_CONCRETE ? wing.shadeIdx : -1;
          const bKey = `${matPoolIdx}:${shadeIdx}`;
          let bucket = buckets.get(bKey);
          if (!bucket) {
            bucket = { poolIdx: matPoolIdx, shadeIdx, geos: [] };
            buckets.set(bKey, bucket);
          }
          bucket.geos.push(transformed);
        }
      }

      const bucketMergedGeos: THREE.BufferGeometry[] = [];
      const opaqueMats: THREE.Material[] = [];
      const poolKeys: Array<{ poolIdx: number; shadeIdx: number }> = [];

      for (const bucket of buckets.values()) {
        const mergedBucket =
          bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
        if (bucket.geos.length > 1) {
          for (const g of bucket.geos) g.dispose();
        }
        if (!mergedBucket) {
          throw new Error('Failed to merge building material bucket geometries');
        }
        bucketMergedGeos.push(mergedBucket);
        opaqueMats.push(getOpaqueMat(bucket.poolIdx, bucket.shadeIdx));
        poolKeys.push({ poolIdx: bucket.poolIdx, shadeIdx: bucket.shadeIdx });
      }

      const solidGeo =
        bucketMergedGeos.length === 1
          ? bucketMergedGeos[0]
          : mergeGeometries(bucketMergedGeos, true);
      if (bucketMergedGeos.length > 1) {
        for (const g of bucketMergedGeos) g.dispose();
      }
      if (!solidGeo) {
        throw new Error('Failed to merge building solid geometry');
      }
      this.trackGeo(solidGeo);

      const solidMesh = new THREE.Mesh(solidGeo, opaqueMats);
      solidMesh.castShadow = false;
      solidMesh.receiveShadow = true;
      solidMesh.renderOrder = 0;

      const prepassMesh = new THREE.Mesh(solidGeo, depthPrepassMat);
      prepassMesh.castShadow = false;
      prepassMesh.receiveShadow = false;
      prepassMesh.renderOrder = 8;
      prepassMesh.visible = false;

      let stencilMesh: THREE.Mesh | null = null;
      if (stencilGeos.length > 0) {
        const mergedStencil =
          stencilGeos.length === 1 ? stencilGeos[0] : mergeGeometries(stencilGeos, false);
        if (stencilGeos.length > 1) {
          for (const g of stencilGeos) g.dispose();
        }
        if (mergedStencil) {
          this.trackGeo(mergedStencil);
          stencilMesh = new THREE.Mesh(mergedStencil, stencilMat);
          stencilMesh.castShadow = false;
          stencilMesh.receiveShadow = true;
          stencilMesh.renderOrder = 1;
          this.group.add(stencilMesh);
        }
      }

      this.group.add(prepassMesh, solidMesh);

      this.mergedBuildings.push({
        wings,
        solidMesh,
        prepassMesh,
        stencilMesh,
        opaqueMats,
        poolKeys,
        ghostMats: null,
        ghostStencilMat: null,
        fadeFactor: 0,
        holdTimerSec: 0,
        isGhostVisible: false,
      });
    }
  }

  private buildCovers(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    unitBox: THREE.BoxGeometry,
    unitCylinder: THREE.CylinderGeometry,
    unitPlane: THREE.PlaneGeometry,
    lowCoverTex: THREE.CanvasTexture,
    lowCoverBump: THREE.CanvasTexture,
    lowCoverRough: THREE.CanvasTexture,
    crateTex: THREE.CanvasTexture,
    crateBump: THREE.CanvasTexture,
    crateRough: THREE.CanvasTexture,
    genTex: THREE.CanvasTexture,
    genBump: THREE.CanvasTexture,
    genRough: THREE.CanvasTexture,
    ballastTex: THREE.CanvasTexture,
    ballastBump: THREE.CanvasTexture,
    ballastRough: THREE.CanvasTexture,
    roadblockTex: THREE.CanvasTexture,
    roadblockBump: THREE.CanvasTexture,
    roadblockRough: THREE.CanvasTexture,
    vehicleTex: THREE.CanvasTexture,
    vehicleBump: THREE.CanvasTexture,
    vehicleRough: THREE.CanvasTexture,
    boneTex: THREE.CanvasTexture,
    boneBump: THREE.CanvasTexture,
    boneRough: THREE.CanvasTexture,
    rustTex: THREE.CanvasTexture,
    rustBump: THREE.CanvasTexture,
    rustRough: THREE.CanvasTexture,
    stencil09Tex: THREE.CanvasTexture
  ): void {
    const covers = map.blocks.filter(
      (b) => b.coverType === 'LOW_COVER' || b.coverType === 'MID_COVER'
    );
    if (covers.length === 0) return;

    const concreteCoverMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: lowCoverTex,
        bumpMap: lowCoverBump,
        bumpScale: 0.04,
        roughnessMap: lowCoverRough,
        roughness: 1.0,
        metalness: 0.25,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const crateMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: crateTex,
        bumpMap: crateBump,
        bumpScale: 0.045,
        roughnessMap: crateRough,
        roughness: 1.0,
        metalness: 0.28,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const generatorMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: genTex,
        bumpMap: genBump,
        bumpScale: 0.04,
        roughnessMap: genRough,
        roughness: 1.0,
        metalness: 0.34,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const ballastMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: ballastTex,
        bumpMap: ballastBump,
        bumpScale: 0.045,
        roughnessMap: ballastRough,
        roughness: 1.0,
        metalness: 0.05,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const roadblockMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: roadblockTex,
        bumpMap: roadblockBump,
        bumpScale: 0.04,
        roughnessMap: roadblockRough,
        roughness: 1.0,
        metalness: 0.35,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const vehicleDarkMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: vehicleTex,
        bumpMap: vehicleBump,
        bumpScale: 0.04,
        roughnessMap: vehicleRough,
        roughness: 1.0,
        metalness: 0.42,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const vanBodyMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: boneTex,
        bumpMap: boneBump,
        bumpScale: 0.035,
        roughnessMap: boneRough,
        roughness: 1.0,
        metalness: 0.24,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const truckCabMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: rustTex,
        bumpMap: rustBump,
        bumpScale: 0.04,
        roughnessMap: rustRough,
        roughness: 1.0,
        metalness: 0.3,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const windowMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x161d26,
        roughness: 0.28,
        metalness: 0.55,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    const tireMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x1e2228,
        roughness: 0.92,
        metalness: 0.04,
        contactAO: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    const trimMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x7f8e9d,
        roughness: 0.56,
        metalness: 0.46,
        contactAO: true,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    const skidMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x353e49,
        roughness: 0.62,
        metalness: 0.42,
        contactAO: true,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    const cautionMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xd98028,
        emissive: 0xff9633,
        emissiveIntensity: 0.34,
        roughness: 0.48,
        metalness: 0.2,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    const taillightMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xff2e4c,
        emissive: 0xff2e4c,
        emissiveIntensity: 0.52,
        roughness: 0.4,
        metalness: 0.2,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    );
    const stencilMat = this.trackMat(
      createNoirDecalMaterial(stencil09Tex, sharedUniforms, { fovDimFactor: 0.36 })
    );

    const concreteMatrices: THREE.Matrix4[] = [];
    const crateMatrices: THREE.Matrix4[] = [];
    const genMatrices: THREE.Matrix4[] = [];
    const ballastMatrices: THREE.Matrix4[] = [];
    const roadblockMatrices: THREE.Matrix4[] = [];
    const vehicleDarkMatrices: THREE.Matrix4[] = [];
    const vanBodyMatrices: THREE.Matrix4[] = [];
    const truckCabMatrices: THREE.Matrix4[] = [];
    const windowMatrices: THREE.Matrix4[] = [];
    const tireCylMatrices: THREE.Matrix4[] = [];
    const tankCylMatrices: THREE.Matrix4[] = [];
    const pipeCylMatrices: THREE.Matrix4[] = [];
    const trimMatrices: THREE.Matrix4[] = [];
    const skidMatrices: THREE.Matrix4[] = [];
    const cautionMatrices: THREE.Matrix4[] = [];
    const taillightMatrices: THREE.Matrix4[] = [];
    const stencilMatrices: THREE.Matrix4[] = [];

    const dummy = new THREE.Object3D();
    const pushM = (
      arr: THREE.Matrix4[],
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      rotY = 0,
      rotX = 0,
      rotZ = 0
    ): void => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(rotX, rotY, rotZ);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      arr.push(dummy.matrix.clone());
    };

    for (const b of covers) {
      const { halfW, halfD } = getBlockExtents(b);
      const w = halfW * 2;
      const d = halfD * 2;
      const h = b.visualHeight;
      const alongX = w >= d;

      if (b.meshId === 'generator_low' || b.meshId === 'server_rack_low') {
        const skidH = 0.16;
        const capH = 0.09;
        const housingH = Math.max(0.55, h - skidH - capH);

        pushM(skidMatrices, b.x, skidH * 0.5, b.z, w, skidH, d);
        pushM(genMatrices, b.x, skidH + housingH * 0.5, b.z, w - 0.16, housingH, d - 0.16);

        const ox = halfW - 0.1;
        const oz = halfD - 0.1;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            pushM(
              trimMatrices,
              b.x + sx * ox,
              skidH + housingH * 0.5,
              b.z + sz * oz,
              0.16,
              housingH - 0.04,
              0.16
            );
          }
        }
        pushM(trimMatrices, b.x, skidH + housingH + capH * 0.5, b.z, w - 0.04, capH, d - 0.04);

        const stackOff = (alongX ? halfW : halfD) - 0.42;
        pushM(
          pipeCylMatrices,
          b.x + (alongX ? stackOff : 0),
          h + 0.08,
          b.z + (alongX ? 0 : stackOff),
          0.16,
          0.22,
          0.16
        );

        pushM(
          cautionMatrices,
          b.x,
          skidH + housingH - 0.12,
          b.z,
          alongX ? Math.min(1.4, w * 0.36) : w - 0.08,
          0.08,
          alongX ? d - 0.08 : Math.min(1.4, d * 0.36)
        );
      } else if (b.meshId === 'cargo_crate_low') {
        const capH = 0.1;
        const bodyH = h - capH;
        pushM(crateMatrices, b.x, bodyH * 0.5, b.z, w - 0.14, bodyH, d - 0.14);
        const ox = halfW - 0.12;
        const oz = halfD - 0.12;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            pushM(trimMatrices, b.x + sx * ox, bodyH * 0.5, b.z + sz * oz, 0.24, bodyH - 0.04, 0.24);
          }
        }
        pushM(trimMatrices, b.x, h - capH * 0.5, b.z, w, capH, d);
        if (alongX) {
          pushM(stencilMatrices, b.x, h * 0.5, b.z + halfD - 0.05, 1.0, 0.5, 1, 0);
        } else {
          pushM(stencilMatrices, b.x + halfW - 0.05, h * 0.5, b.z, 1.0, 0.5, 1, Math.PI * 0.5);
        }
      } else if (b.meshId === 'sandbag_wall_low') {
        // Ballast pallet skid + 3 stepped courses of stacked industrial sandbags + corner posts
        const skidH = 0.14;
        const remH = Math.max(0.5, h - skidH);
        const tierH = remH / 3;
        pushM(skidMatrices, b.x, skidH * 0.5, b.z, w, skidH, d);
        pushM(ballastMatrices, b.x, skidH + tierH * 0.5, b.z, w - 0.08, tierH - 0.01, d - 0.08);
        pushM(
          ballastMatrices,
          b.x,
          skidH + tierH * 1.5,
          b.z,
          Math.max(0.4, w - 0.22),
          tierH - 0.01,
          Math.max(0.4, d - 0.22)
        );
        pushM(
          ballastMatrices,
          b.x,
          skidH + tierH * 2.5,
          b.z,
          Math.max(0.35, w - 0.36),
          tierH - 0.01,
          Math.max(0.35, d - 0.36)
        );
        const ox = halfW - 0.08;
        const oz = halfD - 0.08;
        const postH = h * 0.72;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            pushM(trimMatrices, b.x + sx * ox, postH * 0.5, b.z + sz * oz, 0.12, postH, 0.12);
          }
        }
      } else if (b.meshId === 'pipe_rack_low') {
        // 3 concrete cradles + 3 stacked horizontal steel pressure pipes with end flanges
        const len = alongX ? w : d;
        const thick = alongX ? d : w;
        const pipeR = Math.min(0.22, (thick - 0.16) * 0.24);
        const cradleW = 0.28;
        for (const t of [-0.36, 0, 0.36]) {
          pushM(
            concreteCoverMat ? concreteMatrices : skidMatrices,
            b.x + (alongX ? len * t : 0),
            Math.min(0.48, h * 0.45) * 0.5,
            b.z + (alongX ? 0 : len * t),
            alongX ? cradleW : thick,
            Math.min(0.48, h * 0.45),
            alongX ? thick : cradleW
          );
        }
        const latOff = Math.max(pipeR + 0.04, thick * 0.24);
        const lowPipeY = Math.min(0.42, h * 0.42) + pipeR;
        const highPipeY = Math.max(lowPipeY + pipeR * 1.65, h - pipeR);
        const rotX = alongX ? 0 : Math.PI * 0.5;
        const rotZ = alongX ? Math.PI * 0.5 : 0;
        for (const s of [-1, 1]) {
          pushM(
            pipeCylMatrices,
            b.x + (alongX ? 0 : s * latOff),
            lowPipeY,
            b.z + (alongX ? s * latOff : 0),
            pipeR * 2,
            len - 0.06,
            pipeR * 2,
            0,
            rotX,
            rotZ
          );
        }
        pushM(pipeCylMatrices, b.x, highPipeY, b.z, pipeR * 2, len - 0.12, pipeR * 2, 0, rotX, rotZ);
        // Amber valve collars near center
        pushM(
          cautionMatrices,
          b.x,
          highPipeY,
          b.z,
          alongX ? 0.18 : pipeR * 2.25,
          pipeR * 2.25,
          alongX ? pipeR * 2.25 : 0.18
        );
      } else if (b.meshId === 'roadblock_wedge_low') {
        // Concrete anchor slab + 3 heavy armored hazard wedges + hydraulic pistons
        const baseH = 0.28;
        const wedgeH = Math.max(0.4, h - baseH - 0.08);
        const len = alongX ? w : d;
        const thick = alongX ? d : w;
        pushM(concreteMatrices, b.x, baseH * 0.5, b.z, w, baseH, d);
        const wedgeSpan = (len - 0.36) / 3;
        for (let i = -1; i <= 1; i++) {
          const offset = i * (wedgeSpan + 0.08);
          pushM(
            roadblockMatrices,
            b.x + (alongX ? offset : 0),
            baseH + wedgeH * 0.5,
            b.z + (alongX ? 0 : offset),
            alongX ? wedgeSpan * 0.86 : thick - 0.14,
            wedgeH,
            alongX ? thick - 0.14 : wedgeSpan * 0.86
          );
          pushM(
            pipeCylMatrices,
            b.x + (alongX ? offset : 0),
            baseH + wedgeH * 0.38,
            b.z + (alongX ? 0 : offset),
            0.18,
            wedgeH * 0.72,
            0.18,
            0,
            alongX ? -0.35 : 0,
            alongX ? 0 : 0.35
          );
        }
        pushM(
          cautionMatrices,
          b.x,
          h - 0.04,
          b.z,
          alongX ? len - 0.2 : thick * 0.55,
          0.08,
          alongX ? thick * 0.55 : len - 0.2
        );
      } else if (b.meshId === 'armored_sedan' || b.meshId === 'corp_van' || b.meshId === 'cargo_truck') {
        // Orient vehicle cleanly along long axis (front toward +X if alongX, else +Z)
        const length = alongX ? w : d;
        const width = alongX ? d : w;
        const wheelR = b.meshId === 'cargo_truck' ? 0.38 : 0.31;
        const wheelW = 0.24;
        const wheelRotX = alongX ? Math.PI * 0.5 : 0;
        const wheelRotZ = alongX ? 0 : Math.PI * 0.5;
        const sideOff = width * 0.5 - wheelW * 0.5 - 0.02;

        const addAxle = (longPos: number) => {
          for (const side of [-1, 1]) {
            pushM(
              tireCylMatrices,
              b.x + (alongX ? longPos : side * sideOff),
              wheelR,
              b.z + (alongX ? side * sideOff : longPos),
              wheelR * 2,
              wheelW,
              wheelR * 2,
              0,
              wheelRotX,
              wheelRotZ
            );
          }
        };

        if (b.meshId === 'armored_sedan') {
          addAxle(-length * 0.3);
          addAxle(length * 0.3);

          const chassisBottom = 0.24;
          const chassisH = 0.62;
          const cabinBottom = chassisBottom + chassisH;
          const cabinH = Math.max(0.42, h - cabinBottom - 0.04);

          // Main lower body + front/rear titanium bumpers
          pushM(
            vehicleDarkMatrices,
            b.x,
            chassisBottom + chassisH * 0.5,
            b.z,
            alongX ? length - 0.14 : width - 0.1,
            chassisH,
            alongX ? width - 0.1 : length - 0.14
          );
          pushM(
            trimMatrices,
            b.x + (alongX ? length * 0.5 - 0.07 : 0),
            chassisBottom + 0.14,
            b.z + (alongX ? 0 : length * 0.5 - 0.07),
            alongX ? 0.14 : width - 0.12,
            0.22,
            alongX ? width - 0.12 : 0.14
          );
          pushM(
            trimMatrices,
            b.x - (alongX ? length * 0.5 - 0.07 : 0),
            chassisBottom + 0.14,
            b.z - (alongX ? 0 : length * 0.5 - 0.07),
            alongX ? 0.14 : width - 0.12,
            0.22,
            alongX ? width - 0.12 : 0.14
          );

          // Upper greenhouse cabin shifted slightly toward rear + dark windshield window band
          const cabLen = length * 0.52;
          const cabShift = -length * 0.04;
          pushM(
            windowMatrices,
            b.x + (alongX ? cabShift : 0),
            cabinBottom + cabinH * 0.45,
            b.z + (alongX ? 0 : cabShift),
            alongX ? cabLen - 0.06 : width - 0.24,
            cabinH * 0.72,
            alongX ? width - 0.24 : cabLen - 0.06
          );
          pushM(
            vehicleDarkMatrices,
            b.x + (alongX ? cabShift : 0),
            cabinBottom + cabinH - 0.08,
            b.z + (alongX ? 0 : cabShift),
            alongX ? cabLen : width - 0.22,
            0.16,
            alongX ? width - 0.22 : cabLen
          );

          // Twin amber headlights (+front) & crimson rear taillight bar (-rear)
          for (const s of [-1, 1]) {
            pushM(
              cautionMatrices,
              b.x + (alongX ? length * 0.5 - 0.06 : s * (width * 0.28)),
              chassisBottom + chassisH * 0.62,
              b.z + (alongX ? s * (width * 0.28) : length * 0.5 - 0.06),
              0.12,
              0.12,
              0.22
            );
          }
          pushM(
            taillightMatrices,
            b.x - (alongX ? length * 0.5 - 0.06 : 0),
            chassisBottom + chassisH * 0.64,
            b.z - (alongX ? 0 : length * 0.5 - 0.06),
            alongX ? 0.1 : width * 0.68,
            0.12,
            alongX ? width * 0.68 : 0.1
          );
        } else if (b.meshId === 'corp_van') {
          addAxle(-length * 0.32);
          addAxle(length * 0.32);

          const skirtBottom = 0.26;
          const skirtH = 0.36;
          const cargoBottom = skirtBottom + skirtH;
          const boxTop = h - 0.12;
          const boxH = Math.max(0.75, boxTop - cargoBottom);

          // Dark chassis underbody skirt
          pushM(
            skidMatrices,
            b.x,
            skirtBottom + skirtH * 0.5,
            b.z,
            alongX ? length - 0.08 : width - 0.08,
            skirtH,
            alongX ? width - 0.08 : length - 0.08
          );

          // Pale bone-steel rear cargo box (rear 70%)
          const rearLen = length * 0.68;
          const rearCenter = -length * 0.5 + rearLen * 0.5 + 0.04;
          pushM(
            vanBodyMatrices,
            b.x + (alongX ? rearCenter : 0),
            cargoBottom + boxH * 0.5,
            b.z + (alongX ? 0 : rearCenter),
            alongX ? rearLen : width - 0.08,
            boxH,
            alongX ? width - 0.08 : rearLen
          );

          // Front armored cab + recessed dark windshield visor + titanium roof rack
          const cabLen = length * 0.28;
          const cabCenter = length * 0.5 - cabLen * 0.5 - 0.04;
          const cabH = boxH * 0.88;
          pushM(
            vehicleDarkMatrices,
            b.x + (alongX ? cabCenter : 0),
            cargoBottom + cabH * 0.5,
            b.z + (alongX ? 0 : cabCenter),
            alongX ? cabLen : width - 0.12,
            cabH,
            alongX ? width - 0.12 : cabLen
          );
          pushM(
            windowMatrices,
            b.x + (alongX ? cabCenter + cabLen * 0.12 : 0),
            cargoBottom + cabH * 0.66,
            b.z + (alongX ? 0 : cabCenter + cabLen * 0.12),
            alongX ? cabLen * 0.8 : width - 0.1,
            cabH * 0.34,
            alongX ? width - 0.1 : cabLen * 0.8
          );
          pushM(
            trimMatrices,
            b.x + (alongX ? rearCenter : 0),
            boxTop + 0.06,
            b.z + (alongX ? 0 : rearCenter),
            alongX ? rearLen - 0.24 : width - 0.26,
            0.12,
            alongX ? width - 0.26 : rearLen - 0.24
          );

          for (const s of [-1, 1]) {
            pushM(
              cautionMatrices,
              b.x + (alongX ? length * 0.5 - 0.04 : s * (width * 0.3)),
              skirtBottom + skirtH * 0.65,
              b.z + (alongX ? s * (width * 0.3) : length * 0.5 - 0.04),
              0.12,
              0.14,
              0.22
            );
          }
          pushM(
            taillightMatrices,
            b.x - (alongX ? length * 0.5 - 0.03 : 0),
            cargoBottom + 0.22,
            b.z - (alongX ? 0 : length * 0.5 - 0.03),
            alongX ? 0.1 : width * 0.72,
            0.14,
            alongX ? width * 0.72 : 0.1
          );
          if (alongX) {
            pushM(stencilMatrices, b.x + rearCenter, cargoBottom + boxH * 0.55, b.z + (width - 0.08) * 0.5 + 0.02, 1.1, 0.55, 1, 0);
          } else {
            pushM(stencilMatrices, b.x + (width - 0.08) * 0.5 + 0.02, cargoBottom + boxH * 0.55, b.z + rearCenter, 1.1, 0.55, 1, Math.PI * 0.5);
          }
        } else {
          // cargo_truck: 6-wheel heavy cab-over industrial twin-tank hauler
          addAxle(length * 0.32);
          addAxle(-length * 0.14);
          addAxle(-length * 0.36);

          const frameBottom = 0.32;
          const frameH = 0.36;
          const bedTop = frameBottom + frameH;

          pushM(
            skidMatrices,
            b.x,
            frameBottom + frameH * 0.5,
            b.z,
            alongX ? length - 0.08 : width - 0.1,
            frameH,
            alongX ? width - 0.1 : length - 0.08
          );

          // Heavy armored cab-over tractor (front 30%)
          const cabLen = length * 0.3;
          const cabCenter = length * 0.5 - cabLen * 0.5 - 0.04;
          const cabH = Math.max(1.1, h - bedTop);
          pushM(
            truckCabMatrices,
            b.x + (alongX ? cabCenter : 0),
            bedTop + cabH * 0.5,
            b.z + (alongX ? 0 : cabCenter),
            alongX ? cabLen : width - 0.12,
            cabH,
            alongX ? width - 0.12 : cabLen
          );
          pushM(
            windowMatrices,
            b.x + (alongX ? cabCenter + cabLen * 0.1 : 0),
            bedTop + cabH * 0.65,
            b.z + (alongX ? 0 : cabCenter + cabLen * 0.1),
            alongX ? cabLen * 0.84 : width - 0.08,
            cabH * 0.3,
            alongX ? width - 0.08 : cabLen * 0.84
          );

          // Twin horizontal cylindrical industrial pressure tanks on rear flatbed (rear 64%)
          const bedLen = length * 0.62;
          const bedCenter = -length * 0.5 + bedLen * 0.5 + 0.06;
          const tankR = Math.min((width - 0.28) * 0.25, (h - bedTop) * 0.44);
          const tankOff = tankR + 0.06;
          const tankY = bedTop + tankR + 0.08;
          for (const s of [-1, 1]) {
            pushM(
              tankCylMatrices,
              b.x + (alongX ? bedCenter : s * tankOff),
              tankY,
              b.z + (alongX ? s * tankOff : bedCenter),
              tankR * 2,
              bedLen - 0.16,
              tankR * 2,
              0,
              alongX ? 0 : Math.PI * 0.5,
              alongX ? Math.PI * 0.5 : 0
            );
          }
          // Tank saddle cradles & rear bumper taillights
          for (const cf of [-0.28, 0.28]) {
            const cx = bedCenter + bedLen * cf;
            pushM(
              trimMatrices,
              b.x + (alongX ? cx : 0),
              bedTop + 0.22,
              b.z + (alongX ? 0 : cx),
              alongX ? 0.2 : width - 0.16,
              0.44,
              alongX ? width - 0.16 : 0.2
            );
          }
          for (const s of [-1, 1]) {
            pushM(
              cautionMatrices,
              b.x + (alongX ? length * 0.5 - 0.03 : s * (width * 0.32)),
              frameBottom + frameH * 0.55,
              b.z + (alongX ? s * (width * 0.32) : length * 0.5 - 0.03),
              0.12,
              0.14,
              0.24
            );
          }
          pushM(
            taillightMatrices,
            b.x - (alongX ? length * 0.5 - 0.03 : 0),
            frameBottom + frameH * 0.55,
            b.z - (alongX ? 0 : length * 0.5 - 0.03),
            alongX ? 0.1 : width * 0.72,
            0.14,
            alongX ? width * 0.72 : 0.1
          );
        }
      } else {
        // barricade_low: Jersey concrete base + inset upper armored barrier + steel ribs + cap
        const baseH = Math.min(0.42, h * 0.4);
        const capH = 0.1;
        const upperH = Math.max(0.35, h - baseH - capH);
        pushM(concreteMatrices, b.x, baseH * 0.5, b.z, w, baseH, d);
        pushM(
          concreteMatrices,
          b.x,
          baseH + upperH * 0.5,
          b.z,
          Math.max(0.4, w - 0.16),
          upperH,
          Math.max(0.4, d - 0.16)
        );
        const ribCount = 3;
        const ribH = h - capH - 0.04;
        for (let r = 0; r < ribCount; r++) {
          const offset = (r - 1) * (Math.max(w, d) * 0.34);
          if (alongX) {
            pushM(trimMatrices, b.x + offset, ribH * 0.5, b.z, 0.16, ribH, d - 0.04);
          } else {
            pushM(trimMatrices, b.x, ribH * 0.5, b.z + offset, w - 0.04, ribH, 0.16);
          }
        }
        pushM(trimMatrices, b.x, h - capH * 0.5, b.z, w - 0.04, capH, d - 0.04);
      }
    }

    const addInstPool = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      matrices: THREE.Matrix4[],
      castShadow = true
    ): void => {
      if (matrices.length === 0) return;
      const inst = this.trackInst(new THREE.InstancedMesh(geo, mat, matrices.length));
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (let i = 0; i < matrices.length; i++) {
        inst.setMatrixAt(i, matrices[i]);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
    };

    addInstPool(unitBox, concreteCoverMat, concreteMatrices, true);
    addInstPool(unitBox, crateMat, crateMatrices, true);
    addInstPool(unitBox, generatorMat, genMatrices, true);
    addInstPool(unitBox, ballastMat, ballastMatrices, true);
    addInstPool(unitBox, roadblockMat, roadblockMatrices, true);
    addInstPool(unitBox, vehicleDarkMat, vehicleDarkMatrices, true);
    addInstPool(unitBox, vanBodyMat, vanBodyMatrices, true);
    addInstPool(unitBox, truckCabMat, truckCabMatrices, true);
    addInstPool(unitBox, windowMat, windowMatrices, false);
    addInstPool(unitCylinder, tireMat, tireCylMatrices, true);
    addInstPool(unitCylinder, vanBodyMat, tankCylMatrices, true);
    addInstPool(unitCylinder, trimMat, pipeCylMatrices, true);
    addInstPool(unitBox, trimMat, trimMatrices, true);
    addInstPool(unitBox, skidMat, skidMatrices, true);
    addInstPool(unitBox, cautionMat, cautionMatrices, false);
    addInstPool(unitBox, taillightMat, taillightMatrices, false);
    addInstPool(unitPlane, stencilMat, stencilMatrices, false);
  }

  private buildReservedPads(map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
    const padTex = this.trackTex(createReservedPadTexture());
    const padMat = this.trackMat(
      createNoirDecalMaterial(padTex, sharedUniforms, { fovDimFactor: 0.34 })
    );

    for (const pad of getReservedPadsForMap(map)) {
      const geo = this.trackGeo(new THREE.PlaneGeometry(pad.w, pad.d));
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, padMat);
      m.position.set(pad.x, 0.012, pad.z);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  private buildStreetMarkings(map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
    const dashTex = this.trackTex(createRoadDashTexture());
    const dashMat = this.trackMat(
      createNoirDecalMaterial(dashTex, sharedUniforms, { fovDimFactor: 0.34 })
    );
    const dashGeo = this.trackGeo(new THREE.PlaneGeometry(1.1, 2.4));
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

    if (map.id !== 'showcase_v1') {
      const hw = map.bounds.width * 0.5 - 6;
      const hd = map.bounds.depth * 0.5 - 6;

      // N-S arterial lane dashes (200m x 200m avenues)
      for (const x of [-72, -48, -28, 0, 28, 48, 72]) {
        for (let z = -hd; z <= hd; z += 10) {
          if (this.isClearOfBlocks(x, z, 1.5) && this.isClearOfZones(map, x, z, 4.8)) {
            addDecal(dashGeo, dashMat, x, z, 0);
          }
        }
      }

      // E-W arterial lane dashes (200m x 200m avenues)
      for (const z of [-58, -36, 0, 36, 58]) {
        for (let x = -hw; x <= hw; x += 10) {
          if (this.isClearOfBlocks(x, z, 1.5) && this.isClearOfZones(map, x, z, 4.8)) {
            addDecal(dashGeo, dashMat, x, z, Math.PI * 0.5);
          }
        }
      }

      // Muted SEC-09 street stencils at Central Plaza & Extraction approaches
      const secTex = this.trackTex(createSec09StencilTexture());
      const secMat = this.trackMat(
        createNoirDecalMaterial(secTex, sharedUniforms, { fovDimFactor: 0.34 })
      );
      const secGeo = this.trackGeo(new THREE.PlaneGeometry(3.4, 1.7));
      secGeo.rotateX(-Math.PI / 2);

      const stencilSpots: Array<[number, number, number]> = [
        [0, -16, 0],
        [0, 16, Math.PI],
        [-20, 0, Math.PI * 0.5],
        [20, 0, -Math.PI * 0.5],
        [56, -61, 0],
        [-56, 61, Math.PI],
      ];
      for (const [sx, sz, rotY] of stencilSpots) {
        if (this.isClearOfBlocks(sx, sz, 1.6)) {
          addDecal(secGeo, secMat, sx, sz, rotY);
        }
      }
    }

    // Hazard chevron strips flanking EVERY Extraction Pad (#ff9633) and R&D Vault (#38bdf8)
    const extractChevMat = this.trackMat(
      createNoirDecalMaterial(this.trackTex(createChevronStripTexture('#ff9633')), sharedUniforms, {
        fovDimFactor: 0.36,
      })
    );
    const vaultChevMat = this.trackMat(
      createNoirDecalMaterial(this.trackTex(createChevronStripTexture('#38bdf8')), sharedUniforms, {
        fovDimFactor: 0.36,
      })
    );
    const chevGeo = this.trackGeo(new THREE.PlaneGeometry(3.8, 0.9));
    chevGeo.rotateX(-Math.PI / 2);

    for (const z of map.zones) {
      if (z.type === 'EXTRACTION_PAD') {
        if (this.isClearOfBlocks(z.x, z.z - 5.2, 1.0)) {
          addDecal(chevGeo, extractChevMat, z.x, z.z - 5.2, 0);
        }
        if (this.isClearOfBlocks(z.x, z.z + 5.2, 1.0)) {
          addDecal(chevGeo, extractChevMat, z.x, z.z + 5.2, Math.PI);
        }
      } else if (z.type === 'RD_VAULT') {
        if (this.isClearOfBlocks(z.x, z.z - 3.8, 0.9)) {
          addDecal(chevGeo, vaultChevMat, z.x, z.z - 3.8, 0);
        }
        if (this.isClearOfBlocks(z.x, z.z + 3.8, 0.9)) {
          addDecal(chevGeo, vaultChevMat, z.x, z.z + 3.8, Math.PI);
        }
      }
    }
  }

  private buildZones(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    unitBox: THREE.BoxGeometry,
    unitCylinder: THREE.CylinderGeometry
  ): void {
    const extractDeckMat = this.trackMat(
      createNoirDecalMaterial(this.trackTex(createExtractionPadTexture()), sharedUniforms, {
        fovDimFactor: 0.38,
      })
    );
    const vaultDeckMat = this.trackMat(
      createNoirDecalMaterial(this.trackTex(createVaultPadTexture()), sharedUniforms, {
        fovDimFactor: 0.38,
      })
    );
    const zoneSteelMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x636f7d,
        roughness: 0.6,
        metalness: 0.45,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const vaultConsoleMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.55,
        roughness: 0.4,
        metalness: 0.25,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    );
    const extractBeaconHeadMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xff9633 })
    );

    for (const z of map.zones) {
      const deckSize = z.radius * 2.15;
      const deckGeo = this.trackGeo(new THREE.PlaneGeometry(deckSize, deckSize));
      deckGeo.rotateX(-Math.PI / 2);

      if (z.type === 'EXTRACTION_PAD') {
        const deckMesh = new THREE.Mesh(deckGeo, extractDeckMat);
        deckMesh.position.set(z.x, 0.025, z.z);
        deckMesh.receiveShadow = true;

        const ringGeo = this.trackGeo(new THREE.RingGeometry(0.45, 0.62, 8));
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xff9633,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          })
        );
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.position.set(z.x, 0.045, z.z);

        const beaconGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.48, 24, 10, 1, true));
        const beaconMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xff9633,
            transparent: true,
            opacity: 0.05,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
        beaconMesh.position.set(z.x, 12, z.z);

        this.group.add(deckMesh, ringMesh, beaconMesh);
        this.sodiumAnchors.push({ x: z.x, y: 5.8, z: z.z });

        // 4 corner floodlight stanchions at pad perimeter (outside walkable center)
        const stanchionOff = z.radius * 0.88;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const px = z.x + sx * stanchionOff;
            const pz = z.z + sz * stanchionOff;
            const pole = new THREE.Mesh(unitCylinder, zoneSteelMat);
            pole.position.set(px, 1.4, pz);
            pole.scale.set(0.18, 2.8, 0.18);
            pole.castShadow = true;
            const lamp = new THREE.Mesh(unitBox, extractBeaconHeadMat);
            lamp.position.set(px, 2.85, pz);
            lamp.scale.set(0.26, 0.14, 0.26);
            this.group.add(pole, lamp);
          }
        }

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
      } else if (z.type === 'RD_VAULT') {
        const deckMesh = new THREE.Mesh(deckGeo, vaultDeckMat);
        deckMesh.position.set(z.x, 0.024, z.z);
        deckMesh.receiveShadow = true;
        this.group.add(deckMesh);
        this.vaultAnchors.push({ x: z.x, y: 4.5, z: z.z });

        // Flanking ice-teal console terminals & overhead gantry arch (non-blocking at edge)
        const offX = z.radius - 0.1;
        for (const sx of [-1, 1]) {
          const px = z.x + sx * offX;
          const post = new THREE.Mesh(unitBox, zoneSteelMat);
          post.position.set(px, 1.45, z.z);
          post.scale.set(0.32, 2.9, 0.32);
          post.castShadow = true;
          const screen = new THREE.Mesh(unitBox, vaultConsoleMat);
          screen.position.set(px, 1.25, z.z + 0.18);
          screen.scale.set(0.24, 0.36, 0.08);
          this.group.add(post, screen);
        }
        const beam = new THREE.Mesh(unitBox, zoneSteelMat);
        beam.position.set(z.x, 2.95, z.z);
        beam.scale.set(offX * 2 + 0.32, 0.26, 0.32);
        beam.castShadow = true;
        this.group.add(beam);
      }
    }
  }

  private buildStreetFurnitureAndLights(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    unitBox: THREE.BoxGeometry,
    unitCylinder: THREE.CylinderGeometry
  ): void {
    const poleMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x6c7988,
        roughness: 0.55,
        metalness: 0.45,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const bollardCollarMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xd2dae2,
        roughness: 0.5,
        metalness: 0.35,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    const lampLensMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff9633,
        emissive: 0xff9633,
        emissiveIntensity: 0.78,
        roughness: 0.3,
      })
    );

    const lampCandidates: Array<[number, number, number]> =
      map.id === 'showcase_v1'
        ? [
            [-42, -6, 0],
            [-14, -6, Math.PI],
            [14, -6, 0],
            [42, -6, Math.PI],
          ]
        : [
            [-12, -12, 0],
            [12, -12, Math.PI],
            [-12, 12, 0],
            [12, 12, Math.PI],
            [-30, -30, 0],
            [30, -30, Math.PI],
            [-30, 30, 0],
            [30, 30, Math.PI],
            [45, -60, 0],
            [67, -40, Math.PI],
            [-45, 60, Math.PI],
            [-67, 40, 0],
            [-9, -66, 0],
            [9, -66, Math.PI],
            [-64, -24, 0],
            [64, 24, Math.PI],
            [-9, 66, 0],
            [9, 66, Math.PI],
            [-74, -56, 0],
            [74, 56, Math.PI],
            [-80, -80, 0],
            [80, -80, Math.PI],
            [-80, 80, 0],
            [80, 80, Math.PI],
          ];

    const validLamps: Array<[number, number, number]> = [];
    for (const [lx, lz, rotY] of lampCandidates) {
      if (this.isClearOfBlocks(lx, lz, 0.7) && this.isClearOfZones(map, lx, lz, 3.6)) {
        validLamps.push([lx, lz, rotY]);
        this.sodiumAnchors.push({ x: lx, y: 5.8, z: lz });
      }
    }

    if (validLamps.length > 0) {
      const mastInst = this.trackInst(
        new THREE.InstancedMesh(unitCylinder, poleMat, validLamps.length)
      );
      const armInst = this.trackInst(new THREE.InstancedMesh(unitBox, poleMat, validLamps.length));
      const lensInst = this.trackInst(
        new THREE.InstancedMesh(unitBox, lampLensMat, validLamps.length)
      );
      mastInst.castShadow = true;
      mastInst.receiveShadow = true;
      armInst.castShadow = true;

      const dummy = new THREE.Object3D();
      validLamps.forEach(([lx, lz, rotY], idx) => {
        dummy.position.set(lx, 3.0, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.22, 6.0, 0.22);
        dummy.updateMatrix();
        mastInst.setMatrixAt(idx, dummy.matrix);

        const dir = Math.cos(rotY);
        dummy.position.set(lx + dir * 0.55, 5.95, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1.2, 0.16, 0.24);
        dummy.updateMatrix();
        armInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(lx + dir * 0.95, 5.84, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.42, 0.08, 0.22);
        dummy.updateMatrix();
        lensInst.setMatrixAt(idx, dummy.matrix);
      });

      mastInst.instanceMatrix.needsUpdate = true;
      armInst.instanceMatrix.needsUpdate = true;
      lensInst.instanceMatrix.needsUpdate = true;
      this.group.add(mastInst, armInst, lensInst);
    }

    // Perimeter bollards around reserved Phase 4.5 pads and arterial corners
    const bollardCoords: Array<[number, number]> = [];
    for (const pad of getReservedPadsForMap(map)) {
      const hx = pad.w * 0.5 - 0.5;
      const hz = pad.d * 0.5 - 0.5;
      bollardCoords.push(
        [pad.x - hx, pad.z - hz],
        [pad.x + hx, pad.z - hz],
        [pad.x - hx, pad.z + hz],
        [pad.x + hx, pad.z + hz]
      );
    }
    for (const z of map.zones) {
      if (z.type !== 'RD_VAULT') continue;
      bollardCoords.push([z.x - 3.6, z.z - 2.6], [z.x + 3.6, z.z - 2.6]);
    }

    const validBollards = bollardCoords.filter(
      ([bx, bz]) => this.isClearOfBlocks(bx, bz, 0.4) && this.isClearOfZones(map, bx, bz, 1.2)
    );
    if (validBollards.length > 0) {
      const bBodyInst = this.trackInst(
        new THREE.InstancedMesh(unitCylinder, poleMat, validBollards.length)
      );
      const bCapInst = this.trackInst(
        new THREE.InstancedMesh(unitCylinder, bollardCollarMat, validBollards.length)
      );
      bBodyInst.castShadow = true;
      bBodyInst.receiveShadow = true;

      const dummy = new THREE.Object3D();
      validBollards.forEach(([bx, bz], idx) => {
        dummy.position.set(bx, 0.4, bz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.26, 0.8, 0.26);
        dummy.updateMatrix();
        bBodyInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(bx, 0.83, bz);
        dummy.scale.set(0.28, 0.08, 0.28);
        dummy.updateMatrix();
        bCapInst.setMatrixAt(idx, dummy.matrix);
      });

      bBodyInst.instanceMatrix.needsUpdate = true;
      bCapInst.instanceMatrix.needsUpdate = true;
      this.group.add(bBodyInst, bCapInst);
    }

    // Constant-cost pooled PointLights (5 sodium #ff9633 + 2 vault #38bdf8)
    const sodiumPoolSize = Math.min(5, this.sodiumAnchors.length);
    for (let i = 0; i < sodiumPoolSize; i++) {
      const l = new THREE.PointLight(0xff9633, 28, 28, 1.15);
      this.group.add(l);
      this.sodiumLightPool.push(l);
    }
    const vaultPoolSize = Math.min(2, this.vaultAnchors.length);
    for (let i = 0; i < vaultPoolSize; i++) {
      const l = new THREE.PointLight(0x38bdf8, 22, 22, 1.15);
      this.group.add(l);
      this.vaultLightPool.push(l);
    }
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

  private updatePooledLights(focusX: number, focusZ: number): void {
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

  private buildDustWisps(): void {
    const wispTex = this.trackTex(createDustWispTexture());
    const sharedGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    sharedGeo.rotateX(-Math.PI / 2);

    const wispMats = [0.065, 0.08, 0.095].map((opacity) =>
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x8c9baa,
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

    const geo = this.trackGeo(new THREE.BufferGeometry());
    this.dustPosAttr = new THREE.BufferAttribute(positions, 3);
    this.dustPosAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.dustPosAttr);

    const mat = this.trackMat(
      new THREE.PointsMaterial({
        color: 0x9aa9b8,
        size: 0.14,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );

    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);
  }

  public updateAtmosphere(dtSec: number, focusX: number, focusZ: number): void {
    this.updatePooledLights(focusX, focusZ);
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
    fadeFactor: number,
    aimLookPoint?: THREE.Vector3,
    aimCursorPoint?: THREE.Vector3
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

    if (aimLookPoint) {
      const aimPad = 0.35 + hysteresis;
      const aimRes = segmentIntersectsAABB3D(
        cameraPos,
        aimLookPoint,
        b.minX - aimPad,
        b.maxX + aimPad,
        0,
        height,
        b.minZ - aimPad,
        b.maxZ + aimPad
      );
      if (aimRes.hit && aimRes.tmin < 0.96 && aimRes.tmax > 0.02) {
        return true;
      }
    }

    if (aimCursorPoint) {
      const curPad = 0.25 + hysteresis;
      const curRes = segmentIntersectsAABB3D(
        cameraPos,
        aimCursorPoint,
        b.minX - curPad,
        b.maxX + curPad,
        0,
        height,
        b.minZ - curPad,
        b.maxZ + curPad
      );
      if (curRes.hit && curRes.tmin < 0.96 && curRes.tmax > 0.02) {
        return true;
      }
    }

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
    dampIn: number,
    dampOut: number
  ): number {
    let target = 0;
    if (occludes) {
      entry.holdTimerSec = 0.02;
      target = 1.0;
    } else if (entry.holdTimerSec > 0) {
      entry.holdTimerSec = Math.max(0, entry.holdTimerSec - dtSec);
      target = 1.0;
    }

    const damp = target > entry.fadeFactor ? dampIn : dampOut;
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
    aimTargetPos?: THREE.Vector3
  ): void {
    const dampIn = 1 - Math.exp(-12.0 * dtSec);
    const dampOut = 1 - Math.exp(-22.0 * dtSec);

    let hasAimLook = false;
    let hasCursorTarget = false;
    if (aimTargetPos) {
      const dx = aimTargetPos.x - playerPos.x;
      const dz = aimTargetPos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const step = Math.min(dist, 6.0);
        this.tmpAimLook.set(
          playerPos.x + (dx / dist) * step,
          0.9,
          playerPos.z + (dz / dist) * step
        );
        hasAimLook = true;
        if (dist <= 16.0) {
          this.tmpCursorPoint.set(aimTargetPos.x, 0.9, aimTargetPos.z);
          hasCursorTarget = true;
        }
      }
    }

    const aimLookPtr = hasAimLook ? this.tmpAimLook : undefined;
    const cursorPtr = hasCursorTarget ? this.tmpCursorPoint : undefined;

    for (let i = 0; i < this.mergedBuildings.length; i++) {
      const entry = this.mergedBuildings[i];
      let occludes = false;
      for (let w = 0; w < entry.wings.length; w++) {
        const wing = entry.wings[w];
        if (
          this.evaluateStrictOcclusion(
            cameraPos,
            playerPos,
            wing.aabb,
            wing.height,
            entry.fadeFactor,
            aimLookPtr,
            cursorPtr
          )
        ) {
          occludes = true;
          break;
        }
      }

      const fade = this.stepOcclusionFade(entry, occludes, dtSec, dampIn, dampOut);

      if (fade > 0.005) {
        if (!entry.isGhostVisible) {
          if (!entry.ghostMats && this.makeGhostMat) {
            entry.ghostMats = entry.poolKeys.map((k) => this.makeGhostMat!(k.poolIdx, k.shadeIdx));
          }
          if (entry.stencilMesh && !entry.ghostStencilMat && this.makeGhostStencilMat) {
            entry.ghostStencilMat = this.makeGhostStencilMat();
          }
          if (entry.ghostMats) {
            entry.solidMesh.material = entry.ghostMats;
          }
          entry.solidMesh.renderOrder = 9;
          entry.prepassMesh.visible = true;
          if (entry.stencilMesh && entry.ghostStencilMat) {
            entry.stencilMesh.material = entry.ghostStencilMat;
            entry.stencilMesh.renderOrder = 10;
          }
          entry.isGhostVisible = true;
        }
        const opacity = 1.0 - 0.82 * fade;
        if (entry.ghostMats) {
          for (let m = 0; m < entry.ghostMats.length; m++) {
            entry.ghostMats[m].opacity = opacity;
          }
        }
        if (entry.ghostStencilMat) {
          entry.ghostStencilMat.opacity = opacity;
        }
      } else {
        if (entry.isGhostVisible) {
          entry.prepassMesh.visible = false;
          entry.solidMesh.material = entry.opaqueMats;
          entry.solidMesh.renderOrder = 0;
          if (entry.stencilMesh && this.sharedStencilMat) {
            entry.stencilMesh.material = this.sharedStencilMat;
            entry.stencilMesh.renderOrder = 1;
          }
          entry.isGhostVisible = false;
        }
      }
    }

    for (const entry of this.borderWallEntries) {
      const occludes = this.evaluateStrictOcclusion(
        cameraPos,
        playerPos,
        entry.aabb,
        entry.height,
        entry.fadeFactor,
        aimLookPtr,
        cursorPtr
      );
      const fade = this.stepOcclusionFade(entry, occludes, dtSec, dampIn, dampOut);

      if (fade > 0.005) {
        if (!entry.isGhostVisible) {
          entry.opaqueMesh.visible = false;
          entry.ghostMesh.visible = true;
          entry.isGhostVisible = true;
        }
        const opacity = 1.0 - 0.82 * fade;
        entry.ghostMat.opacity = opacity;
        entry.ghostMat.depthWrite = opacity > 0.72;
      } else {
        if (entry.isGhostVisible) {
          entry.opaqueMesh.visible = true;
          entry.ghostMesh.visible = false;
          entry.isGhostVisible = false;
        }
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

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const inst of this.ownedInstancedMeshes) inst.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedInstancedMeshes.length = 0;
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;
    this.mergedBuildings.length = 0;
    this.borderWallEntries.length = 0;
    this.sharedStencilMat = null;
    this.makeGhostMat = null;
    this.makeGhostStencilMat = null;
    this.extractVisuals.length = 0;
    this.dustWisps.length = 0;
    this.group.clear();
  }
}
