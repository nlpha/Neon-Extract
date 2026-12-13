import type { CityBlock, MapColliderBlock } from '../../mapSchema.js';
import { pick, randRange, round2, type Rng } from '../primitives.js';
import {
  BlockPlacer,
  COMPOUND_COVER_TEMPLATES,
  SHIPPING_CONTAINER_TEMPLATES,
  findBestInscribedBuilding,
  hasOverlap,
  isClearOfGates,
  obbFitsInsideSimplePolygon,
  orientInscribedRect,
  placeBuildingConnectorCover,
  type InscribedRect,
  type LocalBounds,
  type LocalFrame,
  type PlacedEntry,
} from './placement.js';

function findCompoundCoreRect(
  cb: CityBlock,
  frame: LocalFrame,
  lb: LocalBounds,
  placed: readonly PlacedEntry[],
  edgeMargin: number
): InscribedRect | null {
  const spanX = lb.maxX - lb.minX;
  const spanZ = lb.maxZ - lb.minZ;
  const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
    gridSteps: 8,
    maxW: Math.min(spanX, 175),
    maxD: Math.min(spanZ, 132),
    minDim: 24,
    maxAspect: 4.0,
    gateClearance: 5.5,
    wallClearance: 2.8,
    coverClearance: 1.8,
  });
  if (!fit) return null;
  return orientInscribedRect(fit.x, fit.z, fit.rotationY, fit.width, fit.depth);
}

function placeSteppedCitadelAt(
  placer: BlockPlacer,
  subFrame: LocalFrame,
  centerU: number,
  centerV: number,
  effU: number,
  effV: number,
  towerMinH: number,
  towerMaxH: number,
  rng: Rng,
  localBuildings: MapColliderBlock[],
  nextHqId: () => string
): boolean {
  const seam = 0.12;
  const coreSide = Math.min(effU * 0.62, effV * 0.64, 54.0);
  const towerU = round2(Math.max(18.0, Math.min(effU - 8.5, coreSide * randRange(rng, 0.94, 1.1))));
  const towerV = round2(Math.max(16.0, Math.min(effV - 8.5, coreSide * randRange(rng, 0.9, 1.08))));
  const podAV = round2(effV - towerV - seam);
  const shU = round2(effU - towerU - seam);
  if (podAV < 6.0 || shU < 6.0) return false;

  const flipU = rng() < 0.5 ? 1 : -1;
  const flipV = rng() < 0.5 ? 1 : -1;
  const seamIds = new Set<string>();

  const tU = centerU + flipU * (effU * 0.5 - towerU * 0.5);
  const tV = centerV + flipV * (effV * 0.5 - towerV * 0.5);
  const tower = placer.place(subFrame, tU, tV, towerU, towerV, 0, {
    id: nextHqId(),
    meshId: 'demo_hq',
    visualHeight: randRange(rng, towerMinH, towerMaxH),
    coverType: 'FULL_WALL',
  });
  if (!tower) return false;
  localBuildings.push(tower);
  seamIds.add(tower.id);

  const podH = randRange(rng, 28.0, 44.0);
  const podA = placer.place(
    subFrame,
    centerU,
    centerV - flipV * (effV * 0.5 - podAV * 0.5),
    effU,
    podAV,
    0,
    { id: nextHqId(), meshId: 'demo_hq', visualHeight: podH, coverType: 'FULL_WALL' },
    { seamPartnerIds: seamIds }
  );
  if (podA) {
    localBuildings.push(podA);
    seamIds.add(podA.id);
  }

  const sh = placer.place(
    subFrame,
    centerU - flipU * (effU * 0.5 - shU * 0.5),
    tV,
    shU,
    towerV,
    0,
    {
      id: nextHqId(),
      meshId: 'demo_hq',
      visualHeight: randRange(rng, 52.0, 88.0),
      coverType: 'FULL_WALL',
    },
    { seamPartnerIds: seamIds }
  );
  if (sh) {
    localBuildings.push(sh);
    seamIds.add(sh.id);
  }
  return true;
}

