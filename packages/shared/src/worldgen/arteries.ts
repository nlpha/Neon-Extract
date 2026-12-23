import {
  SKELETON_STYLES,
  type ArteryCrossing,
  type BorderKind,
  type CardinalSide,
  type EvacCheckpoint,
  type MapArtery,
  type MapColliderBlock,
  type SkeletonStyle,
} from '../mapSchema.js';
import type { Vec2 } from '../mapSchema.js';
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

interface HighwaySegmentConfig {
  a: Vec2;
  b: Vec2;
  arteryId: string;
  arteryWidth: number;
  minSegLen: number;
  intDistFracRange: readonly [number, number];
  crossingWidth: number;
  startDist: number;
  endMargin: number;
  stepRange: readonly [number, number];
  railAvoidDist?: number;
  medianWidthRange: readonly [number, number];
  wreckChance: number;
  laneOffRange: readonly [number, number];
  alongJitter: number;
  wreckWidthRange: readonly [number, number];
  wreckDepth: number;
  wreckRotJitter: number;
}

function populateHighwaySegment(
  cfg: HighwaySegmentConfig,
  rng: Rng,
  crossings: ArteryCrossing[],
  focalPoints: Vec2[],
  blocks: MapColliderBlock[],
  seq: { crossing: number; cover: number }
): void {
  const { a, b } = cfg;
  const segLen = Math.hypot(b.x - a.x, b.z - a.z);
  if (segLen <= cfg.minSegLen) return;

  const ux = (b.x - a.x) / segLen;
  const uz = (b.z - a.z) / segLen;
  const nx = -uz;
  const nz = ux;
  const rotY = segmentRotationY(ux, uz);

  const intDist = segLen * randRange(rng, cfg.intDistFracRange[0], cfg.intDistFracRange[1]);
  const ix = round2(a.x + ux * intDist);
  const iz = round2(a.z + uz * intDist);
  crossings.push({
    id: `hwy_int_${seq.crossing++}`,
    arteryId: cfg.arteryId,
    kind: 'INTERSECTION',
    x: ix,
    z: iz,
    width: cfg.crossingWidth,
    length: round2(cfg.arteryWidth + 4.0),
    rotationY: rotY,
  });
  focalPoints.push({ x: ix, z: iz });

  for (
    let d = cfg.startDist;
    d < segLen - cfg.endMargin;
    d += randRange(rng, cfg.stepRange[0], cfg.stepRange[1])
  ) {
    if (Math.abs(d - intDist) < 18) continue;
    if (cfg.railAvoidDist !== undefined && Math.abs(d - cfg.railAvoidDist) < 22) continue;

    blocks.push({
      id: `hwy_median_${seq.cover++}`,
      meshId: 'highway_median_barrier',
      x: round2(a.x + ux * d),
      z: round2(a.z + uz * d),
      width: round2(randRange(rng, cfg.medianWidthRange[0], cfg.medianWidthRange[1])),
      depth: 1.4,
      visualHeight: 1.1,
      rotationY: rotY,
      coverType: 'LOW_COVER',
    });
    if (rng() < cfg.wreckChance) {
      const laneOff =
        (rng() < 0.5 ? 1 : -1) * randRange(rng, cfg.laneOffRange[0], cfg.laneOffRange[1]);
      blocks.push({
        id: `hwy_wreck_${seq.cover++}`,
        meshId: 'highway_convoy_wreck',
        x: round2(a.x + ux * (d + randRange(rng, -cfg.alongJitter, cfg.alongJitter)) + nx * laneOff),
        z: round2(a.z + uz * (d + randRange(rng, -cfg.alongJitter, cfg.alongJitter)) + nz * laneOff),
        width: round2(randRange(rng, cfg.wreckWidthRange[0], cfg.wreckWidthRange[1])),
        depth: cfg.wreckDepth,
        visualHeight: 1.9,
        rotationY: rotY + randRange(rng, -cfg.wreckRotJitter, cfg.wreckRotJitter),
        coverType: 'MID_COVER',
      });
    }
  }
}

/**
 * Stage 2: Rolls a deterministic macro skeleton style and generates open at-grade ruined highway,
 * optional freight rail (crossing or parallel non-crossing), crossings, intermittent cover/wrecks,
 * and the abandoned evacuation checkpoint.
 */
