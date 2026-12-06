import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { distancePointToSegment, type CorpTheme, type MapDefinition } from '@neon-extract/shared';
import { createCyberpunkWorldMaterial, type SharedShaderUniforms } from '../Shaders.js';
import type { AtmosphereController } from './AtmosphereController.js';
import {
  applyWorldBoxProjectedUVs,
  METERS_PER_TILE_128,
  METERS_PER_TILE_64,
  normalizeForMerge,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';

export interface OrganicLayoutBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  atmosphere: AtmosphereController;
}

export interface Phase5PBRTextureSet {
  map: THREE.Texture;
  bumpMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
}

export interface Phase5LayoutTextures {
  highwayAsphalt?: Phase5PBRTextureSet;
  boulevardAsphalt?: Phase5PBRTextureSet;
  localAsphalt?: Phase5PBRTextureSet;
  alleyPaver?: Phase5PBRTextureSet;
  sidewalkSlab?: Phase5PBRTextureSet;
  plazaPaving?: Phase5PBRTextureSet;
  railBallast?: Phase5PBRTextureSet;
  hazardChevron?: Phase5PBRTextureSet;
  louverVent?: Phase5PBRTextureSet;
  darkSteel?: Phase5PBRTextureSet;
  concrete?: Phase5PBRTextureSet;
}

interface ResolvedPBR {
  map: THREE.Texture;
  bumpMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
  hasCustom: boolean;
}

function resolvePBR(
  set: Phase5PBRTextureSet | undefined,
  fallbackMap: THREE.Texture,
  fallbackBump: THREE.Texture,
  fallbackRough: THREE.Texture
): ResolvedPBR {
  if (set) {
    return {
      map: set.map,
      bumpMap: set.bumpMap,
      roughnessMap: set.roughnessMap,
      emissiveMap: set.emissiveMap,
      hasCustom: true,
    };
  }
  return {
    map: fallbackMap,
    bumpMap: fallbackBump,
    roughnessMap: fallbackRough,
    hasCustom: false,
  };
}

const CORP_TINT: Record<CorpTheme, number> = {
  KUROGANE: 0x38bdf8,
  VANGUARD: 0xf97316,
  AEGIS: 0xeab308,
};

function applyPlanarWorldUVs(geo: THREE.BufferGeometry, tileMeters: number): void {
  const pos = geo.getAttribute('position');
  if (!pos) return;
  const uv = new Float32Array(pos.count * 2);
  const inv = 1 / tileMeters;
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) * inv;
    uv[i * 2 + 1] = pos.getZ(i) * inv;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function createFlatPolygonGeo(
  points: ReadonlyArray<{ x: number; z: number }>,
  y: number,
  tileMeters: number,
  hole?: { x: number; z: number; radius: number }
): THREE.BufferGeometry | null {
  if (points.length < 3) return null;
  const shape = new THREE.Shape();
  // Shape lives in XY; rotating by +PI/2 around X maps (x, y, 0) -> (x, 0, y)
  shape.moveTo(points[0].x, points[0].z);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i].x, points[i].z);
  }
  shape.closePath();

  if (hole && hole.radius > 0.2) {
    const holePath = new THREE.Path();
    holePath.absarc(hole.x, hole.z, hole.radius, 0, Math.PI * 2, true);
    shape.holes.push(holePath);
  }

  const geo = new THREE.ShapeGeometry(shape, 18);
  geo.rotateX(Math.PI / 2);
  // Flip winding so normal points +Y after +PI/2 rotation
  const idx = geo.getIndex();
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      const c = idx.getX(i + 2);
      idx.setX(i + 1, c);
      idx.setX(i + 2, b);
    }
    idx.needsUpdate = true;
  }
  geo.translate(0, y, 0);
  geo.computeVertexNormals();
  applyPlanarWorldUVs(geo, tileMeters);
  return normalizeForMerge(geo);
}

function makeSegmentRibbonGeo(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  y: number,
  tileMeters: number
): THREE.BufferGeometry | null {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.1) return null;
  const cx = (ax + bx) * 0.5;
  const cz = (az + bz) * 0.5;
  const rotY = Math.atan2(-dz, dx);

  const geo = new THREE.PlaneGeometry(len, width);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(rotY);
  geo.translate(cx, y, cz);
  applyPlanarWorldUVs(geo, tileMeters);
  return normalizeForMerge(geo);
}

function makeFlatPlaneGeo(
  lengthX: number,
  widthZ: number,
  cx: number,
  y: number,
  cz: number,
  rotY: number,
  tileMeters?: number
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(lengthX, widthZ);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(rotY);
  geo.translate(cx, y, cz);
  if (tileMeters !== undefined) {
    applyPlanarWorldUVs(geo, tileMeters);
  }
  return normalizeForMerge(geo);
}

function makeBoxGeo(
  sx: number,
  sy: number,
  sz: number,
  cx: number,
  cy: number,
  cz: number,
  rotY: number,
  tileMeters = METERS_PER_TILE_64
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  if (rotY !== 0) geo.rotateY(rotY);
  geo.translate(cx, cy, cz);
  applyWorldBoxProjectedUVs(geo, tileMeters);
  return normalizeForMerge(geo);
}

function makeExtrudedRingGeo(
  innerR: number,
  outerR: number,
  height: number,
  segments: number,
  cx: number,
  bottomY: number,
  cz: number,
  tileMeters = METERS_PER_TILE_64
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, Math.max(0.1, innerR), 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: segments,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(cx, bottomY, cz);
  applyWorldBoxProjectedUVs(geo, tileMeters);
  return normalizeForMerge(geo);
}

function appendPolygonCurbGeos(
  points: ReadonlyArray<{ x: number; z: number }>,
  height: number,
  rimWidth: number,
  out: THREE.BufferGeometry[]
): void {
  const n = points.length;
  if (n < 3) return;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) continue;
    const rotY = Math.atan2(-dz, dx);
    const curb = new THREE.BoxGeometry(len + rimWidth * 0.5, height, rimWidth);
    curb.rotateY(rotY);
    curb.translate((a.x + b.x) * 0.5, height * 0.5, (a.z + b.z) * 0.5);
    applyWorldBoxProjectedUVs(curb, METERS_PER_TILE_64);
    out.push(normalizeForMerge(curb));
  }
}

function mergeAndAdd(
  ctx: OrganicLayoutBuilderContext,
  geos: THREE.BufferGeometry[],
  mat: THREE.Material,
  receiveShadow = true,
  castShadow = false,
  renderOrder = 0
): void {
  if (geos.length === 0) return;
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (geos.length > 1) {
    for (const g of geos) g.dispose();
  }
  if (!merged) return;
  ctx.tracker.trackGeo(merged);
  const mesh = new THREE.Mesh(merged, mat);
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = castShadow;
  if (renderOrder !== 0) {
    mesh.renderOrder = renderOrder;
  }
  ctx.group.add(mesh);
}

