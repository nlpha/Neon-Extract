import type {
  CityBlock,
  CompoundLayoutVariant,
  CompoundTier,
  CorpTheme,
  MapColliderBlock,
} from '../../mapSchema.js';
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
  placeContainerYard,
  placeSteppedTowerFootprint,
  toWorld,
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
  const midWorld = toWorld(frame, (lb.minX + lb.maxX) * 0.5, (lb.minZ + lb.maxZ) * 0.5);
  const fullW = Math.min(spanX - 11.5, 240);
  const fullD = Math.min(spanZ - 11.5, 190);
  if (fullW >= 24 && fullD >= 24) {
    for (const f of [1.0, 0.94, 0.88]) {
      const w = round2(fullW * f);
      const d = round2(fullD * f);
      if (w < 24 || d < 24) break;
      if (!obbFitsInsideSimplePolygon(midWorld.x, midWorld.z, w, d, frame.rotY, cb.polygon, false, edgeMargin)) {
        continue;
      }
      if (!isClearOfGates(midWorld.x, midWorld.z, w, d, frame.rotY, cb.gates, 5.5)) {
        continue;
      }
      const probe: MapColliderBlock = {
        id: '_core_probe',
        meshId: 'demo_hq',
        x: midWorld.x,
        z: midWorld.z,
        width: w,
        depth: d,
        visualHeight: 20,
        rotationY: frame.rotY,
        coverType: 'FULL_WALL',
      };
      if (!hasOverlap(probe, placed, 2.8, 1.8)) {
        return orientInscribedRect(midWorld.x, midWorld.z, frame.rotY, w, d);
      }
    }
  }

  const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
    gridSteps: 9,
    maxW: Math.min(spanX, 240),
    maxD: Math.min(spanZ, 190),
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
  const coreSide = Math.min(effU * 0.6, effV * 0.62, 64.0);
  const towerU = round2(Math.max(18.0, Math.min(effU - 8.5, coreSide * randRange(rng, 0.94, 1.1))));
  const towerV = round2(Math.max(16.0, Math.min(effV - 8.5, coreSide * randRange(rng, 0.9, 1.08))));
  return placeSteppedTowerFootprint(rng, {
    centerU,
    centerV,
    effU,
    effV,
    towerU,
    towerV,
    minWingSpan: 6.0,
    towerHeightRange: [towerMinH, towerMaxH],
    podiumHeightRange: [28.0, 44.0],
    shoulderHeight: (_podiumH, r) => randRange(r, 52.0, 88.0),
    placeBuilding: (lu, lv, w, d, visualHeight, seamPartnerIds) => {
      const blk = placer.place(
        subFrame,
        lu,
        lv,
        w,
        d,
        0,
        { id: nextHqId(), meshId: 'demo_hq', visualHeight, coverType: 'FULL_WALL' },
        seamPartnerIds ? { seamPartnerIds } : undefined
      );
      if (blk) localBuildings.push(blk);
      return blk;
    },
  });
}

type WeightedCompoundVariant = readonly [variant: CompoundLayoutVariant, weight: number];

/**
 * Corp-specific compound silhouette bias tables (expandable as new compound layouts arrive in Phase 5).
 * Every variant keeps non-zero weight so each corp maintains map-to-map variety.
 */
export const CORP_COMPOUND_VARIANT_WEIGHTS: Record<
  CorpTheme,
  Record<CompoundTier, readonly WeightedCompoundVariant[]>
> = {
  KUROGANE: {
    GIANT: [
      ['TWIN_TOWER_PLAZA', 0.68],
      ['HQ_GRID', 0.32],
    ],
    LARGE: [
      ['MAIN_TOWER', 0.45],
      ['OFFICE_GRID', 0.38],
      ['FACTORY_YARD', 0.17],
    ],
    STANDARD: [
      ['CENTER_HQ', 0.46],
      ['TWIN_WINGS', 0.36],
      ['CARGO_DEPOT', 0.18],
    ],
  },
  VANGUARD: {
    GIANT: [
      ['TWIN_TOWER_PLAZA', 0.35],
      ['HQ_GRID', 0.65],
    ],
    LARGE: [
      ['MAIN_TOWER', 0.34],
      ['OFFICE_GRID', 0.2],
      ['FACTORY_YARD', 0.46],
    ],
    STANDARD: [
      ['CENTER_HQ', 0.24],
      ['TWIN_WINGS', 0.44],
      ['CARGO_DEPOT', 0.32],
    ],
  },
  AEGIS: {
    GIANT: [
      ['TWIN_TOWER_PLAZA', 0.38],
      ['HQ_GRID', 0.62],
    ],
    LARGE: [
      ['MAIN_TOWER', 0.22],
      ['OFFICE_GRID', 0.36],
      ['FACTORY_YARD', 0.42],
    ],
    STANDARD: [
      ['CENTER_HQ', 0.34],
      ['TWIN_WINGS', 0.22],
      ['CARGO_DEPOT', 0.44],
    ],
  },
};

