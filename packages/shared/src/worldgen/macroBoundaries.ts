import {
  OUTER_LAYER_MAP_SIZE_M,
  type BorderKind,
  type CardinalSide,
  type MapColliderBlock,
} from '../mapSchema.js';
import { HALF_SIZE, randRange, round2, type Rng } from './primitives.js';

export interface MacroBoundariesResult {
  hasBulkhead: boolean;
  canonicalBoundaries: Record<CardinalSide, BorderKind>;
}

function buildEdgeBoundary(
  side: CardinalSide,
  kind: BorderKind,
  rng: Rng,
  blocks: MapColliderBlock[]
): void {
  const isHoriz = side === 'N' || side === 'S';
  const sign = side === 'N' || side === 'W' ? -1 : 1;

  if (kind === 'CITY_WALL') {
    const segCount = 8;
    const segW = OUTER_LAYER_MAP_SIZE_M / segCount;
    const wallZ = -(HALF_SIZE - 7);
    const buttressZ = -(HALF_SIZE - 16.5);
    for (let i = 0; i < segCount; i++) {
      const cx = -HALF_SIZE + (i + 0.5) * segW;
      blocks.push({
        id: `bulkhead_wall_${i + 1}`,
        meshId: 'bulkhead_bastion_wall',
        x: round2(cx),
        z: wallZ,
        width: round2(segW - 0.1),
        depth: 13.8,
        visualHeight: 24.0,
        rotationY: 0,
        coverType: 'FULL_WALL',
      });
      if (i > 0) {
        blocks.push({
          id: `bulkhead_buttress_${i}`,
          meshId: 'bulkhead_buttress',
          x: round2(-HALF_SIZE + i * segW),
          z: buttressZ,
          width: 16,
          depth: 4.8,
          visualHeight: 18.0,
          rotationY: 0,
          coverType: 'FULL_WALL',
        });
      }
    }
    return;
  }

  const spanStart = isHoriz ? -(HALF_SIZE - 8) : -(HALF_SIZE - 15);
  const spanEnd = isHoriz ? HALF_SIZE - 8 : HALF_SIZE - 15;
  const totalSpan = spanEnd - spanStart;
  const segCount = 8;
  const segLen = totalSpan / segCount;
  const meshBase =
    kind === 'RUBBLE_WALL'
      ? 'collapse_rubble_wall'
      : kind === 'TRUCK_WRECK_WALL'
        ? 'convoy_wreck_barrier'
        : 'quarantine_perimeter_wall';

  for (let i = 0; i < segCount; i++) {
    const centerAlong = spanStart + (i + 0.5) * segLen;
    const thickness =
      kind === 'RUBBLE_WALL'
        ? round2(randRange(rng, 5.5, 9.0))
        : kind === 'TRUCK_WRECK_WALL'
          ? round2(randRange(rng, 4.8, 7.2))
          : 5.5;
    const edgePos = sign * (HALF_SIZE - thickness * 0.5 - 0.2);

    blocks.push({
      id: `bound_${side.toLowerCase()}_${i + 1}`,
      meshId: meshBase,
      x: round2(isHoriz ? centerAlong : edgePos),
      z: round2(isHoriz ? edgePos : centerAlong),
      width: round2(isHoriz ? segLen - 0.3 : thickness),
      depth: round2(isHoriz ? thickness : segLen - 0.3),
      visualHeight: kind === 'RUBBLE_WALL' ? 9.5 : 6.5,
      rotationY: 0,
      coverType: 'FULL_WALL',
    });

    if ((kind === 'RUBBLE_WALL' || kind === 'TRUCK_WRECK_WALL') && i % 2 === 1) {
      const spurDepth = round2(randRange(rng, 3.0, 5.0));
      const spurPos = sign * (HALF_SIZE - thickness - spurDepth * 0.5 - 0.8);
      blocks.push({
        id: `bound_${side.toLowerCase()}_debris_${i}`,
        meshId: kind === 'RUBBLE_WALL' ? 'rubble_pile_edge' : 'jackknifed_hauler',
        x: round2(isHoriz ? centerAlong + randRange(rng, -12, 12) : spurPos),
        z: round2(isHoriz ? spurPos : centerAlong + randRange(rng, -12, 12)),
        width: round2(isHoriz ? randRange(rng, 10, 16) : spurDepth),
        depth: round2(isHoriz ? spurDepth : randRange(rng, 10, 16)),
        visualHeight: 2.2,
        rotationY: randRange(rng, -0.25, 0.25),
        coverType: 'MID_COVER',
      });
    }
  }
}

/**
 * Stage 1: Generates optional North Bulkhead wall and chaotic outer-district perimeter blockages.
 */
export function generateMacroBoundaries(
  hasBulkheadOverride: boolean | undefined,
  rng: Rng,
  blocks: MapColliderBlock[]
): MacroBoundariesResult {
  const hasBulkhead = hasBulkheadOverride !== undefined ? hasBulkheadOverride : rng() < 0.45;
  const chaoticKinds: BorderKind[] = ['RUBBLE_WALL', 'TRUCK_WRECK_WALL', 'SECURITY_WALL'];
  const pickChaotic = (): BorderKind => chaoticKinds[Math.floor(rng() * chaoticKinds.length)];

  const canonicalBoundaries: Record<CardinalSide, BorderKind> = {
    N: hasBulkhead ? 'CITY_WALL' : pickChaotic(),
    S: pickChaotic(),
    E: pickChaotic(),
    W: pickChaotic(),
  };

  // Ensure outer sectors always show chaotic rubble/wreck storytelling (not 4 plain security walls)
  const nonBhSides = (['N', 'S', 'E', 'W'] as CardinalSide[]).filter(
    (side) => canonicalBoundaries[side] !== 'CITY_WALL'
  );
  const chaoticCount = nonBhSides.filter((side) => canonicalBoundaries[side] !== 'SECURITY_WALL').length;
  if (chaoticCount < 2 && nonBhSides.length >= 2) {
    canonicalBoundaries[nonBhSides[0]] = 'RUBBLE_WALL';
    canonicalBoundaries[nonBhSides[nonBhSides.length - 1]] = 'TRUCK_WRECK_WALL';
  }

  buildEdgeBoundary('N', canonicalBoundaries.N, rng, blocks);
  buildEdgeBoundary('S', canonicalBoundaries.S, rng, blocks);
  buildEdgeBoundary('W', canonicalBoundaries.W, rng, blocks);
  buildEdgeBoundary('E', canonicalBoundaries.E, rng, blocks);

  return { hasBulkhead, canonicalBoundaries };
}
