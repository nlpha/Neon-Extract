import {
  getPolygonAABB,
  insetConvexPolygon,
  isConvexPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import type {
  CityBlock,
  CivicPlaza,
  CompoundTier,
  CorpTheme,
  MapArtery,
  MapColliderBlock,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { buildCompoundPerimeter, tryAnnexAdjacentStreetBlock } from './compounds.js';
import { populateCivicPlazas, reserveCivicPlazas } from './plazas.js';
import {
  polygonInradius,
  round2,
  splitConvexPolygon,
  subdivideBSP,
  type Rng,
  type SuperDraft,
} from './primitives.js';

export interface FinalizeBlocksResult {
  cityBlocks: CityBlock[];
  plazas: CivicPlaza[];
}

/**
 * Stage 7: Subdivides STREET_PARENT drafts into fine organic STREET blocks, finalizes
 * mega-COMPOUNDs (annexing adjacent street blocks into multi-block L-shaped mega-compounds),
 * and reserves 1-2 open Civic Plazas near major artery hubs/intersections.
 */
export function finalizeCityBlocks(
  superDrafts: SuperDraft[],
  selectedCompounds: SuperDraft[],
  corpTheme: CorpTheme,
  arteries: readonly MapArtery[],
  focalPoints: readonly Vec2[],
  rng: Rng,
  corpRng: Rng,
  blocks: MapColliderBlock[]
): FinalizeBlocksResult {
  const cityBlocks: CityBlock[] = [];
  let blockSeq = 1;

  // 0. Rare 10% SUPER_MEGA ("mega-mega") for KUROGANE / VANGUARD:
  // Evaluate all valid 2-block merges (compound+compound or compound+large super-block),
  // pick the LARGEST resulting fortress, and only promote to SUPER_MEGA if area >= 22,000 m²!
  const rollRareUpgrade = corpRng() < 0.1;
  const superMegaMergedPolys = new Map<number, Vec2[]>();
  const absorbedCompoundIndices = new Set<number>();

  if (corpTheme !== 'AEGIS' && rollRareUpgrade && selectedCompounds.length >= 3) {
    const compPolys = selectedCompounds.map((d) => {
      const inset = insetConvexPolygon(d.poly, 2.0);
      return inset.length >= 3 ? inset : d.poly;
    });
    const mergeableParents = superDrafts.filter(
      (d) => d.role === 'STREET_PARENT' && d.area >= 5500 && d.inradius >= 20
    );
    const parentPolys = mergeableParents.map((d) => {
      const inset = insetConvexPolygon(d.poly, 2.0);
      return inset.length >= 3 ? inset : d.poly;
    });

    let bestMerge: {
      compIdx: number;
      mergedPoly: Vec2[];
      area: number;
      absorbedCompIdx?: number;
      absorbedDraft?: SuperDraft;
    } | null = null;

    // Candidate A: merge TWO adjacent mega-COMPOUNDs directly
    for (let i = 0; i < selectedCompounds.length; i++) {
      const candidates: Vec2[][] = [];
      const candIndices: number[] = [];
      for (let j = i + 1; j < selectedCompounds.length; j++) {
        candidates.push(compPolys[j]);
        candIndices.push(j);
      }
      if (candidates.length === 0) continue;
      const otherPolys = superDrafts
        .filter((d) => d !== selectedCompounds[i] && !selectedCompounds.includes(d))
        .map((d) => d.poly);
      const allOthers = [...candidates, ...otherPolys];
      const merge = tryAnnexAdjacentStreetBlock(compPolys[i], candidates, allOthers, arteries);
      if (merge) {
        const area = polygonArea(merge.mergedPoly);
        if (area >= 22000 && (!bestMerge || area > bestMerge.area)) {
          bestMerge = {
            compIdx: i,
            mergedPoly: merge.mergedPoly,
            area,
            absorbedCompIdx: candIndices[merge.annexedIndex],
          };
        }
      }
    }

    // Candidate B: merge a compound with a large adjacent STREET_PARENT super-block
    for (let idx = 0; idx < selectedCompounds.length; idx++) {
      const comp = selectedCompounds[idx];
      const otherNonMergeablePolys = superDrafts
        .filter((d) => d !== comp && !mergeableParents.includes(d))
        .map((d) => d.poly);
      const allOthers = [...parentPolys, ...otherNonMergeablePolys];
      const merge = tryAnnexAdjacentStreetBlock(compPolys[idx], parentPolys, allOthers, arteries);
      if (merge) {
        const area = polygonArea(merge.mergedPoly);
        if (area >= 22000 && (!bestMerge || area > bestMerge.area)) {
          bestMerge = {
            compIdx: idx,
            mergedPoly: merge.mergedPoly,
            area,
            absorbedDraft: mergeableParents[merge.annexedIndex],
          };
        }
      }
    }

    if (bestMerge) {
      if (bestMerge.absorbedCompIdx !== undefined) {
        absorbedCompoundIndices.add(bestMerge.absorbedCompIdx);
      }
      if (bestMerge.absorbedDraft) {
        bestMerge.absorbedDraft.role = 'COMPOUND';
      }
      superMegaMergedPolys.set(bestMerge.compIdx, bestMerge.mergedPoly);
    }
  }

  // 1. Subdivide remaining STREET_PARENT drafts so standard mega-compounds can annex adjacent street blocks
  const streetPolys: Vec2[][] = [];
  for (const parent of superDrafts) {
    if (parent.role !== 'STREET_PARENT') continue;
    const finePolys: Vec2[][] = [];
    subdivideBSP(
      parent.poly,
      rng,
      0,
      {
        minArea: 750,
        minInradius: 8.5,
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
        polygonArea(inset) >= 650 &&
        polygonInradius(inset) >= 8.0
      ) {
        streetPolys.push(inset.map((p) => ({ x: round2(p.x), z: round2(p.z) })));
      }
    }
  }

  // 2. Finalize COMPOUNDs with corp-specific tiers:
  // - AEGIS: normally compact STANDARD compounds (oversized parcels split cleanly so the extra half
  //   returns to STREET fabric), with a rare ~10% chance for 1 MEGA compound (full super-block + annex).
  // - KUROGANE / VANGUARD: MEGA compounds (~65% L-annex), with a rare ~10% chance for 1 SUPER_MEGA
  //   ("mega-mega") fortress formed by merging TWO full mega super-blocks together!
  const finalizedCompoundPolys: Vec2[][] = [];

  selectedCompounds.forEach((comp, idx) => {
    if (absorbedCompoundIndices.has(idx)) return;
    const id = `cmp_${String(blockSeq++).padStart(2, '0')}`;
    const allowBreach = idx === 0 || (selectedCompounds.length >= 4 && idx === 2);

    let compPoly = superMegaMergedPolys.get(idx) ?? insetConvexPolygon(comp.poly, 2.0);
    if (compPoly.length < 3) compPoly = comp.poly;

    let compoundTier: CompoundTier;
    const isRareAegis = corpTheme === 'AEGIS' && idx === 0 && rollRareUpgrade;

    if (superMegaMergedPolys.has(idx)) {
      // Clean single merge of 2 convex mega-blocks (no 3rd-block annex that could trap an internal road slit)
      compoundTier = 'SUPER_MEGA';
    } else if (corpTheme === 'AEGIS' && !isRareAegis) {
      compoundTier = 'STANDARD';
      // Trim oversized Aegis parcels down to local-facility scale (~4000-6800 m2), returning remainder to streets
      if (comp.area > 7400 && isConvexPolygon(comp.poly)) {
        const aabb = getPolygonAABB(comp.poly);
        const splitX = aabb.maxX - aabb.minX >= aabb.maxZ - aabb.minZ;
        const nx = splitX ? 1 : 0;
        const nz = splitX ? 0 : 1;
        const [halfA, halfB] = splitConvexPolygon(comp.poly, comp.centroid, nx, nz, 7.0);
        const aOk = halfA.length >= 3 && polygonArea(halfA) >= 2800 && polygonInradius(halfA) >= 16;
        const bOk = halfB.length >= 3 && polygonArea(halfB) >= 1200 && polygonInradius(halfB) >= 10;
        if (aOk && bOk) {
          const insetA = insetConvexPolygon(halfA, 1.6);
          const insetB = insetConvexPolygon(halfB, 0.6);
          if (insetA.length >= 3 && insetB.length >= 3 && isConvexPolygon(insetB)) {
            compPoly = insetA;
            streetPolys.push(insetB.map((p) => ({ x: round2(p.x), z: round2(p.z) })));
          }
        }
      }
    } else if (isRareAegis) {
      // Rare 10% AEGIS MEGA compound
      compoundTier = 'MEGA';
      if (streetPolys.length > 6) {
        const allOthers = [
          ...streetPolys,
          ...finalizedCompoundPolys,
          ...selectedCompounds
            .filter((_, k) => k > idx && !absorbedCompoundIndices.has(k))
            .map((c) => c.poly),
        ];
        const annex = tryAnnexAdjacentStreetBlock(compPoly, streetPolys, allOthers, arteries);
        if (annex) {
          compPoly = annex.mergedPoly;
          streetPolys.splice(annex.annexedIndex, 1);
        }
      }
    } else {
      // KUROGANE / VANGUARD: standard MEGA compound (~65% single street-block L-annex)
      compoundTier = 'MEGA';
      if (streetPolys.length > 6 && corpRng() < 0.65) {
        const allOthers = [
          ...streetPolys,
          ...finalizedCompoundPolys,
          ...selectedCompounds
            .filter((_, k) => k > idx && !absorbedCompoundIndices.has(k))
            .map((c) => c.poly),
        ];
        const annex = tryAnnexAdjacentStreetBlock(compPoly, streetPolys, allOthers, arteries);
        if (annex) {
          compPoly = annex.mergedPoly;
          streetPolys.splice(annex.annexedIndex, 1);
        }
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
      compoundTier,
      gates,
    });
  });

  // 3. Reserve 1-2 Open Civic Plazas from remaining street blocks & populate lightly with gray-box cover
  const plazas = reserveCivicPlazas(streetPolys, focalPoints, rng);
  populateCivicPlazas(plazas, rng, blocks);

  // 4. Emit remaining STREET blocks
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

  return { cityBlocks, plazas };
}
