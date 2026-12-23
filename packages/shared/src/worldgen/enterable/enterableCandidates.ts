import {
  distancePointToSegment,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  makeSegmentOBB,
  obbsStrictOverlap,
  obbWithinMapBounds,
  type AABB2D,
  type OBB2D,
} from '../../geometry.js';
import {
  floorToElevationY,
  type BoulevardCorridor,
  type CardinalSide,
  type CityBlock,
  type CivicPlaza,
  type DoorKind,
  type EnterableBuildingRole,
  type MapColliderBlock,
  type Vec2,
} from '../../mapSchema.js';
import { FLOOR_CORRIDOR_W, type CoreLocalPlacement } from '../floorVariants.js';
import {
  HALF_SIZE,
  clamp,
  randRange,
  round2,
  segmentRotationY,
  type Rng,
} from '../primitives.js';
import {
  isClearOfGates,
  makeFrame,
  obbFitsInsideSimplePolygon,
  toLocal,
  toWorld,
  type LocalFrame,
} from '../population/placement.js';
import {
  BLAST_DOOR_W,
  CARGO_DOOR_W,
  CEILING_H,
  SKYBRIDGE_CLEAR_W,
  SKYBRIDGE_PARAPET_T,
  getLocalFrameFaces,
  paddedObbOverlap,
  type ExteriorEntranceSpec,
  type HighSkybridgePairing,
  type PrimaryTowerBounds,
  type WingClusterCandidate,
} from './enterableHelpers.js';

function distBlockToPlazaOrBlvd(
  cb: CityBlock,
  plazas: readonly CivicPlaza[],
  boulevards: readonly BoulevardCorridor[]
): number {
  let best = Infinity;
  for (const pl of plazas) {
    const d = Math.hypot(cb.centroid.x - pl.x, cb.centroid.z - pl.z) - pl.radius;
    if (d < best) best = d;
  }
  for (const blvd of boulevards) {
    const d =
      distancePointToSegment(cb.centroid.x, cb.centroid.z, blvd.a.x, blvd.a.z, blvd.b.x, blvd.b.z) -
      blvd.width * 0.5;
    if (d < best) best = d;
  }
  return best;
}

