import * as THREE from 'three';
import {
  getBlockAABB,
  type AABB2D,
  type MapColliderBlock,
  type MapDefinition,
} from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';
import {
  createCyberpunkWorldMaterial,
  createNoirDecalMaterial,
  type SharedShaderUniforms,
} from '../Shaders.js';
import {
  BuildingPartCollector,
  buildBrutalistTowerA,
  buildBrutalistTowerB,
  buildCoolingSilo,
  buildCorpBlock,
  buildGantryHall,
  buildIndustrialRelay,
  buildModernTowerOrOutbuilding,
  buildOctaBunker,
  buildServerMonolith,
  buildWallArchetype,
  pushRooftopGLB,
  type StencilPlacement,
} from './BuildingArchetypes.js';
import type { MapTextureSet } from './MapTextureSet.js';
import {
  applyCylinderWorldUVs,
  applyWorldBoxProjectedUVs,
  buildMergedBucketMesh,
  BUILDING_SHADE_PALETTE,
  clusterBuildingWings,
  getPoolMetersPerTile,
  hashBlockId,
  mergeAndAdd,
  normalizeForMerge,
  POOL_ACCENT_AMBER,
  POOL_ACCENT_TEAL,
  POOL_ACCENT_TEAL_OCT,
  POOL_ALLOY,
  POOL_BONE_CONCRETE,
  POOL_BONE_CYL,
  POOL_CONCRETE,
  POOL_CONCRETE_CYL,
  POOL_DARK_STEEL,
  POOL_DARK_STEEL_OCT,
  POOL_LOUVER,
  POOL_OCTAGON,
  POOL_PIPE,
  POOL_ROOF,
  POOL_RUST_ALLOY,
  POOL_STENCIL,
  type MapResourceTracker,
  type PartSpec,
} from './MeshGeometryUtils.js';
import type { OcclusionCutawaySystem } from './OcclusionCutawaySystem.js';

export { pushRooftopGLB };

export interface BuildingMaterialFactory {
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material;
  makeGhostMat: (poolIdx: number, shadeIdx: number) => THREE.Material;
  sharedStencilMats: THREE.MeshStandardMaterial[];
  makeGhostStencilMat: (texIdx: number) => THREE.MeshStandardMaterial;
}

export interface BuildingMeshBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
  cutaway: OcclusionCutawaySystem;
  depthPrepassMat: THREE.MeshBasicMaterial;
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material;
  sharedStencilMats: THREE.MeshStandardMaterial[];
}

export function composeBuildingParts(
  assetLoader: AssetLoader | undefined,
  block: MapColliderBlock,
  shadeHex: number,
  isShowcase: boolean
): PartSpec[] {
  const w = block.width;
  const d = block.depth;
  const h = block.visualHeight;
  const arch = block.meshId;
  const hVal = hashBlockId(block.id);

  // Build all parts in local building space centered at (0, 0), then transform by (x, z, rotationY) at the end.
  const collector = new BuildingPartCollector(assetLoader, shadeHex);

  const isWallArchetype =
    arch.includes('wall') ||
    arch.includes('bulkhead') ||
    arch.includes('blockade') ||
    arch.includes('convoy') ||
    arch.includes('quarantine') ||
    Math.min(w, d) < 3.6;

  let stencilOverrides: Partial<StencilPlacement> = {};
  if (isWallArchetype) {
    buildWallArchetype(collector, w, d, h, arch);
  } else if (!isShowcase || arch === 'demo_building' || arch === 'demo_hq') {
    buildModernTowerOrOutbuilding(collector, w, d, h, arch === 'demo_hq');
  } else if (arch === 'brutalist_tower_b') {
    stencilOverrides = buildBrutalistTowerB(collector, w, d, h);
  } else if (arch === 'corp_block') {
    stencilOverrides = buildCorpBlock(collector, w, d, h);
  } else if (arch === 'server_monolith') {
    stencilOverrides = buildServerMonolith(collector, w, d, h);
  } else if (arch === 'industrial_relay' || arch === 'neon_hub') {
    stencilOverrides = buildIndustrialRelay(collector, w, d, h);
  } else if (arch === 'cooling_silo') {
    stencilOverrides = buildCoolingSilo(collector, w, d, h);
  } else if (arch === 'octa_bunker') {
    stencilOverrides = buildOctaBunker(collector, w, d, h);
  } else if (arch === 'gantry_hall') {
    stencilOverrides = buildGantryHall(collector, w, d, h);
  } else {
    stencilOverrides = buildBrutalistTowerA(collector, w, d, h);
  }

  const stencilZ = stencilOverrides.stencilZ ?? d * 0.5 - 0.06;
  const stencilMaxY = stencilOverrides.stencilMaxY ?? h * 0.35;
  const stencilSpanW = stencilOverrides.stencilSpanW ?? w;

  const isLandmark =
    isShowcase &&
    !isWallArchetype &&
    w >= 8 &&
    h >= 10 &&
    (hVal % 5 === 0 || block.id === 'sc_b_tower_a' || block.id === 'sc_b_gantry');
  if (isLandmark) {
    const texIdx = hVal % 4;
    const sideSign = (hVal & 1) === 0 ? 1 : -1;
    const lx = sideSign * Math.min(stencilSpanW * 0.24, Math.max(0.8, stencilSpanW * 0.5 - 1.9));
    const sw = Math.min(2.3, stencilSpanW * 0.32);
    const sh = sw * 0.5;
    collector.pushStencil(lx, Math.max(1.2, stencilMaxY), stencilZ, sw, sh, 0, texIdx);
  }

  // Transform all local building parts into world space using Three.js +Y rotation
  const worldMat = new THREE.Matrix4()
    .makeTranslation(block.x, 0, block.z)
    .multiply(new THREE.Matrix4().makeRotationY(block.rotationY));
  for (const p of collector.parts) {
    if (p.customGeo) {
      p.customGeo.applyMatrix4(worldMat);
    } else {
      p.matrix.premultiply(worldMat);
    }
  }

  return collector.parts;
}