export function populateCompoundBlock(
  cb: CityBlock,
  frame: LocalFrame,
  lb: LocalBounds,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): void {
  const localBuildings: MapColliderBlock[] = [];
  let bldgSeq = 1;
  let pierSeq = 1;
  let compCovSeq = 1;
  const edgeMargin = 4.2;
  const tier = cb.compoundTier ?? 'STANDARD';
  const nextHqId = (): string => `${cb.id}_hq_${bldgSeq++}`;

  const hqPlacer = new BlockPlacer({
    poly: cb.polygon,
    isConvex: false,
    edgeMargin,
    gates: cb.gates,
    gateClearance: 5.5,
    placed,
    wallClearance: 3.0,
    coverClearance: 1.8,
    minDim: 1.0,
    commitBlock,
  });

  const covPlacer = new BlockPlacer({
    poly: cb.polygon,
    isConvex: false,
    edgeMargin: 3.5,
    gates: cb.gates,
    gateClearance: 5.2,
    placed,
    wallClearance: 2.0,
    coverClearance: 1.2,
    minDim: 1.0,
    commitBlock,
  });

  const placeContainerColumn = (subFrame: LocalFrame, centerU: number, availV: number, prefix: string): void => {
    const laneW = 4.0;
    const rows = Math.max(1, Math.min(3, Math.floor(availV / (2.4 + laneW))));
    const totV = rows * 2.4 + (rows - 1) * laneW;
    for (let r = 0; r < rows; r++) {
      const vPos = -totV * 0.5 + 1.2 + r * (2.4 + laneW);
      const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
      const cov = covPlacer.place(
        subFrame,
        centerU,
        vPos,
        tmpl.width,
        tmpl.depth,
        0,
        { id: `${cb.id}_${prefix}_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
        { coverToWallClearance: 3.5 }
      );
      if (cov) compCovSeq++;
    }
  };

  const placeHqGrid = (
    subFrame: LocalFrame,
    cols: number,
    rows: number,
    cellU: number,
    cellV: number,
    alley: number,
    roundCellDims: boolean,
    heightFor: (c: number, r: number) => number
  ): void => {
    const totU = cols * cellU + (cols - 1) * alley;
    const totV = rows * cellV + (rows - 1) * alley;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const bw = roundCellDims ? round2(cellU * 0.94) : cellU * 0.94;
        const bd = roundCellDims ? round2(cellV * 0.94) : cellV * 0.94;
        const blk = hqPlacer.place(
          subFrame,
          -totU * 0.5 + cellU * 0.5 + c * (cellU + alley),
          -totV * 0.5 + cellV * 0.5 + r * (cellV + alley),
          bw,
          bd,
          0,
          { id: nextHqId(), meshId: 'demo_hq', visualHeight: heightFor(c, r), coverType: 'FULL_WALL' }
        );
        if (blk) localBuildings.push(blk);
      }
    }
  };

  const coreRect = findCompoundCoreRect(cb, frame, lb, placed, edgeMargin);
  let structuredPlaced = false;

  if (coreRect && coreRect.spanU >= 24 && coreRect.spanV >= 20) {
    const { frame: subFrame, spanU, spanV } = coreRect;
    const rawRoll = rng();
    const reqVar = cb.blockLayoutVariant;
    const roll =
      reqVar === 'MEGACORP_ARCOLOGY'
        ? 0.2
        : reqVar === 'BLACKSITE_GRID'
          ? 0.8
          : reqVar === 'FORTRESS_CITADEL' || reqVar === 'CITADEL_COURTYARD'
            ? 0.15
            : reqVar === 'DATA_VAULT_CAMPUS' || reqVar === 'TWIN_WING_HQ'
              ? 0.5
              : reqVar === 'REACTOR_FOUNDRY' || reqVar === 'LOGISTICS_DEPOT'
                ? 0.85
                : rawRoll;

    if (tier === 'SUPER_MEGA') {
      if (roll < 0.5 && spanU >= 48) {
        const plazaGap = round2(randRange(rng, 10.0, 14.0));
        const halfU = round2(Math.min(72.0, (spanU - plazaGap) * 0.5));
        const effV = round2(Math.min(spanV, 76.0));
        const okL = placeSteppedCitadelAt(
          hqPlacer, subFrame, -(plazaGap * 0.5 + halfU * 0.5), 0, halfU, effV,
          100.0, 148.0, rng, localBuildings, nextHqId
        );
        const okR = placeSteppedCitadelAt(
          hqPlacer, subFrame, plazaGap * 0.5 + halfU * 0.5, 0, halfU, effV,
          92.0, 140.0, rng, localBuildings, nextHqId
        );
        if (okL || okR) {
          for (const vOff of [-effV * 0.25, 0, effV * 0.25]) {
            const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
            const cov = covPlacer.place(
              subFrame, 0, vOff, tmpl.width, tmpl.depth, Math.PI * 0.5,
              { id: `${cb.id}_cov_arc_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
              { wallClearance: 2.2, coverClearance: 2.2 }
            );
            if (cov) compCovSeq++;
          }
          cb.blockLayoutVariant = 'MEGACORP_ARCOLOGY';
          structuredPlaced = true;
        }
      }

      if (!structuredPlaced) {
        const alley = 5.2;
        const cols = spanU >= 82 ? 3 : 2;
        const rows = spanV >= 68 ? 3 : 2;
        const cellU = round2((Math.min(spanU, 112) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 84) - alley * (rows - 1)) / rows);
        placeHqGrid(subFrame, cols, rows, cellU, cellV, alley, false, (c, r) =>
          c === Math.floor(cols / 2) && r === Math.floor(rows / 2)
            ? randRange(rng, 96.0, 144.0)
            : randRange(rng, 44.0, 88.0)
        );
        if (localBuildings.length > 0) {
          cb.blockLayoutVariant = 'BLACKSITE_GRID';
          structuredPlaced = true;
        }
      }
    } else if (tier === 'MEGA') {
      if (roll < 0.34) {
        const effU = round2(Math.min(spanU * 0.84, 86.0));
        const effV = round2(Math.min(spanV * 0.86, 70.0));
        if (placeSteppedCitadelAt(hqPlacer, subFrame, 0, 0, effU, effV, 92.0, 140.0, rng, localBuildings, nextHqId)) {
          cb.blockLayoutVariant = 'FORTRESS_CITADEL';
          structuredPlaced = true;
        }
      } else if (roll < 0.67) {
        const alley = round2(randRange(rng, 4.6, 5.6));
        const cols = spanU >= 68 ? 3 : 2;
        const rows = spanV >= 40 ? 2 : 1;
        const cellU = round2((Math.min(spanU, 96) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 64) - alley * (rows - 1)) / rows);
        if (cellU >= 13.5 && cellV >= 13.5) {
          placeHqGrid(subFrame, cols, rows, cellU, cellV, alley, true, (c, r) =>
            c === 0 && r === 0 ? randRange(rng, 80.0, 128.0) : randRange(rng, 44.0, 84.0)
          );
          if (localBuildings.length >= 2) {
            cb.blockLayoutVariant = 'DATA_VAULT_CAMPUS';
            structuredPlaced = true;
          }
        }
      } else {
        const hallU = round2(Math.min(30.0, Math.max(15.0, spanU * 0.28)));
        const hallV = round2(Math.min(spanV, 58.0));
        const apron = 4.4;
        const leftHall = hqPlacer.place(subFrame, -spanU * 0.5 + hallU * 0.5, 0, hallU, hallV, 0, {
          id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 52.0, 92.0), coverType: 'FULL_WALL',
        });
        if (leftHall) localBuildings.push(leftHall);
        const rightHall = hqPlacer.place(subFrame, spanU * 0.5 - hallU * 0.5, 0, hallU, hallV, 0, {
          id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 44.0, 84.0), coverType: 'FULL_WALL',
        });
        if (rightHall) localBuildings.push(rightHall);

        if (localBuildings.length > 0) {
          const midSpanU = spanU - hallU * 2 - apron * 2;
          if (midSpanU >= 9.0) {
            placeContainerColumn(subFrame, 0, hallV - 4, 'cov_fnd');
            for (const sU of [-1, 1]) {
              for (const sV of [-1, 1]) {
                const pier = hqPlacer.place(
                  subFrame, sU * Math.min(midSpanU * 0.4, 8.5), sV * Math.min(hallV * 0.42, 14.0), 2.4, 2.4, 0,
                  { id: `${cb.id}_pier_${pierSeq}`, meshId: 'demo_hq', visualHeight: randRange(rng, 4.8, 5.8), coverType: 'FULL_WALL' },
                  { gateClearance: 5.2, wallClearance: 3.5, coverClearance: 3.5 }
                );
                if (pier) pierSeq++;
              }
            }
          }
          cb.blockLayoutVariant = 'REACTOR_FOUNDRY';
          structuredPlaced = true;
        }
      }
    } else {
      if (roll < 0.34) {
        const effU = round2(Math.min(spanU * 0.84, 72.0));
        const effV = round2(Math.min(spanV * 0.86, 60.0));
        if (placeSteppedCitadelAt(hqPlacer, subFrame, 0, 0, effU, effV, 84.0, 132.0, rng, localBuildings, nextHqId)) {
          cb.blockLayoutVariant = 'CITADEL_COURTYARD';
          structuredPlaced = true;
        }
      } else if (roll < 0.67 && spanV >= 26) {
        const corrW = round2(randRange(rng, 6.8, 8.8));
        const wingV = round2((spanV - corrW) * 0.5);
        const wingU = round2(Math.min(spanU, 86.0));
        if (wingV >= 8.5) {
          const wN = hqPlacer.place(subFrame, 0, -spanV * 0.5 + wingV * 0.5, wingU, wingV, 0, {
            id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 68.0, 112.0), coverType: 'FULL_WALL',
          });
          if (wN) localBuildings.push(wN);
          const wS = hqPlacer.place(subFrame, 0, spanV * 0.5 - wingV * 0.5, wingU, wingV, 0, {
            id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 52.0, 92.0), coverType: 'FULL_WALL',
          });
          if (wS) localBuildings.push(wS);
          if (localBuildings.length > 0) {
            for (const uOff of [-wingU * 0.25, 0, wingU * 0.25]) {
              const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
              const cov = covPlacer.place(
                subFrame, uOff, randRange(rng, -1.2, 1.2), tmpl.width, tmpl.depth, 0,
                { id: `${cb.id}_cov_tw_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
                { wallClearance: 2.0, coverClearance: 2.2 }
              );
              if (cov) compCovSeq++;
            }
            cb.blockLayoutVariant = 'TWIN_WING_HQ';
            structuredPlaced = true;
          }
        }
      } else {
        const whU = round2(Math.min(34.0, Math.max(15.0, spanU * 0.42)));
        const whV = round2(Math.min(spanV, 52.0));
        const sideS = rng() < 0.5 ? -1 : 1;
        const wh = hqPlacer.place(subFrame, sideS * (spanU * 0.5 - whU * 0.5), 0, whU, whV, 0, {
          id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 52.0, 92.0), coverType: 'FULL_WALL',
        });
        if (wh) {
          localBuildings.push(wh);
          const openU = spanU - whU - 4.4;
          const openMidU = -sideS * (whU * 0.5 + 2.2);
          if (openU >= 9.0) {
            placeContainerColumn(subFrame, openMidU, whV - 3, 'cov_dep');
          }
          cb.blockLayoutVariant = 'LOGISTICS_DEPOT';
          structuredPlaced = true;
        }
      }
    }
  }

  const maxStructures = tier === 'SUPER_MEGA' ? 14 : tier === 'MEGA' ? 8 : 5;
  const targetStructures = structuredPlaced
    ? Math.min(maxStructures, localBuildings.length + (tier === 'SUPER_MEGA' ? 6 : tier === 'MEGA' ? 3 : 1))
    : Math.min(maxStructures, Math.max(4, Math.floor(cb.area / 1900)));

  for (let slot = localBuildings.length; slot < targetStructures; slot++) {
    const isPrimary = slot === 0;
    const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
      gridSteps: 9,
      maxW: isPrimary ? 58 : 38,
      maxD: isPrimary ? 44 : 28,
      minDim: isPrimary ? 12.0 : 8.5,
      maxAspect: 3.6,
      gateClearance: 5.5,
      wallClearance: 3.2,
      coverClearance: 2.0,
    });
    if (!fit) break;

    const visualHeight = isPrimary
      ? randRange(rng, 80.0, 132.0)
      : slot <= 2
        ? randRange(rng, 52.0, 92.0)
        : fit.width >= 14 && fit.depth >= 12
          ? randRange(rng, 38.0, 68.0)
          : randRange(rng, 4.8, 5.8);

    const bldg: MapColliderBlock = {
      id: nextHqId(),
      meshId: 'demo_hq',
      x: fit.x,
      z: fit.z,
      width: fit.width,
      depth: fit.depth,
      visualHeight: round2(visualHeight),
      rotationY: fit.rotationY,
      coverType: 'FULL_WALL',
    };
    commitBlock(bldg);
    localBuildings.push(bldg);
  }

  if (!cb.blockLayoutVariant) {
    cb.blockLayoutVariant =
      tier === 'SUPER_MEGA' ? 'BLACKSITE_GRID' : tier === 'MEGA' ? 'FORTRESS_CITADEL' : 'CITADEL_COURTYARD';
  }

  let yardSeq = 1;
  for (const g of cb.gates ?? []) {
    const inNx = -g.normalX;
    const inNz = -g.normalZ;
    const tangX = -inNz;
    const tangZ = inNx;
    const gateRot = Math.atan2(-tangZ, tangX);

    const yardOffsets: Array<[number, number, boolean]> = [
      [randRange(rng, 8.0, 11.5), randRange(rng, -6.5, -3.5), false],
      [randRange(rng, 8.0, 11.5), randRange(rng, 3.5, 6.5), true],
    ];
    for (const [inDist, sideOff, perpendicular] of yardOffsets) {
      const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
      const cand: MapColliderBlock = {
        id: `${cb.id}_yard_${yardSeq}`,
        meshId: tmpl.meshId,
        x: round2(g.x + inNx * inDist + tangX * sideOff),
        z: round2(g.z + inNz * inDist + tangZ * sideOff),
        width: tmpl.width,
        depth: tmpl.depth,
        visualHeight: tmpl.visualHeight,
        rotationY: round2(gateRot + (perpendicular ? Math.PI * 0.5 : 0)),
        coverType: tmpl.coverType,
      };
      if (
        obbFitsInsideSimplePolygon(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, cb.polygon, false, 3.2) &&
        isClearOfGates(cand.x, cand.z, cand.width, cand.depth, cand.rotationY, cb.gates, 5.2) &&
        !hasOverlap(cand, placed, 2.2, 2.2)
      ) {
        commitBlock(cand);
        yardSeq++;
      }
    }
  }

  const maxConnectorCover = Math.min(6, Math.max(3, localBuildings.length + 1));
  placeBuildingConnectorCover(
    cb.id,
    localBuildings,
    cb.polygon,
    false,
    3.5,
    cb.gates,
    COMPOUND_COVER_TEMPLATES,
    maxConnectorCover,
    rng,
    placed,
    commitBlock
  );
}
