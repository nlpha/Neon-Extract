import * as THREE from 'three';
import type { AssetLoader } from '../AssetLoader.js';
import {
  applyWorldBoxProjectedUVs,
  extractGLBMetrics,
  getPoolMetersPerTile,
  mapGlbMaterialToPool,
  POOL_ACCENT_AMBER,
  POOL_ACCENT_CRIMSON,
  POOL_ACCENT_TEAL,
  POOL_ACCENT_TEAL_OCT,
  POOL_ALLOY,
  POOL_BONE_CONCRETE,
  POOL_BONE_CYL,
  POOL_CONCRETE,
  POOL_DARK_STEEL,
  POOL_DARK_STEEL_OCT,
  POOL_LOUVER,
  POOL_OCTAGON,
  POOL_PIPE,
  POOL_ROOF,
  POOL_RUST_ALLOY,
  POOL_STENCIL,
  type PartSpec,
} from './MeshGeometryUtils.js';

export interface StencilPlacement {
  stencilZ: number;
  stencilMaxY: number;
  stencilSpanW: number;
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
    .multiply(
      new THREE.Matrix4().makeTranslation(-metrics.center.x, -metrics.minY, -metrics.center.z)
    );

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

export class BuildingPartCollector {
  public readonly parts: PartSpec[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor(
    private readonly assetLoader: AssetLoader | undefined,
    private readonly shadeHex: number
  ) {}

  public pushBox(
    poolIdx: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    useShade = false,
    castShadow?: boolean
  ): void {
    this.dummy.position.set(lx, ly, lz);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.updateMatrix();
    this.parts.push({
      poolIdx,
      matrix: this.dummy.matrix.clone(),
      shadeHex: useShade ? this.shadeHex : undefined,
      castShadow,
    });
  }

  public pushCyl(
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
  ): void {
    this.dummy.position.set(lx, ly, lz);
    this.dummy.rotation.set(rotX, rotY, rotZ);
    this.dummy.scale.set(radius * 2, length, radius * 2);
    this.dummy.updateMatrix();
    this.parts.push({
      poolIdx,
      matrix: this.dummy.matrix.clone(),
      shadeHex: useShade ? this.shadeHex : undefined,
      castShadow,
      cylRadius: radius,
      cylHeight: length,
    });
  }

  public pushStencil(
    lx: number,
    ly: number,
    lz: number,
    sw: number,
    sh: number,
    rotY: number,
    texIdx: number
  ): void {
    this.dummy.position.set(lx, ly, lz);
    this.dummy.rotation.set(0, rotY, 0);
    this.dummy.scale.set(sw, sh, 1);
    this.dummy.updateMatrix();
    this.parts.push({
      poolIdx: POOL_STENCIL,
      matrix: this.dummy.matrix.clone(),
      castShadow: false,
      stencilTexIdx: texIdx,
    });
  }

  public pushRooftopGLB(
    glbId: string,
    lx: number,
    ly: number,
    lz: number,
    targetW: number,
    targetH: number,
    targetD: number,
    rotY = 0
  ): void {
    pushRooftopGLB(this.assetLoader, this.parts, glbId, lx, ly, lz, targetW, targetH, targetD, rotY);
  }

  public addParapetAndRoof(
    rw: number,
    rd: number,
    topY: number,
    parapetH = 0.58,
    parapetThick = 0.42,
    wallPool = POOL_CONCRETE,
    useShade = true
  ): number {
    const capH = 0.08;
    const wallH = Math.max(0.2, parapetH - capH);
    const wallY = topY - capH - wallH * 0.5;
    const deckY = topY - parapetH * 0.58;
    this.pushBox(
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
    this.pushBox(wallPool, 0, wallY, -rd * 0.5 + parapetThick * 0.5, rw - 0.02, wallH, parapetThick, useShade);
    this.pushBox(wallPool, 0, wallY, rd * 0.5 - parapetThick * 0.5, rw - 0.02, wallH, parapetThick, useShade);
    this.pushBox(
      wallPool,
      -rw * 0.5 + parapetThick * 0.5,
      wallY,
      0,
      parapetThick,
      wallH,
      Math.max(0.2, rd - parapetThick * 2 - 0.02),
      useShade
    );
    this.pushBox(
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
    this.pushBox(POOL_ALLOY, 0, capY, -rd * 0.5 + parapetThick * 0.5, rw, capH, parapetThick + 0.02);
    this.pushBox(POOL_ALLOY, 0, capY, rd * 0.5 - parapetThick * 0.5, rw, capH, parapetThick + 0.02);
    this.pushBox(
      POOL_ALLOY,
      -rw * 0.5 + parapetThick * 0.5,
      capY,
      0,
      parapetThick + 0.02,
      capH,
      Math.max(0.2, rd - parapetThick * 2 - 0.06)
    );
    this.pushBox(
      POOL_ALLOY,
      rw * 0.5 - parapetThick * 0.5,
      capY,
      0,
      parapetThick + 0.02,
      capH,
      Math.max(0.2, rd - parapetThick * 2 - 0.06)
    );
    return deckY + 0.07;
  }

  public addCornerBeams(
    bw: number,
    bd: number,
    beamH: number,
    beamSize = 0.48,
    poolIdx = POOL_ALLOY
  ): void {
    const ox = bw * 0.5 - beamSize * 0.5;
    const oz = bd * 0.5 - beamSize * 0.5;
    const bh = beamH - 0.04;
    const by = bh * 0.5;
    this.pushBox(poolIdx, -ox, by, -oz, beamSize, bh, beamSize);
    this.pushBox(poolIdx, ox, by, -oz, beamSize, bh, beamSize);
    this.pushBox(poolIdx, -ox, by, oz, beamSize, bh, beamSize);
    this.pushBox(poolIdx, ox, by, oz, beamSize, bh, beamSize);
  }
}

export function buildWallArchetype(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number,
  arch: string
): void {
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
  c.pushBox(mainPool, 0, bodyH * 0.5, 0, w, bodyH, d, mainPool === POOL_CONCRETE);
  c.pushBox(POOL_ROOF, 0, bodyH + capH * 0.5, 0, w + 0.04, capH, d + 0.04, false, false);
  if (isBulkhead) {
    c.pushBox(POOL_ACCENT_CRIMSON, 0, h * 0.82, 0, w - 0.1, 0.28, d + 0.08, false, false);
  }
}

export function buildModernTowerOrOutbuilding(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number,
  isHq: boolean
): void {
  // Strictly bounded within [w x d] so physics OBB colliders and 0.12m wing seams never clip or z-fight.
  const bodyPool = isHq ? POOL_DARK_STEEL : POOL_CONCRETE;
  const framePool = isHq ? POOL_ALLOY : POOL_DARK_STEEL;
  const minSide = Math.min(w, d);

  if (h >= 12.0 && minSide >= 5.5) {
    const plinthH = 4.6;
    const corniceH = 0.28;
    const plinthTop = plinthH + corniceH;
    const capH = 0.44;
    const shaftH = Math.max(1.0, h - plinthTop - capH);
    const shaftMidY = plinthTop + shaftH * 0.5;

    c.pushBox(bodyPool, 0, plinthH * 0.5, 0, w - 0.1, plinthH, d - 0.1, !isHq);
    c.pushBox(POOL_ALLOY, 0, plinthH + corniceH * 0.5, 0, w - 0.02, corniceH, d - 0.02);

    // 2. Recessed upper shaft (0.26m setback per face creates 3D structural shadow bays)
    c.pushBox(bodyPool, 0, shaftMidY, 0, w - 0.52, shaftH, d - 0.52, !isHq);

    // 3. Full-height corner mega-piers flush with [w x d]
    const pierS = minSide >= 16.0 ? 0.82 : 0.58;
    c.addCornerBeams(w, d, h - capH, pierS, framePool);

    // 4. Intermediate vertical structural pilasters every ~11.5m along X and Z facades
    const pilSpacing = 11.5;
    const xBays = Math.max(1, Math.round(w / pilSpacing));
    if (xBays >= 2) {
      for (let i = 1; i < xBays; i++) {
        const px = -w * 0.5 + (w * i) / xBays;
        c.pushBox(framePool, px, shaftMidY, 0, 0.52, shaftH, d - 0.04);
      }
    }
    const zBays = Math.max(1, Math.round(d / pilSpacing));
    if (zBays >= 2) {
      for (let i = 1; i < zBays; i++) {
        const pz = -d * 0.5 + (d * i) / zBays;
        c.pushBox(framePool, 0, shaftMidY, pz, w - 0.04, shaftH - 0.02, 0.52);
      }
    }

    // 5. Horizontal 4.2m floor-spandrel bands (projects 0.17m from shaft, recessed 0.07m inside pilasters)
    const storyPitch = 4.2;
    const maxSpandrelY = h - 2.0;
    for (let sy = plinthTop + storyPitch; sy <= maxSpandrelY; sy += storyPitch) {
      c.pushBox(POOL_ALLOY, 0, sy, 0, w - 0.18, 0.22, d - 0.18, false, false);
    }

    // 6. Sealed quarantine blast-shutters on non-enterable skyscrapers (distinct from active sliding doors)
    const doorW = 2.5;
    const doorH = 3.05;
    const lintelH = 0.28;
    if (w >= 12.0) {
      const portalStep = Math.max(1, Math.floor(xBays / 2));
      for (let bi = 0; bi < xBays; bi += portalStep) {
        const bx = -w * 0.5 + ((bi + 0.5) * w) / xBays;
        if (Math.abs(bx) + doorW * 0.5 + 0.5 > w * 0.5 - pierS) continue;
        for (const sz of [-1, 1]) {
          c.pushBox(POOL_DARK_STEEL, bx, doorH * 0.5, sz * (d * 0.5 - 0.045), doorW, doorH, 0.05, false, false);
          for (const barY of [1.05, 2.05]) {
            c.pushBox(POOL_ALLOY, bx, barY, sz * (d * 0.5 - 0.015), doorW + 0.36, 0.22, 0.09, false, false);
          }
          c.pushBox(
            framePool,
            bx,
            doorH + lintelH * 0.5,
            sz * (d * 0.5 - 0.025),
            doorW + 0.52,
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
          c.pushBox(POOL_DARK_STEEL, sx * (w * 0.5 - 0.045), doorH * 0.5, bz, 0.05, doorH, doorW, false, false);
          for (const barY of [1.05, 2.05]) {
            c.pushBox(POOL_ALLOY, sx * (w * 0.5 - 0.015), barY, bz, 0.09, 0.22, doorW + 0.36, false, false);
          }
          c.pushBox(
            framePool,
            sx * (w * 0.5 - 0.025),
            doorH + lintelH * 0.5,
            bz,
            0.09,
            lintelH,
            doorW + 0.52,
            false,
            false
          );
        }
      }
    }

    // 7. Roof cap
    c.pushBox(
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
    c.pushBox(bodyPool, 0, bodyH * 0.5, 0, w - 0.12, bodyH, d - 0.12, !isHq);
    c.addCornerBeams(w, d, bodyH, 0.36, framePool);
    c.addParapetAndRoof(w, d, h, 0.44, 0.3, bodyPool, !isHq);
    if (Math.max(w, d) >= 8.0 && h >= 4.2) {
      const alongX = w >= d;
      const doorH = Math.min(2.85, bodyH - 0.5);
      if (alongX) {
        c.pushBox(POOL_DARK_STEEL, 0, doorH * 0.5, d * 0.5 - 0.045, 2.3, doorH, 0.05, false, false);
        c.pushBox(POOL_ALLOY, 0, doorH * 0.5, d * 0.5 - 0.015, 2.6, 0.2, 0.08, false, false);
      } else {
        c.pushBox(POOL_DARK_STEEL, w * 0.5 - 0.045, doorH * 0.5, 0, 0.05, doorH, 2.3, false, false);
        c.pushBox(POOL_ALLOY, w * 0.5 - 0.015, doorH * 0.5, 0, 0.08, 0.2, 2.6, false, false);
      }
    }
  } else {
    // Compact gantry support pier (e.g. 2.4m x 2.4m)
    const capH = 0.32;
    const bodyH = Math.max(0.5, h - capH);
    c.pushBox(bodyPool, 0, bodyH * 0.5, 0, w, bodyH, d, !isHq);
    c.pushBox(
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
}

export function buildBrutalistTowerB(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  const tier1H = h * 0.44;
  const tier2H = h * 0.34;
  const tier3H = Math.max(1.8, h - tier1H - tier2H);
  const t2W = w * 0.78;
  const t2D = d * 0.78;
  const t3W = w * 0.52;
  const t3D = d * 0.52;

  const t1BodyH = tier1H - 0.2;
  c.pushBox(POOL_DARK_STEEL, 0, t1BodyH * 0.5, 0, w - 0.16, t1BodyH, d - 0.16);
  c.addCornerBeams(w, d, t1BodyH, 0.54, POOL_ALLOY);
  c.pushBox(POOL_ALLOY, 0, t1BodyH + 0.1, 0, w - 0.02, 0.2, d - 0.02);

  const t2Base = tier1H;
  const t2BodyH = tier2H - 0.18;
  const t2Top = t2Base + tier2H;
  c.pushBox(POOL_CONCRETE, 0, t2Base + t2BodyH * 0.5, 0, t2W - 0.18, t2BodyH, t2D - 0.18, true);
  const ribH = t2BodyH - 0.04;
  for (const s of [-1, 1]) {
    c.pushBox(POOL_ALLOY, s * (t2W * 0.5 - 0.19), t2Base + ribH * 0.5, 0, 0.34, ribH, t2D * 0.62, false, false);
    c.pushBox(POOL_ALLOY, 0, t2Base + ribH * 0.5, s * (t2D * 0.5 - 0.19), t2W * 0.62, ribH, 0.34, false, false);
  }
  c.pushBox(POOL_ALLOY, 0, t2Top - 0.09, 0, t2W, 0.18, t2D);

  const t3Base = t2Top;
  const t3BodyH = Math.max(1.2, tier3H - 0.18);
  c.pushBox(POOL_DARK_STEEL, 0, t3Base + t3BodyH * 0.5, 0, t3W - 0.06, t3BodyH, t3D - 0.06);
  const deckTop = c.addParapetAndRoof(t3W, t3D, h, 0.45, 0.32, POOL_DARK_STEEL, false);
  c.pushRooftopGLB('roof_hvac', -t3W * 0.16, deckTop, 0, t3W * 0.42, 0.9, t3D * 0.42, 0);
  c.pushRooftopGLB('roof_chimney', t3W * 0.2, deckTop, -t3D * 0.15, 0.75, 1.8, 0.75, 0);
  c.pushBox(POOL_ACCENT_CRIMSON, t3W * 0.2, deckTop + 1.85, -t3D * 0.15, 0.18, 0.14, 0.18, false, false);
  return {
    stencilZ: d * 0.5 - 0.06,
    stencilMaxY: Math.min(t1BodyH * 0.45, 2.8),
  };
}

export function buildCorpBlock(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  const plinthH = Math.min(2.0, h * 0.25);
  const hallH = Math.max(3.2, h - plinthH - 0.55);
  const alongX = w >= d;

  c.pushBox(POOL_CONCRETE, 0, plinthH * 0.5, 0, w - 0.12, plinthH, d - 0.12, true);
  c.pushBox(POOL_ALLOY, 0, plinthH + 0.08, 0, w, 0.16, d);

  const hallBase = plinthH + 0.16;
  const hallSpanH = hallH - 0.16;
  c.pushBox(POOL_RUST_ALLOY, 0, hallBase + hallSpanH * 0.5, 0, w - 0.24, hallSpanH, d - 0.24);
  c.pushBox(
    POOL_LOUVER,
    0,
    hallBase + hallSpanH * 0.52,
    0,
    w - 0.14,
    Math.min(1.1, hallSpanH * 0.34),
    d - 0.14,
    false,
    false
  );

  const pilH = Math.max(1.2, hallSpanH - 0.08);
  const pilCount = (alongX ? w : d) >= 12 ? 3 : 2;
  for (let i = 0; i < pilCount; i++) {
    const pos =
      pilCount === 2
        ? (i === 0 ? -1 : 1) * ((alongX ? w : d) * 0.34)
        : (i - 1) * ((alongX ? w : d) * 0.36);
    if (alongX) {
      c.pushBox(POOL_ALLOY, pos, hallBase + pilH * 0.5, 0, 0.44, pilH, d - 0.02, false, false);
    } else {
      c.pushBox(POOL_ALLOY, 0, hallBase + pilH * 0.5, pos, w - 0.02, pilH, 0.44, false, false);
    }
  }

  const roofTop = plinthH + hallH + 0.55;
  const deckTop = c.addParapetAndRoof(w, d, roofTop, 0.55, 0.38, POOL_DARK_STEEL, false);
  // Recessed skylight/ducting spine + GLB HVAC & twin exhaust chimneys
  c.pushBox(
    POOL_ALLOY,
    0,
    deckTop + 0.22,
    0,
    alongX ? w * 0.65 : 1.1,
    0.44,
    alongX ? 1.1 : d * 0.65
  );
  c.pushBox(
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
  c.pushRooftopGLB(
    'roof_hvac',
    alongX ? -unitOff : 0,
    deckTop,
    alongX ? 0 : -unitOff,
    2.2,
    1.2,
    1.8,
    alongX ? 0 : Math.PI * 0.5
  );
  c.pushRooftopGLB(
    'roof_chimney',
    alongX ? unitOff : 0,
    deckTop,
    alongX ? 0 : unitOff,
    1.0,
    1.8,
    1.0,
    0
  );
  return {
    stencilZ: d * 0.5 - 0.04,
    stencilMaxY: Math.min(plinthH * 0.52, 1.35),
  };
}

export function buildServerMonolith(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  const bodyH = h - 0.62;
  c.pushBox(POOL_DARK_STEEL, 0, bodyH * 0.5, 0, w - 0.28, bodyH, d - 0.28);
  c.addCornerBeams(w, d, bodyH - 0.04, 0.5, POOL_ALLOY);

  const finH = bodyH - 0.08;
  const finSpan = w >= d ? w : d;
  const finSteps = finSpan >= 12 ? 4 : 3;
  for (let i = 0; i < finSteps; i++) {
    const t = (i / (finSteps - 1) - 0.5) * 0.62;
    if (w >= d) {
      c.pushBox(POOL_ALLOY, w * t, finH * 0.5, 0, 0.32, finH, d - 0.02, false, false);
    } else {
      c.pushBox(POOL_ALLOY, 0, finH * 0.5, d * t, w - 0.02, finH, 0.32, false, false);
    }
  }

  const bandY = Math.min(bodyH * 0.52, 3.8);
  c.pushBox(POOL_LOUVER, 0, bandY, 0, w - 0.18, 1.7, d - 0.18, false, false);
  c.pushBox(POOL_ACCENT_TEAL, 0, bandY, 0, w - 0.1, 0.16, d - 0.1, false, false);

  const deckTop = c.addParapetAndRoof(w, d, h, 0.62, 0.4, POOL_DARK_STEEL, false);
  const alongX = w >= d;
  const drumOff = (alongX ? d : w) * 0.18;
  const drumLen = Math.max(2.2, (alongX ? w : d) * 0.58);
  for (const s of [-1, 1]) {
    c.pushCyl(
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
  c.pushRooftopGLB(
    'roof_hvac',
    alongX ? -w * 0.2 : 0,
    deckTop,
    alongX ? 0 : -d * 0.2,
    1.9,
    1.1,
    1.6,
    0
  );
  return {
    stencilZ: d * 0.5 - 0.12,
    stencilMaxY: Math.min(bodyH * 0.24, 2.2),
  };
}

export function buildIndustrialRelay(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  // Grounded armored substation bunker + recessed mechanical well + low-profile pipes & GLB HVAC/vents
  const lowerH = Math.max(4.0, h * 0.62);
  const upperH = Math.max(2.2, h - lowerH);
  const lowerBodyH = lowerH - 0.18;

  c.pushBox(POOL_CONCRETE, 0, lowerBodyH * 0.5, 0, w - 0.2, lowerBodyH, d - 0.2, true);
  c.addCornerBeams(w, d, lowerBodyH, 0.52, POOL_DARK_STEEL);
  c.pushBox(POOL_ALLOY, 0, lowerBodyH + 0.09, 0, w, 0.18, d);

  const upW = w * 0.84;
  const upD = d * 0.84;
  const upBodyH = Math.max(1.4, upperH - 0.55);
  c.pushBox(POOL_RUST_ALLOY, 0, lowerH + upBodyH * 0.5, 0, upW - 0.16, upBodyH, upD - 0.16);
  c.pushBox(
    POOL_LOUVER,
    0,
    lowerH + upBodyH * 0.5,
    0,
    upW - 0.08,
    Math.min(1.0, upBodyH * 0.55),
    upD - 0.08,
    false,
    false
  );
  c.pushBox(POOL_ACCENT_AMBER, 0, lowerH + upBodyH - 0.14, 0, upW - 0.04, 0.12, upD - 0.04, false, false);

  const deckTop = c.addParapetAndRoof(upW, upD, h, 0.55, 0.36, POOL_DARK_STEEL, false);
  const pipeLen = Math.max(1.8, Math.max(upW, upD) * 0.6);
  const alongX = upW >= upD;
  c.pushCyl(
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
  c.pushRooftopGLB(
    'roof_hvac',
    -upW * 0.16,
    deckTop,
    upD * 0.08,
    Math.min(2.6, upW * 0.45),
    1.15,
    Math.min(2.2, upD * 0.45),
    0
  );
  c.pushRooftopGLB('roof_chimney', upW * 0.22, deckTop, upD * 0.12, 0.9, 1.9, 0.9, 0);
  return {
    stencilZ: d * 0.5 - 0.08,
    stencilMaxY: Math.min(lowerBodyH * 0.48, 2.5),
  };
}

export function buildCoolingSilo(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  const plinthH = 2.4;
  const plinthBodyH = plinthH - 0.16;
  c.pushBox(POOL_RUST_ALLOY, 0, plinthBodyH * 0.5, 0, w - 0.2, plinthBodyH, d - 0.2);
  c.addCornerBeams(w, d, plinthBodyH, 0.52, POOL_DARK_STEEL);
  c.pushBox(POOL_ACCENT_AMBER, 0, plinthBodyH - 0.2, 0, w - 0.1, 0.12, d - 0.1, false, false);
  c.pushBox(POOL_ALLOY, 0, plinthBodyH + 0.08, 0, w, 0.16, d);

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
      c.pushCyl(POOL_BONE_CYL, sx, siloY, sz, r, siloH, 0, 0, 0, false, true);
      c.pushCyl(POOL_PIPE, sx, plinthH + siloH * 0.34, sz, r + 0.14, 0.24, 0, 0, 0, false, false);
      c.pushCyl(POOL_PIPE, sx, plinthH + siloH * 0.68, sz, r + 0.14, 0.24, 0, 0, 0, false, false);
      c.pushCyl(POOL_PIPE, sx, h - 0.12, sz, r * 0.72, 0.32, 0, 0, 0, false, false);
      c.pushRooftopGLB('roof_tank', sx, h + 0.04, sz, r * 1.1, 0.95, r * 1.1, 0);
    }
    c.pushBox(
      POOL_ALLOY,
      0,
      h - 0.58,
      0,
      alongX ? Math.max(0.6, off * 2 - r * 1.4) : Math.max(1.2, r * 0.75),
      0.18,
      alongX ? Math.max(1.2, r * 0.75) : Math.max(0.6, off * 2 - r * 1.4)
    );
    c.pushCyl(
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
    c.pushCyl(POOL_BONE_CYL, 0, siloY, 0, r, siloH, 0, 0, 0, false, true);
    c.pushCyl(POOL_PIPE, 0, plinthH + siloH * 0.34, 0, r + 0.15, 0.26, 0, 0, 0, false, false);
    c.pushCyl(POOL_PIPE, 0, plinthH + siloH * 0.68, 0, r + 0.15, 0.26, 0, 0, 0, false, false);
    c.pushCyl(POOL_PIPE, 0, h - 0.1, 0, r * 0.68, 0.34, 0, 0, 0, false, false);
    c.pushRooftopGLB('roof_tank', 0, h + 0.07, 0, r * 1.15, 1.05, r * 1.15, 0);
  }
  return {
    stencilZ: d * 0.5 - 0.08,
    stencilMaxY: 1.3,
  };
}

export function buildOctaBunker(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  const baseH = Math.min(4.6, h * 0.42);
  c.pushBox(POOL_BONE_CONCRETE, 0, (baseH - 0.16) * 0.5, 0, w - 0.12, baseH - 0.16, d * 0.72);
  c.pushBox(POOL_BONE_CONCRETE, 0, (baseH - 0.08) * 0.5, 0, w * 0.72, baseH - 0.08, d - 0.12);
  const octR = Math.min(w, d) * 0.49;
  c.pushCyl(POOL_OCTAGON, 0, baseH * 0.5, 0, octR, baseH, 0, 0, Math.PI / 8, true);
  c.pushBox(POOL_ALLOY, 0, baseH + 0.1, 0, w * 0.84, 0.2, d * 0.84);

  const capH = 0.16;
  const totalUpperH = Math.max(2.6, h - baseH - 0.2 - capH);
  const deckH = Math.min(2.0, totalUpperH * 0.46);
  const neckH = Math.max(1.0, totalUpperH - deckH);
  const neckR = octR * 0.62;
  const deckR = octR * 0.86;

  const neckBottom = baseH + 0.2;
  const deckBottom = neckBottom + neckH;
  c.pushCyl(POOL_DARK_STEEL_OCT, 0, neckBottom + neckH * 0.5, 0, neckR, neckH, 0, 0, Math.PI / 8);

  const deckY = deckBottom + deckH * 0.5;
  c.pushCyl(POOL_DARK_STEEL_OCT, 0, deckY, 0, deckR, deckH, 0, 0, Math.PI / 8);
  c.pushCyl(POOL_ACCENT_TEAL_OCT, 0, deckY + 0.12, 0, deckR + 0.06, 0.24, 0, 0, Math.PI / 8, false, false);
  c.pushCyl(POOL_PIPE, 0, deckBottom - 0.1, 0, deckR + 0.04, 0.16, 0, 0, 0, false, false);

  c.pushBox(POOL_ALLOY, 0, h - capH * 0.5, 0, deckR * 1.45, capH, deckR * 1.45);
  c.pushCyl(POOL_PIPE, 0, h + 0.6, 0, 0.14, 1.2, 0, 0, 0, false, false);
  c.pushBox(POOL_ALLOY, 0, h + 1.15, 0, 1.6, 0.18, 0.26, false, false);
  c.pushBox(POOL_ACCENT_CRIMSON, 0, h + 1.32, 0, 0.18, 0.14, 0.18, false, false);
  return {
    stencilZ: d * 0.5 - 0.04,
    stencilMaxY: baseH * 0.48,
    stencilSpanW: w * 0.68,
  };
}

export function buildGantryHall(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  // Grounded heavy freight hall with exterior structural pilasters, parapet, ducting & GLB HVAC/vents
  const hallH = Math.max(5.5, h * 0.82);
  const baseH = Math.min(1.6, hallH * 0.24);
  const coreInset = 0.28;
  c.pushBox(POOL_CONCRETE, 0, baseH * 0.5, 0, w - coreInset, baseH, d - coreInset, true);
  c.pushBox(
    POOL_RUST_ALLOY,
    0,
    baseH + (hallH - baseH) * 0.5,
    0,
    w - coreInset,
    hallH - baseH - 0.55,
    d - coreInset
  );
  c.pushBox(POOL_LOUVER, 0, hallH * 0.46, 0, w - 0.16, 1.05, d - 0.16, false, false);
  c.pushBox(POOL_ACCENT_AMBER, 0, hallH * 0.74, 0, w - 0.16, 0.14, d - 0.16, false, false);

  const alongX = w >= d;
  const spanLen = alongX ? w : d;
  const frameSpan = alongX ? d : w;
  const pilH = hallH - 0.55;
  for (let i = 0; i < 3; i++) {
    const pos = (i - 1) * (spanLen * 0.36);
    if (alongX) {
      c.pushBox(POOL_ALLOY, pos, pilH * 0.5, 0, 0.48, pilH, frameSpan - 0.04, false, false);
    } else {
      c.pushBox(POOL_ALLOY, 0, pilH * 0.5, pos, frameSpan - 0.04, pilH, 0.48, false, false);
    }
  }

  const deckTop = c.addParapetAndRoof(w, d, hallH, 0.55, 0.38, POOL_DARK_STEEL, false);
  const railOff = frameSpan * 0.22;
  for (const s of [-1, 1]) {
    c.pushCyl(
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
  c.pushRooftopGLB(
    'roof_hvac',
    alongX ? -spanLen * 0.2 : 0,
    deckTop,
    alongX ? 0 : -spanLen * 0.2,
    2.4,
    1.25,
    2.0,
    alongX ? 0 : Math.PI * 0.5
  );
  c.pushRooftopGLB(
    'roof_tank',
    alongX ? spanLen * 0.22 : 0,
    deckTop,
    alongX ? 0 : spanLen * 0.22,
    1.9,
    1.2,
    1.9,
    0
  );
  return {
    stencilZ: d * 0.5 - coreInset * 0.5 + 0.02,
    stencilMaxY: Math.min(hallH * 0.44, 2.5),
  };
}

export function buildBrutalistTowerA(
  c: BuildingPartCollector,
  w: number,
  d: number,
  h: number
): Partial<StencilPlacement> {
  // brutalist_tower_a: Precast concrete citadel with tapered corner armor piers + rooftop GLB HVAC/tank
  const bodyH = h - 0.62;
  const coreInset = 0.24;
  c.pushBox(POOL_BONE_CONCRETE, 0, bodyH * 0.5, 0, w - coreInset, bodyH, d - coreInset);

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
      c.pushBox(POOL_DARK_STEEL, sx * lbx, lowerPierH * 0.5, sz * lbz, 0.96, lowerPierH, 0.96);
      c.pushBox(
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

  c.pushBox(POOL_LOUVER, 0, Math.min(bodyH * 0.44, 3.4), 0, w - 0.14, 1.1, d - 0.14, false, false);
  c.pushBox(POOL_DARK_STEEL, 0, corniceY, 0, w - 0.02, corniceH, d - 0.02);
  const deckTop = c.addParapetAndRoof(w, d, h, 0.62, 0.44, POOL_BONE_CONCRETE, false);

  c.pushRooftopGLB('roof_hvac', -w * 0.16, deckTop, -d * 0.08, 2.0, 1.1, 1.7, 0);
  c.pushRooftopGLB('roof_tank', w * 0.18, deckTop, d * 0.1, 1.6, 1.0, 1.6, 0);
  return {
    stencilZ: d * 0.5 - coreInset * 0.5 + 0.02,
    stencilMaxY: Math.min(bodyH * 0.25, 2.2),
  };
}
