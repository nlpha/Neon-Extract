import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getBlockAABB,
  type AABB2D,
  type CorpTheme,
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
  applyCylinderWorldUVs,
  applyWorldBoxProjectedUVs,
  BUILDING_SHADE_PALETTE,
  extractGLBMetrics,
  getPoolMetersPerTile,
  hashBlockId,
  mapGlbMaterialToPool,
  normalizeForMerge,
  POOL_ACCENT_AMBER,
  POOL_ACCENT_CRIMSON,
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
import {
  CORP_HQ_ARCHETYPES,
  INDUSTRIAL_ARCHETYPES,
  POOL_ACCENT_AEGIS,
  POOL_ACCENT_VANGUARD,
  POOL_AEGIS_CONCRETE,
  POOL_BOARD_CONCRETE,
  POOL_BULKHEAD_ARMOR,
  POOL_CORRUGATED,
  POOL_HAZARD_CHEVRON,
  POOL_KUROGANE_STEEL,
  POOL_PRECAST_STAINED,
  POOL_VANGUARD_ARMOR,
  POOL_WINDOW_BAND,
  SKYSCRAPER_ARCHETYPES,
  getCorpAccentPoolForTheme,
  getCorpPrimaryPoolForTheme,
  getExtendedPoolMetersPerTile,
  isOpaqueBoxShadowPool,
  isShadedConcretePool,
  type BuildingPartBuilder,
  type CorpHqArchetype,
  type IndustrialArchetype,
  type Phase5BuildingTextures,
  type SkyscraperArchetype,
  type StencilAnchor,
} from './buildings/buildingTypes.js';
import { buildSkyscraperArchetype } from './buildings/skyscraperArchetypes.js';
import { buildIndustrialArchetype } from './buildings/industrialArchetypes.js';
import {
  buildCorpHqArchetype,
  buildWallOrBoundaryArchetype,
} from './buildings/corpHqArchetypes.js';

export type { Phase5BuildingTextures };

export interface BuildingMeshBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
  cutaway: OcclusionCutawaySystem;
}

const SKYSCRAPER_SET = new Set<string>(SKYSCRAPER_ARCHETYPES);
const INDUSTRIAL_SET = new Set<string>(INDUSTRIAL_ARCHETYPES);
const CORP_HQ_SET = new Set<string>(CORP_HQ_ARCHETYPES);

const LEGACY_ARCHETYPE_MAP: Readonly<Record<string, SkyscraperArchetype | IndustrialArchetype>> = {
  brutalist_tower_b: 'ziggurat_tower',
  brutalist_tower_a: 'buttressed_megatower',
  corp_block: 'foundry_hall',
  server_monolith: 'server_fin_tower',
  industrial_relay: 'armored_substation',
  neon_hub: 'armored_substation',
  cooling_silo: 'cooling_silo_battery',
  octa_bunker: 'octagonal_citadel',
  gantry_hall: 'cargo_warehouse',
};

export function pushRooftopGLB(
  assetLoader: AssetLoader | undefined,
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
  const metrics = extractGLBMetrics(assetLoader, glbId);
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
    const poolIdx = mapGlbMaterialToPool(part.matName, false);
    applyWorldBoxProjectedUVs(geo, getPoolMetersPerTile(poolIdx));
    parts.push({
      poolIdx,
      matrix: new THREE.Matrix4(),
      castShadow: false,
      customGeo: geo,
    });
  }
}

function selectSkyscraperArchetype(
  hVal: number,
  w: number,
  d: number,
  corpTheme: CorpTheme
): SkyscraperArchetype {
  const minDim = Math.min(w, d);
  const maxDim = Math.max(w, d);
  const aspect = maxDim / Math.max(0.1, minDim);
  const corpBias = corpTheme === 'KUROGANE' ? 0 : corpTheme === 'VANGUARD' ? 2 : 4;

  // Slab-like footprints favor blade/twin/server silhouettes
  if (aspect >= 1.55) {
    const slabPool: readonly SkyscraperArchetype[] = [
      'blade_monolith',
      'twin_core_tower',
      'server_fin_tower',
      'buttressed_megatower',
    ];
    return slabPool[(hVal + corpBias) % slabPool.length];
  }
  // Compact square towers get full variety including octagonal citadel & spire crown
  if (aspect <= 1.25 && minDim >= 8.5) {
    const compactPool: readonly SkyscraperArchetype[] = [
      'ziggurat_tower',
      'octagonal_citadel',
      'spire_crown_tower',
      'buttressed_megatower',
      'server_fin_tower',
      'blade_monolith',
      'twin_core_tower',
    ];
    return compactPool[(hVal + corpBias) % compactPool.length];
  }
  return SKYSCRAPER_ARCHETYPES[(hVal + corpBias) % SKYSCRAPER_ARCHETYPES.length];
}

