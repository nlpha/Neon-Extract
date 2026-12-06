import type {
  ArteryCrossing,
  BoundaryKind,
  CardinalSide,
  EvacCheckpoint,
  MapArtery,
  MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import {
  clamp,
  intersectSegments,
  randRange,
  round2,
  segmentRotationY,
  type Rng,
} from './primitives.js';

export interface ArteriesResult {
  arteries: MapArtery[];
  crossings: ArteryCrossing[];
  highway: MapArtery;
  rail: MapArtery | null;
  hwyPoints: Vec2[];
  x1: number;
  x2: number;
  z1: number;
  z2: number;
  evacCheckpoint: EvacCheckpoint;
}

/**
 * Stage 2: Generates open at-grade ruined highway, optional freight rail, crossings,
 * intermittent cover/wrecks, and the abandoned evacuation checkpoint.
 */
export function generateArteries(
  canonicalBoundaries: Record<CardinalSide, BoundaryKind>,
  rng: Rng,
  blocks: MapColliderBlock[]
): ArteriesResult {
  const arteries: MapArtery[] = [];
  const crossings: ArteryCrossing[] = [];

  const highwayWidth = round2(randRange(rng, 28, 34));
  const x1 = round2(randRange(rng, -105, -45));
  const x2 = round2(randRange(rng, 45, 105));
  const z0 = round2(randRange(rng, -52, 46));
  const z1 = round2(clamp(z0 + randRange(rng, -40, 40), -68, 60));
  const z2 = round2(clamp(z1 + randRange(rng, -40, 40), -68, 60));
  const z3 = round2(clamp(z2 + randRange(rng, -40, 40), -52, 50));

  const hwyPoints: Vec2[] = [
    { x: -260, z: z0 },
    { x: x1, z: z1 },
    { x: x2, z: z2 },
    { x: 260, z: z3 },
  ];
  const highway: MapArtery = {
    id: 'artery_highway',
    kind: 'HIGHWAY',
    width: highwayWidth,
    elevationY: 0,
    points: hwyPoints,
  };
  arteries.push(highway);

  const hasFreightRail = rng() < 0.78;
  let rail: MapArtery | null = null;
  let railHwyHit: { x: number; z: number; hwySegIdx: number; railT: number; hwySegT: number } | null =
    null;

  if (hasFreightRail) {
    const railWidth = round2(randRange(rng, 28, 34));
    const railDir = rng() < 0.5 ? 1 : -1;
    const xTop = round2(randRange(rng, -110, 110));
    const xBot = round2(clamp(xTop + railDir * randRange(rng, 90, 175), -160, 160));
    const railA: Vec2 = { x: xTop, z: -248 };
    const railB: Vec2 = { x: xBot, z: 256 };

    rail = {
      id: 'artery_freight_rail',
      kind: 'FREIGHT_RAIL',
      width: railWidth,
      elevationY: 0,
      points: [railA, railB],
    };
    arteries.push(rail);

    for (let s = 0; s < hwyPoints.length - 1; s++) {
      const hit = intersectSegments(hwyPoints[s], hwyPoints[s + 1], railA, railB);
      if (hit) {
        railHwyHit = { x: hit.x, z: hit.z, hwySegIdx: s, hwySegT: hit.t, railT: hit.u };
        break;
      }
    }
  }

  let crossingSeq = 1;
  let coverSeq = 1;

  for (let s = 0; s < hwyPoints.length - 1; s++) {
    const a = hwyPoints[s];
    const b = hwyPoints[s + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / segLen;
    const uz = (b.z - a.z) / segLen;
    const nx = -uz;
    const nz = ux;
    const rotY = segmentRotationY(ux, uz);

    const intDist = segLen * randRange(rng, 0.42, 0.58);
    crossings.push({
      id: `hwy_int_${crossingSeq++}`,
      arteryId: highway.id,
      kind: 'INTERSECTION',
      x: round2(a.x + ux * intDist),
      z: round2(a.z + uz * intDist),
      width: 20.0,
      length: round2(highway.width + 4.0),
      rotationY: rotY,
    });

    for (let d = 28; d < segLen - 28; d += randRange(rng, 32, 44)) {
      if (Math.abs(d - intDist) < 18) continue;
      if (rail && railHwyHit && railHwyHit.hwySegIdx === s) {
        if (Math.abs(d - railHwyHit.hwySegT * segLen) < 22) continue;
      }
      blocks.push({
        id: `hwy_median_${coverSeq++}`,
        meshId: 'highway_median_barrier',
        x: round2(a.x + ux * d),
        z: round2(a.z + uz * d),
        width: round2(randRange(rng, 9.0, 13.0)),
        depth: 1.4,
        visualHeight: 1.1,
        rotationY: rotY,
        coverType: 'LOW_COVER',
      });
      if (rng() < 0.6) {
        const laneOff = (rng() < 0.5 ? 1 : -1) * randRange(rng, 4.5, 6.8);
        blocks.push({
          id: `hwy_wreck_${coverSeq++}`,
          meshId: 'highway_convoy_wreck',
          x: round2(a.x + ux * (d + randRange(rng, -4, 4)) + nx * laneOff),
          z: round2(a.z + uz * (d + randRange(rng, -4, 4)) + nz * laneOff),
          width: round2(randRange(rng, 5.2, 7.6)),
          depth: 2.5,
          visualHeight: 1.9,
          rotationY: rotY + randRange(rng, -0.35, 0.35),
          coverType: 'MID_COVER',
        });
      }
    }
  }

  const cpOnWest =
    canonicalBoundaries.W === 'JACKKNIFED_CONVOY' ||
    (canonicalBoundaries.E !== 'JACKKNIFED_CONVOY' && rng() < 0.5);
  const cpSegA = cpOnWest ? hwyPoints[0] : hwyPoints[3];
  const cpSegB = cpOnWest ? hwyPoints[1] : hwyPoints[2];
  const cpLen = Math.hypot(cpSegB.x - cpSegA.x, cpSegB.z - cpSegA.z);
  const cpUx = (cpSegB.x - cpSegA.x) / cpLen;
  const cpUz = (cpSegB.z - cpSegA.z) / cpLen;
  const cpNx = -cpUz;
  const cpNz = cpUx;
  const cpRot = segmentRotationY(cpUx, cpUz);
  const cpX = round2(cpSegA.x + cpUx * 26);
  const cpZ = round2(cpSegA.z + cpUz * 26);

  const evacCheckpoint: EvacCheckpoint = {
    id: 'evac_checkpoint_hwy',
    x: cpX,
    z: cpZ,
    width: round2(highway.width + 8.0),
    length: 30.0,
    rotationY: cpRot,
    edge: cpOnWest ? 'W' : 'E',
  };

  for (const sideSign of [-1, 1]) {
    blocks.push({
      id: `evac_booth_${sideSign > 0 ? 'a' : 'b'}`,
      meshId: 'evac_scanner_booth',
      x: round2(cpX + cpNx * sideSign * (highway.width * 0.42)),
      z: round2(cpZ + cpNz * sideSign * (highway.width * 0.42)),
      width: 6.5,
      depth: 2.8,
      visualHeight: 2.4,
      rotationY: cpRot,
      coverType: 'MID_COVER',
    });
  }

  if (rail) {
    const a = rail.points[0];
    const b = rail.points[1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / segLen;
    const uz = (b.z - a.z) / segLen;
    const rotY = segmentRotationY(ux, uz);
    const intDist = railHwyHit ? railHwyHit.railT * segLen : segLen * 0.5;

    const railCrossDists = [
      clamp(intDist * 0.48, 50, intDist - 36),
      clamp(intDist + (segLen - intDist) * 0.52, intDist + 36, segLen - 50),
    ];
    for (const dist of railCrossDists) {
      crossings.push({
        id: `rail_xing_${crossingSeq++}`,
        arteryId: rail.id,
        kind: 'GRADE_CROSSING',
        x: round2(a.x + ux * dist),
        z: round2(a.z + uz * dist),
        width: 18.0,
        length: round2(rail.width + 4.0),
        rotationY: rotY,
      });
    }

    const nx = -uz;
    const nz = ux;
    const trackOffsets = [-8.5, 0, 8.5];
    for (let d = 34; d < segLen - 34; d += randRange(rng, 32, 46)) {
      if (Math.abs(d - intDist) < 28) continue;
      if (railCrossDists.some((cd) => Math.abs(d - cd) < 20)) continue;
      const trackIdx = Math.floor(rng() * trackOffsets.length) % trackOffsets.length;
      const lat = trackOffsets[trackIdx];
      blocks.push({
        id: `rail_boxcar_${coverSeq++}`,
        meshId: 'derailed_freight_car',
        x: round2(a.x + ux * d + nx * lat),
        z: round2(a.z + uz * d + nz * lat),
        width: round2(randRange(rng, 13.0, 17.5)),
        depth: 3.6,
        visualHeight: 2.6,
        rotationY: rotY + randRange(rng, -0.1, 0.1),
        coverType: 'MID_COVER',
      });
    }
  }

  return {
    arteries,
    crossings,
    highway,
    rail,
    hwyPoints,
    x1,
    x2,
    z1,
    z2,
    evacCheckpoint,
  };
}
