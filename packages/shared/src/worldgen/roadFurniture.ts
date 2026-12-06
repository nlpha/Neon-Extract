import {
  circleIntersectsOBB,
  distancePointToSegment,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  obbsStrictOverlap,
  pointInPolygon,
  type AABB2D,
  type OBB2D,
} from '../geometry.js';
import {
  OUTER_LAYER_MAP_SIZE_M,
  type BoulevardCorridor,
  type CityBlock,
  type CityUtilitySite,
  type CivicPlaza,
  type CompoundGate,
  type MapArtery,
  type MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { intersectSegments, randRange, round2, segmentRotationY, type Rng } from './primitives.js';

const HALF_MAP = OUTER_LAYER_MAP_SIZE_M * 0.5;

export interface PlacedEntry {
  block: MapColliderBlock;
  aabb: AABB2D;
  obb: OBB2D;
}

interface CoverSpec {
  meshId: string;
  coverType: 'MID_COVER' | 'LOW_COVER' | 'LOW_OBSTACLE';
  width: number;
  depth: number;
  visualHeight: number;
}

const VEHICLE_SPECS: readonly CoverSpec[] = [
  { meshId: 'demo_vehicle_mid', coverType: 'MID_COVER', width: 4.6, depth: 2.0, visualHeight: 1.8 },
  { meshId: 'demo_vehicle_mid', coverType: 'MID_COVER', width: 5.2, depth: 2.2, visualHeight: 2.1 },
  { meshId: 'demo_vehicle_mid', coverType: 'MID_COVER', width: 6.2, depth: 2.4, visualHeight: 2.45 },
];

const CURB_COMPANION_SPECS: readonly CoverSpec[] = [
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.15, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.8, depth: 1.2, visualHeight: 1.15 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.6, depth: 1.7, visualHeight: 1.95 },
];

function pick<T>(arr: readonly T[], rng: Rng): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function obbWithinMapBounds(
  x: number,
  z: number,
  width: number,
  depth: number,
  rotationY: number,
  margin = 11.0
): boolean {
  const corners = getBlockCorners2D({ x, z, width, depth, rotationY });
  for (const c of corners) {
    if (
      c.x < -HALF_MAP + margin ||
      c.x > HALF_MAP - margin ||
      c.z < -HALF_MAP + margin ||
      c.z > HALF_MAP - margin
    ) {
      return false;
    }
  }
  return true;
}

function isClearOfGates(
  cand: MapColliderBlock,
  gates: readonly CompoundGate[],
  minClearance: number
): boolean {
  if (gates.length === 0) return true;
  const obb = getBlockOBB(cand);
  for (const g of gates) {
    if (circleIntersectsOBB(g.x, g.z, minClearance, obb)) return false;
  }
  return true;
}

function isInsideReservedParcel(
  cand: MapColliderBlock,
  cityBlocks: readonly CityBlock[],
  plazas: readonly CivicPlaza[],
  cityUtilities: readonly CityUtilitySite[]
): boolean {
  const pts: Vec2[] = [{ x: cand.x, z: cand.z }, ...getBlockCorners2D(cand)];
  for (const p of pts) {
    for (const cb of cityBlocks) {
      if (pointInPolygon(p.x, p.z, cb.polygon)) return true;
    }
    for (const pl of plazas) {
      if (pointInPolygon(p.x, p.z, pl.polygon)) return true;
    }
    for (const u of cityUtilities) {
      if (u.polygon && u.polygon.length >= 3) {
        if (pointInPolygon(p.x, p.z, u.polygon)) return true;
      } else if (Math.hypot(p.x - u.x, p.z - u.z) <= u.radius + 1.5) {
        return true;
      }
    }
  }
  return false;
}