type PoolTextureKey = Exclude<keyof MapTextureSet, 'wallDecals'>;

interface PoolMaterialConfig {
  texKey?: PoolTextureKey;
  bumpScale?: number;
  color?: number;
  useShade?: boolean;
  emissive?: number;
  emissiveIntensity?: number;
  roughness: number;
  metalness: number;
  topSideContrast?: boolean;
  contactAO?: boolean;
  fovDimFactor: number;
}

const POOL_MATERIAL_CONFIGS: Record<number, PoolMaterialConfig> = {
  [POOL_CONCRETE]: {
    texKey: 'concrete',
    bumpScale: 0.045,
    useShade: true,
    roughness: 1.0,
    metalness: 0.12,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  },
  [POOL_ROOF]: {
    texKey: 'roof',
    bumpScale: 0.035,
    roughness: 1.0,
    metalness: 0.06,
    contactAO: true,
    fovDimFactor: 0.36,
  },
  [POOL_ALLOY]: {
    texKey: 'alloy',
    bumpScale: 0.035,
    roughness: 1.0,
    metalness: 0.36,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.37,
  },
  [POOL_LOUVER]: {
    texKey: 'gen',
    bumpScale: 0.04,
    roughness: 1.0,
    metalness: 0.25,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  },
  [POOL_PIPE]: {
    texKey: 'pipe',
    bumpScale: 0.04,
    roughness: 1.0,
    metalness: 0.42,
    contactAO: true,
    fovDimFactor: 0.37,
  },
  [POOL_DARK_STEEL]: {
    texKey: 'darkSteel',
    bumpScale: 0.045,
    roughness: 1.0,
    metalness: 0.38,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.38,
  },
  [POOL_BONE_CONCRETE]: {
    texKey: 'bone',
    bumpScale: 0.045,
    roughness: 1.0,
    metalness: 0.08,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  },
  [POOL_RUST_ALLOY]: {
    texKey: 'rust',
    bumpScale: 0.045,
    roughness: 1.0,
    metalness: 0.28,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  },
  [POOL_ACCENT_AMBER]: {
    color: 0xff9633,
    emissive: 0xff9633,
    emissiveIntensity: 0.5,
    roughness: 0.45,
    metalness: 0.2,
    fovDimFactor: 0.42,
  },
  [POOL_ACCENT_TEAL]: {
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.48,
    roughness: 0.42,
    metalness: 0.22,
    fovDimFactor: 0.42,
  },
};

const DEFAULT_POOL_MATERIAL_CONFIG: PoolMaterialConfig = {
  color: 0xff2e4c,
  emissive: 0xff2e4c,
  emissiveIntensity: 0.58,
  roughness: 0.38,
  metalness: 0.2,
  fovDimFactor: 0.42,
};

