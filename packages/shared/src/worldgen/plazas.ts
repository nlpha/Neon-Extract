import {
  getBlockAABB,
  getBlockOBB,
  minDistToPolygonEdges,
  obbsStrictOverlap,
  pointInConvexPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import type { CivicPlaza, MapColliderBlock } from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { clamp, polygonInradius, randRange, round2, segmentRotationY, type Rng } from './primitives.js';

/**
 * Reserves 1-2 open at-grade Civic Plazas from candidate STREET polygons near major artery
 * bends, intersections, or central downtown avenues. Removes selected polygons from `streetPolys`.
 */
export function reserveCivicPlazas(
  streetPolys: Vec2[][],
  focalPoints: readonly Vec2[],
  rng: Rng
): CivicPlaza[] {
  const plazas: CivicPlaza[] = [];
  const targetPlazas = rng() < 0.72 ? 2 : 1;

  const candidates = streetPolys
    .map((poly, idx) => {
      const centroid = polygonCentroid(poly);
      const area = polygonArea(poly);
      const inradius = polygonInradius(poly);
      let minFocalDist = Math.hypot(centroid.x, centroid.z);
      for (const fp of focalPoints) {
        const d = Math.hypot(centroid.x - fp.x, centroid.z - fp.z);
        if (d < minFocalDist) minFocalDist = d;
      }
      // Prefer parcels with generous inradius (16-28m) close to artery hubs/intersections/downtown
      const sizeBonus = clamp((inradius - 13) * 3.2, 0, 48);
      const score = sizeBonus - minFocalDist * 0.55 - Math.hypot(centroid.x, centroid.z) * 0.12;
      return { idx, poly, centroid, area, inradius, score };
    })
    .filter((c) => c.inradius >= 13.5 && c.area >= 1150)
    .sort((a, b) => b.score - a.score);

  const chosenIndices: number[] = [];
  for (const cand of candidates) {
    if (plazas.length >= targetPlazas) break;
    if (streetPolys.length - chosenIndices.length <= 6) break;
    if (plazas.some((p) => Math.hypot(p.x - cand.centroid.x, p.z - cand.centroid.z) < 105)) {
      continue;
    }

    chosenIndices.push(cand.idx);
    plazas.push({
      id: `plaza_${plazas.length + 1}`,
      x: round2(cand.centroid.x),
      z: round2(cand.centroid.z),
      radius: round2(clamp(cand.inradius, 18, 28)),
      polygon: cand.poly,
    });
  }

  // Fallback: if strict inradius filter yielded 0, pick the single largest street block near center
  if (plazas.length === 0 && streetPolys.length > 6) {
    let bestIdx = 0;
    let bestInr = -1;
    for (let i = 0; i < streetPolys.length; i++) {
      const inr = polygonInradius(streetPolys[i]);
      if (inr > bestInr) {
        bestInr = inr;
        bestIdx = i;
      }
    }
    const poly = streetPolys[bestIdx];
    const c = polygonCentroid(poly);
    chosenIndices.push(bestIdx);
    plazas.push({
      id: 'plaza_1',
      x: round2(c.x),
      z: round2(c.z),
      radius: round2(clamp(bestInr, 15, 28)),
      polygon: poly,
    });
  }

  // Remove selected polygons from streetPolys in descending index order
  chosenIndices.sort((a, b) => b - a);
  for (const idx of chosenIndices) {
    streetPolys.splice(idx, 1);
  }

  return plazas;
}

/**
 * Populates Civic Plazas lightly with gray-box LOW_COVER / MID_COVER perimeter & stall clusters,
 * preserving wide (>= 3.5m) open sightlines across the square.
 */
export function populateCivicPlazas(
  plazas: readonly CivicPlaza[],
  rng: Rng,
  blocks: MapColliderBlock[]
): void {
  const existingObbs = blocks.map((b) => ({ aabb: getBlockAABB(b), obb: getBlockOBB(b) }));

  const canPlace = (cand: MapColliderBlock, poly: readonly Vec2[]): boolean => {
    if (!pointInConvexPolygon(cand.x, cand.z, poly, 0)) return false;
    const minEdge = minDistToPolygonEdges(cand.x, cand.z, poly);
    if (minEdge < Math.max(cand.width, cand.depth) * 0.5 + 1.8) return false;
    const obb = getBlockOBB(cand);
    const padObb = { ...obb, halfW: obb.halfW + 3.8, halfD: obb.halfD + 3.8 };
    for (const ex of existingObbs) {
      if (obbsStrictOverlap(padObb, ex.obb, 1e-3)) return false;
    }
    return true;
  };

  for (const plaza of plazas) {
    let covSeq = 1;
    const poly = plaza.polygon;

    // 1. Optional low central plinth / monument planter (leaves wide radial sightlines around it)
    if (rng() < 0.7) {
      const rot0 = segmentRotationY(
        poly[1].x - poly[0].x,
        poly[1].z - poly[0].z
      );
      const monument: MapColliderBlock = {
        id: `${plaza.id}_cov_${covSeq}`,
        meshId: 'demo_cover_low',
        x: plaza.x,
        z: plaza.z,
        width: round2(randRange(rng, 3.6, 5.0)),
        depth: round2(randRange(rng, 2.2, 3.4)),
        visualHeight: 1.15,
        rotationY: rot0,
        coverType: 'LOW_COVER',
      };
      if (canPlace(monument, poly)) {
        blocks.push(monument);
        existingObbs.push({ aabb: getBlockAABB(monument), obb: getBlockOBB(monument) });
        covSeq++;
      }
    }

    // 2. Perimeter benches / transit kiosk stalls inset ~4.5-6m along longer polygon edges
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const edgeLen = Math.hypot(dx, dz);
      if (edgeLen < 16) continue;
      if (covSeq > 6) break;

      const ux = dx / edgeLen;
      const uz = dz / edgeLen;
      // Inward normal for CCW polygon (positive winding): (-uz, ux)
      const inNx = -uz;
      const inNz = ux;
      const rotY = segmentRotationY(ux, uz);
      const t = randRange(rng, 0.34, 0.66);
      const inset = randRange(rng, 4.4, 6.2);

      const roll = rng();
      const isKiosk = roll < 0.35;
      const isObstacle = !isKiosk && roll < 0.72;
      const cand: MapColliderBlock = {
        id: `${plaza.id}_cov_${covSeq}`,
        meshId: isKiosk ? 'demo_cover_mid' : isObstacle ? 'demo_obstacle_low' : 'demo_cover_low',
        x: round2(a.x + dx * t + inNx * inset),
        z: round2(a.z + dz * t + inNz * inset),
        width: round2(isKiosk ? randRange(rng, 3.0, 4.0) : randRange(rng, 3.4, 4.6)),
        depth: round2(isKiosk ? randRange(rng, 1.8, 2.4) : 1.2),
        visualHeight: isKiosk ? 2.1 : isObstacle ? 0.55 : 1.1,
        rotationY: rotY,
        coverType: isKiosk ? 'MID_COVER' : isObstacle ? 'LOW_OBSTACLE' : 'LOW_COVER',
      };

      if (canPlace(cand, poly)) {
        blocks.push(cand);
        existingObbs.push({ aabb: getBlockAABB(cand), obb: getBlockOBB(cand) });
        covSeq++;
      }
    }
  }
}