function computePrimaryTowerAndCore(
  role: EnterableBuildingRole,
  frame: LocalFrame,
  width: number,
  depth: number,
  wings: readonly MapColliderBlock[],
  rng: Rng
): { primaryTower: PrimaryTowerBounds | null; coreInBase: CoreLocalPlacement | null } {
  if (role === 'WAREHOUSE') {
    return { primaryTower: null, coreInBase: null };
  }

  let bestTower: PrimaryTowerBounds | null = null;
  for (const w of wings) {
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const c of getBlockCorners2D(w)) {
      const loc = toLocal(frame, c.x, c.z);
      if (loc.x < u0) u0 = loc.x;
      if (loc.x > u1) u1 = loc.x;
      if (loc.z < v0) v0 = loc.z;
      if (loc.z > v1) v1 = loc.z;
    }
    const tw = round2(u1 - u0);
    const td = round2(v1 - v0);
    if (tw < 18.0 || td < 16.4) continue;
    if (
      !bestTower ||
      w.visualHeight > bestTower.topY + 1.5 ||
      (Math.abs(w.visualHeight - bestTower.topY) <= 1.5 && tw * td > bestTower.width * bestTower.depth)
    ) {
      const centerU = round2((u0 + u1) * 0.5);
      const centerV = round2((v0 + v1) * 0.5);
      const wc = toWorld(frame, centerU, centerV);
      bestTower = {
        wing: w,
        u0: round2(u0),
        u1: round2(u1),
        v0: round2(v0),
        v1: round2(v1),
        width: tw,
        depth: td,
        centerU,
        centerV,
        worldFrame: makeFrame(wc.x, wc.z, frame.rotY),
        topY: w.visualHeight,
      };
    }
  }

  const refU0 = bestTower ? bestTower.u0 : -width * 0.5;
  const refU1 = bestTower ? bestTower.u1 : width * 0.5;
  const refV0 = bestTower ? bestTower.v0 : -depth * 0.5;
  const refV1 = bestTower ? bestTower.v1 : depth * 0.5;
  const refW = refU1 - refU0;
  const refD = refV1 - refV0;

  const minClearRing = FLOOR_CORRIDOR_W;
  if (refW < 8.4 + minClearRing * 2 || refD < 7.2 + minClearRing * 2) {
    return { primaryTower: bestTower, coreInBase: null };
  }

  const coreW = round2(clamp(refW * 0.35, 8.6, Math.min(11.6, refW - minClearRing * 2)));
  const coreD = round2(clamp(refD * 0.34, 7.4, Math.min(10.0, refD - minClearRing * 2)));
  const coreU = round2(
    clamp(
      (refU0 + refU1) * 0.5,
      Math.max(-width * 0.5, refU0) + minClearRing + coreW * 0.5,
      Math.min(width * 0.5, refU1) - minClearRing - coreW * 0.5
    )
  );
  const coreV = round2(
    clamp(
      (refV0 + refV1) * 0.5,
      Math.max(-depth * 0.5, refV0) + minClearRing + coreD * 0.5,
      Math.min(depth * 0.5, refV1) - minClearRing - coreD * 0.5
    )
  );
  const expressSide: 'N' | 'S' = rng() < 0.55 ? 'S' : 'N';
  const stairSide: 'N' | 'S' = expressSide === 'S' ? 'N' : 'S';

  return {
    primaryTower: bestTower,
    coreInBase: { u: coreU, v: coreV, w: coreW, d: coreD, expressSide, stairSide },
  };
}

function evaluateUnifiedFootprint(
  cb: CityBlock,
  wings: MapColliderBlock[],
  allBlockEntries: ReadonlyArray<{ block: MapColliderBlock; aabb: AABB2D; obb: OBB2D }>
): {
  frame: LocalFrame;
  width: number;
  depth: number;
  displacedCoverIds: Set<string>;
  usedWings: MapColliderBlock[];
} | null {
  const tryWings = (subset: MapColliderBlock[]) => {
    const primary = [...subset].sort((a, b) => b.width * b.depth - a.width * a.depth)[0];
    const refFrame = makeFrame(cb.centroid.x, cb.centroid.z, primary.rotationY);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;

    for (const w of subset) {
      for (const c of getBlockCorners2D(w)) {
        const loc = toLocal(refFrame, c.x, c.z);
        if (loc.x < minU) minU = loc.x;
        if (loc.x > maxU) maxU = loc.x;
        if (loc.z < minV) minV = loc.z;
        if (loc.z > maxV) maxV = loc.z;
      }
    }

    const width = round2(maxU - minU);
    const depth = round2(maxV - minV);
    if (width < 22.0 || depth < 18.0) return null;

    const worldCenter = toWorld(refFrame, (minU + maxU) * 0.5, (minV + maxV) * 0.5);
    const isCompound = cb.archetype === 'COMPOUND';
    const edgeMargin = isCompound ? 3.2 : 0.45;
    if (
      !obbFitsInsideSimplePolygon(
        worldCenter.x,
        worldCenter.z,
        width,
        depth,
        refFrame.rotY,
        cb.polygon,
        !isCompound,
        edgeMargin
      )
    ) {
      return null;
    }
    if (isCompound && !isClearOfGates(worldCenter.x, worldCenter.z, width, depth, refFrame.rotY, cb.gates, 4.8)) {
      return null;
    }

    const probeBlock: MapColliderBlock = {
      id: '_enterable_probe',
      meshId: primary.meshId,
      x: worldCenter.x,
      z: worldCenter.z,
      width,
      depth,
      visualHeight: CEILING_H,
      rotationY: refFrame.rotY,
      coverType: 'FULL_WALL',
    };
    const probeAABB = getBlockAABB(probeBlock);
    const probeOBB = getBlockOBB(probeBlock);
    const wingIds = new Set(subset.map((w) => w.id));
    const displacedCoverIds = new Set<string>();

    for (const entry of allBlockEntries) {
      if (wingIds.has(entry.block.id)) continue;
      if (entry.block.coverType === 'DECOR_ONLY') continue;
      const isWall = entry.block.coverType === 'FULL_WALL';
      const pad = isWall ? 2.3 : 1.5;
      if (
        probeAABB.maxX + pad <= entry.aabb.minX ||
        probeAABB.minX - pad >= entry.aabb.maxX ||
        probeAABB.maxZ + pad <= entry.aabb.minZ ||
        probeAABB.minZ - pad >= entry.aabb.maxZ
      ) {
        continue;
      }
      if (paddedObbOverlap(probeOBB, entry.obb, pad)) {
        if (isWall) return null;
        displacedCoverIds.add(entry.block.id);
      }
    }

    if (displacedCoverIds.size > 4) return null;

    return {
      frame: makeFrame(worldCenter.x, worldCenter.z, refFrame.rotY),
      width,
      depth,
      displacedCoverIds,
      usedWings: subset,
    };
  };

  if (wings.length > 1) {
    const merged = tryWings(wings);
    if (merged) return merged;
  }
  const largest = [...wings].sort((a, b) => b.width * b.depth - a.width * a.depth)[0];
  return largest ? tryWings([largest]) : null;
}

