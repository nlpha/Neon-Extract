import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getBlockAABB, type AABB2D, type MapDefinition } from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';
import {
  createChevronStripTexture,
  createCrosswalkTexture,
  createDrainGrateTexture,
  createExtractionPadTexture,
  createReservedPadTexture,
  createRoadDashTexture,
  createSec09StencilTexture,
  createVaultPadTexture,
} from '../ProceduralTextures.js';
import {
  createCyberpunkWorldMaterial,
  createNoirDecalMaterial,
  type SharedShaderUniforms,
} from '../Shaders.js';
import type { AtmosphereController } from './AtmosphereController.js';
import {
  applyCylinderWorldUVs,
  applyWorldBoxProjectedUVs,
  extractGLBMetrics,
  getReservedPadsForMap,
  isClearOfBlocks,
  isClearOfReservedPads,
  isClearOfZones,
  METERS_PER_TILE_128,
  METERS_PER_TILE_64,
  normalizeForMerge,
  SIDEWALK_HEIGHT_M,
  subtractIntervals,
  type ExtractVisual,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';
import type { OcclusionCutawaySystem } from './OcclusionCutawaySystem.js';

export interface StreetLayerBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
  blockAABBs: readonly AABB2D[];
  cutaway: OcclusionCutawaySystem;
  atmosphere: AtmosphereController;
  extractVisuals: ExtractVisual[];
}