function hashCoord(x: number, z: number): number {
  const xi = Math.round(x * 10);
  const zi = Math.round(z * 10);
  let h = (xi * 374761393 + zi * 668265263) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

/**
 * Phase 5 Dark Brutalist Cyberpunk 3D layer for organic layout features:
 * - 4-Tier Road Hierarchy (Highways + Evac Checkpoint Gantry, Boulevards + Medians, Collectors/Local Streets + Manholes/Drains, Pedestrian Alleys + Trench Grates/Bollards)
 * - Freight Rail with sloped ballast shoulders, distinct weathered crossties & gleaming steel rails, ribbed grade-crossing decks & signal masts
 * - Civic Plazas with corp inlay borders, stepped plinth rings, recessed light accents & central kiosk base; Compound gate/breach thresholds
 * - CITY_UTILITIES with genuine recessed y < 0 3D pit shafts, structural ribs, pitched turbine fans, glowing incinerator pits & cooling basins
 * - Overhead Infrastructure (y > 4m, castShadow): brutalist truss skybridges, twin flanged conduit pipes & elevated power-truss monorail guideways
 */
export function buildOrganicLayoutLayer(
  ctx: OrganicLayoutBuilderContext,
  map: MapDefinition,
  sharedUniforms: SharedShaderUniforms,
  sidewalkTex: THREE.CanvasTexture,
  sidewalkBump: THREE.CanvasTexture,
  sidewalkRough: THREE.CanvasTexture,
  alloyTex: THREE.CanvasTexture,
  alloyBump: THREE.CanvasTexture,
  alloyRough: THREE.CanvasTexture,
  pipeTex: THREE.CanvasTexture,
  pipeBump: THREE.CanvasTexture,
  pipeRough: THREE.CanvasTexture,
  phase5?: Phase5LayoutTextures
): void {
  const layout = map.layout;
  if (!layout) return;

  const corpTint = CORP_TINT[layout.corpTheme];

  // Resolve Phase 5 PBR texture sets with clean fallbacks
  const pbrHighway = resolvePBR(phase5?.highwayAsphalt, sidewalkTex, sidewalkBump, sidewalkRough);
  const pbrBoulevard = resolvePBR(phase5?.boulevardAsphalt, sidewalkTex, sidewalkBump, sidewalkRough);
  const pbrLocal = resolvePBR(phase5?.localAsphalt, sidewalkTex, sidewalkBump, sidewalkRough);
  const pbrAlley = resolvePBR(phase5?.alleyPaver, sidewalkTex, sidewalkBump, sidewalkRough);
  const pbrSidewalk = resolvePBR(phase5?.sidewalkSlab, sidewalkTex, sidewalkBump, sidewalkRough);
  const pbrPlaza = resolvePBR(phase5?.plazaPaving, sidewalkTex, sidewalkBump, sidewalkRough);
  const pbrBallast = resolvePBR(phase5?.railBallast, sidewalkTex, sidewalkBump, sidewalkRough);
  const pbrHazard = resolvePBR(phase5?.hazardChevron, alloyTex, alloyBump, alloyRough);
  const pbrLouver = resolvePBR(phase5?.louverVent, alloyTex, alloyBump, alloyRough);
  const pbrDarkSteel = resolvePBR(phase5?.darkSteel, alloyTex, alloyBump, alloyRough);
  const pbrConcrete = resolvePBR(phase5?.concrete, sidewalkTex, sidewalkBump, sidewalkRough);

  // Shared core materials
  const streetPlinthMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: pbrSidewalk.hasCustom ? 0xe0e5ec : 0xd4dbe4,
      map: pbrSidewalk.map,
      bumpMap: pbrSidewalk.bumpMap,
      bumpScale: 0.038,
      roughnessMap: pbrSidewalk.roughnessMap,
      roughness: 1.0,
      metalness: 0.05,
      groundVariation: true,
      fovDimFactor: 0.35,
      sharedUniforms,
    })
  );
  const compoundPlinthMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: pbrConcrete.hasCustom ? 0xb5bfcc : 0x9aa6b5,
      map: pbrConcrete.map,
      bumpMap: pbrConcrete.bumpMap,
      bumpScale: 0.042,
      roughnessMap: pbrConcrete.roughnessMap,
      roughness: 0.95,
      metalness: 0.12,
      groundVariation: true,
      fovDimFactor: 0.35,
      sharedUniforms,
    })
  );
  const darkSteelMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: pbrDarkSteel.hasCustom ? 0xcfd6e0 : 0x525d6c,
      map: pbrDarkSteel.map,
      bumpMap: pbrDarkSteel.bumpMap,
      bumpScale: 0.036,
      roughnessMap: pbrDarkSteel.roughnessMap,
      roughness: 0.62,
      metalness: 0.62,
      fovDimFactor: 0.38,
      sharedUniforms,
    })
  );
  const weatheredConcreteMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: pbrConcrete.hasCustom ? 0xaab4c2 : 0x7b8796,
      map: pbrConcrete.map,
      bumpMap: pbrConcrete.bumpMap,
      bumpScale: 0.04,
      roughnessMap: pbrConcrete.roughnessMap,
      roughness: 0.9,
      metalness: 0.1,
      fovDimFactor: 0.36,
      sharedUniforms,
    })
  );
  const hazardChevronMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: pbrHazard.hasCustom ? 0xf5f5f5 : 0xe0a12b,
      map: pbrHazard.hasCustom ? pbrHazard.map : undefined,
      bumpMap: pbrHazard.hasCustom ? pbrHazard.bumpMap : undefined,
      bumpScale: 0.028,
      roughnessMap: pbrHazard.hasCustom ? pbrHazard.roughnessMap : undefined,
      emissive: 0x593a06,
      emissiveIntensity: pbrHazard.hasCustom ? 0.12 : 0.24,
      roughness: 0.78,
      metalness: 0.12,
      fovDimFactor: 0.4,
      sharedUniforms,
    })
  );
  const corpAccentMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: corpTint,
      emissive: corpTint,
      emissiveIntensity: 0.48,
      roughness: 0.45,
      metalness: 0.2,
      fovDimFactor: 0.45,
      sharedUniforms,
    })
  );
  const amberBeaconMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.85,
      roughness: 0.35,
      metalness: 0.15,
      fovDimFactor: 0.55,
      sharedUniforms,
    })
  );
  const redSignalMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.9,
      roughness: 0.35,
      metalness: 0.15,
      fovDimFactor: 0.55,
      sharedUniforms,
    })
  );
  const darkIronGrateMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x2d3540,
      map: pbrDarkSteel.map,
      bumpMap: pbrDarkSteel.bumpMap,
      bumpScale: 0.045,
      roughnessMap: pbrDarkSteel.roughnessMap,
      roughness: 0.55,
      metalness: 0.72,
      fovDimFactor: 0.36,
      sharedUniforms,
    })
  );

  // ============================================================================
  // 1. CITY BLOCK SIDEWALKS, COMPOUND PLINTHS, GATE/BREACH THRESHOLDS & PLAZAS
  // ============================================================================
  const streetGeos: THREE.BufferGeometry[] = [];
  const compoundGeos: THREE.BufferGeometry[] = [];
  const curbWallGeos: THREE.BufferGeometry[] = [];
  const gateMetalPlateGeos: THREE.BufferGeometry[] = [];
  const gateHazardGeos: THREE.BufferGeometry[] = [];
  const gateAccentGeos: THREE.BufferGeometry[] = [];
  const breachScorchGeos: THREE.BufferGeometry[] = [];
  const breachRubbleGeos: THREE.BufferGeometry[] = [];

  for (const cb of layout.cityBlocks) {
    const plinthY = cb.archetype === 'COMPOUND' ? 0.105 : 0.095;
    const geo = createFlatPolygonGeo(cb.polygon, plinthY, METERS_PER_TILE_128);
    if (geo) {
      if (cb.archetype === 'COMPOUND') compoundGeos.push(geo);
      else streetGeos.push(geo);
      appendPolygonCurbGeos(cb.polygon, plinthY + 0.008, 0.28, curbWallGeos);
    }

    for (const g of cb.gates ?? []) {
      const rotY = Math.atan2(-g.normalX, g.normalZ);
      const ux = Math.cos(rotY);
      const uz = -Math.sin(rotY);
      const nx = -uz;
      const nz = ux;

      if (g.kind === 'BREACH') {
        // Charred blast-scorch apron across breach threshold
        breachScorchGeos.push(makeFlatPlaneGeo(g.width + 1.2, 2.8, g.x, 0.115, g.z, rotY, METERS_PER_TILE_64));
        // Charred angular rubble chunks clustered along the outer edges of the breach mouth
        for (const side of [-1, 1]) {
          for (let r = 0; r < 3; r++) {
            const seed = hashCoord(g.x + side * (r + 1) * 1.7, g.z + r * 2.3);
            const lat = side * (g.width * 0.44 + 0.25 + seed * 0.65);
            const fwd = (r - 1) * 0.72 + (seed - 0.5) * 0.35;
            const bw = 0.42 + seed * 0.45;
            const bh = 0.1 + seed * 0.14;
            const bd = 0.38 + (1 - seed) * 0.42;
            breachRubbleGeos.push(
              makeBoxGeo(
                bw,
                bh,
                bd,
                g.x + ux * lat + nx * fwd,
                0.105 + bh * 0.5,
                g.z + uz * lat + nz * fwd,
                rotY + seed * 1.8,
                METERS_PER_TILE_64
              )
            );
          }
        }
      } else {
        // Heavy metal gate threshold plate + flanking hazard chevron strips + corp guide lights
        gateMetalPlateGeos.push(
          makeBoxGeo(g.width + 0.4, 0.024, 2.1, g.x, 0.115, g.z, rotY, METERS_PER_TILE_64)
        );
        for (const side of [-1, 1]) {
          gateHazardGeos.push(
            makeFlatPlaneGeo(
              g.width + 0.2,
              0.46,
              g.x + nx * side * 1.28,
              0.119,
              g.z + nz * side * 1.28,
              rotY,
              METERS_PER_TILE_64
            )
          );
          // Recessed corp-tinted entry guide bars at gate posts
          gateAccentGeos.push(
            makeFlatPlaneGeo(
              0.24,
              1.6,
              g.x + ux * side * (g.width * 0.5 + 0.18),
              0.121,
              g.z + uz * side * (g.width * 0.5 + 0.18),
              rotY
            )
          );
        }
      }
    }
  }

  mergeAndAdd(ctx, streetGeos, streetPlinthMat, true, false);
  mergeAndAdd(ctx, compoundGeos, compoundPlinthMat, true, false);
  mergeAndAdd(ctx, curbWallGeos, weatheredConcreteMat, true, false);
  mergeAndAdd(ctx, gateMetalPlateGeos, darkSteelMat, true, false);
  mergeAndAdd(ctx, gateHazardGeos, hazardChevronMat, true, false);
  mergeAndAdd(ctx, gateAccentGeos, corpAccentMat, false, false);

  if (breachScorchGeos.length > 0) {
    const scorchMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x26211e,
        emissive: 0x431407,
        emissiveIntensity: 0.16,
        roughness: 0.96,
        metalness: 0.08,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, breachScorchGeos, scorchMat, true, false);
  }
  if (breachRubbleGeos.length > 0) {
    const rubbleMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x3b3633,
        map: pbrConcrete.map,
        bumpMap: pbrConcrete.bumpMap,
        bumpScale: 0.05,
        roughnessMap: pbrConcrete.roughnessMap,
        roughness: 0.95,
        metalness: 0.08,
        fovDimFactor: 0.35,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, breachRubbleGeos, rubbleMat, true, true);
  }

  // 1b. Open Civic Plazas (paving, geometric corp inlay borders, tiered stepped plinth rings, drainage/light accents & central kiosk base)
  const plazaApronGeos: THREE.BufferGeometry[] = [];
  const plazaStepGeos: THREE.BufferGeometry[] = [];
  const plazaCorpInlayGeos: THREE.BufferGeometry[] = [];
  const plazaDrainGeos: THREE.BufferGeometry[] = [];

  for (const plaza of layout.plazas ?? []) {
    const geo = createFlatPolygonGeo(plaza.polygon, 0.105, METERS_PER_TILE_128);
    if (geo) plazaApronGeos.push(geo);

    const outerR = Math.max(5.5, Math.min(11.5, plaza.radius * 0.56));
    const innerR = Math.max(3.2, outerR * 0.58);

    // Outer geometric corp-tinted octagonal inlay border
    const outerInlay = new THREE.RingGeometry(outerR - 0.32, outerR, 8);
    outerInlay.rotateX(-Math.PI / 2);
    outerInlay.translate(plaza.x, 0.11, plaza.z);
    plazaCorpInlayGeos.push(normalizeForMerge(outerInlay));

    // Tiered stepped plinth rings (2 low architectural steps around center)
    plazaStepGeos.push(
      makeExtrudedRingGeo(innerR - 0.85, innerR + 0.55, 0.065, 8, plaza.x, 0.105, plaza.z, METERS_PER_TILE_64)
    );
    plazaStepGeos.push(
      makeExtrudedRingGeo(innerR - 1.35, innerR - 0.15, 0.12, 8, plaza.x, 0.105, plaza.z, METERS_PER_TILE_64)
    );

    // Central low architectural monument / kiosk plinth base (visual-only low base)
    const baseR = Math.max(1.4, Math.min(2.2, innerR * 0.48));
    const kioskBase = new THREE.CylinderGeometry(baseR * 0.86, baseR, 0.22, 8);
    kioskBase.translate(plaza.x, 0.215, plaza.z);
    applyWorldBoxProjectedUVs(kioskBase, METERS_PER_TILE_64);
    plazaStepGeos.push(normalizeForMerge(kioskBase));

    const kioskInlay = new THREE.RingGeometry(baseR * 0.55, baseR * 0.78, 8);
    kioskInlay.rotateX(-Math.PI / 2);
    kioskInlay.translate(plaza.x, 0.33, plaza.z);
    plazaCorpInlayGeos.push(normalizeForMerge(kioskInlay));

    // Radial recessed lighting accents & perimeter drainage grate strips
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const spanLen = Math.max(1.4, outerR - innerR - 0.9);
      const midR = (outerR + innerR) * 0.5;
      plazaCorpInlayGeos.push(
        makeFlatPlaneGeo(spanLen, 0.18, plaza.x + cos * midR, 0.111, plaza.z + sin * midR, -ang)
      );
      const drainAng = (k / 4) * Math.PI * 2;
      plazaDrainGeos.push(
        makeFlatPlaneGeo(
          outerR * 0.65,
          0.32,
          plaza.x + Math.cos(drainAng) * (outerR + 0.65),
          0.11,
          plaza.z + Math.sin(drainAng) * (outerR + 0.65),
          -drainAng + Math.PI / 2,
          METERS_PER_TILE_64
        )
      );
    }
  }

  if (plazaApronGeos.length > 0) {
    const plazaMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrPlaza.hasCustom ? 0xd8dfe8 : 0xc2ccd8,
        map: pbrPlaza.map,
        bumpMap: pbrPlaza.bumpMap,
        bumpScale: 0.032,
        roughnessMap: pbrPlaza.roughnessMap,
        roughness: 0.9,
        metalness: 0.08,
        groundVariation: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, plazaApronGeos, plazaMat, true, false);
  }
  mergeAndAdd(ctx, plazaStepGeos, weatheredConcreteMat, true, false);
  mergeAndAdd(ctx, plazaCorpInlayGeos, corpAccentMat, false, false);
  mergeAndAdd(ctx, plazaDrainGeos, darkIronGrateMat, true, false);

  // ============================================================================
  // 2. 4-TIER ROAD HIERARCHY, EVAC CHECKPOINT & FREIGHT RAIL CORRIDORS
  // ============================================================================
  const localStreetBedGeos: THREE.BufferGeometry[] = [];
  const localStreetMarkGeos: THREE.BufferGeometry[] = [];
  const collectorBedGeos: THREE.BufferGeometry[] = [];
  const collectorDashGeos: THREE.BufferGeometry[] = [];
  const crosswalkGeos: THREE.BufferGeometry[] = [];
  const manholeDrainGeos: THREE.BufferGeometry[] = [];
  const pedestrianAlleyGeos: THREE.BufferGeometry[] = [];
  const alleyTrenchBackingGeos: THREE.BufferGeometry[] = [];
  const alleyTrenchGrateGeos: THREE.BufferGeometry[] = [];
  const bollardSteelGeos: THREE.BufferGeometry[] = [];
  const bollardAmberGeos: THREE.BufferGeometry[] = [];

  const boulevardBedGeos: THREE.BufferGeometry[] = [];
  const boulevardDashGeos: THREE.BufferGeometry[] = [];
  const boulevardMedianGeos: THREE.BufferGeometry[] = [];
  const boulevardMedianReflectorGeos: THREE.BufferGeometry[] = [];

  const highwayBedGeos: THREE.BufferGeometry[] = [];
  const highwayDashGeos: THREE.BufferGeometry[] = [];
  const highwayEdgeLineGeos: THREE.BufferGeometry[] = [];
  const highwaySkidGeos: THREE.BufferGeometry[] = [];

  const railBedGeos: THREE.BufferGeometry[] = [];
  const railTieGeos: THREE.BufferGeometry[] = [];
  const railSteelGeos: THREE.BufferGeometry[] = [];
  const railBarrierConcreteGeos: THREE.BufferGeometry[] = [];
  const railBarrierBeamGeos: THREE.BufferGeometry[] = [];
  const gradeCrossingDeckGeos: THREE.BufferGeometry[] = [];
  const gradeCrossingHazardGeos: THREE.BufferGeometry[] = [];
  const crossingSignalSteelGeos: THREE.BufferGeometry[] = [];
  const crossingSignalRedGeos: THREE.BufferGeometry[] = [];

  const isNearMajorCarRoad = (px: number, pz: number, extraPad: number): boolean => {
    for (const art of layout.arteries) {
      if (art.kind !== 'HIGHWAY') continue;
      const thresh = art.width * 0.5 + extraPad;
      for (let i = 0; i < art.points.length - 1; i++) {
        if (
          distancePointToSegment(
            px,
            pz,
            art.points[i].x,
            art.points[i].z,
            art.points[i + 1].x,
            art.points[i + 1].z
          ) < thresh
        ) {
          return true;
        }
      }
    }
    for (const blvd of layout.boulevards ?? []) {
      if (distancePointToSegment(px, pz, blvd.a.x, blvd.a.z, blvd.b.x, blvd.b.z) < blvd.width * 0.5 + extraPad) {
        return true;
      }
    }
    return false;
  };

  const isNearFreightRail = (px: number, pz: number, extraPad: number): boolean => {
    for (const art of layout.arteries) {
      if (art.kind !== 'FREIGHT_RAIL') continue;
      const thresh = art.width * 0.5 + extraPad;
      for (let i = 0; i < art.points.length - 1; i++) {
        if (
          distancePointToSegment(
            px,
            pz,
            art.points[i].x,
            art.points[i].z,
            art.points[i + 1].x,
            art.points[i + 1].z
          ) < thresh
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const localRoads = layout.localRoads ?? [];
  const collectors = localRoads.filter((r) => r.kind === 'COLLECTOR');

  const isNearBoulevard = (px: number, pz: number, extraPad: number): boolean => {
    for (const blvd of layout.boulevards ?? []) {
      if (distancePointToSegment(px, pz, blvd.a.x, blvd.a.z, blvd.b.x, blvd.b.z) < blvd.width * 0.5 + extraPad) {
        return true;
      }
    }
    return false;
  };

  const isNearLocalConnector = (px: number, pz: number, extraPad: number): boolean => {
    if (isNearBoulevard(px, pz, extraPad)) return true;
    for (const col of collectors) {
      if (distancePointToSegment(px, pz, col.a.x, col.a.z, col.b.x, col.b.z) < col.width * 0.5 + extraPad) {
        return true;
      }
    }
    return false;
  };

  const appendRailDeadEnd = (
    endX: number,
    endZ: number,
    inUx: number,
    inUz: number,
    nx: number,
    nz: number,
    roadWidth: number,
    rotY: number,
    targetBedGeos: THREE.BufferGeometry[],
    bedY: number
  ): void => {
    const turnCx = endX + inUx * 3.8;
    const turnCz = endZ + inUz * 3.8;
    const turnRadius = Math.max(4.0, roadWidth * 0.5 + 1.6);
    const pad = new THREE.CircleGeometry(turnRadius, 20);
    pad.rotateX(-Math.PI / 2);
    pad.translate(turnCx, bedY, turnCz);
    applyPlanarWorldUVs(pad, METERS_PER_TILE_128);
    targetBedGeos.push(normalizeForMerge(pad));

    const barX = endX + inUx * 1.4;
    const barZ = endZ + inUz * 1.4;
    const barrierSpan = Math.max(3.6, roadWidth - 1.6);

    railBarrierBeamGeos.push(makeBoxGeo(0.28, 0.28, barrierSpan, barX, 0.88, barZ, rotY, METERS_PER_TILE_64));

    const postCount = barrierSpan >= 6.5 ? 3 : 2;
    for (let i = 0; i < postCount; i++) {
      const frac = i / (postCount - 1) - 0.5;
      const lat = frac * (barrierSpan - 1.0);
      railBarrierConcreteGeos.push(
        makeBoxGeo(0.65, 0.85, 0.65, barX + nx * lat, 0.425, barZ + nz * lat, rotY, METERS_PER_TILE_64)
      );
    }
  };

  // Tier 3 (Collectors & Local Streets) + Tier 4 (Pedestrian Alleys)
  for (const road of localRoads) {
    const dx = road.b.x - road.a.x;
    const dz = road.b.z - road.a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1.0) continue;
    const ux = dx / segLen;
    const uz = dz / segLen;
    const nx = -uz;
    const nz = ux;
    const rotY = Math.atan2(-dz, dx);

    if (road.kind === 'COLLECTOR') {
      const aNearRail = isNearFreightRail(road.a.x, road.a.z, 9.0);
      const bNearRail = isNearFreightRail(road.b.x, road.b.z, 9.0);
      const extA = aNearRail
        ? -3.4
        : isNearMajorCarRoad(road.a.x, road.a.z, 12.0)
          ? 9.5
          : 2.2;
      const extB = bNearRail
        ? -3.4
        : isNearMajorCarRoad(road.b.x, road.b.z, 12.0)
          ? 9.5
          : 2.2;
      const bed = makeSegmentRibbonGeo(
        road.a.x - ux * extA,
        road.a.z - uz * extA,
        road.b.x + ux * extB,
        road.b.z + uz * extB,
        road.width + 2.6,
        0.013,
        METERS_PER_TILE_128
      );
      if (bed) collectorBedGeos.push(bed);

      if (aNearRail) {
        appendRailDeadEnd(road.a.x, road.a.z, ux, uz, nx, nz, road.width, rotY, collectorBedGeos, 0.013);
      }
      if (bNearRail) {
        appendRailDeadEnd(road.b.x, road.b.z, -ux, -uz, nx, nz, road.width, rotY, collectorBedGeos, 0.013);
      }

      // Dashed center line on 2-lane collector streets
      for (let d = 5; d < segLen - 5; d += 9) {
        const px = road.a.x + ux * d;
        const pz = road.a.z + uz * d;
        if (isNearMajorCarRoad(px, pz, 4.5) || isNearFreightRail(px, pz, 11.0)) continue;
        collectorDashGeos.push(makeFlatPlaneGeo(2.8, 0.18, px, 0.023, pz, rotY));
      }

      // Periodic dark iron manhole covers & curbside storm drain grates
      const curbLat = Math.max(2.2, road.width * 0.5 - 0.38);
      for (let d = 9; d < segLen - 9; d += 18) {
        const px = road.a.x + ux * d;
        const pz = road.a.z + uz * d;
        if (isNearMajorCarRoad(px, pz, 5.5) || isNearFreightRail(px, pz, 11.0)) continue;
        const mh = new THREE.CylinderGeometry(0.46, 0.46, 0.016, 12);
        mh.translate(px + nx * 1.15, 0.021, pz + nz * 1.15);
        manholeDrainGeos.push(normalizeForMerge(mh));

        for (const side of [-1, 1]) {
          manholeDrainGeos.push(
            makeBoxGeo(
              0.96,
              0.016,
              0.46,
              px + nx * side * curbLat,
              0.021,
              pz + nz * side * curbLat,
              rotY,
              METERS_PER_TILE_64
            )
          );
        }
      }

      // Crosswalk zebra stripes where a Collector Street meets a Boulevard or Highway
      const stripeCount = Math.max(3, Math.min(5, Math.floor((road.width - 1.5) / 1.9)));
      for (const endSign of [-1, 1] as const) {
        const ex = endSign < 0 ? road.a.x : road.b.x;
        const ez = endSign < 0 ? road.a.z : road.b.z;
        if (isNearFreightRail(ex, ez, 7.5) || !isNearMajorCarRoad(ex, ez, 6.5)) continue;
        const cx = ex - ux * endSign * 2.2;
        const cz = ez - uz * endSign * 2.2;
        const halfSpan = (stripeCount - 1) * 0.9;
        for (let s = 0; s < stripeCount; s++) {
          const lat = -halfSpan + s * 1.8;
          crosswalkGeos.push(makeFlatPlaneGeo(1.7, 0.42, cx + nx * lat, 0.023, cz + nz * lat, rotY));
        }
      }
    } else if (road.kind === 'LOCAL_STREET') {
      const aNearRail = isNearFreightRail(road.a.x, road.a.z, 9.0);
      const bNearRail = isNearFreightRail(road.b.x, road.b.z, 9.0);
      const extA = aNearRail ? -3.0 : isNearBoulevard(road.a.x, road.a.z, 10.0) ? 5.0 : 2.6;
      const extB = bNearRail ? -3.0 : isNearBoulevard(road.b.x, road.b.z, 10.0) ? 5.0 : 2.6;
      const bed = makeSegmentRibbonGeo(
        road.a.x - ux * extA,
        road.a.z - uz * extA,
        road.b.x + ux * extB,
        road.b.z + uz * extB,
        road.width + 1.4,
        0.01,
        METERS_PER_TILE_128
      );
      if (bed) localStreetBedGeos.push(bed);

      if (aNearRail) {
        appendRailDeadEnd(road.a.x, road.a.z, ux, uz, nx, nz, road.width, rotY, localStreetBedGeos, 0.01);
      }
      if (bNearRail) {
        appendRailDeadEnd(road.b.x, road.b.z, -ux, -uz, nx, nz, road.width, rotY, localStreetBedGeos, 0.01);
      }

      const edgeLat = Math.max(1.6, road.width * 0.5 - 0.35);
      const hitsOtherRoad = (px: number, pz: number): boolean => {
        if (isNearMajorCarRoad(px, pz, 3.2) || isNearFreightRail(px, pz, 10.5)) return true;
        for (const other of localRoads) {
          if (other === road) continue;
          if (
            distancePointToSegment(px, pz, other.a.x, other.a.z, other.b.x, other.b.z) <
            other.width * 0.5 + 1.4
          ) {
            return true;
          }
        }
        return false;
      };

      for (let d = 3.2; d < segLen - 3.2; d += 4.5) {
        const px = road.a.x + ux * d;
        const pz = road.a.z + uz * d;
        if (hitsOtherRoad(px, pz)) continue;
        for (const side of [-1, 1]) {
          localStreetMarkGeos.push(
            makeFlatPlaneGeo(4.3, 0.14, px + nx * side * edgeLat, 0.022, pz + nz * side * edgeLat, rotY)
          );
        }
      }

      // Periodic manhole covers & curbside storm drain grates on local streets
      for (let d = 8; d < segLen - 8; d += 16) {
        const px = road.a.x + ux * d;
        const pz = road.a.z + uz * d;
        if (hitsOtherRoad(px, pz)) continue;
        const mh = new THREE.CylinderGeometry(0.42, 0.42, 0.014, 10);
        mh.translate(px, 0.017, pz);
        manholeDrainGeos.push(normalizeForMerge(mh));

        const drainSide = hashCoord(px, pz) > 0.5 ? 1 : -1;
        manholeDrainGeos.push(
          makeBoxGeo(
            0.84,
            0.014,
            0.42,
            px + nx * drainSide * (edgeLat - 0.05),
            0.017,
            pz + nz * drainSide * (edgeLat - 0.05),
            rotY,
            METERS_PER_TILE_64
          )
        );
      }

      // Single stop bar where a Local Street meets a Collector or Boulevard
      for (const endSign of [-1, 1] as const) {
        const ex = endSign < 0 ? road.a.x : road.b.x;
        const ez = endSign < 0 ? road.a.z : road.b.z;
        if (isNearFreightRail(ex, ez, 6.0) || !isNearLocalConnector(ex, ez, 6.5)) continue;
        const sx = ex - ux * endSign * 1.8;
        const sz = ez - uz * endSign * 1.8;
        localStreetMarkGeos.push(makeFlatPlaneGeo(0.32, Math.max(2.6, edgeLat * 2), sx, 0.022, sz, rotY));
      }
    } else if (road.kind === 'PEDESTRIAN_ALLEY') {
      const ext = 1.1;
      const slab = makeSegmentRibbonGeo(
        road.a.x - ux * ext,
        road.a.z - uz * ext,
        road.b.x + ux * ext,
        road.b.z + uz * ext,
        road.width + 1.2,
        0.072,
        METERS_PER_TILE_64
      );
      if (slab) pedestrianAlleyGeos.push(slab);

      // Recessed center drainage trench backing + slotted iron grate strips
      if (segLen > 3.5) {
        const trench = makeSegmentRibbonGeo(
          road.a.x + ux * 1.2,
          road.a.z + uz * 1.2,
          road.b.x - ux * 1.2,
          road.b.z - uz * 1.2,
          0.46,
          0.075,
          METERS_PER_TILE_64
        );
        if (trench) alleyTrenchBackingGeos.push(trench);

        for (let d = 2.0; d < segLen - 2.0; d += 1.8) {
          const px = road.a.x + ux * d;
          const pz = road.a.z + uz * d;
          alleyTrenchGrateGeos.push(makeBoxGeo(1.45, 0.012, 0.36, px, 0.078, pz, rotY, METERS_PER_TILE_64));
        }
      }

      // Detailed steel bollards with base flange, domed cap & amber reflector bands at alley mouths
      for (const endSign of [-1, 1] as const) {
        const ex = endSign < 0 ? road.a.x : road.b.x;
        const ez = endSign < 0 ? road.a.z : road.b.z;
        if (!isNearLocalConnector(ex, ez, 5.5)) continue;
        const bx = ex - ux * endSign * 1.25;
        const bz = ez - uz * endSign * 1.25;
        for (const lat of [-1.45, 0, 1.45]) {
          const px = bx + nx * lat;
          const pz = bz + nz * lat;
          // Base plate
          bollardSteelGeos.push(makeBoxGeo(0.32, 0.06, 0.32, px, 0.1, pz, rotY, METERS_PER_TILE_64));
          // Cylindrical steel shaft
          const shaft = new THREE.CylinderGeometry(0.11, 0.125, 0.78, 10);
          shaft.translate(px, 0.51, pz);
          bollardSteelGeos.push(normalizeForMerge(shaft));
          // Beveled cap
          const cap = new THREE.CylinderGeometry(0.08, 0.11, 0.08, 10);
          cap.translate(px, 0.94, pz);
          bollardSteelGeos.push(normalizeForMerge(cap));
          // Amber reflector collar band
          const band = new THREE.CylinderGeometry(0.118, 0.118, 0.11, 10);
          band.translate(px, 0.76, pz);
          bollardAmberGeos.push(normalizeForMerge(band));
        }
      }
    }
  }

  // Tier 2: Boulevards (roadbed, lane dashes, stop bars & low raised median islands)
  const nearArtery = (px: number, pz: number, extraPad: number): boolean => {
    for (const art of layout.arteries) {
      const thresh = art.width * 0.5 + extraPad;
      for (let i = 0; i < art.points.length - 1; i++) {
        const d = distancePointToSegment(
          px,
          pz,
          art.points[i].x,
          art.points[i].z,
          art.points[i + 1].x,
          art.points[i + 1].z
        );
        if (d < thresh) return true;
      }
    }
    return false;
  };

  const nearAnyLocalRoad = (px: number, pz: number, extraPad: number): boolean => {
    for (const r of localRoads) {
      if (distancePointToSegment(px, pz, r.a.x, r.a.z, r.b.x, r.b.z) < r.width * 0.5 + extraPad) {
        return true;
      }
    }
    return false;
  };

  for (const blvd of layout.boulevards ?? []) {
    const dx = blvd.b.x - blvd.a.x;
    const dz = blvd.b.z - blvd.a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1.0) continue;
    const ux = dx / segLen;
    const uz = dz / segLen;
    const nx = -uz;
    const nz = ux;
    const rotY = Math.atan2(-dz, dx);

    const bed = makeSegmentRibbonGeo(
      blvd.a.x,
      blvd.a.z,
      blvd.b.x,
      blvd.b.z,
      blvd.width + 2.6,
      0.016,
      METERS_PER_TILE_128
    );
    if (bed) boulevardBedGeos.push(bed);

    const hasWideMedian = blvd.width >= 12;
    let prevNear = false;
    for (let d = 6; d < segLen - 6; d += 10) {
      const px = blvd.a.x + ux * d;
      const pz = blvd.a.z + uz * d;
      const isNear = nearArtery(px, pz, 5.5);
      if (!isNear) {
        if (hasWideMedian) {
          // Flanking lane dashes on both sides of the median
          for (const side of [-1, 1]) {
            const laneOff = blvd.width * 0.26 * side;
            boulevardDashGeos.push(
              makeFlatPlaneGeo(3.6, 0.2, px + nx * laneOff, 0.024, pz + nz * laneOff, rotY)
            );
          }
        } else {
          boulevardDashGeos.push(makeFlatPlaneGeo(3.8, 0.24, px, 0.024, pz, rotY));
        }
      }
      if (isNear !== prevNear && d > 12 && d < segLen - 12) {
        boulevardDashGeos.push(
          makeFlatPlaneGeo(
            0.45,
            Math.max(4, blvd.width - 3.0),
            px - ux * (isNear ? 3.5 : -3.5),
            0.024,
            pz - uz * (isNear ? 3.5 : -3.5),
            rotY
          )
        );
      }
      prevNear = isNear;
    }

    // Low visual-only raised median islands along wide boulevard stretches (avoiding intersections & artery crossings)
    if (hasWideMedian && segLen >= 28) {
      for (let d = 14; d < segLen - 14; d += 16) {
        const px = blvd.a.x + ux * d;
        const pz = blvd.a.z + uz * d;
        if (nearArtery(px, pz, 11.0) || nearAnyLocalRoad(px, pz, 6.5)) continue;
        // Also check ends of the island so it never encroaches into crossings
        const pStart = { x: px - ux * 5.2, z: pz - uz * 5.2 };
        const pEnd = { x: px + ux * 5.2, z: pz + uz * 5.2 };
        if (
          nearArtery(pStart.x, pStart.z, 9.0) ||
          nearArtery(pEnd.x, pEnd.z, 9.0) ||
          nearAnyLocalRoad(pStart.x, pStart.z, 4.5) ||
          nearAnyLocalRoad(pEnd.x, pEnd.z, 4.5)
        ) {
          continue;
        }
        boulevardMedianGeos.push(makeBoxGeo(10.0, 0.16, 0.82, px, 0.096, pz, rotY, METERS_PER_TILE_64));
        // Subtle amber curb-end reflector markers
        for (const endSign of [-1, 1]) {
          boulevardMedianReflectorGeos.push(
            makeBoxGeo(
              0.24,
              0.22,
              0.42,
              px + ux * endSign * 4.85,
              0.126,
              pz + uz * endSign * 4.85,
              rotY,
              METERS_PER_TILE_64
            )
          );
        }
      }
    }
  }

  // Tier 1: Highways + Freight Rail Arteries
  for (const art of layout.arteries) {
    for (let i = 0; i < art.points.length - 1; i++) {
      const a = art.points[i];
      const b = art.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1.0) continue;
      const ux = dx / segLen;
      const uz = dz / segLen;
      const nx = -uz;
      const nz = ux;
      const rotY = Math.atan2(-dz, dx);

      if (art.kind === 'HIGHWAY') {
        const hwyVisualWidth = art.width + 12.5;
        const bed = makeSegmentRibbonGeo(a.x, a.z, b.x, b.z, hwyVisualWidth, 0.019, METERS_PER_TILE_128);
        if (bed) highwayBedGeos.push(bed);

        // Seamless rounded miter join at every interior highway bend vertex
        if (i < art.points.length - 2) {
          const cap = new THREE.CircleGeometry(hwyVisualWidth * 0.5, 24);
          cap.rotateX(-Math.PI / 2);
          cap.translate(b.x, 0.019, b.z);
          applyPlanarWorldUVs(cap, METERS_PER_TILE_128);
          highwayBedGeos.push(normalizeForMerge(cap));
        }

        const dashStart = i > 0 ? 8 : 4;
        const dashEnd = i < art.points.length - 2 ? segLen - 8 : segLen - 4;
        const edgeLat = Math.max(4.2, art.width * 0.5 - 0.55);

        // Continuous weathered shoulder edge lines on both sides
        if (dashEnd - dashStart > 2.0) {
          const midD = (dashStart + dashEnd) * 0.5;
          const lineLen = dashEnd - dashStart;
          const mx = a.x + ux * midD;
          const mz = a.z + uz * midD;
          for (const side of [-1, 1]) {
            highwayEdgeLineGeos.push(
              makeFlatPlaneGeo(lineLen, 0.24, mx + nx * side * edgeLat, 0.026, mz + nz * side * edgeLat, rotY)
            );
          }
        }

        // Double center amber divider + outer lane dashes + shoulder rumble strips
        for (let d = dashStart; d < dashEnd; d += 10) {
          const px = a.x + ux * d;
          const pz = a.z + uz * d;

          // Double center amber lines
          for (const cSide of [-1, 1]) {
            highwayDashGeos.push(
              makeFlatPlaneGeo(6.8, 0.2, px + nx * cSide * 0.26, 0.026, pz + nz * cSide * 0.26, rotY)
            );
          }

          // Outer lane dashes for multi-lane highways
          if (art.width >= 14) {
            const laneOff = art.width * 0.25;
            for (const lSide of [-1, 1]) {
              highwayEdgeLineGeos.push(
                makeFlatPlaneGeo(4.0, 0.22, px + nx * lSide * laneOff, 0.026, pz + nz * lSide * laneOff, rotY)
              );
            }
          }

          // Weathered shoulder rumble strip blocks outside edge lines
          const rumbleLat = edgeLat + 0.68;
          for (const side of [-1, 1]) {
            for (let r = -2; r <= 2; r += 2) {
              highwaySkidGeos.push(
                makeFlatPlaneGeo(
                  0.45,
                  0.62,
                  px + ux * r + nx * side * rumbleLat,
                  0.025,
                  pz + uz * r + nz * side * rumbleLat,
                  rotY
                )
              );
            }
          }

          // Subtle weathered tire skid / oil grime patches along lanes
          if (hashCoord(px, pz) > 0.62) {
            const lanePick = (hashCoord(pz, px) - 0.5) * (art.width * 0.62);
            highwaySkidGeos.push(
              makeFlatPlaneGeo(
                5.5 + hashCoord(px + 3, pz) * 5.0,
                0.95,
                px + nx * lanePick,
                0.021,
                pz + nz * lanePick,
                rotY + (hashCoord(px, pz + 7) - 0.5) * 0.06
              )
            );
          }
        }
      } else if (art.kind === 'FREIGHT_RAIL') {
        // Main ballast bed + sloped/stepped outer gravel shoulders
        const bed = makeSegmentRibbonGeo(a.x, a.z, b.x, b.z, art.width, 0.014, METERS_PER_TILE_64);
        if (bed) railBedGeos.push(bed);

        const midX = (a.x + b.x) * 0.5;
        const midZ = (a.z + b.z) * 0.5;
        for (const side of [-1, 1]) {
          // Outer stepped gravel ballast shoulder
          const shoulderOff = art.width * 0.5 + 0.75;
          const shoulder = makeBoxGeo(
            segLen,
            0.055,
            1.6,
            midX + nx * side * shoulderOff,
            0.022,
            midZ + nz * side * shoulderOff,
            rotY,
            METERS_PER_TILE_64
          );
          railBedGeos.push(shoulder);
        }

        // Multi-track heavy freight corridor (3 parallel tracks for >=24m railbeds, 1 otherwise)
        const trackCenters = art.width >= 24 ? [-8.5, 0, 8.5] : [0];
        const gauge = 1.65;
        for (const trackOff of trackCenters) {
          // Gleaming dark-steel twin rails (rail base + rail head profile)
          for (const side of [-1, 1]) {
            const lat = trackOff + side * gauge;
            railSteelGeos.push(
              makeBoxGeo(
                segLen,
                0.15,
                0.2,
                midX + nx * lat,
                0.088,
                midZ + nz * lat,
                rotY,
                METERS_PER_TILE_64
              )
            );
          }
          // Separate weathered dark timber/concrete crossties
          for (let d = 1.6; d < segLen - 1.6; d += 2.2) {
            railTieGeos.push(
              makeBoxGeo(
                0.34,
                0.065,
                gauge * 2 + 1.18,
                a.x + ux * d + nx * trackOff,
                0.036,
                a.z + uz * d + nz * trackOff,
                rotY,
                METERS_PER_TILE_64
              )
            );
          }
        }
      }
    }
  }

  // 2a. Highway Evacuation Checkpoint Gantry (layout.evacCheckpoint)
  const evacApronGeos: THREE.BufferGeometry[] = [];
  const evacHazardGeos: THREE.BufferGeometry[] = [];
  const evacSteelGeos: THREE.BufferGeometry[] = [];
  const evacBeaconGeos: THREE.BufferGeometry[] = [];
  const evacConcreteBaseGeos: THREE.BufferGeometry[] = [];

  if (layout.evacCheckpoint) {
    const cp = layout.evacCheckpoint;
    const ux = Math.cos(cp.rotationY);
    const uz = -Math.sin(cp.rotationY);
    const nx = -uz;
    const nz = ux;
    const spanW = cp.width + 3.2;
    const gantryY = 5.2;

    // Weathered concrete checkpoint apron
    evacApronGeos.push(
      makeFlatPlaneGeo(cp.length + 2.2, cp.width + 2.4, cp.x, 0.025, cp.z, cp.rotationY, METERS_PER_TILE_128)
    );

    // Yellow/amber hazard chevron warning strips at both entry/exit edges
    for (const endSign of [-1, 1]) {
      const ex = cp.x + ux * endSign * (cp.length * 0.5 + 0.45);
      const ez = cp.z + uz * endSign * (cp.length * 0.5 + 0.45);
      evacHazardGeos.push(
        makeFlatPlaneGeo(0.9, cp.width + 1.2, ex, 0.028, ez, cp.rotationY, METERS_PER_TILE_64)
      );
    }

    // Support legs & concrete pedestals at outer highway edges (roadway stays 100% clear)
    const legLat = spanW * 0.5;
    for (const side of [-1, 1]) {
      const lx = cp.x + nx * side * legLat;
      const lz = cp.z + nz * side * legLat;
      // Concrete pedestal base
      evacConcreteBaseGeos.push(makeBoxGeo(1.8, 0.95, 1.35, lx, 0.475, lz, cp.rotationY, METERS_PER_TILE_64));
      // Twin vertical H-columns per side
      for (const fore of [-0.55, 0.55]) {
        evacSteelGeos.push(
          makeBoxGeo(
            0.38,
            gantryY + 0.6,
            0.42,
            lx + ux * fore,
            (gantryY + 0.6) * 0.5,
            lz + uz * fore,
            cp.rotationY,
            METERS_PER_TILE_64
          )
        );
      }
      // Side gusset brace between columns
      evacSteelGeos.push(makeBoxGeo(1.2, 0.35, 0.32, lx, gantryY * 0.55, lz, cp.rotationY, METERS_PER_TILE_64));
    }

    // Overhead steel gantry span at y = 5.2m (twin main girders + upper catwalk truss + fascia plate)
    for (const fore of [-0.55, 0.55]) {
      evacSteelGeos.push(
        makeBoxGeo(0.42, 0.72, spanW + 0.9, cp.x + ux * fore, gantryY, cp.z + uz * fore, cp.rotationY, METERS_PER_TILE_64)
      );
      evacSteelGeos.push(
        makeBoxGeo(
          0.26,
          0.28,
          spanW + 0.7,
          cp.x + ux * fore,
          gantryY + 1.05,
          cp.z + uz * fore,
          cp.rotationY,
          METERS_PER_TILE_64
        )
      );
    }
    // Central checkpoint sign / blast-shield fascia panel
    evacSteelGeos.push(
      makeBoxGeo(1.25, 0.95, Math.min(spanW - 2.0, 9.5), cp.x, gantryY + 0.42, cp.z, cp.rotationY, METERS_PER_TILE_64)
    );
    // Vertical truss cross-ribs along the gantry span
    const ribStep = 2.6;
    const ribHalf = Math.floor((spanW * 0.5 - 1.2) / ribStep);
    for (let r = -ribHalf; r <= ribHalf; r++) {
      const lat = r * ribStep;
      evacSteelGeos.push(
        makeBoxGeo(
          1.3,
          1.15,
          0.2,
          cp.x + nx * lat,
          gantryY + 0.52,
          cp.z + nz * lat,
          cp.rotationY,
          METERS_PER_TILE_64
        )
      );
    }

    // Overhead warning beacons along the gantry top & lane-status pods underneath
    const beaconOffsets = [-spanW * 0.34, -spanW * 0.12, spanW * 0.12, spanW * 0.34];
    for (const bLat of beaconOffsets) {
      evacBeaconGeos.push(
        makeBoxGeo(0.42, 0.32, 0.42, cp.x + nx * bLat, gantryY + 1.32, cp.z + nz * bLat, cp.rotationY)
      );
      evacBeaconGeos.push(
        makeBoxGeo(0.32, 0.18, 0.65, cp.x + nx * bLat, gantryY - 0.44, cp.z + nz * bLat, cp.rotationY)
      );
    }
    ctx.atmosphere.sodiumAnchors.push({ x: cp.x, y: 6.5, z: cp.z });
  }

  // 2b. Upgraded Grade Crossing Decks (Ribbed steel/rubber plates, hazard chevrons, signal masts & broken boom arms)
  const intersectSeg2D = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    dx: number,
    dz: number
  ): { x: number; z: number } | null => {
    const rX = bx - ax;
    const rZ = bz - az;
    const sX = dx - cx;
    const sZ = dz - cz;
    const denom = rX * sZ - rZ * sX;
    if (Math.abs(denom) < 1e-6) return null;
    const t = ((cx - ax) * sZ - (cz - az) * sX) / denom;
    const u = ((cx - ax) * rZ - (cz - az) * rX) / denom;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return { x: ax + t * rX, z: az + t * rZ };
  };

  const railArteries = layout.arteries.filter((a) => a.kind === 'FREIGHT_RAIL');
  const majorCrossingRoads: Array<{ ax: number; az: number; bx: number; bz: number; width: number }> = [];
  for (const art of layout.arteries) {
    if (art.kind !== 'HIGHWAY') continue;
    for (let i = 0; i < art.points.length - 1; i++) {
      majorCrossingRoads.push({
        ax: art.points[i].x,
        az: art.points[i].z,
        bx: art.points[i + 1].x,
        bz: art.points[i + 1].z,
        width: art.width,
      });
    }
  }
  for (const blvd of layout.boulevards ?? []) {
    majorCrossingRoads.push({
      ax: blvd.a.x,
      az: blvd.a.z,
      bx: blvd.b.x,
      bz: blvd.b.z,
      width: blvd.width,
    });
  }

  for (const rail of railArteries) {
    for (let i = 0; i < rail.points.length - 1; i++) {
      const ra = rail.points[i];
      const rb = rail.points[i + 1];
      for (const rd of majorCrossingRoads) {
        const hit = intersectSeg2D(ra.x, ra.z, rb.x, rb.z, rd.ax, rd.az, rd.bx, rd.bz);
        if (!hit) continue;
        const rdx = rd.bx - rd.ax;
        const rdz = rd.bz - rd.az;
        const rLen = Math.hypot(rdx, rdz);
        if (rLen < 1) continue;
        const ux = rdx / rLen;
        const uz = rdz / rLen;
        const rnx = -uz;
        const rnz = ux;
        const rotY = Math.atan2(-rdz, rdx);

        // Ribbed steel/rubber grade-crossing deck flush with ties (steel rail tops at y=0.16 sit proudly above)
        const deckLen = rail.width + 2.8;
        const deckWidth = rd.width + 1.8;
        gradeCrossingDeckGeos.push(
          makeBoxGeo(deckLen, 0.048, deckWidth, hit.x, 0.024, hit.z, rotY, METERS_PER_TILE_64)
        );
        // Longitudinal traction ribs across the crossing deck
        const ribCount = Math.max(4, Math.floor(deckWidth / 2.2));
        for (let r = 0; r < ribCount; r++) {
          const frac = (r + 0.5) / ribCount - 0.5;
          const lat = frac * (deckWidth - 0.8);
          crossingSignalSteelGeos.push(
            makeBoxGeo(deckLen - 0.4, 0.014, 0.22, hit.x + rnx * lat, 0.052, hit.z + rnz * lat, rotY)
          );
        }

        // Hazard chevron approach strips + detailed crossing signal masts & striped broken boom arms
        for (const side of [-1, 1]) {
          const dist = rail.width * 0.5 + 2.7;
          const bx = hit.x + ux * side * dist;
          const bz = hit.z + uz * side * dist;
          gradeCrossingHazardGeos.push(
            makeFlatPlaneGeo(0.95, rd.width - 0.8, bx, 0.027, bz, rotY, METERS_PER_TILE_64)
          );

          const postLat = side * (rd.width * 0.5 + 0.75);
          const px = bx + rnx * postLat;
          const pz = bz + rnz * postLat;

          // Concrete signal mast pedestal
          railBarrierConcreteGeos.push(makeBoxGeo(0.75, 0.65, 0.75, px, 0.325, pz, rotY, METERS_PER_TILE_64));
          // Dark-steel tubular signal mast
          const mast = new THREE.CylinderGeometry(0.14, 0.18, 3.6, 8);
          mast.translate(px, 2.1, pz);
          crossingSignalSteelGeos.push(normalizeForMerge(mast));

          // Signal cross-arm + twin red/amber signal heads with visors
          crossingSignalSteelGeos.push(makeBoxGeo(0.24, 0.22, 1.35, px, 3.15, pz, rotY));
          for (const headSide of [-0.46, 0.46]) {
            const hx = px + rnx * headSide;
            const hz = pz + rnz * headSide;
            crossingSignalSteelGeos.push(makeBoxGeo(0.32, 0.36, 0.36, hx, 3.15, hz, rotY));
            crossingSignalRedGeos.push(
              makeBoxGeo(0.12, 0.22, 0.22, hx + ux * side * 0.16, 3.15, hz + uz * side * 0.16, rotY)
            );
          }

          // Crossbuck X-sign near top of mast
          for (const tilt of [-0.65, 0.65]) {
            const blade = new THREE.BoxGeometry(0.1, 0.16, 1.25);
            blade.rotateX(tilt);
            blade.rotateY(rotY);
            blade.translate(px + ux * side * 0.18, 3.62, pz + uz * side * 0.18);
            railBarrierBeamGeos.push(normalizeForMerge(blade));
          }

          // Counterweight housing + striped broken/angled boom arm
          crossingSignalSteelGeos.push(
            makeBoxGeo(0.45, 0.45, 0.55, px + rnx * side * 0.45, 1.35, pz + rnz * side * 0.45, rotY)
          );
          const boomLen = Math.min(6.4, rd.width * 0.42);
          const boom = new THREE.BoxGeometry(0.18, 0.2, boomLen);
          boom.rotateX(side * 0.46);
          boom.rotateY(rotY);
          boom.translate(
            px - rnx * side * (boomLen * 0.42),
            1.62 + boomLen * 0.2,
            pz - rnz * side * (boomLen * 0.42)
          );
          applyWorldBoxProjectedUVs(boom, METERS_PER_TILE_64);
          railBarrierBeamGeos.push(normalizeForMerge(boom));
        }
      }
    }
  }

  // Emit 4-Tier Road & Rail material pools
  if (localStreetBedGeos.length > 0) {
    const localStreetMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrLocal.hasCustom ? 0xd2d8e0 : 0x363e49,
        map: pbrLocal.hasCustom ? pbrLocal.map : undefined,
        bumpMap: pbrLocal.hasCustom ? pbrLocal.bumpMap : undefined,
        bumpScale: 0.032,
        roughnessMap: pbrLocal.hasCustom ? pbrLocal.roughnessMap : undefined,
        roughness: 0.94,
        metalness: 0.05,
        groundVariation: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, localStreetBedGeos, localStreetMat, true, false);
  }
  if (collectorBedGeos.length > 0) {
    const collectorMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrLocal.hasCustom ? 0xcad2dc : 0x343c47,
        map: pbrLocal.hasCustom ? pbrLocal.map : undefined,
        bumpMap: pbrLocal.hasCustom ? pbrLocal.bumpMap : undefined,
        bumpScale: 0.034,
        roughnessMap: pbrLocal.hasCustom ? pbrLocal.roughnessMap : undefined,
        roughness: 0.94,
        metalness: 0.05,
        groundVariation: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, collectorBedGeos, collectorMat, true, false);
  }
  if (localStreetMarkGeos.length > 0) {
    const localMarkMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x8090a2,
        roughness: 0.88,
        metalness: 0.05,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, localStreetMarkGeos, localMarkMat, true, false);
  }
  if (collectorDashGeos.length > 0) {
    const colDashMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x8a97a8,
        roughness: 0.86,
        metalness: 0.05,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, collectorDashGeos, colDashMat, true, false);
  }
  if (crosswalkGeos.length > 0) {
    const cwMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xb4c0ce,
        roughness: 0.84,
        metalness: 0.05,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, crosswalkGeos, cwMat, true, false);
  }
  mergeAndAdd(ctx, manholeDrainGeos, darkIronGrateMat, true, false);

  if (pedestrianAlleyGeos.length > 0) {
    const pedMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrAlley.hasCustom ? 0xd2dae4 : 0xb4c0ce,
        map: pbrAlley.map,
        bumpMap: pbrAlley.bumpMap,
        bumpScale: 0.032,
        roughnessMap: pbrAlley.roughnessMap,
        roughness: 0.92,
        metalness: 0.06,
        groundVariation: true,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, pedestrianAlleyGeos, pedMat, true, false);
  }
  if (alleyTrenchBackingGeos.length > 0) {
    const trenchVoidMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x10151c,
        roughness: 0.96,
        metalness: 0.1,
        fovDimFactor: 0.32,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, alleyTrenchBackingGeos, trenchVoidMat, false, false);
  }
  mergeAndAdd(ctx, alleyTrenchGrateGeos, darkIronGrateMat, true, false);
  mergeAndAdd(ctx, bollardSteelGeos, darkSteelMat, true, true);
  mergeAndAdd(ctx, bollardAmberGeos, amberBeaconMat, false, false);

  if (boulevardBedGeos.length > 0) {
    const blvdMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrBoulevard.hasCustom ? 0xc8d0da : 0x333b46,
        map: pbrBoulevard.hasCustom ? pbrBoulevard.map : undefined,
        bumpMap: pbrBoulevard.hasCustom ? pbrBoulevard.bumpMap : undefined,
        bumpScale: 0.035,
        roughnessMap: pbrBoulevard.hasCustom ? pbrBoulevard.roughnessMap : undefined,
        roughness: 0.94,
        metalness: 0.05,
        groundVariation: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, boulevardBedGeos, blvdMat, true, false);
  }
  if (boulevardDashGeos.length > 0) {
    const blvdDashMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xa4b0bf,
        roughness: 0.85,
        metalness: 0.05,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, boulevardDashGeos, blvdDashMat, true, false);
  }
  mergeAndAdd(ctx, boulevardMedianGeos, weatheredConcreteMat, true, false);
  mergeAndAdd(ctx, boulevardMedianReflectorGeos, amberBeaconMat, false, false);

  if (highwayBedGeos.length > 0) {
    const hwyMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrHighway.hasCustom ? 0xc2cbd6 : 0x303842,
        map: pbrHighway.hasCustom ? pbrHighway.map : undefined,
        bumpMap: pbrHighway.hasCustom ? pbrHighway.bumpMap : undefined,
        bumpScale: 0.038,
        roughnessMap: pbrHighway.hasCustom ? pbrHighway.roughnessMap : undefined,
        roughness: 0.94,
        metalness: 0.05,
        groundVariation: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, highwayBedGeos, hwyMat, true, false);
  }
  if (highwaySkidGeos.length > 0) {
    const skidMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x1d2229,
        roughness: 0.72,
        metalness: 0.08,
        fovDimFactor: 0.33,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, highwaySkidGeos, skidMat, true, false);
  }
  if (highwayEdgeLineGeos.length > 0) {
    const edgeMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x9aa6b5,
        roughness: 0.86,
        metalness: 0.05,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, highwayEdgeLineGeos, edgeMat, true, false);
  }
  if (highwayDashGeos.length > 0) {
    const dashMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xe0a234,
        emissive: 0x5c3d0c,
        emissiveIntensity: 0.24,
        roughness: 0.8,
        metalness: 0.05,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, highwayDashGeos, dashMat, true, false);
  }

  // Evac Checkpoint pools
  mergeAndAdd(ctx, evacApronGeos, weatheredConcreteMat, true, false);
  mergeAndAdd(ctx, evacConcreteBaseGeos, weatheredConcreteMat, true, true);
  mergeAndAdd(ctx, evacHazardGeos, hazardChevronMat, true, false);
  mergeAndAdd(ctx, evacSteelGeos, darkSteelMat, true, true);
  mergeAndAdd(ctx, evacBeaconGeos, amberBeaconMat, false, false);

  // Freight Rail & Grade Crossing pools
  if (railBedGeos.length > 0) {
    const ballastMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrBallast.hasCustom ? 0xbab4ae : 0x4b4642,
        map: pbrBallast.hasCustom ? pbrBallast.map : undefined,
        bumpMap: pbrBallast.hasCustom ? pbrBallast.bumpMap : undefined,
        bumpScale: 0.05,
        roughnessMap: pbrBallast.hasCustom ? pbrBallast.roughnessMap : undefined,
        roughness: 0.98,
        metalness: 0.04,
        groundVariation: true,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, railBedGeos, ballastMat, true, false);
  }
  if (railTieGeos.length > 0) {
    const tieMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x3b342f,
        map: pbrConcrete.map,
        bumpMap: pbrConcrete.bumpMap,
        bumpScale: 0.045,
        roughnessMap: pbrConcrete.roughnessMap,
        roughness: 0.95,
        metalness: 0.06,
        fovDimFactor: 0.35,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, railTieGeos, tieMat, true, false);
  }
  if (railSteelGeos.length > 0) {
    const railMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x9aa6b8,
        map: pbrDarkSteel.map,
        bumpMap: pbrDarkSteel.bumpMap,
        bumpScale: 0.025,
        roughnessMap: pbrDarkSteel.roughnessMap,
        roughness: 0.36,
        metalness: 0.78,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, railSteelGeos, railMat, true, false);
  }
  mergeAndAdd(ctx, railBarrierConcreteGeos, weatheredConcreteMat, true, true);
  mergeAndAdd(ctx, railBarrierBeamGeos, hazardChevronMat, true, true);
  if (gradeCrossingDeckGeos.length > 0) {
    const crossingDeckMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x525b68,
        map: pbrDarkSteel.map,
        bumpMap: pbrDarkSteel.bumpMap,
        bumpScale: 0.036,
        roughnessMap: pbrDarkSteel.roughnessMap,
        roughness: 0.84,
        metalness: 0.35,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, gradeCrossingDeckGeos, crossingDeckMat, true, false);
  }
  mergeAndAdd(ctx, gradeCrossingHazardGeos, hazardChevronMat, true, false);
  mergeAndAdd(ctx, crossingSignalSteelGeos, darkSteelMat, true, true);
  mergeAndAdd(ctx, crossingSignalRedGeos, redSignalMat, false, false);

  // ============================================================================
  // 3. CITY_UTILITIES — GENUINE RECESSED y < 0 3D PITS, TURBINES & BASINS
  // ============================================================================
  const utilApronGeos: THREE.BufferGeometry[] = [];
  const utilPitPortalGeos: THREE.BufferGeometry[] = [];
  const utilShaftWallGeos: THREE.BufferGeometry[] = [];
  const utilShaftRibGeos: THREE.BufferGeometry[] = [];
  const utilDeepFloorGeos: THREE.BufferGeometry[] = [];
  const utilCollarConcreteGeos: THREE.BufferGeometry[] = [];
  const utilCollarHazardGeos: THREE.BufferGeometry[] = [];
  const utilCharredRimGeos: THREE.BufferGeometry[] = [];
  const utilTurbineSteelGeos: THREE.BufferGeometry[] = [];
  const utilMagmaGlowGeos: THREE.BufferGeometry[] = [];
  const utilCoolantSurfaceGeos: THREE.BufferGeometry[] = [];
  const utilYardPadGeos: THREE.BufferGeometry[] = [];
  const utilYardGrateGeos: THREE.BufferGeometry[] = [];
  const utilYardHazardGeos: THREE.BufferGeometry[] = [];

  for (const u of layout.cityUtilities) {
    const isPit = u.pitRadius > 0;
    const isCoolBasin = !isPit && u.kind === 'COOLING_BASIN';
    const cutoutR = isPit ? u.pitRadius : isCoolBasin ? Math.max(3.2, u.radius * 0.62) : 0;

    // Pave the reserved industrial yard parcel with a real circular cutout over recessed pits/basins
    if (u.polygon && u.polygon.length >= 3) {
      const yardGeo = createFlatPolygonGeo(
        u.polygon,
        0.028,
        METERS_PER_TILE_128,
        cutoutR > 0 ? { x: u.x, z: u.z, radius: cutoutR } : undefined
      );
      if (yardGeo) utilApronGeos.push(yardGeo);
    } else if (cutoutR > 0) {
      const outerR = Math.max(cutoutR + 2.0, u.radius * 0.94);
      const ringApron = new THREE.RingGeometry(cutoutR, outerR, 24);
      ringApron.rotateX(-Math.PI / 2);
      ringApron.translate(u.x, 0.028, u.z);
      applyPlanarWorldUVs(ringApron, METERS_PER_TILE_128);
      utilApronGeos.push(normalizeForMerge(ringApron));
    } else {
      const apron = new THREE.CylinderGeometry(u.radius * 0.92, u.radius * 0.94, 0.056, 20);
      apron.translate(u.x, 0.028, u.z);
      applyWorldBoxProjectedUVs(apron, METERS_PER_TILE_128);
      utilApronGeos.push(normalizeForMerge(apron));
    }

    if (isPit) {
      const pitR = u.pitRadius;
      const bottomY = Math.max(-18, u.depthY < -1.5 ? u.depthY : -12);
      const pitDepth = Math.abs(bottomY);

      // Invisible depth-blocker disc at y = 0.008 (renderOrder = -5) lets y < 0 pit render through y=0 ground
      const portal = new THREE.CircleGeometry(pitR - 0.04, 28);
      portal.rotateX(-Math.PI / 2);
      portal.translate(u.x, 0.008, u.z);
      utilPitPortalGeos.push(normalizeForMerge(portal));

      // Cylindrical inner shaft wall extending down to bottomY (BackSide material)
      const shaftWall = new THREE.CylinderGeometry(pitR, pitR, pitDepth, 28, 1, true);
      const wallUv = shaftWall.getAttribute('uv');
      if (wallUv) {
        const uScale = (2 * Math.PI * pitR) / METERS_PER_TILE_128;
        const vScale = pitDepth / METERS_PER_TILE_128;
        for (let k = 0; k < wallUv.count; k++) {
          wallUv.setXY(k, wallUv.getX(k) * uScale, wallUv.getY(k) * vScale);
        }
        wallUv.needsUpdate = true;
      }
      shaftWall.translate(u.x, -pitDepth * 0.5, u.z);
      utilShaftWallGeos.push(normalizeForMerge(shaftWall));

      // Horizontal structural ring ribs every ~2.5m down the shaft
      for (let ry = -2.2; ry > bottomY + 1.0; ry -= 2.5) {
        utilShaftRibGeos.push(
          makeExtrudedRingGeo(pitR - 0.34, pitR - 0.02, 0.26, 24, u.x, ry, u.z, METERS_PER_TILE_64)
        );
      }

      // Deep dark void floor disc at bottom of shaft
      const floorDisc = new THREE.CircleGeometry(pitR + 0.08, 24);
      floorDisc.rotateX(-Math.PI / 2);
      floorDisc.translate(u.x, bottomY, u.z);
      utilDeepFloorGeos.push(normalizeForMerge(floorDisc));

      // Heavy 3D raised concrete/steel safety collar rim (height ~0.45m)
      utilCollarConcreteGeos.push(
        makeExtrudedRingGeo(pitR - 0.06, pitR + 1.15, 0.44, 24, u.x, 0.02, u.z, METERS_PER_TILE_64)
      );

      // Hazard chevron inner lip (or charred rim plates for INCINERATOR_PIT)
      const lipRing = new THREE.RingGeometry(pitR - 0.08, pitR + 0.48, 24);
      lipRing.rotateX(-Math.PI / 2);
      lipRing.translate(u.x, 0.466, u.z);
      applyPlanarWorldUVs(lipRing, METERS_PER_TILE_64);
      if (u.kind === 'INCINERATOR_PIT') {
        utilCharredRimGeos.push(normalizeForMerge(lipRing));
      } else {
        utilCollarHazardGeos.push(normalizeForMerge(lipRing));
      }

      // 6 radial structural buttress lugs around the pit mouth
      const lugCount = pitR >= 6.5 ? 6 : 4;
      for (let l = 0; l < lugCount; l++) {
        const ang = (l / lugCount) * Math.PI * 2 + Math.PI / lugCount;
        const bx = u.x + Math.cos(ang) * (pitR + 1.28);
        const bz = u.z + Math.sin(ang) * (pitR + 1.28);
        utilCollarConcreteGeos.push(makeBoxGeo(0.95, 0.42, 0.72, bx, 0.23, bz, -ang, METERS_PER_TILE_64));
      }

      if (u.kind === 'VENTILATION_SHAFT' || u.kind === 'TURBINE_WELL') {
        // Recessed central hub + pitched multi-blade industrial turbine fan at y = -1.8m
        const hubR = Math.max(0.9, pitR * 0.22);
        const hub = new THREE.CylinderGeometry(hubR * 0.85, hubR, 1.3, 14);
        hub.translate(u.x, -1.8, u.z);
        utilTurbineSteelGeos.push(normalizeForMerge(hub));

        const blades = u.bladeCount ?? 6;
        const bladeLen = Math.max(1.2, pitR * 0.92 - hubR * 0.6);
        for (let b = 0; b < blades; b++) {
          const ang = (b / blades) * Math.PI * 2;
          const blade = new THREE.BoxGeometry(bladeLen, 0.14, Math.max(0.75, pitR * 0.19));
          blade.rotateX(0.38); // Industrial aerodynamic pitch
          blade.translate(hubR * 0.5 + bladeLen * 0.5, 0, 0);
          blade.rotateY(ang);
          blade.translate(u.x, -1.8, u.z);
          applyWorldBoxProjectedUVs(blade, METERS_PER_TILE_64);
          utilTurbineSteelGeos.push(normalizeForMerge(blade));
        }

        // Safety cross-grate beams near y = -0.35m
        const span = pitR * 1.98;
        utilTurbineSteelGeos.push(makeBoxGeo(span, 0.22, 0.34, u.x, -0.35, u.z, 0, METERS_PER_TILE_64));
        utilTurbineSteelGeos.push(makeBoxGeo(0.34, 0.22, span, u.x, -0.35, u.z, 0, METERS_PER_TILE_64));
        utilTurbineSteelGeos.push(
          makeExtrudedRingGeo(pitR * 0.52, pitR * 0.58, 0.18, 20, u.x, -0.44, u.z, METERS_PER_TILE_64)
        );
      } else if (u.kind === 'INCINERATOR_PIT') {
        // Recessed glowing magma/ember slag floor at y = -4.5m (clamped above bottomY)
        const magmaY = Math.max(bottomY + 0.35, -4.5);
        const magmaDisc = new THREE.CircleGeometry(pitR * 0.94, 22);
        magmaDisc.rotateX(-Math.PI / 2);
        magmaDisc.translate(u.x, magmaY, u.z);
        utilMagmaGlowGeos.push(normalizeForMerge(magmaDisc));

        // Dark steel slag grate bars above magma at y = -1.2m
        const barSpacing = Math.max(1.25, pitR * 0.34);
        const barCount = Math.max(2, Math.floor((pitR * 0.78) / barSpacing));
        for (let b = -barCount; b <= barCount; b++) {
          const offset = b * barSpacing;
          const chord = Math.sqrt(Math.max(0.25, pitR * pitR - offset * offset)) * 1.95;
          utilTurbineSteelGeos.push(
            makeBoxGeo(chord, 0.24, 0.28, u.x, -1.2, u.z + offset, 0, METERS_PER_TILE_64)
          );
        }
        utilTurbineSteelGeos.push(makeBoxGeo(0.34, 0.28, pitR * 1.95, u.x, -1.24, u.z, 0, METERS_PER_TILE_64));
      }
    } else if (isCoolBasin) {
      const basinR = cutoutR;
      const basinDepth = 1.2;

      // Portal disc for y < 0 basin visibility
      const portal = new THREE.CircleGeometry(basinR - 0.04, 24);
      portal.rotateX(-Math.PI / 2);
      portal.translate(u.x, 0.008, u.z);
      utilPitPortalGeos.push(normalizeForMerge(portal));

      // Recessed y = -1.2m concrete basin walls & floor
      const basinWall = new THREE.CylinderGeometry(basinR, basinR, basinDepth, 24, 1, true);
      basinWall.translate(u.x, -basinDepth * 0.5, u.z);
      utilShaftWallGeos.push(normalizeForMerge(basinWall));

      const basinFloor = new THREE.CircleGeometry(basinR + 0.05, 22);
      basinFloor.rotateX(-Math.PI / 2);
      basinFloor.translate(u.x, -basinDepth, u.z);
      utilDeepFloorGeos.push(normalizeForMerge(basinFloor));

      // Dark teal/slate coolant liquid surface at y = -0.55m
      const coolantDisc = new THREE.CircleGeometry(basinR - 0.05, 24);
      coolantDisc.rotateX(-Math.PI / 2);
      coolantDisc.translate(u.x, -0.55, u.z);
      utilCoolantSurfaceGeos.push(normalizeForMerge(coolantDisc));

      // Metal walkway grate catwalk across basin at y = -0.12m
      utilTurbineSteelGeos.push(
        makeBoxGeo(basinR * 1.96, 0.14, 1.25, u.x, -0.12, u.z, 0, METERS_PER_TILE_64)
      );

      // Perimeter concrete coping ring + radial tie-down lugs
      utilCollarConcreteGeos.push(
        makeExtrudedRingGeo(basinR - 0.05, basinR + 0.78, 0.32, 24, u.x, 0.02, u.z, METERS_PER_TILE_64)
      );
      for (let l = 0; l < 4; l++) {
        const ang = (l / 4) * Math.PI * 2 + Math.PI / 4;
        utilCollarConcreteGeos.push(
          makeBoxGeo(
            0.7,
            0.34,
            0.55,
            u.x + Math.cos(ang) * (basinR + 0.85),
            0.19,
            u.z + Math.sin(ang) * (basinR + 0.85),
            -ang,
            METERS_PER_TILE_64
          )
        );
      }
    } else {
      // At-grade utilities (SUBSTATION_YARD, PIPE_MANIFOLD_HUB, CARGO_GANTRY_YARD):
      // Concrete equipment pads, grounded busbar trench grates & hazard perimeter markings
      const padOff = Math.max(2.2, Math.min(4.2, u.radius * 0.34));
      const padW = Math.max(2.4, Math.min(4.0, u.radius * 0.32));
      const padD = Math.max(1.8, Math.min(3.2, u.radius * 0.25));
      for (const side of [-1, 1]) {
        utilYardPadGeos.push(
          makeBoxGeo(padW, 0.16, padD, u.x + side * padOff, 0.108, u.z, 0, METERS_PER_TILE_64)
        );
        utilYardHazardGeos.push(
          makeFlatPlaneGeo(padW + 0.75, 0.36, u.x + side * padOff, 0.036, u.z + padD * 0.5 + 0.35, 0, METERS_PER_TILE_64)
        );
        utilYardHazardGeos.push(
          makeFlatPlaneGeo(padW + 0.75, 0.36, u.x + side * padOff, 0.036, u.z - padD * 0.5 - 0.35, 0, METERS_PER_TILE_64)
        );
      }
      // Central grounded busbar trench grates connecting equipment pads
      utilYardGrateGeos.push(
        makeBoxGeo(padOff * 2.2, 0.024, 0.75, u.x, 0.04, u.z, 0, METERS_PER_TILE_64)
      );
      utilYardGrateGeos.push(
        makeBoxGeo(0.75, 0.024, padD * 1.9, u.x, 0.04, u.z, 0, METERS_PER_TILE_64)
      );
    }
  }

  // Emit CITY_UTILITIES pools (pit interiors at renderOrder = -10, portal depth-blocker at -5, above-ground at 0)
  mergeAndAdd(ctx, utilApronGeos, compoundPlinthMat, true, false);
  mergeAndAdd(ctx, utilCollarConcreteGeos, weatheredConcreteMat, true, true);
  mergeAndAdd(ctx, utilCollarHazardGeos, hazardChevronMat, true, false);
  mergeAndAdd(ctx, utilYardPadGeos, weatheredConcreteMat, true, false);
  mergeAndAdd(ctx, utilYardGrateGeos, darkIronGrateMat, true, false);
  mergeAndAdd(ctx, utilYardHazardGeos, hazardChevronMat, true, false);

  if (utilCharredRimGeos.length > 0) {
    const charredMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x262220,
        map: pbrDarkSteel.map,
        bumpMap: pbrDarkSteel.bumpMap,
        bumpScale: 0.045,
        roughnessMap: pbrDarkSteel.roughnessMap,
        roughness: 0.9,
        metalness: 0.38,
        fovDimFactor: 0.35,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, utilCharredRimGeos, charredMat, true, false);
  }

  if (utilDeepFloorGeos.length > 0) {
    const voidMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x070a0f,
        roughness: 0.98,
        metalness: 0.05,
        fovDimFactor: 0.28,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, utilDeepFloorGeos, voidMat, false, false, -10);
  }
  if (utilShaftWallGeos.length > 0) {
    const shaftWallMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x454e5a,
        map: pbrConcrete.map,
        bumpMap: pbrConcrete.bumpMap,
        bumpScale: 0.05,
        roughnessMap: pbrConcrete.roughnessMap,
        roughness: 0.92,
        metalness: 0.15,
        side: THREE.BackSide,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, utilShaftWallGeos, shaftWallMat, false, false, -10);
  }
  if (utilShaftRibGeos.length > 0) {
    const shaftRibMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x3a4350,
        map: pbrDarkSteel.map,
        bumpMap: pbrDarkSteel.bumpMap,
        bumpScale: 0.035,
        roughnessMap: pbrDarkSteel.roughnessMap,
        roughness: 0.68,
        metalness: 0.55,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, utilShaftRibGeos, shaftRibMat, false, false, -10);
  }
  if (utilTurbineSteelGeos.length > 0) {
    mergeAndAdd(ctx, utilTurbineSteelGeos, darkSteelMat, false, false, -10);
  }
  if (utilMagmaGlowGeos.length > 0) {
    const magmaMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 1.15,
        roughness: 0.55,
        metalness: 0.1,
        fovDimFactor: 0.58,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, utilMagmaGlowGeos, magmaMat, false, false, -10);
  }
  if (utilCoolantSurfaceGeos.length > 0) {
    const coolantMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x0f3b4a,
        emissive: 0x0e4a5a,
        emissiveIntensity: 0.32,
        roughness: 0.18,
        metalness: 0.25,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, utilCoolantSurfaceGeos, coolantMat, false, false, -10);
  }
  if (utilPitPortalGeos.length > 0) {
    const portalMaskMat = ctx.tracker.trackMat(
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
      })
    );
    mergeAndAdd(ctx, utilPitPortalGeos, portalMaskMat, false, false, -5);
  }

  // ============================================================================
  // 4. OVERHEAD INFRASTRUCTURE (y > 4m, castShadow = true)
  // ============================================================================
  // 4a. Overhead Pipes (STEAM_CONDUIT / COOLANT_MAIN) & Elevated Monorail / Power-Truss Guideway (POWER_TRUSS)
  const conduitPipeGeos: THREE.BufferGeometry[] = [];
  const conduitTrussSteelGeos: THREE.BufferGeometry[] = [];
  const monorailGirderGeos: THREE.BufferGeometry[] = [];
  const monorailRailSteelGeos: THREE.BufferGeometry[] = [];
  const monorailBeaconGeos: THREE.BufferGeometry[] = [];

  for (const pipe of layout.overheadPipes) {
    for (let i = 0; i < pipe.points.length - 1; i++) {
      const a = pipe.points[i];
      const b = pipe.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const rotY = Math.atan2(-dz, dx);
      const midX = (a.x + b.x) * 0.5;
      const midZ = (a.z + b.z) * 0.5;

      if (pipe.kind === 'POWER_TRUSS') {
        // Elevated brutalist monorail / heavy power-truss guideway
        const girderW = Math.max(1.35, Math.min(2.2, pipe.width * 0.62));
        const girderH = 1.05;
        monorailGirderGeos.push(
          makeBoxGeo(len, girderH, girderW, midX, pipe.elevationY, midZ, rotY, METERS_PER_TILE_128)
        );
        // Twin side guide rails
        const railOff = girderW * 0.5 + 0.14;
        for (const side of [-1, 1]) {
          monorailRailSteelGeos.push(
            makeBoxGeo(
              len,
              0.22,
              0.22,
              midX + nx * side * railOff,
              pipe.elevationY + 0.18,
              midZ + nz * side * railOff,
              rotY,
              METERS_PER_TILE_64
            )
          );
          monorailRailSteelGeos.push(
            makeBoxGeo(
              len,
              0.16,
              0.18,
              midX + nx * side * railOff,
              pipe.elevationY - 0.34,
              midZ + nz * side * railOff,
              rotY,
              METERS_PER_TILE_64
            )
          );
        }
        // Cross-ties / insulator fins every ~2.5m
        for (let d = 1.5; d < len - 1.0; d += 2.5) {
          const px = a.x + ux * d;
          const pz = a.z + uz * d;
          monorailRailSteelGeos.push(
            makeBoxGeo(0.26, 0.24, girderW + 0.56, px, pipe.elevationY + girderH * 0.5 + 0.1, pz, rotY)
          );
          monorailRailSteelGeos.push(
            makeBoxGeo(0.22, girderH + 0.18, girderW + 0.34, px, pipe.elevationY, pz, rotY)
          );
        }
        // Subtle amber/corp guide beacons every ~10m
        for (let d = 5.0; d < len - 4.0; d += 10.0) {
          const px = a.x + ux * d;
          const pz = a.z + uz * d;
          for (const side of [-1, 1]) {
            monorailBeaconGeos.push(
              makeBoxGeo(
                0.75,
                0.14,
                0.12,
                px + nx * side * (girderW * 0.5 + 0.08),
                pipe.elevationY - 0.12,
                pz + nz * side * (girderW * 0.5 + 0.08),
                rotY
              )
            );
          }
        }
      } else {
        // STEAM_CONDUIT / COOLANT_MAIN: twin parallel main pipes + flange rings + steel truss spine + valve housings
        const rad = Math.max(0.38, Math.min(0.75, pipe.width * 0.22));
        const pairOff = rad * 1.32;

        for (const side of [-1, 1]) {
          const cyl = new THREE.CylinderGeometry(rad, rad, len, 10);
          cyl.rotateZ(Math.PI / 2);
          cyl.rotateY(rotY);
          cyl.translate(midX + nx * side * pairOff, pipe.elevationY, midZ + nz * side * pairOff);
          applyWorldBoxProjectedUVs(cyl, METERS_PER_TILE_64);
          conduitPipeGeos.push(normalizeForMerge(cyl));
        }

        // Underside steel support truss spine
        conduitTrussSteelGeos.push(
          makeBoxGeo(len, 0.28, pairOff * 1.4, midX, pipe.elevationY - rad - 0.18, midZ, rotY, METERS_PER_TILE_64)
        );

        // Flange rings & support yokes every ~4.0m
        for (let d = 2.0; d < len - 1.5; d += 4.0) {
          const px = a.x + ux * d;
          const pz = a.z + uz * d;
          for (const side of [-1, 1]) {
            const flange = new THREE.CylinderGeometry(rad * 1.28, rad * 1.28, 0.24, 10);
            flange.rotateZ(Math.PI / 2);
            flange.rotateY(rotY);
            flange.translate(px + nx * side * pairOff, pipe.elevationY, pz + nz * side * pairOff);
            conduitTrussSteelGeos.push(normalizeForMerge(flange));
          }
          // Cross-yoke cradle
          conduitTrussSteelGeos.push(
            makeBoxGeo(0.28, 0.34, pairOff * 2.5, px, pipe.elevationY - rad - 0.1, pz, rotY, METERS_PER_TILE_64)
          );
        }

        // Occasional valve housings every ~14m
        for (let d = 7.0; d < len - 6.0; d += 14.0) {
          const px = a.x + ux * d;
          const pz = a.z + uz * d;
          conduitTrussSteelGeos.push(
            makeBoxGeo(1.15, rad * 2.1, pairOff * 2.2, px, pipe.elevationY + 0.12, pz, rotY, METERS_PER_TILE_64)
          );
          const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.12, 10);
          wheel.translate(px, pipe.elevationY + rad + 0.45, pz);
          conduitTrussSteelGeos.push(normalizeForMerge(wheel));
        }
      }
    }
  }

  if (conduitPipeGeos.length > 0) {
    const pipeMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x8fa0b2,
        map: pipeTex,
        bumpMap: pipeBump,
        bumpScale: 0.04,
        roughnessMap: pipeRough,
        roughness: 0.68,
        metalness: 0.48,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, conduitPipeGeos, pipeMat, false, true);
  }
  mergeAndAdd(ctx, conduitTrussSteelGeos, darkSteelMat, false, true);
  mergeAndAdd(ctx, monorailGirderGeos, weatheredConcreteMat, true, true);
  mergeAndAdd(ctx, monorailRailSteelGeos, darkSteelMat, true, true);
  mergeAndAdd(ctx, monorailBeaconGeos, amberBeaconMat, false, false);

  // 4b. Overhead Tower-to-Tower Skybridges (Enclosed brutalist truss/corridor bridges, castShadow = true)
  const skybridgeCoreGeos: THREE.BufferGeometry[] = [];
  const skybridgeLouverGeos: THREE.BufferGeometry[] = [];
  const skybridgeTrussGeos: THREE.BufferGeometry[] = [];
  const skybridgeConduitGeos: THREE.BufferGeometry[] = [];
  const skybridgeParapetGeos: THREE.BufferGeometry[] = [];
  const skybridgeLightGeos: THREE.BufferGeometry[] = [];

  for (const sb of layout.skybridges ?? []) {
    const ux = Math.cos(sb.rotationY);
    const uz = -Math.sin(sb.rotationY);
    const nx = -uz;
    const nz = ux;
    const coreH = Math.max(2.4, sb.thickness);

    // Dark steel core enclosed corridor
    skybridgeCoreGeos.push(
      makeBoxGeo(sb.length, coreH, sb.width, sb.x, sb.elevationY, sb.z, sb.rotationY, METERS_PER_TILE_64)
    );

    // Recessed side window / louver bands + top parapet coping + underside corp light strips
    const sideOff = sb.width * 0.5;
    for (const side of [-1, 1]) {
      // Side louver / armored window band
      skybridgeLouverGeos.push(
        makeBoxGeo(
          Math.max(1.0, sb.length - 0.8),
          coreH * 0.44,
          0.18,
          sb.x + nx * side * (sideOff + 0.02),
          sb.elevationY + coreH * 0.06,
          sb.z + nz * side * (sideOff + 0.02),
          sb.rotationY,
          METERS_PER_TILE_64
        )
      );

      // Top parapet coping
      skybridgeParapetGeos.push(
        makeBoxGeo(
          sb.length + 0.2,
          0.48,
          0.34,
          sb.x + nx * side * (sideOff + 0.06),
          sb.elevationY + coreH * 0.5 + 0.22,
          sb.z + nz * side * (sideOff + 0.06),
          sb.rotationY,
          METERS_PER_TILE_64
        )
      );

      // Subtle corp-tinted side/underside warning light strip
      skybridgeLightGeos.push(
        makeBoxGeo(
          Math.max(1.0, sb.length - 1.4),
          0.12,
          0.1,
          sb.x + nx * side * (sideOff + 0.14),
          sb.elevationY - coreH * 0.36,
          sb.z + nz * side * (sideOff + 0.14),
          sb.rotationY
        )
      );

      // Twin underside conduit pipes
      const pipeLat = side * Math.max(0.55, sb.width * 0.28);
      const underPipe = new THREE.CylinderGeometry(0.22, 0.22, sb.length, 8);
      underPipe.rotateZ(Math.PI / 2);
      underPipe.rotateY(sb.rotationY);
      underPipe.translate(
        sb.x + nx * pipeLat,
        sb.elevationY - coreH * 0.5 - 0.28,
        sb.z + nz * pipeLat
      );
      applyWorldBoxProjectedUVs(underPipe, METERS_PER_TILE_64);
      skybridgeConduitGeos.push(normalizeForMerge(underPipe));
    }

    // Exterior vertical truss ribs every ~2.4m wrapping sides, roof & underside
    const ribStep = 2.4;
    const ribHalf = Math.floor((sb.length * 0.5 - 0.8) / ribStep);
    for (let r = -ribHalf; r <= ribHalf; r++) {
      const along = r * ribStep;
      const rx = sb.x + ux * along;
      const rz = sb.z + uz * along;
      // Side vertical columns
      for (const side of [-1, 1]) {
        skybridgeTrussGeos.push(
          makeBoxGeo(
            0.28,
            coreH + 0.42,
            0.34,
            rx + nx * side * (sideOff + 0.14),
            sb.elevationY + 0.05,
            rz + nz * side * (sideOff + 0.14),
            sb.rotationY,
            METERS_PER_TILE_64
          )
        );
      }
      // Roof & underside cross-girders
      skybridgeTrussGeos.push(
        makeBoxGeo(0.28, 0.28, sb.width + 0.52, rx, sb.elevationY + coreH * 0.5 + 0.14, rz, sb.rotationY)
      );
      skybridgeTrussGeos.push(
        makeBoxGeo(0.28, 0.3, sb.width + 0.52, rx, sb.elevationY - coreH * 0.5 - 0.15, rz, sb.rotationY)
      );
    }
  }

  mergeAndAdd(ctx, skybridgeCoreGeos, darkSteelMat, true, true);
  if (skybridgeLouverGeos.length > 0) {
    const louverMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: pbrLouver.hasCustom ? 0xb4c0ce : 0x26303d,
        map: pbrLouver.map,
        bumpMap: pbrLouver.bumpMap,
        bumpScale: 0.045,
        roughnessMap: pbrLouver.roughnessMap,
        emissive: corpTint,
        emissiveIntensity: 0.12,
        roughness: 0.65,
        metalness: 0.5,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, skybridgeLouverGeos, louverMat, true, true);
  }
  mergeAndAdd(ctx, skybridgeTrussGeos, darkSteelMat, true, true);
  mergeAndAdd(ctx, skybridgeParapetGeos, weatheredConcreteMat, true, true);
  if (skybridgeConduitGeos.length > 0) {
    const sbPipeMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x7a8a9c,
        map: pipeTex,
        bumpMap: pipeBump,
        bumpScale: 0.035,
        roughnessMap: pipeRough,
        roughness: 0.7,
        metalness: 0.5,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, skybridgeConduitGeos, sbPipeMat, false, true);
  }
  mergeAndAdd(ctx, skybridgeLightGeos, corpAccentMat, false, false);

  // ============================================================================
  // 5. RESERVED OBJECTIVE ANCHOR FLOOR RINGS
  // ============================================================================
  const anchorGeos: THREE.BufferGeometry[] = [];
  for (const anc of layout.objectiveAnchors) {
    const ring = new THREE.RingGeometry(Math.max(1.5, anc.radius - 0.55), anc.radius, 24);
    ring.rotateX(-Math.PI / 2);
    ring.translate(anc.x, 0.114, anc.z);
    anchorGeos.push(normalizeForMerge(ring));
  }
  if (anchorGeos.length > 0) {
    const ancMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xf43f5e,
        emissive: 0xbe123c,
        emissiveIntensity: 0.35,
        roughness: 0.6,
        metalness: 0.15,
        fovDimFactor: 0.45,
        sharedUniforms,
      })
    );
    mergeAndAdd(ctx, anchorGeos, ancMat, false, false);
  }

  // ============================================================================
  // 6. LIGHTWEIGHT POOLED STREET, GATE, PLAZA & UTILITY LIGHTS
  // ============================================================================
  for (const plaza of layout.plazas ?? []) {
    ctx.atmosphere.sodiumAnchors.push({ x: plaza.x, y: 7.5, z: plaza.z });
    ctx.atmosphere.vaultAnchors.push({ x: plaza.x, y: 6.5, z: plaza.z });
  }
  for (const cr of layout.crossings) {
    ctx.atmosphere.sodiumAnchors.push({ x: cr.x, y: 7.5, z: cr.z });
  }
  for (const cb of layout.cityBlocks) {
    for (const g of cb.gates ?? []) {
      if (g.kind === 'BREACH') {
        ctx.atmosphere.sodiumAnchors.push({ x: g.x, y: 6.0, z: g.z });
      } else {
        ctx.atmosphere.vaultAnchors.push({ x: g.x, y: 6.5, z: g.z });
      }
    }
  }
  for (const u of layout.cityUtilities) {
    if (u.kind === 'INCINERATOR_PIT') {
      ctx.atmosphere.sodiumAnchors.push({ x: u.x, y: 5.5, z: u.z });
    } else {
      ctx.atmosphere.vaultAnchors.push({ x: u.x, y: 6.5, z: u.z });
    }
  }
  for (const z of map.zones) {
    if (z.type === 'EXTRACTION_PAD') {
      ctx.atmosphere.sodiumAnchors.push({ x: z.x, y: 6.5, z: z.z });
    } else if (z.type === 'RD_VAULT') {
      ctx.atmosphere.vaultAnchors.push({ x: z.x, y: 6.0, z: z.z });
    }
  }

  const sodiumPoolCount = Math.min(4, ctx.atmosphere.sodiumAnchors.length);
  for (let i = 0; i < sodiumPoolCount; i++) {
    const pt = new THREE.PointLight(0xffb066, 28, 34, 1.5);
    ctx.group.add(pt);
    ctx.atmosphere.sodiumLightPool.push(pt);
  }
  const vaultPoolCount = Math.min(3, ctx.atmosphere.vaultAnchors.length);
  for (let i = 0; i < vaultPoolCount; i++) {
    const pt = new THREE.PointLight(corpTint, 22, 28, 1.5);
    ctx.group.add(pt);
    ctx.atmosphere.vaultLightPool.push(pt);
  }
}