function selectIndustrialArchetype(
  hVal: number,
  w: number,
  d: number,
  h: number,
  corpTheme: CorpTheme
): IndustrialArchetype {
  const minDim = Math.min(w, d);
  const maxDim = Math.max(w, d);
  const aspect = maxDim / Math.max(0.1, minDim);
  const corpBias = corpTheme === 'KUROGANE' ? 1 : corpTheme === 'VANGUARD' ? 3 : 5;

  if (aspect >= 1.6) {
    const widePool: readonly IndustrialArchetype[] = [
      'cargo_warehouse',
      'hab_slab',
      'foundry_hall',
      'cooling_silo_battery',
    ];
    return widePool[(hVal + corpBias) % widePool.length];
  }
  if (h <= 11.5) {
    const lowPool: readonly IndustrialArchetype[] = [
      'data_bunker',
      'armored_substation',
      'cargo_warehouse',
      'foundry_hall',
    ];
    return lowPool[(hVal + corpBias) % lowPool.length];
  }
  return INDUSTRIAL_ARCHETYPES[(hVal + corpBias) % INDUSTRIAL_ARCHETYPES.length];
}

function selectCorpHqArchetype(corpTheme: CorpTheme): CorpHqArchetype {
  if (corpTheme === 'VANGUARD') return 'hq_vanguard';
  if (corpTheme === 'AEGIS') return 'hq_aegis';
  return 'hq_kurogane';
}

function isWallOrBoundaryMeshId(arch: string, w: number, d: number): boolean {
  if (SKYSCRAPER_SET.has(arch) || INDUSTRIAL_SET.has(arch) || CORP_HQ_SET.has(arch)) {
    return false;
  }
  if (arch in LEGACY_ARCHETYPE_MAP || arch === 'demo_building' || arch === 'demo_hq') {
    return false;
  }
  return (
    arch.includes('wall') ||
    arch.includes('bulkhead') ||
    arch.includes('blockade') ||
    arch.includes('convoy') ||
    arch.includes('hauler') ||
    arch.includes('quarantine') ||
    arch.includes('rubble') ||
    arch.includes('collapse') ||
    arch.includes('barrier') ||
    arch.includes('pier') ||
    Math.min(w, d) < 3.6
  );
}