function pickCorpCompoundVariant(
  corpTheme: CorpTheme | undefined,
  tier: CompoundTier,
  rng: Rng
): CompoundLayoutVariant | undefined {
  if (!corpTheme) return undefined;
  const table = CORP_COMPOUND_VARIANT_WEIGHTS[corpTheme][tier];
  let total = 0;
  for (const [, w] of table) total += w;
  let r = rng() * total;
  for (const [v, w] of table) {
    r -= w;
    if (r <= 0) return v;
  }
  return table[table.length - 1][0];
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

  const placeCompoundYard = (
    subFrame: LocalFrame,
    minU: number,
    maxU: number,
    minV: number,
    maxV: number,
    prefix: string,
    includePiers: boolean
  ): void => {
    placeContainerYard(minU, maxU, minV, maxV, rng, {
      minSpan: 8.5,
      laneRange: [3.8, 4.4],
      maxRows: 5,
      maxCols: 6,
      colStep: 7.8,
      colSpanPad: 1.8,
      skipChance: 0.16,
      skipOnlyIfCellsAbove: 4,
      placeContainer: (lu, lv, rotOffset) => {
        const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
        const cov = covPlacer.place(
          subFrame,
          lu,
          lv,
          tmpl.width,
          tmpl.depth,
          rotOffset,
          { id: `${cb.id}_${prefix}_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
          { coverClearance: 1.0, coverToWallClearance: 3.5 }
        );
        if (cov) compCovSeq++;
      },
      cornerPiers: includePiers
        ? {
            inset: 2.0,
            minAlongOffset: 2.5,
            minAcrossOffset: 2.5,
            placePier: (lu, lv) => {
              const pier = hqPlacer.place(
                subFrame,
                lu,
                lv,
                2.4,
                2.4,
                0,
                { id: `${cb.id}_pier_${pierSeq}`, meshId: 'demo_hq', visualHeight: randRange(rng, 4.8, 5.8), coverType: 'FULL_WALL' },
                { gateClearance: 5.2, wallClearance: 3.5, coverClearance: 3.5 }
              );
              if (pier) pierSeq++;
            },
          }
        : undefined,
    });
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
    const reqVar =
      (cb.blockLayoutVariant as CompoundLayoutVariant | undefined) ??
      pickCorpCompoundVariant(cb.corpTheme, tier, rng);
    const roll =
      reqVar === 'TWIN_TOWER_PLAZA'
        ? 0.2
        : reqVar === 'HQ_GRID'
          ? 0.8
          : reqVar === 'MAIN_TOWER' || reqVar === 'CENTER_HQ'
            ? 0.15
            : reqVar === 'OFFICE_GRID' || reqVar === 'TWIN_WINGS'
              ? 0.5
              : reqVar === 'FACTORY_YARD' || reqVar === 'CARGO_DEPOT'
                ? 0.85
                : rawRoll;

    if (tier === 'GIANT') {
      if (roll < 0.5 && spanU >= 48) {
        const plazaGap = round2(randRange(rng, 10.0, 14.0));
        const halfU = round2(Math.min(98.0, (spanU - plazaGap) * 0.5));
        const effV = round2(Math.min(spanV * 0.96, 118.0));
        const okL = placeSteppedCitadelAt(
          hqPlacer, subFrame, -(plazaGap * 0.5 + halfU * 0.5), 0, halfU, effV,
          100.0, 148.0, rng, localBuildings, nextHqId
        );
        const okR = placeSteppedCitadelAt(
          hqPlacer, subFrame, plazaGap * 0.5 + halfU * 0.5, 0, halfU, effV,
          92.0, 140.0, rng, localBuildings, nextHqId
        );
        if (okL || okR) {
          for (const f of [-0.36, -0.18, 0, 0.18, 0.36]) {
            const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
            const cov = covPlacer.place(
              subFrame, 0, effV * f, tmpl.width, tmpl.depth, Math.PI * 0.5,
              { id: `${cb.id}_cov_arc_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
              { wallClearance: 2.2, coverClearance: 2.2 }
            );
            if (cov) compCovSeq++;
          }
          cb.blockLayoutVariant = 'TWIN_TOWER_PLAZA';
          structuredPlaced = true;
        }
      }

      if (!structuredPlaced) {
        const alley = 5.2;
        const cols = spanU >= 145 ? 4 : spanU >= 82 ? 3 : 2;
        const rows = spanV >= 76 ? 3 : 2;
        const cellU = round2((Math.min(spanU, 215) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 150) - alley * (rows - 1)) / rows);
        placeHqGrid(subFrame, cols, rows, cellU, cellV, alley, false, (c, r) =>
          c === Math.floor(cols / 2) && r === Math.floor(rows / 2)
            ? randRange(rng, 96.0, 144.0)
            : randRange(rng, 44.0, 88.0)
        );
        if (localBuildings.length > 0) {
          cb.blockLayoutVariant = 'HQ_GRID';
          structuredPlaced = true;
        }
      }
    } else if (tier === 'LARGE') {
      if (roll < 0.34) {
        const effU = round2(Math.min(spanU * 0.92, 128.0));
        const effV = round2(Math.min(spanV * 0.92, 104.0));
        const sideShiftU = spanU - effU >= 24 ? (rng() < 0.5 ? -1 : 1) * round2((spanU - effU) * 0.35) : 0;
        if (placeSteppedCitadelAt(hqPlacer, subFrame, sideShiftU, 0, effU, effV, 92.0, 140.0, rng, localBuildings, nextHqId)) {
          cb.blockLayoutVariant = 'MAIN_TOWER';
          structuredPlaced = true;
        }
      } else if (roll < 0.67) {
        const alley = round2(randRange(rng, 4.8, 5.8));
        const cols = spanU >= 122 ? 4 : spanU >= 68 ? 3 : 2;
        const rows = spanV >= 88 ? 3 : spanV >= 42 ? 2 : 1;
        const cellU = round2((Math.min(spanU, 180) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 136) - alley * (rows - 1)) / rows);
        if (cellU >= 13.5 && cellV >= 13.5) {
          placeHqGrid(subFrame, cols, rows, cellU, cellV, alley, true, (c, r) =>
            c === 0 && r === 0 ? randRange(rng, 80.0, 128.0) : randRange(rng, 44.0, 84.0)
          );
          if (localBuildings.length >= 2) {
            cb.blockLayoutVariant = 'OFFICE_GRID';
            structuredPlaced = true;
          }
        }
      } else {
        const hallU = round2(Math.min(54.0, Math.max(20.0, spanU * 0.31)));
        const hallV = round2(Math.min(spanV * 0.96, 116.0));
        const apron = 4.6;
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
            if (midSpanU >= 30.0 && hallV >= 48.0) {
              const coreU = round2(Math.min(28.0, midSpanU * 0.55));
              const coreV = round2(Math.min(42.0, hallV * 0.42));
              const coreSign = rng() < 0.5 ? -1 : 1;
              const coreCenterV = coreSign * (hallV * 0.5 - coreV * 0.5);
              const core = hqPlacer.place(subFrame, 0, coreCenterV, coreU, coreV, 0, {
                id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 76.0, 116.0), coverType: 'FULL_WALL',
              });
              if (core) {
                localBuildings.push(core);
                const yardMinV = coreSign < 0 ? -hallV * 0.5 + coreV + apron : -hallV * 0.5 + 2.0;
                const yardMaxV = coreSign < 0 ? hallV * 0.5 - 2.0 : hallV * 0.5 - coreV - apron;
                placeCompoundYard(subFrame, -midSpanU * 0.5, midSpanU * 0.5, yardMinV, yardMaxV, 'cov_fnd', true);
              } else {
                placeCompoundYard(subFrame, -midSpanU * 0.5, midSpanU * 0.5, -hallV * 0.5 + 2.0, hallV * 0.5 - 2.0, 'cov_fnd', true);
              }
            } else {
              placeCompoundYard(subFrame, -midSpanU * 0.5, midSpanU * 0.5, -hallV * 0.5 + 2.0, hallV * 0.5 - 2.0, 'cov_fnd', true);
            }
          }
          cb.blockLayoutVariant = 'FACTORY_YARD';
          structuredPlaced = true;
        }
      }
    } else {
      if (roll < 0.34) {
        const effU = round2(Math.min(spanU * 0.88, 112.0));
        const effV = round2(Math.min(spanV * 0.88, 92.0));
        if (placeSteppedCitadelAt(hqPlacer, subFrame, 0, 0, effU, effV, 84.0, 132.0, rng, localBuildings, nextHqId)) {
          cb.blockLayoutVariant = 'CENTER_HQ';
          structuredPlaced = true;
        }
      } else if (roll < 0.67 && spanV >= 26) {
        const corrW = round2(randRange(rng, 7.0, 9.5));
        const wingV = round2(Math.min(56.0, (spanV - corrW) * 0.5));
        const wingU = round2(Math.min(spanU * 0.96, 152.0));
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
            for (const f of [-0.36, -0.18, 0, 0.18, 0.36]) {
              const tmpl = pick(COMPOUND_COVER_TEMPLATES, rng);
              const cov = covPlacer.place(
                subFrame, wingU * f, randRange(rng, -1.2, 1.2), tmpl.width, tmpl.depth, 0,
                { id: `${cb.id}_cov_tw_${compCovSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
                { wallClearance: 2.0, coverClearance: 2.2 }
              );
              if (cov) compCovSeq++;
            }
            cb.blockLayoutVariant = 'TWIN_WINGS';
            structuredPlaced = true;
          }
        }
      } else {
        const whU = round2(Math.min(72.0, Math.max(24.0, spanU * 0.46)));
        const whV = round2(Math.min(spanV * 0.96, 112.0));
        const sideS = rng() < 0.5 ? -1 : 1;
        const apron = 4.6;
        const wh = hqPlacer.place(subFrame, sideS * (spanU * 0.5 - whU * 0.5), 0, whU, whV, 0, {
          id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 52.0, 92.0), coverType: 'FULL_WALL',
        });
        if (wh) {
          localBuildings.push(wh);
          let yardMinU = sideS < 0 ? -spanU * 0.5 + whU + apron : -spanU * 0.5;
          let yardMaxU = sideS < 0 ? spanU * 0.5 : spanU * 0.5 - whU - apron;

          const openU = yardMaxU - yardMinU;
          if (openU >= 38.0) {
            const annexU = round2(Math.min(34.0, Math.max(16.0, openU * 0.36)));
            const annexV = round2(Math.min(whV * 0.82, 76.0));
            const annexCenterU = sideS < 0 ? spanU * 0.5 - annexU * 0.5 : -spanU * 0.5 + annexU * 0.5;
            const annex = hqPlacer.place(subFrame, annexCenterU, 0, annexU, annexV, 0, {
              id: nextHqId(), meshId: 'demo_hq', visualHeight: randRange(rng, 42.0, 76.0), coverType: 'FULL_WALL',
            });
            if (annex) {
              localBuildings.push(annex);
              if (sideS < 0) yardMaxU = spanU * 0.5 - annexU - apron;
              else yardMinU = -spanU * 0.5 + annexU + apron;
            }
          }

          if (yardMaxU - yardMinU >= 9.0) {
            placeCompoundYard(subFrame, yardMinU, yardMaxU, -whV * 0.5 + 2.0, whV * 0.5 - 2.0, 'cov_dep', true);
          }
          cb.blockLayoutVariant = 'CARGO_DEPOT';
          structuredPlaced = true;
        }
      }
    }
  }

  const maxStructures = tier === 'GIANT' ? 20 : tier === 'LARGE' ? 14 : 9;
  const isYardVariant =
    cb.blockLayoutVariant === 'FACTORY_YARD' || cb.blockLayoutVariant === 'CARGO_DEPOT';
  const targetCoverage = isYardVariant ? 0.44 : 0.52;
  let currentBldgArea = localBuildings.reduce((sum, b) => sum + b.width * b.depth, 0);
  const minFallbackStructures = structuredPlaced ? 0 : Math.min(maxStructures, Math.max(4, Math.floor(cb.area / 1900)));

  while (
    localBuildings.length < maxStructures &&
    (currentBldgArea < cb.area * targetCoverage || localBuildings.length < minFallbackStructures)
  ) {
    const slot = localBuildings.length;
    const isPrimary = slot === 0;
    const fit = findBestInscribedBuilding(cb.polygon, false, edgeMargin, frame, lb, placed, cb.gates, {
      gridSteps: 9,
      maxW: isPrimary ? 76 : 64,
      maxD: isPrimary ? 58 : 48,
      minDim: isPrimary ? 14.0 : 10.5,
      maxAspect: 3.6,
      gateClearance: 5.5,
      wallClearance: 3.4,
      coverClearance: 2.0,
    });
    if (!fit) break;

    const visualHeight = isPrimary
      ? randRange(rng, 80.0, 132.0)
      : slot <= 3
        ? randRange(rng, 52.0, 96.0)
        : fit.width >= 14 && fit.depth >= 12
          ? randRange(rng, 38.0, 72.0)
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
    currentBldgArea += bldg.width * bldg.depth;
  }

  if (!cb.blockLayoutVariant) {
    cb.blockLayoutVariant =
      tier === 'GIANT' ? 'HQ_GRID' : tier === 'LARGE' ? 'MAIN_TOWER' : 'CENTER_HQ';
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

  const maxConnectorCover = Math.min(12, Math.max(5, Math.floor(cb.area / 2600)));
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
