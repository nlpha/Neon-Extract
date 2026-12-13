import type { CityBlock, MapColliderBlock, Vec2 } from '../../mapSchema.js';
import { pick, randRange, round2, type Rng } from '../primitives.js';
import {
  BlockPlacer,
  SERVICE_TRENCH_UTILITY_TEMPLATES,
  type InscribedRect,
  type LocalFrame,
  type PlacedEntry,
} from './placement.js';

const SEAM = 0.12;

/** Places a single row of wall-hugging utility cover along a service trench axis. */
function placeTrenchUtilityCover(
  placer: BlockPlacer,
  subFrame: LocalFrame,
  opts: {
    axis: 'U' | 'V';
    positions: readonly number[];
    trenchCenter: number;
    trenchWidth: number;
    sideSignStart?: number;
    rng: Rng;
    nextCovId: () => string;
  }
): void {
  const { axis, positions, trenchCenter, trenchWidth, rng, nextCovId } = opts;
  const startSign = opts.sideSignStart ?? 1;
  for (let i = 0; i < positions.length; i++) {
    const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
    if (trenchWidth - tmpl.depth - 0.3 < 2.2) continue;
    const wallSide = (i % 2 === 0 ? 1 : -1) * startSign;
    const hugOffset = wallSide * (trenchWidth * 0.5 - tmpl.depth * 0.5 - 0.3);
    const lu = axis === 'U' ? positions[i] : trenchCenter + hugOffset;
    const lv = axis === 'U' ? trenchCenter + hugOffset : positions[i];
    const rotOffset = axis === 'U' ? 0 : Math.PI * 0.5;
    placer.place(
      subFrame,
      lu,
      lv,
      tmpl.width,
      tmpl.depth,
      rotOffset,
      {
        id: nextCovId(),
        meshId: tmpl.meshId,
        visualHeight: tmpl.visualHeight,
        coverType: tmpl.coverType,
      },
      { wallClearance: 0.25, coverClearance: 1.8, coverToWallClearance: 0.25 }
    );
  }
}

