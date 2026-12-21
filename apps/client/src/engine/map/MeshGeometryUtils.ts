import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getBlockAABB,
  getBlockOBB,
  obbsStrictOverlap,
  type AABB2D,
  type MapColliderBlock,
  type MapDefinition,
} from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';

export interface MapResourceTracker {
  trackGeo<T extends THREE.BufferGeometry>(g: T): T;
  trackMat<T extends THREE.Material>(m: T): T;
  trackTex<T extends THREE.Texture>(t: T): T;
  trackInst(inst: THREE.InstancedMesh): THREE.InstancedMesh;
}

export const METERS_PER_TILE_128 = 6.4; // 128px / 6.4m = 20 px/m uniform texel density
export const METERS_PER_TILE_64 = 3.2; // 64px / 3.2m = 20 px/m uniform texel density
export const SIDEWALK_HEIGHT_M = 0.15;

export interface ExtractVisual {
  zoneId: string;
  x: number;
  z: number;
  radius: number;
  ringMesh: THREE.Mesh;
  beaconMesh: THREE.Mesh;
  beaconMat: THREE.MeshBasicMaterial;
  lastActive: boolean | null;
}

export interface MergedBuildingEntry {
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

export interface BorderWallEntry {
  aabb: AABB2D;
  height: number;
  opaqueMesh: THREE.Mesh;
  ghostMesh: THREE.Mesh;
  ghostMat: THREE.MeshStandardMaterial;
  fadeFactor: number;
  holdTimerSec: number;
  isGhostVisible: boolean;
}

export interface EnterableWallTrimEntry {
  aabb: AABB2D;
  baseY: number;
  height: number;
  fullMesh: THREE.Mesh;
  stubMesh: THREE.Mesh;
  isTrimmed: boolean;
}

export interface SlidingDoorVisualEntry {
  doorId: string;
  doorIndex: number;
  floor: number;
  baseY: number;
  leafMesh: THREE.Mesh;
  openIndicatorMesh: THREE.Mesh;
  closedIndicatorMesh: THREE.Mesh;
  closedX: number;
  closedZ: number;
  openX: number;
  openZ: number;
  progress: number;
  isOpen: boolean;
}

export interface EnterableExteriorDoorProbe {
  doorIndex: number;
  x: number;
  z: number;
  halfWidth: number;
  inwardNx: number;
  inwardNz: number;
}

export interface EnterableFloorTierCutaway {
  floor: number;
  elevationY: number;
  ceilingY: number;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  cos: number;
  sin: number;
  tierGroup: THREE.Group;
  ceilingCapGroup: THREE.Group;
  wallEntries: EnterableWallTrimEntry[];
}

export interface EnterableShaftSegmentCutaway {
  baseY: number;
  topY: number;
  shell: MergedBuildingEntry;
  shadowMesh: THREE.Mesh | null;
}

export interface WalkableSkybridgeCutawayEntry {
  bridgeId: string;
  floor: number;
  elevationY: number;
  fromBuildingId: string;
  toBuildingId: string;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  cos: number;
  sin: number;
  roofMesh: THREE.Mesh;
  wallEntries: EnterableWallTrimEntry[];
  isSliced: boolean;
}

export interface EnterableBuildingCutawayEntry {
  buildingId: string;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  cos: number;
  sin: number;
  floorTiers: EnterableFloorTierCutaway[];
  shaftSegments: EnterableShaftSegmentCutaway[];
  exteriorDoors: EnterableExteriorDoorProbe[];
  skybridgePartnerIdsByFloor: Map<number, string[]>;
  slicedAtFloor: number | null;
}

export interface DustWispEntry {
  mesh: THREE.Mesh;
  baseY: number;
  vx: number;
  vz: number;
  rotSpeed: number;
  phase: number;
}

export interface LightAnchor {
  x: number;
  y: number;
  z: number;
}

export const POOL_CONCRETE = 0;
export const POOL_ROOF = 1;
export const POOL_ALLOY = 2;
export const POOL_LOUVER = 3;
export const POOL_PIPE = 4;
export const POOL_STENCIL = 5;
export const POOL_CONCRETE_CYL = 6;
export const POOL_OCTAGON = 7;
export const POOL_DARK_STEEL = 8;
export const POOL_DARK_STEEL_OCT = 9;
export const POOL_BONE_CONCRETE = 10;
export const POOL_BONE_CYL = 11;
export const POOL_RUST_ALLOY = 12;
export const POOL_ACCENT_AMBER = 13;
export const POOL_ACCENT_TEAL = 14;
export const POOL_ACCENT_CRIMSON = 15;
export const POOL_ACCENT_TEAL_OCT = 16;

export interface PartSpec {
  poolIdx: number;
  matrix: THREE.Matrix4;
  shadeHex?: number;
  castShadow?: boolean;
  cylRadius?: number;
  cylHeight?: number;
  stencilTexIdx?: number;
  customGeo?: THREE.BufferGeometry;
}

export const BUILDING_SHADE_PALETTE = [0xdbe2ea, 0xe4e9ef, 0xedf1f5, 0xf7f8fa, 0xe8eaed] as const;

export const RESERVED_PHASE45_PADS: ReadonlyArray<{ x: number; z: number; w: number; d: number }> = [
  { x: 0, z: 0, w: 20, d: 16 },
  { x: -62, z: -58, w: 18, d: 14 },
  { x: 62, z: 58, w: 18, d: 14 },
];

export const SHOWCASE_RESERVED_PADS: ReadonlyArray<{ x: number; z: number; w: number; d: number }> = [
  { x: 0, z: 24, w: 16, d: 12 },
];

export function getReservedPadsForMap(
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

export function hashBlockId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getPoolMetersPerTile(poolIdx: number): number {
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

export interface MergeMeshOptions {
  receiveShadow?: boolean;
  castShadow?: boolean;
  renderOrder?: number;
}

export function mergeAndAdd(
  geos: THREE.BufferGeometry[],
  material: THREE.Material,
  parent: THREE.Object3D,
  tracker: MapResourceTracker,
  options?: MergeMeshOptions
): THREE.Mesh | null {
  if (geos.length === 0) return null;
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (geos.length > 1) {
    for (const g of geos) g.dispose();
  }
  if (!merged) return null;
  tracker.trackGeo(merged);
  const mesh = new THREE.Mesh(merged, material);
  mesh.receiveShadow = options?.receiveShadow ?? true;
  mesh.castShadow = options?.castShadow ?? false;
  if (options?.renderOrder !== undefined) {
    mesh.renderOrder = options.renderOrder;
  }
  parent.add(mesh);
  return mesh;
}

export function buildMergedBucketMesh(
  buckets: ReadonlyArray<readonly THREE.BufferGeometry[]>,
  materials: readonly THREE.Material[],
  tracker: MapResourceTracker,
  options?: MergeMeshOptions
): { geo: THREE.BufferGeometry; mesh: THREE.Mesh; materials: THREE.Material[] } | null {
  const bucketMerged: THREE.BufferGeometry[] = [];
  const usedMaterials: THREE.Material[] = [];

  for (let i = 0; i < buckets.length; i++) {
    const geos = buckets[i];
    if (geos.length === 0) continue;
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos as THREE.BufferGeometry[], false);
    if (geos.length > 1) {
      for (const g of geos) g.dispose();
    }
    if (!merged) continue;
    bucketMerged.push(merged);
    usedMaterials.push(materials[i]);
  }

  if (bucketMerged.length === 0) return null;
  const geo = bucketMerged.length === 1 ? bucketMerged[0] : mergeGeometries(bucketMerged, true);
  if (bucketMerged.length > 1) {
    for (const g of bucketMerged) g.dispose();
  }
  if (!geo) return null;
  tracker.trackGeo(geo);

  const mesh = new THREE.Mesh(geo, usedMaterials);
  mesh.receiveShadow = options?.receiveShadow ?? true;
  mesh.castShadow = options?.castShadow ?? false;
  if (options?.renderOrder !== undefined) {
    mesh.renderOrder = options.renderOrder;
  }
  return { geo, mesh, materials: usedMaterials };
}

export function normalizeForMerge(src: THREE.BufferGeometry): THREE.BufferGeometry {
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

export function applyWorldBoxProjectedUVs(geo: THREE.BufferGeometry, metersPerTile: number): void {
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

export function applyCylinderWorldUVs(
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

export function subtractIntervals(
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

export function segmentIntersectsAABB3D(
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

export interface GLBExtractedPart {
  geo: THREE.BufferGeometry;
  matName: string;
}

export interface GLBModelMetrics {
  parts: GLBExtractedPart[];
  size: THREE.Vector3;
  center: THREE.Vector3;
  minY: number;
}

export function extractGLBMetrics(
  assetLoader: AssetLoader | undefined,
  glbId: string
): GLBModelMetrics | null {
  const gltf = assetLoader?.getCached(glbId);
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

export function mapGlbMaterialToPool(matName: string, isVehicle: boolean): number {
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

export function isClearOfBlocks(
  blockAABBs: readonly AABB2D[],
  x: number,
  z: number,
  padRadius: number
): boolean {
  for (let i = 0; i < blockAABBs.length; i++) {
    const b = blockAABBs[i];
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

export function isClearOfZones(
  map: MapDefinition,
  x: number,
  z: number,
  padRadius: number
): boolean {
  for (const zZone of map.zones) {
    const d = Math.hypot(x - zZone.x, z - zZone.z);
    if (d < zZone.radius + padRadius) return false;
  }
  return true;
}

export function isClearOfReservedPads(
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

/**
 * Union-find clustering of seam-adjacent demo building/HQ wings into fused complexes.
 * Returns an Int32Array mapping each block index to its canonical root index.
 */
export function clusterBuildingWings(blocks: readonly MapColliderBlock[]): Int32Array {
  const n = blocks.length;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;

  const findRoot = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };

  const metas = blocks.map((b) => {
    const aabb = getBlockAABB(b);
    const obb = getBlockOBB(b);
    return {
      meshId: b.meshId,
      aabb,
      paddedObb: { ...obb, halfW: obb.halfW + 0.22, halfD: obb.halfD + 0.22 },
    };
  });

  for (let i = 0; i < n; i++) {
    const wi = metas[i];
    if (wi.meshId !== 'demo_building' && wi.meshId !== 'demo_hq') continue;
    for (let j = i + 1; j < n; j++) {
      const wj = metas[j];
      if (wj.meshId !== wi.meshId) continue;
      if (
        wi.aabb.maxX + 0.45 < wj.aabb.minX ||
        wi.aabb.minX - 0.45 > wj.aabb.maxX ||
        wi.aabb.maxZ + 0.45 < wj.aabb.minZ ||
        wi.aabb.minZ - 0.45 > wj.aabb.maxZ
      ) {
        continue;
      }
      if (obbsStrictOverlap(wi.paddedObb, wj.paddedObb, 1e-3)) {
        const ri = findRoot(i);
        const rj = findRoot(j);
        if (ri !== rj) parent[rj] = ri;
      }
    }
  }

  for (let i = 0; i < n; i++) parent[i] = findRoot(i);
  return parent;
}