export function collectBlockCandidates(
  cityBlocks: readonly CityBlock[],
  plazas: readonly CivicPlaza[],
  boulevards: readonly BoulevardCorridor[],
  blocks: readonly MapColliderBlock[],
  rng: Rng
): WingClusterCandidate[] {
  const allEntries = blocks.map((block) => ({
    block,
    aabb: getBlockAABB(block),
    obb: getBlockOBB(block),
  }));

  const candidates: WingClusterCandidate[] = [];

  for (const cb of cityBlocks) {
    const isCompound = cb.archetype === 'COMPOUND';
    const prefix = isCompound ? `${cb.id}_hq_` : `${cb.id}_bldg_`;
    const blockBuildings = blocks.filter(
      (b) =>
        b.coverType === 'FULL_WALL' &&
        b.id.startsWith(prefix) &&
        Math.min(b.width, b.depth) >= 5.0 &&
        b.visualHeight >= 4.4
    );
    if (blockBuildings.length === 0) continue;

    const n = blockBuildings.length;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };

    const obbs = blockBuildings.map((b) => getBlockOBB(b));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(Math.sin(blockBuildings[i].rotationY - blockBuildings[j].rotationY)) > 0.05) {
          continue;
        }
        if (paddedObbOverlap(obbs[i], obbs[j], 0.45)) {
          const ri = find(i);
          const rj = find(j);
          if (ri !== rj) parent[rj] = ri;
        }
      }
    }

    const clusters = new Map<number, MapColliderBlock[]>();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      const list = clusters.get(r);
      if (list) list.push(blockBuildings[i]);
      else clusters.set(r, [blockBuildings[i]]);
    }

    const role: EnterableBuildingRole = isCompound
      ? 'COMPOUND_HQ'
      : cb.neighborhood === 'INDUSTRIAL'
        ? 'WAREHOUSE'
        : 'CIVIC_PODIUM';

    let clusterSeq = 1;
    for (const wingGroup of clusters.values()) {
      const fit = evaluateUnifiedFootprint(cb, wingGroup, allEntries);
      if (!fit) continue;
      const area = fit.width * fit.depth;
      const maxTopY = Math.max(...fit.usedWings.map((w) => w.visualHeight));
      const { primaryTower, coreInBase } = computePrimaryTowerAndCore(
        role,
        fit.frame,
        fit.width,
        fit.depth,
        fit.usedWings,
        rng
      );

      let score = area + Math.min(maxTopY, 130) * 5;
      if (primaryTower && coreInBase && primaryTower.topY >= 58) score += 650;
      if (role === 'WAREHOUSE' && cb.blockLayout === 'WAREHOUSE_YARD') score += 1800;
      if (role === 'CIVIC_PODIUM') {
        const dHub = distBlockToPlazaOrBlvd(cb, plazas, boulevards);
        if (dHub < 35) score += 2600 - Math.max(0, dHub) * 35;
        if (cb.neighborhood === 'DOWNTOWN') score += 500;
      }

      candidates.push({
        idKey: `${cb.id}_cand_${clusterSeq++}`,
        cityBlock: cb,
        role,
        wings: fit.usedWings,
        frame: fit.frame,
        width: fit.width,
        depth: fit.depth,
        area,
        meshId: fit.usedWings[0].meshId,
        displacedCoverIds: fit.displacedCoverIds,
        primaryTower,
        coreInBase,
        score,
      });
    }
  }

  return candidates;
}

