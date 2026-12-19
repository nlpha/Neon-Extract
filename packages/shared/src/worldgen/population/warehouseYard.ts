import type { CityBlock, MapColliderBlock } from '../../mapSchema.js';
import type { Vec2 } from '../../mapSchema.js';
import { pick, randRange, round2, type Rng } from '../primitives.js';
import {
  BlockPlacer,
  SHIPPING_CONTAINER_TEMPLATES,
  type InscribedRect,
  type PlacedEntry,
} from './placement.js';

const SEAM = 0.12;

export function tryPopulateWarehouseYard(
  cb: CityBlock,
  innerPoly: readonly Vec2[],
  rect: InscribedRect,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): boolean {
  const { frame: subFrame, spanU, spanV } = rect;
  if (spanU < 24 || spanV < 20) return false;

  const placer = new BlockPlacer({
    poly: innerPoly,
    isConvex: true,
    edgeMargin: 0,
    gateClearance: 0,
    placed,
    wallClearance: 2.8,
    coverClearance: 1.6,
    minDim: 0.8,
    commitBlock,
  });

  let bldgSeq = 1;
  let pierSeq = 1;
  let coverSeq = 1;
  const localBuildings: MapColliderBlock[] = [];

  const placeBldg = (
    lu: number,
    lv: number,
    w: number,
    d: number,
    visualHeight: number,
    seamPartnerIds?: ReadonlySet<string>
  ): MapColliderBlock | null => {
    const blk = placer.place(
      subFrame,
      lu,
      lv,
      w,
      d,
      0,
      { id: `${cb.id}_bldg_${bldgSeq}`, meshId: 'demo_building', visualHeight, coverType: 'FULL_WALL' },
      seamPartnerIds ? { seamPartnerIds } : undefined
    );
    if (blk) {
      bldgSeq++;
      localBuildings.push(blk);
    }
    return blk;
  };

  const placePier = (lu: number, lv: number, clearance = 3.5): void => {
    const pier = placer.place(
      subFrame,
      lu,
      lv,
      2.4,
      2.4,
      0,
      {
        id: `${cb.id}_pier_${pierSeq}`,
        meshId: 'demo_building',
        visualHeight: randRange(rng, 4.8, 5.8),
        coverType: 'FULL_WALL',
      },
      { wallClearance: clearance, coverClearance: clearance }
    );
    if (pier) pierSeq++;
  };

  const placeContainer = (
    lu: number,
    lv: number,
    rotOffset: number,
    coverClearance = 0.6,
    coverToWallClearance = 3.5
  ): void => {
    const tmpl = pick(SHIPPING_CONTAINER_TEMPLATES, rng);
    const cov = placer.place(
      subFrame,
      lu,
      lv,
      tmpl.width,
      tmpl.depth,
      rotOffset,
      { id: `${cb.id}_cov_${coverSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
      { wallClearance: 2.0, coverClearance, coverToWallClearance }
    );
    if (cov) coverSeq++;
  };

  const apronGap = round2(randRange(rng, 4.0, 4.8));
  const rawVariantRoll = rng();
  const variantRoll =
    cb.blockLayoutVariant === 'DUAL_WAREHOUSE'
      ? 0.15
      : cb.blockLayoutVariant === 'CORNER_WAREHOUSE'
        ? 0.5
        : cb.blockLayoutVariant === 'SINGLE_WAREHOUSE'
          ? 0.85
          : rawVariantRoll;

  if (variantRoll < 0.34 && (spanU >= 52 || spanV >= 46)) {
    const flankAlongU = spanU >= 52;
    let yardMinU = -spanU * 0.5;
    let yardMaxU = spanU * 0.5;
    let yardMinV = -spanV * 0.5;
    let yardMaxV = spanV * 0.5;

    if (flankAlongU) {
      const whU = round2(Math.min(42.0, Math.max(18.0, spanU * randRange(rng, 0.31, 0.36))));
      const whV = round2(Math.min(spanV, 88.0));
      if (placeBldg(-spanU * 0.5 + whU * 0.5, 0, whU, whV, randRange(rng, 44.0, 80.0))) {
        yardMinU = -spanU * 0.5 + whU + apronGap;
      }
      if (placeBldg(spanU * 0.5 - whU * 0.5, 0, whU, whV, randRange(rng, 52.0, 88.0))) {
        yardMaxU = spanU * 0.5 - whU - apronGap;
      }
    } else {
      const whV = round2(Math.min(34.0, Math.max(15.0, spanV * randRange(rng, 0.31, 0.36))));
      const whU = round2(Math.min(spanU, 96.0));
      if (placeBldg(0, -spanV * 0.5 + whV * 0.5, whU, whV, randRange(rng, 40.0, 72.0))) {
        yardMinV = -spanV * 0.5 + whV + apronGap;
      }
      if (placeBldg(0, spanV * 0.5 - whV * 0.5, whU, whV, randRange(rng, 44.0, 76.0))) {
        yardMaxV = spanV * 0.5 - whV - apronGap;
      }
    }

    if (localBuildings.length >= 1) {
      const cSpanU = yardMaxU - yardMinU;
      const cSpanV = yardMaxV - yardMinV;
      const cMidU = (yardMinU + yardMaxU) * 0.5;
      const cMidV = (yardMinV + yardMaxV) * 0.5;
      if (cSpanU >= 9 && cSpanV >= 9) {
        const rowsAlongU = cSpanU >= cSpanV;
        const laneW = round2(randRange(rng, 3.7, 4.3));
        const alongS = rowsAlongU ? cSpanU : cSpanV;
        const acrossS = rowsAlongU ? cSpanV : cSpanU;
        const rowPitch = 2.4 + laneW;
        const rCount = Math.max(1, Math.min(4, Math.floor((acrossS + laneW) / rowPitch)));
        const totAcross = rCount * 2.4 + (rCount - 1) * laneW;
        const colStep = 7.4;
        const colCount = Math.max(1, Math.min(5, Math.floor((alongS + 1.4) / colStep)));
        const startAlong = -((colCount - 1) * colStep) * 0.5;

        for (let r = 0; r < rCount; r++) {
          const acrossOff = -totAcross * 0.5 + 1.2 + r * rowPitch;
          for (let c = 0; c < colCount; c++) {
            if (rng() < 0.18) continue;
            const alongOff = startAlong + c * colStep;
            placeContainer(
              cMidU + (rowsAlongU ? alongOff : acrossOff),
              cMidV + (rowsAlongU ? acrossOff : alongOff),
              rowsAlongU ? 0 : Math.PI * 0.5
            );
          }
        }

        const pierOff = Math.max(2.0, alongS * 0.5 - 1.5);
        for (const endSign of [-1, 1]) {
          for (const sideS of [-1, 1]) {
            const pAlong = endSign * pierOff;
            const pAcross = sideS * Math.max(2.5, acrossS * 0.5 - 1.5);
            placePier(
              cMidU + (rowsAlongU ? pAlong : pAcross),
              cMidV + (rowsAlongU ? pAcross : pAlong),
              3.5
            );
          }
        }
      }
      cb.blockLayoutVariant = 'DUAL_WAREHOUSE';
      return true;
    }
  }

  if (variantRoll >= 0.34 && variantRoll < 0.68 && spanU >= 42 && spanV >= 32) {
    const flipU = rng() < 0.5 ? -1 : 1;
    const flipV = rng() < 0.5 ? -1 : 1;
    const hallU = round2(Math.min(78.0, Math.max(24.0, spanU * randRange(rng, 0.56, 0.64))));
    const hallV = round2(Math.min(54.0, Math.max(18.0, spanV * randRange(rng, 0.52, 0.6))));
    const siloU = round2(Math.min(38.0, Math.max(16.0, hallU * 0.58)));
    const siloV = round2(Math.min(38.0, Math.max(10.0, spanV - hallV - SEAM)));
    const seamIds = new Set<string>();

    const hall = placeBldg(
      flipU * (spanU * 0.5 - hallU * 0.5),
      flipV * (spanV * 0.5 - hallV * 0.5),
      hallU,
      hallV,
      randRange(rng, 42.0, 70.0)
    );
    if (hall) {
      seamIds.add(hall.id);

      if (siloV >= 8.0) {
        placeBldg(
          flipU * (spanU * 0.5 - siloU * 0.5),
          flipV * (spanV * 0.5 - hallV - SEAM - siloV * 0.5),
          siloU,
          siloV,
          randRange(rng, 56.0, 96.0),
          seamIds
        );
      }

      const openMinU = flipU < 0 ? -spanU * 0.5 + hallU + apronGap : -spanU * 0.5;
      const openMaxU = flipU < 0 ? spanU * 0.5 : spanU * 0.5 - hallU - apronGap;
      const openSpanU = openMaxU - openMinU;
      const openMidU = (openMinU + openMaxU) * 0.5;

      if (openSpanU >= 10) {
        const pierPitchU = 11.5;
        const pierPitchV = 11.5;
        const pCols = Math.max(2, Math.min(5, Math.floor((openSpanU - 2) / pierPitchU) + 1));
        const pRows = Math.max(2, Math.min(4, Math.floor((spanV - 2) / pierPitchV) + 1));
        const pStartU = openMidU - ((pCols - 1) * pierPitchU) * 0.5;
        const pStartV = -((pRows - 1) * pierPitchV) * 0.5;

        for (let pc = 0; pc < pCols; pc++) {
          for (let pr = 0; pr < pRows; pr++) {
            placePier(pStartU + pc * pierPitchU, pStartV + pr * pierPitchV, 3.6);
          }
        }

        for (let pc = 0; pc < pCols - 1; pc++) {
          for (let pr = 0; pr < pRows - 1; pr++) {
            if (rng() < 0.15) continue;
            placeContainer(
              pStartU + (pc + 0.5) * pierPitchU,
              pStartV + (pr + 0.5) * pierPitchV,
              rng() < 0.3 ? Math.PI * 0.5 : 0,
              0.8,
              2.8
            );
          }
        }
      }

      cb.blockLayoutVariant = 'CORNER_WAREHOUSE';
      return true;
    }
  }

  const splitAlongU = spanU >= spanV * 1.45;
  let yardMinU = -spanU * 0.5;
  let yardMaxU = spanU * 0.5;
  let yardMinV = -spanV * 0.5;
  let yardMaxV = spanV * 0.5;
  const sideSign = rng() < 0.5 ? -1 : 1;

  if (splitAlongU) {
    const whU = round2(Math.min(92, Math.max(28, spanU * randRange(rng, 0.56, 0.65))));
    const whV = round2(Math.min(spanV, 82));
    const whCenterU = sideSign < 0 ? -spanU * 0.5 + whU * 0.5 : spanU * 0.5 - whU * 0.5;
    if (!placeBldg(whCenterU, 0, whU, whV, randRange(rng, 48.0, 88.0))) return false;

    if (sideSign < 0) yardMinU = -spanU * 0.5 + whU + apronGap;
    else yardMaxU = spanU * 0.5 - whU - apronGap;

    if (yardMaxU - yardMinU >= 42) {
      const annexU = round2(randRange(rng, 14.0, 19.5));
      const annexV = round2(Math.min(spanV * 0.65, 26.0));
      const annexCenterU = sideSign < 0 ? spanU * 0.5 - annexU * 0.5 : -spanU * 0.5 + annexU * 0.5;
      if (placeBldg(annexCenterU, 0, annexU, annexV, randRange(rng, 4.8, 5.8))) {
        if (sideSign < 0) yardMaxU = spanU * 0.5 - annexU - apronGap;
        else yardMinU = -spanU * 0.5 + annexU + apronGap;
      }
    }
  } else {
    const whV = round2(Math.min(58, Math.max(22.0, spanV * randRange(rng, 0.56, 0.65))));
    const whU = round2(Math.min(spanU, 102));
    const whCenterV = sideSign < 0 ? -spanV * 0.5 + whV * 0.5 : spanV * 0.5 - whV * 0.5;
    if (!placeBldg(0, whCenterV, whU, whV, randRange(rng, 48.0, 88.0))) return false;

    if (sideSign < 0) yardMinV = -spanV * 0.5 + whV + apronGap;
    else yardMaxV = spanV * 0.5 - whV - apronGap;
  }

  const yardSpanU = yardMaxU - yardMinU;
  const yardSpanV = yardMaxV - yardMinV;
  const yardMidU = (yardMinU + yardMaxU) * 0.5;
  const yardMidV = (yardMinV + yardMaxV) * 0.5;

  if (yardSpanU >= 10 && yardSpanV >= 8) {
    const rowsAlongU = yardSpanU >= yardSpanV;
    const laneWidth = round2(randRange(rng, 3.7, 4.4));
    const contW = 6.0;
    const contD = 2.4;
    const rowPitch = contD + laneWidth;
    const colGap = round2(randRange(rng, 1.0, 1.8));
    const crossAisleEvery = 2;

    const alongSpan = rowsAlongU ? yardSpanU : yardSpanV;
    const acrossSpan = rowsAlongU ? yardSpanV : yardSpanU;
    const pierSize = 2.4;
    const reservePierStrip = acrossSpan >= 14.5;
    const pierBand = reservePierStrip ? pierSize + laneWidth : 0;
    const containerAcrossSpan = acrossSpan - pierBand;
    const containerAcrossCenter = reservePierStrip ? -pierBand * 0.5 : 0;

    const rowCount = Math.max(1, Math.min(4, Math.floor((containerAcrossSpan + laneWidth) / rowPitch)));
    const totalAcross = rowCount * contD + (rowCount - 1) * laneWidth;

    const colCenters: number[] = [];
    let cursor = -alongSpan * 0.5 + contW * 0.5 + 0.5;
    let idxInGroup = 0;
    while (cursor + contW * 0.5 <= alongSpan * 0.5 - 0.5 && colCenters.length < 7) {
      colCenters.push(cursor);
      idxInGroup++;
      const gap = idxInGroup >= crossAisleEvery ? Math.max(3.6, laneWidth) : colGap;
      if (idxInGroup >= crossAisleEvery) idxInGroup = 0;
      cursor += contW + gap;
    }

    for (let r = 0; r < rowCount; r++) {
      const acrossOffset = containerAcrossCenter - totalAcross * 0.5 + contD * 0.5 + r * rowPitch;
      for (const alongOffset of colCenters) {
        if (rng() < 0.16) continue;
        placeContainer(
          yardMidU + (rowsAlongU ? alongOffset : acrossOffset),
          yardMidV + (rowsAlongU ? acrossOffset : alongOffset),
          rowsAlongU ? 0 : Math.PI * 0.5
        );
      }
    }

    if (reservePierStrip) {
      const pierSpacing = 12.0;
      const pierCount = Math.max(2, Math.min(5, Math.floor((alongSpan - 2) / pierSpacing) + 1));
      const pierStart = -((pierCount - 1) * pierSpacing) * 0.5;
      const outerEdgeOffset = acrossSpan * 0.5 - pierSize * 0.5 - 0.3;
      for (let p = 0; p < pierCount; p++) {
        const alongPos = pierStart + p * pierSpacing;
        placePier(
          yardMidU + (rowsAlongU ? alongPos : outerEdgeOffset),
          yardMidV + (rowsAlongU ? outerEdgeOffset : alongPos),
          3.5
        );
      }
    }
  }

  if (localBuildings.length > 0) {
    cb.blockLayoutVariant = 'SINGLE_WAREHOUSE';
    return true;
  }
  return false;
}
