import * as THREE from 'three';
import { CORP_ACCENT_INT, distancePointToSegment, type MapDefinition } from '@neon-extract/shared';
import { createCyberpunkWorldMaterial, type SharedShaderUniforms } from '../Shaders.js';
import type { AtmosphereController } from './AtmosphereController.js';
import type { MapTextureSet } from './MapTextureSet.js';
import {
  applyWorldBoxProjectedUVs,
  mergeAndAdd,
  METERS_PER_TILE_128,
  METERS_PER_TILE_64,
  normalizeForMerge,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';

type MapLayoutData = NonNullable<MapDefinition['layout']>;

export interface OrganicLayoutBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  atmosphere: AtmosphereController;
}

const CORP_TINT = CORP_ACCENT_INT;

function createFlatPolygonGeo(
  points: ReadonlyArray<{ x: number; z: number }>,
  y: number,
  tileMeters: number
): THREE.BufferGeometry | null {
  if (points.length < 3) return null;
  const shape = new THREE.Shape();
  // Shape lives in XY; rotating by +PI/2 around X maps (x, y, 0) -> (x, 0, y)
  shape.moveTo(points[0].x, points[0].z);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i].x, points[i].z);
  }
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(Math.PI / 2);
  // Flip winding so normal points +Y after +PI/2 rotation
  const pos = geo.getAttribute('position');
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

  // World-space planar UVs
  const uv = new Float32Array(pos.count * 2);
  const inv = 1 / tileMeters;
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) * inv;
    uv[i * 2 + 1] = pos.getZ(i) * inv;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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

  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const inv = 1 / tileMeters;
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) * inv;
    uv[i * 2 + 1] = pos.getZ(i) * inv;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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
    out.push(normalizeForMerge(curb));
  }
}

function buildPlinthsLayer(
  ctx: OrganicLayoutBuilderContext,
  layout: MapLayoutData,
  corpTint: number,
  sharedUniforms: SharedShaderUniforms,
  textures: MapTextureSet
): THREE.Material {
  const { map: sidewalkTex, bump: sidewalkBump, rough: sidewalkRough } = textures.sidewalk;

  const streetPlinthMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0xd8dde4,
      map: sidewalkTex,
      bumpMap: sidewalkBump,
      bumpScale: 0.035,
      roughnessMap: sidewalkRough,
      roughness: 1.0,
      metalness: 0.05,
      fovDimFactor: 0.35,
      sharedUniforms,
    })
  );
  const compoundPlinthMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x9aa6b5,
      map: sidewalkTex,
      bumpMap: sidewalkBump,
      bumpScale: 0.04,
      roughnessMap: sidewalkRough,
      roughness: 0.95,
      metalness: 0.14,
      fovDimFactor: 0.35,
      sharedUniforms,
    })
  );

  const streetGeos: THREE.BufferGeometry[] = [];
  const compoundGeos: THREE.BufferGeometry[] = [];
  const curbWallGeos: THREE.BufferGeometry[] = [];
  const gateThresholdGeos: THREE.BufferGeometry[] = [];
  const breachThresholdGeos: THREE.BufferGeometry[] = [];

  for (const cb of layout.cityBlocks) {
    const plinthY = cb.archetype === 'COMPOUND' ? 0.105 : 0.095;
    const geo = createFlatPolygonGeo(cb.polygon, plinthY, METERS_PER_TILE_128);
    if (geo) {
      if (cb.archetype === 'COMPOUND') compoundGeos.push(geo);
      else streetGeos.push(geo);
      appendPolygonCurbGeos(cb.polygon, plinthY + 0.008, 0.26, curbWallGeos);
    }

    for (const g of cb.gates ?? []) {
      const rotY = Math.atan2(-g.normalX, g.normalZ);
      const strip = new THREE.PlaneGeometry(g.width, 2.2);
      strip.rotateX(-Math.PI / 2);
      strip.rotateY(rotY);
      strip.translate(g.x, 0.118, g.z);
      const norm = normalizeForMerge(strip);
      if (g.kind === 'BREACH') breachThresholdGeos.push(norm);
      else gateThresholdGeos.push(norm);
    }
  }

  mergeAndAdd(streetGeos, streetPlinthMat, ctx.group, ctx.tracker);
  mergeAndAdd(compoundGeos, compoundPlinthMat, ctx.group, ctx.tracker);
  if (curbWallGeos.length > 0) {
    const curbMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x8f9baa,
        roughness: 0.88,
        metalness: 0.1,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(curbWallGeos, curbMat, ctx.group, ctx.tracker);
  }

  const plazaApronGeos: THREE.BufferGeometry[] = [];
  const plazaRingGeos: THREE.BufferGeometry[] = [];
  for (const plaza of layout.plazas ?? []) {
    const geo = createFlatPolygonGeo(plaza.polygon, 0.105, METERS_PER_TILE_128);
    if (geo) plazaApronGeos.push(geo);

    const innerR = Math.max(4.0, Math.min(10.0, plaza.radius * 0.42));
    const ring = new THREE.RingGeometry(innerR - 0.45, innerR, 24);
    ring.rotateX(-Math.PI / 2);
    ring.translate(plaza.x, 0.115, plaza.z);
    plazaRingGeos.push(normalizeForMerge(ring));
  }
  if (plazaApronGeos.length > 0) {
    const plazaMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xc2ccd8,
        map: sidewalkTex,
        bumpMap: sidewalkBump,
        bumpScale: 0.025,
        roughnessMap: sidewalkRough,
        roughness: 0.92,
        metalness: 0.08,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(plazaApronGeos, plazaMat, ctx.group, ctx.tracker);
  }
  if (plazaRingGeos.length > 0) {
    const plazaTrimMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x7c8a9b,
        roughness: 0.8,
        metalness: 0.22,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(plazaRingGeos, plazaTrimMat, ctx.group, ctx.tracker);
  }

  if (gateThresholdGeos.length > 0) {
    const gateMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: corpTint,
        emissive: corpTint,
        emissiveIntensity: 0.28,
        roughness: 0.6,
        metalness: 0.2,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(gateThresholdGeos, gateMat, ctx.group, ctx.tracker);
  }
  if (breachThresholdGeos.length > 0) {
    const breachMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xb45309,
        emissive: 0x7c2d12,
        emissiveIntensity: 0.2,
        roughness: 0.9,
        metalness: 0.1,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(breachThresholdGeos, breachMat, ctx.group, ctx.tracker);
  }

  return compoundPlinthMat;
}

