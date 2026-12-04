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
import type { AssetLoader } from './AssetLoader.js';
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
  createCrosswalkTexture,
  createDarkSteelCladdingBumpMap,
  createDarkSteelCladdingRoughnessMap,
  createDarkSteelCladdingTexture,
  createDrainGrateTexture,
  createDryAsphaltBumpMap,
  createDryAsphaltRoughnessMap,
  createDryAsphaltTexture,
  createDustWispTexture,
  createExtractionPadTexture,
  createGeneratorBumpMap,
  createGeneratorRoughnessMap,
  createGeneratorTexture,
  createIndustrialPipeBumpMap,
  createIndustrialPipeRoughnessMap,
  createIndustrialPipeTexture,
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
  createRoofDeckBumpMap,
  createRoofDeckRoughnessMap,
  createRoofDeckTexture,
  createSec09StencilTexture,
  createSidewalkConcreteBumpMap,
  createSidewalkConcreteRoughnessMap,
  createSidewalkConcreteTexture,
  createVaultPadTexture,
  createVehicleArmorBumpMap,
  createVehicleArmorRoughnessMap,
  createVehicleArmorTexture,
  createWallStencil09Texture,
  createWallStencilBldgA04Texture,
  createWallStencilRd04Texture,
  createWallStencilUtilityBayTexture,
  createWeatheredAlloyBumpMap,
  createWeatheredAlloyRoughnessMap,
  createWeatheredAlloyTexture,
  createWeatheredRustAlloyBumpMap,
  createWeatheredRustAlloyRoughnessMap,
  createWeatheredRustAlloyTexture,
} from './ProceduralTextures.js';
import {
  createCyberpunkWorldMaterial,
  createNoirDecalMaterial,
  type SharedShaderUniforms,
} from './Shaders.js';

const METERS_PER_TILE_128 = 6.4; // 128px / 6.4m = 20 px/m uniform texel density
const METERS_PER_TILE_64 = 3.2; // 64px / 3.2m = 20 px/m uniform texel density
const SIDEWALK_HEIGHT_M = 0.15;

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
  stencilMeshes: Array<{ mesh: THREE.Mesh; texIdx: number }>;
  opaqueMats: THREE.Material[];
  poolKeys: Array<{ poolIdx: number; shadeIdx: number }>;
  ghostMats: THREE.Material[] | null;
  ghostStencilMats: THREE.MeshStandardMaterial[] | null;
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
  cylRadius?: number;
  cylHeight?: number;
  stencilTexIdx?: number;
  customGeo?: THREE.BufferGeometry;
}

const BUILDING_SHADE_PALETTE = [0xdbe2ea, 0xe4e9ef, 0xedf1f5, 0xf7f8fa, 0xe8eaed] as const;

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
  if (map.reservedMegaBuildings !== undefined) {
    return map.reservedMegaBuildings.map((p) => ({
      x: p.x,
      z: p.z,
      w: p.width,
      d: p.depth,
    }));
  }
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

function getPoolMetersPerTile(poolIdx: number): number {
  if (
    poolIdx === POOL_ROOF ||
    poolIdx === POOL_ALLOY ||
    poolIdx === POOL_LOUVER ||
    poolIdx === POOL_PIPE
  ) {
    return METERS_PER_TILE_64;
  }
  return METERS_PER_TILE_128;
}

function normalizeForMerge(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src.clone();
  for (const attr of Object.keys(geo.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      geo.deleteAttribute(attr);
    }
  }
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (!geo.getAttribute('uv')) {
    const count = geo.getAttribute('position').count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  geo.morphAttributes = {};
  return geo;
}

function applyWorldBoxProjectedUVs(geo: THREE.BufferGeometry, metersPerTile: number): void {
  const pos = geo.getAttribute('position');
  if (!pos) return;
  let norm = geo.getAttribute('normal');
  if (!norm) {
    geo.computeVertexNormals();
    norm = geo.getAttribute('normal');
  }
  let uv = geo.getAttribute('uv');
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    geo.setAttribute('uv', uv);
  }
  const invTile = 1 / metersPerTile;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (ny >= nx && ny >= nz) {
      uv.setXY(i, x * invTile, z * invTile);
    } else if (nx >= nz) {
      uv.setXY(i, z * invTile, y * invTile);
    } else {
      uv.setXY(i, x * invTile, y * invTile);
    }
  }
  uv.needsUpdate = true;
}

function applyCylinderWorldUVs(
  geo: THREE.BufferGeometry,
  radius: number,
  height: number,
  metersPerTile: number
): void {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  if (!pos || !norm || !uv) return;
  const circ = Math.max(0.25, 2 * Math.PI * radius);
  const uScale = circ / metersPerTile;
  const vScale = Math.max(0.2, height) / metersPerTile;
  const capScale = (2 * radius) / metersPerTile;
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny >= 0.7) {
      uv.setXY(i, 0.5 + pos.getX(i) * capScale, 0.5 + pos.getZ(i) * capScale);
    } else {
      uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
    }
  }
  uv.needsUpdate = true;
}