export function tryPopulateServiceTrench(
  cb: CityBlock,
  innerPoly: readonly Vec2[],
  rect: InscribedRect,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): boolean {
  const { frame: subFrame, spanU, spanV } = rect;
  if (spanU < 20 || spanV < 15.5) return false;

  const placer = new BlockPlacer({
    poly: innerPoly,
    isConvex: true,
    edgeMargin: 0,
    gateClearance: 0,
    placed,
    wallClearance: 2.6,
    coverClearance: 1.4,
    minDim: 0.8,
    commitBlock,
  });

  const trenchW = round2(randRange(rng, 3.8, 4.5));
  let bldgSeq = 1;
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

  const nextCovId = (): string => `${cb.id}_cov_${coverSeq++}`;

  const rawVariantRoll = rng();
  const variantRoll =
    cb.blockLayoutVariant === 'CROSS_TRENCH'
      ? 0.15
      : cb.blockLayoutVariant === 'Z_BAFFLE'
        ? 0.5
        : cb.blockLayoutVariant === 'LINEAR_TRENCH'
          ? 0.85
          : rawVariantRoll;

  if (variantRoll < 0.34 && spanU >= 40 && spanV >= 32) {
    const quadU = round2((spanU - trenchW) * 0.5);
    const quadV = round2((spanV - trenchW) * 0.5);
    if (quadU >= 17.5 && quadV >= 13.5) {
      const quadSpecs: Array<[number, number]> = [
        [-spanU * 0.5 + quadU * 0.5, -spanV * 0.5 + quadV * 0.5],
        [spanU * 0.5 - quadU * 0.5, -spanV * 0.5 + quadV * 0.5],
        [-spanU * 0.5 + quadU * 0.5, spanV * 0.5 - quadV * 0.5],
        [spanU * 0.5 - quadU * 0.5, spanV * 0.5 - quadV * 0.5],
      ];
      for (let q = 0; q < quadSpecs.length; q++) {
        const [qu, qv] = quadSpecs[q];
        const subCols = quadU >= 62 ? 2 : 1;
        const subGap = subCols > 1 ? trenchW : 0;
        const bw = round2((quadU - subGap * (subCols - 1)) / subCols);
        for (let sc = 0; sc < subCols; sc++) {
          const cx = qu - quadU * 0.5 + bw * 0.5 + sc * (bw + subGap);
          const h = (q + sc) % 2 === 0 ? randRange(rng, 56.0, 92.0) : randRange(rng, 40.0, 66.0);
          placeBldg(cx, qv, bw, quadV, h);
        }
      }

      if (localBuildings.length >= 2) {
        placeTrenchUtilityCover(placer, subFrame, {
          axis: 'U',
          positions: [-spanU * 0.28, spanU * 0.28],
          trenchCenter: 0,
          trenchWidth: trenchW,
          sideSignStart: -1,
          rng,
          nextCovId,
        });
        placeTrenchUtilityCover(placer, subFrame, {
          axis: 'V',
          positions: [-spanV * 0.28, spanV * 0.28],
          trenchCenter: 0,
          trenchWidth: trenchW,
          sideSignStart: 1,
          rng,
          nextCovId,
        });
        cb.blockLayoutVariant = 'CROSS_TRENCH';
        return true;
      }
    }
  }

  if (variantRoll >= 0.34 && variantRoll < 0.68 && spanU >= 38 && spanV >= 26) {
    const midU = round2(Math.max(10.5, Math.min(34.0, spanU * randRange(rng, 0.28, 0.34))));
    const sideU = round2((spanU - midU - trenchW * 2) * 0.5);
    const halfV = round2((spanV - trenchW) * 0.5);
    if (sideU >= 10.0 && halfV >= 10.5) {
      const flip = rng() < 0.5 ? 1 : -1;
      const armW = round2(midU + trenchW - SEAM);

      const leftSeam = new Set<string>();
      const westStem = placeBldg(-spanU * 0.5 + sideU * 0.5, 0, sideU, spanV, randRange(rng, 56.0, 92.0));
      if (westStem) {
        leftSeam.add(westStem.id);
        placeBldg(
          round2((-trenchW + SEAM) * 0.5),
          round2(flip * (spanV * 0.5 - halfV * 0.5)),
          armW,
          halfV,
          randRange(rng, 40.0, 68.0),
          leftSeam
        );
      }

      const rightSeam = new Set<string>();
      const eastStem = placeBldg(spanU * 0.5 - sideU * 0.5, 0, sideU, spanV, randRange(rng, 60.0, 96.0));
      if (eastStem) {
        rightSeam.add(eastStem.id);
        placeBldg(
          round2((trenchW - SEAM) * 0.5),
          round2(-flip * (spanV * 0.5 - halfV * 0.5)),
          armW,
          halfV,
          randRange(rng, 44.0, 72.0),
          rightSeam
        );
      }

      if (localBuildings.length >= 2) {
        const entrySpecs: Array<[number, number]> = [
          [-(midU * 0.5 + trenchW * 0.5), -flip * spanV * 0.26],
          [midU * 0.5 + trenchW * 0.5, flip * spanV * 0.26],
        ];
        for (let i = 0; i < entrySpecs.length; i++) {
          const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
          if (trenchW - tmpl.depth - 0.3 < 2.2) continue;
          const hugU = (i === 0 ? -1 : 1) * (trenchW * 0.5 - tmpl.depth * 0.5 - 0.3);
          placer.place(
            subFrame,
            entrySpecs[i][0] + hugU,
            entrySpecs[i][1],
            tmpl.width,
            tmpl.depth,
            Math.PI * 0.5,
            { id: nextCovId(), meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
            { wallClearance: 0.2, coverClearance: 2.0, coverToWallClearance: 0.2 }
          );
        }
        cb.blockLayoutVariant = 'Z_BAFFLE';
        return true;
      }
    }
  }

  const dualTrench = spanV >= 76.0;
  const slabBands: Array<{ vCenter: number; vDepth: number }> = [];
  const trenchCentersV: number[] = [];

  if (dualTrench) {
    const bandV = round2((spanV - trenchW * 2) / 3);
    if (bandV < 9.5) return false;
    slabBands.push(
      { vCenter: -spanV * 0.5 + bandV * 0.5, vDepth: bandV },
      { vCenter: 0, vDepth: bandV },
      { vCenter: spanV * 0.5 - bandV * 0.5, vDepth: bandV }
    );
    trenchCentersV.push(-spanV * 0.5 + bandV + trenchW * 0.5, spanV * 0.5 - bandV - trenchW * 0.5);
  } else {
    const sideV = round2((spanV - trenchW) * 0.5);
    if (sideV < 6.5) return false;
    slabBands.push(
      { vCenter: -spanV * 0.5 + sideV * 0.5, vDepth: sideV },
      { vCenter: spanV * 0.5 - sideV * 0.5, vDepth: sideV }
    );
    trenchCentersV.push(0);
  }

  for (let bandIdx = 0; bandIdx < slabBands.length; bandIdx++) {
    const band = slabBands[bandIdx];
    const macroBays = spanU >= 175 ? 3 : spanU >= 115 ? 2 : 1;
    const macroGap = macroBays > 1 ? trenchW : 0;
    const baySpanU = round2((spanU - macroGap * (macroBays - 1)) / macroBays);

    for (let mb = 0; mb < macroBays; mb++) {
      const bayStartU = -spanU * 0.5 + mb * (baySpanU + macroGap);
      const modCount = baySpanU >= 84 ? 3 : baySpanU >= 46 ? 2 : 1;
      const modU = round2((baySpanU - SEAM * (modCount - 1)) / modCount);
      if (modU < 14.0) continue;

      const baySeamIds = new Set<string>();
      for (let m = 0; m < modCount; m++) {
        const uCenter = bayStartU + modU * 0.5 + m * (modU + SEAM);
        const h = m % 2 === bandIdx % 2 ? randRange(rng, 56.0, 96.0) : randRange(rng, 40.0, 64.0);
        const slab = placeBldg(uCenter, band.vCenter, modU, band.vDepth, h, baySeamIds.size > 0 ? baySeamIds : undefined);
        if (slab) baySeamIds.add(slab.id);
      }
    }
  }

  if (localBuildings.length === 0) return false;

  for (const trenchV of trenchCentersV) {
    const stepU = 11.5;
    const count = Math.max(1, Math.min(8, Math.floor((spanU - 4) / stepU)));
    const startU = -((count - 1) * stepU) * 0.5;
    for (let i = 0; i < count; i++) {
      if (rng() < 0.2) continue;
      const tmpl = pick(SERVICE_TRENCH_UTILITY_TEMPLATES, rng);
      const sideSign = i % 2 === 0 ? -1 : 1;
      const wallHugOffset = trenchW * 0.5 - tmpl.depth * 0.5 - 0.3;
      if (trenchW - tmpl.depth - 0.3 < 2.2) continue;

      const uPos = startU + i * stepU + randRange(rng, -1.6, 1.6);
      placer.place(
        subFrame,
        uPos,
        trenchV + sideSign * wallHugOffset,
        tmpl.width,
        tmpl.depth,
        0,
        { id: nextCovId(), meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
        { wallClearance: 0.2, coverClearance: 2.0, coverToWallClearance: 0.2 }
      );
    }
  }

  cb.blockLayoutVariant = 'LINEAR_TRENCH';
  return true;
}
