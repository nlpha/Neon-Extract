import * as THREE from 'three';
import {
  STORY_HEIGHT_M,
  floorToElevationY,
  formatFloorLabel,
  getElevatorDoorGeometry,
  type EnterableTransitShaft,
  type FloorCutoutRect,
} from '@neon-extract/shared';
import {
  METERS_PER_TILE_64,
  POOL_ACCENT_AMBER,
  POOL_ACCENT_CRIMSON,
  POOL_ACCENT_TEAL,
  POOL_ALLOY,
  POOL_CONCRETE,
  POOL_DARK_STEEL,
  POOL_ROOF,
  applyWorldBoxProjectedUVs,
  buildMergedBucketMesh,
  normalizeForMerge,
  type ElevatorLandingVisual,
  type ElevatorVisualEntry,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';

export interface TransitBucketPart {
  poolIdx: number;
  shadeIdx: number;
  geo: THREE.BufferGeometry;
}

function makeBox(
  unitBox: THREE.BoxGeometry,
  worldMat: THREE.Matrix4,
  lx: number,
  ly: number,
  lz: number,
  sx: number,
  sy: number,
  sz: number,
  metersPerTile = METERS_PER_TILE_64,
  rotY = 0
): THREE.BufferGeometry {
  const geo = normalizeForMerge(unitBox);
  const local = new THREE.Matrix4()
    .makeTranslation(lx, ly, lz)
    .multiply(rotY !== 0 ? new THREE.Matrix4().makeRotationY(rotY) : new THREE.Matrix4())
    .multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
  geo.applyMatrix4(worldMat.clone().multiply(local));
  applyWorldBoxProjectedUVs(geo, metersPerTile);
  return geo;
}

function buildPartsMesh(
  parts: readonly TransitBucketPart[],
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material,
  tracker: MapResourceTracker
): THREE.Mesh | null {
  if (parts.length === 0) return null;
  const buckets = new Map<string, { poolIdx: number; shadeIdx: number; geos: THREE.BufferGeometry[] }>();
  for (const p of parts) {
    const key = `${p.poolIdx}:${p.shadeIdx}`;
    const b = buckets.get(key);
    if (b) b.geos.push(p.geo);
    else buckets.set(key, { poolIdx: p.poolIdx, shadeIdx: p.shadeIdx, geos: [p.geo] });
  }
  const bucketGeos: THREE.BufferGeometry[][] = [];
  const mats: THREE.Material[] = [];
  for (const b of buckets.values()) {
    bucketGeos.push(b.geos);
    mats.push(getOpaqueMat(b.poolIdx, b.shadeIdx));
  }
  const built = buildMergedBucketMesh(bucketGeos, mats, tracker, {
    castShadow: false,
    receiveShadow: true,
  });
  return built ? built.mesh : null;
}

/**
 * Splits a floor-local rectangular slab (`[-hw..hw] x [-hd..hd]`) around an optional
 * rectangular stairwell cutout into up to 4 non-overlapping slabs (N, S, W, E strips).
 */
export function emitSlabRectsWithCutout(
  hw: number,
  hd: number,
  cutout: FloorCutoutRect | undefined
): Array<{ cx: number; cz: number; w: number; d: number }> {
  if (!cutout) {
    return [{ cx: 0, cz: 0, w: hw * 2, d: hd * 2 }];
  }
  const hU0 = Math.max(-hw, cutout.u - cutout.width * 0.5);
  const hU1 = Math.min(hw, cutout.u + cutout.width * 0.5);
  const hV0 = Math.max(-hd, cutout.v - cutout.depth * 0.5);
  const hV1 = Math.min(hd, cutout.v + cutout.depth * 0.5);
  if (hU1 - hU0 < 0.2 || hV1 - hV0 < 0.2) {
    return [{ cx: 0, cz: 0, w: hw * 2, d: hd * 2 }];
  }

  const out: Array<{ cx: number; cz: number; w: number; d: number }> = [];
  const pushRect = (u0: number, u1: number, v0: number, v1: number): void => {
    if (u1 - u0 < 0.08 || v1 - v0 < 0.08) return;
    out.push({ cx: (u0 + u1) * 0.5, cz: (v0 + v1) * 0.5, w: u1 - u0, d: v1 - v0 });
  };
  // North full-width strip
  pushRect(-hw, hw, -hd, hV0);
  // South full-width strip
  pushRect(-hw, hw, hV1, hd);
  // West middle strip
  pushRect(-hw, hU0, hV0, hV1);
  // East middle strip
  pushRect(hU1, hw, hV0, hV1);
  return out;
}

/**
 * Procedural cached floor-signage decal factory (high-contrast cyberpunk typography on canvas).
 */
export class FloorSignageFactory {
  private readonly cache = new Map<string, THREE.MeshBasicMaterial>();
  private readonly planeGeo: THREE.PlaneGeometry;
  private readonly tracker: MapResourceTracker;

  constructor(tracker: MapResourceTracker) {
    this.tracker = tracker;
    this.planeGeo = tracker.trackGeo(new THREE.PlaneGeometry(1, 1));
  }

  private getMaterial(
    key: string,
    title: string,
    subtitle: string,
    accentHex: string,
    bgHex = 'rgba(10, 16, 24, 0.88)',
    striped = false
  ): THREE.MeshBasicMaterial {
    const existing = this.cache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 256, 128);

      if (striped) {
        ctx.save();
        ctx.fillStyle = accentHex;
        for (let x = -128; x < 384; x += 28) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x + 14, 0);
          ctx.lineTo(x + 2, 18);
          ctx.lineTo(x - 12, 18);
          ctx.closePath();
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(x, 110);
          ctx.lineTo(x + 14, 110);
          ctx.lineTo(x + 2, 128);
          ctx.lineTo(x - 12, 128);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else {
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 5;
        ctx.strokeRect(5, 5, 246, 118);
      }

      ctx.fillStyle = accentHex;
      ctx.font = 'bold 46px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, 128, subtitle ? 50 : 64);

      if (subtitle) {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 18px monospace';
        ctx.fillText(subtitle, 128, 94);
      }
    }

    const tex = this.tracker.trackTex(new THREE.CanvasTexture(canvas));
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    const mat = this.tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        side: THREE.DoubleSide,
      })
    );
    this.cache.set(key, mat);
    return mat;
  }

  public addFloorDecal(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    rotationY: number,
    width: number,
    depth: number,
    title: string,
    subtitle: string,
    accentHex: string,
    striped = false
  ): void {
    const key = `${title}|${subtitle}|${accentHex}|${striped ? '1' : '0'}`;
    const mat = this.getMaterial(key, title, subtitle, accentHex, 'rgba(10, 16, 24, 0.84)', striped);
    const mesh = new THREE.Mesh(this.planeGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = rotationY;
    mesh.rotation.x = -Math.PI * 0.5;
    mesh.scale.set(width, depth, 1);
    mesh.renderOrder = 2;
    parent.add(mesh);
  }

  public addStandingBanner(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    rotationY: number,
    width: number,
    height: number,
    title: string,
    subtitle: string,
    accentHex: string,
    striped = true
  ): void {
    const key = `wall|${title}|${subtitle}|${accentHex}|${striped ? '1' : '0'}`;
    const mat = this.getMaterial(key, title, subtitle, accentHex, 'rgba(14, 18, 26, 0.94)', striped);
    const mesh = new THREE.Mesh(this.planeGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.scale.set(width, height, 1);
    mesh.renderOrder = 3;
    parent.add(mesh);
  }
}

/**
 * Builds a complete, visually transparent 3D open staircase (`G/F -> 1F`) inside `tier0Group`
 * (so it remains continuously visible from both G/F and 1F), plus the 1F stairwell cutout
 * perimeter railing and the physically barricaded `1F -> 2F` sealed upper flight in `tier1Group`.
 */
export function buildWalkableStaircaseVisuals(
  shaft: EnterableTransitShaft,
  tier0Group: THREE.Group,
  tier1Group: THREE.Group | null,
  unitBox: THREE.BoxGeometry,
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material,
  tracker: MapResourceTracker,
  signage: FloorSignageFactory
): void {
  const spec = shaft.stairSpec;
  if (!spec) return;

  const baseY0 = floorToElevationY(spec.fromFloor);
  const baseY1 = floorToElevationY(spec.toFloor);
  const rise = baseY1 - baseY0;
  const run = spec.runLength;
  const walkW = spec.walkWidth;
  const halfRun = run * 0.5;
  const halfW = walkW * 0.5;
  const dir = spec.climbDirV;

  const shaftMat = new THREE.Matrix4()
    .makeTranslation(shaft.x, baseY0, shaft.z)
    .multiply(new THREE.Matrix4().makeRotationY(shaft.rotationY));

  const cos = Math.cos(shaft.rotationY);
  const sin = Math.sin(shaft.rotationY);
  const toW = (lu: number, lv: number) => ({
    x: shaft.x + lu * cos + lv * sin,
    z: shaft.z - lu * sin + lv * cos,
  });

  const parts0: TransitBucketPart[] = [];
  const glassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.16,
      roughness: 0.2,
      metalness: 0.4,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  // 1. 16 crisp ascending concrete steps with dark-steel risers & glowing teal nosing strips
  const stepCount = 16;
  const stepRise = rise / stepCount;
  const stepRun = run / stepCount;
  for (let i = 0; i < stepCount; i++) {
    const tCenter = (i + 0.5) / stepCount;
    const stepTopY = (i + 1) * stepRise;
    const lv = dir * (-halfRun + tCenter * run);
    // Solid architectural tread slab (thick enough to look structural, plus stepped underside)
    const treadThickness = Math.max(0.24, stepRise + 0.12);
    parts0.push({
      poolIdx: POOL_CONCRETE,
      shadeIdx: 0,
      geo: makeBox(
        unitBox,
        shaftMat,
        0,
        stepTopY - treadThickness * 0.5,
        lv,
        walkW - 0.04,
        treadThickness,
        stepRun + 0.04
      ),
    });

    // Illuminated step-nosing strip on first, last, and every 3rd step so direction & depth pop
    if (i === 0 || i === stepCount - 1 || i % 3 === 0) {
      parts0.push({
        poolIdx: POOL_ACCENT_TEAL,
        shadeIdx: -1,
        geo: makeBox(
          unitBox,
          shaftMat,
          0,
          stepTopY + 0.012,
          lv - dir * (stepRun * 0.42),
          walkW - 0.18,
          0.025,
          0.06
        ),
      });
    }
  }

  // 2. Under-stair solid architectural support wall at top 32% of flight on G/F
  const soffitLen = run * 0.34;
  const soffitLv = dir * (halfRun - soffitLen * 0.5);
  parts0.push({
    poolIdx: POOL_DARK_STEEL,
    shadeIdx: -1,
    geo: makeBox(unitBox, shaftMat, 0, rise * 0.36, soffitLv, walkW - 0.08, rise * 0.72, soffitLen),
  });
  // Top-end closure panel on G/F (matches G/F end barrier collider)
  parts0.push({
    poolIdx: POOL_ALLOY,
    shadeIdx: -1,
    geo: makeBox(
      unitBox,
      shaftMat,
      0,
      rise * 0.44,
      dir * (halfRun + 0.11),
      walkW + 0.44,
      rise * 0.88,
      0.22
    ),
  });

  // 3. Sloped steel stringers + vertical handrail stanchions + sloped top rail along both flanks
  const slopeAngle = Math.atan2(rise, run);
  const railLen = Math.hypot(rise, run);
  const railHeight = 1.02;

  for (const sideS of [-1, 1] as const) {
    const railU = sideS * (halfW + 0.12);

    // 5 vertical stanchions rising cleanly along the stair ramp
    for (let p = 0; p <= 4; p++) {
      const frac = p / 4;
      const py = frac * rise;
      const pz = dir * (-halfRun + frac * run);
      parts0.push({
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeBox(unitBox, shaftMat, railU, py + railHeight * 0.5, pz, 0.1, railHeight, 0.1),
      });
    }

    // Sloped stringer beam + top handrail + translucent safety glass pane
    const railGroup = new THREE.Group();
    railGroup.position.set(shaft.x, baseY0, shaft.z);
    railGroup.rotation.y = shaft.rotationY;

    const stringerGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.24, railLen));
    const stringer = new THREE.Mesh(stringerGeo, getOpaqueMat(POOL_DARK_STEEL, -1));
    stringer.position.set(railU, rise * 0.5 - 0.06, 0);
    stringer.rotation.x = -dir * slopeAngle;

    const handrailGeo = tracker.trackGeo(new THREE.BoxGeometry(0.12, 0.08, railLen));
    const handrail = new THREE.Mesh(handrailGeo, getOpaqueMat(POOL_ALLOY, -1));
    handrail.position.set(railU, rise * 0.5 + railHeight, 0);
    handrail.rotation.x = -dir * slopeAngle;

    const glassGeo = tracker.trackGeo(new THREE.BoxGeometry(0.05, railHeight - 0.16, railLen - 0.1));
    const glassPane = new THREE.Mesh(glassGeo, glassMat);
    glassPane.position.set(railU, rise * 0.5 + railHeight * 0.5, 0);
    glassPane.rotation.x = -dir * slopeAngle;

    railGroup.add(stringer, handrail, glassPane);
    tier0Group.add(railGroup);
  }

  const stairMesh0 = buildPartsMesh(parts0, getOpaqueMat, tracker);
  if (stairMesh0) tier0Group.add(stairMesh0);

  // 4. Bottom directional floor decal on G/F (`▲ 1F` / `STAIRS UP`)
  const botPt = toW(0, -dir * (halfRun + 0.95));
  signage.addFloorDecal(
    tier0Group,
    botPt.x,
    baseY0 + 0.075,
    botPt.z,
    shaft.rotationY + (dir > 0 ? Math.PI : 0),
    Math.min(2.6, walkW - 0.2),
    1.25,
    `▲ ${formatFloorLabel(spec.toFloor)}`,
    'STAIRS UP',
    '#22d3ee'
  );

  // 5. 1F stairwell cutout perimeter guardrail + top directional decal (`▼ G/F`) + Blocked 1F->2F Barricade
  if (tier1Group) {
    const mat1 = new THREE.Matrix4()
      .makeTranslation(shaft.x, baseY1, shaft.z)
      .multiply(new THREE.Matrix4().makeRotationY(shaft.rotationY));
    const parts1: TransitBucketPart[] = [];

    // Perimeter safety frame around the 1F cutout opening (Left, Right, Bottom-end drop-off)
    const guardH = 1.02;
    const endV = -dir * (halfRun + 0.12);
    // Bottom-end guardrail bar + posts
    parts1.push({
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeBox(unitBox, mat1, 0, guardH, endV, walkW + 0.36, 0.08, 0.1),
    });
    parts1.push({
      poolIdx: POOL_ACCENT_TEAL,
      shadeIdx: -1,
      geo: makeBox(unitBox, mat1, 0, 0.08, endV, walkW + 0.3, 0.08, 0.14),
    });
    for (const px of [-halfW - 0.12, 0, halfW + 0.12]) {
      parts1.push({
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeBox(unitBox, mat1, px, guardH * 0.5, endV, 0.1, guardH, 0.1),
      });
    }
    // Side flat cutout handrails along 1F floor opening
    for (const sideS of [-1, 1] as const) {
      const railU = sideS * (halfW + 0.12);
      parts1.push({
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeBox(unitBox, mat1, railU, guardH, 0, 0.1, 0.08, run + 0.28),
      });
      parts1.push({
        poolIdx: POOL_DARK_STEEL,
        shadeIdx: -1,
        geo: makeBox(unitBox, mat1, railU, 0.08, 0, 0.14, 0.14, run + 0.24),
      });
      for (let p = 0; p <= 3; p++) {
        const pz = -halfRun + (p / 3) * run;
        parts1.push({
          poolIdx: POOL_ALLOY,
          shadeIdx: -1,
          geo: makeBox(unitBox, mat1, railU, guardH * 0.5, pz, 0.09, guardH, 0.09),
        });
      }
    }

    // Translucent glass panels around 1F stairwell cutout
    const glassGroup1 = new THREE.Group();
    glassGroup1.position.set(shaft.x, baseY1, shaft.z);
    glassGroup1.rotation.y = shaft.rotationY;
    const endGlass = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(walkW + 0.1, guardH - 0.16, 0.05)),
      glassMat
    );
    endGlass.position.set(0, guardH * 0.5, endV);
    glassGroup1.add(endGlass);
    for (const sideS of [-1, 1] as const) {
      const sg = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.05, guardH - 0.16, run)),
        glassMat
      );
      sg.position.set(sideS * (halfW + 0.12), guardH * 0.5, 0);
      glassGroup1.add(sg);
    }
    tier1Group.add(glassGroup1);

    // Top-exit directional floor decal on 1F (`▼ G/F` / `STAIRS DOWN`)
    const topPt = toW(0, dir * (halfRun + 0.95));
    signage.addFloorDecal(
      tier1Group,
      topPt.x,
      baseY1 + 0.075,
      topPt.z,
      shaft.rotationY + (dir > 0 ? 0 : Math.PI),
      Math.min(2.6, walkW - 0.2),
      1.25,
      `▼ ${formatFloorLabel(spec.fromFloor)}`,
      'STAIRS DOWN',
      '#22d3ee'
    );

    // 6. Physically Barricaded 1F -> 2F Upper Flight (corrugated steel security shutter + starter steps + hazard bollards)
    const blk = spec.blockedUpperFlight;
    if (blk) {
      const bMat = new THREE.Matrix4()
        .makeTranslation(blk.x, baseY1, blk.z)
        .multiply(new THREE.Matrix4().makeRotationY(shaft.rotationY));
      const bw = Math.max(1.2, blk.width);
      const bd = Math.max(1.2, blk.depth);

      // Enclosed stairwell bulkhead housing behind shutter
      parts1.push({
        poolIdx: POOL_DARK_STEEL,
        shadeIdx: -1,
        geo: makeBox(unitBox, bMat, 0, STORY_HEIGHT_M * 0.45, 0, bw - 0.08, STORY_HEIGHT_M * 0.9, bd - 0.08),
      });
      // Corrugated security shutter ribs on all exposed faces
      for (let r = 0; r < 6; r++) {
        const ry = 0.45 + r * 0.48;
        parts1.push({
          poolIdx: POOL_ALLOY,
          shadeIdx: -1,
          geo: makeBox(unitBox, bMat, 0, ry, 0, bw + 0.04, 0.12, bd + 0.04),
        });
      }
      // Glowing crimson lockdown strip around the top & mid-height of the sealed barricade
      parts1.push({
        poolIdx: POOL_ACCENT_CRIMSON,
        shadeIdx: -1,
        geo: makeBox(unitBox, bMat, 0, 2.25, 0, bw + 0.09, 0.14, bd + 0.09),
      });
      parts1.push({
        poolIdx: POOL_ACCENT_AMBER,
        shadeIdx: -1,
        geo: makeBox(unitBox, bMat, 0, 0.22, 0, bw + 0.08, 0.12, bd + 0.08),
      });
      // 3 starter concrete steps jutting slightly toward the open side on the floor
      const faceSign = -dir;
      for (let s = 0; s < 3; s++) {
        const sh = 0.2 + s * 0.22;
        const sz = faceSign * (bd * 0.5 + 0.14 + (2 - s) * 0.2);
        parts1.push({
          poolIdx: POOL_CONCRETE,
          shadeIdx: 0,
          geo: makeBox(unitBox, bMat, 0, sh * 0.5, sz, Math.min(2.0, bw * 0.72), sh, 0.22),
        });
      }

      // High-visibility `2F+ SEALED` warning decal right on top & front of the barricade
      signage.addFloorDecal(
        tier1Group,
        blk.x,
        baseY1 + STORY_HEIGHT_M * 0.92,
        blk.z,
        shaft.rotationY,
        Math.min(2.6, bw - 0.1),
        Math.min(1.5, bd - 0.1),
        `${formatFloorLabel(blk.blockedToFloor)}+ SEALED`,
        'ACCESS RESTRICTED',
        '#ef4444',
        true
      );
      const frontPtX = blk.x + sin * faceSign * (bd * 0.5 + 0.1);
      const frontPtZ = blk.z + cos * faceSign * (bd * 0.5 + 0.1);
      signage.addStandingBanner(
        tier1Group,
        frontPtX,
        baseY1 + 1.65,
        frontPtZ,
        shaft.rotationY + (faceSign > 0 ? 0 : Math.PI),
        Math.min(2.4, bw - 0.1),
        1.05,
        `${formatFloorLabel(blk.blockedToFloor)}+ LOCKED`,
        'SECURITY SHUTTER',
        '#ef4444',
        true
      );
    }

    const mesh1 = buildPartsMesh(parts1, getOpaqueMat, tracker);
    if (mesh1) tier1Group.add(mesh1);
  }
}

