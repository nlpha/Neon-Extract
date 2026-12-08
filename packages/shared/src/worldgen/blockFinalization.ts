import {
  distancePointToSegment,
  getPolygonAABB,
  insetConvexPolygon,
  isConvexPolygon,
  polygonArea,
  polygonCentroid,
} from '../geometry.js';
import type {
  BoulevardCorridor,
  CityBlock,
  CivicPlaza,
  CompoundTier,
  CorpTheme,
  LocalRoadKind,
  LocalRoadSegment,
  MapArtery,
  MapColliderBlock,
  NeighborhoodKind,
} from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { buildCompoundPerimeter, tryAnnexAdjacentStreetBlock } from './compounds.js';
import { populateCivicPlazas, reserveCivicPlazas } from './plazas.js';
import {
  polygonInradius,
  randRange,
  round2,
  splitConvexPolygon,
  subdivideCityGrid,
  type CityGridConfig,
  type Rng,
  type StreetCutSegment,
  type SuperDraft,
} from './primitives.js';

const NEIGHBORHOOD_GRID: Record<NeighborhoodKind, Omit<CityGridConfig, 'gridAngle'>> = {
  // Central / Wan Chai commercial core: broad Hong Kong podium-skyscraper lots + 6.0m canyon streets
  CANYON_CORE: {
    blockPitchMin: 74,
    blockPitchMax: 98,
    streetGap: 6.0,
    minArea: 2100,
    minInradius: 15.0,
    tJunctionOffsetChance: 0.0,
  },
  // Mong Kok / Quarry Bay composite tenements & housing estates: 58-78m urban blocks + 5.0m hawker lanes
  SPRAWL_MAZE: {
    blockPitchMin: 58,
    blockPitchMax: 78,
    streetGap: 5.0,
    minArea: 1550,
    minInradius: 12.8,
    tJunctionOffsetChance: 0.35,
  },
  // Kwun Tong / Kwai Chung industrial district: massive flatted-factory lots + 7.6m lorry streets
  CARGO_FRINGE: {
    blockPitchMin: 78,
    blockPitchMax: 106,
    streetGap: 7.6,
    minArea: 2400,
    minInradius: 16.0,
    tJunctionOffsetChance: 0.0,
  },
};

function assignSectorNeighborhoods(
  streetParents: readonly SuperDraft[],
  arteries: readonly MapArtery[],
  rng: Rng
): Map<number, NeighborhoodKind> {
  const result = new Map<number, NeighborhoodKind>();
  if (streetParents.length === 0) return result;

  const coreX = randRange(rng, -150, 150);
  const coreZ = randRange(rng, -150, 100);
  const coreRadius = randRange(rng, 215, 260);
  const rail = arteries.find((a) => a.kind === 'FREIGHT_RAIL') ?? null;

  const distToRail = (p: Vec2): number => {
    if (!rail || rail.points.length < 2) return Infinity;
    let best = Infinity;
    for (let i = 0; i < rail.points.length - 1; i++) {
      const d = distancePointToSegment(
        p.x,
        p.z,
        rail.points[i].x,
        rail.points[i].z,
        rail.points[i + 1].x,
        rail.points[i + 1].z
      );
      if (d < best) best = d;
    }
    return best;
  };

  let canyonCount = 0;
  let sprawlCount = 0;
  let cargoCount = 0;

  for (const parent of streetParents) {
    const distCore = Math.hypot(parent.centroid.x - coreX, parent.centroid.z - coreZ);
    if (distCore <= coreRadius) {
      result.set(parent.idx, 'CANYON_CORE');
      canyonCount++;
    } else if (distToRail(parent.centroid) < 135) {
      result.set(parent.idx, 'CARGO_FRINGE');
      cargoCount++;
    } else {
      const kind: NeighborhoodKind = rng() < 0.58 ? 'SPRAWL_MAZE' : 'CARGO_FRINGE';
      result.set(parent.idx, kind);
      if (kind === 'SPRAWL_MAZE') sprawlCount++;
      else cargoCount++;
    }
  }

  // Guarantee at least 1 CANYON_CORE and 1 SPRAWL_MAZE when enough sectors exist
  if (canyonCount === 0) {
    const nearestCore = [...streetParents].sort(
      (a, b) =>
        Math.hypot(a.centroid.x - coreX, a.centroid.z - coreZ) -
        Math.hypot(b.centroid.x - coreX, b.centroid.z - coreZ)
    )[0];
    result.set(nearestCore.idx, 'CANYON_CORE');
    canyonCount++;
  }
  if (sprawlCount === 0 && streetParents.length >= 2) {
    const outerCand = [...streetParents]
      .filter((p) => result.get(p.idx) !== 'CANYON_CORE')
      .sort((a, b) => b.centroid.z - a.centroid.z)[0];
    if (outerCand) {
      result.set(outerCand.idx, 'SPRAWL_MAZE');
      sprawlCount++;
    }
  }
  if (cargoCount === 0 && streetParents.length >= 3) {
    const fringeCand = [...streetParents]
      .filter((p) => result.get(p.idx) !== 'CANYON_CORE')
      .sort((a, b) => distToRail(a.centroid) - distToRail(b.centroid))[0];
    if (fringeCand) {
      result.set(fringeCand.idx, 'CARGO_FRINGE');
    }
  }

  return result;
}

