import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CorpTheme, MapColliderBlock, MapDefinition } from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';
import { createCyberpunkWorldMaterial, type SharedShaderUniforms } from '../Shaders.js';
import {
  applyCylinderWorldUVs,
  applyWorldBoxProjectedUVs,
  extractGLBMetrics,
  METERS_PER_TILE_64,
  normalizeForMerge,
  type GLBModelMetrics,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';
import {
  emitCoverArchetype,
  resolveCoverArchetype,
  type CoverGeomEmitter,
  type CoverMaterials,
} from './cover/coverArchetypes.js';

export interface CoverPropBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
}

export interface Phase5TextureTriple {
  map: THREE.CanvasTexture;
  bump?: THREE.CanvasTexture;
  rough?: THREE.CanvasTexture;
}

export interface Phase5CoverTextures {
  containerRust?: Phase5TextureTriple;
  vehicleDistressed?: Phase5TextureTriple;
  hazardChevron?: Phase5TextureTriple;
  louverVent?: Phase5TextureTriple;
  corpTheme?: CorpTheme;
}

function getCorpVehicleTint(corpTheme: CorpTheme): number {
  switch (corpTheme) {
    case 'VANGUARD':
      return 0x7c6e5c;
    case 'AEGIS':
      return 0x5c7088;
    case 'KUROGANE':
    default:
      return 0x5d727d;
  }
}