export function buildGround(
  ctx: StreetLayerBuilderContext,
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

  const pitHoles: Array<{ x: number; z: number; r: number }> = [];
  if (map.layout?.cityUtilities) {
    for (const u of map.layout.cityUtilities) {
      if (u.pitRadius > 0.25) {
        pitHoles.push({ x: u.x, z: u.z, r: Math.max(0.5, u.pitRadius - 0.12) });
      } else if (u.kind === 'COOLING_BASIN' && u.radius > 1.0) {
        pitHoles.push({ x: u.x, z: u.z, r: Math.max(0.5, u.radius * 0.6) });
      }
    }
  }

  let groundGeo: THREE.BufferGeometry;
  if (pitHoles.length > 0) {
    const hwG = map.bounds.width * 0.5;
    const hdG = map.bounds.depth * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hwG, -hdG);
    shape.lineTo(hwG, -hdG);
    shape.lineTo(hwG, hdG);
    shape.lineTo(-hwG, hdG);
    shape.closePath();
    for (const h of pitHoles) {
      const hole = new THREE.Path();
      hole.absarc(h.x, h.z, h.r, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
    const shaped = new THREE.ShapeGeometry(shape, 20);
    shaped.rotateX(Math.PI / 2);
    const idx = shaped.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const b = idx.getX(i + 1);
        const c = idx.getX(i + 2);
        idx.setX(i + 1, c);
        idx.setX(i + 2, b);
      }
      idx.needsUpdate = true;
    }
    shaped.computeVertexNormals();
    const pos = shaped.getAttribute('position');
    const uv = new Float32Array(pos.count * 2);
    // Match PlaneGeometry UVs where texture.repeat is (repX, repZ), so normalized 0..1 across bounds
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) + hwG) / map.bounds.width;
      uv[i * 2 + 1] = (pos.getZ(i) + hdG) / map.bounds.depth;
    }
    shaped.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    groundGeo = ctx.tracker.trackGeo(shaped);
  } else {
    groundGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(map.bounds.width, map.bounds.depth));
    groundGeo.rotateX(-Math.PI / 2);
  }

  const groundMat = ctx.tracker.trackMat(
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
  ctx.group.add(ground);

  const hw = map.bounds.width * 0.5;
  const hd = map.bounds.depth * 0.5;
  const borderMat = ctx.tracker.trackMat(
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
    const wallGeo = ctx.tracker.trackGeo(new THREE.BoxGeometry(bw, 5, bd));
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

    const ghostMat = ctx.tracker.trackMat(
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

    ctx.group.add(shadowMesh, opaqueMesh, ghostMesh);
    ctx.cutaway.borderWallEntries.push({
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

export function buildSidewalkPlinths(
  ctx: StreetLayerBuilderContext,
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

  const sidewalkMat = ctx.tracker.trackMat(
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
  const curbMat = ctx.tracker.trackMat(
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
  const interiorFoundationMat = ctx.tracker.trackMat(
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
    if (!isClearOfReservedPads(map, minX, maxX, minZ, maxZ)) {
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
      ctx.tracker.trackGeo(mergedDeck);
      const m = new THREE.Mesh(mergedDeck, sidewalkMat);
      m.receiveShadow = true;
      m.castShadow = false;
      ctx.group.add(m);
    }
  }
  if (curbGeos.length > 0) {
    const mergedCurb = curbGeos.length === 1 ? curbGeos[0] : mergeGeometries(curbGeos, false);
    if (curbGeos.length > 1) for (const g of curbGeos) g.dispose();
    if (mergedCurb) {
      ctx.tracker.trackGeo(mergedCurb);
      const m = new THREE.Mesh(mergedCurb, curbMat);
      m.receiveShadow = true;
      m.castShadow = false;
      ctx.group.add(m);
    }
  }
  if (foundationGeos.length > 0) {
    const mergedFoundation =
      foundationGeos.length === 1 ? foundationGeos[0] : mergeGeometries(foundationGeos, false);
    if (foundationGeos.length > 1) for (const g of foundationGeos) g.dispose();
    if (mergedFoundation) {
      ctx.tracker.trackGeo(mergedFoundation);
      const m = new THREE.Mesh(mergedFoundation, interiorFoundationMat);
      m.receiveShadow = false;
      m.castShadow = false;
      ctx.group.add(m);
    }
  }
}

export function buildReservedPads(
  ctx: StreetLayerBuilderContext,map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
  const padTex = ctx.tracker.trackTex(createReservedPadTexture());
  const padMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(padTex, sharedUniforms, { fovDimFactor: 0.34 })
  );

  for (const pad of getReservedPadsForMap(map)) {
    const geo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(pad.w, pad.d));
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, padMat);
    m.position.set(pad.x, 0.012, pad.z);
    m.receiveShadow = true;
    ctx.group.add(m);
  }
}

export function buildStreetMarkings(
  ctx: StreetLayerBuilderContext,map: MapDefinition, sharedUniforms: SharedShaderUniforms): void {
  const dashTex = ctx.tracker.trackTex(createRoadDashTexture());
  const dashMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(dashTex, sharedUniforms, { fovDimFactor: 0.34 })
  );
  const dashGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(1.1, 2.4));
  dashGeo.rotateX(-Math.PI / 2);

  const crosswalkMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createCrosswalkTexture()), sharedUniforms, {
      fovDimFactor: 0.34,
    })
  );
  const crosswalkGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(4.4, 2.2));
  crosswalkGeo.rotateX(-Math.PI / 2);

  const grateMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createDrainGrateTexture()), sharedUniforms, {
      fovDimFactor: 0.34,
    })
  );
  const grateGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(1.2, 0.8));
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
    ctx.group.add(m);
  };

  if (map.id !== 'showcase_v1') {
    const hw = map.bounds.width * 0.5 - 6;
    const hd = map.bounds.depth * 0.5 - 6;

    for (const x of [-72, -48, -28, 0, 28, 48, 72]) {
      for (let z = -hd; z <= hd; z += 10) {
        if (isClearOfBlocks(ctx.blockAABBs, x, z, 1.5) && isClearOfZones(map, x, z, 4.8)) {
          addDecal(dashGeo, dashMat, x, z, 0);
        }
      }
    }

    for (const z of [-58, -36, 0, 36, 58]) {
      for (let x = -hw; x <= hw; x += 10) {
        if (isClearOfBlocks(ctx.blockAABBs, x, z, 1.5) && isClearOfZones(map, x, z, 4.8)) {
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
      if (isClearOfBlocks(ctx.blockAABBs, cx, cz, 2.4) && isClearOfZones(map, cx, cz, 4.5)) {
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
      if (isClearOfBlocks(ctx.blockAABBs, gx, gz, 1.2) && isClearOfZones(map, gx, gz, 4.0)) {
        addDecal(grateGeo, grateMat, gx, gz, rotY, 0.013);
      }
    }

    const secTex = ctx.tracker.trackTex(createSec09StencilTexture());
    const secMat = ctx.tracker.trackMat(
      createNoirDecalMaterial(secTex, sharedUniforms, { fovDimFactor: 0.34 })
    );
    const secGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(3.4, 1.7));
    secGeo.rotateX(-Math.PI / 2);

    const stencilSpots: Array<[number, number, number]> = [
      [0, -18, 0],
      [0, 18, Math.PI],
      [56, -61, 0],
      [-56, 61, Math.PI],
    ];
    for (const [sx, sz, rotY] of stencilSpots) {
      if (isClearOfBlocks(ctx.blockAABBs, sx, sz, 1.6)) {
        addDecal(secGeo, secMat, sx, sz, rotY);
      }
    }
  }

  const extractChevMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createChevronStripTexture('#ff9633')), sharedUniforms, {
      fovDimFactor: 0.36,
    })
  );
  const vaultChevMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createChevronStripTexture('#38bdf8')), sharedUniforms, {
      fovDimFactor: 0.36,
    })
  );
  const chevGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(3.8, 0.9));
  chevGeo.rotateX(-Math.PI / 2);

  for (const z of map.zones) {
    if (z.type === 'EXTRACTION_PAD') {
      if (isClearOfBlocks(ctx.blockAABBs, z.x, z.z - 5.2, 1.0)) {
        addDecal(chevGeo, extractChevMat, z.x, z.z - 5.2, 0);
      }
      if (isClearOfBlocks(ctx.blockAABBs, z.x, z.z + 5.2, 1.0)) {
        addDecal(chevGeo, extractChevMat, z.x, z.z + 5.2, Math.PI);
      }
    } else if (z.type === 'RD_VAULT') {
      if (isClearOfBlocks(ctx.blockAABBs, z.x, z.z - 3.8, 0.9)) {
        addDecal(chevGeo, vaultChevMat, z.x, z.z - 3.8, 0);
      }
      if (isClearOfBlocks(ctx.blockAABBs, z.x, z.z + 3.8, 0.9)) {
        addDecal(chevGeo, vaultChevMat, z.x, z.z + 3.8, Math.PI);
      }
    }
  }
}

