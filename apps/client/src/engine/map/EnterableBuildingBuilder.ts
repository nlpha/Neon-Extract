import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  floorToElevationY,
  getBlockAABB,
  type AABB2D,
  type EnterableFloorPlan,
  type EnterableTransitShaft,
  type EnterableUpperWing,
  type MapColliderBlock,
  type MapDefinition,
  type MapDoor,
} from '@neon-extract/shared';
import { createCyberpunkWorldMaterial, type SharedShaderUniforms } from '../Shaders.js';
import type { MapTextureSet } from './MapTextureSet.js';
import {
  BUILDING_SHADE_PALETTE,
  METERS_PER_TILE_128,
  METERS_PER_TILE_64,
  POOL_ACCENT_AMBER,
  POOL_ACCENT_TEAL,
  POOL_ALLOY,
  POOL_CONCRETE,
  POOL_DARK_STEEL,
  POOL_ROOF,
  POOL_RUST_ALLOY,
  applyWorldBoxProjectedUVs,
  getPoolMetersPerTile,
  hashBlockId,
  normalizeForMerge,
  type EnterableExteriorDoorProbe,
  type EnterableFloorTierCutaway,
  type EnterableShaftSegmentCutaway,
  type EnterableWallTrimEntry,
  type MapResourceTracker,
  type MergedBuildingEntry,
} from './MeshGeometryUtils.js';
import type { OcclusionCutawaySystem } from './OcclusionCutawaySystem.js';

export interface EnterableBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  cutaway: OcclusionCutawaySystem;
}

interface BucketedPart {
  poolIdx: number;
  shadeIdx: number;
  geo: THREE.BufferGeometry;
}

function makeTransformedBox(
  unitBox: THREE.BoxGeometry,
  worldMat: THREE.Matrix4,
  lx: number,
  ly: number,
  lz: number,
  sx: number,
  sy: number,
  sz: number,
  metersPerTile: number,
  rotY = 0
): THREE.BufferGeometry {
  const geo = normalizeForMerge(unitBox);
  const local = new THREE.Matrix4()
    .makeTranslation(lx, ly, lz)
    .multiply(rotY !== 0 ? new THREE.Matrix4().makeRotationY(rotY) : new THREE.Matrix4())
    .multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
  const combined = worldMat.clone().multiply(local);
  geo.applyMatrix4(combined);
  applyWorldBoxProjectedUVs(geo, metersPerTile);
  return geo;
}

function buildMergedBucketMesh(
  parts: readonly BucketedPart[],
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material,
  tracker: MapResourceTracker
): {
  geo: THREE.BufferGeometry;
  mats: THREE.Material[];
  poolKeys: Array<{ poolIdx: number; shadeIdx: number }>;
} | null {
  if (parts.length === 0) return null;
  const buckets = new Map<string, { poolIdx: number; shadeIdx: number; geos: THREE.BufferGeometry[] }>();
  for (const p of parts) {
    const key = `${p.poolIdx}:${p.shadeIdx}`;
    const b = buckets.get(key);
    if (b) b.geos.push(p.geo);
    else buckets.set(key, { poolIdx: p.poolIdx, shadeIdx: p.shadeIdx, geos: [p.geo] });
  }

  const bucketMerged: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const poolKeys: Array<{ poolIdx: number; shadeIdx: number }> = [];

  for (const bucket of buckets.values()) {
    const m = bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
    if (bucket.geos.length > 1) {
      for (const g of bucket.geos) g.dispose();
    }
    if (!m) continue;
    bucketMerged.push(m);
    mats.push(getOpaqueMat(bucket.poolIdx, bucket.shadeIdx));
    poolKeys.push({ poolIdx: bucket.poolIdx, shadeIdx: bucket.shadeIdx });
  }

  if (bucketMerged.length === 0) return null;
  const finalGeo =
    bucketMerged.length === 1 ? bucketMerged[0] : mergeGeometries(bucketMerged, true);
  if (bucketMerged.length > 1) {
    for (const g of bucketMerged) g.dispose();
  }
  if (!finalGeo) return null;
  tracker.trackGeo(finalGeo);
  return { geo: finalGeo, mats, poolKeys };
}

