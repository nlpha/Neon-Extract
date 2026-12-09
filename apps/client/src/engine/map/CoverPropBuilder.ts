import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapColliderBlock, MapDefinition } from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';
import { createCyberpunkWorldMaterial, type SharedShaderUniforms } from '../Shaders.js';
import {
  applyCylinderWorldUVs,
  applyWorldBoxProjectedUVs,
  extractGLBMetrics,
  hashBlockId,
  METERS_PER_TILE_64,
  normalizeForMerge,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';

export interface CoverPropBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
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
  pipeRough: THREE.CanvasTexture
): void {
  const covers = map.blocks.filter(
    (b) =>
      b.coverType === 'LOW_COVER' ||
      b.coverType === 'LOW_OBSTACLE' ||
      b.coverType === 'MID_COVER' ||
      b.coverType === 'DECOR_ONLY'
  );
  if (covers.length === 0) return;

  // Phase 4B organic city: render all cover props as pure clean matte gray-box demo blocks (art pass in Phase 5)
  if (map.layout) {
    const obstacleDemoMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x9aa4b2,
        roughness: 0.94,
        metalness: 0.05,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const lowDemoMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x7c8591,
        roughness: 0.92,
        metalness: 0.08,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const midDemoMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x56616e,
        roughness: 0.85,
        metalness: 0.18,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const vehicleDemoMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x3d4854,
        roughness: 0.78,
        metalness: 0.26,
        topSideContrast: true,
        contactAO: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );

    const obsMats: THREE.Matrix4[] = [];
    const lowMats: THREE.Matrix4[] = [];
    const midMats: THREE.Matrix4[] = [];
    const vehMats: THREE.Matrix4[] = [];
    const glbBucketsLayout = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const dummy = new THREE.Object3D();

    const tryPushLayoutGlb = (b: MapColliderBlock, fallbackMat: THREE.Material): boolean => {
      const metrics = extractGLBMetrics(ctx.assetLoader, b.meshId);
      if (!metrics) return false;
      const w = b.width;
      const d = b.depth;
      const h = b.visualHeight;
      const alongX = w >= d;
      const naturalAlongX = metrics.size.x >= metrics.size.z;
      const alignRotY = alongX === naturalAlongX ? 0 : Math.PI * 0.5;
      const rotatedW = alongX === naturalAlongX ? metrics.size.x : metrics.size.z;
      const rotatedD = alongX === naturalAlongX ? metrics.size.z : metrics.size.x;
      const sx = (w * 0.96) / Math.max(0.05, rotatedW);
      const sy = h / Math.max(0.05, metrics.size.y);
      const sz = (d * 0.96) / Math.max(0.05, rotatedD);

      const xform = new THREE.Matrix4()
        .makeTranslation(b.x, 0, b.z)
        .multiply(new THREE.Matrix4().makeRotationY(b.rotationY))
        .multiply(new THREE.Matrix4().makeScale(sx, sy, sz))
        .multiply(new THREE.Matrix4().makeRotationY(alignRotY))
        .multiply(
          new THREE.Matrix4().makeTranslation(-metrics.center.x, -metrics.minY, -metrics.center.z)
        );

      for (const part of metrics.parts) {
        const geo = part.geo.clone();
        geo.applyMatrix4(xform);
        applyWorldBoxProjectedUVs(geo, METERS_PER_TILE_64);
        let list = glbBucketsLayout.get(fallbackMat);
        if (!list) {
          list = [];
          glbBucketsLayout.set(fallbackMat, list);
        }
        list.push(geo);
      }
      return true;
    };

    for (const b of covers) {
      if (b.meshId === 'pit_void_barrier') continue; // Invisible collision rim around recessed pits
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

      // Phase 5 forward-compatible hook: if a GLB is registered for this meshId, render it directly.
      if (ctx.assetLoader?.hasLoaded(b.meshId) && tryPushLayoutGlb(b, targetMat)) {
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
      if (geos.length === 0) continue;
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (geos.length > 1) for (const g of geos) g.dispose();
      if (!merged) continue;
      ctx.tracker.trackGeo(merged);
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      ctx.group.add(m);
    }
    return;
  }

  const concreteCoverMat = ctx.tracker.trackMat(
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
  const crateMat = ctx.tracker.trackMat(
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
  const generatorMat = ctx.tracker.trackMat(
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
  const ballastMat = ctx.tracker.trackMat(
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
  const roadblockMat = ctx.tracker.trackMat(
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
  const vehicleDarkMat = ctx.tracker.trackMat(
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
  const vanBodyMat = ctx.tracker.trackMat(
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
  const gunmetalMat = ctx.tracker.trackMat(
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
  const windowMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x161d26,
      roughness: 0.28,
      metalness: 0.55,
      contactAO: true,
      fovDimFactor: 0.38,
      sharedUniforms,
    })
  );
  const tireMat = ctx.tracker.trackMat(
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
  const trimMat = ctx.tracker.trackMat(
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
  const skidMat = ctx.tracker.trackMat(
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
  const cautionMat = ctx.tracker.trackMat(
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
  const taillightMat = ctx.tracker.trackMat(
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
    const metrics = extractGLBMetrics(ctx.assetLoader, glbId);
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
      ctx.tracker.trackGeo(merged);
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = mat !== cautionMat && mat !== taillightMat;
      m.receiveShadow = true;
      ctx.group.add(m);
    }
  };

  flushBuckets(glbBuckets);
  flushBuckets(procBuckets);
}
