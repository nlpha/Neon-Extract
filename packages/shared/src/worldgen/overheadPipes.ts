import type { CityUtilitySite, OverheadPipeRun } from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { HALF_SIZE, randRange, round2, type Rng, type SuperDraft } from './primitives.js';

/**
 * Stage 6: Generates visual-only overhead industrial pipe runs (y > 4m) connecting utilities to compounds/bulkhead.
 */
export function generateOverheadPipes(
  cityUtilities: CityUtilitySite[],
  selectedCompounds: SuperDraft[],
  hasBulkhead: boolean,
  rng: Rng
): OverheadPipeRun[] {
  const overheadPipes: OverheadPipeRun[] = [];
  const pipeKinds: OverheadPipeRun['kind'][] = ['STEAM_CONDUIT', 'COOLANT_MAIN', 'POWER_TRUSS'];

  const addPipeRun = (from: Vec2, to: Vec2, kind: OverheadPipeRun['kind'], elevY: number) => {
    const mid: Vec2 =
      Math.abs(to.x - from.x) > Math.abs(to.z - from.z)
        ? { x: round2((from.x + to.x) * 0.5), z: round2(from.z) }
        : { x: round2(from.x), z: round2((from.z + to.z) * 0.5) };
    const mid2: Vec2 =
      Math.abs(to.x - from.x) > Math.abs(to.z - from.z)
        ? { x: mid.x, z: round2(to.z) }
        : { x: round2(to.x), z: mid.z };
    overheadPipes.push({
      id: `pipe_${overheadPipes.length + 1}_${kind.toLowerCase()}`,
      kind,
      elevationY: elevY,
      width: 3.4,
      points: [
        { x: round2(from.x), z: round2(from.z) },
        mid,
        mid2,
        { x: round2(to.x), z: round2(to.z) },
      ],
    });
  };

  for (let i = 0; i < Math.min(2, cityUtilities.length); i++) {
    const u = cityUtilities[i];
    if (selectedCompounds.length === 0) break;
    const nearestComp = [...selectedCompounds].sort(
      (a, b) =>
        Math.hypot(a.centroid.x - u.x, a.centroid.z - u.z) -
        Math.hypot(b.centroid.x - u.x, b.centroid.z - u.z)
    )[0];
    addPipeRun(
      { x: u.x, z: u.z },
      nearestComp.centroid,
      pipeKinds[i % pipeKinds.length],
      round2(randRange(rng, 5.5, 7.2))
    );
  }

  if (cityUtilities.length >= 1 && hasBulkhead) {
    const northUtil = [...cityUtilities].sort((a, b) => a.z - b.z)[0];
    addPipeRun(
      { x: northUtil.x, z: northUtil.z },
      { x: northUtil.x, z: -(HALF_SIZE - 14) },
      'POWER_TRUSS',
      7.5
    );
  } else if (cityUtilities.length >= 2) {
    addPipeRun(
      { x: cityUtilities[0].x, z: cityUtilities[0].z },
      { x: cityUtilities[cityUtilities.length - 1].x, z: cityUtilities[cityUtilities.length - 1].z },
      'COOLANT_MAIN',
      6.4
    );
  }

  return overheadPipes;
}