function buildArteriesAndStreetsLayer(
  ctx: OrganicLayoutBuilderContext,
  layout: MapLayoutData,
  sharedUniforms: SharedShaderUniforms,
  textures: MapTextureSet
): void {
  const { map: sidewalkTex, bump: sidewalkBump, rough: sidewalkRough } = textures.sidewalk;
  const { map: alloyTex, bump: alloyBump, rough: alloyRough } = textures.alloy;
  const localStreetBedGeos: THREE.BufferGeometry[] = [];
  const localStreetMarkGeos: THREE.BufferGeometry[] = [];
  const collectorBedGeos: THREE.BufferGeometry[] = [];
  const collectorDashGeos: THREE.BufferGeometry[] = [];
  const crosswalkGeos: THREE.BufferGeometry[] = [];
  const pedestrianAlleyGeos: THREE.BufferGeometry[] = [];
  const bollardGeos: THREE.BufferGeometry[] = [];
  const railBarrierConcreteGeos: THREE.BufferGeometry[] = [];
  const railBarrierBeamGeos: THREE.BufferGeometry[] = [];
  const gradeCrossingDeckGeos: THREE.BufferGeometry[] = [];
  const gradeCrossingHazardGeos: THREE.BufferGeometry[] = [];
  const boulevardBedGeos: THREE.BufferGeometry[] = [];
  const boulevardDashGeos: THREE.BufferGeometry[] = [];
  const highwayBedGeos: THREE.BufferGeometry[] = [];
  const highwayDashGeos: THREE.BufferGeometry[] = [];
  const railBedGeos: THREE.BufferGeometry[] = [];
  const railSteelGeos: THREE.BufferGeometry[] = [];

  const isNearMajorCarRoad = (px: number, pz: number, extraPad: number): boolean => {
    for (const art of layout.arteries) {
      // Railway is NOT a car road: never connect local streets/crosswalks into FREIGHT_RAIL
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
    // Center of rounded turnaround pad pulled back from the rail ballast
    const turnCx = endX + inUx * 3.8;
    const turnCz = endZ + inUz * 3.8;
    const turnRadius = Math.max(4.0, roadWidth * 0.5 + 1.6);
    const pad = new THREE.CircleGeometry(turnRadius, 20);
    pad.rotateX(-Math.PI / 2);
    pad.translate(turnCx, bedY, turnCz);
    const pos = pad.getAttribute('position');
    const uv = new Float32Array(pos.count * 2);
    const inv = 1 / METERS_PER_TILE_128;
    for (let k = 0; k < pos.count; k++) {
      uv[k * 2] = pos.getX(k) * inv;
      uv[k * 2 + 1] = pos.getZ(k) * inv;
    }
    pad.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    targetBedGeos.push(normalizeForMerge(pad));

    // Dead-end bumper & striped warning bar facing the tracks (leaves sidewalk edges walkable)
    const barX = endX + inUx * 1.4;
    const barZ = endZ + inUz * 1.4;
    const barrierSpan = Math.max(3.6, roadWidth - 1.6);

    const beam = new THREE.BoxGeometry(0.28, 0.28, barrierSpan);
    beam.rotateY(rotY);
    beam.translate(barX, 0.88, barZ);
    railBarrierBeamGeos.push(normalizeForMerge(beam));

    const postCount = barrierSpan >= 6.5 ? 3 : 2;
    for (let i = 0; i < postCount; i++) {
      const frac = i / (postCount - 1) - 0.5;
      const lat = frac * (barrierSpan - 1.0);
      const post = new THREE.BoxGeometry(0.65, 0.85, 0.65);
      post.rotateY(rotY);
      post.translate(barX + nx * lat, 0.425, barZ + nz * lat);
      railBarrierConcreteGeos.push(normalizeForMerge(post));
    }
  };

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
        0.012,
        METERS_PER_TILE_128
      );
      if (bed) collectorBedGeos.push(bed);

      if (aNearRail) {
        appendRailDeadEnd(road.a.x, road.a.z, ux, uz, nx, nz, road.width, rotY, collectorBedGeos, 0.012);
      }
      if (bNearRail) {
        appendRailDeadEnd(road.b.x, road.b.z, -ux, -uz, nx, nz, road.width, rotY, collectorBedGeos, 0.012);
      }

      // Subtle dashed center line on 2-lane collector streets (stops well before rail dead-ends)
      for (let d = 5; d < segLen - 5; d += 9) {
        const px = road.a.x + ux * d;
        const pz = road.a.z + uz * d;
        if (isNearMajorCarRoad(px, pz, 4.5) || isNearFreightRail(px, pz, 11.0)) continue;
        const dash = new THREE.PlaneGeometry(2.8, 0.18);
        dash.rotateX(-Math.PI / 2);
        dash.rotateY(rotY);
        dash.translate(px, 0.017, pz);
        collectorDashGeos.push(normalizeForMerge(dash));
      }

      // Crosswalk zebra stripes where a Collector Street meets a Boulevard or Highway (never at Freight Rail)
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
          const bar = new THREE.PlaneGeometry(1.7, 0.42);
          bar.rotateX(-Math.PI / 2);
          bar.rotateY(rotY);
          bar.translate(cx + nx * lat, 0.019, cz + nz * lat);
          crosswalkGeos.push(normalizeForMerge(bar));
        }
      }
    } else if (road.kind === 'LOCAL_STREET') {
      // Narrow 1-lane/local car street: connects ONLY to Boulevards & Collectors (never Highway)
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
        0.009,
        METERS_PER_TILE_128
      );
      if (bed) localStreetBedGeos.push(bed);

      if (aNearRail) {
        appendRailDeadEnd(road.a.x, road.a.z, ux, uz, nx, nz, road.width, rotY, localStreetBedGeos, 0.009);
      }
      if (bNearRail) {
        appendRailDeadEnd(road.b.x, road.b.z, -ux, -uz, nx, nz, road.width, rotY, localStreetBedGeos, 0.009);
      }

      // Thin side edge-lines along both curbs (skipped inside intersections with other roads or near rail)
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
          const edgeStrip = new THREE.PlaneGeometry(4.3, 0.14);
          edgeStrip.rotateX(-Math.PI / 2);
          edgeStrip.rotateY(rotY);
          edgeStrip.translate(px + nx * side * edgeLat, 0.014, pz + nz * side * edgeLat);
          localStreetMarkGeos.push(normalizeForMerge(edgeStrip));
        }
      }

      // Single yield/stop bar where a Local Street meets a Collector or Boulevard (never Highway or Freight Rail)
      for (const endSign of [-1, 1] as const) {
        const ex = endSign < 0 ? road.a.x : road.b.x;
        const ez = endSign < 0 ? road.a.z : road.b.z;
        if (isNearFreightRail(ex, ez, 6.0) || !isNearLocalConnector(ex, ez, 6.5)) continue;
        const sx = ex - ux * endSign * 1.8;
        const sz = ez - uz * endSign * 1.8;
        const stopBar = new THREE.PlaneGeometry(0.32, Math.max(2.6, edgeLat * 2));
        stopBar.rotateX(-Math.PI / 2);
        stopBar.rotateY(rotY);
        stopBar.translate(sx, 0.015, sz);
        localStreetMarkGeos.push(normalizeForMerge(stopBar));
      }
    } else if (road.kind === 'PEDESTRIAN_ALLEY') {
      // Car-free Sprawl pedestrian alley: lighter paved walkway nearly flush with sidewalks
      const ext = 1.1;
      const slab = makeSegmentRibbonGeo(
        road.a.x - ux * ext,
        road.a.z - uz * ext,
        road.b.x + ux * ext,
        road.b.z + uz * ext,
        road.width + 1.2,
        0.068,
        METERS_PER_TILE_64
      );
      if (slab) pedestrianAlleyGeos.push(slab);

      // Visual-only gray-box bollards at the mouth where a pedestrian alley meets a Collector or Boulevard
      for (const endSign of [-1, 1] as const) {
        const ex = endSign < 0 ? road.a.x : road.b.x;
        const ez = endSign < 0 ? road.a.z : road.b.z;
        if (!isNearLocalConnector(ex, ez, 5.5)) continue;
        const bx = ex - ux * endSign * 1.2;
        const bz = ez - uz * endSign * 1.2;
        for (const lat of [-1.45, 0, 1.45]) {
          const post = new THREE.BoxGeometry(0.22, 0.78, 0.22);
          post.rotateY(rotY);
          post.translate(bx + nx * lat, 0.45, bz + nz * lat);
          bollardGeos.push(normalizeForMerge(post));
        }
      }
    }
  }

  for (const blvd of layout.boulevards ?? []) {
    const dx = blvd.b.x - blvd.a.x;
    const dz = blvd.b.z - blvd.a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1.0) continue;
    const ux = dx / segLen;
    const uz = dz / segLen;
    const rotY = Math.atan2(-dz, dx);

    const bed = makeSegmentRibbonGeo(
      blvd.a.x,
      blvd.a.z,
      blvd.b.x,
      blvd.b.z,
      blvd.width + 2.6,
      0.015,
      METERS_PER_TILE_128
    );
    if (bed) boulevardBedGeos.push(bed);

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

    let prevNear = false;
    for (let d = 6; d < segLen - 6; d += 10) {
      const px = blvd.a.x + ux * d;
      const pz = blvd.a.z + uz * d;
      const isNear = nearArtery(px, pz, 5.0);
      if (!isNear) {
        const dash = new THREE.PlaneGeometry(3.8, 0.24);
        dash.rotateX(-Math.PI / 2);
        dash.rotateY(rotY);
        dash.translate(px, 0.021, pz);
        boulevardDashGeos.push(normalizeForMerge(dash));
      }
      // Subtle stop-bar stripe when transitioning into/out of a major highway or rail crossing
      if (isNear !== prevNear && d > 12 && d < segLen - 12) {
        const stopBar = new THREE.PlaneGeometry(0.45, Math.max(4, blvd.width - 3.0));
        stopBar.rotateX(-Math.PI / 2);
        stopBar.rotateY(rotY);
        stopBar.translate(px - ux * (isNear ? 3.5 : -3.5), 0.022, pz - uz * (isNear ? 3.5 : -3.5));
        boulevardDashGeos.push(normalizeForMerge(stopBar));
      }
      prevNear = isNear;
    }
  }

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
        // Fill asphalt + paved shoulder right up to the raised sidewalk curb (no raw dark void strip)
        const hwyVisualWidth = art.width + 12.5;
        const bed = makeSegmentRibbonGeo(a.x, a.z, b.x, b.z, hwyVisualWidth, 0.016, METERS_PER_TILE_128);
        if (bed) highwayBedGeos.push(bed);

        // Seamless rounded miter join at every interior highway bend vertex (no jagged corner notch)
        if (i < art.points.length - 2) {
          const cap = new THREE.CircleGeometry(hwyVisualWidth * 0.5, 24);
          cap.rotateX(-Math.PI / 2);
          cap.translate(b.x, 0.016, b.z);
          const pos = cap.getAttribute('position');
          const uv = new Float32Array(pos.count * 2);
          const inv = 1 / METERS_PER_TILE_128;
          for (let k = 0; k < pos.count; k++) {
            uv[k * 2] = pos.getX(k) * inv;
            uv[k * 2 + 1] = pos.getZ(k) * inv;
          }
          cap.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
          highwayBedGeos.push(normalizeForMerge(cap));
        }

        // Dashed lane markings along highway (inset slightly at bends so dashes don't cross awkwardly)
        const dashStart = i > 0 ? 8 : 4;
        const dashEnd = i < art.points.length - 2 ? segLen - 8 : segLen - 4;
        for (let d = dashStart; d < dashEnd; d += 10) {
          const px = a.x + ux * d;
          const pz = a.z + uz * d;
          const dash = new THREE.PlaneGeometry(4.2, 0.32);
          dash.rotateX(-Math.PI / 2);
          dash.rotateY(rotY);
          dash.translate(px, 0.024, pz);
          highwayDashGeos.push(normalizeForMerge(dash));
        }
      } else if (art.kind === 'FREIGHT_RAIL') {
        const bed = makeSegmentRibbonGeo(a.x, a.z, b.x, b.z, art.width, 0.014, METERS_PER_TILE_64);
        if (bed) railBedGeos.push(bed);

        // Multi-track heavy freight corridor (3 parallel tracks for >=24m railbeds, 1 otherwise)
        const trackCenters = art.width >= 24 ? [-8.5, 0, 8.5] : [0];
        const gauge = 1.65;
        for (const trackOff of trackCenters) {
          for (const side of [-1, 1]) {
            const lat = trackOff + side * gauge;
            const rail = new THREE.BoxGeometry(segLen, 0.16, 0.2);
            rail.rotateY(rotY);
            rail.translate(
              (a.x + b.x) * 0.5 + nx * lat,
              0.08,
              (a.z + b.z) * 0.5 + nz * lat
            );
            railSteelGeos.push(normalizeForMerge(rail));
          }
          for (let d = 1.8; d < segLen - 1.8; d += 3.2) {
            const tie = new THREE.BoxGeometry(0.34, 0.06, gauge * 2 + 1.1);
            tie.rotateY(rotY);
            tie.translate(
              a.x + ux * d + nx * trackOff,
              0.03,
              a.z + uz * d + nz * trackOff
            );
            railSteelGeos.push(normalizeForMerge(tie));
          }
        }
      }
    }
  }

  // 2b. Intentional Concrete Grade Crossing Decks ONLY where Highway or Boulevards cross Freight Rail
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
        const rotY = Math.atan2(-rdz, rdx);

        // Concrete crossing planks flush with ties (steel rail tops at y=0.16 still sit proudly above y=0.045)
        const deckLen = rail.width + 2.6;
        const deck = new THREE.BoxGeometry(deckLen, 0.045, rd.width + 1.6);
        deck.rotateY(rotY);
        deck.translate(hit.x, 0.024, hit.z);
        gradeCrossingDeckGeos.push(normalizeForMerge(deck));

        // Amber warning hazard bars + crossing gate posts on both road approaches to the tracks
        const rnx = -uz;
        const rnz = ux;
        for (const side of [-1, 1]) {
          const dist = rail.width * 0.5 + 2.6;
          const bx = hit.x + ux * side * dist;
          const bz = hit.z + uz * side * dist;
          const bar = new THREE.PlaneGeometry(0.65, rd.width - 1.2);
          bar.rotateX(-Math.PI / 2);
          bar.rotateY(rotY);
          bar.translate(bx, 0.025, bz);
          gradeCrossingHazardGeos.push(normalizeForMerge(bar));

          // Crossing gate signal post + raised/angled boom arm on the outer curb of each approach
          const postLat = side * (rd.width * 0.5 + 0.6);
          const px = bx + rnx * postLat;
          const pz = bz + rnz * postLat;
          const mast = new THREE.BoxGeometry(0.45, 3.2, 0.45);
          mast.rotateY(rotY);
          mast.translate(px, 1.6, pz);
          railBarrierConcreteGeos.push(normalizeForMerge(mast));

          const boomLen = Math.min(6.5, rd.width * 0.42);
          const boom = new THREE.BoxGeometry(0.2, 0.22, boomLen);
          boom.rotateX(side * 0.48); // Partially raised / broken boom arm
          boom.rotateY(rotY);
          boom.translate(
            px - rnx * side * (boomLen * 0.42),
            1.65 + boomLen * 0.2,
            pz - rnz * side * (boomLen * 0.42)
          );
          railBarrierBeamGeos.push(normalizeForMerge(boom));
        }
      }
    }
  }

  const UNIFIED_ASPHALT_COLOR = 0x363e49;
  if (localStreetBedGeos.length > 0) {
    const localStreetMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: UNIFIED_ASPHALT_COLOR,
        roughness: 0.94,
        metalness: 0.05,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(localStreetBedGeos, localStreetMat, ctx.group, ctx.tracker);
  }
  if (localStreetMarkGeos.length > 0) {
    const localMarkMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x748294,
        roughness: 0.88,
        metalness: 0.05,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(localStreetMarkGeos, localMarkMat, ctx.group, ctx.tracker);
  }
  if (collectorBedGeos.length > 0) {
    const collectorMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: UNIFIED_ASPHALT_COLOR,
        roughness: 0.94,
        metalness: 0.05,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(collectorBedGeos, collectorMat, ctx.group, ctx.tracker);
  }
  if (collectorDashGeos.length > 0) {
    const colDashMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x7e8a99,
        roughness: 0.88,
        metalness: 0.05,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(collectorDashGeos, colDashMat, ctx.group, ctx.tracker);
  }
  if (crosswalkGeos.length > 0) {
    const cwMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xa6b2c0,
        roughness: 0.85,
        metalness: 0.05,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(crosswalkGeos, cwMat, ctx.group, ctx.tracker);
  }
  if (pedestrianAlleyGeos.length > 0) {
    const pedMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xb8c3d0,
        map: sidewalkTex,
        bumpMap: sidewalkBump,
        bumpScale: 0.028,
        roughnessMap: sidewalkRough,
        roughness: 0.92,
        metalness: 0.06,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(pedestrianAlleyGeos, pedMat, ctx.group, ctx.tracker);
  }
  if (bollardGeos.length > 0) {
    const bollardMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xc29346,
        roughness: 0.72,
        metalness: 0.35,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(bollardGeos, bollardMat, ctx.group, ctx.tracker, { castShadow: true });
  }
  if (railBarrierConcreteGeos.length > 0) {
    const railBarrierMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x7b8796,
        roughness: 0.88,
        metalness: 0.14,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(railBarrierConcreteGeos, railBarrierMat, ctx.group, ctx.tracker, {
      castShadow: true,
    });
  }
  if (railBarrierBeamGeos.length > 0) {
    const railBeamMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xd99b26,
        emissive: 0x5c3c08,
        emissiveIntensity: 0.22,
        roughness: 0.72,
        metalness: 0.28,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(railBarrierBeamGeos, railBeamMat, ctx.group, ctx.tracker, { castShadow: true });
  }
  if (gradeCrossingDeckGeos.length > 0) {
    const crossingDeckMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x5c6470,
        map: sidewalkTex,
        bumpMap: sidewalkBump,
        bumpScale: 0.025,
        roughnessMap: sidewalkRough,
        roughness: 0.92,
        metalness: 0.08,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(gradeCrossingDeckGeos, crossingDeckMat, ctx.group, ctx.tracker);
  }
  if (gradeCrossingHazardGeos.length > 0) {
    const crossingHazardMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xe0a12b,
        emissive: 0x593a06,
        emissiveIntensity: 0.22,
        roughness: 0.8,
        metalness: 0.08,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(gradeCrossingHazardGeos, crossingHazardMat, ctx.group, ctx.tracker);
  }
  if (boulevardBedGeos.length > 0) {
    const blvdMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: UNIFIED_ASPHALT_COLOR,
        roughness: 0.94,
        metalness: 0.05,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(boulevardBedGeos, blvdMat, ctx.group, ctx.tracker);
  }
  if (boulevardDashGeos.length > 0) {
    const blvdDashMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x9aa6b5,
        roughness: 0.85,
        metalness: 0.05,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(boulevardDashGeos, blvdDashMat, ctx.group, ctx.tracker);
  }
  if (highwayBedGeos.length > 0) {
    const hwyMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: UNIFIED_ASPHALT_COLOR,
        roughness: 0.94,
        metalness: 0.05,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(highwayBedGeos, hwyMat, ctx.group, ctx.tracker);
  }
  if (highwayDashGeos.length > 0) {
    const dashMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xd9a036,
        emissive: 0x5c3d0c,
        emissiveIntensity: 0.25,
        roughness: 0.8,
        metalness: 0.05,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(highwayDashGeos, dashMat, ctx.group, ctx.tracker);
  }
  if (railBedGeos.length > 0) {
    const ballastMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x4b4642,
        roughness: 0.98,
        metalness: 0.04,
        fovDimFactor: 0.34,
        sharedUniforms,
      })
    );
    mergeAndAdd(railBedGeos, ballastMat, ctx.group, ctx.tracker);
  }
  if (railSteelGeos.length > 0) {
    const steelMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x8b95a5,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.03,
        roughnessMap: alloyRough,
        roughness: 0.75,
        metalness: 0.45,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    mergeAndAdd(railSteelGeos, steelMat, ctx.group, ctx.tracker);
  }
}

