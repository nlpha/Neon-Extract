import { getBlockOBB, obbsStrictOverlap, type OBB2D } from '../geometry.js';
import type { MapColliderBlock, Skybridge } from '../mapSchema.js';
import type { Vec2 } from '../mathTypes.js';
import { randRange, round2, segmentRotationY, type Rng } from './primitives.js';

interface TowerInfo {
  block: MapColliderBlock;
  obb: OBB2D;
  faces: Array<{
    cx: number;
    cz: number;
    nx: number;
    nz: number;
    faceWidth: number;
  }>;
}

function makeSegmentOBB(a: Vec2, b: Vec2, width: number, shrinkEnds = 0): OBB2D | null {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const effLen = len - shrinkEnds * 2;
  if (effLen <= 0.5) return null;
  const rotationY = segmentRotationY(dx, dz);
  return {
    cx: (a.x + b.x) * 0.5,
    cz: (a.z + b.z) * 0.5,
    halfW: effLen * 0.5,
    halfD: width * 0.5,
    rotationY,
    cos: Math.cos(rotationY),
    sin: Math.sin(rotationY),
  };
}

/**
 * Post-population pass: finds pairs of nearby tall buildings (demo_building / demo_hq, height >= 26m)
 * across alleys, local streets, or primary avenues (clear span 5m-24m) and emits 6-14 deterministic
 * gray-box skybridges (y > 4.0m), including occasional double-deck bridges on mega-towers.
 */
