import type {
  CityUtilityKind,
  CityUtilitySite,
  CorpTheme,
  MapArtery,
  MapColliderBlock,
} from '../mapSchema.js';
import { clamp, round2, type LargeLot, type Rng } from './primitives.js';

/**
 * Stage 5: Selects and populates 2-4 monumental CITY_UTILITIES sites and their collider geometry.
 */
export function placeCityUtilities(
  largeLots: LargeLot[],
  selectedCompounds: LargeLot[],
  corpTheme: CorpTheme,
  rail: MapArtery | null,
  rng: Rng,
  blocks: MapColliderBlock[]
): CityUtilitySite[] {
  const cityUtilities: CityUtilitySite[] = [];
  const primaryComp = selectedCompounds[0];

  const utilityPalette: CityUtilityKind[] =
    corpTheme === 'AEGIS'
      ? ['TURBINE_PIT', 'POWER_YARD', 'FAN_PIT', 'WATER_BASIN']
      : corpTheme === 'VANGUARD'
        ? [
            'FURNACE_PIT',
            rail ? 'CRANE_YARD' : 'FAN_PIT',
            'FAN_PIT',
            'SINKHOLE_PIT',
          ]
        : ['FAN_PIT', 'PIPE_STATION', 'WATER_BASIN', 'SINKHOLE_PIT'];

  const utilPool = largeLots
    .filter((d) => d.role === 'STREET_PARENT' && d.inradius >= 20)
    .sort((a, b) => {
      if (corpTheme === 'AEGIS' && primaryComp) {
        const da = Math.hypot(a.centroid.x - primaryComp.centroid.x, a.centroid.z - primaryComp.centroid.z);
        const db = Math.hypot(b.centroid.x - primaryComp.centroid.x, b.centroid.z - primaryComp.centroid.z);
        return da - db;
      }
      // Prefer compact-to-medium parcels so utilities don't leave giant empty voids around circular pits
      return a.area - b.area;
    });

  const targetUtilities = Math.min(rng() < 0.55 ? 4 : 3, utilPool.length);

  for (const cand of utilPool) {
    if (cityUtilities.length >= targetUtilities) break;
    const tooClose = cityUtilities.some(
      (v) => Math.hypot(v.x - cand.centroid.x, v.z - cand.centroid.z) < 165
    );
    if (tooClose) continue;

    cand.role = 'CITY_UTILITY';
    const kind = utilityPalette[cityUtilities.length % utilityPalette.length];
    const outerRadius = round2(clamp(cand.inradius - 3.0, 20, 38));
    const isPit =
      kind === 'FAN_PIT' ||
      kind === 'TURBINE_PIT' ||
      kind === 'FURNACE_PIT' ||
      kind === 'SINKHOLE_PIT';
    const pitRadius = isPit ? round2(clamp(outerRadius * 0.56, 11, 21)) : 0;
    const depthY =
      kind === 'FAN_PIT'
        ? -22
        : kind === 'TURBINE_PIT'
          ? -16
          : kind === 'FURNACE_PIT'
            ? -14
            : kind === 'SINKHOLE_PIT'
              ? -14
              : kind === 'WATER_BASIN'
                ? -1.5
                : 0;
    const bladeCount =
      kind === 'FAN_PIT' ? 6 : kind === 'TURBINE_PIT' ? 10 : undefined;

    const utilId = `util_${cityUtilities.length + 1}_${kind.toLowerCase()}`;
    cityUtilities.push({
      id: utilId,
      kind,
      x: cand.centroid.x,
      z: cand.centroid.z,
      radius: outerRadius,
      pitRadius,
      depthY,
      ...(bladeCount ? { bladeCount } : {}),
      polygon: cand.poly,
    });

    if (isPit && pitRadius > 0) {
      const boxSpan = round2(pitRadius * 1.48);
      blocks.push(
        {
          id: `${utilId}_rim_a`,
          meshId: 'pit_void_barrier',
          x: cand.centroid.x,
          z: cand.centroid.z,
          width: boxSpan,
          depth: boxSpan,
          visualHeight: 0.55,
          rotationY: 0,
          coverType: 'LOW_OBSTACLE',
        },
        {
          id: `${utilId}_rim_b`,
          meshId: 'pit_void_barrier',
          x: cand.centroid.x,
          z: cand.centroid.z,
          width: boxSpan,
          depth: boxSpan,
          visualHeight: 0.55,
          rotationY: Math.PI / 4,
          coverType: 'LOW_OBSTACLE',
        }
      );
    } else if (kind === 'PIPE_STATION') {
      const off = round2(Math.min(11, outerRadius * 0.42));
      const piers: Array<[number, number]> = [
        [-off, -off],
        [off, -off],
        [off, off],
        [-off, off],
      ];
      piers.forEach(([px, pz], idx) => {
        blocks.push({
          id: `${utilId}_pier_${idx + 1}`,
          meshId: 'manifold_support_pier',
          x: round2(cand.centroid.x + px),
          z: round2(cand.centroid.z + pz),
          width: 3.2,
          depth: 3.2,
          visualHeight: 7.5,
          rotationY: 0,
          coverType: 'FULL_WALL',
        });
      });
    } else if (kind === 'POWER_YARD') {
      for (let row = -1; row <= 1; row++) {
        blocks.push({
          id: `${utilId}_xfmr_${row + 2}`,
          meshId: 'substation_transformer',
          x: cand.centroid.x,
          z: round2(cand.centroid.z + row * 9.5),
          width: 9.0,
          depth: 2.8,
          visualHeight: 2.2,
          rotationY: 0,
          coverType: 'MID_COVER',
        });
      }
    } else if (kind === 'CRANE_YARD') {
      for (const sx of [-10, 10]) {
        blocks.push({
          id: `${utilId}_cargo_${sx < 0 ? 'w' : 'e'}`,
          meshId: 'gantry_container_stack',
          x: round2(cand.centroid.x + sx),
          z: cand.centroid.z,
          width: 3.0,
          depth: 11.0,
          visualHeight: 2.6,
          rotationY: 0,
          coverType: 'MID_COVER',
        });
      }
    }
  }

  return cityUtilities;
}