export function createBuildingMaterialFactory(
  tracker: MapResourceTracker,
  textures: MapTextureSet,
  sharedUniforms: SharedShaderUniforms
): BuildingMaterialFactory {
  const { wallDecals: wallDecalTextures } = textures;

  const makePoolMaterial = (
    poolIdx: number,
    shadeIdx: number,
    transparent: boolean
  ): THREE.Material => {
    const cfg = POOL_MATERIAL_CONFIGS[poolIdx] ?? DEFAULT_POOL_MATERIAL_CONFIG;
    const pbr = cfg.texKey ? textures[cfg.texKey] : undefined;
    const shadeColor =
      cfg.useShade && shadeIdx >= 0 ? BUILDING_SHADE_PALETTE[shadeIdx] : (cfg.color ?? 0xffffff);
    const mat = createCyberpunkWorldMaterial({
      color: shadeColor,
      map: pbr?.map,
      bumpMap: pbr?.bump,
      bumpScale: cfg.bumpScale,
      roughnessMap: pbr?.rough,
      emissive: cfg.emissive,
      emissiveIntensity: cfg.emissiveIntensity,
      roughness: cfg.roughness,
      metalness: cfg.metalness,
      topSideContrast: cfg.topSideContrast,
      contactAO: cfg.contactAO,
      transparent,
      opacity: 1.0,
      depthWrite: !transparent,
      side: THREE.FrontSide,
      fovDimFactor: cfg.fovDimFactor,
      sharedUniforms,
    });
    mat.depthFunc = THREE.LessEqualDepth;
    return tracker.trackMat(mat);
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

  const sharedStencilMats = wallDecalTextures.map((tex) =>
    tracker.trackMat(createNoirDecalMaterial(tex, sharedUniforms, { fovDimFactor: 0.36 }))
  );

  const makeGhostMat = (poolIdx: number, shadeIdx: number): THREE.Material =>
    makePoolMaterial(poolIdx, shadeIdx, true);

  const makeGhostStencilMat = (texIdx: number): THREE.MeshStandardMaterial =>
    tracker.trackMat(
      createNoirDecalMaterial(
        wallDecalTextures[texIdx % wallDecalTextures.length],
        sharedUniforms,
        { fovDimFactor: 0.36 }
      )
    );

  return {
    getOpaqueMat,
    makeGhostMat,
    sharedStencilMats,
    makeGhostStencilMat,
  };
}

export function buildFullWallBuildings(
  ctx: BuildingMeshBuilderContext,
  map: MapDefinition,
  shadowProxyMat: THREE.MeshBasicMaterial,
  unitBox: THREE.BoxGeometry,
  unitCylinder: THREE.CylinderGeometry,
  unitOctagon: THREE.CylinderGeometry,
  unitPlane: THREE.PlaneGeometry
): void {
  const fullWalls = map.blocks.filter(
    (b) => b.coverType === 'FULL_WALL' && !b.meshId.startsWith('enterable_')
  );
  if (fullWalls.length === 0) return;

  const { getOpaqueMat, depthPrepassMat, sharedStencilMats } = ctx;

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
  const isShowcase = map.id.startsWith('showcase_');

  // Group 0.12m-seam-joined building wings (stepped podium+tower, fused L-shaped composite blocks)
  // so touching wings of one Hong Kong complex share a unified concrete tint in both live maps and showcase.
  const nWalls = fullWalls.length;
  const shadeRoots = clusterBuildingWings(fullWalls);

  for (let i = 0; i < nWalls; i++) {
    const b = fullWalls[i];
    const shadeRootBlock = fullWalls[shadeRoots[i]];
    const shadeIdx = hashBlockId(shadeRootBlock.id) % BUILDING_SHADE_PALETTE.length;
    const shadeHex = BUILDING_SHADE_PALETTE[shadeIdx];
    const parts = composeBuildingParts(ctx.assetLoader, b, shadeHex, isShowcase);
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
    const inst = ctx.tracker.trackInst(new THREE.InstancedMesh(geo, shadowProxyMat, matrices.length));
    inst.castShadow = true;
    inst.receiveShadow = false;
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    ctx.group.add(inst);
  };
  buildShadowProxyInst(unitBox, shadowBoxMatrices);
  buildShadowProxyInst(unitCylinder, shadowCylMatrices);
  buildShadowProxyInst(unitOctagon, shadowOctMatrices);

  mergeAndAdd(shadowCustomGeos, shadowProxyMat, ctx.group, ctx.tracker, {
    castShadow: true,
    receiveShadow: false,
  });

  // Group flush-touching compound FULL_WALL wings via union-find (legacy axis-aligned maps only;
  // organic 540m rotated OBB maps keep per-block cutaway granularity so rotated AABBs don't falsely merge).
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
  if (!map.layout) {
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

    const bucketGeos: THREE.BufferGeometry[][] = [];
    const opaqueMats: THREE.Material[] = [];
    const poolKeys: Array<{ poolIdx: number; shadeIdx: number }> = [];

    for (const bucket of buckets.values()) {
      if (bucket.geos.length === 0) continue;
      bucketGeos.push(bucket.geos);
      opaqueMats.push(getOpaqueMat(bucket.poolIdx, bucket.shadeIdx));
      poolKeys.push({ poolIdx: bucket.poolIdx, shadeIdx: bucket.shadeIdx });
    }

    const built = buildMergedBucketMesh(bucketGeos, opaqueMats, ctx.tracker, {
      castShadow: false,
      receiveShadow: true,
      renderOrder: 0,
    });
    if (!built) {
      throw new Error('Failed to merge building solid geometry');
    }

    const solidMesh = built.mesh;

    const prepassMesh = new THREE.Mesh(built.geo, depthPrepassMat);
    prepassMesh.castShadow = false;
    prepassMesh.receiveShadow = false;
    prepassMesh.renderOrder = 8;
    prepassMesh.visible = false;

    const stencilMeshes: Array<{ mesh: THREE.Mesh; texIdx: number }> = [];
    for (const [texIdx, sGeos] of stencilBuckets.entries()) {
      const stencilMesh = mergeAndAdd(
        sGeos,
        sharedStencilMats[texIdx % sharedStencilMats.length],
        ctx.group,
        ctx.tracker,
        { castShadow: false, receiveShadow: true, renderOrder: 1 }
      );
      if (stencilMesh) {
        stencilMeshes.push({ mesh: stencilMesh, texIdx });
      }
    }

    ctx.group.add(prepassMesh, solidMesh);

    ctx.cutaway.mergedBuildings.push({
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
