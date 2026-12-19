import type { CityBlock, MapColliderBlock, TowerBlockVariant } from '../../mapSchema.js';
import type { Vec2 } from '../../mapSchema.js';
import { pick, randRange, round2, type Rng } from '../primitives.js';
import {
  ALLEY_UTILITY_TEMPLATES,
  BlockPlacer,
  CONNECTOR_COVER_TEMPLATES,
  placeBuildingConnectorCover,
  type InscribedRect,
  type PlacedEntry,
} from './placement.js';

const SEAM = 0.12;

export function tryPopulateTowerBlock(
  cb: CityBlock,
  innerPoly: readonly Vec2[],
  rect: InscribedRect,
  rng: Rng,
  placed: readonly PlacedEntry[],
  commitBlock: (block: MapColliderBlock) => void
): boolean {
  const { frame: subFrame, spanU, spanV } = rect;
  if (spanU < 22 || spanV < 16) return false;

  const bayCount = spanU >= 210 ? 3 : spanU >= 128 ? 2 : 1;
  const bayGap = bayCount > 1 ? round2(randRange(rng, 4.6, 5.6)) : 0;
  const bayU = round2((spanU - bayGap * (bayCount - 1)) / bayCount);
  if (bayU < 22) return false;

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

  const localBuildings: MapColliderBlock[] = [];
  let bldgSeq = 1;
  let coverSeq = 1;
  let primaryVariant: TowerBlockVariant | undefined;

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

  const requestedVariant = cb.blockLayoutVariant;

  for (let b = 0; b < bayCount; b++) {
    const bayCenterU = -spanU * 0.5 + bayU * 0.5 + b * (bayU + bayGap);
    const rawRoll = rng();
    const roll =
      requestedVariant === 'CENTER_TOWER'
        ? 0.1
        : requestedVariant === 'TWIN_TOWERS'
          ? 0.3
          : requestedVariant === 'PARALLEL_TOWERS' || requestedVariant === 'TOWER_GRID'
            ? 0.9
            : requestedVariant === 'STEPPED_TOWER'
              ? 0.55
              : rawRoll;

    if (roll < 0.2 && bayU >= 32 && spanV >= 20) {
      const effU = round2(Math.min(bayU, 106));
      const effV = round2(Math.min(spanV, 76));
      const coreU = round2(Math.max(18.0, Math.min(52.0, effU * randRange(rng, 0.46, 0.54))));
      const sideSpace = round2((effU - coreU - SEAM * 2) * 0.5);
      if (sideSpace >= 7.0) {
        const seamIds = new Set<string>();
        const core = placeBldg(bayCenterU, 0, coreU, effV, randRange(rng, 96.0, 144.0));
        if (core) {
          seamIds.add(core.id);
          if (!primaryVariant) primaryVariant = 'CENTER_TOWER';

          const flipStep = rng() < 0.5 ? 1 : -1;
          const leftH = flipStep > 0 ? randRange(rng, 28.0, 44.0) : randRange(rng, 56.0, 88.0);
          const rightH = flipStep > 0 ? randRange(rng, 56.0, 88.0) : randRange(rng, 28.0, 44.0);
          const wingV = round2(effV * randRange(rng, 0.94, 1.0));

          const leftWing = placeBldg(bayCenterU - coreU * 0.5 - SEAM - sideSpace * 0.5, 0, sideSpace, wingV, leftH, seamIds);
          if (leftWing) seamIds.add(leftWing.id);
          const rightWing = placeBldg(bayCenterU + coreU * 0.5 + SEAM + sideSpace * 0.5, 0, sideSpace, wingV, rightH, seamIds);
          if (rightWing) seamIds.add(rightWing.id);
          continue;
        }
      }
    }

    if (roll >= 0.2 && roll < 0.4 && bayU >= 36 && spanV >= 24) {
      const effU = round2(Math.min(bayU, 108));
      const effV = round2(Math.min(spanV, 78));
      const slitU = round2(randRange(rng, 4.4, 5.4));
      const halfU = round2((effU - slitU) * 0.5);
      const towerV = round2(effV * randRange(rng, 0.58, 0.66));
      const podV = round2(effV - towerV - SEAM);
      if (halfU >= 15.0 && towerV >= 14.0 && podV >= 8.0) {
        const leftU = bayCenterU - slitU * 0.5 - halfU * 0.5;
        const rightU = bayCenterU + slitU * 0.5 + halfU * 0.5;
        let placedAny = false;

        const leftSeam = new Set<string>();
        const leftTower = placeBldg(leftU, -effV * 0.5 + towerV * 0.5, halfU, towerV, randRange(rng, 92.0, 140.0));
        if (leftTower) {
          leftSeam.add(leftTower.id);
          placedAny = true;
          placeBldg(leftU, effV * 0.5 - podV * 0.5, halfU, podV, randRange(rng, 26.0, 42.0), leftSeam);
        }

        const rightSeam = new Set<string>();
        const rightTower = placeBldg(rightU, effV * 0.5 - towerV * 0.5, halfU, towerV, randRange(rng, 76.0, 124.0));
        if (rightTower) {
          rightSeam.add(rightTower.id);
          placedAny = true;
          placeBldg(rightU, -effV * 0.5 + podV * 0.5, halfU, podV, randRange(rng, 26.0, 42.0), rightSeam);
        }

        if (placedAny) {
          if (!primaryVariant) primaryVariant = 'TWIN_TOWERS';
          continue;
        }
      }
    }

    if (roll >= 0.82 && spanV >= 34.0) {
      const slitW = round2(randRange(rng, 4.4, Math.min(5.6, spanV - 26.0)));
      const slabAV = round2((spanV - slitW) * randRange(rng, 0.46, 0.54));
      const slabBV = round2(spanV - slitW - slabAV);
      if (slabAV >= 14.0 && slabBV >= 14.0) {
        const effU = Math.min(bayU, 108);
        const stagger = bayU > 34 ? randRange(rng, -2.2, 2.2) : 0;
        const slabA = placeBldg(bayCenterU + stagger * 0.5, -spanV * 0.5 + slabAV * 0.5, effU - Math.abs(stagger), slabAV, randRange(rng, 76.0, 136.0));
        const slabB = placeBldg(bayCenterU - stagger * 0.5, spanV * 0.5 - slabBV * 0.5, effU - Math.abs(stagger), slabBV, randRange(rng, 68.0, 128.0));

        if (slabA && slabB && slitW >= 4.2) {
          const slitCenterV = -spanV * 0.5 + slabAV + slitW * 0.5;
          const tmpl = pick(ALLEY_UTILITY_TEMPLATES, rng);
          const sideSign = rng() < 0.5 ? -1 : 1;
          const coverV = slitCenterV + sideSign * (slitW * 0.5 - tmpl.depth * 0.5 - 0.35);
          const cov = placer.place(
            subFrame,
            bayCenterU + randRange(rng, -effU * 0.25, effU * 0.25),
            coverV,
            tmpl.width,
            tmpl.depth,
            0,
            { id: `${cb.id}_cov_slit_${coverSeq}`, meshId: tmpl.meshId, visualHeight: tmpl.visualHeight, coverType: tmpl.coverType },
            { wallClearance: 0.2, coverClearance: 1.8, coverToWallClearance: 0.2 }
          );
          if (cov) coverSeq++;
        }
        if ((slabA || slabB) && !primaryVariant) primaryVariant = 'PARALLEL_TOWERS';
        continue;
      }
    }

    if (roll >= 0.6 && bayU >= 42 && spanV >= 26) {
      const alley = round2(randRange(rng, 4.4, 5.2));
      const cols = bayU >= 44 ? 2 : 1;
      const rows = spanV >= 74 ? 2 : 1;
      if (cols * rows >= 2) {
        const cellU = round2((Math.min(bayU, 108) - alley * (cols - 1)) / cols);
        const cellV = round2((Math.min(spanV, 78) - alley * (rows - 1)) / rows);
        if (cellU >= 18.5 && cellV >= 18.5) {
          const totalU = cols * cellU + (cols - 1) * alley;
          const totalV = rows * cellV + (rows - 1) * alley;
          let placedInCluster = 0;
          for (let ci = 0; ci < cols; ci++) {
            for (let ri = 0; ri < rows; ri++) {
              const bw = round2(Math.min(cellU, cellV * 1.85) * randRange(rng, 0.96, 1.0));
              const bd = round2(Math.min(cellV, cellU * 1.85) * randRange(rng, 0.96, 1.0));
              const cu = bayCenterU - totalU * 0.5 + cellU * 0.5 + ci * (cellU + alley);
              const cv = -totalV * 0.5 + cellV * 0.5 + ri * (cellV + alley);
              const h = ci === 0 && ri === 0 ? randRange(rng, 88.0, 140.0) : randRange(rng, 56.0, 108.0);
              if (placeBldg(cu, cv, bw, bd, h)) placedInCluster++;
            }
          }
          if (placedInCluster > 0) {
            if (!primaryVariant) primaryVariant = 'TOWER_GRID';
            continue;
          }
        }
      }
    }

    const effU = round2(Math.min(bayU, 108));
    const effV = round2(Math.min(spanV, 78));
    const towerU = round2(Math.max(18.0, Math.min(effU - 8.5, effU * randRange(rng, 0.58, 0.68))));
    const towerV = round2(Math.max(16.0, Math.min(effV - 8.5, effV * randRange(rng, 0.58, 0.68))));
    const podiumAV = round2(effV - towerV - SEAM);
    const shoulderU = round2(effU - towerU - SEAM);
    if (podiumAV < 7.0 || shoulderU < 7.0) continue;

    const flipU = rng() < 0.5 ? 1 : -1;
    const flipV = rng() < 0.5 ? 1 : -1;
    const seamIds = new Set<string>();

    const towerCenterU = bayCenterU + flipU * (effU * 0.5 - towerU * 0.5);
    const towerCenterV = flipV * (effV * 0.5 - towerV * 0.5);
    const tower = placeBldg(towerCenterU, towerCenterV, towerU, towerV, randRange(rng, 88.0, 144.0));
    if (!tower) continue;
    seamIds.add(tower.id);
    if (!primaryVariant) primaryVariant = 'STEPPED_TOWER';

    const podiumH = randRange(rng, 26.0, 42.0);
    const podiumA = placeBldg(bayCenterU, -flipV * (effV * 0.5 - podiumAV * 0.5), effU, podiumAV, podiumH, seamIds);
    if (podiumA) seamIds.add(podiumA.id);

    const shoulderH = rng() < 0.72 ? randRange(rng, 48.0, 88.0) : podiumH;
    const shoulder = placeBldg(bayCenterU - flipU * (effU * 0.5 - shoulderU * 0.5), towerCenterV, shoulderU, towerV, shoulderH, seamIds);
    if (shoulder) seamIds.add(shoulder.id);
  }

  if (localBuildings.length === 0) return false;
  cb.blockLayoutVariant = primaryVariant ?? 'STEPPED_TOWER';

  placeBuildingConnectorCover(
    cb.id,
    localBuildings,
    innerPoly,
    true,
    0,
    undefined,
    CONNECTOR_COVER_TEMPLATES,
    2,
    rng,
    placed,
    commitBlock
  );
  return true;
}
