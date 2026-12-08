import {
  OUTER_LAYER_MAP_SIZE_M,
  type BoundaryKind,
  type CardinalSide,
  type MapColliderBlock,
} from '../mapSchema.js';
import { HALF_SIZE, randRange, round2, type Rng } from './primitives.js';

export interface MacroBoundariesResult {
  hasBulkhead: boolean;
  canonicalBoundaries: Record<CardinalSide, BoundaryKind>;
}

function buildEdgeBoundary(
  side: CardinalSide,
  kind: BoundaryKind,
  rng: Rng,
  blocks: MapColliderBlock[]
): void {
  const isHoriz = side === 'N' || side === 'S';
  const sign = side === 'N' || side === 'W' ? -1 : 1;

  if (kind === 'BULKHEAD') {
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
    kind === 'COLLAPSE_BLOCKADE'
      ? 'collapse_rubble_wall'
      : kind === 'JACKKNIFED_CONVOY'
        ? 'convoy_wreck_barrier'
        : 'quarantine_perimeter_wall';

  for (let i = 0; i < segCount; i++) {
    const centerAlong = spanStart + (i + 0.5) * segLen;
    const thickness =
      kind === 'COLLAPSE_BLOCKADE'
        ? round2(randRange(rng, 5.5, 9.0))
        : kind === 'JACKKNIFED_CONVOY'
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
      visualHeight: kind === 'COLLAPSE_BLOCKADE' ? 9.5 : 6.5,
      rotationY: 0,
      coverType: 'FULL_WALL',
    });

    if ((kind === 'COLLAPSE_BLOCKADE' || kind === 'JACKKNIFED_CONVOY') && i % 2 === 1) {
      const spurDepth = round2(randRange(rng, 3.0, 5.0));
      const spurPos = sign * (HALF_SIZE - thickness - spurDepth * 0.5 - 0.8);
      blocks.push({
        id: `bound_${side.toLowerCase()}_debris_${i}`,
        meshId: kind === 'COLLAPSE_BLOCKADE' ? 'rubble_pile_edge' : 'jackknifed_hauler',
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
  const chaoticKinds: BoundaryKind[] = ['COLLAPSE_BLOCKADE', 'JACKKNIFED_CONVOY', 'QUARANTINE_WALL'];
  const pickChaotic = (): BoundaryKind => chaoticKinds[Math.floor(rng() * chaoticKinds.length)];

  const canonicalBoundaries: Record<CardinalSide, BoundaryKind> = {
    N: hasBulkhead ? 'BULKHEAD' : pickChaotic(),
    S: pickChaotic(),
    E: pickChaotic(),
    W: pickChaotic(),
  };

  // Ensure outer sectors always show chaotic collapse/convoy storytelling (not 4 plain quarantine walls)
  const nonBhSides = (['N', 'S', 'E', 'W'] as CardinalSide[]).filter(
    (side) => canonicalBoundaries[side] !== 'BULKHEAD'
  );
  const chaoticCount = nonBhSides.filter((side) => canonicalBoundaries[side] !== 'QUARANTINE_WALL').length;
  if (chaoticCount < 2 && nonBhSides.length >= 2) {
    canonicalBoundaries[nonBhSides[0]] = 'COLLAPSE_BLOCKADE';
    canonicalBoundaries[nonBhSides[nonBhSides.length - 1]] = 'JACKKNIFED_CONVOY';
  }

  buildEdgeBoundary('N', canonicalBoundaries.N, rng, blocks);
  buildEdgeBoundary('S', canonicalBoundaries.S, rng, blocks);
  buildEdgeBoundary('W', canonicalBoundaries.W, rng, blocks);
  buildEdgeBoundary('E', canonicalBoundaries.E, rng, blocks);

  return { hasBulkhead, canonicalBoundaries };
}