export function selectHotSpotClusters(candidates: readonly WingClusterCandidate[]): WingClusterCandidate[] {
  const chosen: WingClusterCandidate[] = [];
  const usedBlockIds = new Set<string>();

  const compoundCands = [...candidates]
    .filter((c) => c.role === 'COMPOUND_HQ')
    .sort((a, b) => b.score - a.score);
  for (const cand of compoundCands) {
    if (usedBlockIds.has(cand.cityBlock.id)) continue;
    usedBlockIds.add(cand.cityBlock.id);
    chosen.push(cand);
  }

  const farEnoughFromStreetHotSpots = (cand: WingClusterCandidate, minDist: number): boolean =>
    chosen
      .filter((c) => c.role !== 'COMPOUND_HQ')
      .every((c) => Math.hypot(c.frame.cx - cand.frame.cx, c.frame.cz - cand.frame.cz) >= minDist);

  const warehouseCands = [...candidates]
    .filter((c) => c.role === 'WAREHOUSE' && c.width >= 25 && c.depth >= 19)
    .sort((a, b) => b.score - a.score);
  let warehousesPicked = 0;
  const maxWarehouses = chosen.length >= 5 ? 1 : 2;
  for (const cand of warehouseCands) {
    if (warehousesPicked >= maxWarehouses) break;
    if (usedBlockIds.has(cand.cityBlock.id)) continue;
    if (!farEnoughFromStreetHotSpots(cand, 130)) continue;
    usedBlockIds.add(cand.cityBlock.id);
    chosen.push(cand);
    warehousesPicked++;
  }

  const civicCands = [...candidates]
    .filter((c) => c.role === 'CIVIC_PODIUM' && c.width >= 23 && c.depth >= 18)
    .sort((a, b) => b.score - a.score);
  const maxTotal = Math.max(chosen.length + 1, 8);
  let civicPicked = 0;
  for (const cand of civicCands) {
    if (civicPicked >= 2 || chosen.length >= maxTotal) break;
    if (usedBlockIds.has(cand.cityBlock.id)) continue;
    if (!farEnoughFromStreetHotSpots(cand, 125)) continue;
    usedBlockIds.add(cand.cityBlock.id);
    chosen.push(cand);
    civicPicked++;
  }

  return chosen;
}