export function generateSkybridges(
  blocks: readonly MapColliderBlock[],
  rng: Rng
): Skybridge[] {
  const allTallWalls = blocks
    .filter((b) => b.coverType === 'FULL_WALL' && b.visualHeight >= 8.0)
    .map((block) => ({ block, obb: getBlockOBB(block) }));

  const towers: TowerInfo[] = blocks
    .filter(
      (b) =>
        b.coverType === 'FULL_WALL' &&
        (b.meshId === 'demo_building' || b.meshId === 'demo_hq') &&
        b.visualHeight >= 26.0
    )
    .map((block) => {
      const obb = getBlockOBB(block);
      // Three.js +Y rotation: local +X -> (cos, -sin), local +Z -> (sin, cos)
      const ux = obb.cos;
      const uz = -obb.sin;
      const vx = obb.sin;
      const vz = obb.cos;
      return {
        block,
        obb,
        faces: [
          {
            cx: obb.cx + ux * obb.halfW,
            cz: obb.cz + uz * obb.halfW,
            nx: ux,
            nz: uz,
            faceWidth: obb.halfD * 2,
          },
          {
            cx: obb.cx - ux * obb.halfW,
            cz: obb.cz - uz * obb.halfW,
            nx: -ux,
            nz: -uz,
            faceWidth: obb.halfD * 2,
          },
          {
            cx: obb.cx + vx * obb.halfD,
            cz: obb.cz + vz * obb.halfD,
            nx: vx,
            nz: vz,
            faceWidth: obb.halfW * 2,
          },
          {
            cx: obb.cx - vx * obb.halfD,
            cz: obb.cz - vz * obb.halfD,
            nx: -vx,
            nz: -vz,
            faceWidth: obb.halfW * 2,
          },
        ],
      };
    });

  interface BridgeCandidate {
    a: TowerInfo;
    b: TowerInfo;
    pA: Vec2;
    pB: Vec2;
    clearSpan: number;
    length: number;
    width: number;
    thickness: number;
    rotationY: number;
    score: number;
  }

  const candidates: BridgeCandidate[] = [];

  for (let i = 0; i < towers.length; i++) {
    const tA = towers[i];
    for (let j = i + 1; j < towers.length; j++) {
      const tB = towers[j];
      const centerDist = Math.hypot(tB.obb.cx - tA.obb.cx, tB.obb.cz - tA.obb.cz);
      const maxReach = tA.obb.halfW + tA.obb.halfD + tB.obb.halfW + tB.obb.halfD + 34;
      if (centerDist > maxReach) continue;

      let bestPair: BridgeCandidate | null = null;

      for (const fA of tA.faces) {
        if (fA.faceWidth < 6.5) continue;
        const tx = -fA.nz;
        const tz = fA.nx;
        const hwA = fA.faceWidth * 0.5 - 2.6;

        for (const fB of tB.faces) {
          if (fB.faceWidth < 6.5) continue;

          // Faces must roughly oppose each other
          const faceDot = fA.nx * fB.nx + fA.nz * fB.nz;
          if (faceDot > -0.78) continue;

          const relX = fB.cx - fA.cx;
          const relZ = fB.cz - fA.cz;
          const perpApprox = relX * fA.nx + relZ * fA.nz;
          if (perpApprox < 4.2 || perpApprox > 27.0) continue;

          // Compute shared lateral overlap along face A's tangent so asymmetric wide skyscrapers connect cleanly
          const latB = relX * tx + relZ * tz;
          const hwB = fB.faceWidth * 0.5 - 2.6;
          const ovLo = Math.max(-hwA, latB - hwB);
          const ovHi = Math.min(hwA, latB + hwB);
          if (ovHi < ovLo) continue;

          const ovSpan = ovHi - ovLo;
          const latAnchor =
            (ovLo + ovHi) * 0.5 + (ovSpan > 6.0 ? randRange(rng, -0.28, 0.28) * ovSpan : 0);
          const facePtA: Vec2 = {
            x: fA.cx + tx * latAnchor,
            z: fA.cz + tz * latAnchor,
          };

          // Intersect ray from facePtA along fA.n against face B's plane
          const span =
            ((fB.cx - facePtA.x) * fB.nx + (fB.cz - facePtA.z) * fB.nz) / faceDot;
          if (span < 4.4 || span > 26.0) continue;

          const facePtB: Vec2 = {
            x: facePtA.x + fA.nx * span,
            z: facePtA.z + fA.nz * span,
          };
          const bTanX = -fB.nz;
          const bTanZ = fB.nx;
          const bLocalLat =
            (facePtB.x - fB.cx) * bTanX + (facePtB.z - fB.cz) * bTanZ;
          if (Math.abs(bLocalLat) > hwB + 0.4) continue;

          // Embed 1.2m into each facade so gray-box beams anchor cleanly with no floating gap
          const embed = 1.2;
          const pA: Vec2 = { x: facePtA.x - fA.nx * embed, z: facePtA.z - fA.nz * embed };
          const pB: Vec2 = { x: facePtB.x + fA.nx * embed, z: facePtB.z + fA.nz * embed };
          const bridgeLen = Math.hypot(pB.x - pA.x, pB.z - pA.z);
          const width = round2(randRange(rng, 3.6, 5.4));
          const thickness = round2(randRange(rng, 3.0, 4.2));

          // Check that the clear span does not clip through any unrelated third building
          const spanObb = makeSegmentOBB(facePtA, facePtB, width + 0.8, 0.8);
          if (!spanObb) continue;

          const minTowerH = Math.min(tA.block.visualHeight, tB.block.visualHeight);
          let blockedByThird = false;
          for (const other of allTallWalls) {
            if (other.block.id === tA.block.id || other.block.id === tB.block.id) continue;
            if (other.block.visualHeight < 10.0) continue;
            if (obbsStrictOverlap(spanObb, other.obb, 1e-3)) {
              blockedByThird = true;
              break;
            }
          }
          if (blockedByThird) continue;

          // Prefer crisp urban-canyon spans (6.5-22m), strong opposing alignment, and tall towers
          const spanSweetSpot = 1 - Math.abs(span - 13) / 14;
          const score =
            -faceDot * 24 +
            spanSweetSpot * 10 +
            Math.min(minTowerH, 55) * 0.25 +
            rng() * 4.0;

          if (!bestPair || score > bestPair.score) {
            bestPair = {
              a: tA,
              b: tB,
              pA,
              pB,
              clearSpan: span,
              length: round2(bridgeLen),
              width,
              thickness,
              rotationY: segmentRotationY(pB.x - pA.x, pB.z - pA.z),
              score,
            };
          }
        }
      }

      if (bestPair) candidates.push(bestPair);
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const skybridges: Skybridge[] = [];
  const placedObbs: Array<{ obb: OBB2D; elevY: number }> = [];
  const buildingConnCount = new Map<string, number>();
  const targetBridges = Math.floor(randRange(rng, 10, 15)); // 10-14 target (bounded by available pairs)
  let doubleDeckCount = 0;

  for (const cand of candidates) {
    if (skybridges.length >= targetBridges) break;
    const countA = buildingConnCount.get(cand.a.block.id) ?? 0;
    const countB = buildingConnCount.get(cand.b.block.id) ?? 0;
    if (countA >= 2 || countB >= 2) continue;

    const minH = Math.min(cand.a.block.visualHeight, cand.b.block.visualHeight);
    const minElev = 10.0;
    const maxElev = minH - 4.5;
    if (maxElev < minElev) continue;

    const midX = round2((cand.pA.x + cand.pB.x) * 0.5);
    const midZ = round2((cand.pA.z + cand.pB.z) * 0.5);
    const bridgeObb = makeSegmentOBB(cand.pA, cand.pB, cand.width + 1.0, 0);
    if (!bridgeObb) continue;

    const elevY = round2(randRange(rng, minElev, Math.min(maxElev, 26.0)));

    // Avoid overlapping an already-placed skybridge in 2D at similar elevation
    const overlapsExisting = placedObbs.some(
      (p) => Math.abs(p.elevY - elevY) < 5.5 && obbsStrictOverlap(bridgeObb, p.obb, 1e-3)
    );
    if (overlapsExisting) continue;

    skybridges.push({
      id: `skybridge_${skybridges.length + 1}`,
      fromBuildingId: cand.a.block.id,
      toBuildingId: cand.b.block.id,
      x: midX,
      z: midZ,
      length: cand.length,
      width: cand.width,
      thickness: cand.thickness,
      elevationY: elevY,
      rotationY: cand.rotationY,
    });
    placedObbs.push({ obb: bridgeObb, elevY });
    buildingConnCount.set(cand.a.block.id, countA + 1);
    buildingConnCount.set(cand.b.block.id, countB + 1);

    // Occasional double-deck skybridge on mega-towers
    if (
      skybridges.length < targetBridges &&
      doubleDeckCount < 3 &&
      minH >= 34.0 &&
      rng() < 0.34
    ) {
      const upperElev = round2(elevY + randRange(rng, 6.2, 8.5));
      if (upperElev <= maxElev) {
        skybridges.push({
          id: `skybridge_${skybridges.length + 1}`,
          fromBuildingId: cand.a.block.id,
          toBuildingId: cand.b.block.id,
          x: midX,
          z: midZ,
          length: cand.length,
          width: round2(Math.max(3.4, cand.width - 0.3)),
          thickness: round2(Math.max(2.8, cand.thickness - 0.2)),
          elevationY: upperElev,
          rotationY: cand.rotationY,
        });
        placedObbs.push({ obb: bridgeObb, elevY: upperElev });
        doubleDeckCount++;
      }
    }
  }

  return skybridges;
}
