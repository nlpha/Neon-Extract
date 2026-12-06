import {
  insetConvexPolygon,
  isConvexPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import type { MapArtery } from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import {
  clamp,
  polygonInradius,
  randRange,
  round2,
  splitConvexPolygon,
  subdivideBSP,
  type Rng,
  type SuperDraft,
} from './primitives.js';

export interface OrganicCarvingInput {
  hasBulkhead: boolean;
  highway: MapArtery;
  rail: MapArtery | null;
  hwyPoints: Vec2[];
  x1: number;
  x2: number;
  z1: number;
  z2: number;
}

/**
 * Stage 3: Carves the playable map area along arteries and subdivides sectors into super-block drafts.
 */
export function carveOrganicSuperDrafts(input: OrganicCarvingInput, rng: Rng): SuperDraft[] {
  const { hasBulkhead, highway, rail, hwyPoints, x1, x2, z1, z2 } = input;

  const playableRect: Vec2[] = [
    { x: -248, z: hasBulkhead ? -240 : -246 },
    { x: 248, z: hasBulkhead ? -240 : -246 },
    { x: 248, z: 246 },
    { x: -248, z: 246 },
  ];

  const tilt1 = randRange(rng, -0.09, 0.09);
  const tilt2 = randRange(rng, -0.09, 0.09);
  const [midEast, westStrip] = splitConvexPolygon(
    playableRect,
    { x: x1, z: z1 },
    Math.cos(tilt1),
    Math.sin(tilt1),
    17.0
  );
  const [eastStrip, midStrip] = splitConvexPolygon(
    midEast,
    { x: x2, z: z2 },
    Math.cos(tilt2),
    Math.sin(tilt2),
    17.0
  );

  const stripSpecs: Array<{ poly: Vec2[]; segIdx: number }> = [
    { poly: westStrip, segIdx: 0 },
    { poly: midStrip, segIdx: 1 },
    { poly: eastStrip, segIdx: 2 },
  ];

  let macroSectors: Vec2[][] = [];
  const hwyRoadGap = highway.width + 12.0;
  for (const spec of stripSpecs) {
    if (spec.poly.length < 3) continue;
    const a = hwyPoints[spec.segIdx];
    const b = hwyPoints[spec.segIdx + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const [southHalf, northHalf] = splitConvexPolygon(spec.poly, a, nx, nz, hwyRoadGap);
    if (northHalf.length >= 3) macroSectors.push(northHalf);
    if (southHalf.length >= 3) macroSectors.push(southHalf);
  }

  if (rail) {
    const a = rail.points[0];
    const b = rail.points[1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const railRoadGap = rail.width + 6.0;
    const splitSectors: Vec2[][] = [];
    for (const sec of macroSectors) {
      const [sideA, sideB] = splitConvexPolygon(sec, a, nx, nz, railRoadGap);
      if (sideA.length >= 3) splitSectors.push(sideA);
      if (sideB.length >= 3) splitSectors.push(sideB);
    }
    macroSectors = splitSectors;
  }

  const superBlocks: Vec2[][] = [];
  for (const sec of macroSectors) {
    subdivideBSP(
      sec,
      rng,
      0,
      {
        minArea: 1600,
        minInradius: 12,
        maxTargetAreaMin: 11500,
        maxTargetAreaMax: 18500,
        maxTargetSpanMin: 135,
        maxTargetSpanMax: 190,
        minSplitExtent: 115,
        gapMin: 15.0,
        gapMax: 18.0,
        maxDepth: 3,
      },
      superBlocks
    );
  }

  return superBlocks
    .map((poly, idx) => {
      const inset = insetConvexPolygon(poly, 0.8);
      if (inset.length < 3 || !isConvexPolygon(inset)) return null;
      const c = polygonCentroid(inset);
      return {
        idx,
        poly: inset.map((p) => ({ x: round2(p.x), z: round2(p.z) })),
        centroid: { x: round2(c.x), z: round2(c.z) },
        area: round2(polygonArea(inset)),
        inradius: polygonInradius(inset),
        bulkheadProximity: clamp((246 - c.z) / 490, 0, 1),
        role: 'STREET_PARENT' as SuperDraft['role'],
      };
    })
    .filter((d): d is SuperDraft => d !== null);
}