function composeUpperWingParts(
  unitBox: THREE.BoxGeometry,
  uw: EnterableUpperWing,
  shadeIdx: number,
  out: BucketedPart[]
): void {
  const isHq = uw.meshId === 'demo_hq';
  const bodyPool = isHq ? POOL_DARK_STEEL : POOL_CONCRETE;
  const framePool = isHq ? POOL_ALLOY : POOL_DARK_STEEL;
  const bodyShade = bodyPool === POOL_CONCRETE ? shadeIdx : -1;

  const w = uw.width;
  const d = uw.depth;
  const baseY = uw.baseY;
  const topY = Math.max(baseY + 1.0, uw.topY);
  const totalH = topY - baseY;
  const minSide = Math.min(w, d);

  const worldMat = new THREE.Matrix4()
    .makeTranslation(uw.x, 0, uw.z)
    .multiply(new THREE.Matrix4().makeRotationY(uw.rotationY));

  const push = (
    poolIdx: number,
    sIdx: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number
  ): void => {
    out.push({
      poolIdx,
      shadeIdx: sIdx,
      geo: makeTransformedBox(unitBox, worldMat, lx, ly, lz, sx, sy, sz, getPoolMetersPerTile(poolIdx)),
    });
  };

  if (totalH >= 8.0 && minSide >= 5.5) {
    const corniceH = 0.28;
    const capH = 0.44;
    const shaftBase = baseY + corniceH;
    const shaftH = Math.max(0.8, topY - shaftBase - capH);
    const shaftMidY = shaftBase + shaftH * 0.5;

    push(POOL_ALLOY, -1, 0, baseY + corniceH * 0.5, 0, w - 0.02, corniceH, d - 0.02);
    push(bodyPool, bodyShade, 0, shaftMidY, 0, w - 0.52, shaftH, d - 0.52);

    const pierS = minSide >= 16.0 ? 0.82 : 0.58;
    const pierH = Math.max(0.6, totalH - capH);
    const pierY = baseY + pierH * 0.5;
    const ox = w * 0.5 - pierS * 0.5;
    const oz = d * 0.5 - pierS * 0.5;
    push(framePool, -1, -ox, pierY, -oz, pierS, pierH, pierS);
    push(framePool, -1, ox, pierY, -oz, pierS, pierH, pierS);
    push(framePool, -1, -ox, pierY, oz, pierS, pierH, pierS);
    push(framePool, -1, ox, pierY, oz, pierS, pierH, pierS);

    const pilSpacing = 11.5;
    const xBays = Math.max(1, Math.round(w / pilSpacing));
    if (xBays >= 2) {
      for (let i = 1; i < xBays; i++) {
        const px = -w * 0.5 + (w * i) / xBays;
        push(framePool, -1, px, shaftMidY, 0, 0.52, shaftH, d - 0.04);
      }
    }
    const zBays = Math.max(1, Math.round(d / pilSpacing));
    if (zBays >= 2) {
      for (let i = 1; i < zBays; i++) {
        const pz = -d * 0.5 + (d * i) / zBays;
        push(framePool, -1, 0, shaftMidY, pz, w - 0.04, shaftH - 0.02, 0.52);
      }
    }

    const storyPitch = 4.2;
    const maxSpandrelY = topY - 2.0;
    for (let sy = shaftBase + storyPitch; sy <= maxSpandrelY; sy += storyPitch) {
      push(POOL_ALLOY, -1, 0, sy, 0, w - 0.18, 0.22, d - 0.18);
    }

    push(POOL_ROOF, -1, 0, topY - capH * 0.5, 0, Math.max(0.4, w - 0.24), capH, Math.max(0.4, d - 0.24));
  } else {
    const capH = 0.36;
    const bodyH = Math.max(0.5, totalH - capH);
    push(bodyPool, bodyShade, 0, baseY + bodyH * 0.5, 0, w - 0.1, bodyH, d - 0.1);
    push(POOL_ROOF, -1, 0, topY - capH * 0.5, 0, Math.max(0.4, w - 0.16), capH, Math.max(0.4, d - 0.16));
  }
}

function createTrimmedWallEntry(
  wb: MapColliderBlock,
  baseY: number,
  wallPool: number,
  wallShade: number,
  blueprintCapMat: THREE.Material,
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material,
  unitBox: THREE.BoxGeometry,
  tracker: MapResourceTracker,
  parentGroup: THREE.Group,
  wallShadowMatrices: THREE.Matrix4[]
): EnterableWallTrimEntry | null {
  const isCoreWall = wb.meshId === 'enterable_core' || wb.meshId === 'enterable_core_hq';
  const effPool = isCoreWall ? POOL_DARK_STEEL : wallPool;
  const effShade = isCoreWall ? -1 : wallShade;

  const wMat = new THREE.Matrix4()
    .makeTranslation(wb.x, baseY, wb.z)
    .multiply(new THREE.Matrix4().makeRotationY(wb.rotationY));
  const fullH = wb.visualHeight;
  const bodyH = fullH - 0.12;
  const stubH = 1.05;
  const stubBodyH = stubH - 0.1;

  const fullWallGeo = makeTransformedBox(
    unitBox,
    wMat,
    0,
    bodyH * 0.5,
    0,
    wb.width,
    bodyH,
    wb.depth,
    getPoolMetersPerTile(effPool)
  );
  const fullCapGeo = makeTransformedBox(
    unitBox,
    wMat,
    0,
    fullH - 0.06,
    0,
    wb.width + 0.05,
    0.12,
    wb.depth + 0.05,
    METERS_PER_TILE_64
  );
  const fullMerged = mergeGeometries([fullWallGeo, fullCapGeo], true);
  fullWallGeo.dispose();
  fullCapGeo.dispose();
  if (!fullMerged) return null;
  tracker.trackGeo(fullMerged);

  const stubWallGeo = makeTransformedBox(
    unitBox,
    wMat,
    0,
    stubBodyH * 0.5,
    0,
    wb.width,
    stubBodyH,
    wb.depth,
    getPoolMetersPerTile(effPool)
  );
  const stubCapGeo = makeTransformedBox(
    unitBox,
    wMat,
    0,
    stubH - 0.05,
    0,
    wb.width + 0.05,
    0.1,
    wb.depth + 0.05,
    METERS_PER_TILE_64
  );
  const stubMerged = mergeGeometries([stubWallGeo, stubCapGeo], true);
  stubWallGeo.dispose();
  stubCapGeo.dispose();
  if (!stubMerged) return null;
  tracker.trackGeo(stubMerged);

  const wallMats = [getOpaqueMat(effPool, effShade), blueprintCapMat];
  const fullMesh = new THREE.Mesh(fullMerged, wallMats);
  fullMesh.receiveShadow = true;
  fullMesh.castShadow = false;

  const stubMesh = new THREE.Mesh(stubMerged, wallMats);
  stubMesh.receiveShadow = true;
  stubMesh.castShadow = false;
  stubMesh.visible = false;

  parentGroup.add(fullMesh, stubMesh);
  wallShadowMatrices.push(
    new THREE.Matrix4()
      .makeTranslation(wb.x, baseY + fullH * 0.5, wb.z)
      .multiply(new THREE.Matrix4().makeRotationY(wb.rotationY))
      .multiply(new THREE.Matrix4().makeScale(wb.width, fullH, wb.depth))
  );

  return {
    aabb: getBlockAABB(wb),
    baseY,
    height: fullH,
    fullMesh,
    stubMesh,
    isTrimmed: false,
  };
}

