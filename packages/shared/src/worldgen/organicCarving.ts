import {
  insetConvexPolygon,
  isConvexPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import type { BoulevardCorridor, MapArtery, SkeletonStyle } from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import type { TStemSpec } from './arteries.js';
import {
  HALF_SIZE,
  clamp,
  polygonInradius,
  randRange,
  round2,
  splitConvexPolygon,
  subdivideBSP,
  type Rng,
  type StreetCutSegment,
  type SuperDraft,
} from './primitives.js';

export interface OrganicCarvingInput {
  skeletonStyle: SkeletonStyle;
  hasBulkhead: boolean;
  highway: MapArtery;
  rail: MapArtery | null;
  railCrossesHighway: boolean;
  hwyPoints: Vec2[];
  x1: number;
  x2: number;
  z1: number;
  z2: number;
  hubPoint: Vec2 | null;
  tStem: TStemSpec | null;
}

export interface OrganicCarvingResult {
  superDrafts: SuperDraft[];
  boulevards: BoulevardCorridor[];
  collectorCuts: StreetCutSegment[];
}

/** Clips an infinite line (origin, dir) to the playable rectangle bounds for corridor metadata. */
function clipLineToBox(
  origin: Vec2,
  dx: number,
  dz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): { a: Vec2; b: Vec2 } | null {
  let tMin = -1e9;
  let tMax = 1e9;

  const clipAxis = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-8) return p >= lo && p <= hi;
    let t1 = (lo - p) / d;
    let t2 = (hi - p) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    return tMin <= tMax;
  };

  if (!clipAxis(origin.x, dx, minX, maxX)) return null;
  if (!clipAxis(origin.z, dz, minZ, maxZ)) return null;
  if (tMax - tMin < 20) return null;

  return {
    a: { x: round2(origin.x + dx * tMin), z: round2(origin.z + dz * tMin) },
    b: { x: round2(origin.x + dx * tMax), z: round2(origin.z + dz * tMax) },
  };
}

/**
 * Stage 3: Carves the playable map area along the active skeleton's arteries & primary avenues,
 * then subdivides macro-sectors into strictly convex super-block drafts.
 */