export function buildZones(
  ctx: StreetLayerBuilderContext,
  map: MapDefinition,
  sharedUniforms: SharedShaderUniforms,
  unitBox: THREE.BoxGeometry,
  unitCylinder: THREE.CylinderGeometry,
  alloyTex: THREE.CanvasTexture,
  alloyBump: THREE.CanvasTexture,
  alloyRough: THREE.CanvasTexture
): void {
  const extractDeckMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createExtractionPadTexture()), sharedUniforms, {
      fovDimFactor: 0.38,
    })
  );
  const vaultDeckMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createVaultPadTexture()), sharedUniforms, {
      fovDimFactor: 0.38,
    })
  );
  const zoneSteelMat = ctx.tracker.trackMat(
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
  const vaultConsoleMat = ctx.tracker.trackMat(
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
  const extractBeaconHeadMat = ctx.tracker.trackMat(
    new THREE.MeshBasicMaterial({ color: 0xff9633 })
  );

  const poleGeo = ctx.tracker.trackGeo(normalizeForMerge(unitCylinder));
  applyCylinderWorldUVs(poleGeo, 0.09, 2.8, METERS_PER_TILE_64);
  poleGeo.scale(0.18, 2.8, 0.18);

  const postGeo = ctx.tracker.trackGeo(normalizeForMerge(unitBox));
  postGeo.scale(0.32, 2.9, 0.32);
  applyWorldBoxProjectedUVs(postGeo, METERS_PER_TILE_64);

  for (const z of map.zones) {
    const deckSize = z.radius * 2.15;
    const deckGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(deckSize, deckSize));
    deckGeo.rotateX(-Math.PI / 2);

    if (z.type === 'EXTRACTION_PAD') {
      const deckMesh = new THREE.Mesh(deckGeo, extractDeckMat);
      deckMesh.position.set(z.x, 0.025, z.z);
      deckMesh.receiveShadow = true;

      const ringGeo = ctx.tracker.trackGeo(new THREE.RingGeometry(0.45, 0.62, 8));
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = ctx.tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff9633,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.set(z.x, 0.045, z.z);

      const beaconGeo = ctx.tracker.trackGeo(new THREE.CylinderGeometry(0.22, 0.48, 24, 10, 1, true));
      const beaconMat = ctx.tracker.trackMat(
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

      ctx.group.add(deckMesh, ringMesh, beaconMesh);
      ctx.atmosphere.sodiumAnchors.push({ x: z.x, y: 5.8, z: z.z });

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
          ctx.group.add(pole, lamp);
        }
      }

      ctx.extractVisuals.push({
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
      ctx.group.add(deckMesh);
      ctx.atmosphere.vaultAnchors.push({ x: z.x, y: 4.5, z: z.z });

      const offX = z.radius - 0.1;
      for (const sx of [-1, 1]) {
        const px = z.x + sx * offX;
        const post = new THREE.Mesh(postGeo, zoneSteelMat);
        post.position.set(px, 1.45, z.z);
        post.castShadow = true;
        const screen = new THREE.Mesh(unitBox, vaultConsoleMat);
        screen.position.set(px, 1.25, z.z + 0.18);
        screen.scale.set(0.24, 0.36, 0.08);
        ctx.group.add(post, screen);
      }
      const beamW = offX * 2 + 0.32;
      const beamGeo = ctx.tracker.trackGeo(normalizeForMerge(unitBox));
      beamGeo.scale(beamW, 0.26, 0.32);
      applyWorldBoxProjectedUVs(beamGeo, METERS_PER_TILE_64);
      const beam = new THREE.Mesh(beamGeo, zoneSteelMat);
      beam.position.set(z.x, 2.95, z.z);
      beam.castShadow = true;
      ctx.group.add(beam);
    }
  }
}

export function buildStreetFurnitureAndLights(
  ctx: StreetLayerBuilderContext,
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
  const poleMat = ctx.tracker.trackMat(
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
  const bollardBodyMat = ctx.tracker.trackMat(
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
  const lampLensMat = ctx.tracker.trackMat(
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
    if (isClearOfBlocks(ctx.blockAABBs, lx, lz, 0.7) && isClearOfZones(map, lx, lz, 3.6)) {
      validLamps.push([lx, lz, rotY]);
      ctx.atmosphere.sodiumAnchors.push({ x: lx, y: 5.8, z: lz });
    }
  }

  if (validLamps.length > 0) {
    const lampMetrics = extractGLBMetrics(ctx.assetLoader, 'streetlamp');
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
        ctx.tracker.trackGeo(merged);
        const inst = ctx.tracker.trackInst(new THREE.InstancedMesh(merged, mat, validLamps.length));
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
        ctx.group.add(inst);
      };
      addLampInst(poleGeos, poleMat, true);
      addLampInst(lensGeos, lampLensMat, false);
    } else {
      const mastGeo = ctx.tracker.trackGeo(normalizeForMerge(unitCylinder));
      applyCylinderWorldUVs(mastGeo, 0.11, 6.0, METERS_PER_TILE_64);
      mastGeo.scale(0.22, 6.0, 0.22);
      const armGeo = ctx.tracker.trackGeo(normalizeForMerge(unitBox));
      armGeo.scale(1.2, 0.16, 0.24);
      applyWorldBoxProjectedUVs(armGeo, METERS_PER_TILE_64);

      const mastInst = ctx.tracker.trackInst(
        new THREE.InstancedMesh(mastGeo, poleMat, validLamps.length)
      );
      const armInst = ctx.tracker.trackInst(new THREE.InstancedMesh(armGeo, poleMat, validLamps.length));
      const lensInst = ctx.tracker.trackInst(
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
      ctx.group.add(mastInst, armInst, lensInst);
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
    ([bx, bz]) => isClearOfBlocks(ctx.blockAABBs, bx, bz, 0.4) && isClearOfZones(map, bx, bz, 1.2)
  );
  if (validBollards.length > 0) {
    const bBodyGeo = ctx.tracker.trackGeo(normalizeForMerge(unitCylinder));
    applyCylinderWorldUVs(bBodyGeo, 0.13, 0.8, METERS_PER_TILE_64);
    bBodyGeo.scale(0.26, 0.8, 0.26);

    const bCapGeo = ctx.tracker.trackGeo(normalizeForMerge(unitCylinder));
    applyCylinderWorldUVs(bCapGeo, 0.14, 0.08, METERS_PER_TILE_64);
    bCapGeo.scale(0.28, 0.08, 0.28);

    const bBodyInst = ctx.tracker.trackInst(
      new THREE.InstancedMesh(bBodyGeo, bollardBodyMat, validBollards.length)
    );
    const bCapInst = ctx.tracker.trackInst(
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
    ctx.group.add(bBodyInst, bCapInst);
  }

  const sodiumPoolSize = Math.min(5, ctx.atmosphere.sodiumAnchors.length);
  for (let i = 0; i < sodiumPoolSize; i++) {
    const l = new THREE.PointLight(0xff9633, 28, 28, 1.15);
    ctx.group.add(l);
    ctx.atmosphere.sodiumLightPool.push(l);
  }
  const vaultPoolSize = Math.min(2, ctx.atmosphere.vaultAnchors.length);
  for (let i = 0; i < vaultPoolSize; i++) {
    const l = new THREE.PointLight(0x38bdf8, 22, 22, 1.15);
    ctx.group.add(l);
    ctx.atmosphere.vaultLightPool.push(l);
  }
}