export function composeBuildingParts(
  assetLoader: AssetLoader | undefined,
  block: MapColliderBlock,
  shadeHex: number,
  isShowcase: boolean,
  corpTheme: CorpTheme = 'KUROGANE',
  stencilTexCount = 4,
  baseStencilCount = 4
): PartSpec[] {
  const parts: PartSpec[] = [];
  const w = block.width;
  const d = block.depth;
  const h = block.visualHeight;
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
    if (sx <= 0.01 || sy <= 0.01 || sz <= 0.01) return;
    dummy.position.set(lx, ly, lz);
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

  const pushRotBox = (
    poolIdx: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    useShade = false,
    castShadow?: boolean
  ): void => {
    if (sx <= 0.01 || sy <= 0.01 || sz <= 0.01) return;
    dummy.position.set(lx, ly, lz);
    dummy.rotation.set(rotX, rotY, rotZ);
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
    if (radius <= 0.01 || length <= 0.01) return;
    dummy.position.set(lx, ly, lz);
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
    dummy.position.set(lx, ly, lz);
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
    pushBox(POOL_ALLOY, 0, capY, -rd * 0.5 + parapetThick * 0.5, rw, capH, parapetThick);
    pushBox(POOL_ALLOY, 0, capY, rd * 0.5 - parapetThick * 0.5, rw, capH, parapetThick);
    pushBox(
      POOL_ALLOY,
      -rw * 0.5 + parapetThick * 0.5,
      capY,
      0,
      parapetThick,
      capH,
      Math.max(0.2, rd - parapetThick * 2 - 0.04)
    );
    pushBox(
      POOL_ALLOY,
      rw * 0.5 - parapetThick * 0.5,
      capY,
      0,
      parapetThick,
      capH,
      Math.max(0.2, rd - parapetThick * 2 - 0.04)
    );
    return deckY + 0.07;
  };

  const addCornerBeams = (
    bw: number,
    bd: number,
    beamH: number,
    beamSize = 0.48,
    poolIdx = POOL_ALLOY,
    baseY = 0
  ): void => {
    const ox = bw * 0.5 - beamSize * 0.5;
    const oz = bd * 0.5 - beamSize * 0.5;
    const bh = Math.max(0.2, beamH - 0.04);
    const by = baseY + bh * 0.5;
    pushBox(poolIdx, -ox, by, -oz, beamSize, bh, beamSize);
    pushBox(poolIdx, ox, by, -oz, beamSize, bh, beamSize);
    pushBox(poolIdx, -ox, by, oz, beamSize, bh, beamSize);
    pushBox(poolIdx, ox, by, oz, beamSize, bh, beamSize);
  };

  const addWindowSlitBands = (
    bw: number,
    bd: number,
    yStart: number,
    yEnd: number,
    floorPitch: number,
    bandH: number,
    poolIdx = POOL_WINDOW_BAND
  ): void => {
    if (yEnd - yStart < bandH * 1.2 || floorPitch <= 0.5) return;
    for (let y = yStart; y + bandH * 0.5 <= yEnd; y += floorPitch) {
      pushBox(poolIdx, 0, y, 0, bw, bandH, bd, false, false);
    }
  };

  const pushRooftop = (
    glbId: string,
    lx: number,
    ly: number,
    lz: number,
    targetW: number,
    targetH: number,
    targetD: number,
    rotY = 0
  ): void => {
    pushRooftopGLB(assetLoader, parts, glbId, lx, ly, lz, targetW, targetH, targetD, rotY);
  };

  const builder: BuildingPartBuilder = {
    w,
    d,
    h,
    hVal,
    corpTheme,
    shadeHex,
    parts,
    assetLoader,
    pushBox,
    pushRotBox,
    pushCyl,
    addParapetAndRoof,
    addCornerBeams,
    addWindowSlitBands,
    pushRooftop,
    getCorpAccentPool: () => getCorpAccentPoolForTheme(corpTheme),
    getCorpPrimaryPool: () => getCorpPrimaryPoolForTheme(corpTheme),
  };

  const isWallArchetype = isWallOrBoundaryMeshId(arch, w, d);
  let anchor: StencilAnchor;

  if (isWallArchetype) {
    anchor = buildWallOrBoundaryArchetype(arch, builder);
  } else if (CORP_HQ_SET.has(arch)) {
    anchor = buildCorpHqArchetype(arch as CorpHqArchetype, builder);
  } else if (arch === 'demo_hq') {
    anchor = buildCorpHqArchetype(selectCorpHqArchetype(corpTheme), builder);
  } else if (SKYSCRAPER_SET.has(arch)) {
    anchor = buildSkyscraperArchetype(arch as SkyscraperArchetype, builder);
  } else if (INDUSTRIAL_SET.has(arch)) {
    anchor = buildIndustrialArchetype(arch as IndustrialArchetype, builder);
  } else if (arch in LEGACY_ARCHETYPE_MAP) {
    const mapped = LEGACY_ARCHETYPE_MAP[arch];
    if (SKYSCRAPER_SET.has(mapped)) {
      anchor = buildSkyscraperArchetype(mapped as SkyscraperArchetype, builder);
    } else {
      anchor = buildIndustrialArchetype(mapped as IndustrialArchetype, builder);
    }
  } else if (h >= 26) {
    anchor = buildSkyscraperArchetype(selectSkyscraperArchetype(hVal, w, d, corpTheme), builder);
  } else {
    anchor = buildIndustrialArchetype(selectIndustrialArchetype(hVal, w, d, h, corpTheme), builder);
  }

  // Place varied asymmetric noir stencils on ~25% of larger organic buildings & Showcase landmarks
  const canPlaceStencil =
    stencilTexCount > 0 &&
    !isWallArchetype &&
    w >= 8 &&
    d >= 6 &&
    h >= 10 &&
    (hVal % 4 === 0 ||
      anchor.preferCorpStencil ||
      (isShowcase &&
        (block.id === 'sc_b_tower_a' ||
          block.id === 'sc_b_gantry' ||
          block.id === 'sc_b_hq' ||
          hVal % 3 === 0)));

  if (canPlaceStencil) {
    const extraCount = Math.max(0, stencilTexCount - baseStencilCount);
    let texIdx: number;
    if (anchor.preferCorpStencil && extraCount > 0) {
      const corpOffset = corpTheme === 'KUROGANE' ? 0 : corpTheme === 'VANGUARD' ? 1 : 2;
      texIdx = baseStencilCount + (corpOffset % extraCount);
    } else {
      texIdx = hVal % stencilTexCount;
    }
    const sideSign = (hVal & 1) === 0 ? 1 : -1;
    const lx = sideSign * Math.min(anchor.stencilSpanW * 0.24, Math.max(0.8, anchor.stencilSpanW * 0.5 - 1.9));
    const sw = Math.min(2.4, anchor.stencilSpanW * 0.32);
    const sh = sw * 0.5;
    pushStencil(lx, Math.max(1.2, anchor.stencilMaxY), anchor.stencilZ, sw, sh, 0, texIdx);
  }

  // Transform all local building parts into world space using Three.js +Y rotation
  const worldMat = new THREE.Matrix4()
    .makeTranslation(block.x, 0, block.z)
    .multiply(new THREE.Matrix4().makeRotationY(block.rotationY));
  for (const p of parts) {
    if (p.customGeo) {
      p.customGeo.applyMatrix4(worldMat);
    } else {
      p.matrix.premultiply(worldMat);
    }
  }

  return parts;
}