/**
 * Builds a physical shared Elevator Shaft system:
 * - Full-height vertical shaft interior (guide rails & periodic illuminated floor ribs)
 * - Animated movable 3D Elevator Cab with dual-parting sliding cab doors
 * - Per-floor dual-parting landing shaft doors + status light bars + floor decals
 */
export function buildElevatorShaftVisuals(
  shaft: EnterableTransitShaft,
  rootGroup: THREE.Group,
  tierGroupByFloor: ReadonlyMap<number, THREE.Group>,
  unitBox: THREE.BoxGeometry,
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material,
  tracker: MapResourceTracker,
  signage: FloorSignageFactory
): ElevatorVisualEntry {
  const doorGeom = getElevatorDoorGeometry(shaft);
  const cos = Math.cos(shaft.rotationY);
  const sin = Math.sin(shaft.rotationY);
  const doorSign = shaft.doorSide === 'S' ? 1 : -1;
  const startFloor = shaft.floors[0] ?? 0;
  const topFloor = Math.max(...shaft.floors, shaft.maxBuildingFloor ?? 0);
  const startY = floorToElevationY(startFloor);

  // 1. Full-height vertical shaft interior (guide rails + structural floor ribs every STORY_HEIGHT_M)
  const shaftInteriorGroup = new THREE.Group();
  const shaftParts: TransitBucketPart[] = [];
  const shaftOriginMat = new THREE.Matrix4()
    .makeTranslation(shaft.x, 0, shaft.z)
    .multiply(new THREE.Matrix4().makeRotationY(shaft.rotationY));

  const cw = Math.max(2.0, shaft.width - 0.12);
  const cd = Math.max(2.0, shaft.depth - 0.12);
  const totalShaftH = floorToElevationY(topFloor) + STORY_HEIGHT_M;

  // Vertical steel guide rails on rear & side corners
  for (const s of [-1, 1] as const) {
    shaftParts.push({
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeBox(
        unitBox,
        shaftOriginMat,
        s * (cw * 0.44),
        totalShaftH * 0.5,
        -doorSign * (cd * 0.46),
        0.16,
        totalShaftH,
        0.16
      ),
    });
    shaftParts.push({
      poolIdx: POOL_DARK_STEEL,
      shadeIdx: -1,
      geo: makeBox(
        unitBox,
        shaftOriginMat,
        s * (cw * 0.48),
        totalShaftH * 0.5,
        0,
        0.12,
        totalShaftH,
        0.22
      ),
    });
  }

  // Structural cross-beams & illuminated story-level markers every 3.8m so riders feel vertical speed!
  for (let fl = 0; fl <= topFloor; fl++) {
    const fy = floorToElevationY(fl);
    const isAccessible = shaft.floors.includes(fl);
    shaftParts.push({
      poolIdx: POOL_DARK_STEEL,
      shadeIdx: -1,
      geo: makeBox(
        unitBox,
        shaftOriginMat,
        0,
        fy + 0.14,
        -doorSign * (cd * 0.47),
        cw,
        0.24,
        0.14
      ),
    });
    // Glowing story marker strip along rear wall (teal for accessible floors, amber for passing locked floors)
    shaftParts.push({
      poolIdx: isAccessible ? POOL_ACCENT_TEAL : POOL_ACCENT_AMBER,
      shadeIdx: -1,
      geo: makeBox(
        unitBox,
        shaftOriginMat,
        0,
        fy + 1.4,
        -doorSign * (cd * 0.46),
        isAccessible ? cw * 0.72 : cw * 0.42,
        0.1,
        0.08
      ),
    });
  }
  const shaftInteriorMesh = buildPartsMesh(shaftParts, getOpaqueMat, tracker);
  if (shaftInteriorMesh) shaftInteriorGroup.add(shaftInteriorMesh);
  rootGroup.add(shaftInteriorGroup);

  // 2. Movable 3D Elevator Cab (`cabGroup`, positioned at (shaft.x, startY, shaft.z))
  const cabGroup = new THREE.Group();
  cabGroup.position.set(shaft.x, startY, shaft.z);
  cabGroup.rotation.y = shaft.rotationY;

  const idMat = new THREE.Matrix4();
  const cabW = Math.max(1.8, shaft.width - 0.24);
  const cabD = Math.max(1.8, shaft.depth - 0.24);
  const cabWallH = 2.05; // Low-profile walls keep isometric camera view inside cab crystal clear!

  const cabParts: TransitBucketPart[] = [
    // Heavy metallic cab deck platform
    {
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, 0, 0.08, 0, cabW, 0.16, cabD),
    },
    // Under-cab structural counterweight frame
    {
      poolIdx: POOL_DARK_STEEL,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, 0, -0.14, 0, cabW - 0.16, 0.28, cabD - 0.16),
    },
    // Glowing threshold strip at cab doorway
    {
      poolIdx: POOL_ACCENT_AMBER,
      shadeIdx: -1,
      geo: makeBox(
        unitBox,
        idMat,
        0,
        0.17,
        doorSign * (cabD * 0.5 - 0.12),
        Math.min(cabW - 0.2, doorGeom.width),
        0.03,
        0.16
      ),
    },
    // Rear cab wall
    {
      poolIdx: POOL_DARK_STEEL,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, 0, cabWallH * 0.5, -doorSign * (cabD * 0.5 - 0.08), cabW, cabWallH, 0.14),
    },
    // Glowing rear trim strip
    {
      poolIdx: POOL_ACCENT_TEAL,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, 0, cabWallH - 0.22, -doorSign * (cabD * 0.5 - 0.16), cabW - 0.3, 0.08, 0.05),
    },
    // Left & right cab side walls
    {
      poolIdx: POOL_DARK_STEEL,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, -(cabW * 0.5 - 0.08), cabWallH * 0.5, 0, 0.14, cabWallH, cabD),
    },
    {
      poolIdx: POOL_DARK_STEEL,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, cabW * 0.5 - 0.08, cabWallH * 0.5, 0, 0.14, cabWallH, cabD),
    },
    // Interior illuminated floor-selector kiosk column
    {
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, cabW * 0.5 - 0.22, 1.05, doorSign * (cabD * 0.24), 0.18, 1.5, 0.38),
    },
    {
      poolIdx: POOL_ACCENT_AMBER,
      shadeIdx: -1,
      geo: makeBox(unitBox, idMat, cabW * 0.5 - 0.31, 1.22, doorSign * (cabD * 0.24), 0.04, 0.52, 0.24),
    },
  ];
  const cabBodyMesh = buildPartsMesh(cabParts, getOpaqueMat, tracker);
  if (cabBodyMesh) cabGroup.add(cabBodyMesh);

  // Dual-parting sliding cab doors (in cabGroup local space)
  const cabDoorW = Math.min(cabW - 0.16, doorGeom.width);
  const cabLeafW = cabDoorW * 0.5 - 0.02;
  const cabDoorZ = doorSign * (cabD * 0.5 - 0.07);
  const cabLeafGeo = tracker.trackGeo(new THREE.BoxGeometry(cabLeafW, cabWallH - 0.1, 0.1));
  const cabDoorMat = getOpaqueMat(POOL_ALLOY, -1);

  const cabLeftLeaf = new THREE.Mesh(cabLeafGeo, cabDoorMat);
  const cabRightLeaf = new THREE.Mesh(cabLeafGeo, cabDoorMat);
  const cabLeftClosedPos = new THREE.Vector3(-cabLeafW * 0.5 - 0.01, cabWallH * 0.5, cabDoorZ);
  const cabRightClosedPos = new THREE.Vector3(cabLeafW * 0.5 + 0.01, cabWallH * 0.5, cabDoorZ);
  const cabSlideAxis = new THREE.Vector3(1, 0, 0);
  const cabSlideDist = cabLeafW * 0.92;

  // Cab starts open on startFloor
  cabLeftLeaf.position.copy(cabLeftClosedPos).addScaledVector(cabSlideAxis, -cabSlideDist);
  cabRightLeaf.position.copy(cabRightClosedPos).addScaledVector(cabSlideAxis, cabSlideDist);
  cabGroup.add(cabLeftLeaf, cabRightLeaf);
  rootGroup.add(cabGroup);

  // 3. Per-floor dual-parting landing shaft doors + status light bars + floor decals
  const landings: ElevatorLandingVisual[] = [];
  const slideUx = Math.cos(doorGeom.rotationY);
  const slideUz = -Math.sin(doorGeom.rotationY);
  const slideAxis = new THREE.Vector3(slideUx, 0, slideUz);
  const leafW = doorGeom.width * 0.5 - 0.02;
  const leafH = 3.1;
  const slideDist = leafW * 0.92;
  const landingLeafGeo = tracker.trackGeo(new THREE.BoxGeometry(leafW, leafH, 0.18));

  for (const fl of shaft.floors) {
    const tierGroup = tierGroupByFloor.get(fl);
    if (!tierGroup) continue;
    const baseY = floorToElevationY(fl);
    const isInitOpen = fl === startFloor;

    // Steel landing doorway header & side jambs
    const dMat = new THREE.Matrix4()
      .makeTranslation(doorGeom.x, baseY, doorGeom.z)
      .multiply(new THREE.Matrix4().makeRotationY(doorGeom.rotationY));
    const frameParts: TransitBucketPart[] = [
      {
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeBox(unitBox, dMat, 0, leafH + 0.32, 0, doorGeom.width + 0.34, 0.64, 0.72),
      },
      {
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeBox(unitBox, dMat, -(doorGeom.width * 0.5 + 0.1), leafH * 0.5, 0, 0.2, leafH, 0.74),
      },
      {
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeBox(unitBox, dMat, doorGeom.width * 0.5 + 0.1, leafH * 0.5, 0, 0.2, leafH, 0.74),
      },
      // Lobby call-button pedestal on right jamb
      {
        poolIdx: POOL_DARK_STEEL,
        shadeIdx: -1,
        geo: makeBox(unitBox, dMat, doorGeom.width * 0.5 + 0.34, 1.15, doorSign * 0.42, 0.22, 0.5, 0.16),
      },
      {
        poolIdx: POOL_ACCENT_AMBER,
        shadeIdx: -1,
        geo: makeBox(unitBox, dMat, doorGeom.width * 0.5 + 0.34, 1.2, doorSign * 0.51, 0.1, 0.18, 0.04),
      },
    ];
    const frameMesh = buildPartsMesh(frameParts, getOpaqueMat, tracker);
    if (frameMesh) tierGroup.add(frameMesh);

    // Overhead status bars: teal when docked & open here, amber when cab is elsewhere / in transit
    const ledGeo = makeBox(unitBox, dMat, 0, leafH + 0.2, 0, Math.min(1.8, doorGeom.width * 0.58), 0.14, 0.8);
    tracker.trackGeo(ledGeo);
    const openIndicator = new THREE.Mesh(ledGeo, getOpaqueMat(POOL_ACCENT_TEAL, -1));
    openIndicator.visible = isInitOpen;
    const busyIndicator = new THREE.Mesh(ledGeo, getOpaqueMat(POOL_ACCENT_AMBER, -1));
    busyIndicator.visible = !isInitOpen;
    tierGroup.add(openIndicator, busyIndicator);

    // Dual-parting brushed-steel landing door leaves
    const leftLeaf = new THREE.Mesh(landingLeafGeo, getOpaqueMat(POOL_ROOF, -1));
    const rightLeaf = new THREE.Mesh(landingLeafGeo, getOpaqueMat(POOL_ROOF, -1));
    leftLeaf.rotation.y = doorGeom.rotationY;
    rightLeaf.rotation.y = doorGeom.rotationY;
    leftLeaf.receiveShadow = true;
    rightLeaf.receiveShadow = true;

    const leftClosedPos = new THREE.Vector3(
      doorGeom.x - slideUx * (leafW * 0.5 + 0.01),
      baseY + leafH * 0.5,
      doorGeom.z - slideUz * (leafW * 0.5 + 0.01)
    );
    const rightClosedPos = new THREE.Vector3(
      doorGeom.x + slideUx * (leafW * 0.5 + 0.01),
      baseY + leafH * 0.5,
      doorGeom.z + slideUz * (leafW * 0.5 + 0.01)
    );
    const initProg = isInitOpen ? 1 : 0;
    leftLeaf.position.copy(leftClosedPos).addScaledVector(slideAxis, -slideDist * initProg);
    rightLeaf.position.copy(rightClosedPos).addScaledVector(slideAxis, slideDist * initProg);
    tierGroup.add(leftLeaf, rightLeaf);

    // Crisp floor-number & LIFT decal right outside the elevator doorway on every floor!
    const decalX = doorGeom.x + doorGeom.outwardNx * 1.15;
    const decalZ = doorGeom.z + doorGeom.outwardNz * 1.15;
    signage.addFloorDecal(
      tierGroup,
      decalX,
      baseY + 0.075,
      decalZ,
      shaft.rotationY + (doorSign > 0 ? 0 : Math.PI),
      Math.min(2.5, doorGeom.width),
      1.15,
      `LIFT • ${formatFloorLabel(fl)}`,
      fl === 0 ? 'EXPRESS ACCESS' : fl === 1 ? 'PODIUM LEVEL' : 'SKY SUITE',
      '#f59e0b'
    );

    landings.push({
      floor: fl,
      baseY,
      leftLeaf,
      rightLeaf,
      leftClosedPos,
      rightClosedPos,
      slideAxis,
      slideDist,
      openIndicator,
      busyIndicator,
      progress: initProg,
    });
  }

  return {
    shaftId: shaft.id,
    buildingId: shaft.buildingId,
    cabGroup,
    cabLeftLeaf,
    cabRightLeaf,
    cabLeftClosedPos,
    cabRightClosedPos,
    cabSlideAxis,
    cabSlideDist,
    shaftInteriorGroup,
    landings,
    currentY: startY,
    targetY: startY,
    currentFloor: startFloor,
    doorOpen: 1,
    phase: 'IDLE_OPEN',
  };
}
