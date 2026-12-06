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
import { buildCompoundPerimeter } from './compounds.js';
import {
  polygonInradius,
  polygonMinEdgeLength,
  round2,
  subdivideBSP,
  type Rng,
  type SuperDraft,
} from './primitives.js';

/**
 * Stage 7: Finalizes compound city blocks (with perimeter walls/gates) and subdivides remaining
 * street parents into fine organic STREET blocks.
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

  selectedCompounds.forEach((comp, idx) => {
    const id = `cmp_${String(blockSeq++).padStart(2, '0')}`;
    const allowBreach = idx === 0 || (selectedCompounds.length >= 4 && idx === 2);
    const { walls, gates } = buildCompoundPerimeter(
      id,
      comp.poly,
      corpTheme,
      arteries,
      allowBreach,
      corpRng
    );
    blocks.push(...walls);
    cityBlocks.push({
      id,
      archetype: 'COMPOUND',
      polygon: comp.poly,
      centroid: comp.centroid,
      area: comp.area,
      corpTheme,
      gates,
    });
  });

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
        gapMin: 7.5,
        gapMax: 9.5,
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
        const rounded = inset.map((p) => ({ x: round2(p.x), z: round2(p.z) }));
        const c = polygonCentroid(rounded);
        cityBlocks.push({
          id: `str_${String(blockSeq++).padStart(2, '0')}`,
          archetype: 'STREET',
          polygon: rounded,
          centroid: { x: round2(c.x), z: round2(c.z) },
          area: round2(polygonArea(rounded)),
        });
      }
    }
  }

  return cityBlocks;
}