export function findExteriorEntrances(
  frame: LocalFrame,
  width: number,
  depth: number,
  role: EnterableBuildingRole,
  outsideWalls: readonly OBB2D[],
  outsideCovers: ReadonlyArray<{ id: string; obb: OBB2D }>,
  preferredSlotsBySide: Record<CardinalSide, readonly number[]>,
  doorsToClearCoverIds: Set<string>
): ExteriorEntranceSpec[] {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const sides: CardinalSide[] = ['S', 'N', 'W', 'E'];

  const evalSlot = (
    side: CardinalSide,
    offset: number,
    doorW: number,
    allowCoverClear: boolean
  ): { ok: boolean; hitCovers: string[] } => {
    const faceSpan = side === 'N' || side === 'S' ? width : depth;
    if (Math.abs(offset) + doorW * 0.5 + 1.4 > faceSpan * 0.5) {
      return { ok: false, hitCovers: [] };
    }
    const apronDepth = 4.0;
    const apronW = doorW + 1.2;
    let lu = 0;
    let lv = 0;
    let bw = apronW;
    let bd = apronDepth;
    if (side === 'N') {
      lu = offset;
      lv = -hd - apronDepth * 0.5 - 0.05;
    } else if (side === 'S') {
      lu = offset;
      lv = hd + apronDepth * 0.5 + 0.05;
    } else if (side === 'W') {
      lu = -hw - apronDepth * 0.5 - 0.05;
      lv = offset;
      bw = apronDepth;
      bd = apronW;
    } else {
      lu = hw + apronDepth * 0.5 + 0.05;
      lv = offset;
      bw = apronDepth;
      bd = apronW;
    }
    const wp = toWorld(frame, lu, lv);
    const apronObb = getBlockOBB({ x: wp.x, z: wp.z, width: bw, depth: bd, rotationY: frame.rotY });
    if (!obbWithinMapBounds(apronObb, HALF_SIZE, 9.0)) {
      return { ok: false, hitCovers: [] };
    }
    for (const wObb of outsideWalls) {
      if (obbsStrictOverlap(apronObb, wObb, 1e-3)) return { ok: false, hitCovers: [] };
    }
    const hitCovers: string[] = [];
    for (const cov of outsideCovers) {
      if (obbsStrictOverlap(apronObb, cov.obb, 1e-3)) {
        if (!allowCoverClear) return { ok: false, hitCovers: [] };
        hitCovers.push(cov.id);
      }
    }
    if (hitCovers.length > 2) return { ok: false, hitCovers: [] };
    return { ok: true, hitCovers };
  };

  const picked: ExteriorEntranceSpec[] = [];
  for (const allowCoverClear of [false, true]) {
    for (const side of sides) {
      if (picked.some((p) => p.side === side)) continue;
      if (picked.length >= (width >= 48 && depth >= 36 ? 4 : 3) && !allowCoverClear) break;
      if (picked.length >= 2 && allowCoverClear) break;

      const slots = preferredSlotsBySide[side];
      const isWarehouseCargoSide =
        role === 'WAREHOUSE' &&
        !picked.some((p) => p.kind === 'CARGO_DOOR') &&
        (side === 'N' || side === 'S' ? width >= 22 : depth >= 22);
      const doorKind: DoorKind = isWarehouseCargoSide ? 'CARGO_DOOR' : 'BLAST_DOOR';
      const doorW = doorKind === 'CARGO_DOOR' ? CARGO_DOOR_W : BLAST_DOOR_W;

      for (const slot of slots) {
        const res = evalSlot(side, slot, doorW, allowCoverClear);
        if (res.ok) {
          for (const cid of res.hitCovers) doorsToClearCoverIds.add(cid);
          picked.push({ side, offsetAlong: round2(slot), width: doorW, kind: doorKind });
          break;
        }
      }
    }
    if (picked.length >= 2) break;
  }

  if (picked.length < 2) {
    for (const side of sides) {
      const faceSpan = side === 'N' || side === 'S' ? width : depth;
      if (faceSpan < 20) continue;
      for (const off of [-faceSpan * 0.28, faceSpan * 0.28]) {
        if (picked.some((p) => p.side === side && Math.abs(p.offsetAlong - off) < 8.5)) continue;
        const res = evalSlot(side, off, BLAST_DOOR_W, true);
        if (res.ok) {
          for (const cid of res.hitCovers) doorsToClearCoverIds.add(cid);
          picked.push({ side, offsetAlong: round2(off), width: BLAST_DOOR_W, kind: 'BLAST_DOOR' });
          if (picked.length >= 2) break;
        }
      }
      if (picked.length >= 2) break;
    }
  }

  return picked;
}