function buildUtilitiesLayer(
  ctx: OrganicLayoutBuilderContext,
  layout: MapLayoutData,
  compoundPlinthMat: THREE.Material,
  sharedUniforms: SharedShaderUniforms,
  textures: MapTextureSet
): void {
  const { map: alloyTex, bump: alloyBump, rough: alloyRough } = textures.alloy;
  const utilApronGeos: THREE.BufferGeometry[] = [];
  const utilVoidGeos: THREE.BufferGeometry[] = [];
  const utilRimGeos: THREE.BufferGeometry[] = [];
  const utilGlowGeos: THREE.BufferGeometry[] = [];

  for (const u of layout.cityUtilities) {
    // Pave the full reserved industrial yard parcel when available (eliminates bare asphalt dead zones around circular pits)
    if (u.polygon && u.polygon.length >= 3) {
      const yardGeo = createFlatPolygonGeo(u.polygon, 0.026, METERS_PER_TILE_128);
      if (yardGeo) utilApronGeos.push(yardGeo);
    } else {
      const apron = new THREE.CylinderGeometry(u.radius * 0.92, u.radius * 0.94, 0.06, 20);
      apron.translate(u.x, 0.03, u.z);
      utilApronGeos.push(normalizeForMerge(apron));
    }

    if (u.pitRadius > 0) {
      // Dark recessed pit disc
      const pit = new THREE.CylinderGeometry(u.pitRadius - 0.3, u.pitRadius - 0.3, 0.08, 20);
      pit.translate(u.x, 0.045, u.z);
      utilVoidGeos.push(normalizeForMerge(pit));

      // Raised concrete safety collar ring (segmented ring via torus or ring boxes)
      const ring = new THREE.RingGeometry(u.pitRadius - 0.5, u.pitRadius + 1.1, 24);
      ring.rotateX(-Math.PI / 2);
      ring.translate(u.x, 0.08, u.z);
      utilRimGeos.push(normalizeForMerge(ring));

      // Radial fan / turbine blades inside FAN_PIT or TURBINE_PIT
      if (u.kind === 'FAN_PIT' || u.kind === 'TURBINE_PIT') {
        const blades = u.bladeCount ?? 6;
        for (let b = 0; b < blades; b++) {
          const ang = (b / blades) * Math.PI * 2;
          const blade = new THREE.BoxGeometry(u.pitRadius * 1.75, 0.14, 0.9);
          blade.rotateY(ang);
          blade.translate(u.x, 0.07, u.z);
          utilRimGeos.push(normalizeForMerge(blade));
        }
      } else if (u.kind === 'FURNACE_PIT') {
        const ember = new THREE.CylinderGeometry(u.pitRadius * 0.62, u.pitRadius * 0.62, 0.04, 16);
        ember.translate(u.x, 0.065, u.z);
        utilGlowGeos.push(normalizeForMerge(ember));
      }
    } else if (u.kind === 'WATER_BASIN') {
      const basin = new THREE.CylinderGeometry(u.radius * 0.62, u.radius * 0.62, 0.05, 18);
      basin.translate(u.x, 0.06, u.z);
      utilVoidGeos.push(normalizeForMerge(basin));
    }
  }

  mergeAndAdd(utilApronGeos, compoundPlinthMat, ctx.group, ctx.tracker);
  if (utilVoidGeos.length > 0) {
    const voidMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x0a0e14,
        roughness: 0.95,
        metalness: 0.1,
        fovDimFactor: 0.3,
        sharedUniforms,
      })
    );
    mergeAndAdd(utilVoidGeos, voidMat, ctx.group, ctx.tracker, { receiveShadow: false });
  }
  if (utilRimGeos.length > 0) {
    const rimMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x7c8796,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.04,
        roughnessMap: alloyRough,
        roughness: 0.85,
        metalness: 0.35,
        fovDimFactor: 0.38,
        sharedUniforms,
      })
    );
    mergeAndAdd(utilRimGeos, rimMat, ctx.group, ctx.tracker);
  }
  if (utilGlowGeos.length > 0) {
    const glowMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xea580c,
        emissive: 0xc2410c,
        emissiveIntensity: 0.65,
        roughness: 0.7,
        metalness: 0.1,
        fovDimFactor: 0.5,
        sharedUniforms,
      })
    );
    mergeAndAdd(utilGlowGeos, glowMat, ctx.group, ctx.tracker, { receiveShadow: false });
  }
}