function subtractIntervals(
  baseStart: number,
  baseEnd: number,
  cuts: Array<[number, number]>
): Array<[number, number]> {
  if (baseEnd - baseStart <= 0.05) return [];
  let segments: Array<[number, number]> = [[baseStart, baseEnd]];
  for (let c = 0; c < cuts.length; c++) {
    const [cs, ce] = cuts[c];
    if (ce <= cs) continue;
    const next: Array<[number, number]> = [];
    for (let s = 0; s < segments.length; s++) {
      const [ss, se] = segments[s];
      if (ce <= ss || cs >= se) {
        next.push([ss, se]);
      } else {
        if (cs - ss > 0.05) next.push([ss, cs]);
        if (se - ce > 0.05) next.push([ce, se]);
      }
    }
    segments = next;
    if (segments.length === 0) break;
  }
  return segments;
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

interface GLBExtractedPart {
  geo: THREE.BufferGeometry;
  matName: string;
}

interface GLBModelMetrics {
  parts: GLBExtractedPart[];
  size: THREE.Vector3;
  center: THREE.Vector3;
  minY: number;
}

export class MapRenderer {
  public readonly group = new THREE.Group();
  private readonly assetLoader?: AssetLoader;
  private extractVisuals: ExtractVisual[] = [];
  private mergedBuildings: MergedBuildingEntry[] = [];
  private borderWallEntries: BorderWallEntry[] = [];
  private sharedStencilMats: THREE.MeshStandardMaterial[] = [];
  private makeGhostMat: ((poolIdx: number, shadeIdx: number) => THREE.Material) | null = null;
  private makeGhostStencilMat: ((texIdx: number) => THREE.MeshStandardMaterial) | null = null;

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

  private dustTimeSec = 0;
  private dustWisps: DustWispEntry[] = [];
  private disposed = false;

  constructor(map: MapDefinition, sharedUniforms: SharedShaderUniforms, assetLoader?: AssetLoader) {
    this.assetLoader = assetLoader;

    for (const b of map.blocks) {
      if (b.coverType !== 'DECOR_ONLY') {
        this.blockAABBs.push(getBlockAABB(b));
      }
    }

    const asphaltTex = this.trackTex(createDryAsphaltTexture());
    const asphaltBump = this.trackTex(createDryAsphaltBumpMap());
    const asphaltRough = this.trackTex(createDryAsphaltRoughnessMap());
    const sidewalkTex = this.trackTex(createSidewalkConcreteTexture());
    const sidewalkBump = this.trackTex(createSidewalkConcreteBumpMap());
    const sidewalkRough = this.trackTex(createSidewalkConcreteRoughnessMap());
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
    const alloyTex = this.trackTex(createWeatheredAlloyTexture());
    const alloyBump = this.trackTex(createWeatheredAlloyBumpMap());
    const alloyRough = this.trackTex(createWeatheredAlloyRoughnessMap());
    const pipeTex = this.trackTex(createIndustrialPipeTexture());
    const pipeBump = this.trackTex(createIndustrialPipeBumpMap());
    const pipeRough = this.trackTex(createIndustrialPipeRoughnessMap());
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
    const roofBump = this.trackTex(createRoofDeckBumpMap());
    const roofRough = this.trackTex(createRoofDeckRoughnessMap());
    const wallDecalTextures = [
      this.trackTex(createWallStencil09Texture()),
      this.trackTex(createWallStencilBldgA04Texture()),
      this.trackTex(createWallStencilRd04Texture()),
      this.trackTex(createWallStencilUtilityBayTexture()),
    ];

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
      shadowProxyMat,
      asphaltTex,
      asphaltBump,
      asphaltRough,
      concreteTex,
      concreteBump,
      concreteRough
    );
    this.buildSidewalkPlinths(
      map,
      sharedUniforms,
      sidewalkTex,
      sidewalkBump,
      sidewalkRough,
      alloyTex,
      alloyBump,
      alloyRough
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
      alloyTex,
      alloyBump,
      alloyRough,
      pipeTex,
      pipeBump,
      pipeRough,
      genTex,
      genBump,
      genRough,
      roofTex,
      roofBump,
      roofRough,
      wallDecalTextures
    );
    this.buildCovers(
      map,
      sharedUniforms,
      unitBox,
      unitCylinder,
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
      alloyTex,
      alloyBump,
      alloyRough,
      pipeTex,
      pipeBump,
      pipeRough
    );
    this.buildReservedPads(map, sharedUniforms);
    this.buildStreetMarkings(map, sharedUniforms);
    this.buildZones(
      map,
      sharedUniforms,
      unitBox,
      unitCylinder,
      alloyTex,
      alloyBump,
      alloyRough
    );
    this.buildStreetFurnitureAndLights(
      map,
      sharedUniforms,
      unitBox,
      unitCylinder,
      alloyTex,
      alloyBump,
      alloyRough,
      pipeTex,
      pipeBump,
      pipeRough
    );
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

  private extractGLBMetrics(glbId: string): GLBModelMetrics | null {
    const gltf = this.assetLoader?.getCached(glbId);
    if (!gltf) return null;

    gltf.scene.updateMatrixWorld(true);
    const parts: GLBExtractedPart[] = [];
    const bounds = new THREE.Box3();
    const tmpBox = new THREE.Box3();

    gltf.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
      const baseGeo = obj.geometry;

      if (baseGeo.groups && baseGeo.groups.length > 0 && matList.length > 1) {
        const nonIdx = normalizeForMerge(baseGeo);
        const pos = nonIdx.getAttribute('position');
        const norm = nonIdx.getAttribute('normal');
        const uv = nonIdx.getAttribute('uv');
        for (const grp of baseGeo.groups) {
          const start = grp.start;
          const count = grp.count;
          if (count <= 0) continue;
          const sub = new THREE.BufferGeometry();
          const subPos = new Float32Array(count * 3);
          const subNorm = new Float32Array(count * 3);
          const subUv = new Float32Array(count * 2);
          for (let i = 0; i < count; i++) {
            const si = start + i;
            if (si >= pos.count) break;
            subPos[i * 3] = pos.getX(si);
            subPos[i * 3 + 1] = pos.getY(si);
            subPos[i * 3 + 2] = pos.getZ(si);
            subNorm[i * 3] = norm.getX(si);
            subNorm[i * 3 + 1] = norm.getY(si);
            subNorm[i * 3 + 2] = norm.getZ(si);
            subUv[i * 2] = uv.getX(si);
            subUv[i * 2 + 1] = uv.getY(si);
          }
          sub.setAttribute('position', new THREE.BufferAttribute(subPos, 3));
          sub.setAttribute('normal', new THREE.BufferAttribute(subNorm, 3));
          sub.setAttribute('uv', new THREE.BufferAttribute(subUv, 2));
          sub.applyMatrix4(obj.matrixWorld);
          sub.computeBoundingBox();
          if (sub.boundingBox) bounds.union(sub.boundingBox);
          const mat = matList[grp.materialIndex ?? 0];
          parts.push({ geo: sub, matName: mat?.name ?? 'noir_body' });
        }
        nonIdx.dispose();
      } else {
        const geo = normalizeForMerge(baseGeo);
        geo.applyMatrix4(obj.matrixWorld);
        geo.computeBoundingBox();
        if (geo.boundingBox) tmpBox.copy(geo.boundingBox);
        bounds.union(tmpBox);
        const mat = matList[0];
        parts.push({ geo, matName: mat?.name ?? 'noir_body' });
      }
    });

    if (parts.length === 0 || bounds.isEmpty()) return null;

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bounds.getSize(size);
    bounds.getCenter(center);
    return { parts, size, center, minY: bounds.min.y };
  }

  private mapGlbMaterialToPool(matName: string, isVehicle: boolean): number {
    const n = matName.toLowerCase();
    if (n.includes('amber')) return POOL_ACCENT_AMBER;
    if (n.includes('crimson')) return POOL_ACCENT_CRIMSON;
    if (n.includes('red') && !isVehicle) return POOL_ACCENT_AMBER;
    if (n.includes('glass') || n.includes('tire')) return POOL_DARK_STEEL;
    if (n.includes('dark') || n === 'dark') return POOL_DARK_STEEL;
    if (n.includes('trim') || n === 'metal') return POOL_ALLOY;
    if (n.includes('metaldark')) return POOL_DARK_STEEL;
    return isVehicle ? POOL_DARK_STEEL : POOL_ALLOY;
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

  private isClearOfReservedPads(
    map: MapDefinition,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ): boolean {
    for (const pad of getReservedPadsForMap(map)) {
      const pMinX = pad.x - pad.w * 0.5;
      const pMaxX = pad.x + pad.w * 0.5;
      const pMinZ = pad.z - pad.d * 0.5;
      const pMaxZ = pad.z + pad.d * 0.5;
      if (maxX > pMinX && minX < pMaxX && maxZ > pMinZ && minZ < pMaxZ) {
        return false;
      }
    }
    return true;
  }

  private buildGround(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    shadowProxyMat: THREE.MeshBasicMaterial,
    asphaltTex: THREE.CanvasTexture,
    asphaltBump: THREE.CanvasTexture,
    asphaltRough: THREE.CanvasTexture,
    concreteTex: THREE.CanvasTexture,
    concreteBump: THREE.CanvasTexture,
    concreteRough: THREE.CanvasTexture
  ): void {
    const repX = map.bounds.width / METERS_PER_TILE_128;
    const repZ = map.bounds.depth / METERS_PER_TILE_128;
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
      const wallGeo = this.trackGeo(new THREE.BoxGeometry(bw, 5, bd));
      wallGeo.translate(0, 2.5, 0);
      applyWorldBoxProjectedUVs(wallGeo, METERS_PER_TILE_128);

      const shadowMesh = new THREE.Mesh(wallGeo, shadowProxyMat);
      shadowMesh.position.set(bx, 0, bz);
      shadowMesh.castShadow = true;
      shadowMesh.receiveShadow = false;

      const opaqueMesh = new THREE.Mesh(wallGeo, borderMat);
      opaqueMesh.position.set(bx, 0, bz);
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
      const ghostMesh = new THREE.Mesh(wallGeo, ghostMat);
      ghostMesh.position.set(bx, 0, bz);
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

  private buildSidewalkPlinths(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    sidewalkTex: THREE.CanvasTexture,
    sidewalkBump: THREE.CanvasTexture,
    sidewalkRough: THREE.CanvasTexture,
    alloyTex: THREE.CanvasTexture,
    alloyBump: THREE.CanvasTexture,
    alloyRough: THREE.CanvasTexture
  ): void {
    const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
    if (fullWalls.length === 0) return;

    const allWallAABBs = fullWalls.map((b) => getBlockAABB(b));

    const sidewalkMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: sidewalkTex,
        bumpMap: sidewalkBump,
        bumpScale: 0.04,
        roughnessMap: sidewalkRough,
        roughness: 1.0,
        metalness: 0.05,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.35,
        sharedUniforms,
      })
    );
    const curbMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x9aa6b4,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.035,
        roughnessMap: alloyRough,
        roughness: 1.0,
        metalness: 0.16,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.35,
        sharedUniforms,
      })
    );
    const interiorFoundationMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x1b222c,
        roughness: 0.94,
        metalness: 0.05,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );

    const deckGeos: THREE.BufferGeometry[] = [];
    const curbGeos: THREE.BufferGeometry[] = [];
    const foundationGeos: THREE.BufferGeometry[] = [];

    const pushClippedBox = (
      targetGeos: THREE.BufferGeometry[],
      x0: number,
      x1: number,
      z0: number,
      z1: number,
      h: number,
      uvTileMeters: number
    ): void => {
      const bw = x1 - x0;
      const bd = z1 - z0;
      if (bw <= 0.05 || bd <= 0.05) return;
      const g = normalizeForMerge(new THREE.BoxGeometry(bw, h, bd));
      g.translate((x0 + x1) * 0.5, h * 0.5, (z0 + z1) * 0.5);
      applyWorldBoxProjectedUVs(g, uvTileMeters);
      targetGeos.push(g);
    };

    const emitHollowApron = (
      targetGeos: THREE.BufferGeometry[],
      aabb: AABB2D,
      ext: number,
      h: number,
      uvTileMeters: number
    ): void => {
      const nCuts: Array<[number, number]> = [];
      const sCuts: Array<[number, number]> = [];
      const wCuts: Array<[number, number]> = [];
      const eCuts: Array<[number, number]> = [];

      const nZ0 = aabb.minZ - ext;
      const nZ1 = aabb.minZ;
      const sZ0 = aabb.maxZ;
      const sZ1 = aabb.maxZ + ext;
      const wX0 = aabb.minX - ext;
      const wX1 = aabb.minX;
      const eX0 = aabb.maxX;
      const eX1 = aabb.maxX + ext;

      for (let i = 0; i < allWallAABBs.length; i++) {
        const w = allWallAABBs[i];
        if (w.maxZ > nZ0 + 0.01 && w.minZ < nZ1 - 0.01) nCuts.push([w.minX, w.maxX]);
        if (w.maxZ > sZ0 + 0.01 && w.minZ < sZ1 - 0.01) sCuts.push([w.minX, w.maxX]);
        if (w.maxX > wX0 + 0.01 && w.minX < wX1 - 0.01) wCuts.push([w.minZ, w.maxZ]);
        if (w.maxX > eX0 + 0.01 && w.minX < eX1 - 0.01) eCuts.push([w.minZ, w.maxZ]);
      }

      for (const [xs, xe] of subtractIntervals(aabb.minX - ext, aabb.maxX + ext, nCuts)) {
        pushClippedBox(targetGeos, xs, xe, nZ0, nZ1, h, uvTileMeters);
      }
      for (const [xs, xe] of subtractIntervals(aabb.minX - ext, aabb.maxX + ext, sCuts)) {
        pushClippedBox(targetGeos, xs, xe, sZ0, sZ1, h, uvTileMeters);
      }
      for (const [zs, ze] of subtractIntervals(aabb.minZ, aabb.maxZ, wCuts)) {
        pushClippedBox(targetGeos, wX0, wX1, zs, ze, h, uvTileMeters);
      }
      for (const [zs, ze] of subtractIntervals(aabb.minZ, aabb.maxZ, eCuts)) {
        pushClippedBox(targetGeos, eX0, eX1, zs, ze, h, uvTileMeters);
      }
    };

    for (let idx = 0; idx < fullWalls.length; idx++) {
      const b = fullWalls[idx];
      const aabb = allWallAABBs[idx];
      let margin = 0.72;
      // Clamp sidewalk margin so it never encroaches on nearby zones or reserved pads
      for (const z of map.zones) {
        const dx = Math.max(aabb.minX - z.x, 0, z.x - aabb.maxX);
        const dz = Math.max(aabb.minZ - z.z, 0, z.z - aabb.maxZ);
        const dist = Math.hypot(dx, dz);
        if (dist < z.radius + margin + 0.35) {
          margin = Math.min(margin, Math.max(0.18, dist - z.radius - 0.35));
        }
      }

      const sw = aabb.maxX - aabb.minX + margin * 2;
      const sd = aabb.maxZ - aabb.minZ + margin * 2;
      const minX = b.x - sw * 0.5;
      const maxX = b.x + sw * 0.5;
      const minZ = b.z - sd * 0.5;
      const maxZ = b.z + sd * 0.5;
      if (!this.isClearOfReservedPads(map, minX, maxX, minZ, maxZ)) {
        margin = 0.16;
      }

      const deckH = SIDEWALK_HEIGHT_M;
      const curbH = 0.04;
      emitHollowApron(deckGeos, aabb, margin, deckH, METERS_PER_TILE_128);
      emitHollowApron(curbGeos, aabb, margin + 0.04, curbH, METERS_PER_TILE_64);

      const fw = Math.max(0.2, aabb.maxX - aabb.minX - 0.04);
      const fd = Math.max(0.2, aabb.maxZ - aabb.minZ - 0.04);
      const pad = normalizeForMerge(new THREE.BoxGeometry(fw, 0.06, fd));
      pad.translate(b.x, 0.03, b.z);
      applyWorldBoxProjectedUVs(pad, METERS_PER_TILE_128);
      foundationGeos.push(pad);
    }

    if (deckGeos.length > 0) {
      const mergedDeck = deckGeos.length === 1 ? deckGeos[0] : mergeGeometries(deckGeos, false);
      if (deckGeos.length > 1) for (const g of deckGeos) g.dispose();
      if (mergedDeck) {
        this.trackGeo(mergedDeck);
        const m = new THREE.Mesh(mergedDeck, sidewalkMat);
        m.receiveShadow = true;
        m.castShadow = false;
        this.group.add(m);
      }
    }
    if (curbGeos.length > 0) {
      const mergedCurb = curbGeos.length === 1 ? curbGeos[0] : mergeGeometries(curbGeos, false);
      if (curbGeos.length > 1) for (const g of curbGeos) g.dispose();
      if (mergedCurb) {
        this.trackGeo(mergedCurb);
        const m = new THREE.Mesh(mergedCurb, curbMat);
        m.receiveShadow = true;
        m.castShadow = false;
        this.group.add(m);
      }
    }
    if (foundationGeos.length > 0) {
      const mergedFoundation =
        foundationGeos.length === 1 ? foundationGeos[0] : mergeGeometries(foundationGeos, false);
      if (foundationGeos.length > 1) for (const g of foundationGeos) g.dispose();
      if (mergedFoundation) {
        this.trackGeo(mergedFoundation);
        const m = new THREE.Mesh(mergedFoundation, interiorFoundationMat);
        m.receiveShadow = false;
        m.castShadow = false;
        this.group.add(m);
      }
    }
  }

  private pushRooftopGLB(
    parts: PartSpec[],
    glbId: string,
    worldX: number,
    worldY: number,
    worldZ: number,
    targetW: number,
    targetH: number,
    targetD: number,
    rotY = 0
  ): void {
    const metrics = this.extractGLBMetrics(glbId);
    if (!metrics) return;

    const scaleX = targetW / Math.max(0.05, metrics.size.x);
    const scaleY = targetH / Math.max(0.05, metrics.size.y);
    const scaleZ = targetD / Math.max(0.05, metrics.size.z);
    const s = Math.min(scaleX, scaleY, scaleZ);

    const xform = new THREE.Matrix4()
      .makeTranslation(worldX, worldY, worldZ)
      .multiply(new THREE.Matrix4().makeRotationY(rotY))
      .multiply(new THREE.Matrix4().makeScale(s, s, s))
      .multiply(new THREE.Matrix4().makeTranslation(-metrics.center.x, -metrics.minY, -metrics.center.z));

    for (const part of metrics.parts) {
      const geo = part.geo.clone();
      geo.applyMatrix4(xform);
      const poolIdx = this.mapGlbMaterialToPool(part.matName, false);
      applyWorldBoxProjectedUVs(geo, getPoolMetersPerTile(poolIdx));
      parts.push({
        poolIdx,
        matrix: new THREE.Matrix4(),
        castShadow: false,
        customGeo: geo,
      });
    }
  }

  private composeBuildingParts(
    block: MapColliderBlock,
    shadeHex: number,
    isShowcase: boolean
  ): PartSpec[] {
    const parts: PartSpec[] = [];
    const { halfW, halfD } = getBlockExtents(block);
    const w = halfW * 2;
    const d = halfD * 2;
    const h = block.visualHeight;
    const cx = block.x;
    const cz = block.z;
    const arch = block.meshId;
    const hVal = hashBlockId(block.id);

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
        cylRadius: radius,
        cylHeight: length,
      });
    };

    const pushStencil = (
      lx: number,
      ly: number,
      lz: number,
      sw: number,
      sh: number,
      rotY: number,
      texIdx: number
    ): void => {
      dummy.position.set(cx + lx, ly, cz + lz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sw, sh, 1);
      dummy.updateMatrix();
      parts.push({
        poolIdx: POOL_STENCIL,
        matrix: dummy.matrix.clone(),
        castShadow: false,
        stencilTexIdx: texIdx,
      });
    };

    const addParapetAndRoof = (
      rw: number,
      rd: number,
      topY: number,
      parapetH = 0.58,
      parapetThick = 0.42,
      wallPool = POOL_CONCRETE,
      useShade = true
    ): number => {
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
      return deckY + 0.07;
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

    let stencilZ = d * 0.5 - 0.06;
    let stencilMaxY = h * 0.35;
    let stencilSpanW = w;

    if (arch === 'brutalist_tower_b') {
      const tier1H = h * 0.44;
      const tier2H = h * 0.34;
      const tier3H = Math.max(1.8, h - tier1H - tier2H);
      const t2W = w * 0.78;
      const t2D = d * 0.78;
      const t3W = w * 0.52;
      const t3D = d * 0.52;

      const t1BodyH = tier1H - 0.2;
      pushBox(POOL_DARK_STEEL, 0, t1BodyH * 0.5, 0, w - 0.16, t1BodyH, d - 0.16);
      addCornerBeams(w, d, t1BodyH, 0.54, POOL_ALLOY);
      pushBox(POOL_ALLOY, 0, t1BodyH + 0.1, 0, w - 0.02, 0.2, d - 0.02);

      const t2Base = tier1H;
      const t2BodyH = tier2H - 0.18;
      const t2Top = t2Base + tier2H;
      pushBox(POOL_CONCRETE, 0, t2Base + t2BodyH * 0.5, 0, t2W - 0.18, t2BodyH, t2D - 0.18, true);
      const ribH = t2BodyH - 0.04;
      for (const s of [-1, 1]) {
        pushBox(POOL_ALLOY, s * (t2W * 0.5 - 0.19), t2Base + ribH * 0.5, 0, 0.34, ribH, t2D * 0.62, false, false);
        pushBox(POOL_ALLOY, 0, t2Base + ribH * 0.5, s * (t2D * 0.5 - 0.19), t2W * 0.62, ribH, 0.34, false, false);
      }
      pushBox(POOL_ALLOY, 0, t2Top - 0.09, 0, t2W, 0.18, t2D);

      const t3Base = t2Top;
      const t3BodyH = Math.max(1.2, tier3H - 0.18);
      pushBox(POOL_DARK_STEEL, 0, t3Base + t3BodyH * 0.5, 0, t3W - 0.06, t3BodyH, t3D - 0.06);
      const deckTop = addParapetAndRoof(t3W, t3D, h, 0.45, 0.32, POOL_DARK_STEEL, false);
      this.pushRooftopGLB(parts, 'roof_hvac', cx - t3W * 0.16, deckTop, cz, t3W * 0.42, 0.9, t3D * 0.42, 0);
      this.pushRooftopGLB(
        parts,
        'roof_chimney',
        cx + t3W * 0.2,
        deckTop,
        cz - t3D * 0.15,
        0.75,
        1.8,
        0.75,
        0
      );
      pushBox(POOL_ACCENT_CRIMSON, cx * 0 + t3W * 0.2, deckTop + 1.85, -t3D * 0.15, 0.18, 0.14, 0.18, false, false);
      stencilZ = d * 0.5 - 0.06;
      stencilMaxY = Math.min(t1BodyH * 0.45, 2.8);
    } else if (arch === 'corp_block') {
      const plinthH = Math.min(2.0, h * 0.25);
      const hallH = Math.max(3.2, h - plinthH - 0.55);
      const alongX = w >= d;

      pushBox(POOL_CONCRETE, 0, plinthH * 0.5, 0, w - 0.12, plinthH, d - 0.12, true);
      pushBox(POOL_ALLOY, 0, plinthH + 0.08, 0, w, 0.16, d);

      const hallBase = plinthH + 0.16;
      const hallSpanH = hallH - 0.16;
      pushBox(POOL_RUST_ALLOY, 0, hallBase + hallSpanH * 0.5, 0, w - 0.24, hallSpanH, d - 0.24);
      pushBox(POOL_LOUVER, 0, hallBase + hallSpanH * 0.52, 0, w - 0.14, Math.min(1.1, hallSpanH * 0.34), d - 0.14, false, false);

      const pilH = Math.max(1.2, hallSpanH - 0.08);
      const pilCount = (alongX ? w : d) >= 12 ? 3 : 2;
      for (let i = 0; i < pilCount; i++) {
        const pos = pilCount === 2 ? (i === 0 ? -1 : 1) * ((alongX ? w : d) * 0.34) : (i - 1) * ((alongX ? w : d) * 0.36);
        if (alongX) {
          pushBox(POOL_ALLOY, pos, hallBase + pilH * 0.5, 0, 0.44, pilH, d - 0.02, false, false);
        } else {
          pushBox(POOL_ALLOY, 0, hallBase + pilH * 0.5, pos, w - 0.02, pilH, 0.44, false, false);
        }
      }

      const roofTop = plinthH + hallH + 0.55;
      const deckTop = addParapetAndRoof(w, d, roofTop, 0.55, 0.38, POOL_DARK_STEEL, false);
      // Recessed skylight/ducting spine + GLB HVAC & twin exhaust chimneys
      pushBox(
        POOL_ALLOY,
        0,
        deckTop + 0.22,
        0,
        alongX ? w * 0.65 : 1.1,
        0.44,
        alongX ? 1.1 : d * 0.65
      );
      pushBox(
        POOL_ACCENT_AMBER,
        0,
        deckTop + 0.46,
        0,
        alongX ? w * 0.45 : 0.18,
        0.1,
        alongX ? 0.18 : d * 0.45,
        false,
        false
      );
      const unitOff = (alongX ? w : d) * 0.24;
      this.pushRooftopGLB(
        parts,
        'roof_hvac',
        cx + (alongX ? -unitOff : 0),
        deckTop,
        cz + (alongX ? 0 : -unitOff),
        2.2,
        1.2,
        1.8,
        alongX ? 0 : Math.PI * 0.5
      );
      this.pushRooftopGLB(
        parts,
        'roof_chimney',
        cx + (alongX ? unitOff : 0),
        deckTop,
        cz + (alongX ? 0 : unitOff),
        1.0,
        1.8,
        1.0,
        0
      );
      stencilZ = d * 0.5 - 0.04;
      stencilMaxY = Math.min(plinthH * 0.52, 1.35);
    } else if (arch === 'server_monolith') {
      const bodyH = h - 0.62;
      pushBox(POOL_DARK_STEEL, 0, bodyH * 0.5, 0, w - 0.28, bodyH, d - 0.28);
      addCornerBeams(w, d, bodyH - 0.04, 0.5, POOL_ALLOY);

      const finH = bodyH - 0.08;
      const finSpan = w >= d ? w : d;
      const finSteps = finSpan >= 12 ? 4 : 3;
      for (let i = 0; i < finSteps; i++) {
        const t = (i / (finSteps - 1) - 0.5) * 0.62;
        if (w >= d) {
          pushBox(POOL_ALLOY, w * t, finH * 0.5, 0, 0.32, finH, d - 0.02, false, false);
        } else {
          pushBox(POOL_ALLOY, 0, finH * 0.5, d * t, w - 0.02, finH, 0.32, false, false);
        }
      }

      const bandY = Math.min(bodyH * 0.52, 3.8);
      pushBox(POOL_LOUVER, 0, bandY, 0, w - 0.18, 1.7, d - 0.18, false, false);
      pushBox(POOL_ACCENT_TEAL, 0, bandY, 0, w - 0.1, 0.16, d - 0.1, false, false);

      const deckTop = addParapetAndRoof(w, d, h, 0.62, 0.4, POOL_DARK_STEEL, false);
      const alongX = w >= d;
      const drumOff = (alongX ? d : w) * 0.18;
      const drumLen = Math.max(2.2, (alongX ? w : d) * 0.58);
      for (const s of [-1, 1]) {
        pushCyl(
          POOL_PIPE,
          alongX ? 0 : s * drumOff,
          deckTop + 0.34,
          alongX ? s * drumOff : 0,
          0.36,
          drumLen,
          alongX ? 0 : Math.PI * 0.5,
          alongX ? Math.PI * 0.5 : 0,
          0,
          false,
          false
        );
      }
      this.pushRooftopGLB(
        parts,
        'roof_hvac',
        cx + (alongX ? -w * 0.2 : 0),
        deckTop,
        cz + (alongX ? 0 : -d * 0.2),
        1.9,
        1.1,
        1.6,
        0
      );
      stencilZ = d * 0.5 - 0.12;
      stencilMaxY = Math.min(bodyH * 0.24, 2.2);
    } else if (arch === 'industrial_relay' || arch === 'neon_hub') {
      // Grounded armored substation bunker + recessed mechanical well + low-profile pipes & GLB HVAC/vents (NO 4-legged patio table!)
      const lowerH = Math.max(4.0, h * 0.62);
      const upperH = Math.max(2.2, h - lowerH);
      const lowerBodyH = lowerH - 0.18;

      pushBox(POOL_CONCRETE, 0, lowerBodyH * 0.5, 0, w - 0.2, lowerBodyH, d - 0.2, true);
      addCornerBeams(w, d, lowerBodyH, 0.52, POOL_DARK_STEEL);
      pushBox(POOL_ALLOY, 0, lowerBodyH + 0.09, 0, w, 0.18, d);

      // Upper armored substation equipment deck with parapet & recessed tar/gravel well
      const upW = w * 0.84;
      const upD = d * 0.84;
      const upBodyH = Math.max(1.4, upperH - 0.55);
      pushBox(POOL_RUST_ALLOY, 0, lowerH + upBodyH * 0.5, 0, upW - 0.16, upBodyH, upD - 0.16);
      pushBox(POOL_LOUVER, 0, lowerH + upBodyH * 0.5, 0, upW - 0.08, Math.min(1.0, upBodyH * 0.55), upD - 0.08, false, false);
      pushBox(POOL_ACCENT_AMBER, 0, lowerH + upBodyH - 0.14, 0, upW - 0.04, 0.12, upD - 0.04, false, false);

      const deckTop = addParapetAndRoof(upW, upD, h, 0.55, 0.36, POOL_DARK_STEEL, false);
      // Heavy grounded mechanical conduit pipe + GLB HVAC + GLB vent chimney
      const pipeLen = Math.max(1.8, Math.max(upW, upD) * 0.6);
      const alongX = upW >= upD;
      pushCyl(
        POOL_PIPE,
        0,
        deckTop + 0.22,
        alongX ? -upD * 0.18 : 0,
        0.2,
        pipeLen,
        alongX ? 0 : Math.PI * 0.5,
        alongX ? Math.PI * 0.5 : 0,
        0,
        false,
        false
      );
      this.pushRooftopGLB(
        parts,
        'roof_hvac',
        cx - upW * 0.16,
        deckTop,
        cz + upD * 0.08,
        Math.min(2.6, upW * 0.45),
        1.15,
        Math.min(2.2, upD * 0.45),
        0
      );
      this.pushRooftopGLB(
        parts,
        'roof_chimney',
        cx + upW * 0.22,
        deckTop,
        cz + upD * 0.12,
        0.9,
        1.9,
        0.9,
        0
      );
      stencilZ = d * 0.5 - 0.08;
      stencilMaxY = Math.min(lowerBodyH * 0.48, 2.5);
    } else if (arch === 'cooling_silo') {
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
          this.pushRooftopGLB(
            parts,
            'roof_tank',
            cx + sx,
            h + 0.04,
            cz + sz,
            r * 1.1,
            0.95,
            r * 1.1,
            0
          );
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
        this.pushRooftopGLB(parts, 'roof_tank', cx, h + 0.07, cz, r * 1.15, 1.05, r * 1.15, 0);
      }
      stencilZ = d * 0.5 - 0.08;
      stencilMaxY = 1.3;
    } else if (arch === 'octa_bunker') {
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

      const neckBottom = baseH + 0.2;
      const deckBottom = neckBottom + neckH;
      pushCyl(POOL_DARK_STEEL_OCT, 0, neckBottom + neckH * 0.5, 0, neckR, neckH, 0, 0, Math.PI / 8);

      const deckY = deckBottom + deckH * 0.5;
      pushCyl(POOL_DARK_STEEL_OCT, 0, deckY, 0, deckR, deckH, 0, 0, Math.PI / 8);
      pushCyl(POOL_ACCENT_TEAL_OCT, 0, deckY + 0.12, 0, deckR + 0.06, 0.24, 0, 0, Math.PI / 8, false, false);
      pushCyl(POOL_PIPE, 0, deckBottom - 0.1, 0, deckR + 0.04, 0.16, 0, 0, 0, false, false);

      pushBox(POOL_ALLOY, 0, h - capH * 0.5, 0, deckR * 1.45, capH, deckR * 1.45);
      pushCyl(POOL_PIPE, 0, h + 0.6, 0, 0.14, 1.2, 0, 0, 0, false, false);
      pushBox(POOL_ALLOY, 0, h + 1.15, 0, 1.6, 0.18, 0.26, false, false);
      pushBox(POOL_ACCENT_CRIMSON, 0, h + 1.32, 0, 0.18, 0.14, 0.18, false, false);
      stencilZ = d * 0.5 - 0.04;
      stencilMaxY = baseH * 0.48;
      stencilSpanW = w * 0.68;
    } else if (arch === 'gantry_hall') {
      // Grounded heavy freight hall with exterior structural pilasters, parapet, ducting & GLB HVAC/vents
      const hallH = Math.max(5.5, h * 0.82);
      const baseH = Math.min(1.6, hallH * 0.24);
      const coreInset = 0.28;
      pushBox(POOL_CONCRETE, 0, baseH * 0.5, 0, w - coreInset, baseH, d - coreInset, true);
      pushBox(
        POOL_RUST_ALLOY,
        0,
        baseH + (hallH - baseH) * 0.5,
        0,
        w - coreInset,
        hallH - baseH - 0.55,
        d - coreInset
      );
      pushBox(POOL_LOUVER, 0, hallH * 0.46, 0, w - 0.16, 1.05, d - 0.16, false, false);
      pushBox(POOL_ACCENT_AMBER, 0, hallH * 0.74, 0, w - 0.16, 0.14, d - 0.16, false, false);

      const alongX = w >= d;
      const spanLen = alongX ? w : d;
      const frameSpan = alongX ? d : w;
      const pilH = hallH - 0.55;
      for (let i = 0; i < 3; i++) {
        const pos = (i - 1) * (spanLen * 0.36);
        if (alongX) {
          pushBox(POOL_ALLOY, pos, pilH * 0.5, 0, 0.48, pilH, frameSpan - 0.04, false, false);
        } else {
          pushBox(POOL_ALLOY, 0, pilH * 0.5, pos, frameSpan - 0.04, pilH, 0.48, false, false);
        }
      }

      const deckTop = addParapetAndRoof(w, d, hallH, 0.55, 0.38, POOL_DARK_STEEL, false);
      const railOff = frameSpan * 0.22;
      for (const s of [-1, 1]) {
        pushCyl(
          POOL_PIPE,
          alongX ? 0 : s * railOff,
          deckTop + 0.2,
          alongX ? s * railOff : 0,
          0.18,
          spanLen * 0.78,
          alongX ? 0 : Math.PI * 0.5,
          alongX ? Math.PI * 0.5 : 0,
          0,
          false,
          false
        );
      }
      this.pushRooftopGLB(
        parts,
        'roof_hvac',
        cx + (alongX ? -spanLen * 0.2 : 0),
        deckTop,
        cz + (alongX ? 0 : -spanLen * 0.2),
        2.4,
        1.25,
        2.0,
        alongX ? 0 : Math.PI * 0.5
      );
      this.pushRooftopGLB(
        parts,
        'roof_tank',
        cx + (alongX ? spanLen * 0.22 : 0),
        deckTop,
        cz + (alongX ? 0 : spanLen * 0.22),
        1.9,
        1.2,
        1.9,
        0
      );
      stencilZ = d * 0.5 - coreInset * 0.5 + 0.02;
      stencilMaxY = Math.min(hallH * 0.44, 2.5);
    } else {
      // brutalist_tower_a: Precast concrete citadel with tapered corner armor piers + rooftop GLB HVAC/tank
      const bodyH = h - 0.62;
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
      const deckTop = addParapetAndRoof(w, d, h, 0.62, 0.44, POOL_BONE_CONCRETE, false);

      this.pushRooftopGLB(parts, 'roof_hvac', cx - w * 0.16, deckTop, cz - d * 0.08, 2.0, 1.1, 1.7, 0);
      this.pushRooftopGLB(parts, 'roof_tank', cx + w * 0.18, deckTop, cz + d * 0.1, 1.6, 1.0, 1.6, 0);
      stencilZ = d * 0.5 - coreInset * 0.5 + 0.02;
      stencilMaxY = Math.min(bodyH * 0.25, 2.2);
    }

    // Place varied asymmetric stencils on ONLY ~15-20% of prominent landmark walls
    const isLandmark =
      w >= 8 &&
      h >= 10 &&
      (hVal % 5 === 0 || (isShowcase && (block.id === 'sc_b_tower_a' || block.id === 'sc_b_gantry')));
    if (isLandmark) {
      const texIdx = hVal % 4;
      const sideSign = (hVal & 1) === 0 ? 1 : -1;
      const lx = sideSign * Math.min(stencilSpanW * 0.24, Math.max(0.8, stencilSpanW * 0.5 - 1.9));
      const sw = Math.min(2.3, stencilSpanW * 0.32);
      const sh = sw * 0.5;
      pushStencil(lx, Math.max(1.2, stencilMaxY), stencilZ, sw, sh, 0, texIdx);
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
    alloyTex: THREE.CanvasTexture,
    alloyBump: THREE.CanvasTexture,
    alloyRough: THREE.CanvasTexture,
    pipeTex: THREE.CanvasTexture,
    pipeBump: THREE.CanvasTexture,
    pipeRough: THREE.CanvasTexture,
    genTex: THREE.CanvasTexture,
    genBump: THREE.CanvasTexture,
    genRough: THREE.CanvasTexture,
    roofTex: THREE.CanvasTexture,
    roofBump: THREE.CanvasTexture,
    roofRough: THREE.CanvasTexture,
    wallDecalTextures: THREE.CanvasTexture[]
  ): void {
    const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
    if (fullWalls.length === 0) return;

    const makePoolMaterial = (
      poolIdx: number,
      shadeIdx: number,
      transparent: boolean
    ): THREE.Material => {
      const shadeColor = shadeIdx >= 0 ? BUILDING_SHADE_PALETTE[shadeIdx] : 0xffffff;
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
          bumpMap: roofBump,
          bumpScale: 0.035,
          roughnessMap: roofRough,
          roughness: 1.0,
          metalness: 0.06,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.36,
          sharedUniforms,
        });
      } else if (poolIdx === POOL_ALLOY) {
        mat = createCyberpunkWorldMaterial({
          color: 0xffffff,
          map: alloyTex,
          bumpMap: alloyBump,
          bumpScale: 0.035,
          roughnessMap: alloyRough,
          roughness: 1.0,
          metalness: 0.36,
          topSideContrast: true,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.37,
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
          color: 0xffffff,
          map: pipeTex,
          bumpMap: pipeBump,
          bumpScale: 0.04,
          roughnessMap: pipeRough,
          roughness: 1.0,
          metalness: 0.42,
          contactAO: true,
          transparent,
          opacity: 1.0,
          depthWrite: !transparent,
          side: THREE.FrontSide,
          fovDimFactor: 0.37,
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
          metalness: 0.28,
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

    this.sharedStencilMats = wallDecalTextures.map((tex) =>
      this.trackMat(createNoirDecalMaterial(tex, sharedUniforms, { fovDimFactor: 0.36 }))
    );
    this.makeGhostMat = (poolIdx, shadeIdx) => makePoolMaterial(poolIdx, shadeIdx, true);
    this.makeGhostStencilMat = (texIdx: number) =>
      this.trackMat(
        createNoirDecalMaterial(
          wallDecalTextures[texIdx % wallDecalTextures.length],
          sharedUniforms,
          { fovDimFactor: 0.36 }
        )
      );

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
    const shadowCustomGeos: THREE.BufferGeometry[] = [];
    const isShowcase = map.id === 'showcase_v1';

    for (const b of fullWalls) {
      const shadeIdx = hashBlockId(b.id) % BUILDING_SHADE_PALETTE.length;
      const shadeHex = BUILDING_SHADE_PALETTE[shadeIdx];
      const parts = this.composeBuildingParts(b, shadeHex, isShowcase);
      for (const p of parts) {
        if (p.castShadow !== false) {
          if (p.customGeo) {
            shadowCustomGeos.push(p.customGeo.clone());
          } else if (p.poolIdx === POOL_CONCRETE_CYL || p.poolIdx === POOL_BONE_CYL) {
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

    if (shadowCustomGeos.length > 0) {
      const mergedCustomShadow =
        shadowCustomGeos.length === 1 ? shadowCustomGeos[0] : mergeGeometries(shadowCustomGeos, false);
      if (shadowCustomGeos.length > 1) {
        for (const g of shadowCustomGeos) g.dispose();
      }
      if (mergedCustomShadow) {
        this.trackGeo(mergedCustomShadow);
        const m = new THREE.Mesh(mergedCustomShadow, shadowProxyMat);
        m.castShadow = true;
        m.receiveShadow = false;
        this.group.add(m);
      }
    }

    // Group flush-touching compound FULL_WALL wings via union-find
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

    const isCylinderPool = (poolIdx: number): boolean =>
      poolIdx === POOL_PIPE ||
      poolIdx === POOL_CONCRETE_CYL ||
      poolIdx === POOL_BONE_CYL ||
      poolIdx === POOL_OCTAGON ||
      poolIdx === POOL_DARK_STEEL_OCT ||
      poolIdx === POOL_ACCENT_TEAL_OCT;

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

    for (const groupWings of groupedItems.values()) {
      const buckets = new Map<
        string,
        { poolIdx: number; shadeIdx: number; geos: THREE.BufferGeometry[] }
      >();
      const stencilBuckets = new Map<number, THREE.BufferGeometry[]>();
      const wings: Array<{ aabb: AABB2D; height: number }> = [];

      for (const wing of groupWings) {
        wings.push({ aabb: wing.aabb, height: wing.block.visualHeight });
        for (const p of wing.parts) {
          if (p.poolIdx === POOL_STENCIL) {
            const stGeo = normalizeForMerge(unitPlane);
            stGeo.applyMatrix4(p.matrix);
            const tIdx = p.stencilTexIdx ?? 0;
            let list = stencilBuckets.get(tIdx);
            if (!list) {
              list = [];
              stencilBuckets.set(tIdx, list);
            }
            list.push(stGeo);
            continue;
          }

          const matPoolIdx = normalizeMaterialPool(p.poolIdx);
          const metersPerTile = getPoolMetersPerTile(matPoolIdx);

          let transformed: THREE.BufferGeometry;
          if (p.customGeo) {
            transformed = p.customGeo;
          } else {
            transformed = normalizeForMerge(getSourceGeometry(p.poolIdx));
            if (isCylinderPool(p.poolIdx) && p.cylRadius !== undefined && p.cylHeight !== undefined) {
              applyCylinderWorldUVs(transformed, p.cylRadius, p.cylHeight, metersPerTile);
              transformed.applyMatrix4(p.matrix);
            } else {
              transformed.applyMatrix4(p.matrix);
              applyWorldBoxProjectedUVs(transformed, metersPerTile);
            }
          }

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

      const stencilMeshes: Array<{ mesh: THREE.Mesh; texIdx: number }> = [];
      for (const [texIdx, sGeos] of stencilBuckets.entries()) {
        const mergedStencil = sGeos.length === 1 ? sGeos[0] : mergeGeometries(sGeos, false);
        if (sGeos.length > 1) for (const g of sGeos) g.dispose();
        if (mergedStencil) {
          this.trackGeo(mergedStencil);
          const stencilMesh = new THREE.Mesh(
            mergedStencil,
            this.sharedStencilMats[texIdx % this.sharedStencilMats.length]
          );
          stencilMesh.castShadow = false;
          stencilMesh.receiveShadow = true;
          stencilMesh.renderOrder = 1;
          this.group.add(stencilMesh);
          stencilMeshes.push({ mesh: stencilMesh, texIdx });
        }
      }

      this.group.add(prepassMesh, solidMesh);

      this.mergedBuildings.push({
        wings,
        solidMesh,
        prepassMesh,
        stencilMeshes,
        opaqueMats,
        poolKeys,
        ghostMats: null,
        ghostStencilMats: null,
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
    alloyTex: THREE.CanvasTexture,
    alloyBump: THREE.CanvasTexture,
    alloyRough: THREE.CanvasTexture,
    pipeTex: THREE.CanvasTexture,
    pipeBump: THREE.CanvasTexture,
    pipeRough: THREE.CanvasTexture
  ): void {
    const covers = map.blocks.filter(
      (b) => b.coverType === 'LOW_COVER' || b.coverType === 'MID_COVER' || b.coverType === 'DECOR_ONLY'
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
        metalness: 0.36,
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
        metalness: 0.22,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const gunmetalMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: rustTex,
        bumpMap: rustBump,
        bumpScale: 0.04,
        roughnessMap: rustRough,
        roughness: 1.0,
        metalness: 0.32,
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
        contactAO: true,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    const tireMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x1e2228,
        map: asphaltTexFallback(),
        roughness: 0.92,
        metalness: 0.04,
        contactAO: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    const trimMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.035,
        roughnessMap: alloyRough,
        roughness: 1.0,
        metalness: 0.38,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.37,
        sharedUniforms,
      })
    );
    const skidMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: pipeTex,
        bumpMap: pipeBump,
        bumpScale: 0.04,
        roughnessMap: pipeRough,
        roughness: 1.0,
        metalness: 0.4,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.37,
        sharedUniforms,
      })
    );
    const cautionMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xd98028,
        emissive: 0xff9633,
        emissiveIntensity: 0.42,
        roughness: 0.45,
        metalness: 0.2,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    const taillightMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xff2e4c,
        emissive: 0xff2e4c,
        emissiveIntensity: 0.54,
        roughness: 0.4,
        metalness: 0.2,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    );

    function asphaltTexFallback(): THREE.CanvasTexture {
      return ballastRough;
    }

    const resolveCoverGlbMat = (matName: string, meshId: string): THREE.Material => {
      const n = matName.toLowerCase();
      if (n.includes('amber')) return cautionMat;
      if (n.includes('crimson')) return taillightMat;
      if (n.includes('red')) return cautionMat;
      if (n.includes('tire')) return tireMat;
      if (n.includes('glass')) return windowMat;
      if (n.includes('dark') || n === 'dark' || n.includes('metaldark')) {
        return meshId === 'generator_low' || meshId === 'server_rack_low' ? generatorMat : skidMat;
      }
      if (n.includes('trim') || n === 'metal') return trimMat;
      if (meshId === 'corp_van') return vanBodyMat;
      if (meshId === 'armored_sedan') return vehicleDarkMat;
      if (meshId === 'cargo_truck') return gunmetalMat;
      if (meshId === 'cargo_crate_low') return crateMat;
      if (meshId === 'generator_low' || meshId === 'server_rack_low') return generatorMat;
      if (meshId === 'roadblock_wedge_low') return roadblockMat;
      if (meshId === 'barricade_low') return concreteCoverMat;
      return trimMat;
    };

    const glbBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const addGlbCover = (block: MapColliderBlock, glbId: string): boolean => {
      const metrics = this.extractGLBMetrics(glbId);
      if (!metrics) return false;

      const w = block.width;
      const d = block.depth;
      const h = block.visualHeight;
      const alongX = w >= d;
      const naturalAlongX = metrics.size.x >= metrics.size.z;
      const alignRotY = alongX === naturalAlongX ? 0 : Math.PI * 0.5;

      const rotatedW = alongX === naturalAlongX ? metrics.size.x : metrics.size.z;
      const rotatedD = alongX === naturalAlongX ? metrics.size.z : metrics.size.x;
      const isVehicle =
        block.meshId === 'armored_sedan' ||
        block.meshId === 'corp_van' ||
        block.meshId === 'cargo_truck';

      let sx: number;
      let sy: number;
      let sz: number;
      if (isVehicle) {
        const uScale = Math.min(
          (w * 0.96) / Math.max(0.05, rotatedW),
          (d * 0.96) / Math.max(0.05, rotatedD),
          h / Math.max(0.05, metrics.size.y)
        );
        sx = uScale;
        sy = uScale;
        sz = uScale;
      } else {
        sx = (w * 0.96) / Math.max(0.05, rotatedW);
        sy = h / Math.max(0.05, metrics.size.y);
        sz = (d * 0.96) / Math.max(0.05, rotatedD);
      }

      const xform = new THREE.Matrix4()
        .makeTranslation(block.x, 0, block.z)
        .multiply(new THREE.Matrix4().makeRotationY(block.rotationY))
        .multiply(new THREE.Matrix4().makeScale(sx, sy, sz))
        .multiply(new THREE.Matrix4().makeRotationY(alignRotY))
        .multiply(
          new THREE.Matrix4().makeTranslation(-metrics.center.x, -metrics.minY, -metrics.center.z)
        );

      for (const part of metrics.parts) {
        const geo = part.geo.clone();
        geo.applyMatrix4(xform);
        applyWorldBoxProjectedUVs(geo, METERS_PER_TILE_64);
        const mat = resolveCoverGlbMat(part.matName, block.meshId);
        let list = glbBuckets.get(mat);
        if (!list) {
          list = [];
          glbBuckets.set(mat, list);
        }
        list.push(geo);
      }
      return true;
    };

    const GLB_COVER_MAP: Record<string, string> = {
      armored_sedan: 'sedan',
      corp_van: 'van',
      cargo_truck: 'truck',
      generator_low: 'generator',
      server_rack_low: 'generator',
      cargo_crate_low: 'cargo_crate',
      barricade_low: 'barrier',
      roadblock_wedge_low: 'roadblock',
      pipe_rack_low: 'pipe_rack',
    };

    // Fallback/procedural world-UV geometry buckets (used for sandbag_wall_low & fallback)
    const procBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const pushProcBox = (
      mat: THREE.Material,
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      cx: number,
      cz: number,
      rotY: number
    ): void => {
      const geo = normalizeForMerge(unitBox);
      geo.scale(sx, sy, sz);
      geo.translate(lx, ly, lz);
      if (rotY !== 0) geo.rotateY(rotY);
      geo.translate(cx, 0, cz);
      applyWorldBoxProjectedUVs(geo, METERS_PER_TILE_64);
      let list = procBuckets.get(mat);
      if (!list) {
        list = [];
        procBuckets.set(mat, list);
      }
      list.push(geo);
    };

    const pushProcCyl = (
      mat: THREE.Material,
      lx: number,
      ly: number,
      lz: number,
      radius: number,
      length: number,
      rotX: number,
      rotZ: number,
      cx: number,
      cz: number,
      rotY: number
    ): void => {
      const geo = normalizeForMerge(unitCylinder);
      applyCylinderWorldUVs(geo, radius, length, METERS_PER_TILE_64);
      geo.scale(radius * 2, length, radius * 2);
      geo.rotateX(rotX);
      geo.rotateZ(rotZ);
      geo.translate(lx, ly, lz);
      if (rotY !== 0) geo.rotateY(rotY);
      geo.translate(cx, 0, cz);
      let list = procBuckets.get(mat);
      if (!list) {
        list = [];
        procBuckets.set(mat, list);
      }
      list.push(geo);
    };

    for (const b of covers) {
      const glbId = GLB_COVER_MAP[b.meshId];
      if (glbId && addGlbCover(b, glbId)) {
        continue;
      }

      const w = b.width;
      const d = b.depth;
      const halfW = w * 0.5;
      const halfD = d * 0.5;
      const h = b.visualHeight;
      const rotY = b.rotationY;

      if (b.meshId === 'sandbag_wall_low') {
        const skidH = 0.14;
        const remH = Math.max(0.5, h - skidH);
        const tierH = remH / 3;
        pushProcBox(skidMat, 0, skidH * 0.5, 0, w, skidH, d, b.x, b.z, rotY);
        pushProcBox(
          ballastMat,
          0,
          skidH + tierH * 0.5,
          0,
          w - 0.08,
          tierH - 0.01,
          d - 0.08,
          b.x,
          b.z,
          rotY
        );
        pushProcBox(
          ballastMat,
          0,
          skidH + tierH * 1.5,
          0,
          Math.max(0.4, w - 0.22),
          tierH - 0.01,
          Math.max(0.4, d - 0.22),
          b.x,
          b.z,
          rotY
        );
        pushProcBox(
          ballastMat,
          0,
          skidH + tierH * 2.5,
          0,
          Math.max(0.35, w - 0.36),
          tierH - 0.01,
          Math.max(0.35, d - 0.36),
          b.x,
          b.z,
          rotY
        );
        const ox = halfW - 0.08;
        const oz = halfD - 0.08;
        const postH = h * 0.72;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            pushProcBox(trimMat, sx * ox, postH * 0.5, sz * oz, 0.12, postH, 0.12, b.x, b.z, rotY);
          }
        }
      } else {
        // Generic procedural fallback with uniform world UVs
        const baseH = Math.min(0.42, h * 0.4);
        pushProcBox(concreteCoverMat, 0, baseH * 0.5, 0, w, baseH, d, b.x, b.z, rotY);
        pushProcBox(
          trimMat,
          0,
          baseH + (h - baseH) * 0.5,
          0,
          w * 0.9,
          h - baseH,
          d * 0.9,
          b.x,
          b.z,
          rotY
        );
        if (b.meshId === 'pipe_rack_low') {
          const alongX = w >= d;
          pushProcCyl(
            skidMat,
            0,
            h - 0.2,
            0,
            0.18,
            (alongX ? w : d) - 0.1,
            alongX ? 0 : Math.PI * 0.5,
            alongX ? Math.PI * 0.5 : 0,
            b.x,
            b.z,
            rotY
          );
        }
      }
    }

    const flushBuckets = (mapBuckets: Map<THREE.Material, THREE.BufferGeometry[]>): void => {
      for (const [mat, geos] of mapBuckets.entries()) {
        if (geos.length === 0) continue;
        const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
        if (geos.length > 1) for (const g of geos) g.dispose();
        if (!merged) continue;
        this.trackGeo(merged);
        const m = new THREE.Mesh(merged, mat);
        m.castShadow = mat !== cautionMat && mat !== taillightMat;
        m.receiveShadow = true;
        this.group.add(m);
      }
    };

    flushBuckets(glbBuckets);
    flushBuckets(procBuckets);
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

    const crosswalkMat = this.trackMat(
      createNoirDecalMaterial(this.trackTex(createCrosswalkTexture()), sharedUniforms, {
        fovDimFactor: 0.34,
      })
    );
    const crosswalkGeo = this.trackGeo(new THREE.PlaneGeometry(4.4, 2.2));
    crosswalkGeo.rotateX(-Math.PI / 2);

    const grateMat = this.trackMat(
      createNoirDecalMaterial(this.trackTex(createDrainGrateTexture()), sharedUniforms, {
        fovDimFactor: 0.34,
      })
    );
    const grateGeo = this.trackGeo(new THREE.PlaneGeometry(1.2, 0.8));
    grateGeo.rotateX(-Math.PI / 2);

    const addDecal = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      z: number,
      rotY = 0,
      y = 0.015
    ): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      m.receiveShadow = true;
      this.group.add(m);
    };

    if (map.id !== 'showcase_v1') {
      const hw = map.bounds.width * 0.5 - 6;
      const hd = map.bounds.depth * 0.5 - 6;

      for (const x of [-72, -48, -28, 0, 28, 48, 72]) {
        for (let z = -hd; z <= hd; z += 10) {
          if (this.isClearOfBlocks(x, z, 1.5) && this.isClearOfZones(map, x, z, 4.8)) {
            addDecal(dashGeo, dashMat, x, z, 0);
          }
        }
      }

      for (const z of [-58, -36, 0, 36, 58]) {
        for (let x = -hw; x <= hw; x += 10) {
          if (this.isClearOfBlocks(x, z, 1.5) && this.isClearOfZones(map, x, z, 4.8)) {
            addDecal(dashGeo, dashMat, x, z, Math.PI * 0.5);
          }
        }
      }

      // Crosswalks at major avenue intersections
      const crosswalkSpots: Array<[number, number, number]> = [
        [0, -14, 0],
        [0, 14, 0],
        [-14, 0, Math.PI * 0.5],
        [14, 0, Math.PI * 0.5],
        [-48, -36, 0],
        [48, -36, 0],
        [-48, 36, 0],
        [48, 36, 0],
      ];
      for (const [cx, cz, rotY] of crosswalkSpots) {
        if (this.isClearOfBlocks(cx, cz, 2.4) && this.isClearOfZones(map, cx, cz, 4.5)) {
          addDecal(crosswalkGeo, crosswalkMat, cx, cz, rotY, 0.014);
        }
      }

      // Street gutter drainage grates
      const grateSpots: Array<[number, number, number]> = [
        [-10, -24, 0],
        [10, 24, 0],
        [-25, 10, Math.PI * 0.5],
        [25, -10, Math.PI * 0.5],
        [-50, -22, 0],
        [50, 22, 0],
        [-44, 44, 0],
        [44, -44, 0],
      ];
      for (const [gx, gz, rotY] of grateSpots) {
        if (this.isClearOfBlocks(gx, gz, 1.2) && this.isClearOfZones(map, gx, gz, 4.0)) {
          addDecal(grateGeo, grateMat, gx, gz, rotY, 0.013);
        }
      }

      const secTex = this.trackTex(createSec09StencilTexture());
      const secMat = this.trackMat(
        createNoirDecalMaterial(secTex, sharedUniforms, { fovDimFactor: 0.34 })
      );
      const secGeo = this.trackGeo(new THREE.PlaneGeometry(3.4, 1.7));
      secGeo.rotateX(-Math.PI / 2);

      const stencilSpots: Array<[number, number, number]> = [
        [0, -18, 0],
        [0, 18, Math.PI],
        [56, -61, 0],
        [-56, 61, Math.PI],
      ];
      for (const [sx, sz, rotY] of stencilSpots) {
        if (this.isClearOfBlocks(sx, sz, 1.6)) {
          addDecal(secGeo, secMat, sx, sz, rotY);
        }
      }
    }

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
    unitCylinder: THREE.CylinderGeometry,
    alloyTex: THREE.CanvasTexture,
    alloyBump: THREE.CanvasTexture,
    alloyRough: THREE.CanvasTexture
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
        color: 0xffffff,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.035,
        roughnessMap: alloyRough,
        roughness: 1.0,
        metalness: 0.42,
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

    const poleGeo = this.trackGeo(normalizeForMerge(unitCylinder));
    applyCylinderWorldUVs(poleGeo, 0.09, 2.8, METERS_PER_TILE_64);
    poleGeo.scale(0.18, 2.8, 0.18);

    const postGeo = this.trackGeo(normalizeForMerge(unitBox));
    postGeo.scale(0.32, 2.9, 0.32);
    applyWorldBoxProjectedUVs(postGeo, METERS_PER_TILE_64);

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

        const stanchionOff = z.radius * 0.88;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const px = z.x + sx * stanchionOff;
            const pz = z.z + sz * stanchionOff;
            const pole = new THREE.Mesh(poleGeo, zoneSteelMat);
            pole.position.set(px, 1.4, pz);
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

        const offX = z.radius - 0.1;
        for (const sx of [-1, 1]) {
          const px = z.x + sx * offX;
          const post = new THREE.Mesh(postGeo, zoneSteelMat);
          post.position.set(px, 1.45, z.z);
          post.castShadow = true;
          const screen = new THREE.Mesh(unitBox, vaultConsoleMat);
          screen.position.set(px, 1.25, z.z + 0.18);
          screen.scale.set(0.24, 0.36, 0.08);
          this.group.add(post, screen);
        }
        const beamW = offX * 2 + 0.32;
        const beamGeo = this.trackGeo(normalizeForMerge(unitBox));
        beamGeo.scale(beamW, 0.26, 0.32);
        applyWorldBoxProjectedUVs(beamGeo, METERS_PER_TILE_64);
        const beam = new THREE.Mesh(beamGeo, zoneSteelMat);
        beam.position.set(z.x, 2.95, z.z);
        beam.castShadow = true;
        this.group.add(beam);
      }
    }
  }

  private buildStreetFurnitureAndLights(
    map: MapDefinition,
    sharedUniforms: SharedShaderUniforms,
    unitBox: THREE.BoxGeometry,
    unitCylinder: THREE.CylinderGeometry,
    alloyTex: THREE.CanvasTexture,
    alloyBump: THREE.CanvasTexture,
    alloyRough: THREE.CanvasTexture,
    pipeTex: THREE.CanvasTexture,
    pipeBump: THREE.CanvasTexture,
    pipeRough: THREE.CanvasTexture
  ): void {
    const poleMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.035,
        roughnessMap: alloyRough,
        roughness: 1.0,
        metalness: 0.42,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const bollardBodyMat = this.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: pipeTex,
        bumpMap: pipeBump,
        bumpScale: 0.04,
        roughnessMap: pipeRough,
        roughness: 1.0,
        metalness: 0.42,
        contactAO: true,
        fovDimFactor: 0.36,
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
      const lampMetrics = this.extractGLBMetrics('streetlamp');
      if (lampMetrics) {
        const lampScale = 5.8 / Math.max(0.1, lampMetrics.size.y);
        const poleGeos: THREE.BufferGeometry[] = [];
        const lensGeos: THREE.BufferGeometry[] = [];
        for (const part of lampMetrics.parts) {
          const g = part.geo.clone();
          g.translate(-lampMetrics.center.x, -lampMetrics.minY, -lampMetrics.center.z);
          g.scale(lampScale, lampScale, lampScale);
          // light-square.glb overhangs along -Z; rotate +PI/2 so it overhangs along +X when rotY=0
          g.rotateY(Math.PI * 0.5);
          applyWorldBoxProjectedUVs(g, METERS_PER_TILE_64);
          if (part.matName.toLowerCase().includes('amber')) {
            lensGeos.push(g);
          } else {
            poleGeos.push(g);
          }
        }

        const dummy = new THREE.Object3D();
        const addLampInst = (geos: THREE.BufferGeometry[], mat: THREE.Material, castShadow: boolean): void => {
          if (geos.length === 0) return;
          const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
          if (geos.length > 1) for (const g of geos) g.dispose();
          if (!merged) return;
          this.trackGeo(merged);
          const inst = this.trackInst(new THREE.InstancedMesh(merged, mat, validLamps.length));
          inst.castShadow = castShadow;
          inst.receiveShadow = true;
          validLamps.forEach(([lx, lz, rotY], idx) => {
            dummy.position.set(lx, 0, lz);
            dummy.rotation.set(0, rotY, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            inst.setMatrixAt(idx, dummy.matrix);
          });
          inst.instanceMatrix.needsUpdate = true;
          this.group.add(inst);
        };
        addLampInst(poleGeos, poleMat, true);
        addLampInst(lensGeos, lampLensMat, false);
      } else {
        const mastGeo = this.trackGeo(normalizeForMerge(unitCylinder));
        applyCylinderWorldUVs(mastGeo, 0.11, 6.0, METERS_PER_TILE_64);
        mastGeo.scale(0.22, 6.0, 0.22);
        const armGeo = this.trackGeo(normalizeForMerge(unitBox));
        armGeo.scale(1.2, 0.16, 0.24);
        applyWorldBoxProjectedUVs(armGeo, METERS_PER_TILE_64);

        const mastInst = this.trackInst(
          new THREE.InstancedMesh(mastGeo, poleMat, validLamps.length)
        );
        const armInst = this.trackInst(new THREE.InstancedMesh(armGeo, poleMat, validLamps.length));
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
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          mastInst.setMatrixAt(idx, dummy.matrix);

          const dir = Math.cos(rotY);
          dummy.position.set(lx + dir * 0.55, 5.95, lz);
          dummy.updateMatrix();
          armInst.setMatrixAt(idx, dummy.matrix);

          dummy.position.set(lx + dir * 0.95, 5.84, lz);
          dummy.scale.set(0.42, 0.08, 0.22);
          dummy.updateMatrix();
          lensInst.setMatrixAt(idx, dummy.matrix);
        });

        mastInst.instanceMatrix.needsUpdate = true;
        armInst.instanceMatrix.needsUpdate = true;
        lensInst.instanceMatrix.needsUpdate = true;
        this.group.add(mastInst, armInst, lensInst);
      }
    }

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
      const bBodyGeo = this.trackGeo(normalizeForMerge(unitCylinder));
      applyCylinderWorldUVs(bBodyGeo, 0.13, 0.8, METERS_PER_TILE_64);
      bBodyGeo.scale(0.26, 0.8, 0.26);

      const bCapGeo = this.trackGeo(normalizeForMerge(unitCylinder));
      applyCylinderWorldUVs(bCapGeo, 0.14, 0.08, METERS_PER_TILE_64);
      bCapGeo.scale(0.28, 0.08, 0.28);

      const bBodyInst = this.trackInst(
        new THREE.InstancedMesh(bBodyGeo, bollardBodyMat, validBollards.length)
      );
      const bCapInst = this.trackInst(
        new THREE.InstancedMesh(bCapGeo, poleMat, validBollards.length)
      );
      bBodyInst.castShadow = true;
      bBodyInst.receiveShadow = true;

      const dummy = new THREE.Object3D();
      validBollards.forEach(([bx, bz], idx) => {
        dummy.position.set(bx, 0.4, bz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bBodyInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(bx, 0.83, bz);
        dummy.updateMatrix();
        bCapInst.setMatrixAt(idx, dummy.matrix);
      });

      bBodyInst.instanceMatrix.needsUpdate = true;
      bCapInst.instanceMatrix.needsUpdate = true;
      this.group.add(bBodyInst, bCapInst);
    }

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

    const wispMats = [0.035, 0.042, 0.05].map((opacity) =>
      this.trackMat(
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
      this.group.add(mesh);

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
          if (entry.stencilMeshes.length > 0 && !entry.ghostStencilMats && this.makeGhostStencilMat) {
            entry.ghostStencilMats = entry.stencilMeshes.map((s) =>
              this.makeGhostStencilMat!(s.texIdx)
            );
          }
          if (entry.ghostMats) {
            entry.solidMesh.material = entry.ghostMats;
          }
          entry.solidMesh.receiveShadow = false;
          entry.solidMesh.renderOrder = 9;
          entry.prepassMesh.visible = true;
          if (entry.ghostStencilMats) {
            for (let s = 0; s < entry.stencilMeshes.length; s++) {
              entry.stencilMeshes[s].mesh.material = entry.ghostStencilMats[s];
              entry.stencilMeshes[s].mesh.receiveShadow = false;
              entry.stencilMeshes[s].mesh.renderOrder = 10;
            }
          }
          entry.isGhostVisible = true;
        }
        const opacity = 1.0 - 0.82 * fade;
        if (entry.ghostMats) {
          for (let m = 0; m < entry.ghostMats.length; m++) {
            entry.ghostMats[m].opacity = opacity;
          }
        }
        if (entry.ghostStencilMats) {
          for (let s = 0; s < entry.ghostStencilMats.length; s++) {
            entry.ghostStencilMats[s].opacity = opacity;
          }
        }
      } else {
        if (entry.isGhostVisible) {
          entry.prepassMesh.visible = false;
          entry.solidMesh.material = entry.opaqueMats;
          entry.solidMesh.receiveShadow = true;
          entry.solidMesh.renderOrder = 0;
          for (let s = 0; s < entry.stencilMeshes.length; s++) {
            const st = entry.stencilMeshes[s];
            st.mesh.material = this.sharedStencilMats[st.texIdx % this.sharedStencilMats.length];
            st.mesh.receiveShadow = true;
            st.mesh.renderOrder = 1;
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
    this.sharedStencilMats.length = 0;
    this.makeGhostMat = null;
    this.makeGhostStencilMat = null;
    this.extractVisuals.length = 0;
    this.dustWisps.length = 0;
    this.group.clear();
  }
}