export function pairWalkableHighSkybridges(
  selected: WingClusterCandidate[],
  allCandidates: readonly WingClusterCandidate[],
  validCandKeys: ReadonlySet<string>,
  allBlocks: readonly MapColliderBlock[],
  rng: Rng
): HighSkybridgePairing[] {
  const tallWallEntries = allBlocks
    .filter((b) => b.coverType === 'FULL_WALL' && b.visualHeight >= 45.0)
    .map((block) => ({ block, obb: getBlockOBB(block) }));

  const tryMatchPair = (
    cA: WingClusterCandidate,
    idxA: number,
    cB: WingClusterCandidate,
    idxB: number
  ): (HighSkybridgePairing & { score: number }) | null => {
    if (!cA.primaryTower || !cA.coreInBase || !cB.primaryTower || !cB.coreInBase) return null;
    const tA = cA.primaryTower;
    const tB = cB.primaryTower;
    const maxFloorA = Math.min(36, Math.floor((tA.topY - 5.0) / CEILING_H));
    const maxFloorB = Math.min(36, Math.floor((tB.topY - 5.0) / CEILING_H));
    const maxShared = Math.min(maxFloorA, maxFloorB);
    if (maxShared < 14) return null;

    const centerDist = Math.hypot(tB.worldFrame.cx - tA.worldFrame.cx, tB.worldFrame.cz - tA.worldFrame.cz);
    if (centerDist > (tA.width + tA.depth + tB.width + tB.depth) * 0.5 + 32) return null;

    const sharedFloor = clamp(Math.round(maxShared - randRange(rng, 0, 2.2)), 14, maxShared);
    const elevY = floorToElevationY(sharedFloor);
    const wingIdsAB = new Set([...cA.wings.map((w) => w.id), ...cB.wings.map((w) => w.id)]);

    const facesA = getLocalFrameFaces(tA.worldFrame, tA.width, tA.depth);
    const facesB = getLocalFrameFaces(tB.worldFrame, tB.width, tB.depth);

    let best: (HighSkybridgePairing & { score: number }) | null = null;
    const cornerMargin = BLAST_DOOR_W * 0.5 + 2.2;

    for (const fA of facesA) {
      if (fA.span < cornerMargin * 2 + 1.0) continue;
      const hwA = fA.span * 0.5 - cornerMargin;

      for (const fB of facesB) {
        if (fB.span < cornerMargin * 2 + 1.0) continue;
        const faceDot = fA.nx * fB.nx + fA.nz * fB.nz;
        // Require nearly parallel opposing faces (<= ~6 deg) so parapet ends stay < 0.42m from both facades
        if (faceDot > -0.9945) continue;
        const angleRad = Math.acos(clamp(-faceDot, 0, 1));
        const endInset = round2((SKYBRIDGE_CLEAR_W * 0.5 + SKYBRIDGE_PARAPET_T) * Math.sin(angleRad) + 0.12);

        const relX = fB.cx - fA.cx;
        const relZ = fB.cz - fA.cz;
        const perp = relX * fA.nx + relZ * fA.nz;
        if (perp < 4.4 || perp > 26.0) continue;

        const latB = relX * fA.tx + relZ * fA.tz;
        const hwB = fB.span * 0.5 - cornerMargin;
        const ovLo = Math.max(-hwA, latB - hwB);
        const ovHi = Math.min(hwA, latB + hwB);
        if (ovHi < ovLo) continue;

        const offsetA = round2((ovLo + ovHi) * 0.5);
        const facePtA: Vec2 = { x: fA.cx + fA.tx * offsetA, z: fA.cz + fA.tz * offsetA };
        const span = ((fB.cx - facePtA.x) * fB.nx + (fB.cz - facePtA.z) * fB.nz) / faceDot;
        if (span < 4.4 || span > 26.0) continue;

        const facePtB: Vec2 = { x: facePtA.x + fA.nx * span, z: facePtA.z + fA.nz * span };
        const offsetB = round2((facePtB.x - fB.cx) * fB.tx + (facePtB.z - fB.cz) * fB.tz);
        if (Math.abs(offsetB) > hwB + 0.15) continue;

        const bridgeObb = makeSegmentOBB(
          facePtA.x,
          facePtA.z,
          facePtB.x,
          facePtB.z,
          SKYBRIDGE_CLEAR_W + SKYBRIDGE_PARAPET_T * 2 + 0.6,
          0.4,
          0.35
        );
        if (!bridgeObb) continue;

        let blocked = false;
        for (const other of tallWallEntries) {
          if (other.block.id === tA.wing.id || other.block.id === tB.wing.id) continue;
          if (other.block.visualHeight < elevY - 1.5) continue;
          if (wingIdsAB.has(other.block.id) && other.block.visualHeight < elevY - 0.5) continue;
          if (obbsStrictOverlap(bridgeObb, other.obb, 1e-3)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const score = 100 - Math.abs(span - 12) + sharedFloor * 0.8;
        if (!best || score > best.score) {
          best = {
            candAIdx: idxA,
            candBIdx: idxB,
            sharedFloor,
            sideA: fA.side,
            offsetA,
            facePtA,
            sideB: fB.side,
            offsetB,
            facePtB,
            nx: fA.nx,
            nz: fA.nz,
            span: round2(span),
            endInset,
            rotationY: segmentRotationY(facePtB.x - facePtA.x, facePtB.z - facePtA.z),
            score,
          };
        }
      }
    }

    return best;
  };

  const pairings: HighSkybridgePairing[] = [];
  const pairedIndices = new Set<number>();

  for (let i = 0; i < selected.length; i++) {
    if (pairedIndices.has(i) || pairings.length >= 2) break;
    for (let j = i + 1; j < selected.length; j++) {
      if (pairedIndices.has(j)) continue;
      const m = tryMatchPair(selected[i], i, selected[j], j);
      if (m) {
        pairings.push(m);
        pairedIndices.add(i);
        pairedIndices.add(j);
        break;
      }
    }
  }

  const selectedKeys = new Set(selected.map((s) => s.idKey));
  for (let i = 0; i < selected.length; i++) {
    if (pairedIndices.has(i) || pairings.length >= 2 || selected.length >= 9) break;
    const cA = selected[i];
    if (!cA.primaryTower || cA.primaryTower.topY < 58) continue;

    let bestPromo: { cand: WingClusterCandidate; match: HighSkybridgePairing & { score: number } } | null = null;
    for (const candB of allCandidates) {
      if (selectedKeys.has(candB.idKey) || !validCandKeys.has(candB.idKey)) continue;
      if (candB.role !== 'CIVIC_PODIUM') continue;
      const obbA = getBlockOBB({
        x: cA.frame.cx,
        z: cA.frame.cz,
        width: cA.width,
        depth: cA.depth,
        rotationY: cA.frame.rotY,
      });
      const obbB = getBlockOBB({
        x: candB.frame.cx,
        z: candB.frame.cz,
        width: candB.width,
        depth: candB.depth,
        rotationY: candB.frame.rotY,
      });
      if (paddedObbOverlap(obbA, obbB, 3.6)) continue;

      const m = tryMatchPair(cA, i, candB, selected.length);
      if (m && (!bestPromo || m.score > bestPromo.match.score)) {
        bestPromo = { cand: candB, match: m };
      }
    }

    if (bestPromo) {
      const newIdx = selected.length;
      selected.push(bestPromo.cand);
      selectedKeys.add(bestPromo.cand.idKey);
      pairings.push({ ...bestPromo.match, candBIdx: newIdx });
      pairedIndices.add(i);
      pairedIndices.add(newIdx);
    }
  }

  return pairings;
}