export function buildFullWallBuildings(
  ctx: BuildingMeshBuilderContext,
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
  wallDecalTextures: THREE.CanvasTexture[],
  phase5?: Phase5BuildingTextures
): void {
  const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
  if (fullWalls.length === 0) return;

  const allStencilTextures =
    phase5?.extraStencils && phase5.extraStencils.length > 0
      ? [...wallDecalTextures, ...phase5.extraStencils]
      : wallDecalTextures;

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
    } else if (poolIdx === POOL_BOARD_CONCRETE) {
      const pbr = phase5?.boardConcrete;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? shadeColor : shadeIdx >= 0 ? shadeColor : 0xd4dbe3,
        map: pbr?.map ?? concreteTex,
        bumpMap: pbr?.bump ?? concreteBump,
        bumpScale: 0.05,
        roughnessMap: pbr?.rough ?? concreteRough,
        roughness: 1.0,
        metalness: 0.1,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_PRECAST_STAINED) {
      const pbr = phase5?.precastStained;
      mat = createCyberpunkWorldMaterial({
        color: shadeColor,
        map: pbr?.map ?? boneTex,
        bumpMap: pbr?.bump ?? boneBump,
        bumpScale: 0.048,
        roughnessMap: pbr?.rough ?? boneRough,
        roughness: 1.0,
        metalness: 0.09,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_KUROGANE_STEEL) {
      const pbr = phase5?.kuroganeSteel;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? 0xffffff : 0xd8e4f0,
        map: pbr?.map ?? darkSteelTex,
        bumpMap: pbr?.bump ?? darkSteelBump,
        bumpScale: 0.042,
        roughnessMap: pbr?.rough ?? darkSteelRough,
        roughness: 1.0,
        metalness: 0.46,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.38,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_VANGUARD_ARMOR) {
      const pbr = phase5?.vanguardArmor;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? 0xffffff : 0xc9cfc4,
        map: pbr?.map ?? rustTex,
        bumpMap: pbr?.bump ?? rustBump,
        bumpScale: 0.05,
        roughnessMap: pbr?.rough ?? rustRough,
        roughness: 1.0,
        metalness: 0.34,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_AEGIS_CONCRETE) {
      const pbr = phase5?.aegisConcrete;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? 0xffffff : 0xe8e2d2,
        map: pbr?.map ?? boneTex,
        bumpMap: pbr?.bump ?? boneBump,
        bumpScale: 0.045,
        roughnessMap: pbr?.rough ?? boneRough,
        roughness: 1.0,
        metalness: 0.1,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_CORRUGATED) {
      const pbr = phase5?.corrugated;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? 0xffffff : 0xcfd6de,
        map: pbr?.map ?? alloyTex,
        bumpMap: pbr?.bump ?? alloyBump,
        bumpScale: 0.055,
        roughnessMap: pbr?.rough ?? alloyRough,
        roughness: 1.0,
        metalness: 0.32,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_WINDOW_BAND) {
      const pbr = phase5?.windowBand;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? 0xffffff : 0x203042,
        map: pbr?.map ?? darkSteelTex,
        bumpMap: pbr?.bump ?? darkSteelBump,
        bumpScale: 0.03,
        roughnessMap: pbr?.rough ?? darkSteelRough,
        roughness: pbr ? 0.65 : 0.32,
        metalness: 0.62,
        emissive: pbr?.emissive ? 0xffffff : 0x486e8a,
        emissiveMap: pbr?.emissive,
        emissiveIntensity: pbr?.emissive ? 0.65 : 0.22,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.4,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_BULKHEAD_ARMOR) {
      const pbr = phase5?.bulkheadArmor;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? 0xffffff : 0xbcc4cc,
        map: pbr?.map ?? darkSteelTex,
        bumpMap: pbr?.bump ?? darkSteelBump,
        bumpScale: 0.055,
        roughnessMap: pbr?.rough ?? darkSteelRough,
        roughness: 1.0,
        metalness: 0.44,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.37,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_HAZARD_CHEVRON) {
      const pbr = phase5?.hazardChevron;
      mat = createCyberpunkWorldMaterial({
        color: pbr ? 0xffffff : 0xd4a62a,
        map: pbr?.map ?? genTex,
        bumpMap: pbr?.bump ?? genBump,
        bumpScale: 0.04,
        roughnessMap: pbr?.rough ?? genRough,
        roughness: 1.0,
        metalness: 0.16,
        topSideContrast: true,
        contactAO: true,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.37,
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
    } else if (poolIdx === POOL_ACCENT_VANGUARD) {
      mat = createCyberpunkWorldMaterial({
        color: 0xf97316,
        emissive: 0xf97316,
        emissiveIntensity: 0.54,
        roughness: 0.42,
        metalness: 0.22,
        transparent,
        opacity: 1.0,
        depthWrite: !transparent,
        side: THREE.FrontSide,
        fovDimFactor: 0.42,
        sharedUniforms,
      });
    } else if (poolIdx === POOL_ACCENT_AEGIS) {
      mat = createCyberpunkWorldMaterial({
        color: 0xeab308,
        emissive: 0xeab308,
        emissiveIntensity: 0.52,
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
    return ctx.tracker.trackMat(mat);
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

  const depthPrepassMat = ctx.tracker.trackMat(
    new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      transparent: true,
    })
  );

  ctx.cutaway.sharedStencilMats = allStencilTextures.map((tex) =>
    ctx.tracker.trackMat(createNoirDecalMaterial(tex, sharedUniforms, { fovDimFactor: 0.36 }))
  );
  ctx.cutaway.makeGhostMat = (poolIdx, shadeIdx) => makePoolMaterial(poolIdx, shadeIdx, true);
  ctx.cutaway.makeGhostStencilMat = (texIdx: number) =>
    ctx.tracker.trackMat(
      createNoirDecalMaterial(
        allStencilTextures[texIdx % allStencilTextures.length],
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
  const corpTheme: CorpTheme = map.layout?.corpTheme ?? 'KUROGANE';

  for (const b of fullWalls) {
    const shadeIdx = hashBlockId(b.id) % BUILDING_SHADE_PALETTE.length;
    const shadeHex = BUILDING_SHADE_PALETTE[shadeIdx];
    const parts = composeBuildingParts(
      ctx.assetLoader,
      b,
      shadeHex,
      isShowcase,
      corpTheme,
      allStencilTextures.length,
      wallDecalTextures.length
    );
    for (const p of parts) {
      if (p.castShadow !== false) {
        if (p.customGeo) {
          shadowCustomGeos.push(p.customGeo.clone());
        } else if (p.poolIdx === POOL_CONCRETE_CYL || p.poolIdx === POOL_BONE_CYL) {
          shadowCylMatrices.push(p.matrix);
        } else if (p.poolIdx === POOL_OCTAGON || p.poolIdx === POOL_DARK_STEEL_OCT) {
          shadowOctMatrices.push(p.matrix);
        } else if (isOpaqueBoxShadowPool(p.poolIdx)) {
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

  if (shadowCustomGeos.length > 0) {
    const mergedCustomShadow =
      shadowCustomGeos.length === 1 ? shadowCustomGeos[0] : mergeGeometries(shadowCustomGeos, false);
    if (shadowCustomGeos.length > 1) {
      for (const g of shadowCustomGeos) g.dispose();
    }
    if (mergedCustomShadow) {
      ctx.tracker.trackGeo(mergedCustomShadow);
      const m = new THREE.Mesh(mergedCustomShadow, shadowProxyMat);
      m.castShadow = true;
      m.receiveShadow = false;
      ctx.group.add(m);
    }
  }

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
        const metersPerTile = getExtendedPoolMetersPerTile(matPoolIdx);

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

        const shadeIdx = isShadedConcretePool(matPoolIdx) ? wing.shadeIdx : -1;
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
    ctx.tracker.trackGeo(solidGeo);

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
        ctx.tracker.trackGeo(mergedStencil);
        const stencilMesh = new THREE.Mesh(
          mergedStencil,
          ctx.cutaway.sharedStencilMats[texIdx % ctx.cutaway.sharedStencilMats.length]
        );
        stencilMesh.castShadow = false;
        stencilMesh.receiveShadow = true;
        stencilMesh.renderOrder = 1;
        ctx.group.add(stencilMesh);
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