export function carveOrganicSuperDrafts(
  input: OrganicCarvingInput,
  rng: Rng
): OrganicCarvingResult {
  const {
    skeletonStyle,
    hasBulkhead,
    highway,
    rail,
    railCrossesHighway,
    hwyPoints,
    x1,
    x2,
    z1,
    z2,
    hubPoint,
    tStem,
  } = input;

  const minZ = hasBulkhead ? -(HALF_SIZE - 30) : -(HALF_SIZE - 24);
  const maxZ = HALF_SIZE - 24;
  const minX = -(HALF_SIZE - 22);
  const maxX = HALF_SIZE - 22;

  const playableRect: Vec2[] = [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
  ];

  const boulevards: BoulevardCorridor[] = [];
  const recordBoulevard = (
    origin: Vec2,
    nx: number,
    nz: number,
    width: number,
    clipMinZ = minZ + 4,
    clipMaxZ = maxZ - 4
  ): void => {
    // Direction along the cut is perpendicular to normal (nx, nz)
    const clipped = clipLineToBox(origin, -nz, nx, minX + 4, maxX - 4, clipMinZ, clipMaxZ);
    if (clipped) {
      boulevards.push({
        id: `blvd_${boulevards.length + 1}`,
        a: clipped.a,
        b: clipped.b,
        width: round2(width),
      });
    }
  };

  let macroSectors: Vec2[][] = [];
  // Proven clearance around Highway bends & evac checkpoints (paved shoulder apron fills the edge visually)
  const hwyRoadGap = highway.width + 9.0;

  if (skeletonStyle === 'CROSS_GRID' || skeletonStyle === 'DIAGONAL_SLASH') {
    const gap1 = round2(randRange(rng, 16.0, 18.5));
    const gap2 = round2(randRange(rng, 16.0, 18.5));

    let tilt1: number;
    let tilt2: number;
    if (skeletonStyle === 'DIAGONAL_SLASH') {
      // Clean perpendicular boulevards to the diagonal highway slash (no messy skew)
      const hwyGoingSE = hwyPoints[0].z < hwyPoints[hwyPoints.length - 1].z;
      const baseTilt = hwyGoingSE ? 0.42 : -0.42;
      tilt1 = baseTilt;
      tilt2 = baseTilt;
    } else {
      // CROSS_GRID: crisp orthogonal N-S boulevards matching a real city street grid
      tilt1 = 0;
      tilt2 = 0;
    }

    const n1x = Math.cos(tilt1);
    const n1z = Math.sin(tilt1);
    const n2x = Math.cos(tilt2);
    const n2z = Math.sin(tilt2);

    recordBoulevard({ x: x1, z: z1 }, n1x, n1z, gap1);
    recordBoulevard({ x: x2, z: z2 }, n2x, n2z, gap2);

    const [midEast, westStrip] = splitConvexPolygon(playableRect, { x: x1, z: z1 }, n1x, n1z, gap1);
    const [eastStrip, midStrip] = splitConvexPolygon(midEast, { x: x2, z: z2 }, n2x, n2z, gap2);

    const stripSpecs: Array<{ poly: Vec2[]; segIdx: number }> = [
      { poly: westStrip, segIdx: 0 },
      { poly: midStrip, segIdx: 1 },
      { poly: eastStrip, segIdx: 2 },
    ];

    for (const spec of stripSpecs) {
      if (spec.poly.length < 3) continue;
      const a = hwyPoints[spec.segIdx];
      const b = hwyPoints[spec.segIdx + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-4) continue;
      const nx = -(b.z - a.z) / len;
      const nz = (b.x - a.x) / len;
      const [southHalf, northHalf] = splitConvexPolygon(spec.poly, a, nx, nz, hwyRoadGap);
      if (northHalf.length >= 3) macroSectors.push(northHalf);
      if (southHalf.length >= 3) macroSectors.push(southHalf);
    }
  } else {
    // T_JUNCTION: Split along straight/gently-angled W->E highway first, then T-stem on stemSide
    const p0 = hwyPoints[0];
    const pEnd = hwyPoints[hwyPoints.length - 1];
    const len = Math.hypot(pEnd.x - p0.x, pEnd.z - p0.z);
    const nx = -(pEnd.z - p0.z) / len;
    const nz = (pEnd.x - p0.x) / len;

    const [southHalf, northHalf] = splitConvexPolygon(playableRect, p0, nx, nz, hwyRoadGap);
    const stemSide = tStem?.side ?? 'S';
    const stemHalf = stemSide === 'S' ? southHalf : northHalf;
    const topHalf = stemSide === 'S' ? northHalf : southHalf;

    // Split stemHalf cleanly along the T-stem highway branch (with comfortable road gap)
    if (stemHalf.length >= 3 && tStem) {
      const sdx = tStem.end.x - tStem.hub.x;
      const sdz = tStem.end.z - tStem.hub.z;
      const sLen = Math.hypot(sdx, sdz);
      const snx = -sdz / sLen;
      const snz = sdx / sLen;
      const [sideA, sideB] = splitConvexPolygon(
        stemHalf,
        tStem.hub,
        snx,
        snz,
        tStem.width + 10.0
      );
      if (sideA.length >= 3) macroSectors.push(sideA);
      if (sideB.length >= 3) macroSectors.push(sideB);
    } else if (stemHalf.length >= 3) {
      macroSectors.push(stemHalf);
    }

    // Split topHalf with 2 crisp orthogonal boulevards (kept >= 70m clear of any crossing Freight Rail)
    if (topHalf.length >= 3) {
      const hubX = hubPoint?.x ?? 0;
      const hubZ = hubPoint?.z ?? 0;
      let cutLeftX = clamp(hubX - randRange(rng, 125, 165), -250, -80);
      let cutRightX = clamp(hubX + randRange(rng, 125, 165), 80, 250);

      // Avoid 3-way boulevard+rail+highway collisions on T_JUNCTION
      if (rail && railCrossesHighway && rail.points.length >= 2) {
        const railMidX = (rail.points[0].x + rail.points[1].x) * 0.5;
        if (Math.abs(cutLeftX - railMidX) < 70) {
          cutLeftX = clamp(railMidX < -145 ? railMidX + 82 : railMidX - 82, -265, -65);
        }
        if (Math.abs(cutRightX - railMidX) < 70) {
          cutRightX = clamp(railMidX > 145 ? railMidX - 82 : railMidX + 82, 65, 265);
        }
      }

      const gapL = round2(randRange(rng, 16.0, 18.5));
      const gapR = round2(randRange(rng, 16.0, 18.5));
      const topMinZ = stemSide === 'S' ? minZ + 4 : Math.max(minZ + 4, hubZ);
      const topMaxZ = stemSide === 'S' ? Math.min(maxZ - 4, hubZ) : maxZ - 4;
      recordBoulevard({ x: cutLeftX, z: 0 }, 1, 0, gapL, topMinZ, topMaxZ);
      recordBoulevard({ x: cutRightX, z: 0 }, 1, 0, gapR, topMinZ, topMaxZ);

      const [midRight, leftSec] = splitConvexPolygon(
        topHalf,
        { x: cutLeftX, z: 0 },
        1,
        0,
        gapL
      );
      const [rightSec, midSec] = splitConvexPolygon(
        midRight,
        { x: cutRightX, z: 0 },
        1,
        0,
        gapR
      );
      if (leftSec.length >= 3) macroSectors.push(leftSec);
      if (midSec.length >= 3) macroSectors.push(midSec);
      if (rightSec.length >= 3) macroSectors.push(rightSec);
    }
  }

  // Split macro-sectors along full-span FREIGHT_RAIL with generous buffer for corridor walls & maintenance strip
  if (rail) {
    const a = rail.points[0];
    const b = rail.points[1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > 1e-4) {
      const nx = -(b.z - a.z) / len;
      const nz = (b.x - a.x) / len;
      const railRoadGap = rail.width + 9.0;
      const splitSectors: Vec2[][] = [];
      for (const sec of macroSectors) {
        const [sideA, sideB] = splitConvexPolygon(sec, a, nx, nz, railRoadGap);
        if (sideA.length >= 3) splitSectors.push(sideA);
        if (sideB.length >= 3) splitSectors.push(sideB);
      }
      macroSectors = splitSectors;
    }
  }

  const taggedBlocks: Array<{ poly: Vec2[]; sectorId: number }> = [];
  const collectorCuts: StreetCutSegment[] = [];
  macroSectors.forEach((sec, sectorId) => {
    const secBlocks: Vec2[][] = [];
    subdivideBSP(
      sec,
      rng,
      0,
      {
        minArea: 2400,
        minInradius: 16.0,
        maxTargetAreaMin: 22000,
        maxTargetAreaMax: 34000,
        maxTargetSpanMin: 185,
        maxTargetSpanMax: 255,
        minSplitExtent: 160,
        gapMin: 8.8,
        gapMax: 10.4,
        maxDepth: 3,
        angleJitter: 0,
      },
      secBlocks,
      collectorCuts
    );
    for (const poly of secBlocks) {
      taggedBlocks.push({ poly, sectorId });
    }
  });

  // Classify each SuperDraft into 1 of 4 macro-quadrants (0, 1, 2, 3) tailored to each
  // skeletonStyle so compounds always sit across major roads (highway + crossing rail / T-stem / slash axis).
  const hwyStart = hwyPoints[0];
  const hwyEnd = hwyPoints[hwyPoints.length - 1];
  const hwyDx = hwyEnd.x - hwyStart.x;
  const hwyDz = hwyEnd.z - hwyStart.z;

  const computeQuadrant = (c: Vec2): number => {
    // Axis 1: which side of the primary highway (0 = North/upper side, 1 = South/lower side)
    const southOfHwy = hwyDx * (c.z - hwyStart.z) - hwyDz * (c.x - hwyStart.x) >= 0 ? 1 : 0;

    // Axis 2: perpendicular / secondary road split tailored to the active skeletonStyle
    let secondAxis: number;
    if (skeletonStyle === 'T_JUNCTION' && tStem) {
      secondAxis = c.x >= tStem.hub.x ? 1 : 0;
    } else if (rail && railCrossesHighway) {
      const rA = rail.points[0];
      const rB = rail.points[1];
      const rDx = rB.x - rA.x;
      const rDz = rB.z - rA.z;
      secondAxis = (c.x - rA.x) * rDz - (c.z - rA.z) * rDx >= 0 ? 1 : 0;
    } else if (skeletonStyle === 'DIAGONAL_SLASH') {
      // Split along the diagonal slash's perpendicular midline
      secondAxis = c.x * hwyDx + c.z * hwyDz >= 0 ? 1 : 0;
    } else {
      secondAxis = c.x >= 0 ? 1 : 0;
    }
    return southOfHwy * 2 + secondAxis;
  };

  const superDrafts = taggedBlocks
    .map(({ poly, sectorId }, idx) => {
      const inset = insetConvexPolygon(poly, 0.8);
      if (inset.length < 3 || !isConvexPolygon(inset)) return null;
      const c = polygonCentroid(inset);
      const q = computeQuadrant(c);
      return {
        idx,
        sectorId,
        quadrant: q,
        acrossHighway: q < 2, // 0 or 1 => North/top side across the primary highway from bottom (+Z) spawns
        poly: inset.map((p) => ({ x: round2(p.x), z: round2(p.z) })),
        centroid: { x: round2(c.x), z: round2(c.z) },
        area: round2(polygonArea(inset)),
        inradius: polygonInradius(inset),
        bulkheadProximity: clamp((maxZ - c.z) / Math.max(1, maxZ - minZ), 0, 1),
        role: 'STREET_PARENT' as SuperDraft['role'],
      };
    })
    .filter((d): d is SuperDraft => d !== null);

  return { superDrafts, boulevards, collectorCuts };
}
