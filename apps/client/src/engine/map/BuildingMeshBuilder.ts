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
  SIDEWALK_HEIGHT_M,
  type MapResourceTracker,
  type PartSpec,
} from './MeshGeometryUtils.js';
import type { OcclusionCutawaySystem } from './OcclusionCutawaySystem.js';

export interface BuildingMeshBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
  cutaway: OcclusionCutawaySystem;
}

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

export function composeBuildingParts(
  assetLoader: AssetLoader | undefined,
  block: MapColliderBlock,
  shadeHex: number,
  isShowcase: boolean
): PartSpec[] {
  const parts: PartSpec[] = [];
  const w = block.width;
  const d = block.depth;
  const h = block.visualHeight;
  // Build all parts in local building space centered at (0, 0), then transform by (x, z, rotationY) at the end.
  const cx = 0;
  const cz = 0;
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

  const isWallArchetype =
    arch.includes('wall') ||
    arch.includes('bulkhead') ||
    arch.includes('blockade') ||
    arch.includes('convoy') ||
    arch.includes('quarantine') ||
    Math.min(w, d) < 3.6;

  if (isWallArchetype) {
    // Brutalist perimeter / compound / bulkhead / blockade wall slab with subtle coping
    const isBulkhead = arch.includes('bulkhead');
    const isConvoy = arch.includes('convoy');
    const mainPool = isBulkhead
      ? POOL_DARK_STEEL
      : isConvoy
        ? POOL_RUST_ALLOY
        : POOL_CONCRETE;
    const capH = Math.min(0.3, h * 0.12);
    const bodyH = Math.max(0.5, h - capH);
    pushBox(mainPool, 0, bodyH * 0.5, 0, w, bodyH, d, mainPool === POOL_CONCRETE);
    pushBox(POOL_ROOF, 0, bodyH + capH * 0.5, 0, w + 0.04, capH, d + 0.04, false, false);
    if (isBulkhead) {
      pushBox(POOL_ACCENT_CRIMSON, 0, h * 0.82, 0, w - 0.1, 0.28, d + 0.08, false, false);
    }
  } else if (!isShowcase || arch === 'demo_building' || arch === 'demo_hq') {
    // Phase 4B gray-box building massing with human-scale architectural datum (y = 0..12m+)
    // Strictly bounded within [w x d] so physics OBB colliders and 0.12m wing seams never clip or z-fight.
    const isHq = arch === 'demo_hq';
    const bodyPool = isHq ? POOL_DARK_STEEL : POOL_CONCRETE;
    const framePool = isHq ? POOL_ALLOY : POOL_DARK_STEEL;
    const doorPool = isHq ? POOL_RUST_ALLOY : POOL_DARK_STEEL;
    const minSide = Math.min(w, d);

    if (h >= 12.0 && minSide >= 5.5) {
      // Multi-story skyscraper / megablock:
      // 1. Ground-floor lobby/concourse plinth (0..4.6m) + structural cornice belt (4.6..4.88m)
      const plinthH = 4.6;
      const corniceH = 0.28;
      const plinthTop = plinthH + corniceH;
      const capH = 0.44;
      const shaftH = Math.max(1.0, h - plinthTop - capH);
      const shaftMidY = plinthTop + shaftH * 0.5;

      pushBox(bodyPool, 0, plinthH * 0.5, 0, w - 0.1, plinthH, d - 0.1, !isHq);
      pushBox(POOL_ALLOY, 0, plinthH + corniceH * 0.5, 0, w - 0.02, corniceH, d - 0.02);

      // 2. Recessed upper shaft (0.26m setback per face creates 3D structural shadow bays)
      pushBox(bodyPool, 0, shaftMidY, 0, w - 0.52, shaftH, d - 0.52, !isHq);

      // 3. Full-height corner mega-piers flush with [w x d]
      const pierS = minSide >= 16.0 ? 0.82 : 0.58;
      addCornerBeams(w, d, h - capH, pierS, framePool);

      // 4. Intermediate vertical structural pilasters every ~11.5m along X and Z facades
      const pilSpacing = 11.5;
      const xBays = Math.max(1, Math.round(w / pilSpacing));
      if (xBays >= 2) {
        for (let i = 1; i < xBays; i++) {
          const px = -w * 0.5 + (w * i) / xBays;
          pushBox(framePool, px, shaftMidY, 0, 0.52, shaftH, d - 0.04);
        }
      }
      const zBays = Math.max(1, Math.round(d / pilSpacing));
      if (zBays >= 2) {
        for (let i = 1; i < zBays; i++) {
          const pz = -d * 0.5 + (d * i) / zBays;
          pushBox(framePool, 0, shaftMidY, pz, w - 0.04, shaftH - 0.02, 0.52);
        }
      }

      // 5. Horizontal 4.2m floor-spandrel bands (projects 0.17m from shaft, recessed 0.07m inside pilasters)
      const storyPitch = 4.2;
      const maxSpandrelY = Math.min(h - 2.0, 35.0);
      for (let sy = plinthTop + storyPitch; sy <= maxSpandrelY; sy += storyPitch) {
        pushBox(POOL_ALLOY, 0, sy, 0, w - 0.18, 0.22, d - 0.18, false, false);
      }

      // 6. Street-level human/cargo armored blast-door portals (2.6m wide x 3.15m tall vs 1.56m player)
      const doorW = 2.6;
      const doorH = 3.15;
      const lintelH = 0.28;
      if (w >= 12.0) {
        const portalStep = Math.max(1, Math.floor(xBays / 2));
        for (let bi = 0; bi < xBays; bi += portalStep) {
          const bx = -w * 0.5 + ((bi + 0.5) * w) / xBays;
          if (Math.abs(bx) + doorW * 0.5 + 0.5 > w * 0.5 - pierS) continue;
          for (const sz of [-1, 1]) {
            pushBox(doorPool, bx, doorH * 0.5, sz * (d * 0.5 - 0.04), doorW, doorH, 0.06, false, false);
            pushBox(
              POOL_ALLOY,
              bx,
              doorH + lintelH * 0.5,
              sz * (d * 0.5 - 0.025),
              doorW + 0.56,
              lintelH,
              0.09,
              false,
              false
            );
          }
        }
      }
      if (d >= 14.0) {
        const portalStep = Math.max(1, Math.floor(zBays / 2));
        for (let bi = 0; bi < zBays; bi += portalStep) {
          const bz = -d * 0.5 + ((bi + 0.5) * d) / zBays;
          if (Math.abs(bz) + doorW * 0.5 + 0.5 > d * 0.5 - pierS) continue;
          for (const sx of [-1, 1]) {
            pushBox(doorPool, sx * (w * 0.5 - 0.04), doorH * 0.5, bz, 0.06, doorH, doorW, false, false);
            pushBox(
              POOL_ALLOY,
              sx * (w * 0.5 - 0.025),
              doorH + lintelH * 0.5,
              bz,
              0.09,
              lintelH,
              doorW + 0.56,
              false,
              false
            );
          }
        }
      }

      // 7. Roof cap
      pushBox(
        POOL_ROOF,
        0,
        h - capH * 0.5,
        0,
        Math.max(0.4, w - 0.24),
        capH,
        Math.max(0.4, d - 0.24),
        false,
        false
      );
    } else if (minSide >= 4.8) {
      // Intentional 1-story auxiliary outbuilding / dispatch gatehouse (4.5-6.0m, visible recessed roof)
      const bodyH = Math.max(0.8, h - 0.44);
      pushBox(bodyPool, 0, bodyH * 0.5, 0, w - 0.12, bodyH, d - 0.12, !isHq);
      addCornerBeams(w, d, bodyH, 0.36, framePool);
      addParapetAndRoof(w, d, h, 0.44, 0.3, bodyPool, !isHq);
      if (Math.max(w, d) >= 8.0 && h >= 4.2) {
        const alongX = w >= d;
        const doorH = Math.min(2.85, bodyH - 0.5);
        if (alongX) {
          pushBox(doorPool, 0, doorH * 0.5, d * 0.5 - 0.04, 2.4, doorH, 0.06, false, false);
        } else {
          pushBox(doorPool, w * 0.5 - 0.04, doorH * 0.5, 0, 0.06, doorH, 2.4, false, false);
        }
      }
    } else {
      // Compact gantry support pier (e.g. 2.4m x 2.4m)
      const capH = 0.32;
      const bodyH = Math.max(0.5, h - capH);
      pushBox(bodyPool, 0, bodyH * 0.5, 0, w, bodyH, d, !isHq);
      pushBox(
        POOL_ROOF,
        0,
        bodyH + capH * 0.5,
        0,
        Math.max(0.4, w - 0.2),
        capH,
        Math.max(0.4, d - 0.2),
        false,
        false
      );
    }
  } else if (arch === 'brutalist_tower_b') {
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
    pushRooftopGLB(assetLoader, parts, 'roof_hvac', cx - t3W * 0.16, deckTop, cz, t3W * 0.42, 0.9, t3D * 0.42, 0);
    pushRooftopGLB(assetLoader, 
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
    pushRooftopGLB(assetLoader, 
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
    pushRooftopGLB(assetLoader, 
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
    pushRooftopGLB(assetLoader, 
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
    pushRooftopGLB(assetLoader, 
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
    pushRooftopGLB(assetLoader, 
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
        pushRooftopGLB(assetLoader, 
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
      pushRooftopGLB(assetLoader, parts, 'roof_tank', cx, h + 0.07, cz, r * 1.15, 1.05, r * 1.15, 0);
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
    pushRooftopGLB(assetLoader, 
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
    pushRooftopGLB(assetLoader, 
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

    pushRooftopGLB(assetLoader, parts, 'roof_hvac', cx - w * 0.16, deckTop, cz - d * 0.08, 2.0, 1.1, 1.7, 0);
    pushRooftopGLB(assetLoader, parts, 'roof_tank', cx + w * 0.18, deckTop, cz + d * 0.1, 1.6, 1.0, 1.6, 0);
    stencilZ = d * 0.5 - coreInset * 0.5 + 0.02;
    stencilMaxY = Math.min(bodyH * 0.25, 2.2);
  }

  // Place varied asymmetric stencils only in Showcase mode (Phase 4B uses clean demo grayboxes)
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
    pushStencil(lx, Math.max(1.2, stencilMaxY), stencilZ, sw, sh, 0, texIdx);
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

  ctx.cutaway.sharedStencilMats = wallDecalTextures.map((tex) =>
    ctx.tracker.trackMat(createNoirDecalMaterial(tex, sharedUniforms, { fovDimFactor: 0.36 }))
  );
  ctx.cutaway.makeGhostMat = (poolIdx, shadeIdx) => makePoolMaterial(poolIdx, shadeIdx, true);
  ctx.cutaway.makeGhostStencilMat = (texIdx: number) =>
    ctx.tracker.trackMat(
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

  // Group 0.12m-seam-joined building wings (stepped podium+tower, fused L-shaped composite blocks)
  // so touching wings of one Hong Kong complex share a unified concrete tint instead of looking fragmented.
  const nWalls = fullWalls.length;
  const shadeParent = new Int32Array(nWalls);
  for (let i = 0; i < nWalls; i++) shadeParent[i] = i;
  const findShadeRoot = (x: number): number => {
    while (shadeParent[x] !== x) {
      shadeParent[x] = shadeParent[shadeParent[x]];
      x = shadeParent[x];
    }
    return x;
  };
  if (!isShowcase) {
    const paddedWalls = fullWalls.map((b) => {
      const aabb = getBlockAABB(b);
      const obb = getBlockOBB(b);
      return {
        meshId: b.meshId,
        aabb,
        paddedObb: { ...obb, halfW: obb.halfW + 0.22, halfD: obb.halfD + 0.22 },
      };
    });
    for (let i = 0; i < nWalls; i++) {
      const wi = paddedWalls[i];
      if (wi.meshId !== 'demo_building' && wi.meshId !== 'demo_hq') continue;
      for (let j = i + 1; j < nWalls; j++) {
        const wj = paddedWalls[j];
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
          const ri = findShadeRoot(i);
          const rj = findShadeRoot(j);
          if (ri !== rj) shadeParent[rj] = ri;
        }
      }
    }
  }

  for (let i = 0; i < nWalls; i++) {
    const b = fullWalls[i];
    const shadeRootBlock = fullWalls[findShadeRoot(i)];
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
