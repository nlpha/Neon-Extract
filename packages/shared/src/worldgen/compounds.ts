import {
  distancePointToSegment,
  getBlockOBB,
  insetConvexPolygon,
  obbsStrictOverlap,
  polygonArea,
} from '../geometry.js';
import type {
  CompoundGate,
  CorpTheme,
  MapArtery,
  MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import {
  clamp,
  randRange,
  round2,
  segmentRotationY,
  type Rng,
  type SuperDraft,
} from './primitives.js';

/**
 * Stage 4: Selects 3-5 mega-COMPOUND super-blocks based on corporate theme, area, and bulkhead bias.
 */
export function selectCompounds(
  superDrafts: SuperDraft[],
  corpTheme: CorpTheme,
  hasBulkhead: boolean,
  corpRng: Rng
): SuperDraft[] {
  const targetCompounds =
    corpTheme === 'VANGUARD' ? 5 : corpTheme === 'KUROGANE' ? 4 : corpRng() < 0.5 ? 4 : 3;
  const compoundPool = [...superDrafts]
    .filter((d) => d.area >= 4800 && d.inradius >= 24)
    .sort((a, b) => {
      const bhBiasA = hasBulkhead ? a.bulkheadProximity * 0.35 : 0;
      const bhBiasB = hasBulkhead ? b.bulkheadProximity * 0.35 : 0;
      return bhBiasB + (b.area / 14000) * 0.65 - (bhBiasA + (a.area / 14000) * 0.65);
    });

  const selectedCompounds: SuperDraft[] = [];
  for (const cand of compoundPool) {
    if (selectedCompounds.length >= targetCompounds) break;
    const tooClose = selectedCompounds.some(
      (s) => Math.hypot(s.centroid.x - cand.centroid.x, s.centroid.z - cand.centroid.z) < 125
    );
    if (!tooClose) {
      cand.role = 'COMPOUND';
      selectedCompounds.push(cand);
    }
  }
  for (const cand of compoundPool) {
    if (selectedCompounds.length >= Math.min(3, compoundPool.length)) break;
    if (cand.role === 'COMPOUND') continue;
    cand.role = 'COMPOUND';
    selectedCompounds.push(cand);
  }

  return selectedCompounds;
}

/**
 * Builds perimeter walls & 2-3 entries (clean GATEs + optional blown-out rubble BREACH) for a mega-COMPOUND.
 */
export function buildCompoundPerimeter(
  blockId: string,
  poly: Vec2[],
  corpTheme: CorpTheme,
  arteries: readonly MapArtery[],
  allowBreach: boolean,
  rng: Rng
): { walls: MapColliderBlock[]; gates: CompoundGate[] } {
  const wallPoly = insetConvexPolygon(poly, 2.0);
  if (wallPoly.length < 3) return { walls: [], gates: [] };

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
    if (probeZ < -238 || probeZ > 240 || Math.abs(probeX) > 248) {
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
        if (d < art.width * 0.5 + 8) score -= 50;
      }
    }
    edges.push({ idx: i, a, b, len, mid, outNx, outNz, score });
  }

  const area = polygonArea(wallPoly);
  const desiredGates = area >= 8500 ? 3 : 2;
  const gateCandidates = edges.filter((e) => e.len >= 20).sort((a, b) => b.score - a.score);
  const gateEdgeSet = new Set<number>();
  const gates: CompoundGate[] = [];

  for (const cand of gateCandidates) {
    if (gateEdgeSet.size >= desiredGates) break;
    if (gateEdgeSet.size >= 1 && cand.score < -40) continue;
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

  return { walls, gates };
}
