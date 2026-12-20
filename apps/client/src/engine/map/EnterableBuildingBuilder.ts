import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getBlockAABB,
  type AABB2D,
  type EnterableBuilding,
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
  POOL_ACCENT_CRIMSON,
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

  if (topY >= 12.0 && minSide >= 5.5) {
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

  // High-contrast matte blueprint cut-cap material + deep-fog indoor floor materials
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

  // Low fovDimFactor (0.04) keeps unopened rooms behind closed doors in pitch-black fog of war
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

  const depthPrepassMat = ctx.tracker.trackMat(
    new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      transparent: true,
    })
  );

  const blockById = new Map<string, MapColliderBlock>();
  for (const b of map.blocks) {
    blockById.set(b.id, b);
  }
  const doorIndexById = new Map<string, number>();
  doors.forEach((d, idx) => doorIndexById.set(d.id, idx));
  ctx.cutaway.doorOpenStates = doors.map((d) => d.initiallyOpen);

  const corridorFloorGeos: THREE.BufferGeometry[] = [];
  const roomFloorGeos: THREE.BufferGeometry[] = [];
  const staticFrameParts: BucketedPart[] = [];
  const blueprintCapGeos: THREE.BufferGeometry[] = [];
  const wallShadowMatrices: THREE.Matrix4[] = [];

  for (const eb of enterables) {
    const isHq = eb.role === 'COMPOUND_HQ' || eb.meshId === 'demo_hq';
    const shadeIdx = hashBlockId(eb.id) % BUILDING_SHADE_PALETTE.length;
    const wallPool = isHq ? POOL_DARK_STEEL : POOL_CONCRETE;
    const wallShade = wallPool === POOL_CONCRETE ? shadeIdx : -1;
    const ebWorldMat = new THREE.Matrix4()
      .makeTranslation(eb.x, 0, eb.z)
      .multiply(new THREE.Matrix4().makeRotationY(eb.rotationY));

    // 1. Indoor 0F Room & Corridor Floor Slabs (y = 0.025..0.055m)
    const floor0 = eb.floors.find((f) => f.floor === 0);
    if (floor0) {
      for (const rm of floor0.rooms) {
        const rmMat = new THREE.Matrix4()
          .makeTranslation(rm.x, 0, rm.z)
          .multiply(new THREE.Matrix4().makeRotationY(rm.rotationY));
        const isCorr = rm.kind === 'CORRIDOR' || rm.kind === 'LOBBY' || rm.kind === 'CORE_RING';
        const inset = isCorr ? 0.02 : 0.14;
        const fw = Math.max(0.5, rm.width - inset);
        const fd = Math.max(0.5, rm.depth - inset);
        const fGeo = makeTransformedBox(unitBox, rmMat, 0, 0.03, 0, fw, 0.04, fd, METERS_PER_TILE_128);
        if (isCorr) corridorFloorGeos.push(fGeo);
        else roomFloorGeos.push(fGeo);
      }
    }

    // 2. Central Solid Elevator & 34F Express-Shaft Core
    const wallEntries: EnterableWallTrimEntry[] = [];
    if (eb.core) {
      const c = eb.core;
      const coreMat = new THREE.Matrix4()
        .makeTranslation(c.x, 0, c.z)
        .multiply(new THREE.Matrix4().makeRotationY(c.rotationY));
      const coreParts: BucketedPart[] = [];
      const bodyH = c.visualHeight - 0.12;
      coreParts.push({
        poolIdx: POOL_DARK_STEEL,
        shadeIdx: -1,
        geo: makeTransformedBox(unitBox, coreMat, 0, bodyH * 0.5, 0, c.width, bodyH, c.depth, METERS_PER_TILE_128),
      });
      // Corner columns
      const colS = 0.55;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          coreParts.push({
            poolIdx: POOL_ALLOY,
            shadeIdx: -1,
            geo: makeTransformedBox(
              unitBox,
              coreMat,
              sx * (c.width * 0.5 - colS * 0.5 + 0.02),
              bodyH * 0.5,
              sz * (c.depth * 0.5 - colS * 0.5 + 0.02),
              colS,
              bodyH,
              colS,
              METERS_PER_TILE_64
            ),
          });
        }
      }
      // 34F Express Lift Portal on expressDoorSide
      const side = c.expressDoorSide;
      const alongX = side === 'N' || side === 'S';
      const faceSign = side === 'S' || side === 'E' ? 1 : -1;
      const liftW = Math.min(2.6, (alongX ? c.width : c.depth) - 1.4);
      const liftH = 2.95;
      if (liftW >= 1.6) {
        const lx = alongX ? 0 : faceSign * (c.width * 0.5 + 0.03);
        const lz = alongX ? faceSign * (c.depth * 0.5 + 0.03) : 0;
        // Split elevator leaves
        for (const leafSign of [-1, 1]) {
          const leafOff = leafSign * (liftW * 0.25 + 0.02);
          coreParts.push({
            poolIdx: POOL_ALLOY,
            shadeIdx: -1,
            geo: makeTransformedBox(
              unitBox,
              coreMat,
              alongX ? leafOff : lx,
              liftH * 0.5,
              alongX ? lz : leafOff,
              alongX ? liftW * 0.48 : 0.08,
              liftH,
              alongX ? 0.08 : liftW * 0.48,
              METERS_PER_TILE_64
            ),
          });
        }
        // Express floor status header strip (crimson/amber standby)
        coreParts.push({
          poolIdx: isHq ? POOL_ACCENT_CRIMSON : POOL_ACCENT_AMBER,
          shadeIdx: -1,
          geo: makeTransformedBox(
            unitBox,
            coreMat,
            lx,
            liftH + 0.22,
            lz,
            alongX ? liftW + 0.3 : 0.1,
            0.14,
            alongX ? 0.1 : liftW + 0.3,
            METERS_PER_TILE_64
          ),
        });
      }

      blueprintCapGeos.push(
        makeTransformedBox(
          unitBox,
          coreMat,
          0,
          c.visualHeight - 0.05,
          0,
          c.width + 0.06,
          0.12,
          c.depth + 0.06,
          METERS_PER_TILE_64
        )
      );
      staticFrameParts.push(...coreParts);
      wallShadowMatrices.push(
        new THREE.Matrix4()
          .makeTranslation(c.x, c.visualHeight * 0.5, c.z)
          .multiply(new THREE.Matrix4().makeRotationY(c.rotationY))
          .multiply(new THREE.Matrix4().makeScale(c.width, c.visualHeight, c.depth))
      );
    }

    // 3. 0F Exterior & Interior Wall Segments (Full 3.8m + Blueprint Top Cap + 1.05m Camera-Side Stub)
    for (const wallId of eb.wallBlockIds) {
      if (eb.core && wallId === eb.core.id) continue;
      const wb = blockById.get(wallId);
      if (!wb) continue;

      const wMat = new THREE.Matrix4()
        .makeTranslation(wb.x, 0, wb.z)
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
        getPoolMetersPerTile(wallPool)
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
      if (!fullMerged) continue;
      ctx.tracker.trackGeo(fullMerged);

      const stubWallGeo = makeTransformedBox(
        unitBox,
        wMat,
        0,
        stubBodyH * 0.5,
        0,
        wb.width,
        stubBodyH,
        wb.depth,
        getPoolMetersPerTile(wallPool)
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
      if (!stubMerged) continue;
      ctx.tracker.trackGeo(stubMerged);

      const wallMats = [getOpaqueMat(wallPool, wallShade), blueprintCapMat];
      const fullMesh = new THREE.Mesh(fullMerged, wallMats);
      fullMesh.receiveShadow = true;
      fullMesh.castShadow = false;

      const stubMesh = new THREE.Mesh(stubMerged, wallMats);
      stubMesh.receiveShadow = true;
      stubMesh.castShadow = false;
      stubMesh.visible = false;

      ctx.group.add(fullMesh, stubMesh);
      wallEntries.push({
        aabb: getBlockAABB(wb),
        height: fullH,
        fullMesh,
        stubMesh,
        isTrimmed: false,
      });

      wallShadowMatrices.push(
        new THREE.Matrix4()
          .makeTranslation(wb.x, fullH * 0.5, wb.z)
          .multiply(new THREE.Matrix4().makeRotationY(wb.rotationY))
          .multiply(new THREE.Matrix4().makeScale(wb.width, fullH, wb.depth))
      );
    }

    // 4. Stepped Upper Skyscraper / Warehouse Roof Shell (y = 3.8m .. topY)
    const upperParts: BucketedPart[] = [];
    const upperWingsMeta: Array<{ aabb: AABB2D; height: number }> = [];

    // Unified 0F ceiling cap slab bridging any multi-wing podium terrace at y = ceilingHeight
    const ceilSlabH = 0.24;
    upperParts.push({
      poolIdx: POOL_ROOF,
      shadeIdx: -1,
      geo: makeTransformedBox(
        unitBox,
        ebWorldMat,
        0,
        eb.ceilingHeight + ceilSlabH * 0.5,
        0,
        eb.width + 0.02,
        ceilSlabH,
        eb.depth + 0.02,
        METERS_PER_TILE_64
      ),
    });

    const ebFootprintBlock: MapColliderBlock = {
      id: eb.id,
      meshId: eb.meshId,
      x: eb.x,
      z: eb.z,
      width: eb.width,
      depth: eb.depth,
      visualHeight: eb.ceilingHeight + ceilSlabH,
      rotationY: eb.rotationY,
      coverType: 'FULL_WALL',
    };
    upperWingsMeta.push({ aabb: getBlockAABB(ebFootprintBlock), height: eb.ceilingHeight + ceilSlabH });

    const upperShadowGeos: THREE.BufferGeometry[] = [];
    for (const uw of eb.upperWings) {
      composeUpperWingParts(unitBox, uw, shadeIdx, upperParts);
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
      upperWingsMeta.push({ aabb: getBlockAABB(uwBlk), height: uw.topY });

      const uwMat = new THREE.Matrix4()
        .makeTranslation(uw.x, 0, uw.z)
        .multiply(new THREE.Matrix4().makeRotationY(uw.rotationY));
      const shH = Math.max(0.5, uw.topY - uw.baseY);
      upperShadowGeos.push(
        makeTransformedBox(unitBox, uwMat, 0, uw.baseY + shH * 0.5, 0, uw.width, shH, uw.depth, METERS_PER_TILE_128)
      );
    }

    const builtUpper = buildMergedBucketMesh(upperParts, getOpaqueMat, ctx.tracker);
    if (!builtUpper) continue;

    const solidUpperMesh = new THREE.Mesh(builtUpper.geo, builtUpper.mats);
    solidUpperMesh.castShadow = false;
    solidUpperMesh.receiveShadow = true;
    solidUpperMesh.renderOrder = 0;

    const prepassUpperMesh = new THREE.Mesh(builtUpper.geo, depthPrepassMat);
    prepassUpperMesh.castShadow = false;
    prepassUpperMesh.receiveShadow = false;
    prepassUpperMesh.renderOrder = 8;
    prepassUpperMesh.visible = false;
    ctx.group.add(prepassUpperMesh, solidUpperMesh);

    let upperRoofShadowMesh: THREE.Mesh | null = null;
    if (upperShadowGeos.length > 0) {
      const mergedSh =
        upperShadowGeos.length === 1 ? upperShadowGeos[0] : mergeGeometries(upperShadowGeos, false);
      if (upperShadowGeos.length > 1) {
        for (const g of upperShadowGeos) g.dispose();
      }
      if (mergedSh) {
        ctx.tracker.trackGeo(mergedSh);
        upperRoofShadowMesh = new THREE.Mesh(mergedSh, shadowProxyMat);
        upperRoofShadowMesh.castShadow = true;
        upperRoofShadowMesh.receiveShadow = false;
        ctx.group.add(upperRoofShadowMesh);
      }
    }

    const upperShell: MergedBuildingEntry = {
      wings: upperWingsMeta,
      solidMesh: solidUpperMesh,
      prepassMesh: prepassUpperMesh,
      stencilMeshes: [],
      opaqueMats: builtUpper.mats,
      poolKeys: builtUpper.poolKeys,
      ghostMats: null,
      ghostStencilMats: null,
      fadeFactor: 0,
      holdTimerSec: 0,
      isGhostVisible: false,
    };

    const cos = Math.cos(eb.rotationY);
    const sin = Math.sin(eb.rotationY);
    const exteriorDoors: EnterableExteriorDoorProbe[] = [];
    for (const dId of eb.doorIds) {
      const dIdx = doorIndexById.get(dId);
      if (dIdx === undefined) continue;
      const door = doors[dIdx];
      if (!door.isExterior) continue;
      // Door normal pointing inward toward (eb.x, eb.z)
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
      upperShell,
      upperRoofShadowMesh,
      wallEntries,
      exteriorDoors,
      isInteriorSliced: false,
    });
  }

  // 5. Build Interactive Door Frames & Sliding Pocket-Door Leaves
  for (let dIdx = 0; dIdx < doors.length; dIdx++) {
    const door = doors[dIdx];
    const dMat = new THREE.Matrix4()
      .makeTranslation(door.x, 0, door.z)
      .multiply(new THREE.Matrix4().makeRotationY(door.rotationY));
    const frameDepth = door.isExterior ? 0.72 : 0.66;
    const lintelBase = door.visualHeight;
    const lintelTop = 3.82;
    const lintelH = Math.max(0.24, lintelTop - lintelBase - 0.1);

    // Overhead portal lintel + side jambs + blueprint top cap continuity
    staticFrameParts.push({
      poolIdx: POOL_ALLOY,
      shadeIdx: -1,
      geo: makeTransformedBox(
        unitBox,
        dMat,
        0,
        lintelBase + lintelH * 0.5,
        0,
        door.width + 0.28,
        lintelH,
        frameDepth,
        METERS_PER_TILE_64
      ),
    });
    for (const sideS of [-1, 1]) {
      staticFrameParts.push({
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeTransformedBox(
          unitBox,
          dMat,
          sideS * (door.width * 0.5 + 0.08),
          door.visualHeight * 0.5,
          0,
          0.16,
          door.visualHeight,
          frameDepth + 0.04,
          METERS_PER_TILE_64
        ),
      });
    }
    blueprintCapGeos.push(
      makeTransformedBox(
        unitBox,
        dMat,
        0,
        lintelTop - 0.05,
        0,
        door.width + 0.24,
        0.1,
        frameDepth + 0.02,
        METERS_PER_TILE_64
      )
    );

    // Open vs Closed frame status LED strips (visible on both faces of portal header)
    const ledW = Math.min(1.6, door.width * 0.55);
    const ledY = lintelBase + 0.14;
    const openLedGeo = makeTransformedBox(
      unitBox,
      dMat,
      0,
      ledY,
      0,
      ledW,
      0.11,
      frameDepth + 0.08,
      METERS_PER_TILE_64
    );
    ctx.tracker.trackGeo(openLedGeo);
    const openIndicatorMesh = new THREE.Mesh(openLedGeo, getOpaqueMat(POOL_ACCENT_TEAL, -1));
    openIndicatorMesh.visible = door.initiallyOpen;

    const closedLedGeo = makeTransformedBox(
      unitBox,
      dMat,
      0,
      ledY,
      0,
      ledW,
      0.11,
      frameDepth + 0.08,
      METERS_PER_TILE_64
    );
    ctx.tracker.trackGeo(closedLedGeo);
    const closedIndicatorMesh = new THREE.Mesh(closedLedGeo, getOpaqueMat(POOL_ACCENT_AMBER, -1));
    closedIndicatorMesh.visible = !door.initiallyOpen;
    ctx.group.add(openIndicatorMesh, closedIndicatorMesh);

    // Sliding Door Leaf Mesh (centered in local space so position/rotation animate cleanly)
    const originMat = new THREE.Matrix4();
    const leafPanelPool = door.kind === 'CARGO_DOOR' ? POOL_RUST_ALLOY : door.isExterior ? POOL_RUST_ALLOY : POOL_DARK_STEEL;
    const leafParts: BucketedPart[] = [
      {
        poolIdx: leafPanelPool,
        shadeIdx: -1,
        geo: makeTransformedBox(
          unitBox,
          originMat,
          0,
          door.visualHeight * 0.5,
          0,
          door.width - 0.04,
          door.visualHeight - 0.04,
          door.depth,
          METERS_PER_TILE_64
        ),
      },
      {
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeTransformedBox(
          unitBox,
          originMat,
          0,
          1.35,
          0,
          door.width - 0.02,
          0.22,
          door.depth + 0.04,
          METERS_PER_TILE_64
        ),
      },
      {
        poolIdx: POOL_ALLOY,
        shadeIdx: -1,
        geo: makeTransformedBox(
          unitBox,
          originMat,
          -door.slideDir * (door.width * 0.5 - 0.14),
          door.visualHeight * 0.5,
          0,
          0.18,
          door.visualHeight - 0.08,
          door.depth + 0.05,
          METERS_PER_TILE_64
        ),
      },
    ];
    const builtLeaf = buildMergedBucketMesh(leafParts, getOpaqueMat, ctx.tracker);
    if (!builtLeaf) continue;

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
      0,
      door.z + (openZ - door.z) * initProg
    );
    leafMesh.scale.z = 1.0 - 0.18 * initProg;
    ctx.group.add(leafMesh);

    ctx.cutaway.doorVisuals.push({
      doorId: door.id,
      doorIndex: dIdx,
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
  }

  // Merge static indoor floor slabs, door/core frames, blueprint caps, and 0F wall shadow proxies
  if (corridorFloorGeos.length > 0) {
    const m =
      corridorFloorGeos.length === 1 ? corridorFloorGeos[0] : mergeGeometries(corridorFloorGeos, false);
    if (corridorFloorGeos.length > 1) for (const g of corridorFloorGeos) g.dispose();
    if (m) {
      ctx.tracker.trackGeo(m);
      const mesh = new THREE.Mesh(m, corridorFloorMat);
      mesh.receiveShadow = true;
      ctx.group.add(mesh);
    }
  }
  if (roomFloorGeos.length > 0) {
    const m = roomFloorGeos.length === 1 ? roomFloorGeos[0] : mergeGeometries(roomFloorGeos, false);
    if (roomFloorGeos.length > 1) for (const g of roomFloorGeos) g.dispose();
    if (m) {
      ctx.tracker.trackGeo(m);
      const mesh = new THREE.Mesh(m, roomFloorMat);
      mesh.receiveShadow = true;
      ctx.group.add(mesh);
    }
  }
  if (blueprintCapGeos.length > 0) {
    const m =
      blueprintCapGeos.length === 1 ? blueprintCapGeos[0] : mergeGeometries(blueprintCapGeos, false);
    if (blueprintCapGeos.length > 1) for (const g of blueprintCapGeos) g.dispose();
    if (m) {
      ctx.tracker.trackGeo(m);
      const mesh = new THREE.Mesh(m, blueprintCapMat);
      mesh.receiveShadow = true;
      ctx.group.add(mesh);
    }
  }
  const builtStaticFrames = buildMergedBucketMesh(staticFrameParts, getOpaqueMat, ctx.tracker);
  if (builtStaticFrames) {
    const frameMesh = new THREE.Mesh(builtStaticFrames.geo, builtStaticFrames.mats);
    frameMesh.receiveShadow = true;
    ctx.group.add(frameMesh);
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
