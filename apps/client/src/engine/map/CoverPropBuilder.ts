import * as THREE from 'three';
import type { MapColliderBlock, MapDefinition } from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';
import { createCyberpunkWorldMaterial, type SharedShaderUniforms } from '../Shaders.js';
import type { MapTextureSet } from './MapTextureSet.js';
import {
  applyCylinderWorldUVs,
  applyWorldBoxProjectedUVs,
  extractGLBMetrics,
  mergeAndAdd,
  METERS_PER_TILE_64,
  normalizeForMerge,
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

type CoverTextureKey = Exclude<keyof MapTextureSet, 'wallDecals'>;

interface TexturedCoverMatSpec {
  texKey: CoverTextureKey;
  bumpScale: number;
  metalness: number;
  fovDimFactor?: number;
}

const TEXTURED_COVER_SPECS = {
  concreteCover: { texKey: 'lowCover', bumpScale: 0.04, metalness: 0.25 },
  crate: { texKey: 'crate', bumpScale: 0.045, metalness: 0.28 },
  generator: { texKey: 'gen', bumpScale: 0.04, metalness: 0.34 },
  ballast: { texKey: 'ballast', bumpScale: 0.045, metalness: 0.05 },
  roadblock: { texKey: 'roadblock', bumpScale: 0.04, metalness: 0.35 },
  vehicleDark: { texKey: 'vehicle', bumpScale: 0.04, metalness: 0.36 },
  vanBody: { texKey: 'bone', bumpScale: 0.035, metalness: 0.22 },
  gunmetal: { texKey: 'rust', bumpScale: 0.04, metalness: 0.32 },
  trim: { texKey: 'alloy', bumpScale: 0.035, metalness: 0.38, fovDimFactor: 0.37 },
  skid: { texKey: 'pipe', bumpScale: 0.04, metalness: 0.4, fovDimFactor: 0.37 },
} as const satisfies Record<string, TexturedCoverMatSpec>;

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
  unitBox: THREE.BoxGeometry,
  unitCylinder: THREE.CylinderGeometry,
  textures: MapTextureSet
): void {
  const covers = map.blocks.filter(
    (b) =>
      (b.floor ?? 0) === 0 &&
      (b.coverType === 'LOW_COVER' ||
        b.coverType === 'LOW_OBSTACLE' ||
        b.coverType === 'MID_COVER' ||
        b.coverType === 'DECOR_ONLY')
  );
  if (covers.length === 0) return;

  const makeMat = (
    opts: Omit<Parameters<typeof createCyberpunkWorldMaterial>[0], 'sharedUniforms'>
  ): THREE.MeshStandardMaterial => makeTrackedCoverPbrMat(ctx.tracker, sharedUniforms, opts);

  if (map.layout) {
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
    return;
  }

  const makeTexturedMat = (spec: TexturedCoverMatSpec): THREE.MeshStandardMaterial => {
    const pbr = textures[spec.texKey];
    return makeMat({
      color: 0xffffff,
      map: pbr.map,
      bumpMap: pbr.bump,
      bumpScale: spec.bumpScale,
      roughnessMap: pbr.rough,
      roughness: 1.0,
      metalness: spec.metalness,
      topSideContrast: true,
      contactAO: true,
      fovDimFactor: spec.fovDimFactor ?? 0.36,
    });
  };

  const concreteCoverMat = makeTexturedMat(TEXTURED_COVER_SPECS.concreteCover);
  const crateMat = makeTexturedMat(TEXTURED_COVER_SPECS.crate);
  const generatorMat = makeTexturedMat(TEXTURED_COVER_SPECS.generator);
  const ballastMat = makeTexturedMat(TEXTURED_COVER_SPECS.ballast);
  const roadblockMat = makeTexturedMat(TEXTURED_COVER_SPECS.roadblock);
  const vehicleDarkMat = makeTexturedMat(TEXTURED_COVER_SPECS.vehicleDark);
  const vanBodyMat = makeTexturedMat(TEXTURED_COVER_SPECS.vanBody);
  const gunmetalMat = makeTexturedMat(TEXTURED_COVER_SPECS.gunmetal);
  const trimMat = makeTexturedMat(TEXTURED_COVER_SPECS.trim);
  const skidMat = makeTexturedMat(TEXTURED_COVER_SPECS.skid);

  const windowMat = makeMat({
    color: 0x161d26,
    roughness: 0.28,
    metalness: 0.55,
    contactAO: true,
    fovDimFactor: 0.38,
  });
  const tireMat = makeMat({
    color: 0x1e2228,
    map: textures.ballast.rough,
    roughness: 0.92,
    metalness: 0.04,
    contactAO: true,
    fovDimFactor: 0.34,
  });
  const cautionMat = makeMat({
    color: 0xd98028,
    emissive: 0xff9633,
    emissiveIntensity: 0.42,
    roughness: 0.45,
    metalness: 0.2,
    fovDimFactor: 0.4,
  });
  const taillightMat = makeMat({
    color: 0xff2e4c,
    emissive: 0xff2e4c,
    emissiveIntensity: 0.54,
    roughness: 0.4,
    metalness: 0.2,
    fovDimFactor: 0.42,
  });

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
    const isVehicle =
      block.meshId === 'armored_sedan' ||
      block.meshId === 'corp_van' ||
      block.meshId === 'cargo_truck';
    return pushFittedGlbToBuckets(
      ctx.assetLoader,
      block,
      glbId,
      isVehicle,
      (matName) => resolveCoverGlbMat(matName, block.meshId),
      glbBuckets
    );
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
      mergeAndAdd(geos, mat, ctx.group, ctx.tracker, {
        castShadow: mat !== cautionMat && mat !== taillightMat,
        receiveShadow: true,
      });
    }
  };

  flushBuckets(glbBuckets);
  flushBuckets(procBuckets);
}