function hasRoadOverlap(
  cand: MapColliderBlock,
  placed: readonly PlacedEntry[],
  wallClearance: number,
  coverClearance: number,
  clusterPrefix?: string,
  clusterClearance = 0.85
): boolean {
  const candOBB = getBlockOBB(cand);
  const candAABB = getBlockAABB(cand);

  for (const existing of placed) {
    const isWall = existing.block.coverType === 'FULL_WALL';
    const sameCluster = clusterPrefix !== undefined && existing.block.id.startsWith(clusterPrefix);
    const pad = sameCluster ? clusterClearance : isWall ? wallClearance : coverClearance;

    if (
      candAABB.maxX + pad <= existing.aabb.minX ||
      candAABB.minX - pad >= existing.aabb.maxX ||
      candAABB.maxZ + pad <= existing.aabb.minZ ||
      candAABB.minZ - pad >= existing.aabb.maxZ
    ) {
      continue;
    }

    const paddedCand: OBB2D = {
      ...candOBB,
      halfW: candOBB.halfW + pad * 0.5,
      halfD: candOBB.halfD + pad * 0.5,
    };
    const paddedExisting: OBB2D = {
      ...existing.obb,
      halfW: existing.obb.halfW + pad * 0.5,
      halfD: existing.obb.halfD + pad * 0.5,
    };
    if (obbsStrictOverlap(paddedCand, paddedExisting, 1e-3)) {
      return true;
    }
  }
  return false;
}

