import {
  distancePointToSegment,
  ensurePositiveWinding,
  getBlockOBB,
  insetConvexPolygon,
  obbsStrictOverlap,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import type {
  BoulevardCorridor,
  CompoundGate,
  CorpTheme,
  MapArtery,
  MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import {
  HALF_SIZE,
  clamp,
  intersectSegments,
  polygonInradius,
  randRange,
  round2,
  segmentRotationY,
  type Rng,
  type SuperDraft,
} from './primitives.js';

function polygonHasSelfIntersection(poly: readonly Vec2[]): boolean {
  const n = poly.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = poly[i];
    const a2 = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent
      const b1 = poly[j];
      const b2 = poly[(j + 1) % n];
      const hit = intersectSegments(a1, a2, b1, b2);
      if (hit && hit.t > 1e-3 && hit.t < 1 - 1e-3 && hit.u > 1e-3 && hit.u < 1 - 1e-3) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Stage 4: Selects mega-COMPOUND super-blocks:
 * - KUROGANE / VANGUARD (global megacorps): 3-4 compounds placed strictly ACROSS the primary
 *   highway (far/top -Z side from bottom +Z player spawns) so players must cross the highway
 *   to reach corp compounds & objectives.
 * - AEGIS (local civic/infrastructure giant): 5-6 compounds distributed across BOTH sides of
 *   the highway throughout the entire city.
 */
export function selectCompounds(
  superDrafts: SuperDraft[],
  corpTheme: CorpTheme,
  hasBulkhead: boolean,
  corpRng: Rng
): SuperDraft[] {
  const targetCompounds =
    corpTheme === 'AEGIS'
      ? corpRng() < 0.5
        ? 6
        : 5
      : corpRng() < 0.5
        ? 4
        : 3;
  const compoundPool = [...superDrafts]
    .filter((d) => d.area >= 8500 && d.inradius >= 28)
    .sort((a, b) => {
      const bhBiasA = hasBulkhead ? a.bulkheadProximity * 0.2 : 0;
      const bhBiasB = hasBulkhead ? b.bulkheadProximity * 0.2 : 0;
      return bhBiasB + (b.area / 28000) * 0.8 - (bhBiasA + (a.area / 28000) * 0.8);
    });

  const selectedCompounds: SuperDraft[] = [];
  const usedSectors = new Set<number>();

  if (corpTheme === 'AEGIS') {
    // AEGIS: Local civic giant — spread 5-6 compounds across BOTH sides of the highway (all 4 quadrants)
    const quadrantOrder = corpRng() < 0.5 ? [0, 3, 1, 2] : [1, 2, 0, 3];
    for (const q of quadrantOrder) {
      if (selectedCompounds.length >= targetCompounds) break;
      const cand = compoundPool.find(
        (d) =>
          d.quadrant === q &&
          d.role !== 'COMPOUND' &&
          !selectedCompounds.some(
            (s) => Math.hypot(s.centroid.x - d.centroid.x, s.centroid.z - d.centroid.z) < 155
          )
      );
      if (cand) {
        cand.role = 'COMPOUND';
        usedSectors.add(cand.sectorId);
        selectedCompounds.push(cand);
      }
    }
    for (const cand of compoundPool) {
      if (selectedCompounds.length >= targetCompounds) break;
      if (cand.role === 'COMPOUND' || usedSectors.has(cand.sectorId)) continue;
      if (
        !selectedCompounds.some(
          (s) => Math.hypot(s.centroid.x - cand.centroid.x, s.centroid.z - cand.centroid.z) < 135
        )
      ) {
        cand.role = 'COMPOUND';
        usedSectors.add(cand.sectorId);
        selectedCompounds.push(cand);
      }
    }
    const minAegis = Math.min(5, compoundPool.length);
    for (const cand of compoundPool) {
      if (selectedCompounds.length >= minAegis) break;
      if (cand.role === 'COMPOUND') continue;
      if (
        !selectedCompounds.some(
          (s) => Math.hypot(s.centroid.x - cand.centroid.x, s.centroid.z - cand.centroid.z) < 115
        )
      ) {
        cand.role = 'COMPOUND';
        selectedCompounds.push(cand);
      }
    }
    return selectedCompounds;
  }

  // KUROGANE & VANGUARD: Place 3-4 compounds strictly on the FAR / TOP side across the highway
  // (spread left-to-right across distinct sectors so players must cross the highway from bottom spawns)
  const farSidePool = compoundPool.filter((d) => d.acrossHighway);

  // Pass 1: Spread across distinct far-side sectors (min 145m apart)
  for (const cand of farSidePool) {
    if (selectedCompounds.length >= targetCompounds) break;
    if (usedSectors.has(cand.sectorId)) continue;
    if (
      !selectedCompounds.some(
        (s) => Math.hypot(s.centroid.x - cand.centroid.x, s.centroid.z - cand.centroid.z) < 145
      )
    ) {
      cand.role = 'COMPOUND';
      usedSectors.add(cand.sectorId);
      selectedCompounds.push(cand);
    }
  }

  // Pass 2: Relax spacing / sector uniqueness within far-side pool so we stay strictly across the highway
  for (const cand of farSidePool) {
    if (selectedCompounds.length >= targetCompounds) break;
    if (cand.role === 'COMPOUND') continue;
    if (
      !selectedCompounds.some(
        (s) => Math.hypot(s.centroid.x - cand.centroid.x, s.centroid.z - cand.centroid.z) < 105
      )
    ) {
      cand.role = 'COMPOUND';
      selectedCompounds.push(cand);
    }
  }

  // Pass 3: Emergency fallback (only if far side had < 3 qualifying large drafts) — pick northernmost remaining
  const minGlobal = Math.min(3, compoundPool.length);
  if (selectedCompounds.length < minGlobal) {
    const northernRemaining = compoundPool
      .filter((d) => d.role !== 'COMPOUND')
      .sort((a, b) => a.centroid.z - b.centroid.z);
    for (const cand of northernRemaining) {
      if (selectedCompounds.length >= minGlobal) break;
      if (
        !selectedCompounds.some(
          (s) => Math.hypot(s.centroid.x - cand.centroid.x, s.centroid.z - cand.centroid.z) < 110
        )
      ) {
        cand.role = 'COMPOUND';
        selectedCompounds.push(cand);
      }
    }
  }

  return selectedCompounds;
}

/**
 * Attempts to merge a mega-COMPOUND with one adjacent STREET block across a local street/avenue,
 * forming a true multi-block L-shaped / T-shaped mega-compound that absorbs the road strip between them.
 */
export function tryAnnexAdjacentStreetBlock(
  compPolyRaw: Vec2[],
  streetPolys: Vec2[][],
  otherPolys: readonly Vec2[][],
  arteries: readonly MapArtery[],
  boulevards: readonly BoulevardCorridor[] = []
): { mergedPoly: Vec2[]; annexedIndex: number } | null {
  const compPoly = ensurePositiveWinding(compPolyRaw);
  const nC = compPoly.length;

  let bestResult: { mergedPoly: Vec2[]; annexedIndex: number; score: number } | null = null;

  for (let sIdx = 0; sIdx < streetPolys.length; sIdx++) {
    const streetPoly = ensurePositiveWinding(streetPolys[sIdx]);
    const nS = streetPoly.length;
    if (nS < 3 || polygonInradius(streetPoly) < 13.5) continue;

    for (let i = 0; i < nC; i++) {
      const cA = compPoly[i];
      const cB = compPoly[(i + 1) % nC];
      const cDx = cB.x - cA.x;
      const cDz = cB.z - cA.z;
      const lenC = Math.hypot(cDx, cDz);
      if (lenC < 26) continue;
      const uxC = cDx / lenC;
      const uzC = cDz / lenC;
      // Outward normal for positive-wound polygon: (uzC, -uxC)
      const outNx = uzC;
      const outNz = -uxC;

      for (let j = 0; j < nS; j++) {
        const sA = streetPoly[j];
        const sB = streetPoly[(j + 1) % nS];
        const sDx = sB.x - sA.x;
        const sDz = sB.z - sA.z;
        const lenS = Math.hypot(sDx, sDz);
        if (lenS < 18) continue;
        const uxS = sDx / lenS;
        const uzS = sDz / lenS;

        // Edges must face each other (roughly anti-parallel)
        if (uxC * uxS + uzC * uzS > -0.88) continue;

        // Perpendicular gap from compound edge outward to target block edge (supports local streets & 15-18m primary avenues)
        const gapA = (sA.x - cA.x) * outNx + (sA.z - cA.z) * outNz;
        const gapB = (sB.x - cA.x) * outNx + (sB.z - cA.z) * outNz;
        if (gapA < 4.5 || gapA > 28.0 || gapB < 4.5 || gapB > 28.0) continue;
        if (Math.abs(gapA - gapB) > 8.0) continue;

        // Project sB (earlier along cA->cB) and sA (later along cA->cB) onto compound edge
        const projStart = ((sB.x - cA.x) * uxC + (sB.z - cA.z) * uzC) / lenC;
        const projEnd = ((sA.x - cA.x) * uxC + (sA.z - cA.z) * uzC) / lenC;
        const t0 = clamp(projStart, 0, 1);
        const t1 = clamp(projEnd, 0, 1);
        const overlapLen = (t1 - t0) * lenC;
        if (overlapLen < 16 || overlapLen < lenS * 0.65) continue;

        // Must not cross any major HIGHWAY, FREIGHT_RAIL, or BOULEVARD corridor
        const bridgeMidX = (cA.x + uxC * lenC * (t0 + t1) * 0.5 + (sA.x + sB.x) * 0.5) * 0.5;
        const bridgeMidZ = (cA.z + uzC * lenC * (t0 + t1) * 0.5 + (sA.z + sB.z) * 0.5) * 0.5;
        let crossesMajorRoad = false;
        for (const art of arteries) {
          for (let k = 0; k < art.points.length - 1; k++) {
            const d = distancePointToSegment(
              bridgeMidX,
              bridgeMidZ,
              art.points[k].x,
              art.points[k].z,
              art.points[k + 1].x,
              art.points[k + 1].z
            );
            if (d < art.width * 0.5 + 4.0) {
              crossesMajorRoad = true;
              break;
            }
          }
          if (crossesMajorRoad) break;
        }
        if (!crossesMajorRoad) {
          for (const blvd of boulevards) {
            const d = distancePointToSegment(
              bridgeMidX,
              bridgeMidZ,
              blvd.a.x,
              blvd.a.z,
              blvd.b.x,
              blvd.b.z
            );
            if (d < blvd.width * 0.5 + 4.0) {
              crossesMajorRoad = true;
              break;
            }
          }
        }
        if (crossesMajorRoad) continue;

        // Build clean CCW spliced L-shaped union polygon:
        // Walk compPoly up to cA -> b0 -> sB -> around outside of streetPoly -> sA -> b1 -> cB ...
        const b0: Vec2 = { x: round2(cA.x + cDx * t0), z: round2(cA.z + cDz * t0) };
        const b1: Vec2 = { x: round2(cA.x + cDx * t1), z: round2(cA.z + cDz * t1) };

        const merged: Vec2[] = [];
        const pushDedup = (p: Vec2): void => {
          const prev = merged[merged.length - 1];
          if (!prev || Math.hypot(prev.x - p.x, prev.z - p.z) > 1.5) {
            merged.push({ x: round2(p.x), z: round2(p.z) });
          }
        };

        for (let k = 0; k < nC; k++) {
          pushDedup(compPoly[k]);
          if (k === i) {
            if (t0 > 0.04) pushDedup(b0);
            // Walk streetPoly CCW starting from sB (index (j+1)%nS) all the way to sA (index j)
            for (let step = 1; step <= nS; step++) {
              pushDedup(streetPoly[(j + step) % nS]);
            }
            if (t1 < 0.96) pushDedup(b1);
          }
        }
        if (
          merged.length >= 2 &&
          Math.hypot(merged[0].x - merged[merged.length - 1].x, merged[0].z - merged[merged.length - 1].z) <= 1.5
        ) {
          merged.pop();
        }

        if (merged.length < 5) continue;
        if (polygonHasSelfIntersection(merged)) continue;
        const mergedArea = polygonArea(merged);
        const sumArea = polygonArea(compPoly) + polygonArea(streetPoly);
        if (mergedArea < sumArea * 0.95) continue;

        // Verify merged L-polygon doesn't intrude into any other city block
        let overlapsOther = false;
        for (const other of otherPolys) {
          if (other === streetPolys[sIdx]) continue;
          if (
            other.some((p) => pointInPolygon(p.x, p.z, merged)) ||
            merged.some((p) => pointInPolygon(p.x, p.z, other))
          ) {
            overlapsOther = true;
            break;
          }
        }
        if (overlapsOther) continue;

        // Prefer annexes attached near one end of the compound edge (true L-shape rather than centered T)
        const endBias = Math.abs((t0 + t1) * 0.5 - 0.5) * 40;
        const score = polygonArea(streetPoly) * 0.01 + endBias - (gapA + gapB) * 0.5;
        if (!bestResult || score > bestResult.score) {
          bestResult = { mergedPoly: merged, annexedIndex: sIdx, score };
        }
      }
    }
  }

  return bestResult ? { mergedPoly: bestResult.mergedPoly, annexedIndex: bestResult.annexedIndex } : null;
}

/**
 * Builds perimeter walls & 3-5 entries (clean GATEs + optional blown-out rubble BREACH) for a mega-COMPOUND.
 * Supports both convex and multi-block L-shaped compound polygons.
 */
export function buildCompoundPerimeter(
  blockId: string,
  poly: Vec2[],
  corpTheme: CorpTheme,
  arteries: readonly MapArtery[],
  allowBreach: boolean,
  rng: Rng,
  alreadyInset = false
): { walls: MapColliderBlock[]; gates: CompoundGate[]; compoundPoly: Vec2[]; centroid: Vec2; area: number } {
  const wallPoly = alreadyInset ? poly : insetConvexPolygon(poly, 2.0);
  if (wallPoly.length < 3) {
    return {
      walls: [],
      gates: [],
      compoundPoly: poly,
      centroid: polygonCentroid(poly),
      area: round2(polygonArea(poly)),
    };
  }

  const n = wallPoly.length;
  const wallThickness = corpTheme === 'VANGUARD' ? 2.6 : 2.1;
  const wallHeight = corpTheme === 'KUROGANE' ? 6.2 : corpTheme === 'VANGUARD' ? 6.0 : 5.6;
  const meshId = `compound_wall_${corpTheme.toLowerCase()}`;

  interface EdgeInfo {
    idx: number;
    a: Vec2;
    b: Vec2;
    len: number;
    mid: Vec2;
    outNx: number;
    outNz: number;
    score: number;
    facesRail: boolean;
  }

  const edges: EdgeInfo[] = [];
  for (let i = 0; i < n; i++) {
    const a = wallPoly[i];
    const b = wallPoly[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const outNx = dz / len;
    const outNz = -dx / len;
    const mid: Vec2 = { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };
    const probeX = mid.x + outNx * 11;
    const probeZ = mid.z + outNz * 11;

    let score = len;
    let facesRail = false;
    if (probeZ < -(HALF_SIZE - 32) || probeZ > HALF_SIZE - 30 || Math.abs(probeX) > HALF_SIZE - 22) {
      score -= 120;
    }
    for (const art of arteries) {
      for (let k = 0; k < art.points.length - 1; k++) {
        const d = distancePointToSegment(
          probeX,
          probeZ,
          art.points[k].x,
          art.points[k].z,
          art.points[k + 1].x,
          art.points[k + 1].z
        );
        if (art.kind === 'FREIGHT_RAIL' && d < art.width * 0.5 + 14) {
          facesRail = true;
          score -= 500;
        } else if (d < art.width * 0.5 + 8) {
          score -= 50;
        }
      }
    }
    edges.push({ idx: i, a, b, len, mid, outNx, outNz, score, facesRail });
  }

  const desiredGates = 3 + Math.floor(rng() * 3); // Randomly 3-5 entrances per mega-compound
  const gateCandidates = edges.filter((e) => e.len >= 16 && !e.facesRail).sort((a, b) => b.score - a.score);
  const gateEdgeSet = new Set<number>();
  const gates: CompoundGate[] = [];

  for (const cand of gateCandidates) {
    if (gateEdgeSet.size >= desiredGates) break;
    if (gateEdgeSet.size >= 1 && cand.score < -80) continue;
    gateEdgeSet.add(cand.idx);
    const isBreach = allowBreach && gates.length === 1 && cand.len >= 26;
    const gateWidth = isBreach
      ? round2(randRange(rng, 11.5, 13.5))
      : round2(randRange(rng, 8.5, 10.2));
    gates.push({
      id: `${blockId}_${isBreach ? 'breach' : 'gate'}_${gates.length + 1}`,
      kind: isBreach ? 'BREACH' : 'GATE',
      x: round2(cand.mid.x),
      z: round2(cand.mid.z),
      width: gateWidth,
      normalX: round2(cand.outNx),
      normalZ: round2(cand.outNz),
    });
  }

  if (gates.length === 0 && edges.length > 0) {
    const longest = [...edges].sort((a, b) => b.len - a.len)[0];
    gateEdgeSet.add(longest.idx);
    gates.push({
      id: `${blockId}_gate_1`,
      kind: 'GATE',
      x: round2(longest.mid.x),
      z: round2(longest.mid.z),
      width: round2(Math.min(8.5, longest.len * 0.55)),
      normalX: round2(longest.outNx),
      normalZ: round2(longest.outNz),
    });
  }

  const cornerTrim: number[] = new Array(n).fill(1.5);
  for (let i = 0; i < n; i++) {
    const prev = wallPoly[(i - 1 + n) % n];
    const curr = wallPoly[i];
    const next = wallPoly[(i + 1) % n];
    const ux = prev.x - curr.x;
    const uz = prev.z - curr.z;
    const vx = next.x - curr.x;
    const vz = next.z - curr.z;
    const uLen = Math.hypot(ux, uz);
    const vLen = Math.hypot(vx, vz);
    if (uLen < 1e-4 || vLen < 1e-4) continue;
    const cosTheta = clamp((ux * vx + uz * vz) / (uLen * vLen), -0.96, 0.96);
    const halfTheta = Math.acos(cosTheta) * 0.5;
    const tanHalf = Math.max(0.15, Math.tan(halfTheta));
    cornerTrim[i] = clamp((wallThickness * 0.5) / tanHalf + 0.35, 0.75, 7.0);
  }

  const walls: MapColliderBlock[] = [];
  let segSeq = 1;
  for (const e of edges) {
    const tStart = cornerTrim[e.idx];
    const tEnd = cornerTrim[(e.idx + 1) % n];
    const usableStart = tStart;
    const usableEnd = e.len - tEnd;
    if (usableEnd - usableStart < 2.5) continue;

    const ux = (e.b.x - e.a.x) / e.len;
    const uz = (e.b.z - e.a.z) / e.len;
    const rotY = segmentRotationY(ux, uz);

    const gateIdx = [...gateEdgeSet].indexOf(e.idx);
    const gate = gateIdx >= 0 ? gates[gateIdx] : undefined;
    const subSpans: Array<[number, number]> = [];
    if (gate) {
      const midS = e.len * 0.5;
      const gHalf = gate.width * 0.5;
      if (midS - gHalf - usableStart >= 2.2) subSpans.push([usableStart, midS - gHalf]);
      if (usableEnd - (midS + gHalf) >= 2.2) subSpans.push([midS + gHalf, usableEnd]);
    } else {
      subSpans.push([usableStart, usableEnd]);
    }

    for (let [s0, s1] of subSpans) {
      let candidate: MapColliderBlock | null = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        const segLen = s1 - s0;
        if (segLen < 2.0) {
          candidate = null;
          break;
        }
        const mid = (s0 + s1) * 0.5;
        const blk: MapColliderBlock = {
          id: `${blockId}_w${segSeq}`,
          meshId,
          x: round2(e.a.x + ux * mid),
          z: round2(e.a.z + uz * mid),
          width: round2(segLen),
          depth: wallThickness,
          visualHeight: wallHeight,
          rotationY: rotY,
          coverType: 'FULL_WALL',
        };
        const obb = getBlockOBB(blk);
        const overlaps = walls.some((w) => obbsStrictOverlap(obb, getBlockOBB(w), 5e-3));
        if (!overlaps) {
          candidate = blk;
          break;
        }
        s0 += 0.6;
        s1 -= 0.6;
      }
      if (candidate) {
        segSeq++;
        walls.push(candidate);
      }
    }
  }

  const c = polygonCentroid(wallPoly);
  return {
    walls,
    gates,
    compoundPoly: wallPoly.map((p) => ({ x: round2(p.x), z: round2(p.z) })),
    centroid: { x: round2(c.x), z: round2(c.z) },
    area: round2(polygonArea(wallPoly)),
  };
}
