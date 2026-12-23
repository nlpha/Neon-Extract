import * as THREE from 'three';
import type { MapColliderBlock, MapDefinition } from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';
import { createCyberpunkWorldMaterial, type SharedShaderUniforms } from '../Shaders.js';
import {
  applyWorldBoxProjectedUVs,
  extractGLBMetrics,
  mergeAndAdd,
  METERS_PER_TILE_64,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';

export interface CoverPropBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
}

function pushFittedGlbToBuckets(
  assetLoader: AssetLoader | undefined,
  block: MapColliderBlock,
  glbId: string,
  uniformScale: boolean,
  resolveMat: (matName: string) => THREE.Material,
  buckets: Map<THREE.Material, THREE.BufferGeometry[]>
): boolean {
  const metrics = extractGLBMetrics(assetLoader, glbId);
  if (!metrics) return false;

  const w = block.width;
  const d = block.depth;
  const h = block.visualHeight;
  const alongX = w >= d;
  const naturalAlongX = metrics.size.x >= metrics.size.z;
  const alignRotY = alongX === naturalAlongX ? 0 : Math.PI * 0.5;
  const rotatedW = alongX === naturalAlongX ? metrics.size.x : metrics.size.z;
  const rotatedD = alongX === naturalAlongX ? metrics.size.z : metrics.size.x;

  let sx = (w * 0.96) / Math.max(0.05, rotatedW);
  let sy = h / Math.max(0.05, metrics.size.y);
  let sz = (d * 0.96) / Math.max(0.05, rotatedD);
  if (uniformScale) {
    const uScale = Math.min(sx, sy, sz);
    sx = uScale;
    sy = uScale;
    sz = uScale;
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
    const mat = resolveMat(part.matName);
    let list = buckets.get(mat);
    if (!list) {
      list = [];
      buckets.set(mat, list);
    }
    list.push(geo);
  }
  return true;
}

function makeTrackedCoverPbrMat(
  tracker: MapResourceTracker,
  sharedUniforms: SharedShaderUniforms,
  opts: Omit<Parameters<typeof createCyberpunkWorldMaterial>[0], 'sharedUniforms'>
): THREE.MeshStandardMaterial {
  return tracker.trackMat(createCyberpunkWorldMaterial({ ...opts, sharedUniforms }));
}

export function buildCovers(
  ctx: CoverPropBuilderContext,
  map: MapDefinition,
  sharedUniforms: SharedShaderUniforms,
  unitBox: THREE.BoxGeometry
): void {
  const covers = map.blocks.filter(
    (b) =>
      (b.floor ?? 0) === 0 &&
      b.meshId !== 'enterable_stair_rail' &&
      b.meshId !== 'enterable_stair_underside' &&
      (b.coverType === 'LOW_COVER' ||
        b.coverType === 'LOW_OBSTACLE' ||
        b.coverType === 'MID_COVER' ||
        b.coverType === 'DECOR_ONLY')
  );
  if (covers.length === 0) return;

  const makeMat = (
    opts: Omit<Parameters<typeof createCyberpunkWorldMaterial>[0], 'sharedUniforms'>
  ): THREE.MeshStandardMaterial => makeTrackedCoverPbrMat(ctx.tracker, sharedUniforms, opts);

  const obstacleDemoMat = makeMat({
    color: 0x9aa4b2,
    roughness: 0.94,
    metalness: 0.05,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  });
  const lowDemoMat = makeMat({
    color: 0x7c8591,
    roughness: 0.92,
    metalness: 0.08,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  });
  const midDemoMat = makeMat({
    color: 0x56616e,
    roughness: 0.85,
    metalness: 0.18,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  });
  const vehicleDemoMat = makeMat({
    color: 0x3d4854,
    roughness: 0.78,
    metalness: 0.26,
    topSideContrast: true,
    contactAO: true,
    fovDimFactor: 0.36,
  });

  const obsMats: THREE.Matrix4[] = [];
  const lowMats: THREE.Matrix4[] = [];
  const midMats: THREE.Matrix4[] = [];
  const vehMats: THREE.Matrix4[] = [];
  const glbBucketsLayout = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const dummy = new THREE.Object3D();

  for (const b of covers) {
    if (b.meshId === 'pit_void_barrier') continue;
    const isVeh =
      b.meshId.includes('vehicle') ||
      b.meshId.includes('wreck') ||
      b.meshId.includes('freight') ||
      b.meshId.includes('van') ||
      b.meshId.includes('truck') ||
      b.meshId.includes('sedan') ||
      b.meshId.includes('hauler');
    const targetMat = isVeh
      ? vehicleDemoMat
      : b.coverType === 'LOW_OBSTACLE'
        ? obstacleDemoMat
        : b.coverType === 'LOW_COVER'
          ? lowDemoMat
          : midDemoMat;

    if (
      ctx.assetLoader?.hasLoaded(b.meshId) &&
      pushFittedGlbToBuckets(
        ctx.assetLoader,
        b,
        b.meshId,
        false,
        () => targetMat,
        glbBucketsLayout
      )
    ) {
      continue;
    }

    dummy.position.set(b.x, b.visualHeight * 0.5, b.z);
    dummy.rotation.set(0, b.rotationY, 0);
    dummy.scale.set(b.width, b.visualHeight, b.depth);
    dummy.updateMatrix();
    const mat = dummy.matrix.clone();
    if (isVeh) {
      vehMats.push(mat);
    } else if (b.coverType === 'LOW_OBSTACLE') {
      obsMats.push(mat);
    } else if (b.coverType === 'LOW_COVER') {
      lowMats.push(mat);
    } else {
      midMats.push(mat);
    }
  }

  const addInst = (matrices: THREE.Matrix4[], mat: THREE.Material): void => {
    if (matrices.length === 0) return;
    const inst = ctx.tracker.trackInst(new THREE.InstancedMesh(unitBox, mat, matrices.length));
    inst.castShadow = true;
    inst.receiveShadow = true;
    for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, matrices[i]);
    inst.instanceMatrix.needsUpdate = true;
    ctx.group.add(inst);
  };

  addInst(obsMats, obstacleDemoMat);
  addInst(lowMats, lowDemoMat);
  addInst(midMats, midDemoMat);
  addInst(vehMats, vehicleDemoMat);

  for (const [mat, geos] of glbBucketsLayout.entries()) {
    mergeAndAdd(geos, mat, ctx.group, ctx.tracker, { castShadow: true, receiveShadow: true });
  }
}
