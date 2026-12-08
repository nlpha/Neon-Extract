import {
  SKELETON_STYLES,
  type ArteryCrossing,
  type BoundaryKind,
  type CardinalSide,
  type EvacCheckpoint,
  type MapArtery,
  type MapColliderBlock,
  type SkeletonStyle,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import {
  HALF_SIZE,
  clamp,
  intersectSegments,
  randRange,
  round2,
  segmentRotationY,
  type Rng,
} from './primitives.js';

export interface TStemSpec {
  hub: Vec2;
  end: Vec2;
  side: 'N' | 'S';
  width: number;
}

export interface ArteriesResult {
  skeletonStyle: SkeletonStyle;
  arteries: MapArtery[];
  crossings: ArteryCrossing[];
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
  focalPoints: Vec2[];
  evacCheckpoint: EvacCheckpoint;
}

interface HighwayMouth {
  edge: CardinalSide;
  from: Vec2;
  to: Vec2;
}

function clipRayToBox(
  origin: Vec2,
  dx: number,
  dz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): [Vec2, Vec2] | null {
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
  if (tMax - tMin < 200) return null;
  return [
    { x: round2(origin.x + dx * tMin), z: round2(origin.z + dz * tMin) },
    { x: round2(origin.x + dx * tMax), z: round2(origin.z + dz * tMax) },
  ];
}

/**
 * Stage 2: Rolls a deterministic macro skeleton style and generates open at-grade ruined highway,
 * optional freight rail (crossing or parallel non-crossing), crossings, intermittent cover/wrecks,
 * and the abandoned evacuation checkpoint.
 */
export function generateArteries(
  canonicalBoundaries: Record<CardinalSide, BoundaryKind>,
  hasBulkhead: boolean,
  rng: Rng,
  blocks: MapColliderBlock[],
  skeletonStyleOverride?: SkeletonStyle,
  hasRailOverride?: boolean,
  railCrossesHighwayOverride?: boolean
): ArteriesResult {
  const arteries: MapArtery[] = [];
  const crossings: ArteryCrossing[] = [];
  const focalPoints: Vec2[] = [];

  const skeletonStyle: SkeletonStyle =
    skeletonStyleOverride ??
    SKELETON_STYLES[Math.floor(rng() * SKELETON_STYLES.length) % SKELETON_STYLES.length];

  const edgeSpan = HALF_SIZE - 5;
  const railSpan = HALF_SIZE - 4;
  const highwayWidth = round2(randRange(rng, 26, 32));
  let hwyPoints: Vec2[] = [];
  let x1 = -110;
  let x2 = 110;
  let z1 = 0;
  let z2 = 0;
  let hubPoint: Vec2 | null = null;
  let tStem: TStemSpec | null = null;
  let mouths: HighwayMouth[] = [];

  let rail: MapArtery | null = null;
  let railHwyHit: { x: number; z: number; hwySegIdx: number; railT: number; hwySegT: number } | null =
    null;

  if (skeletonStyle === 'CROSS_GRID') {
    x1 = round2(randRange(rng, -162, -70));
    x2 = round2(randRange(rng, 70, 162));
    const z0 = round2(randRange(rng, -78, 70));
    z1 = round2(clamp(z0 + randRange(rng, -55, 55), -102, 92));
    z2 = round2(clamp(z1 + randRange(rng, -55, 55), -102, 92));
    const z3 = round2(clamp(z2 + randRange(rng, -55, 55), -78, 75));

    hwyPoints = [
      { x: -edgeSpan, z: z0 },
      { x: x1, z: z1 },
      { x: x2, z: z2 },
      { x: edgeSpan, z: z3 },
    ];
    mouths = [
      { edge: 'W', from: hwyPoints[0], to: hwyPoints[1] },
      { edge: 'E', from: hwyPoints[3], to: hwyPoints[2] },
    ];
    focalPoints.push({ x: x1, z: z1 }, { x: x2, z: z2 });
  } else if (skeletonStyle === 'DIAGONAL_SLASH') {
    // Bold ~38-42 deg corner-to-corner slash (keeps z >= -(HALF_SIZE - 86) so it never breaches North Bulkhead)
    const slashSign = rng() < 0.5 ? 1 : -1;
    x1 = round2(randRange(rng, -138, -68));
    x2 = round2(randRange(rng, 68, 138));
    const maxDiagZ = HALF_SIZE - 86;
    const minDiagZ = HALF_SIZE - 142;
    const z0 = round2(slashSign * randRange(rng, -maxDiagZ, -minDiagZ));
    const z3 = round2(-slashSign * randRange(rng, -maxDiagZ, -minDiagZ));
    const lerpZ = (x: number): number => z0 + (z3 - z0) * ((x + edgeSpan) / (edgeSpan * 2));
    const midClampZ = HALF_SIZE - 130;
    z1 = round2(clamp(lerpZ(x1) + randRange(rng, -14, 14), -midClampZ, midClampZ));
    z2 = round2(clamp(lerpZ(x2) + randRange(rng, -14, 14), -midClampZ, midClampZ));

    hwyPoints = [
      { x: -edgeSpan, z: z0 },
      { x: x1, z: z1 },
      { x: x2, z: z2 },
      { x: edgeSpan, z: z3 },
    ];
    mouths = [
      { edge: 'W', from: hwyPoints[0], to: hwyPoints[1] },
      { edge: 'E', from: hwyPoints[3], to: hwyPoints[2] },
    ];
    focalPoints.push({ x: x1, z: z1 }, { x: x2, z: z2 });
  } else {
    // T_JUNCTION: Straight/gently-angled W->E highway + wide N/S T-stem into central hub
    const z0 = round2(randRange(rng, -70, 70));
    const z3 = round2(randRange(rng, -70, 70));
    const hubX = round2(randRange(rng, -64, 64));
    const tHub = (hubX + (HALF_SIZE - 10)) / ((HALF_SIZE - 10) * 2);
    const hubZ = round2(z0 + (z3 - z0) * tHub);

    const p0: Vec2 = { x: -edgeSpan, z: z0 };
    const p1: Vec2 = { x: hubX, z: hubZ };
    const p2: Vec2 = { x: edgeSpan, z: z3 };

    hwyPoints = [p0, p1, p2];
    x1 = hubX;
    z1 = hubZ;
    hubPoint = p1;
    mouths = [
      { edge: 'W', from: p0, to: p1 },
      { edge: 'E', from: p2, to: p1 },
    ];
    focalPoints.push(p1);

    const stemSide: 'N' | 'S' = hasBulkhead ? 'S' : rng() < 0.5 ? 'S' : 'N';
    const stemEnd: Vec2 = {
      x: round2(clamp(hubX + randRange(rng, -65, 65), -170, 170)),
      z: stemSide === 'S' ? edgeSpan : -edgeSpan,
    };
    const stemWidth = round2(randRange(rng, 22, 26));
    tStem = { hub: p1, end: stemEnd, side: stemSide, width: stemWidth };
  }

  const highway: MapArtery = {
    id: 'artery_highway',
    kind: 'HIGHWAY',
    width: highwayWidth,
    elevationY: 0,
    points: hwyPoints,
  };
  arteries.push(highway);

  // For T_JUNCTION, emit the T-stem as a secondary at-grade HIGHWAY branch so the T-intersection
  // is unmistakably distinct from CROSS_GRID (with its own roadbed, lane dashes, and cover)
  if (skeletonStyle === 'T_JUNCTION' && tStem) {
    const tBranch: MapArtery = {
      id: 'artery_highway_branch',
      kind: 'HIGHWAY',
      width: tStem.width,
      elevationY: 0,
      points: [tStem.hub, tStem.end],
    };
    arteries.push(tBranch);
  }

  // Optional edge-to-edge FREIGHT_RAIL (never dead-ends mid-map; extends cleanly into perimeter walls).
  // Supports both crossing (N-S / counter-diagonal) and non-crossing parallel modes (>=115m clearance).
  let railCrossesHighway = false;
  if (!rail) {
    const railChance = skeletonStyle === 'T_JUNCTION' ? 0.62 : 0.75;
    const spawnRail = hasRailOverride !== undefined ? hasRailOverride : rng() < railChance;
    if (spawnRail) {
      const railWidth = round2(randRange(rng, 25, 30));
      const northZ = hasBulkhead ? -(HALF_SIZE - 12) : -railSpan;
      const southZ = railSpan;
      const wantCross =
        railCrossesHighwayOverride !== undefined ? railCrossesHighwayOverride : rng() < 0.6;
      let railA: Vec2 | null = null;
      let railB: Vec2 | null = null;

      if (!wantCross) {
        // Non-crossing parallel railway separated >= 145-245m from the highway
        if (skeletonStyle === 'DIAGONAL_SLASH') {
          const hStart = hwyPoints[0];
          const hEnd = hwyPoints[hwyPoints.length - 1];
          const hDx = hEnd.x - hStart.x;
          const hDz = hEnd.z - hStart.z;
          const hLen = Math.hypot(hDx, hDz) || 1;
          const ux = hDx / hLen;
          const uz = hDz / hLen;
          const nx = -uz;
          const nz = ux;
          const sideSign = rng() < 0.5 ? 1 : -1;
          const offset = randRange(rng, 200, 245);
          const shiftedOrigin: Vec2 = {
            x: nx * sideSign * offset,
            z: nz * sideSign * offset,
          };
          const clipped = clipRayToBox(shiftedOrigin, ux, uz, -railSpan, railSpan, northZ, southZ);
          if (clipped) {
            [railA, railB] = clipped;
          }
        } else {
          // CROSS_GRID or T_JUNCTION: W -> E parallel rail on the side with ample clearance
          const hwyZs = hwyPoints.map((p) => p.z);
          const minHwyZ = Math.min(...hwyZs);
          const maxHwyZ = Math.max(...hwyZs);
          const northLimit = hasBulkhead ? -(HALF_SIZE - 90) : -(HALF_SIZE - 76);
          const southLimit = HALF_SIZE - 76;
          const northAvail = minHwyZ - northLimit;
          const southAvail = southLimit - maxHwyZ;

          // On T_JUNCTION, always place parallel rail on the side opposite tStem.side
          let placeNorth: boolean;
          if (skeletonStyle === 'T_JUNCTION' && tStem) {
            placeNorth = tStem.side === 'S';
          } else if (northAvail >= 160 && southAvail >= 160) {
            placeNorth = rng() < 0.5;
          } else {
            placeNorth = northAvail > southAvail;
          }

          if (placeNorth && minHwyZ - northLimit >= 140) {
            const rz = clamp(minHwyZ - randRange(rng, 165, 210), northLimit, -175);
            const zL = round2(clamp(rz + randRange(rng, -18, 18), northLimit, minHwyZ - 140));
            const zR = round2(clamp(rz + randRange(rng, -18, 18), northLimit, minHwyZ - 140));
            railA = { x: -railSpan, z: zL };
            railB = { x: railSpan, z: zR };
          } else if (!placeNorth && southLimit - maxHwyZ >= 140) {
            const rz = clamp(maxHwyZ + randRange(rng, 165, 210), 175, southLimit);
            const zL = round2(clamp(rz + randRange(rng, -18, 18), maxHwyZ + 140, southLimit));
            const zR = round2(clamp(rz + randRange(rng, -18, 18), maxHwyZ + 140, southLimit));
            railA = { x: -railSpan, z: zL };
            railB = { x: railSpan, z: zR };
          }
        }
      }

      if (!railA || !railB) {
        // Crossing N->S (or counter-diagonal) railway — keep crossing >= 80m clear of boulevards (x1, x2) and T-hub
        railCrossesHighway = true;
        const avoidXs: number[] =
          skeletonStyle === 'T_JUNCTION' && tStem ? [tStem.hub.x] : [x1, x2];

        const hwyCrossX = (a: Vec2, b: Vec2): number | null => {
          for (let s = 0; s < hwyPoints.length - 1; s++) {
            const hit = intersectSegments(hwyPoints[s], hwyPoints[s + 1], a, b);
            if (hit) return hit.x;
          }
          return null;
        };

        let bestPair: [Vec2, Vec2] | null = null;
        let bestClearance = -1;

        for (let attempt = 0; attempt < 24; attempt++) {
          let candA: Vec2;
          let candB: Vec2;
          if (skeletonStyle === 'DIAGONAL_SLASH') {
            const hwyGoingSE = hwyPoints[0].z < hwyPoints[hwyPoints.length - 1].z;
            const xTop = round2(hwyGoingSE ? randRange(rng, 100, 260) : randRange(rng, -260, -100));
            const xBot = round2(hwyGoingSE ? randRange(rng, -260, -100) : randRange(rng, 100, 260));
            candA = { x: xTop, z: northZ };
            candB = { x: xBot, z: southZ };
          } else if (skeletonStyle === 'T_JUNCTION' && tStem) {
            const sideSign = tStem.hub.x >= 0 ? -1 : 1;
            const xTop = round2(clamp(sideSign * randRange(rng, 135, 255), -260, 260));
            const xBot = round2(clamp(sideSign * randRange(rng, 120, 245), -260, 260));
            candA = { x: xTop, z: northZ };
            candB = { x: xBot, z: southZ };
          } else {
            const railDir = rng() < 0.5 ? 1 : -1;
            const xTop = round2(randRange(rng, -210, 210));
            const xBot = round2(clamp(xTop + railDir * randRange(rng, 100, 220), -260, 260));
            candA = { x: xTop, z: northZ };
            candB = { x: xBot, z: southZ };
          }

          const crossX = hwyCrossX(candA, candB);
          if (crossX === null) continue;
          const minSep = Math.min(...avoidXs.map((ax) => Math.abs(crossX - ax)));
          const endSep = Math.min(
            ...avoidXs.map((ax) => Math.min(Math.abs(candA.x - ax), Math.abs(candB.x - ax)))
          );
          const clearance = Math.min(minSep, endSep * 1.15);
          if (clearance > bestClearance) {
            bestClearance = clearance;
            bestPair = [candA, candB];
          }
          if (minSep >= 82 && endSep >= 48) break;
        }

        if (bestPair) {
          [railA, railB] = bestPair;
        } else {
          railA = { x: 0, z: northZ };
          railB = { x: 0, z: southZ };
        }
      }

      rail = {
        id: 'artery_freight_rail',
        kind: 'FREIGHT_RAIL',
        width: railWidth,
        elevationY: 0,
        points: [railA, railB],
      };

      for (let s = 0; s < hwyPoints.length - 1; s++) {
        const hit = intersectSegments(hwyPoints[s], hwyPoints[s + 1], railA, railB);
        if (hit) {
          railCrossesHighway = true;
          railHwyHit = { x: hit.x, z: hit.z, hwySegIdx: s, hwySegT: hit.t, railT: hit.u };
          focalPoints.push({ x: round2(hit.x), z: round2(hit.z) });
          break;
        }
      }
    }
  }

  if (rail) {
    arteries.push(rail);
  }

  let crossingSeq = 1;
  let coverSeq = 1;

  for (let s = 0; s < hwyPoints.length - 1; s++) {
    const a = hwyPoints[s];
    const b = hwyPoints[s + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen < 1.0) continue;
    const ux = (b.x - a.x) / segLen;
    const uz = (b.z - a.z) / segLen;
    const nx = -uz;
    const nz = ux;
    const rotY = segmentRotationY(ux, uz);

    const intDist = segLen * randRange(rng, 0.42, 0.58);
    const ix = round2(a.x + ux * intDist);
    const iz = round2(a.z + uz * intDist);
    crossings.push({
      id: `hwy_int_${crossingSeq++}`,
      arteryId: highway.id,
      kind: 'INTERSECTION',
      x: ix,
      z: iz,
      width: 20.0,
      length: round2(highway.width + 4.0),
      rotationY: rotY,
    });
    focalPoints.push({ x: ix, z: iz });

    for (let d = 38; d < segLen - 38; d += randRange(rng, 32, 44)) {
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

  // Add central hub intersection crossing for DOGLEG_BEND and T_JUNCTION
  if (hubPoint) {
    const seg0 = hwyPoints[0];
    const seg1 = hwyPoints[1];
    const rotY = segmentRotationY(seg1.x - seg0.x, seg1.z - seg0.z);
    crossings.push({
      id: `hwy_hub_${crossingSeq++}`,
      arteryId: highway.id,
      kind: 'INTERSECTION',
      x: hubPoint.x,
      z: hubPoint.z,
      width: 22.0,
      length: round2(highway.width + 4.0),
      rotationY: rotY,
    });
  }

  // Populate medians/wrecks & crossing along T_JUNCTION secondary highway branch
  if (skeletonStyle === 'T_JUNCTION' && tStem) {
    const a = tStem.hub;
    const b = tStem.end;
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen > 80) {
      const ux = (b.x - a.x) / segLen;
      const uz = (b.z - a.z) / segLen;
      const nx = -uz;
      const nz = ux;
      const rotY = segmentRotationY(ux, uz);
      const intDist = segLen * randRange(rng, 0.45, 0.58);
      const ix = round2(a.x + ux * intDist);
      const iz = round2(a.z + uz * intDist);
      crossings.push({
        id: `hwy_int_${crossingSeq++}`,
        arteryId: 'artery_highway_branch',
        kind: 'INTERSECTION',
        x: ix,
        z: iz,
        width: 18.0,
        length: round2(tStem.width + 4.0),
        rotationY: rotY,
      });
      focalPoints.push({ x: ix, z: iz });

      for (let d = 44; d < segLen - 40; d += randRange(rng, 34, 46)) {
        if (Math.abs(d - intDist) < 18) continue;
        blocks.push({
          id: `hwy_median_${coverSeq++}`,
          meshId: 'highway_median_barrier',
          x: round2(a.x + ux * d),
          z: round2(a.z + uz * d),
          width: round2(randRange(rng, 8.0, 11.5)),
          depth: 1.4,
          visualHeight: 1.1,
          rotationY: rotY,
          coverType: 'LOW_COVER',
        });
        if (rng() < 0.5) {
          const laneOff = (rng() < 0.5 ? 1 : -1) * randRange(rng, 3.8, 5.4);
          blocks.push({
            id: `hwy_wreck_${coverSeq++}`,
            meshId: 'highway_convoy_wreck',
            x: round2(a.x + ux * (d + randRange(rng, -3, 3)) + nx * laneOff),
            z: round2(a.z + uz * (d + randRange(rng, -3, 3)) + nz * laneOff),
            width: round2(randRange(rng, 5.0, 7.0)),
            depth: 2.4,
            visualHeight: 1.9,
            rotationY: rotY + randRange(rng, -0.3, 0.3),
            coverType: 'MID_COVER',
          });
        }
      }
    }
  }

  // Attach EvacCheckpoint cleanly to a valid non-Bulkhead highway mouth
  const validMouths = mouths.filter((m) => canonicalBoundaries[m.edge] !== 'BULKHEAD');
  const convoyMouth = validMouths.find((m) => canonicalBoundaries[m.edge] === 'JACKKNIFED_CONVOY');
  const chosenMouth =
    convoyMouth ??
    validMouths[Math.floor(rng() * validMouths.length) % validMouths.length] ??
    mouths[0];

  const cpSegA = chosenMouth.from;
  const cpSegB = chosenMouth.to;
  const cpLen = Math.hypot(cpSegB.x - cpSegA.x, cpSegB.z - cpSegA.z);
  const cpUx = (cpSegB.x - cpSegA.x) / cpLen;
  const cpUz = (cpSegB.z - cpSegA.z) / cpLen;
  const cpNx = -cpUz;
  const cpNz = cpUx;
  const cpRot = segmentRotationY(cpUx, cpUz);
  const cpX = round2(cpSegA.x + cpUx * 31);
  const cpZ = round2(cpSegA.z + cpUz * 31);

  const evacCheckpoint: EvacCheckpoint = {
    id: 'evac_checkpoint_hwy',
    x: cpX,
    z: cpZ,
    width: round2(highway.width + 8.0),
    length: 30.0,
    rotationY: cpRot,
    edge: chosenMouth.edge,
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

    const railCrossDists =
      railHwyHit && railHwyHit.railT > 0.85
        ? [clamp(segLen * 0.34, 48, segLen - 80), clamp(segLen * 0.66, 90, segLen - 44)]
        : [
            clamp(intDist * 0.48, 50, Math.max(50, intDist - 36)),
            clamp(intDist + (segLen - intDist) * 0.52, Math.min(segLen - 50, intDist + 36), segLen - 50),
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
    const trackOffsets = rail.width >= 26 ? [-8.5, 0, 8.5] : [-5.5, 5.5];
    for (let d = 48; d < segLen - 48; d += randRange(rng, 32, 46)) {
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
    skeletonStyle,
    arteries,
    crossings,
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
    focalPoints,
    evacCheckpoint,
  };
}