function appendTransitChamberVisuals(
  shaft: EnterableTransitShaft,
  baseY: number,
  unitBox: THREE.BoxGeometry,
  partsOut: BucketedPart[]
): void {
  const mat = new THREE.Matrix4()
    .makeTranslation(shaft.x, baseY, shaft.z)
    .multiply(new THREE.Matrix4().makeRotationY(shaft.rotationY));
  const doorSign = shaft.doorSide === 'S' ? 1 : -1;
  const cw = Math.max(2.0, shaft.width - 0.25);
  const cd = Math.max(1.8, shaft.depth - 0.25);

  if (shaft.kind === 'ELEVATOR') {
    // Recessed metallic elevator cab deck + glowing threshold light bar + vertical guide rails & control column
    partsOut.push({
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeTransformedBox(unitBox, mat, 0, 0.065, 0, cw, 0.05, cd, METERS_PER_TILE_64),
    });
    partsOut.push({
      poolIdx: POOL_ACCENT_AMBER,
      shadeIdx: -1,
      geo: makeTransformedBox(
        unitBox,
        mat,
        0,
        0.095,
        doorSign * (cd * 0.5 - 0.14),
        Math.min(3.1, cw - 0.4),
        0.03,
        0.16,
        METERS_PER_TILE_64
      ),
    });
    // Back-wall vertical lift rails + glowing floor-selector kiosk inside cab
    for (const s of [-1, 1]) {
      partsOut.push({
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeTransformedBox(
          unitBox,
          mat,
          s * (cw * 0.34),
          1.7,
          -doorSign * (cd * 0.5 - 0.12),
          0.22,
          3.3,
          0.18,
          METERS_PER_TILE_64
        ),
      });
    }
    partsOut.push({
      poolIdx: POOL_DARK_STEEL,
      shadeIdx: -1,
      geo: makeTransformedBox(
        unitBox,
        mat,
        cw * 0.5 - 0.3,
        0.95,
        doorSign * (cd * 0.22),
        0.26,
        1.8,
        0.34,
        METERS_PER_TILE_64
      ),
    });
    partsOut.push({
      poolIdx: POOL_ACCENT_AMBER,
      shadeIdx: -1,
      geo: makeTransformedBox(
        unitBox,
        mat,
        cw * 0.5 - 0.16,
        1.25,
        doorSign * (cd * 0.22),
        0.05,
        0.42,
        0.22,
        METERS_PER_TILE_64
      ),
    });
  } else {
    // Walk-in Stairwell Landing: concrete landing apron + 4 architectural stair flight treads at rear + teal rail strip
    partsOut.push({
      poolIdx: POOL_ROOF,
      shadeIdx: -1,
      geo: makeTransformedBox(unitBox, mat, 0, 0.06, 0, cw, 0.04, cd, METERS_PER_TILE_64),
    });
    partsOut.push({
      poolIdx: POOL_ACCENT_TEAL,
      shadeIdx: -1,
      geo: makeTransformedBox(
        unitBox,
        mat,
        0,
        0.09,
        doorSign * (cd * 0.5 - 0.14),
        Math.min(3.1, cw - 0.4),
        0.03,
        0.14,
        METERS_PER_TILE_64
      ),
    });
    const flightW = Math.min(2.6, cw * 0.44);
    for (let step = 0; step < 4; step++) {
      const stepH = 0.2 + step * 0.22;
      const stepZ = -doorSign * (cd * 0.12 + step * 0.22);
      partsOut.push({
        poolIdx: POOL_CONCRETE,
        shadeIdx: 0,
        geo: makeTransformedBox(
          unitBox,
          mat,
          -flightW * 0.55,
          stepH * 0.5,
          stepZ,
          flightW,
          stepH,
          0.24,
          METERS_PER_TILE_64
        ),
      });
    }
    // Center stairwell divider balustrade
    partsOut.push({
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeTransformedBox(
        unitBox,
        mat,
        0,
        0.55,
        -doorSign * (cd * 0.2),
        0.14,
        1.05,
        cd * 0.52,
        METERS_PER_TILE_64
      ),
    });
  }
}

