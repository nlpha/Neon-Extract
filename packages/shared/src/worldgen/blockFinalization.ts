import {
  insetConvexPolygon,
  isConvexPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import type {
  CityBlock,
  CorpTheme,
  MapArtery,
  MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { buildCompoundPerimeter, tryAnnexAdjacentStreetBlock } from './compounds.js';
import {
  polygonInradius,
  polygonMinEdgeLength,
  round2,
  subdivideBSP,
  type Rng,
  type SuperDraft,
} from './primitives.js';

/**
 * Stage 7: Subdivides STREET_PARENT drafts into fine organic STREET blocks, then finalizes
 * mega-COMPOUNDs (annexing adjacent street blocks into multi-block L-shaped mega-compounds!).
 */
export function finalizeCityBlocks(
  superDrafts: SuperDraft[],
  selectedCompounds: SuperDraft[],
  corpTheme: CorpTheme,
  arteries: readonly MapArtery[],
  rng: Rng,
  corpRng: Rng,
  blocks: MapColliderBlock[]
): CityBlock[] {
  const cityBlocks: CityBlock[] = [];
  let blockSeq = 1;

  // 1. Subdivide STREET_PARENT drafts first so compounds can annex adjacent street blocks into L-shapes
  const streetPolys: Vec2[][] = [];
  for (const parent of superDrafts) {
    if (parent.role !== 'STREET_PARENT') continue;
    const finePolys: Vec2[][] = [];
    subdivideBSP(
      parent.poly,
      rng,
      0,
      {
        minArea: 1200,
        minInradius: 11,
        maxTargetAreaMin: 2800,
        maxTargetAreaMax: 4400,
        maxTargetSpanMin: 68,
        maxTargetSpanMax: 88,
        minSplitExtent: 48,
        gapMin: 6.5,
        gapMax: 8.0,
        maxDepth: 4,
      },
      finePolys
    );

    for (const poly of finePolys) {
      const inset = insetConvexPolygon(poly, 0.6);
      if (
        inset.length >= 3 &&
        isConvexPolygon(inset) &&
        polygonArea(inset) >= 950 &&
        polygonInradius(inset) >= 10 &&
        polygonMinEdgeLength(inset) >= 10
      ) {
        streetPolys.push(inset.map((p) => ({ x: round2(p.x), z: round2(p.z) })));
      }
    }
  }

  // 2. Finalize mega-COMPOUNDs: let ~70% of compounds annex an adjacent street block into an L-shape
  const finalizedCompoundPolys: Vec2[][] = [];
  selectedCompounds.forEach((comp, idx) => {
    const id = `cmp_${String(blockSeq++).padStart(2, '0')}`;
    const allowBreach = idx === 0 || (selectedCompounds.length >= 4 && idx === 2);

    let compPoly = insetConvexPolygon(comp.poly, 2.0);
    if (compPoly.length < 3) compPoly = comp.poly;

    if (streetPolys.length > 6 && corpRng() < 0.72) {
      const allOthers = [
        ...streetPolys,
        ...finalizedCompoundPolys,
        ...selectedCompounds.slice(idx + 1).map((c) => c.poly),
      ];
      const annex = tryAnnexAdjacentStreetBlock(compPoly, streetPolys, allOthers, arteries);
      if (annex) {
        compPoly = annex.mergedPoly;
        streetPolys.splice(annex.annexedIndex, 1);
      }
    }

    const { walls, gates, compoundPoly, centroid, area } = buildCompoundPerimeter(
      id,
      compPoly,
      corpTheme,
      arteries,
      allowBreach,
      corpRng,
      true
    );
    blocks.push(...walls);
    finalizedCompoundPolys.push(compoundPoly);
    cityBlocks.push({
      id,
      archetype: 'COMPOUND',
      polygon: compoundPoly,
      centroid,
      area,
      corpTheme,
      gates,
    });
  });

  // 3. Emit remaining STREET blocks
  for (const rounded of streetPolys) {
    const c = polygonCentroid(rounded);
    cityBlocks.push({
      id: `str_${String(blockSeq++).padStart(2, '0')}`,
      archetype: 'STREET',
      polygon: rounded,
      centroid: { x: round2(c.x), z: round2(c.z) },
      area: round2(polygonArea(rounded)),
    });
  }

  return cityBlocks;
}