export function generateArteries(
  canonicalBoundaries: Record<CardinalSide, BorderKind>,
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

  if (skeletonStyle === 'CROSS_ROAD') {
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
  } else {
    // T_ROAD: Straight/gently-angled W->E highway + wide N/S T-stem into central hub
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

  // For T_ROAD, emit the T-stem as a secondary at-grade HIGHWAY branch so the T-intersection
  // is unmistakably distinct from CROSS_ROAD (with its own roadbed, lane dashes, and cover)
  if (skeletonStyle === 'T_ROAD' && tStem) {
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
  const railChance = skeletonStyle === 'T_ROAD' ? 0.62 : 0.75;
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
      // CROSS_ROAD or T_ROAD: W -> E parallel rail on the side with ample clearance
      const hwyZs = hwyPoints.map((p) => p.z);
      const minHwyZ = Math.min(...hwyZs);
      const maxHwyZ = Math.max(...hwyZs);
      const northLimit = hasBulkhead ? -(HALF_SIZE - 90) : -(HALF_SIZE - 76);
      const southLimit = HALF_SIZE - 76;
      const northAvail = minHwyZ - northLimit;
      const southAvail = southLimit - maxHwyZ;

      // On T_ROAD, always place parallel rail on the side opposite tStem.side
      let placeNorth: boolean;
      if (skeletonStyle === 'T_ROAD' && tStem) {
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

    if (!railA || !railB) {
      // Crossing N->S (or counter-diagonal) railway — keep crossing >= 80m clear of boulevards (x1, x2) and T-hub
      railCrossesHighway = true;
      const avoidXs: number[] =
        skeletonStyle === 'T_ROAD' && tStem ? [tStem.hub.x] : [x1, x2];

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
        if (skeletonStyle === 'T_ROAD' && tStem) {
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

  if (rail) {
    arteries.push(rail);
  }

  const seq = { crossing: 1, cover: 1 };

  for (let s = 0; s < hwyPoints.length - 1; s++) {
    const a = hwyPoints[s];
    const b = hwyPoints[s + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    populateHighwaySegment(
      {
        a,
        b,
        arteryId: highway.id,
        arteryWidth: highway.width,
        minSegLen: 1.0,
        intDistFracRange: [0.42, 0.58],
        crossingWidth: 20.0,
        startDist: 38,
        endMargin: 38,
        stepRange: [32, 44],
        railAvoidDist:
          rail && railHwyHit && railHwyHit.hwySegIdx === s ? railHwyHit.hwySegT * segLen : undefined,
        medianWidthRange: [9.0, 13.0],
        wreckChance: 0.6,
        laneOffRange: [4.5, 6.8],
        alongJitter: 4,
        wreckWidthRange: [5.2, 7.6],
        wreckDepth: 2.5,
        wreckRotJitter: 0.35,
      },
      rng,
      crossings,
      focalPoints,
      blocks,
      seq
    );
  }

  // Add central hub intersection crossing for T_ROAD
  if (hubPoint) {
    const seg0 = hwyPoints[0];
    const seg1 = hwyPoints[1];
    const rotY = segmentRotationY(seg1.x - seg0.x, seg1.z - seg0.z);
    crossings.push({
      id: `hwy_hub_${seq.crossing++}`,
      arteryId: highway.id,
      kind: 'INTERSECTION',
      x: hubPoint.x,
      z: hubPoint.z,
      width: 22.0,
      length: round2(highway.width + 4.0),
      rotationY: rotY,
    });
  }

  // Populate medians/wrecks & crossing along T_ROAD secondary highway branch
  if (skeletonStyle === 'T_ROAD' && tStem) {
    populateHighwaySegment(
      {
        a: tStem.hub,
        b: tStem.end,
        arteryId: 'artery_highway_branch',
        arteryWidth: tStem.width,
        minSegLen: 80,
        intDistFracRange: [0.45, 0.58],
        crossingWidth: 18.0,
        startDist: 44,
        endMargin: 40,
        stepRange: [34, 46],
        medianWidthRange: [8.0, 11.5],
        wreckChance: 0.5,
        laneOffRange: [3.8, 5.4],
        alongJitter: 3,
        wreckWidthRange: [5.0, 7.0],
        wreckDepth: 2.4,
        wreckRotJitter: 0.3,
      },
      rng,
      crossings,
      focalPoints,
      blocks,
      seq
    );
  }

  // Attach EvacCheckpoint cleanly to a valid non-City-Wall highway mouth
  const validMouths = mouths.filter((m) => canonicalBoundaries[m.edge] !== 'CITY_WALL');
  const convoyMouth = validMouths.find((m) => canonicalBoundaries[m.edge] === 'TRUCK_WRECK_WALL');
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
        id: `rail_xing_${seq.crossing++}`,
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
        id: `rail_boxcar_${seq.cover++}`,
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