export function buildEnterableBuildings(
  ctx: EnterableBuilderContext,
  map: MapDefinition,
  sharedUniforms: SharedShaderUniforms,
  shadowProxyMat: THREE.MeshBasicMaterial,
  unitBox: THREE.BoxGeometry,
  textures: MapTextureSet
): void {
  const enterables = map.enterableBuildings ?? [];
  const doors = map.doors ?? [];
  if (enterables.length === 0 && doors.length === 0) return;

  const getOpaqueMat = ctx.cutaway.getOpaqueMat;
  if (!getOpaqueMat) return;

  const blueprintCapMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x161c24,
      roughness: 0.88,
      metalness: 0.25,
      contactAO: false,
      fovDimFactor: 0.34,
      sharedUniforms,
    })
  );

  const corridorFloorMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x626e7c,
      map: textures.roof.map,
      bumpMap: textures.roof.bump,
      bumpScale: 0.02,
      roughness: 0.92,
      metalness: 0.14,
      fovDimFactor: 0.04,
      sharedUniforms,
    })
  );

  const roomFloorMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x7c8794,
      map: textures.concrete.map,
      bumpMap: textures.concrete.bump,
      bumpScale: 0.025,
      roughness: 0.95,
      metalness: 0.08,
      fovDimFactor: 0.04,
      sharedUniforms,
    })
  );

  const upperLowCoverMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x7c8591,
      roughness: 0.92,
      metalness: 0.08,
      topSideContrast: true,
      contactAO: true,
      fovDimFactor: 0.18,
      sharedUniforms,
    })
  );

  const upperMidCoverMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x56616e,
      roughness: 0.85,
      metalness: 0.18,
      topSideContrast: true,
      contactAO: true,
      fovDimFactor: 0.18,
      sharedUniforms,
    })
  );

  const depthPrepassMat = ctx.tracker.trackMat(
    new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      transparent: true,
    })
  );

  const blockById = new Map<string, MapColliderBlock>();
  const upperCoversByFloor = new Map<number, MapColliderBlock[]>();
  for (const b of map.blocks) {
    blockById.set(b.id, b);
    const fl = b.floor ?? 0;
    if (
      fl > 0 &&
      (b.coverType === 'LOW_COVER' ||
        b.coverType === 'MID_COVER' ||
        b.coverType === 'LOW_OBSTACLE')
    ) {
      const list = upperCoversByFloor.get(fl) ?? [];
      list.push(b);
      upperCoversByFloor.set(fl, list);
    }
  }

  const doorIndexById = new Map<string, number>();
  doors.forEach((d, idx) => doorIndexById.set(d.id, idx));
  ctx.cutaway.doorOpenStates = doors.map((d) => d.initiallyOpen);

  // Map skybridge partner buildings by floor for synchronized high-floor cutaway
  const partnersByBuilding = new Map<string, Map<number, string[]>>();
  for (const sb of map.layout?.skybridges ?? []) {
    if (!sb.walkable || sb.floor === undefined) continue;
    const addLink = (a: string, b: string, fl: number) => {
      let byFl = partnersByBuilding.get(a);
      if (!byFl) {
        byFl = new Map();
        partnersByBuilding.set(a, byFl);
      }
      const list = byFl.get(fl) ?? [];
      if (!list.includes(b)) list.push(b);
      byFl.set(fl, list);
    };
    addLink(sb.fromBuildingId, sb.toBuildingId, sb.floor);
    addLink(sb.toBuildingId, sb.fromBuildingId, sb.floor);
  }

  const wallShadowMatrices: THREE.Matrix4[] = [];

  const buildDoorInGroup = (door: MapDoor, dIdx: number, baseY: number, targetGroup: THREE.Group, frameParts: BucketedPart[], capGeos: THREE.BufferGeometry[]): void => {
    const dMat = new THREE.Matrix4()
      .makeTranslation(door.x, baseY, door.z)
      .multiply(new THREE.Matrix4().makeRotationY(door.rotationY));
    const frameDepth = door.isExterior ? 0.72 : 0.66;
    const lintelBase = door.visualHeight;
    const lintelTop = 3.82;
    const lintelH = Math.max(0.24, lintelTop - lintelBase - 0.1);

    frameParts.push({
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeTransformedBox(unitBox, dMat, 0, lintelBase + lintelH * 0.5, 0, door.width + 0.28, lintelH, frameDepth, METERS_PER_TILE_64),
    });
    for (const sideS of [-1, 1]) {
      frameParts.push({
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeTransformedBox(unitBox, dMat, sideS * (door.width * 0.5 + 0.08), door.visualHeight * 0.5, 0, 0.16, door.visualHeight, frameDepth + 0.04, METERS_PER_TILE_64),
      });
    }
    capGeos.push(
      makeTransformedBox(unitBox, dMat, 0, lintelTop - 0.05, 0, door.width + 0.24, 0.1, frameDepth + 0.02, METERS_PER_TILE_64)
    );

    const ledW = Math.min(1.6, door.width * 0.55);
    const ledY = lintelBase + 0.14;
    const openLedGeo = makeTransformedBox(unitBox, dMat, 0, ledY, 0, ledW, 0.11, frameDepth + 0.08, METERS_PER_TILE_64);
    ctx.tracker.trackGeo(openLedGeo);
    const openIndicatorMesh = new THREE.Mesh(openLedGeo, getOpaqueMat(POOL_ACCENT_TEAL, -1));
    openIndicatorMesh.visible = door.initiallyOpen;

    const closedLedGeo = makeTransformedBox(unitBox, dMat, 0, ledY, 0, ledW, 0.11, frameDepth + 0.08, METERS_PER_TILE_64);
    ctx.tracker.trackGeo(closedLedGeo);
    const closedIndicatorMesh = new THREE.Mesh(closedLedGeo, getOpaqueMat(POOL_ACCENT_AMBER, -1));
    closedIndicatorMesh.visible = !door.initiallyOpen;
    targetGroup.add(openIndicatorMesh, closedIndicatorMesh);

    const originMat = new THREE.Matrix4();
    const leafPanelPool = door.kind === 'CARGO_DOOR' ? POOL_RUST_ALLOY : door.isExterior ? POOL_RUST_ALLOY : POOL_DARK_STEEL;
    const leafParts: BucketedPart[] = [
      {
        poolIdx: leafPanelPool,
        shadeIdx: -1,
        geo: makeTransformedBox(unitBox, originMat, 0, door.visualHeight * 0.5, 0, door.width - 0.04, door.visualHeight - 0.04, door.depth, METERS_PER_TILE_64),
      },
      {
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeTransformedBox(unitBox, originMat, 0, 1.35, 0, door.width - 0.02, 0.22, door.depth + 0.04, METERS_PER_TILE_64),
      },
      {
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeTransformedBox(unitBox, originMat, -door.slideDir * (door.width * 0.5 - 0.14), door.visualHeight * 0.5, 0, 0.18, door.visualHeight - 0.08, door.depth + 0.05, METERS_PER_TILE_64),
      },
    ];
    const builtLeaf = buildMergedBucketMesh(leafParts, getOpaqueMat, ctx.tracker);
    if (!builtLeaf) return;

    const leafMesh = new THREE.Mesh(builtLeaf.geo, builtLeaf.mats);
    leafMesh.rotation.y = door.rotationY;
    leafMesh.receiveShadow = true;
    leafMesh.castShadow = true;

    const slideDist = door.slideDir * door.width * 0.86;
    const slideUx = Math.cos(door.rotationY);
    const slideUz = -Math.sin(door.rotationY);
    const openX = door.x + slideUx * slideDist;
    const openZ = door.z + slideUz * slideDist;
    const initProg = door.initiallyOpen ? 1 : 0;
    leafMesh.position.set(
      door.x + (openX - door.x) * initProg,
      baseY,
      door.z + (openZ - door.z) * initProg
    );
    leafMesh.scale.z = 1.0 - 0.18 * initProg;
    targetGroup.add(leafMesh);

    ctx.cutaway.doorVisuals.push({
      doorId: door.id,
      doorIndex: dIdx,
      floor: door.floor,
      baseY,
      leafMesh,
      openIndicatorMesh,
      closedIndicatorMesh,
      closedX: door.x,
      closedZ: door.z,
      openX,
      openZ,
      progress: initProg,
      isOpen: door.initiallyOpen,
    });
  };

  for (const eb of enterables) {
    const isHq = eb.role === 'COMPOUND_HQ' || eb.meshId === 'demo_hq';
    const shadeIdx = hashBlockId(eb.id) % BUILDING_SHADE_PALETTE.length;
    const wallPool = isHq ? POOL_DARK_STEEL : POOL_CONCRETE;
    const wallShade = wallPool === POOL_CONCRETE ? shadeIdx : -1;

    const floorTiers: EnterableFloorTierCutaway[] = [];
    const sortedFloors = [...eb.floors].sort((a, b) => a.floor - b.floor);

    for (const fl of sortedFloors) {
      const tierGroup = new THREE.Group();
      const ceilingCapGroup = new THREE.Group();
      ctx.group.add(tierGroup, ceilingCapGroup);

      const baseY = fl.elevationY;
      const flX = fl.x ?? eb.x;
      const flZ = fl.z ?? eb.z;
      const flW = fl.width ?? eb.width;
      const flD = fl.depth ?? eb.depth;
      const flRot = fl.rotationY ?? eb.rotationY;
      const flCos = Math.cos(flRot);
      const flSin = Math.sin(flRot);

      const flWorldMat = new THREE.Matrix4()
        .makeTranslation(flX, 0, flZ)
        .multiply(new THREE.Matrix4().makeRotationY(flRot));

      const corrGeos: THREE.BufferGeometry[] = [];
      const rmGeos: THREE.BufferGeometry[] = [];
      const frameParts: BucketedPart[] = [];
      const capGeos: THREE.BufferGeometry[] = [];
      const wallEntries: EnterableWallTrimEntry[] = [];

      // Structural under-slab deck on upper floors (y = baseY - 0.24 .. baseY + 0.01) so upper floors sit on a solid concrete plate
      if (fl.floor > 0) {
        frameParts.push({
          poolIdx: POOL_ALLOY,
          shadeIdx: -1,
          geo: makeTransformedBox(unitBox, flWorldMat, 0, baseY - 0.12, 0, flW + 0.06, 0.24, flD + 0.06, METERS_PER_TILE_64),
        });
      }

      // 1. Indoor Room & Corridor Floor Slabs
      for (const rm of fl.rooms) {
        const rmMat = new THREE.Matrix4()
          .makeTranslation(rm.x, baseY, rm.z)
          .multiply(new THREE.Matrix4().makeRotationY(rm.rotationY));
        const isCorr =
          rm.kind === 'CORRIDOR' ||
          rm.kind === 'LOBBY' ||
          rm.kind === 'ATRIUM' ||
          rm.kind === 'CORE_RING';
        const inset = isCorr ? 0.02 : 0.12;
        const fw = Math.max(0.5, rm.width - inset);
        const fd = Math.max(0.5, rm.depth - inset);
        const fGeo = makeTransformedBox(unitBox, rmMat, 0, 0.03, 0, fw, 0.04, fd, METERS_PER_TILE_128);
        if (isCorr) corrGeos.push(fGeo);
        else rmGeos.push(fGeo);
      }

      // 2. Physical Walk-In Elevator Cab & Stairwell Landing interior architectural details
      for (const tr of eb.transits ?? []) {
        if (!tr.floors.includes(fl.floor)) continue;
        appendTransitChamberVisuals(tr, baseY, unitBox, frameParts);
      }

      // Legacy solid-core fallback (e.g. single-floor ShowcaseMap fixture without hollow core walls)
      if (eb.core && (!eb.transits || eb.transits.length === 0) && fl.floor === 0) {
        const c = eb.core;
        const coreBlk = blockById.get(c.id);
        if (coreBlk) {
          const entry = createTrimmedWallEntry(
            coreBlk,
            baseY,
            POOL_DARK_STEEL,
            -1,
            blueprintCapMat,
            getOpaqueMat,
            unitBox,
            ctx.tracker,
            tierGroup,
            wallShadowMatrices
          );
          if (entry) wallEntries.push(entry);
        }
      }

      // 3. Exterior, Interior & Hollow-Core Wall Segments on this floor
      for (const wallId of eb.wallBlockIds) {
        const wb = blockById.get(wallId);
        if (!wb || (wb.floor ?? 0) !== fl.floor) continue;
        if (eb.core && wallId === eb.core.id && (!eb.transits || eb.transits.length === 0)) continue;
        const entry = createTrimmedWallEntry(
          wb,
          baseY,
          wallPool,
          wallShade,
          blueprintCapMat,
          getOpaqueMat,
          unitBox,
          ctx.tracker,
          tierGroup,
          wallShadowMatrices
        );
        if (entry) wallEntries.push(entry);
      }

      // 4. Doors belonging to this building & floor
      for (const dId of eb.doorIds) {
        const dIdx = doorIndexById.get(dId);
        if (dIdx === undefined) continue;
        const door = doors[dIdx];
        if (door.floor !== fl.floor) continue;
        buildDoorInGroup(door, dIdx, baseY, tierGroup, frameParts, capGeos);
      }

      // 5. Upper-floor indoor cover props inside this building floor footprint
      if (fl.floor > 0) {
        const lowCoverGeos: THREE.BufferGeometry[] = [];
        const midCoverGeos: THREE.BufferGeometry[] = [];
        for (const cov of upperCoversByFloor.get(fl.floor) ?? []) {
          const dx = cov.x - flX;
          const dz = cov.z - flZ;
          const lu = dx * flCos - dz * flSin;
          const lv = dx * flSin + dz * flCos;
          if (Math.abs(lu) > flW * 0.5 + 0.5 || Math.abs(lv) > flD * 0.5 + 0.5) continue;
          const cMat = new THREE.Matrix4()
            .makeTranslation(cov.x, baseY, cov.z)
            .multiply(new THREE.Matrix4().makeRotationY(cov.rotationY));
          const cGeo = makeTransformedBox(
            unitBox,
            cMat,
            0,
            cov.visualHeight * 0.5,
            0,
            cov.width,
            cov.visualHeight,
            cov.depth,
            METERS_PER_TILE_64
          );
          if (cov.coverType === 'MID_COVER') midCoverGeos.push(cGeo);
          else lowCoverGeos.push(cGeo);
        }
        if (lowCoverGeos.length > 0) {
          const m = lowCoverGeos.length === 1 ? lowCoverGeos[0] : mergeGeometries(lowCoverGeos, false);
          if (lowCoverGeos.length > 1) for (const g of lowCoverGeos) g.dispose();
          if (m) {
            ctx.tracker.trackGeo(m);
            const mesh = new THREE.Mesh(m, upperLowCoverMat);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            tierGroup.add(mesh);
          }
        }
        if (midCoverGeos.length > 0) {
          const m = midCoverGeos.length === 1 ? midCoverGeos[0] : mergeGeometries(midCoverGeos, false);
          if (midCoverGeos.length > 1) for (const g of midCoverGeos) g.dispose();
          if (m) {
            ctx.tracker.trackGeo(m);
            const mesh = new THREE.Mesh(m, upperMidCoverMat);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            tierGroup.add(mesh);
          }
        }
      }

      if (corrGeos.length > 0) {
        const m = corrGeos.length === 1 ? corrGeos[0] : mergeGeometries(corrGeos, false);
        if (corrGeos.length > 1) for (const g of corrGeos) g.dispose();
        if (m) {
          ctx.tracker.trackGeo(m);
          const mesh = new THREE.Mesh(m, corridorFloorMat);
          mesh.receiveShadow = true;
          tierGroup.add(mesh);
        }
      }
      if (rmGeos.length > 0) {
        const m = rmGeos.length === 1 ? rmGeos[0] : mergeGeometries(rmGeos, false);
        if (rmGeos.length > 1) for (const g of rmGeos) g.dispose();
        if (m) {
          ctx.tracker.trackGeo(m);
          const mesh = new THREE.Mesh(m, roomFloorMat);
          mesh.receiveShadow = true;
          tierGroup.add(mesh);
        }
      }
      if (capGeos.length > 0) {
        const m = capGeos.length === 1 ? capGeos[0] : mergeGeometries(capGeos, false);
        if (capGeos.length > 1) for (const g of capGeos) g.dispose();
        if (m) {
          ctx.tracker.trackGeo(m);
          const mesh = new THREE.Mesh(m, blueprintCapMat);
          mesh.receiveShadow = true;
          tierGroup.add(mesh);
        }
      }
      const builtFrames = buildMergedBucketMesh(frameParts, getOpaqueMat, ctx.tracker);
      if (builtFrames) {
        const frameMesh = new THREE.Mesh(builtFrames.geo, builtFrames.mats);
        frameMesh.receiveShadow = true;
        tierGroup.add(frameMesh);
      }

      // 6. Per-floor Ceiling / Roof Terrace Slab (sits at baseY + ceilingHeight; hides when viewing this floor)
      const ceilSlabH = 0.24;
      const ceilGeo = makeTransformedBox(
        unitBox,
        flWorldMat,
        0,
        baseY + fl.ceilingHeight + ceilSlabH * 0.5,
        0,
        flW + 0.02,
        ceilSlabH,
        flD + 0.02,
        METERS_PER_TILE_64
      );
      ctx.tracker.trackGeo(ceilGeo);
      const ceilMesh = new THREE.Mesh(ceilGeo, getOpaqueMat(POOL_ROOF, -1));
      ceilMesh.receiveShadow = true;
      ceilingCapGroup.add(ceilMesh);

      floorTiers.push({
        floor: fl.floor,
        elevationY: baseY,
        ceilingY: baseY + fl.ceilingHeight,
        cx: flX,
        cz: flZ,
        halfW: flW * 0.5,
        halfD: flD * 0.5,
        cos: flCos,
        sin: flSin,
        tierGroup,
        ceilingCapGroup,
        wallEntries,
      });
    }

    // 7. Group Stepped Upper Shaft Segments by baseY so Mid-Shafts stay visible below highFloor while Crowns slice off!
    const wingsByBaseY = new Map<number, EnterableUpperWing[]>();
    for (const uw of eb.upperWings) {
      const key = Math.round(uw.baseY * 10) / 10;
      const list = wingsByBaseY.get(key) ?? [];
      list.push(uw);
      wingsByBaseY.set(key, list);
    }

    const shaftSegments: EnterableShaftSegmentCutaway[] = [];
    for (const [segBaseY, segWings] of [...wingsByBaseY.entries()].sort((a, b) => a[0] - b[0])) {
      const segParts: BucketedPart[] = [];
      const segWingsMeta: Array<{ aabb: AABB2D; height: number }> = [];
      const segShadowGeos: THREE.BufferGeometry[] = [];
      let maxTopY = segBaseY + 1.0;

      for (const uw of segWings) {
        if (uw.topY > maxTopY) maxTopY = uw.topY;
        composeUpperWingParts(unitBox, uw, shadeIdx, segParts);
        const uwBlk: MapColliderBlock = {
          id: uw.id,
          meshId: uw.meshId,
          x: uw.x,
          z: uw.z,
          width: uw.width,
          depth: uw.depth,
          visualHeight: uw.topY,
          rotationY: uw.rotationY,
          coverType: 'FULL_WALL',
        };
        segWingsMeta.push({ aabb: getBlockAABB(uwBlk), height: uw.topY });

        const uwMat = new THREE.Matrix4()
          .makeTranslation(uw.x, 0, uw.z)
          .multiply(new THREE.Matrix4().makeRotationY(uw.rotationY));
        const shH = Math.max(0.5, uw.topY - uw.baseY);
        segShadowGeos.push(
          makeTransformedBox(unitBox, uwMat, 0, uw.baseY + shH * 0.5, 0, uw.width, shH, uw.depth, METERS_PER_TILE_128)
        );
      }

      const builtSeg = buildMergedBucketMesh(segParts, getOpaqueMat, ctx.tracker);
      if (!builtSeg) continue;

      const solidMesh = new THREE.Mesh(builtSeg.geo, builtSeg.mats);
      solidMesh.castShadow = false;
      solidMesh.receiveShadow = true;
      solidMesh.renderOrder = 0;

      const prepassMesh = new THREE.Mesh(builtSeg.geo, depthPrepassMat);
      prepassMesh.castShadow = false;
      prepassMesh.receiveShadow = false;
      prepassMesh.renderOrder = 8;
      prepassMesh.visible = false;
      ctx.group.add(prepassMesh, solidMesh);

      let shadowMesh: THREE.Mesh | null = null;
      if (segShadowGeos.length > 0) {
        const mergedSh =
          segShadowGeos.length === 1 ? segShadowGeos[0] : mergeGeometries(segShadowGeos, false);
        if (segShadowGeos.length > 1) for (const g of segShadowGeos) g.dispose();
        if (mergedSh) {
          ctx.tracker.trackGeo(mergedSh);
          shadowMesh = new THREE.Mesh(mergedSh, shadowProxyMat);
          shadowMesh.castShadow = true;
          shadowMesh.receiveShadow = false;
          ctx.group.add(shadowMesh);
        }
      }

      const shell: MergedBuildingEntry = {
        wings: segWingsMeta,
        solidMesh,
        prepassMesh,
        stencilMeshes: [],
        opaqueMats: builtSeg.mats,
        poolKeys: builtSeg.poolKeys,
        ghostMats: null,
        ghostStencilMats: null,
        fadeFactor: 0,
        holdTimerSec: 0,
        isGhostVisible: false,
      };

      shaftSegments.push({
        baseY: segBaseY,
        topY: maxTopY,
        shell,
        shadowMesh,
      });
    }

    // 8. Register 0F exterior doors for Option B anti-door-camp aim-peek
    const cos = Math.cos(eb.rotationY);
    const sin = Math.sin(eb.rotationY);
    const exteriorDoors: EnterableExteriorDoorProbe[] = [];
    for (const dId of eb.doorIds) {
      const dIdx = doorIndexById.get(dId);
      if (dIdx === undefined) continue;
      const door = doors[dIdx];
      if (!door.isExterior || door.floor !== 0) continue;
      const doorNx = Math.sin(door.rotationY);
      const doorNz = Math.cos(door.rotationY);
      const toCenterDot = (eb.x - door.x) * doorNx + (eb.z - door.z) * doorNz;
      const sign = toCenterDot >= 0 ? 1 : -1;
      exteriorDoors.push({
        doorIndex: dIdx,
        x: door.x,
        z: door.z,
        halfWidth: door.width * 0.5,
        inwardNx: doorNx * sign,
        inwardNz: doorNz * sign,
      });
    }

    ctx.cutaway.enterableBuildings.push({
      buildingId: eb.id,
      cx: eb.x,
      cz: eb.z,
      halfW: eb.width * 0.5,
      halfD: eb.depth * 0.5,
      cos,
      sin,
      floorTiers,
      shaftSegments,
      exteriorDoors,
      skybridgePartnerIdsByFloor: partnersByBuilding.get(eb.id) ?? new Map(),
      slicedAtFloor: null,
    });
  }

  // 9. Build Walkable High-Altitude Skybridges (deck + blueprint-trimmed side walls + sliceable roof canopy)
  const sbWallBlocks = map.blocks.filter((b) => b.meshId === 'enterable_skybridge_wall');
  for (const sb of map.layout?.skybridges ?? []) {
    if (!sb.walkable || sb.floor === undefined) continue;
    const baseY = floorToElevationY(sb.floor);
    const sbMat = new THREE.Matrix4()
      .makeTranslation(sb.x, 0, sb.z)
      .multiply(new THREE.Matrix4().makeRotationY(sb.rotationY));

    // Under-deck girder beam + walkable interior alloy floor plate
    const girderGeo = makeTransformedBox(
      unitBox,
      sbMat,
      0,
      baseY - sb.thickness * 0.5,
      0,
      sb.length,
      sb.thickness,
      sb.width + 0.16,
      METERS_PER_TILE_64
    );
    ctx.tracker.trackGeo(girderGeo);
    const girderMesh = new THREE.Mesh(girderGeo, getOpaqueMat(POOL_ALLOY, -1));
    girderMesh.castShadow = true;
    girderMesh.receiveShadow = true;

    const floorGeo = makeTransformedBox(
      unitBox,
      sbMat,
      0,
      baseY + 0.03,
      0,
      sb.length - 0.04,
      0.04,
      Math.max(1.0, sb.width - 1.0),
      METERS_PER_TILE_128
    );
    ctx.tracker.trackGeo(floorGeo);
    const floorMesh = new THREE.Mesh(floorGeo, corridorFloorMat);
    floorMesh.receiveShadow = true;

    // Overhead bridge roof canopy (sliced off when player occupies sb.floor)
    const roofGeo = makeTransformedBox(
      unitBox,
      sbMat,
      0,
      baseY + 3.8 + 0.14,
      0,
      sb.length,
      0.28,
      sb.width + 0.12,
      METERS_PER_TILE_64
    );
    ctx.tracker.trackGeo(roofGeo);
    const roofMesh = new THREE.Mesh(roofGeo, getOpaqueMat(POOL_ROOF, -1));
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;

    ctx.group.add(girderMesh, floorMesh, roofMesh);

    const sbWallEntries: EnterableWallTrimEntry[] = [];
    for (const wb of sbWallBlocks) {
      if ((wb.floor ?? 0) !== sb.floor) continue;
      if (Math.hypot(wb.x - sb.x, wb.z - sb.z) > sb.length * 0.6 + sb.width) continue;
      const entry = createTrimmedWallEntry(
        wb,
        baseY,
        POOL_ALLOY,
        -1,
        blueprintCapMat,
        getOpaqueMat,
        unitBox,
        ctx.tracker,
        ctx.group,
        wallShadowMatrices
      );
      if (entry) sbWallEntries.push(entry);
    }

    ctx.cutaway.walkableSkybridges.push({
      bridgeId: sb.id,
      floor: sb.floor,
      elevationY: baseY,
      fromBuildingId: sb.fromBuildingId,
      toBuildingId: sb.toBuildingId,
      cx: sb.x,
      cz: sb.z,
      halfW: sb.length * 0.5,
      halfD: sb.width * 0.5,
      cos: Math.cos(sb.rotationY),
      sin: Math.sin(sb.rotationY),
      roofMesh,
      wallEntries: sbWallEntries,
      isSliced: false,
    });
  }

  if (wallShadowMatrices.length > 0) {
    const shInst = ctx.tracker.trackInst(
      new THREE.InstancedMesh(unitBox, shadowProxyMat, wallShadowMatrices.length)
    );
    shInst.castShadow = true;
    shInst.receiveShadow = false;
    for (let i = 0; i < wallShadowMatrices.length; i++) {
      shInst.setMatrixAt(i, wallShadowMatrices[i]);
    }
    shInst.instanceMatrix.needsUpdate = true;
    ctx.group.add(shInst);
  }
}