function buildOverheadPipesLayer(
  ctx: OrganicLayoutBuilderContext,
  layout: MapLayoutData,
  sharedUniforms: SharedShaderUniforms,
  textures: MapTextureSet
): void {
  const { map: alloyTex, bump: alloyBump, rough: alloyRough } = textures.alloy;
  const { map: pipeTex, bump: pipeBump, rough: pipeRough } = textures.pipe;
  const pipeGeos: THREE.BufferGeometry[] = [];
  for (const pipe of layout.overheadPipes) {
    const rad = Math.max(0.45, Math.min(1.2, pipe.width * 0.28));
    for (let i = 0; i < pipe.points.length - 1; i++) {
      const a = pipe.points[i];
      const b = pipe.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const rotY = Math.atan2(-dz, dx);

      const cyl = new THREE.CylinderGeometry(rad, rad, len, 10);
      cyl.rotateZ(Math.PI / 2);
      cyl.rotateY(rotY);
      cyl.translate((a.x + b.x) * 0.5, pipe.elevationY, (a.z + b.z) * 0.5);
      applyWorldBoxProjectedUVs(cyl, METERS_PER_TILE_64);
      pipeGeos.push(normalizeForMerge(cyl));
    }
  }
  if (pipeGeos.length > 0) {
    const pipeMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x8fa0b2,
        map: pipeTex,
        bumpMap: pipeBump,
        bumpScale: 0.04,
        roughnessMap: pipeRough,
        roughness: 0.72,
        metalness: 0.42,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(pipeGeos, pipeMat, ctx.group, ctx.tracker, {
      receiveShadow: false,
      castShadow: true,
    });
  }

  const skybridgeDeckGeos: THREE.BufferGeometry[] = [];
  const skybridgeParapetGeos: THREE.BufferGeometry[] = [];
  for (const sb of layout.skybridges ?? []) {
    if (sb.walkable) continue;
    const deck = new THREE.BoxGeometry(sb.length, sb.thickness, sb.width);
    deck.rotateY(sb.rotationY);
    deck.translate(sb.x, sb.elevationY, sb.z);
    applyWorldBoxProjectedUVs(deck, METERS_PER_TILE_64);
    skybridgeDeckGeos.push(normalizeForMerge(deck));

    const sideOff = sb.width * 0.5 + 0.14;
    const ux = Math.cos(sb.rotationY);
    const uz = -Math.sin(sb.rotationY);
    const nx = -uz;
    const nz = ux;
    for (const side of [-1, 1]) {
      const parapet = new THREE.BoxGeometry(sb.length, 0.55, 0.32);
      parapet.rotateY(sb.rotationY);
      parapet.translate(
        sb.x + nx * side * sideOff,
        sb.elevationY + sb.thickness * 0.5 + 0.22,
        sb.z + nz * side * sideOff
      );
      applyWorldBoxProjectedUVs(parapet, METERS_PER_TILE_64);
      skybridgeParapetGeos.push(normalizeForMerge(parapet));
    }
  }
  if (skybridgeDeckGeos.length > 0) {
    const skybridgeMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x8e99a8,
        map: alloyTex,
        bumpMap: alloyBump,
        bumpScale: 0.04,
        roughnessMap: alloyRough,
        roughness: 0.78,
        metalness: 0.34,
        fovDimFactor: 0.42,
        sharedUniforms,
      })
    );
    mergeAndAdd(skybridgeDeckGeos, skybridgeMat, ctx.group, ctx.tracker, { castShadow: true });
  }
  if (skybridgeParapetGeos.length > 0) {
    const parapetMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0x626e7e,
        map: pipeTex,
        bumpMap: pipeBump,
        bumpScale: 0.035,
        roughnessMap: pipeRough,
        roughness: 0.72,
        metalness: 0.45,
        fovDimFactor: 0.4,
        sharedUniforms,
      })
    );
    mergeAndAdd(skybridgeParapetGeos, parapetMat, ctx.group, ctx.tracker, { castShadow: true });
  }
}