export function buildCovers(
  ctx: CoverPropBuilderContext,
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
  pipeRough: THREE.CanvasTexture,
  phase5?: Phase5CoverTextures
): void {
  const covers = map.blocks.filter(
    (b) =>
      b.meshId !== 'pit_void_barrier' &&
      (b.coverType === 'LOW_COVER' ||
        b.coverType === 'LOW_OBSTACLE' ||
        b.coverType === 'MID_COVER' ||
        b.coverType === 'DECOR_ONLY')
  );
  if (covers.length === 0) return;

  const corpTheme: CorpTheme = phase5?.corpTheme ?? map.layout?.corpTheme ?? 'KUROGANE';

  // Phase 5 optional texture inputs with clean fallback to existing textures
  const contRustMap = phase5?.containerRust?.map ?? rustTex;
  const contRustBump = phase5?.containerRust?.bump ?? rustBump;
  const contRustRough = phase5?.containerRust?.rough ?? rustRough;

  const vehDistMap = phase5?.vehicleDistressed?.map ?? vehicleTex;
  const vehDistBump = phase5?.vehicleDistressed?.bump ?? vehicleBump;
  const vehDistRough = phase5?.vehicleDistressed?.rough ?? vehicleRough;

  const hazardMap = phase5?.hazardChevron?.map ?? roadblockTex;
  const hazardBump = phase5?.hazardChevron?.bump ?? roadblockBump;
  const hazardRough = phase5?.hazardChevron?.rough ?? roadblockRough;

  const louverMap = phase5?.louverVent?.map ?? genTex;
  const louverBump = phase5?.louverVent?.bump ?? genBump;
  const louverRough = phase5?.louverVent?.rough ?? genRough;

  // Shared material palette (<= 20 materials -> <= 20 merged draw calls for entire map)
  const mats: CoverMaterials = {
    concreteMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: lowCoverTex,
        bumpMap: lowCoverBump,
        bumpScale: 0.04,
        roughnessMap: lowCoverRough,
        roughness: 1.0,
        metalness: 0.16,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    ),
    crateMat: ctx.tracker.trackMat(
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
    ),
    containerRustMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: phase5?.containerRust ? 0xffffff : 0xd0b0a0,
        map: contRustMap,
        bumpMap: contRustBump,
        bumpScale: 0.045,
        roughnessMap: contRustRough,
        roughness: 1.0,
        metalness: 0.3,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    ),
    generatorMat: ctx.tracker.trackMat(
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
    ),
    louverMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: phase5?.louverVent ? 0xffffff : 0x8e9aa6,
        map: louverMap,
        bumpMap: louverBump,
        bumpScale: 0.05,
        roughnessMap: louverRough,
        roughness: 1.0,
        metalness: 0.44,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    ),
    ballastMat: ctx.tracker.trackMat(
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
    ),
    roadblockMat: ctx.tracker.trackMat(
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
    ),
    hazardMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: phase5?.hazardChevron ? 0xffffff : 0xd8a238,
        map: hazardMap,
        bumpMap: hazardBump,
        bumpScale: 0.035,
        roughnessMap: hazardRough,
        roughness: 0.92,
        metalness: 0.18,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    ),
    // 4 weathered vehicle body material variants
    vehSlateMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x9aa6b4,
        map: vehDistMap,
        bumpMap: vehDistBump,
        bumpScale: 0.04,
        roughnessMap: vehDistRough,
        roughness: 1.0,
        metalness: 0.38,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    ),
    vehBoneMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xd5dadf,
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
    ),
    vehOliveMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x878d76,
        map: phase5?.vehicleDistressed ? vehDistMap : rustTex,
        bumpMap: phase5?.vehicleDistressed ? vehDistBump : rustBump,
        bumpScale: 0.04,
        roughnessMap: phase5?.vehicleDistressed ? vehDistRough : rustRough,
        roughness: 1.0,
        metalness: 0.3,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    ),
    vehCorpMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: getCorpVehicleTint(corpTheme),
        map: vehicleTex,
        bumpMap: vehicleBump,
        bumpScale: 0.04,
        roughnessMap: vehicleRough,
        roughness: 1.0,
        metalness: 0.38,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    ),
    wreckMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x5c534d,
        map: phase5?.vehicleDistressed ? vehDistMap : rustTex,
        bumpMap: phase5?.vehicleDistressed ? vehDistBump : rustBump,
        bumpScale: 0.05,
        roughnessMap: phase5?.vehicleDistressed ? vehDistRough : rustRough,
        roughness: 1.0,
        metalness: 0.26,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    ),
    trimMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.035,
        roughnessMap: alloyRough,
        roughness: 1.0,
        metalness: 0.4,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.37,
        sharedUniforms,
      })
    ),
    skidMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: pipeTex,
        bumpMap: pipeBump,
        bumpScale: 0.04,
        roughnessMap: pipeRough,
        roughness: 1.0,
        metalness: 0.42,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.37,
        sharedUniforms,
      })
    ),
    windowMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x161d26,
        roughness: 0.28,
        metalness: 0.55,
        contactAO: true,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    ),
    tireMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x1e2228,
        map: ballastRough,
        roughness: 0.92,
        metalness: 0.04,
        contactAO: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    ),
    amberGlowMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xd98028,
        emissive: 0xff9633,
        emissiveIntensity: 0.44,
        roughness: 0.45,
        metalness: 0.2,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    ),
    crimsonGlowMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xff2e4c,
        emissive: 0xff2e4c,
        emissiveIntensity: 0.52,
        roughness: 0.4,
        metalness: 0.2,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    ),
    cyanGlowMat: ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x28c8e8,
        emissive: 0x32d9ff,
        emissiveIntensity: 0.48,
        roughness: 0.38,
        metalness: 0.2,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    ),
  };

  // Single unified geometry bucket map across both GLB and procedural cover props
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const pushToBucket = (mat: THREE.Material, geo: THREE.BufferGeometry): void => {
    let list = buckets.get(mat);
    if (!list) {
      list = [];
      buckets.set(mat, list);
    }
    list.push(geo);
  };

  // Cache extracted GLB metrics once per model ID for fast OBB instancing
  const glbMetricsCache = new Map<string, GLBModelMetrics | null>();
  const getCachedGlbMetrics = (glbId: string): GLBModelMetrics | null => {
    if (glbMetricsCache.has(glbId)) {
      return glbMetricsCache.get(glbId) ?? null;
    }
    const extracted = extractGLBMetrics(ctx.assetLoader, glbId);
    glbMetricsCache.set(glbId, extracted);
    return extracted;
  };

  const resolveGlbPartMaterial = (
    matName: string,
    bodyMat: THREE.Material,
    darkMatOverride?: THREE.Material
  ): THREE.Material => {
    const n = matName.toLowerCase();
    if (n.includes('amber')) return mats.amberGlowMat;
    if (n.includes('crimson')) return mats.crimsonGlowMat;
    if (n.includes('cyan') || n.includes('blue')) return mats.cyanGlowMat;
    if (n.includes('red')) return mats.crimsonGlowMat;
    if (n.includes('hazard') || n.includes('chevron')) return mats.hazardMat;
    if (n.includes('louver') || n.includes('vent')) return mats.louverMat;
    if (n.includes('tire') || n.includes('wheel')) return mats.tireMat;
    if (n.includes('glass') || n.includes('window')) return mats.windowMat;
    if (n.includes('dark') || n === 'dark' || n.includes('metaldark')) {
      return darkMatOverride ?? mats.skidMat;
    }
    if (n.includes('trim') || n === 'metal') return mats.trimMat;
    return bodyMat;
  };

  const emitter: CoverGeomEmitter = {
    pushBox(mat, lx, ly, lz, sx, sy, sz, cx, cz, rotY) {
      const geo = normalizeForMerge(unitBox);
      geo.scale(sx, sy, sz);
      geo.translate(lx, ly, lz);
      if (rotY !== 0) geo.rotateY(rotY);
      geo.translate(cx, 0, cz);
      applyWorldBoxProjectedUVs(geo, METERS_PER_TILE_64);
      pushToBucket(mat, geo);
    },

    pushTiltedBox(mat, lx, ly, lz, sx, sy, sz, rx, ry, rz, cx, cz, rotY) {
      const geo = normalizeForMerge(unitBox);
      geo.scale(sx, sy, sz);
      if (rx !== 0) geo.rotateX(rx);
      if (rz !== 0) geo.rotateZ(rz);
      if (ry !== 0) geo.rotateY(ry);
      geo.translate(lx, ly, lz);
      if (rotY !== 0) geo.rotateY(rotY);
      geo.translate(cx, 0, cz);
      applyWorldBoxProjectedUVs(geo, METERS_PER_TILE_64);
      pushToBucket(mat, geo);
    },

    pushCyl(mat, lx, ly, lz, radius, length, rx, rz, cx, cz, rotY) {
      const geo = normalizeForMerge(unitCylinder);
      applyCylinderWorldUVs(geo, radius, length, METERS_PER_TILE_64);
      geo.scale(radius * 2, length, radius * 2);
      if (rx !== 0) geo.rotateX(rx);
      if (rz !== 0) geo.rotateZ(rz);
      geo.translate(lx, ly, lz);
      if (rotY !== 0) geo.rotateY(rotY);
      geo.translate(cx, 0, cz);
      pushToBucket(mat, geo);
    },

    addGlb(block, glbId, opts) {
      const metrics = getCachedGlbMetrics(glbId);
      if (!metrics) return false;

      const w = block.width;
      const d = block.depth;
      const h = opts.fitHeight ?? block.visualHeight;
      const alongX = w >= d;
      const naturalAlongX = metrics.size.x >= metrics.size.z;
      const alignRotY = (alongX === naturalAlongX ? 0 : Math.PI * 0.5) + (opts.flip180 ? Math.PI : 0);

      const rotatedW = alongX === naturalAlongX ? metrics.size.x : metrics.size.z;
      const rotatedD = alongX === naturalAlongX ? metrics.size.z : metrics.size.x;

      let sx: number;
      let sy: number;
      let sz: number;
      if (opts.isVehicle) {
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
        const mat = resolveGlbPartMaterial(part.matName, opts.bodyMat, opts.darkMatOverride);
        pushToBucket(mat, geo);
      }
      return true;
    },
  };

  try {
    for (const block of covers) {
      const spec = resolveCoverArchetype(block);
      emitCoverArchetype(block, spec, mats, emitter, corpTheme);
    }

    const noShadowMats = new Set<THREE.Material>([
      mats.amberGlowMat,
      mats.crimsonGlowMat,
      mats.cyanGlowMat,
    ]);

    for (const [mat, geos] of buckets.entries()) {
      if (geos.length === 0) continue;
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (geos.length > 1) {
        for (const g of geos) g.dispose();
      }
      if (!merged) continue;
      ctx.tracker.trackGeo(merged);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !noShadowMats.has(mat);
      mesh.receiveShadow = true;
      ctx.group.add(mesh);
    }
  } finally {
    for (const metrics of glbMetricsCache.values()) {
      if (!metrics) continue;
      for (const part of metrics.parts) {
        part.geo.dispose();
      }
    }
    glbMetricsCache.clear();
  }
}