export interface FinalizeBlocksResult {
  cityBlocks: CityBlock[];
  plazas: CivicPlaza[];
  localRoads: LocalRoadSegment[];
}

function pointInPolygon2D(px: number, pz: number, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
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
  boulevards: readonly BoulevardCorridor[],
  collectorCuts: readonly StreetCutSegment[],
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
      (d) => d.role === 'STREET_PARENT' && d.area >= 9000 && d.inradius >= 26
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
      const merge = tryAnnexAdjacentStreetBlock(compPolys[i], candidates, allOthers, arteries, boulevards);
      if (merge) {
        const area = polygonArea(merge.mergedPoly);
        if (area >= 35000 && (!bestMerge || area > bestMerge.area)) {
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
      const merge = tryAnnexAdjacentStreetBlock(compPolys[idx], parentPolys, allOthers, arteries, boulevards);
      if (merge) {
        const area = polygonArea(merge.mergedPoly);
        if (area >= 35000 && (!bestMerge || area > bestMerge.area)) {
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

  // 1. Subdivide remaining STREET_PARENT drafts using continuous orthogonal city-grid slicing
  const streetParents = superDrafts.filter((p) => p.role === 'STREET_PARENT');
  const sectorNeighborhoods = assignSectorNeighborhoods(streetParents, arteries, rng);

  // Align grid to cardinal axes (0 rad) — clean real-world city blocks even when a diagonal artery slices across
  const highways = arteries.filter((a) => a.kind === 'HIGHWAY');
  const pointNearHighway = (px: number, pz: number, extraPad: number): boolean => {
    for (const hwy of highways) {
      const thresh = hwy.width * 0.5 + extraPad;
      for (let i = 0; i < hwy.points.length - 1; i++) {
        if (
          distancePointToSegment(
            px,
            pz,
            hwy.points[i].x,
            hwy.points[i].z,
            hwy.points[i + 1].x,
            hwy.points[i + 1].z
          ) < thresh
        ) {
          return true;
        }
      }
    }
    return false;
  };
  const polyTouchesHighway = (poly: readonly Vec2[]): boolean => {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (pointNearHighway(a.x, a.z, 10.0)) return true;
      if (pointNearHighway((a.x + b.x) * 0.5, (a.z + b.z) * 0.5, 10.0)) return true;
    }
    return false;
  };

  const streetPolys: Vec2[][] = [];
  const streetNeighborhoods: NeighborhoodKind[] = [];
  const rawLocalRoads: Array<{ kind: LocalRoadKind; a: Vec2; b: Vec2; width: number }> = [];
  for (const cut of collectorCuts) {
    rawLocalRoads.push({ kind: 'COLLECTOR', a: cut.a, b: cut.b, width: cut.width });
  }
  for (const parent of streetParents) {
    const neighborhood = sectorNeighborhoods.get(parent.idx) ?? 'CARGO_FRINGE';
    const gridCfg: CityGridConfig = {
      ...NEIGHBORHOOD_GRID[neighborhood],
      gridAngle: 0,
      // Slice E-W first and keep Highway-frontage strips unbroken so Local Streets & Pedestrian Alleys
      // never poke directly onto a Highway (only Boulevards & Collectors connect to the Highway).
      sliceVFirst: true,
      keepStripUnbroken: polyTouchesHighway,
    };
    const finePolys: Vec2[][] = [];
    const gridCuts: StreetCutSegment[] = [];
    subdivideCityGrid(parent.poly, rng, gridCfg, finePolys, gridCuts);
    const roadKind: LocalRoadKind =
      neighborhood === 'SPRAWL_MAZE' ? 'PEDESTRIAN_ALLEY' : 'LOCAL_STREET';
    for (const cut of gridCuts) {
      // Never emit a Local Street or Pedestrian Alley that touches a Highway (e.g. on diagonal slashes)
      if (pointNearHighway(cut.a.x, cut.a.z, 10.5) || pointNearHighway(cut.b.x, cut.b.z, 10.5)) {
        continue;
      }
      rawLocalRoads.push({ kind: roadKind, a: cut.a, b: cut.b, width: cut.width });
    }

    const minFinalArea = neighborhood === 'SPRAWL_MAZE' ? 1400 : 1850;
    const minFinalInradius = neighborhood === 'SPRAWL_MAZE' ? 12.0 : 13.5;
    for (const poly of finePolys) {
      const inset = insetConvexPolygon(poly, 0.55);
      if (
        inset.length >= 3 &&
        isConvexPolygon(inset) &&
        polygonArea(inset) >= minFinalArea &&
        polygonInradius(inset) >= minFinalInradius
      ) {
        streetPolys.push(inset.map((p) => ({ x: round2(p.x), z: round2(p.z) })));
        streetNeighborhoods.push(neighborhood);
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
      // Trim only extreme oversized Aegis parcels (>26,500 m2) down to ~14,000-22,000 m2 facility scale
      if (comp.area > 26500 && isConvexPolygon(comp.poly)) {
        const aabb = getPolygonAABB(comp.poly);
        const splitX = aabb.maxX - aabb.minX >= aabb.maxZ - aabb.minZ;
        const nx = splitX ? 1 : 0;
        const nz = splitX ? 0 : 1;
        const [halfA, halfB] = splitConvexPolygon(comp.poly, comp.centroid, nx, nz, 7.5);
        const aOk = halfA.length >= 3 && polygonArea(halfA) >= 13500 && polygonInradius(halfA) >= 26;
        const bOk = halfB.length >= 3 && polygonArea(halfB) >= 3200 && polygonInradius(halfB) >= 15;
        if (aOk && bOk) {
          const insetA = insetConvexPolygon(halfA, 1.6);
          const insetB = insetConvexPolygon(halfB, 0.6);
          if (insetA.length >= 3 && insetB.length >= 3 && isConvexPolygon(insetB)) {
            compPoly = insetA;
            streetPolys.push(insetB.map((p) => ({ x: round2(p.x), z: round2(p.z) })));
            streetNeighborhoods.push('CARGO_FRINGE');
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
        const annex = tryAnnexAdjacentStreetBlock(compPoly, streetPolys, allOthers, arteries, boulevards);
        if (annex) {
          compPoly = annex.mergedPoly;
          streetPolys.splice(annex.annexedIndex, 1);
          streetNeighborhoods.splice(annex.annexedIndex, 1);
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
        const annex = tryAnnexAdjacentStreetBlock(compPoly, streetPolys, allOthers, arteries, boulevards);
        if (annex) {
          compPoly = annex.mergedPoly;
          streetPolys.splice(annex.annexedIndex, 1);
          streetNeighborhoods.splice(annex.annexedIndex, 1);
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
  const polyNeighborhoodMap = new Map<Vec2[], NeighborhoodKind>();
  streetPolys.forEach((poly, i) => polyNeighborhoodMap.set(poly, streetNeighborhoods[i] ?? 'CARGO_FRINGE'));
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
      neighborhood: polyNeighborhoodMap.get(rounded) ?? 'CARGO_FRINGE',
    });
  }

  // 5. Filter & emit recorded local road network:
  // - Drop any cut swallowed by a merged compound or plaza
  // - Drop phantom grid cuts where neighboring wedge blocks were discarded as too small
  const distPointToPolyEdges = (px: number, pz: number, poly: readonly Vec2[]): number => {
    if (pointInPolygon2D(px, pz, poly)) return 0;
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const d = distancePointToSegment(px, pz, a.x, a.z, b.x, b.z);
      if (d < best) best = d;
    }
    return best;
  };

  const localRoads: LocalRoadSegment[] = [];
  let roadSeq = 1;
  for (const seg of rawLocalRoads) {
    const dx = seg.b.x - seg.a.x;
    const dz = seg.b.z - seg.a.z;
    const len = Math.hypot(dx, dz);
    if (len < 6.0) continue;
    const mx = (seg.a.x + seg.b.x) * 0.5;
    const mz = (seg.a.z + seg.b.z) * 0.5;
    const insideCompound = finalizedCompoundPolys.some((poly) => pointInPolygon2D(mx, mz, poly));
    if (insideCompound) continue;
    const insidePlaza = plazas.some((pl) => pointInPolygon2D(mx, mz, pl.polygon));
    if (insidePlaza) continue;

    // For fine grid cuts (LOCAL_STREET / PEDESTRIAN_ALLEY), require surviving blocks on BOTH sides
    // so discarded triangular corner wedges never leave phantom roads across empty ground.
    if (seg.kind !== 'COLLECTOR') {
      const nx = -dz / len;
      const nz = dx / len;
      const probeDist = seg.width * 0.5 + 3.5;
      const posX = mx + nx * probeDist;
      const posZ = mz + nz * probeDist;
      const negX = mx - nx * probeDist;
      const negZ = mz - nz * probeDist;
      const hasPosBlock = streetPolys.some((poly) => distPointToPolyEdges(posX, posZ, poly) < 4.0);
      const hasNegBlock = streetPolys.some((poly) => distPointToPolyEdges(negX, negZ, poly) < 4.0);
      if (!hasPosBlock || !hasNegBlock) continue;
    }

    localRoads.push({
      id: `rd_${String(roadSeq++).padStart(3, '0')}`,
      kind: seg.kind,
      a: seg.a,
      b: seg.b,
      width: seg.width,
    });
  }

  return { cityBlocks, plazas, localRoads };
}