function distToAnyArtery(x: number, z: number, arteries: readonly MapArtery[]): number {
  let best = Infinity;
  for (const art of arteries) {
    const halfW = art.width * 0.5;
    for (let i = 0; i < art.points.length - 1; i++) {
      const d =
        distancePointToSegment(
          x,
          z,
          art.points[i].x,
          art.points[i].z,
          art.points[i + 1].x,
          art.points[i + 1].z
        ) - halfW;
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Places structured, road-tier-aware gray-box cover formations across:
 * 1. Wide City Boulevards (16-20m): sector checkpoints (chicanes), transit stop islands, medians + wrecks
 * 2. Boulevard-to-Highway Intersections: 3-4 piece angled convoy pileup clusters
 * 3. Local Collector Streets (7-9m): paired 2-piece curb cover pockets
 */
export function placeStructuredRoadFurniture(
  cityBlocks: readonly CityBlock[],
  arteries: readonly MapArtery[],
  boulevards: readonly BoulevardCorridor[],
  plazas: readonly CivicPlaza[],
  cityUtilities: readonly CityUtilitySite[],
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  const allGates: CompoundGate[] = [];
  for (const cb of cityBlocks) {
    if (cb.gates) allGates.push(...cb.gates);
  }

  const tryPlace = (
    cand: MapColliderBlock,
    wallClearance: number,
    coverClearance: number,
    clusterPrefix?: string,
    clusterClearance = 0.85
  ): boolean => {
    if (!obbWithinMapBounds(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, 11.0)) {
      return false;
    }
    if (!isClearOfGates(cand, allGates, 7.5)) return false;
    if (isInsideReservedParcel(cand, cityBlocks, plazas, cityUtilities)) return false;
    if (
      hasRoadOverlap(cand, placed, wallClearance, coverClearance, clusterPrefix, clusterClearance)
    ) {
      return false;
    }
    commitBlock(cand);
    return true;
  };

  let seq = 1;

  // 1. Boulevard-to-Highway Intersection Pileup Clusters (3-4 angled vehicles/crates)
  const highways = arteries.filter((a) => a.kind === 'HIGHWAY');
  const pileupCenters: Vec2[] = [];

  for (const blvd of boulevards) {
    for (const hwy of highways) {
      for (let i = 0; i < hwy.points.length - 1; i++) {
        const hit = intersectSegments(blvd.a, blvd.b, hwy.points[i], hwy.points[i + 1]);
        if (!hit) continue;
        if (pileupCenters.some((p) => Math.hypot(p.x - hit.x, p.z - hit.z) < 40)) continue;

        const baseRot = segmentRotationY(
          hwy.points[i + 1].x - hwy.points[i].x,
          hwy.points[i + 1].z - hwy.points[i].z
        );
        const clusterPrefix = `int_pileup_${seq}_`;
        const cos = Math.cos(baseRot);
        const sin = Math.sin(baseRot);
        const toW = (lx: number, lz: number): Vec2 => ({
          x: round2(hit.x + lx * cos + lz * sin),
          z: round2(hit.z - lx * sin + lz * cos),
        });

        const v1 = pick(VEHICLE_SPECS, rng);
        const v2 = pick(VEHICLE_SPECS, rng);
        const pieces: Array<{ spec: CoverSpec; lx: number; lz: number; yawOff: number }> = [
          { spec: v1, lx: -3.2, lz: -2.0, yawOff: randRange(rng, 0.25, 0.55) },
          { spec: v2, lx: 3.4, lz: 2.2, yawOff: randRange(rng, -0.55, -0.22) },
          {
            spec: { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.2, depth: 1.2, visualHeight: 1.1 },
            lx: -3.8,
            lz: 2.8,
            yawOff: randRange(rng, -0.25, 0.25),
          },
          {
            spec: { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.8, depth: 1.2, visualHeight: 1.1 },
            lx: 4.0,
            lz: -2.6,
            yawOff: randRange(rng, 1.2, 1.7),
          },
        ];

        let placedAny = false;
        pieces.forEach((pc, idx) => {
          const wp = toW(pc.lx, pc.lz);
          const cand: MapColliderBlock = {
            id: `${clusterPrefix}${idx + 1}`,
            meshId: pc.spec.meshId,
            x: wp.x,
            z: wp.z,
            width: pc.spec.width,
            depth: pc.spec.depth,
            visualHeight: pc.spec.visualHeight,
            rotationY: round2(baseRot + pc.yawOff),
            coverType: pc.spec.coverType,
          };
          if (tryPlace(cand, 3.0, 2.2, clusterPrefix, 1.1)) {
            placedAny = true;
          }
        });

        if (placedAny) {
          pileupCenters.push({ x: hit.x, z: hit.z });
          seq++;
        }
      }
    }
  }

  // 2. Wide City Boulevards (16-20m): Checkpoints, Transit Stop Islands, & Median/Wreck Strips
  for (const blvd of boulevards) {
    const dx = blvd.b.x - blvd.a.x;
    const dz = blvd.b.z - blvd.a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 60) continue;

    const ux = dx / segLen;
    const uz = dz / segLen;
    const nx = -uz;
    const nz = ux;
    const rotY = segmentRotationY(ux, uz);
    let checkpointsOnBlvd = 0;

    for (let d = 32; d < segLen - 32; d += randRange(rng, 34, 46)) {
      const cx = round2(blvd.a.x + ux * d);
      const cz = round2(blvd.a.z + uz * d);

      // Leave intersections with highways/rail clean for pileups & crossings
      if (distToAnyArtery(cx, cz, arteries) < 16) continue;
      if (pileupCenters.some((p) => Math.hypot(p.x - cx, p.z - cz) < 26)) continue;

      const roll = rng();

      if (checkpointsOnBlvd < 2 && blvd.width >= 15.5 && roll < 0.34) {
        // Boulevard Sector Checkpoint: staggered chicane barriers + side guard booth
        const prefix = `blvd_chk_${seq}_`;
        const barLen = round2(Math.min(6.2, blvd.width * 0.34));
        const latOff = round2(blvd.width * 0.24);
        const stagger = 3.0;

        const leftBarrier: MapColliderBlock = {
          id: `${prefix}w1`,
          meshId: 'demo_cover_mid',
          x: round2(cx - ux * stagger - nx * latOff),
          z: round2(cz - uz * stagger - nz * latOff),
          width: 1.4,
          depth: barLen,
          visualHeight: 2.1,
          rotationY: rotY,
          coverType: 'MID_COVER',
        };
        const rightBarrier: MapColliderBlock = {
          id: `${prefix}w2`,
          meshId: 'demo_cover_mid',
          x: round2(cx + ux * stagger + nx * latOff),
          z: round2(cz + uz * stagger + nz * latOff),
          width: 1.4,
          depth: barLen,
          visualHeight: 2.1,
          rotationY: rotY,
          coverType: 'MID_COVER',
        };
        const boothSide = rng() < 0.5 ? 1 : -1;
        const booth: MapColliderBlock = {
          id: `${prefix}booth`,
          meshId: 'demo_cover_mid',
          x: round2(cx + ux * (-boothSide * 1.2) + nx * (boothSide * (blvd.width * 0.34))),
          z: round2(cz + uz * (-boothSide * 1.2) + nz * (boothSide * (blvd.width * 0.34))),
          width: 3.0,
          depth: 1.9,
          visualHeight: 2.25,
          rotationY: rotY,
          coverType: 'MID_COVER',
        };

        const ok1 = tryPlace(leftBarrier, 2.4, 2.2, prefix, 1.4);
        const ok2 = tryPlace(rightBarrier, 2.4, 2.2, prefix, 1.4);
        if (ok1 || ok2) {
          tryPlace(booth, 2.0, 1.8, prefix, 1.2);
          checkpointsOnBlvd++;
          seq++;
        }
      } else if (roll < 0.64) {
        // Boulevard Transit Stop Island: low platform + mid-cover shelter kiosk
        const prefix = `blvd_stop_${seq}_`;
        const plat: MapColliderBlock = {
          id: `${prefix}plat`,
          meshId: 'demo_obstacle_low',
          x: cx,
          z: cz,
          width: 6.4,
          depth: 2.2,
          visualHeight: 0.45,
          rotationY: rotY,
          coverType: 'LOW_OBSTACLE',
        };
        const shelter: MapColliderBlock = {
          id: `${prefix}kiosk`,
          meshId: 'demo_cover_mid',
          x: round2(cx + ux * 1.6),
          z: round2(cz + uz * 1.6),
          width: 3.2,
          depth: 1.5,
          visualHeight: 2.1,
          rotationY: rotY,
          coverType: 'MID_COVER',
        };
        // Place shelter first (or platform alone) with safe lane clearance on both sides
        if (tryPlace(shelter, 3.2, 2.4, prefix, 0.9)) {
          // Place low barrier bench beside shelter instead of overlapping platform
          const bench: MapColliderBlock = {
            id: `${prefix}bench`,
            meshId: 'demo_cover_low',
            x: round2(cx - ux * 2.4),
            z: round2(cz - uz * 2.4),
            width: 3.2,
            depth: 1.1,
            visualHeight: 1.05,
            rotationY: rotY,
            coverType: 'LOW_COVER',
          };
          tryPlace(bench, 3.0, 2.0, prefix, 0.9);
          seq++;
        } else if (tryPlace(plat, 3.2, 2.4, prefix, 0.9)) {
          seq++;
        }
      } else {
        // Boulevard Median Strip + optional stalled lane vehicle
        const prefix = `blvd_med_${seq}_`;
        const median: MapColliderBlock = {
          id: `${prefix}bar`,
          meshId: 'demo_cover_low',
          x: cx,
          z: cz,
          width: round2(randRange(rng, 8.0, 11.0)),
          depth: 1.25,
          visualHeight: 1.1,
          rotationY: rotY,
          coverType: 'LOW_COVER',
        };
        const okMed = tryPlace(median, 3.2, 2.4, prefix, 1.2);
        if (okMed && rng() < 0.6) {
          const veh = pick(VEHICLE_SPECS, rng);
          const side = rng() < 0.5 ? 1 : -1;
          const lat = side * randRange(rng, 4.2, 5.2);
          const along = randRange(rng, -3.5, 3.5);
          const car: MapColliderBlock = {
            id: `${prefix}veh`,
            meshId: veh.meshId,
            x: round2(cx + ux * along + nx * lat),
            z: round2(cz + uz * along + nz * lat),
            width: veh.width,
            depth: veh.depth,
            visualHeight: veh.visualHeight,
            rotationY: round2(rotY + randRange(rng, -0.26, 0.26)),
            coverType: veh.coverType,
          };
          tryPlace(car, 2.6, 2.2, prefix, 1.4);
        }
        if (okMed) seq++;
      }
    }
  }

  // 3. Local Collector Streets (7-9m): Structured 2-piece Curb Cover Pockets
  const pocketCenters: Vec2[] = [];
  const maxPockets = 44;

  for (const cb of cityBlocks) {
    if (pocketCenters.length >= maxPockets) break;
    // Keep tight SPRAWL_MAZE alleys clean so players never get jammed in 4m passages
    if (cb.neighborhood === 'SPRAWL_MAZE') continue;

    const poly = cb.polygon;
    const n = poly.length;

    for (let i = 0; i < n && pocketCenters.length < maxPockets; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const edgeLen = Math.hypot(dx, dz);
      if (edgeLen < 19) continue;
      if (rng() > 0.36) continue;

      const ux = dx / edgeLen;
      const uz = dz / edgeLen;
      let nx = uz;
      let nz = -ux;
      const midX = (a.x + b.x) * 0.5;
      const midZ = (a.z + b.z) * 0.5;
      if ((midX - cb.centroid.x) * nx + (midZ - cb.centroid.z) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }

      const streetOffset = randRange(rng, 3.2, 4.0);
      const alongJitter = randRange(rng, -edgeLen * 0.16, edgeLen * 0.16);
      const wx = round2(midX + ux * alongJitter + nx * streetOffset);
      const wz = round2(midZ + uz * alongJitter + nz * streetOffset);

      if (pocketCenters.some((p) => Math.hypot(p.x - wx, p.z - wz) < 24)) continue;
      if (distToAnyArtery(wx, wz, arteries) < 8) continue;

      const edgeRotY = segmentRotationY(ux, uz);
      const prefix = `road_pkt_${seq}_`;
      const primary = pick(VEHICLE_SPECS, rng);
      const primaryCand: MapColliderBlock = {
        id: `${prefix}a`,
        meshId: primary.meshId,
        x: wx,
        z: wz,
        width: primary.width,
        depth: primary.depth,
        visualHeight: primary.visualHeight,
        rotationY: round2(edgeRotY + randRange(rng, -0.16, 0.16)),
        coverType: primary.coverType,
      };

      if (!tryPlace(primaryCand, 2.8, 2.4, prefix, 1.0)) continue;

      // Companion low barrier/crate forming a 2-piece tactical pocket along the curb
      const comp = pick(CURB_COMPANION_SPECS, rng);
      const dirSign = rng() < 0.5 ? 1 : -1;
      const compDist = primary.width * 0.5 + comp.width * 0.5 + 1.4;
      const compCand: MapColliderBlock = {
        id: `${prefix}b`,
        meshId: comp.meshId,
        x: round2(wx + ux * (dirSign * compDist) - nx * 0.25),
        z: round2(wz + uz * (dirSign * compDist) - nz * 0.25),
        width: comp.width,
        depth: comp.depth,
        visualHeight: comp.visualHeight,
        rotationY: round2(edgeRotY + randRange(rng, -0.35, 0.35)),
        coverType: comp.coverType,
      };
      tryPlace(compCand, 2.4, 2.0, prefix, 1.0);

      pocketCenters.push({ x: wx, z: wz });
      seq++;
    }
  }

  // 4. Tall Urban Freight Rail Corridor Walls (`rail_corridor_wall`, FULL_WALL 4.5m) with 3-5 wide shattered breaches per side
  const railArteries = arteries.filter((a) => a.kind === 'FREIGHT_RAIL');
  const nearCrossingRoad = (px: number, pz: number): boolean => {
    for (const hwy of highways) {
      for (let i = 0; i < hwy.points.length - 1; i++) {
        const d = distancePointToSegment(
          px,
          pz,
          hwy.points[i].x,
          hwy.points[i].z,
          hwy.points[i + 1].x,
          hwy.points[i + 1].z
        );
        if (d < hwy.width * 0.5 + 15.0) return true;
      }
    }
    for (const blvd of boulevards) {
      const d = distancePointToSegment(px, pz, blvd.a.x, blvd.a.z, blvd.b.x, blvd.b.z);
      if (d < blvd.width * 0.5 + 12.0) return true;
    }
    return false;
  };

  for (const rail of railArteries) {
    for (let i = 0; i < rail.points.length - 1; i++) {
      const ra = rail.points[i];
      const rb = rail.points[i + 1];
      const dx = rb.x - ra.x;
      const dz = rb.z - ra.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 60) continue;
      const ux = dx / segLen;
      const uz = dz / segLen;
      const nx = -uz;
      const nz = ux;
      const rotY = segmentRotationY(ux, uz);
      const wallLat = rail.width * 0.5 + 1.4;

      for (const side of [-1, 1] as const) {
        const runPrefix = `rail_corridor_${i}_${side > 0 ? 'p' : 'n'}_`;

        // Roll 3-5 irregular wide shattered breaches (24-38m wide) along this rail wall side
        const breachCount = 3 + Math.floor(rng() * 3);
        const breaches: Array<{ center: number; halfW: number }> = [];
        for (let attempt = 0; attempt < 40 && breaches.length < breachCount; attempt++) {
          const center = randRange(rng, 42, segLen - 42);
          const bx = ra.x + ux * center + nx * side * wallLat;
          const bz = ra.z + uz * center + nz * side * wallLat;
          if (nearCrossingRoad(bx, bz)) continue;
          if (breaches.some((b) => Math.abs(b.center - center) < 52)) continue;
          breaches.push({ center, halfW: randRange(rng, 12.0, 19.0) });
        }

        const inBreach = (d: number): boolean =>
          breaches.some((b) => Math.abs(d - b.center) <= b.halfW);

        // Place continuous 4.5m tall wall panels everywhere outside breaches & crossings
        const panelLen = 18.0;
        const seam = 0.25;
        let d = 18.0 + panelLen * 0.5;
        while (d < segLen - 18.0) {
          const wx = round2(ra.x + ux * d + nx * side * wallLat);
          const wz = round2(ra.z + uz * d + nz * side * wallLat);

          if (!inBreach(d) && !nearCrossingRoad(wx, wz)) {
            const wallCand: MapColliderBlock = {
              id: `${runPrefix}w${seq++}`,
              meshId: 'rail_corridor_wall',
              x: wx,
              z: wz,
              width: panelLen,
              depth: 1.35,
              visualHeight: 4.5,
              rotationY: rotY,
              coverType: 'FULL_WALL',
            };
            tryPlace(wallCand, 2.2, 2.0, runPrefix, 0.15);
          }

          d += panelLen + seam;
        }

        // Scatter shattered concrete rubble chunks at the jagged edges of each blown-out breach
        for (const br of breaches) {
          for (const edgeSign of [-1, 1] as const) {
            if (rng() > 0.72) continue;
            const rd = br.center + edgeSign * (br.halfW - 1.4);
            const rx = round2(ra.x + ux * rd + nx * side * (wallLat + randRange(rng, -0.6, 0.8)));
            const rz = round2(ra.z + uz * rd + nz * side * (wallLat + randRange(rng, -0.6, 0.8)));
            const rubbleCand: MapColliderBlock = {
              id: `${runPrefix}r${seq++}`,
              meshId: 'rail_wall_rubble',
              x: rx,
              z: rz,
              width: round2(randRange(rng, 2.4, 3.4)),
              depth: round2(randRange(rng, 1.0, 1.35)),
              visualHeight: round2(randRange(rng, 0.95, 1.25)),
              rotationY: round2(rotY + randRange(rng, -0.55, 0.55)),
              coverType: 'LOW_COVER',
            };
            tryPlace(rubbleCand, 1.6, 1.4, runPrefix, 0.4);
          }
        }
      }
    }
  }
}