function buildObjectiveAnchorsLayer(
  ctx: OrganicLayoutBuilderContext,
  layout: MapLayoutData,
  sharedUniforms: SharedShaderUniforms
): void {
  const anchorGeos: THREE.BufferGeometry[] = [];
  for (const anc of layout.objectiveAnchors) {
    const ring = new THREE.RingGeometry(Math.max(1.5, anc.radius - 0.55), anc.radius, 24);
    ring.rotateX(-Math.PI / 2);
    ring.translate(anc.x, 0.112, anc.z);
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
    mergeAndAdd(anchorGeos, ancMat, ctx.group, ctx.tracker, { receiveShadow: false });
  }
}

function buildPooledLightsLayer(
  ctx: OrganicLayoutBuilderContext,
  map: MapDefinition,
  layout: MapLayoutData,
  corpTint: number
): void {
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
    if (u.kind === 'FURNACE_PIT') {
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

export function buildOrganicLayoutLayer(
  ctx: OrganicLayoutBuilderContext,
  map: MapDefinition,
  sharedUniforms: SharedShaderUniforms,
  textures: MapTextureSet
): void {
  const layout = map.layout;
  if (!layout) return;

  const corpTint = CORP_TINT[layout.corpTheme];
  const compoundPlinthMat = buildPlinthsLayer(ctx, layout, corpTint, sharedUniforms, textures);
  buildArteriesAndStreetsLayer(ctx, layout, sharedUniforms, textures);
  buildUtilitiesLayer(ctx, layout, compoundPlinthMat, sharedUniforms, textures);
  buildOverheadPipesLayer(ctx, layout, sharedUniforms, textures);
  buildObjectiveAnchorsLayer(ctx, layout, sharedUniforms);
  buildPooledLightsLayer(ctx, map, layout, corpTint);
}
