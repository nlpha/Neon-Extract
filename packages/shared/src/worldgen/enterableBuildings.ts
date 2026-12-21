import {
  distancePointToSegment,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  obbsStrictOverlap,
  type AABB2D,
  type OBB2D,
} from '../geometry.js';
import {
  STORY_HEIGHT_M,
  floorToElevationY,
  type BoulevardCorridor,
  type CardinalSide,
  type CityBlock,
  type CivicPlaza,
  type DoorKind,
  type EnterableBuilding,
  type EnterableBuildingRole,
  type EnterableCore,
  type EnterableFloorPlan,
  type EnterableRoom,
  type EnterableTransitShaft,
  type EnterableUpperWing,
  type MapColliderBlock,
  type MapDoor,
  type Skybridge,
  type Vec2,
} from '../mapSchema.js';
import {
   FLOOR_CORRIDOR_W,
  chooseFloorVariant,
  type CoreLocalPlacement,
  type FloorLocalRect,
  type SkybridgePortalSlot,
} from './floorVariants.js';
import {
  HALF_SIZE,
  clamp,
  pick,
  randRange,
  round2,
  segmentRotationY,
  type Rng,
} from './primitives.js';
import {
  isClearOfGates,
  obbFitsInsideSimplePolygon,
  toLocal,
  toWorld,
  type CoverTemplate,
  type LocalFrame,
} from './population/placement.js';

const CEILING_H = STORY_HEIGHT_M; // 3.8m per floor
const WALL_T = 0.62;
const HALF_WALL = WALL_T * 0.5;
const CORNER_GAP = 0.025;
const DOOR_JAMB_GAP = 0.025;
const DOOR_DEPTH = 0.36;
const DOOR_HEIGHT = 3.25;
const BLAST_DOOR_W = 3.2;
const INTERIOR_DOOR_W = 3.2;
const CARGO_DOOR_W = 4.6;
const CORE_PORTAL_W = 3.6;
const SKYBRIDGE_CLEAR_W = 3.8;
const SKYBRIDGE_PARAPET_T = 0.52;

const INDOOR_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.6, depth: 1.2, visualHeight: 2.05 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.2, depth: 1.1, visualHeight: 1.95 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.8, depth: 1.05, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.2, depth: 1.0, visualHeight: 1.05 },
];

const ATRIUM_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 4.2, depth: 1.3, visualHeight: 1.15 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.4, depth: 2.4, visualHeight: 2.2 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.2, depth: 1.2, visualHeight: 1.1 },
];

const WAREHOUSE_INDOOR_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 5.2, depth: 2.2, visualHeight: 2.35 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.4, depth: 1.8, visualHeight: 2.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.2, visualHeight: 1.15 },
];

interface PrimaryTowerBounds {
  wing: MapColliderBlock;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  width: number;
  depth: number;
  centerU: number;
  centerV: number;
  worldFrame: LocalFrame;
  topY: number;
}

interface WingClusterCandidate {
  idKey: string;
  cityBlock: CityBlock;
  role: EnterableBuildingRole;
  wings: MapColliderBlock[];
  frame: LocalFrame;
  width: number;
  depth: number;
  area: number;
  meshId: string;
  displacedCoverIds: Set<string>;
  primaryTower: PrimaryTowerBounds | null;
  coreInBase: CoreLocalPlacement | null;
  score: number;
}

interface WallOpening {
  center: number;
  width: number;
  hasDoor: boolean;
  doorKind: DoorKind;
  isExterior: boolean;
  initiallyOpen: boolean;
  slideDir: 1 | -1;
}

interface ExteriorEntranceSpec {
  side: CardinalSide;
  offsetAlong: number;
  width: number;
  kind: DoorKind;
}

interface SharedPartitionEdge {
  key: string;
  rectA: FloorLocalRect;
  rectB: FloorLocalRect;
  axis: 'H' | 'V';
  coord: number;
  s0: number;
  s1: number;
  open: boolean;
  hasDoorLeaf: boolean;
  doorWidth: number;
}

export interface CarveEnterableResult {
  enterableBuildings: EnterableBuilding[];
  doors: MapDoor[];
  transits: EnterableTransitShaft[];
  walkableSkybridges: Skybridge[];
  lootSpawns: Array<{ x: number; z: number; tier: 1 | 2 | 3; floor?: number }>;
}

function makeFrame(cx: number, cz: number, rotY: number): LocalFrame {
  return {
    cx,
    cz,
    rotY,
    cos: Math.cos(rotY),
    sin: Math.sin(rotY),
  };
}

function paddedObbOverlap(a: OBB2D, b: OBB2D, pad: number): boolean {
  return obbsStrictOverlap(
    { ...a, halfW: a.halfW + pad * 0.5, halfD: a.halfD + pad * 0.5 },
    { ...b, halfW: b.halfW + pad * 0.5, halfD: b.halfD + pad * 0.5 },
    1e-3
  );
}

function makeSegmentOBB(a: Vec2, b: Vec2, width: number, shrinkEnds = 0): OBB2D | null {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const effLen = len - shrinkEnds * 2;
  if (effLen <= 0.4) return null;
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

  // Hollow walk-in core must fit inside BOTH 0F [-hw..hw, -hd..hd] and primaryTower (when present) with >= 4.2m ring corridor
  const refU0 = bestTower ? bestTower.u0 : -width * 0.5;
  const refU1 = bestTower ? bestTower.u1 : width * 0.5;
  const refV0 = bestTower ? bestTower.v0 : -depth * 0.5;
  const refV1 = bestTower ? bestTower.v1 : depth * 0.5;
  const refW = refU1 - refU0;
  const refD = refV1 - refV0;

  const minClearRing = FLOOR_CORRIDOR_W;
  if (refW < 7.6 + minClearRing * 2 || refD < 7.2 + minClearRing * 2) {
    return { primaryTower: bestTower, coreInBase: null };
  }

  const coreW = round2(clamp(refW * 0.28, 7.6, Math.min(10.2, refW - minClearRing * 2)));
  const coreD = round2(clamp(refD * 0.3, 7.2, Math.min(10.0, refD - minClearRing * 2)));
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
    coreInBase: {
      u: coreU,
      v: coreV,
      w: coreW,
      d: coreD,
      expressSide,
      stairSide,
    },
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

function collectBlockCandidates(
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
      if (role === 'WAREHOUSE' && cb.blockLayout === 'WAREHOUSE_YARD') {
        score += 1800;
      }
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

function selectHotSpotClusters(candidates: readonly WingClusterCandidate[]): WingClusterCandidate[] {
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

function findExteriorEntrances(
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
    const corners = getBlockCorners2D({ x: wp.x, z: wp.z, width: bw, depth: bd, rotationY: frame.rotY });
    for (const c of corners) {
      if (
        c.x < -HALF_SIZE + 9.0 ||
        c.x > HALF_SIZE - 9.0 ||
        c.z < -HALF_SIZE + 9.0 ||
        c.z > HALF_SIZE - 9.0
      ) {
        return { ok: false, hitCovers: [] };
      }
    }
    const apronObb = getBlockOBB({
      id: '_apron',
      meshId: 'demo_building',
      x: wp.x,
      z: wp.z,
      width: bw,
      depth: bd,
      visualHeight: 3.0,
      rotationY: frame.rotY,
      coverType: 'FULL_WALL',
    });
    for (const wObb of outsideWalls) {
      if (obbsStrictOverlap(apronObb, wObb, 1e-3)) {
        return { ok: false, hitCovers: [] };
      }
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

function findSharedEdges(rects: readonly FloorLocalRect[]): SharedPartitionEdge[] {
  const edges: SharedPartitionEdge[] = [];
  const eps = 0.08;

  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      if (Math.abs(a.v1 - b.v0) <= eps || Math.abs(b.v1 - a.v0) <= eps) {
        const coord = Math.abs(a.v1 - b.v0) <= eps ? (a.v1 + b.v0) * 0.5 : (b.v1 + a.v0) * 0.5;
        const s0 = Math.max(a.u0, b.u0);
        const s1 = Math.min(a.u1, b.u1);
        if (s1 - s0 >= 0.4) {
          edges.push({
            key: `e_${i}_${j}`,
            rectA: a,
            rectB: b,
            axis: 'H',
            coord: round2(coord),
            s0: round2(s0),
            s1: round2(s1),
            open: false,
            hasDoorLeaf: true,
            doorWidth: INTERIOR_DOOR_W,
          });
        }
      }
      if (Math.abs(a.u1 - b.u0) <= eps || Math.abs(b.u1 - a.u0) <= eps) {
        const coord = Math.abs(a.u1 - b.u0) <= eps ? (a.u1 + b.u0) * 0.5 : (b.u1 + a.u0) * 0.5;
        const s0 = Math.max(a.v0, b.v0);
        const s1 = Math.min(a.v1, b.v1);
        if (s1 - s0 >= 0.4) {
          edges.push({
            key: `e_${i}_${j}`,
            rectA: a,
            rectB: b,
            axis: 'V',
            coord: round2(coord),
            s0: round2(s0),
            s1: round2(s1),
            open: false,
            hasDoorLeaf: true,
            doorWidth: INTERIOR_DOOR_W,
          });
        }
      }
    }
  }
  return edges;
}

function connectRectGraph(
  rects: readonly FloorLocalRect[],
  edges: SharedPartitionEdge[],
  hw: number,
  hd: number,
  rng: Rng
): void {
  const connected = new Set<number>();
  const usableSpan = (e: SharedPartitionEdge): number => {
    const limLo = (e.axis === 'H' ? -hw : -hd) + WALL_T + CORNER_GAP;
    const limHi = (e.axis === 'H' ? hw : hd) - WALL_T - CORNER_GAP;
    return Math.min(e.s1 - CORNER_GAP, limHi) - Math.max(e.s0 + CORNER_GAP, limLo);
  };

  for (const e of edges) {
    if (e.rectA.isCorridor && e.rectB.isCorridor && usableSpan(e) >= 2.6) {
      e.open = true;
      e.hasDoorLeaf = false;
      e.doorWidth = round2(Math.max(2.6, usableSpan(e) - 0.1));
    }
  }

  for (const r of rects) {
    if (r.isCorridor) connected.add(r.id);
  }
  if (connected.size === 0 && rects.length > 0) {
    connected.add(rects[0].id);
  }

  const minDoorUsableSpan = INTERIOR_DOOR_W + 0.55;

  let progress = true;
  while (connected.size < rects.length && progress) {
    progress = false;
    const frontier = edges.filter((e) => {
      if (e.open) return false;
      if (usableSpan(e) < minDoorUsableSpan) return false;
      const aIn = connected.has(e.rectA.id);
      const bIn = connected.has(e.rectB.id);
      return aIn !== bIn;
    });
    if (frontier.length === 0) break;

    frontier.sort((a, b) => {
      const aCorr = a.rectA.isCorridor || a.rectB.isCorridor ? 1 : 0;
      const bCorr = b.rectA.isCorridor || b.rectB.isCorridor ? 1 : 0;
      if (aCorr !== bCorr) return bCorr - aCorr;
      return usableSpan(b) - usableSpan(a);
    });

    const chosen = frontier[0];
    chosen.open = true;
    chosen.hasDoorLeaf = true;
    chosen.doorWidth =
      chosen.rectA.kind === 'CARGO_HALL' || chosen.rectB.kind === 'CARGO_HALL'
        ? BLAST_DOOR_W
        : INTERIOR_DOOR_W;
    connected.add(chosen.rectA.id);
    connected.add(chosen.rectB.id);
    progress = true;
  }

  if (connected.size < rects.length) {
    let fallbackProgress = true;
    while (connected.size < rects.length && fallbackProgress) {
      fallbackProgress = false;
      for (const e of edges) {
        if (e.open || usableSpan(e) < 2.95) continue;
        const aIn = connected.has(e.rectA.id);
        const bIn = connected.has(e.rectB.id);
        if (aIn !== bIn) {
          e.open = true;
          e.hasDoorLeaf = true;
          e.doorWidth = 2.65;
          connected.add(e.rectA.id);
          connected.add(chosenRoomId(e));
          connected.add(e.rectB.id);
          fallbackProgress = true;
        }
      }
    }
  }

  for (const e of edges) {
    if (e.open) continue;
    if (usableSpan(e) < minDoorUsableSpan + 0.25) continue;
    const touchesCargoOrAtrium =
      e.rectA.kind === 'CARGO_HALL' ||
      e.rectB.kind === 'CARGO_HALL' ||
      e.rectA.kind === 'ATRIUM' ||
      e.rectB.kind === 'ATRIUM';
    const chance = touchesCargoOrAtrium ? 0.48 : 0.55;
    if (rng() < chance) {
      e.open = true;
      e.hasDoorLeaf = touchesCargoOrAtrium ? true : rng() < 0.86;
      e.doorWidth = INTERIOR_DOOR_W;
    }
  }
}

function chosenRoomId(e: SharedPartitionEdge): number {
  return e.rectA.id;
}

function emitSegmentedWall(
  frame: LocalFrame,
  axis: 'H' | 'V',
  coord: number,
  start: number,
  end: number,
  openings: readonly WallOpening[],
  bldgId: string,
  floor: number,
  wallMeshId: string,
  nextWallId: () => string,
  nextDoorId: () => string,
  commitWall: (blk: MapColliderBlock) => void,
  commitDoor: (door: MapDoor) => void
): void {
  if (end - start < 0.28) return;
  const sorted = [...openings]
    .filter((o) => o.center - o.width * 0.5 >= start + 0.1 && o.center + o.width * 0.5 <= end - 0.1)
    .sort((a, b) => a.center - b.center);

  let cursor = start;
  for (const op of sorted) {
    const gapStart = op.center - op.width * 0.5 - DOOR_JAMB_GAP;
    const gapEnd = op.center + op.width * 0.5 + DOOR_JAMB_GAP;

    if (gapStart - cursor >= 0.28) {
      const segLen = round2(gapStart - cursor);
      const mid = (cursor + gapStart) * 0.5;
      const wp = axis === 'H' ? toWorld(frame, mid, coord) : toWorld(frame, coord, mid);
      commitWall({
        id: nextWallId(),
        meshId: wallMeshId,
        x: wp.x,
        z: wp.z,
        width: axis === 'H' ? segLen : WALL_T,
        depth: axis === 'H' ? WALL_T : segLen,
        visualHeight: CEILING_H,
        rotationY: frame.rotY,
        coverType: 'FULL_WALL',
        ...(floor !== 0 ? { floor } : {}),
      });
    }

    if (op.hasDoor) {
      const dp = axis === 'H' ? toWorld(frame, op.center, coord) : toWorld(frame, coord, op.center);
      const doorRot = axis === 'H' ? frame.rotY : round2(frame.rotY + Math.PI * 0.5);
      commitDoor({
        id: nextDoorId(),
        buildingId: bldgId,
        floor,
        kind: op.doorKind,
        lockKind: 'NONE',
        x: dp.x,
        z: dp.z,
        width: op.width,
        depth: DOOR_DEPTH,
        visualHeight: DOOR_HEIGHT,
        rotationY: doorRot,
        slideDir: op.slideDir,
        isExterior: op.isExterior,
        initiallyOpen: op.initiallyOpen,
      });
    }

    cursor = Math.max(cursor, gapEnd);
  }

  if (end - cursor >= 0.28) {
    const segLen = round2(end - cursor);
    const mid = (cursor + end) * 0.5;
    const wp = axis === 'H' ? toWorld(frame, mid, coord) : toWorld(frame, coord, mid);
    commitWall({
      id: nextWallId(),
      meshId: wallMeshId,
      x: wp.x,
      z: wp.z,
      width: axis === 'H' ? segLen : WALL_T,
      depth: axis === 'H' ? WALL_T : segLen,
      visualHeight: CEILING_H,
      rotationY: frame.rotY,
      coverType: 'FULL_WALL',
      ...(floor !== 0 ? { floor } : {}),
    });
  }
}

function populateIndoorCoverAndLoot(
  bldgPrefix: string,
  floor: number,
  role: EnterableBuildingRole,
  frame: LocalFrame,
  rects: readonly FloorLocalRect[],
  doorLocals: ReadonlyArray<{ u: number; v: number; clearR: number }>,
  floorWallObbs: readonly OBB2D[],
  rng: Rng,
  commitCover: (blk: MapColliderBlock) => void,
  commitLoot: (ls: { x: number; z: number; tier: 1 | 2 | 3; floor?: number }) => void
): void {
  let covSeq = 1;
  const placedCoverObbs: OBB2D[] = [];

  const isClear = (lu: number, lv: number, w: number, d: number, rotOff: number, wallPad = 3.55): boolean => {
    const rCheck = Math.hypot(w, d) * 0.5;
    for (const dl of doorLocals) {
      if (Math.hypot(lu - dl.u, lv - dl.v) < dl.clearR + rCheck) return false;
    }
    const wp = toWorld(frame, lu, lv);
    const candObb = getBlockOBB({
      id: '_icov',
      meshId: 'demo_cover_low',
      x: wp.x,
      z: wp.z,
      width: w,
      depth: d,
      visualHeight: 1.2,
      rotationY: frame.rotY + rotOff,
      coverType: 'LOW_COVER',
    });
    for (const wObb of floorWallObbs) {
      if (paddedObbOverlap(candObb, wObb, wallPad)) return false;
    }
    for (const pObb of placedCoverObbs) {
      if (paddedObbOverlap(candObb, pObb, 3.55)) return false;
    }
    return true;
  };

  let lootCountOnFloor = 0;
  const maxLootOnFloor = floor > 1 ? 3 : 2;
  const baseTier: 1 | 2 | 3 = floor > 1 ? 3 : floor === 1 ? 2 : role === 'COMPOUND_HQ' ? 2 : 1;

  for (const r of rects) {
    const spanU = r.u1 - r.u0;
    const spanV = r.v1 - r.v0;
    const midU = (r.u0 + r.u1) * 0.5;
    const midV = (r.v0 + r.v1) * 0.5;

    if (r.kind === 'CARGO_HALL' && spanU >= 13 && spanV >= 13) {
      const rowsAlongU = spanU >= spanV;
      const along = rowsAlongU ? spanU : spanV;
      const across = rowsAlongU ? spanV : spanU;
      const stepAlong = 8.2;
      const stepAcross = 6.2;
      const nAlong = Math.min(4, Math.max(1, Math.floor((along - 6.0) / stepAlong)));
      const nAcross = Math.min(3, Math.max(1, Math.floor((across - 6.0) / stepAcross)));

      for (let ia = 0; ia < nAlong; ia++) {
        const offA = -((nAlong - 1) * stepAlong) * 0.5 + ia * stepAlong;
        for (let ic = 0; ic < nAcross; ic++) {
          if (rng() < 0.25) continue;
          const offC = -((nAcross - 1) * stepAcross) * 0.5 + ic * stepAcross;
          const lu = midU + (rowsAlongU ? offA : offC);
          const lv = midV + (rowsAlongU ? offC : offA);
          const tmpl = pick(WAREHOUSE_INDOOR_TEMPLATES, rng);
          const rotOff = rowsAlongU ? 0 : Math.PI * 0.5;
          if (!isClear(lu, lv, tmpl.width, tmpl.depth, rotOff)) continue;
          const wp = toWorld(frame, lu, lv);
          const cand: MapColliderBlock = {
            id: `${bldgPrefix}_f${floor}_icov_${covSeq++}`,
            meshId: tmpl.meshId,
            x: wp.x,
            z: wp.z,
            width: tmpl.width,
            depth: tmpl.depth,
            visualHeight: tmpl.visualHeight,
            rotationY: round2(frame.rotY + rotOff),
            coverType: tmpl.coverType,
            ...(floor !== 0 ? { floor } : {}),
          };
          placedCoverObbs.push(getBlockOBB(cand));
          commitCover(cand);
        }
      }
      continue;
    }

    // Spacious Corporate Atrium / Grand Lobby reception desk & pillar islands
    if (r.kind === 'ATRIUM' && spanU >= 14 && spanV >= 11) {
      const alongU = spanU >= spanV;
      const spanLong = alongU ? spanU : spanV;
      const slots = spanLong >= 28 ? [-spanLong * 0.24, spanLong * 0.24] : [0];
      for (const s of slots) {
        const lu = midU + (alongU ? s : 0);
        const lv = midV + (alongU ? 0 : s);
        const tmpl = pick(ATRIUM_COVER_TEMPLATES, rng);
        const rotOff = alongU ? 0 : Math.PI * 0.5;
        if (!isClear(lu, lv, tmpl.width, tmpl.depth, rotOff, 3.85)) continue;
        const wp = toWorld(frame, lu, lv);
        const cand: MapColliderBlock = {
          id: `${bldgPrefix}_f${floor}_icov_${covSeq++}`,
          meshId: tmpl.meshId,
          x: wp.x,
          z: wp.z,
          width: tmpl.width,
          depth: tmpl.depth,
          visualHeight: tmpl.visualHeight,
          rotationY: round2(frame.rotY + rotOff),
          coverType: tmpl.coverType,
          ...(floor !== 0 ? { floor } : {}),
        };
        placedCoverObbs.push(getBlockOBB(cand));
        commitCover(cand);
      }
      continue;
    }

    if (r.isCorridor) continue;

    let placedPropAtMid = false;
    if (spanU >= 9.6 && spanV >= 9.2 && rng() >= 0.22) {
      const tmpl = pick(INDOOR_COVER_TEMPLATES, rng);
      const rotOff = spanU >= spanV ? 0 : Math.PI * 0.5;
      if (isClear(midU, midV, tmpl.width, tmpl.depth, rotOff)) {
        const wp = toWorld(frame, midU, midV);
        const cand: MapColliderBlock = {
          id: `${bldgPrefix}_f${floor}_icov_${covSeq++}`,
          meshId: tmpl.meshId,
          x: wp.x,
          z: wp.z,
          width: tmpl.width,
          depth: tmpl.depth,
          visualHeight: tmpl.visualHeight,
          rotationY: round2(frame.rotY + rotOff),
          coverType: tmpl.coverType,
          ...(floor !== 0 ? { floor } : {}),
        };
        placedCoverObbs.push(getBlockOBB(cand));
        commitCover(cand);
        placedPropAtMid = true;
      }
    }

    const highValueRoom =
      r.kind === 'VAULT_HALL' || r.kind === 'LAB' || r.kind === 'SERVER_BAY' || r.kind === 'SECURITY';
    if (lootCountOnFloor < maxLootOnFloor && (highValueRoom || rng() < 0.45) && spanU >= 7.2 && spanV >= 7.2) {
      const lU = placedPropAtMid ? midU + (spanU >= spanV ? 2.2 : 0) : midU;
      const lV = placedPropAtMid ? midV + (spanU >= spanV ? 0 : 2.2) : midV;
      if (isClear(lU, lV, 0.9, 0.9, 0, 1.4)) {
        const wp = toWorld(frame, lU, lV);
        commitLoot({
          x: wp.x,
          z: wp.z,
          tier: highValueRoom ? baseTier : (Math.max(1, baseTier - 1) as 1 | 2 | 3),
          ...(floor !== 0 ? { floor } : {}),
        });
        lootCountOnFloor++;
      }
    }
  }
}

interface HighSkybridgePairing {
  candAIdx: number;
  candBIdx: number;
  sharedFloor: number;
  sideA: CardinalSide;
  offsetA: number;
  facePtA: Vec2;
  sideB: CardinalSide;
  offsetB: number;
  facePtB: Vec2;
  nx: number;
  nz: number;
  span: number;
  endInset: number;
  rotationY: number;
}

function getLocalFrameFaces(
  frame: LocalFrame,
  width: number,
  depth: number
): Array<{ side: CardinalSide; cx: number; cz: number; nx: number; nz: number; tx: number; tz: number; span: number }> {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  // Local +U -> (cos, -sin), Local +V -> (sin, cos)
  const ux = frame.cos;
  const uz = -frame.sin;
  const vx = frame.sin;
  const vz = frame.cos;
  return [
    { side: 'N', cx: frame.cx - vx * hd, cz: frame.cz - vz * hd, nx: -vx, nz: -vz, tx: ux, tz: uz, span: width },
    { side: 'S', cx: frame.cx + vx * hd, cz: frame.cz + vz * hd, nx: vx, nz: vz, tx: ux, tz: uz, span: width },
    { side: 'W', cx: frame.cx - ux * hw, cz: frame.cz - uz * hw, nx: -ux, nz: -uz, tx: vx, tz: vz, span: depth },
    { side: 'E', cx: frame.cx + ux * hw, cz: frame.cz + uz * hw, nx: ux, nz: uz, tx: vx, tz: vz, span: depth },
  ];
}

function pairWalkableHighSkybridges(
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
        // Require nearly parallel opposing tower faces (<= ~6 deg) so parapet ends stay < 0.42m from both facades without overlapping
        if (faceDot > -0.9945) continue;
        const angleRad = Math.acos(clamp(-faceDot, 0, 1));
        const endInset = round2((SKYBRIDGE_CLEAR_W * 0.5 + SKYBRIDGE_PARAPET_T) * Math.sin(angleRad) + 0.12);

        const relX = fB.cx - fA.cx;
        const relZ = fB.cz - fA.cz;
        const perp = relX * fA.nx + relZ * fA.nz;
        if (perp < 4.4 || perp > 26.0) continue;

        const alignSign = fA.tx * fB.tx + fA.tz * fB.tz >= 0 ? 1 : -1;
        const latB = relX * fA.tx + relZ * fA.tz;
        const hwB = fB.span * 0.5 - cornerMargin;
        const ovLo = Math.max(-hwA, latB - hwB);
        const ovHi = Math.min(hwA, latB + hwB);
        if (ovHi < ovLo) continue;

        const offsetA = round2((ovLo + ovHi) * 0.5);
        const facePtA: Vec2 = {
          x: fA.cx + fA.tx * offsetA,
          z: fA.cz + fA.tz * offsetA,
        };
        const span = ((fB.cx - facePtA.x) * fB.nx + (fB.cz - facePtA.z) * fB.nz) / faceDot;
        if (span < 4.4 || span > 26.0) continue;

        const facePtB: Vec2 = {
          x: facePtA.x + fA.nx * span,
          z: facePtA.z + fA.nz * span,
        };
        const offsetB = round2((facePtB.x - fB.cx) * fB.tx + (facePtB.z - fB.cz) * fB.tz);
        if (Math.abs(offsetB) > hwB + 0.15) continue;
        void alignSign;

        const bridgeObb = makeSegmentOBB(
          facePtA,
          facePtB,
          SKYBRIDGE_CLEAR_W + SKYBRIDGE_PARAPET_T * 2 + 0.6,
          0.35
        );
        if (!bridgeObb) continue;

        // Verify no third tall building (or stepped wing of A/B taller than elevY - 1.5m) blocks the bridge span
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

  // Pass 1: Connect already-selected tall enterable towers if adjacent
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

  // Pass 2: Promote up to 1-2 adjacent tall CIVIC_PODIUM neighbor towers (keeping total enterables <= 9 and compound HQ count unchanged)
  const selectedKeys = new Set(selected.map((s) => s.idKey));
  for (let i = 0; i < selected.length; i++) {
    if (pairedIndices.has(i) || pairings.length >= 2 || selected.length >= 9) break;
    const cA = selected[i];
    if (!cA.primaryTower || cA.primaryTower.topY < 58) continue;

    let bestPromo: { cand: WingClusterCandidate; match: HighSkybridgePairing & { score: number } } | null = null;
    for (const candB of allCandidates) {
      if (selectedKeys.has(candB.idKey) || !validCandKeys.has(candB.idKey)) continue;
      // Only promote street CIVIC_PODIUM towers so COMPOUND_HQ 1-per-compound invariant always holds
      if (candB.role !== 'CIVIC_PODIUM') continue;
      // Ensure 0F footprints don't interfere with each other
      const obbA = getBlockOBB({
        id: '_a',
        meshId: cA.meshId,
        x: cA.frame.cx,
        z: cA.frame.cz,
        width: cA.width,
        depth: cA.depth,
        visualHeight: CEILING_H,
        rotationY: cA.frame.rotY,
        coverType: 'FULL_WALL',
      });
      const obbB = getBlockOBB({
        id: '_b',
        meshId: candB.meshId,
        x: candB.frame.cx,
        z: candB.frame.cz,
        width: candB.width,
        depth: candB.depth,
        visualHeight: CEILING_H,
        rotationY: candB.frame.rotY,
        coverType: 'FULL_WALL',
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
      const finalizedMatch: HighSkybridgePairing = { ...bestPromo.match, candBIdx: newIdx };
      pairings.push(finalizedMatch);
      pairedIndices.add(i);
      pairedIndices.add(newIdx);
    }
  }

  return pairings;
}

/**
 * Post-population worldgen pass: converts selected hot-spot buildings into multi-floor 1:1 enterable
 * complexes (`0F` Grand Lobby / Security Labyrinth / Warehouse Cargo, `1F` Podium Operations,
 * and `14F-36F` High-Altitude Express Floors linked by physical walk-in Elevator Cabs, Stairwell Landings,
 * and Walkable High-Altitude Skybridges).
 */
export function carveEnterableBuildings(
  cityBlocks: readonly CityBlock[],
  plazas: readonly CivicPlaza[],
  boulevards: readonly BoulevardCorridor[],
  rng: Rng,
  blocks: MapColliderBlock[]
): CarveEnterableResult {
  const candidates = collectBlockCandidates(cityBlocks, plazas, boulevards, blocks, rng);

  // Pre-verify which candidates have >= 2 valid 0F exterior street/courtyard entrances
  const precomputedEntrances = new Map<
    string,
    { entrances: ExteriorEntranceSpec[]; clearCoverIds: Set<string>; plan0F: ReturnType<typeof chooseFloorVariant> }
  >();
  for (const cand of candidates) {
    const hw = cand.width * 0.5;
    const hd = cand.depth * 0.5;
    const wingIdSet = new Set(cand.wings.map((w) => w.id));
    const outsideWalls: OBB2D[] = [];
    const outsideCovers: Array<{ id: string; obb: OBB2D }> = [];
    for (const blk of blocks) {
      if (wingIdSet.has(blk.id) || cand.displacedCoverIds.has(blk.id)) continue;
      if (blk.coverType === 'DECOR_ONLY') continue;
      if (
        Math.hypot(blk.x - cand.frame.cx, blk.z - cand.frame.cz) >
        Math.hypot(hw, hd) + Math.max(blk.width, blk.depth) + 12
      ) {
        continue;
      }
      const obb = getBlockOBB(blk);
      if (blk.coverType === 'FULL_WALL') outsideWalls.push(obb);
      else outsideCovers.push({ id: blk.id, obb });
    }

    const plan0F = chooseFloorVariant({
      floor: 0,
      width: cand.width,
      depth: cand.depth,
      role: cand.role,
      core: cand.coreInBase,
      rng,
    });
    const clearCoverIds = new Set<string>(cand.displacedCoverIds);
    const entrances = findExteriorEntrances(
      cand.frame,
      cand.width,
      cand.depth,
      cand.role,
      outsideWalls,
      outsideCovers,
      plan0F.preferredDoorSlots,
      clearCoverIds
    );
    if (entrances.length >= 2) {
      precomputedEntrances.set(cand.idKey, { entrances, clearCoverIds, plan0F });
    }
  }

  const validCandKeys = new Set(precomputedEntrances.keys());
  const validCandidates = candidates.filter((c) => validCandKeys.has(c.idKey));
  const selected = selectHotSpotClusters(validCandidates);

  // Pair adjacent tall towers for walkable high-altitude skybridges
  const highSkybridgePairings = pairWalkableHighSkybridges(
    selected,
    validCandidates,
    validCandKeys,
    blocks,
    rng
  );

  const highFloorOverrideByIdx = new Map<number, number>();
  const skybridgePortalsByIdx = new Map<number, Array<SkybridgePortalSlot & { pairIdx: number; end: 'A' | 'B' }>>();
  highSkybridgePairings.forEach((pair, pIdx) => {
    highFloorOverrideByIdx.set(pair.candAIdx, pair.sharedFloor);
    highFloorOverrideByIdx.set(pair.candBIdx, pair.sharedFloor);
    const listA = skybridgePortalsByIdx.get(pair.candAIdx) ?? [];
    listA.push({ side: pair.sideA, offsetAlong: pair.offsetA, width: BLAST_DOOR_W, pairIdx: pIdx, end: 'A' });
    skybridgePortalsByIdx.set(pair.candAIdx, listA);
    const listB = skybridgePortalsByIdx.get(pair.candBIdx) ?? [];
    listB.push({ side: pair.sideB, offsetAlong: pair.offsetB, width: BLAST_DOOR_W, pairIdx: pIdx, end: 'B' });
    skybridgePortalsByIdx.set(pair.candBIdx, listB);
  });

  // Remove all displaced solid 0F building wings & cleared doorstep props upfront so neighbors never collide
  const allRemoveIds = new Set<string>();
  for (const cand of selected) {
    for (const w of cand.wings) allRemoveIds.add(w.id);
    const pre = precomputedEntrances.get(cand.idKey)!;
    for (const cid of pre.clearCoverIds) allRemoveIds.add(cid);
  }
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (allRemoveIds.has(blocks[i].id)) {
      blocks.splice(i, 1);
    }
  }

  const enterableBuildings: EnterableBuilding[] = [];
  const allDoors: MapDoor[] = [];
  const allTransits: EnterableTransitShaft[] = [];
  const lootSpawns: Array<{ x: number; z: number; tier: 1 | 2 | 3; floor?: number }> = [];
  const ebIdBySelectedIdx = new Map<number, string>();
  const skybridgeDoorIdsByPair = new Map<number, { doorA?: string; doorB?: string }>();

  for (let bIdx = 0; bIdx < selected.length; bIdx++) {
    const cand = selected[bIdx];
    const pre = precomputedEntrances.get(cand.idKey);
    if (!pre) continue;

    const { cityBlock: cb, frame, width, depth, role, primaryTower, coreInBase } = cand;
    const ebId = `ent_${cb.id}_${bIdx + 1}`;
    ebIdBySelectedIdx.set(bIdx, ebId);
    const idPrefix = cb.archetype === 'COMPOUND' ? `${cb.id}_hq_ent${bIdx + 1}` : `${cb.id}_bldg_ent${bIdx + 1}`;

    let highFloor: number | null = null;
    const forcedHigh = highFloorOverrideByIdx.get(bIdx);
    if (forcedHigh !== undefined) {
      highFloor = forcedHigh;
    } else if (role !== 'WAREHOUSE' && coreInBase !== null && primaryTower && primaryTower.topY >= 58.0) {
      const maxPossible = Math.min(36, Math.floor((primaryTower.topY - 5.0) / CEILING_H));
      if (maxPossible >= 14) {
        const minRoll = maxPossible >= 24 ? 24 : Math.max(14, maxPossible - 3);
        highFloor = Math.round(randRange(rng, minRoll, maxPossible));
      }
    }

    // Dual-chamber core (Elevator + Stairs) requires coreD >= 9.4m so both chambers exceed 3.75m clear depth for 2.0m nav clearance
    const canFitDualCoreChambers = coreInBase !== null && coreInBase.d >= 9.4 && coreInBase.w >= 8.0;
    const allWingsSupport1F = cand.wings.every((w) => w.visualHeight >= 8.8);
    const towerSupports1F = primaryTower !== null && primaryTower.topY >= 12.0;
    const has1F =
      role !== 'WAREHOUSE' &&
      coreInBase !== null &&
      (allWingsSupport1F || towerSupports1F) &&
      (highFloor === null || canFitDualCoreChambers);
    const fullFootprint1F = allWingsSupport1F;

    const buildingFloorNums: number[] = [0];
    if (has1F) buildingFloorNums.push(1);
    if (highFloor !== null) buildingFloorNums.push(highFloor);

    const hasElevator = highFloor !== null;
    const hasStairs = has1F;
    const dualShaftCore = hasElevator && hasStairs;
    const elevatorFloors = hasElevator ? [...buildingFloorNums] : [];
    const stairFloors = hasStairs ? [0, 1] : [];

    let wallSeq = 1;
    let doorSeq = 1;
    const wallBlockIds: string[] = [];
    const doorIds: string[] = [];
    const buildingDoors: MapDoor[] = [];
    const floorPlans: EnterableFloorPlan[] = [];
    const buildingTransits: EnterableTransitShaft[] = [];

    const coreMeshId = role === 'COMPOUND_HQ' ? 'enterable_core_hq' : 'enterable_core';

    // Record vertical transit shafts & core metadata in world space
    let coreMeta: EnterableCore | undefined;
    if (coreInBase) {
      const coreWorld = toWorld(frame, coreInBase.u, coreInBase.v);
      const cHD = coreInBase.d * 0.5;
      const chamberClearW = round2(coreInBase.w - WALL_T * 2);
      const chamberClearD = dualShaftCore
        ? round2(cHD - WALL_T - HALF_WALL)
        : round2(coreInBase.d - WALL_T * 2);
      const chamberOffsetV = dualShaftCore ? round2((HALF_WALL + (cHD - WALL_T)) * 0.5) : 0;

      if (hasElevator) {
        const elevSign = coreInBase.expressSide === 'S' ? 1 : -1;
        const elevWorld = toWorld(frame, coreInBase.u, coreInBase.v + elevSign * chamberOffsetV);
        const elevShaft: EnterableTransitShaft = {
          id: `${ebId}_lift`,
          buildingId: ebId,
          kind: 'ELEVATOR',
          x: elevWorld.x,
          z: elevWorld.z,
          width: chamberClearW,
          depth: chamberClearD,
          rotationY: frame.rotY,
          doorSide: coreInBase.expressSide,
          floors: elevatorFloors,
        };
        buildingTransits.push(elevShaft);
        allTransits.push(elevShaft);
      }

      if (hasStairs) {
        const stairSign = coreInBase.stairSide === 'S' ? 1 : -1;
        const stairWorld = toWorld(frame, coreInBase.u, coreInBase.v + stairSign * chamberOffsetV);
        const stairShaft: EnterableTransitShaft = {
          id: `${ebId}_stairs`,
          buildingId: ebId,
          kind: 'STAIRS',
          x: stairWorld.x,
          z: stairWorld.z,
          width: chamberClearW,
          depth: chamberClearD,
          rotationY: frame.rotY,
          doorSide: coreInBase.stairSide,
          floors: stairFloors,
        };
        buildingTransits.push(stairShaft);
        allTransits.push(stairShaft);
      }

      coreMeta = {
        id: `${idPrefix}_core`,
        x: coreWorld.x,
        z: coreWorld.z,
        width: coreInBase.w,
        depth: coreInBase.d,
        visualHeight: CEILING_H,
        rotationY: frame.rotY,
        expressDoorSide: coreInBase.expressSide,
        ...(hasStairs ? { stairDoorSide: coreInBase.stairSide } : {}),
        floors: buildingFloorNums,
      };
    }

    // Emit each active floor (0F, optional 1F, optional highFloor)
    for (const flNum of buildingFloorNums) {
      const useTowerFootprint =
        (flNum === 1 && !fullFootprint1F && primaryTower !== null) ||
        (flNum > 1 && primaryTower !== null);
      const flFrame = useTowerFootprint ? primaryTower!.worldFrame : frame;
      const flW = useTowerFootprint ? primaryTower!.width : width;
      const flD = useTowerFootprint ? primaryTower!.depth : depth;
      const fhw = flW * 0.5;
      const fhd = flD * 0.5;

      const flCore: CoreLocalPlacement | null = coreInBase
        ? {
            ...coreInBase,
            u: useTowerFootprint ? round2(coreInBase.u - primaryTower!.centerU) : coreInBase.u,
            v: useTowerFootprint ? round2(coreInBase.v - primaryTower!.centerV) : coreInBase.v,
          }
        : null;

      const sbPortalsOnFloor =
        flNum === highFloor ? (skybridgePortalsByIdx.get(bIdx) ?? []) : [];

      const plan =
        flNum === 0
          ? pre.plan0F
          : chooseFloorVariant({
              floor: flNum,
              width: flW,
              depth: flD,
              role,
              core: flCore,
              skybridgePortals: sbPortalsOnFloor,
              rng,
            });

      const floorWallObbs: OBB2D[] = [];
      const floorDoors: MapDoor[] = [];
      const doorLocals: Array<{ u: number; v: number; clearR: number }> = [];

      const commitWall = (blk: MapColliderBlock): void => {
        blocks.push(blk);
        wallBlockIds.push(blk.id);
        floorWallObbs.push(getBlockOBB(blk));
      };

      const commitDoor = (door: MapDoor): void => {
        allDoors.push(door);
        buildingDoors.push(door);
        floorDoors.push(door);
        doorIds.push(door.id);
        const loc = toLocal(flFrame, door.x, door.z);
        doorLocals.push({ u: loc.x, v: loc.z, clearR: door.width * 0.5 + 1.8 });
      };

      const nextWallId = (): string => `${idPrefix}_f${flNum}_w_${wallSeq++}`;
      const nextDoorId = (): string => `${ebId}_f${flNum}_door_${doorSeq++}`;

      const edges = findSharedEdges(plan.rects);
      connectRectGraph(plan.rects, edges, fhw, fhd, rng);

      const perpWallHitsOnSide = (side: CardinalSide, coord: number, halfSpan: number): boolean => {
        for (const e of edges) {
          if (e.open && !e.hasDoorLeaf && e.rectA.isCorridor && e.rectB.isCorridor) continue;
          if ((side === 'N' || side === 'S') && e.axis === 'V') {
            const touchesFace = side === 'N' ? Math.abs(e.s0 - -fhd) < 0.2 : Math.abs(e.s1 - fhd) < 0.2;
            if (touchesFace && Math.abs(e.coord - coord) < halfSpan + HALF_WALL + 0.35) return true;
          }
          if ((side === 'W' || side === 'E') && e.axis === 'H') {
            const touchesFace = side === 'W' ? Math.abs(e.s0 - -fhw) < 0.2 : Math.abs(e.s1 - fhw) < 0.2;
            if (touchesFace && Math.abs(e.coord - coord) < halfSpan + HALF_WALL + 0.35) return true;
          }
        }
        return false;
      };

      // Safeguard fixed high-altitude skybridge portals: merge any interior partition T-junction that lands on a bridge door
      for (const sbp of sbPortalsOnFloor) {
        for (const e of edges) {
          if ((sbp.side === 'N' || sbp.side === 'S') && e.axis === 'V') {
            const touchesFace = sbp.side === 'N' ? Math.abs(e.s0 - -fhd) < 0.2 : Math.abs(e.s1 - fhd) < 0.2;
            if (touchesFace && Math.abs(e.coord - sbp.offsetAlong) < sbp.width * 0.5 + HALF_WALL + 0.45) {
              e.open = true;
              e.hasDoorLeaf = false;
              e.rectA.isCorridor = true;
              e.rectB.isCorridor = true;
            }
          }
          if ((sbp.side === 'W' || sbp.side === 'E') && e.axis === 'H') {
            const touchesFace = sbp.side === 'W' ? Math.abs(e.s0 - -fhw) < 0.2 : Math.abs(e.s1 - fhw) < 0.2;
            if (touchesFace && Math.abs(e.coord - sbp.offsetAlong) < sbp.width * 0.5 + HALF_WALL + 0.45) {
              e.open = true;
              e.hasDoorLeaf = false;
              e.rectA.isCorridor = true;
              e.rectB.isCorridor = true;
            }
          }
        }
      }

      // Build perimeter openings (0F street entrances OR high-altitude skybridge airlock doors; 1F perimeter is fully enclosed)
      const perimeterEntrances: Array<ExteriorEntranceSpec & { pairIdx?: number; end?: 'A' | 'B' }> = [];
      if (flNum === 0) {
        for (const ent of pre.entrances) {
          let off = ent.offsetAlong;
          if (perpWallHitsOnSide(ent.side, off, ent.width * 0.5)) {
            const sideRects = plan.rects.filter((r) =>
              ent.side === 'N'
                ? Math.abs(r.v0 - -fhd) < 0.15 && r.u1 - r.u0 >= ent.width + 1.4
                : ent.side === 'S'
                  ? Math.abs(r.v1 - fhd) < 0.15 && r.u1 - r.u0 >= ent.width + 1.4
                  : ent.side === 'W'
                    ? Math.abs(r.u0 - -fhw) < 0.15 && r.v1 - r.v0 >= ent.width + 1.4
                    : Math.abs(r.u1 - fhw) < 0.15 && r.v1 - r.v0 >= ent.width + 1.4
            );
            if (sideRects.length > 0) {
              sideRects.sort((a, b) => {
                const ca = ent.side === 'N' || ent.side === 'S' ? (a.u0 + a.u1) * 0.5 : (a.v0 + a.v1) * 0.5;
                const cbMid = ent.side === 'N' || ent.side === 'S' ? (b.u0 + b.u1) * 0.5 : (b.v0 + b.v1) * 0.5;
                return Math.abs(ca - off) - Math.abs(cbMid - off);
              });
              const bestR = sideRects[0];
              off = round2(
                ent.side === 'N' || ent.side === 'S' ? (bestR.u0 + bestR.u1) * 0.5 : (bestR.v0 + bestR.v1) * 0.5
              );
            }
          }
          perimeterEntrances.push({ ...ent, offsetAlong: off });
        }
      } else {
        for (const sbp of sbPortalsOnFloor) {
          perimeterEntrances.push({
            side: sbp.side,
            offsetAlong: sbp.offsetAlong,
            width: sbp.width,
            kind: 'BLAST_DOOR',
            pairIdx: sbp.pairIdx,
            end: sbp.end,
          });
        }
      }

      // 1. Emit Hollow Walk-In Core (or solid core if single-floor core with no transits)
      const extraCoreRooms: EnterableRoom[] = [];
      if (flCore) {
        const hasElevHere = hasElevator && elevatorFloors.includes(flNum);
        const hasStairsHere = hasStairs && stairFloors.includes(flNum);

        if (!hasElevHere && !hasStairsHere) {
          const coreWp = toWorld(flFrame, flCore.u, flCore.v);
          commitWall({
            id: nextWallId(),
            meshId: coreMeshId,
            x: coreWp.x,
            z: coreWp.z,
            width: flCore.w,
            depth: flCore.d,
            visualHeight: CEILING_H,
            rotationY: flFrame.rotY,
            coverType: 'FULL_WALL',
            ...(flNum !== 0 ? { floor: flNum } : {}),
          });
        } else {
          const cHW = flCore.w * 0.5;
          const cHD = flCore.d * 0.5;
          const cNorthV = round2(flCore.v - cHD + HALF_WALL);
          const cSouthV = round2(flCore.v + cHD - HALF_WALL);
          const cWestU = round2(flCore.u - cHW + HALF_WALL);
          const cEastU = round2(flCore.u + cHW - HALF_WALL);

          const northOpen =
            (flCore.expressSide === 'N' && hasElevHere) || (flCore.stairSide === 'N' && hasStairsHere);
          const southOpen =
            (flCore.expressSide === 'S' && hasElevHere) || (flCore.stairSide === 'S' && hasStairsHere);

          const northOps: WallOpening[] = northOpen
            ? [
                {
                  center: flCore.u,
                  width: CORE_PORTAL_W,
                  hasDoor: false,
                  doorKind: 'BLAST_DOOR',
                  isExterior: false,
                  initiallyOpen: true,
                  slideDir: 1,
                },
              ]
            : [];
          const southOps: WallOpening[] = southOpen
            ? [
                {
                  center: flCore.u,
                  width: CORE_PORTAL_W,
                  hasDoor: false,
                  doorKind: 'BLAST_DOOR',
                  isExterior: false,
                  initiallyOpen: true,
                  slideDir: 1,
                },
              ]
            : [];

          emitSegmentedWall(
            flFrame, 'H', cNorthV, flCore.u - cHW, flCore.u + cHW, northOps,
            ebId, flNum, coreMeshId, nextWallId, nextDoorId, commitWall, commitDoor
          );
          emitSegmentedWall(
            flFrame, 'H', cSouthV, flCore.u - cHW, flCore.u + cHW, southOps,
            ebId, flNum, coreMeshId, nextWallId, nextDoorId, commitWall, commitDoor
          );
          emitSegmentedWall(
            flFrame, 'V', cWestU, flCore.v - cHD + WALL_T + CORNER_GAP, flCore.v + cHD - WALL_T - CORNER_GAP, [],
            ebId, flNum, coreMeshId, nextWallId, nextDoorId, commitWall, commitDoor
          );
          emitSegmentedWall(
            flFrame, 'V', cEastU, flCore.v - cHD + WALL_T + CORNER_GAP, flCore.v + cHD - WALL_T - CORNER_GAP, [],
            ebId, flNum, coreMeshId, nextWallId, nextDoorId, commitWall, commitDoor
          );
          if (dualShaftCore) {
            // Internal center shaft divider separating Elevator Cab from Stairwell Landing
            emitSegmentedWall(
              flFrame, 'H', flCore.v, flCore.u - cHW + WALL_T + CORNER_GAP, flCore.u + cHW - WALL_T - CORNER_GAP, [],
              ebId, flNum, coreMeshId, nextWallId, nextDoorId, commitWall, commitDoor
            );
          }

          const chamberClearW = round2(flCore.w - WALL_T * 2);
          const chamberClearD = dualShaftCore
            ? round2(cHD - WALL_T - HALF_WALL)
            : round2(flCore.d - WALL_T * 2);
          const chamberOffsetV = dualShaftCore ? round2((HALF_WALL + (cHD - WALL_T)) * 0.5) : 0;

          if (northOpen) {
            doorLocals.push({ u: flCore.u, v: cNorthV, clearR: 3.1 });
            const wp = toWorld(flFrame, flCore.u, flCore.v - chamberOffsetV);
            extraCoreRooms.push({
              id: `${ebId}_f${flNum}_${flCore.expressSide === 'N' ? 'cab' : 'stair'}`,
              kind: flCore.expressSide === 'N' ? 'ELEVATOR_CAB' : 'STAIR_LANDING',
              x: wp.x,
              z: wp.z,
              width: chamberClearW,
              depth: chamberClearD,
              rotationY: flFrame.rotY,
            });
          }
          if (southOpen) {
            doorLocals.push({ u: flCore.u, v: cSouthV, clearR: 3.1 });
            const wp = toWorld(flFrame, flCore.u, flCore.v + chamberOffsetV);
            extraCoreRooms.push({
              id: `${ebId}_f${flNum}_${flCore.expressSide === 'S' ? 'cab' : 'stair'}`,
              kind: flCore.expressSide === 'S' ? 'ELEVATOR_CAB' : 'STAIR_LANDING',
              x: wp.x,
              z: wp.z,
              width: chamberClearW,
              depth: chamberClearD,
              rotationY: flFrame.rotY,
            });
          }
        }
      }

      // 2. Emit 4 Outer Perimeter Walls for this floor
      const northCoord = round2(-fhd + HALF_WALL);
      const southCoord = round2(fhd - HALF_WALL);
      const westCoord = round2(-fhw + HALF_WALL);
      const eastCoord = round2(fhw - HALF_WALL);

      const emitPerimeterSide = (
        side: CardinalSide,
        axis: 'H' | 'V',
        coord: number,
        start: number,
        end: number
      ): void => {
        const sideEnts = perimeterEntrances.filter((e) => e.side === side);
        const ops: WallOpening[] = sideEnts.map((e, idx) => ({
          center: e.offsetAlong,
          width: e.width,
          hasDoor: true,
          doorKind: e.kind,
          isExterior: true,
          initiallyOpen: flNum === 0 ? rng() < 0.28 : rng() < 0.35,
          slideDir: idx % 2 === 0 ? 1 : -1,
        }));
        const beforeCount = floorDoors.length;
        emitSegmentedWall(
          flFrame, axis, coord, start, end, ops,
          ebId, flNum, 'enterable_wall', nextWallId, nextDoorId, commitWall, commitDoor
        );
        // Record door IDs for walkable skybridge portals
        const sortedEnts = [...sideEnts].sort((a, b) => a.offsetAlong - b.offsetAlong);
        for (let di = 0; di < sortedEnts.length; di++) {
          const ent = sortedEnts[di];
          const emittedDoor = floorDoors[beforeCount + di];
          if (ent.pairIdx !== undefined && emittedDoor) {
            const rec = skybridgeDoorIdsByPair.get(ent.pairIdx) ?? {};
            if (ent.end === 'A') rec.doorA = emittedDoor.id;
            else rec.doorB = emittedDoor.id;
            skybridgeDoorIdsByPair.set(ent.pairIdx, rec);
          }
        }
      };

      emitPerimeterSide('N', 'H', northCoord, -fhw, fhw);
      emitPerimeterSide('S', 'H', southCoord, -fhw, fhw);
      emitPerimeterSide('W', 'V', westCoord, -fhd + WALL_T + CORNER_GAP, fhd - WALL_T - CORNER_GAP);
      emitPerimeterSide('E', 'V', eastCoord, -fhd + WALL_T + CORNER_GAP, fhd - WALL_T - CORNER_GAP);

      // 3. Emit Interior Partition Walls (clipped clear of outer perimeter walls and hollow core box)
      const hGroups = new Map<number, SharedPartitionEdge[]>();
      const vGroups = new Map<number, SharedPartitionEdge[]>();
      const coreU0 = flCore ? flCore.u - flCore.w * 0.5 - CORNER_GAP : 1;
      const coreU1 = flCore ? flCore.u + flCore.w * 0.5 + CORNER_GAP : -1;
      const coreV0 = flCore ? flCore.v - flCore.d * 0.5 - CORNER_GAP : 1;
      const coreV1 = flCore ? flCore.v + flCore.d * 0.5 + CORNER_GAP : -1;

      for (const e of edges) {
        if (e.open && !e.hasDoorLeaf && e.rectA.isCorridor && e.rectB.isCorridor) continue;
        const key = Math.round(e.coord * 20);
        if (e.axis === 'H') {
          const list = hGroups.get(key);
          if (list) list.push(e);
          else hGroups.set(key, [e]);
        } else {
          const list = vGroups.get(key);
          if (list) list.push(e);
          else vGroups.set(key, [e]);
        }
      }

      const innerMinU = -fhw + WALL_T + CORNER_GAP;
      const innerMaxU = fhw - WALL_T - CORNER_GAP;
      const innerMinV = -fhd + WALL_T + CORNER_GAP;
      const innerMaxV = fhd - WALL_T - CORNER_GAP;
      const placedHIntervals: Array<{ coord: number; s0: number; s1: number }> = [];

      for (const group of hGroups.values()) {
        const coord = group[0].coord;
        if (Math.abs(coord - northCoord) < WALL_T + 0.2 || Math.abs(coord - southCoord) < WALL_T + 0.2) {
          continue;
        }
        for (const e of group) {
          const s0 = Math.max(innerMinU, e.s0 + CORNER_GAP);
          const s1 = Math.min(innerMaxU, e.s1 - CORNER_GAP);
          if (s1 - s0 < 0.35) continue;

          const hitsCoreV = flCore !== null && coord > coreV0 - HALF_WALL && coord < coreV1 + HALF_WALL;
          const subSpans: Array<[number, number]> =
            hitsCoreV && s0 < coreU1 && s1 > coreU0
              ? ([
                  [s0, Math.min(s1, coreU0)],
                  [Math.max(s0, coreU1), s1],
                ] as Array<[number, number]>).filter(([a, b]) => b - a >= 0.35)
              : [[s0, s1]];

          let bestSubIdx = -1;
          let bestSubLen = 0;
          for (let si = 0; si < subSpans.length; si++) {
            const len = subSpans[si][1] - subSpans[si][0];
            if (len > bestSubLen) {
              bestSubLen = len;
              bestSubIdx = si;
            }
          }

          for (let si = 0; si < subSpans.length; si++) {
            const [a, b] = subSpans[si];
            const spanLen = b - a;
            const ops: WallOpening[] = [];
            if (e.open && si === bestSubIdx && spanLen >= 2.95) {
              const effW = round2(Math.max(2.6, Math.min(e.doorWidth, spanLen - 0.34)));
              ops.push({
                center: round2((a + b) * 0.5),
                width: effW,
                hasDoor: e.hasDoorLeaf,
                doorKind:
                  e.rectA.kind === 'CARGO_HALL' || e.rectB.kind === 'CARGO_HALL'
                    ? 'BLAST_DOOR'
                    : 'INTERIOR_DOOR',
                isExterior: false,
                initiallyOpen: rng() < 0.28,
                slideDir: rng() < 0.5 ? 1 : -1,
              });
            }
            emitSegmentedWall(
              flFrame, 'H', coord, a, b, ops,
              ebId, flNum, 'enterable_wall', nextWallId, nextDoorId, commitWall, commitDoor
            );
            placedHIntervals.push({ coord, s0: a, s1: b });
          }
        }
      }

      for (const group of vGroups.values()) {
        const coord = group[0].coord;
        if (Math.abs(coord - westCoord) < WALL_T + 0.2 || Math.abs(coord - eastCoord) < WALL_T + 0.2) {
          continue;
        }
        for (const e of group) {
          const base0 = Math.max(innerMinV, e.s0 + CORNER_GAP);
          const base1 = Math.min(innerMaxV, e.s1 - CORNER_GAP);
          if (base1 - base0 < 0.35) continue;

          const cuts: Array<[number, number]> = [];
          if (flCore !== null && coord > coreU0 - HALF_WALL && coord < coreU1 + HALF_WALL) {
            cuts.push([coreV0, coreV1]);
          }
          for (const hInt of placedHIntervals) {
            if (coord >= hInt.s0 - HALF_WALL - 0.03 && coord <= hInt.s1 + HALF_WALL + 0.03) {
              cuts.push([hInt.coord - HALF_WALL - CORNER_GAP, hInt.coord + HALF_WALL + CORNER_GAP]);
            }
          }
          cuts.sort((x, y) => x[0] - y[0]);

          const subSpans: Array<[number, number]> = [];
          let cur = base0;
          for (const [c0, c1] of cuts) {
            if (c1 <= cur) continue;
            if (c0 > cur) {
              const segEnd = Math.min(base1, c0);
              if (segEnd - cur >= 0.35) subSpans.push([cur, segEnd]);
            }
            cur = Math.max(cur, c1);
            if (cur >= base1) break;
          }
          if (base1 - cur >= 0.35) subSpans.push([cur, base1]);

          let bestSubIdx = -1;
          let bestSubLen = 0;
          for (let si = 0; si < subSpans.length; si++) {
            const len = subSpans[si][1] - subSpans[si][0];
            if (len > bestSubLen) {
              bestSubLen = len;
              bestSubIdx = si;
            }
          }

          for (let si = 0; si < subSpans.length; si++) {
            const [a, b] = subSpans[si];
            const spanLen = b - a;
            const ops: WallOpening[] = [];
            if (e.open && si === bestSubIdx && spanLen >= 2.95) {
              const effW = round2(Math.max(2.6, Math.min(e.doorWidth, spanLen - 0.34)));
              ops.push({
                center: round2((a + b) * 0.5),
                width: effW,
                hasDoor: e.hasDoorLeaf,
                doorKind:
                  e.rectA.kind === 'CARGO_HALL' || e.rectB.kind === 'CARGO_HALL'
                    ? 'BLAST_DOOR'
                    : 'INTERIOR_DOOR',
                isExterior: false,
                initiallyOpen: rng() < 0.28,
                slideDir: rng() < 0.5 ? 1 : -1,
              });
            }
            emitSegmentedWall(
              flFrame, 'V', coord, a, b, ops,
              ebId, flNum, 'enterable_wall', nextWallId, nextDoorId, commitWall, commitDoor
            );
          }
        }
      }

      if (flNum === 0) {
        const extDoors0F = floorDoors.filter((d) => d.isExterior);
        if (extDoors0F.length > 0 && extDoors0F.every((d) => d.initiallyOpen)) {
          extDoors0F[0].initiallyOpen = false;
        }
      }
      if (floorDoors.length >= 4 && floorDoors.every((d) => !d.initiallyOpen)) {
        floorDoors[floorDoors.length - 1].initiallyOpen = true;
      }

      // 4. Populate indoor tactical cover & floor loot spawns
      populateIndoorCoverAndLoot(
        idPrefix,
        flNum,
        role,
        flFrame,
        plan.rects,
        doorLocals,
        floorWallObbs,
        rng,
        (cov) => blocks.push(cov),
        (ls) => lootSpawns.push(ls)
      );

      // 5. Record rooms for this floor plan
      const rooms: EnterableRoom[] = [
        ...plan.rects.map((r, rIdx) => {
          const wp = toWorld(flFrame, (r.u0 + r.u1) * 0.5, (r.v0 + r.v1) * 0.5);
          return {
            id: `${ebId}_f${flNum}_rm_${rIdx + 1}`,
            kind: r.kind,
            x: wp.x,
            z: wp.z,
            width: round2(r.u1 - r.u0),
            depth: round2(r.v1 - r.v0),
            rotationY: flFrame.rotY,
          };
        }),
        ...extraCoreRooms,
      ];

      floorPlans.push({
        floor: flNum,
        elevationY: floorToElevationY(flNum),
        ceilingHeight: CEILING_H,
        variant: plan.variantId,
        x: flFrame.cx,
        z: flFrame.cz,
        width: flW,
        depth: flD,
        rotationY: flFrame.rotY,
        rooms,
      });
    }

    // 6. Build sliced upperWings around carved 1F and highFloor tiers
    const upperWings: EnterableUpperWing[] = [];
    for (const w of cand.wings) {
      const isPrimaryTower = primaryTower !== null && w.id === primaryTower.wing.id;
      const wingHas1F = has1F && (fullFootprint1F || isPrimaryTower);
      const wingBaseY = wingHas1F ? round2(CEILING_H * 2) : CEILING_H;
      const wingTopY = Math.max(wingBaseY + 1.2, w.visualHeight);

      if (isPrimaryTower && highFloor !== null) {
        const highElevY = floorToElevationY(highFloor);
        const highTopY = round2(highElevY + CEILING_H);
        if (highElevY > wingBaseY + 0.6) {
          upperWings.push({
            id: w.id,
            meshId: w.meshId,
            x: w.x,
            z: w.z,
            width: w.width,
            depth: w.depth,
            baseY: wingBaseY,
            topY: highElevY,
            rotationY: w.rotationY,
          });
        }
        upperWings.push({
          id: `${w.id}_crown`,
          meshId: w.meshId,
          x: w.x,
          z: w.z,
          width: w.width,
          depth: w.depth,
          baseY: highTopY,
          topY: Math.max(highTopY + 1.2, w.visualHeight),
          rotationY: w.rotationY,
        });
      } else {
        upperWings.push({
          id: w.id,
          meshId: w.meshId,
          x: w.x,
          z: w.z,
          width: w.width,
          depth: w.depth,
          baseY: wingBaseY,
          topY: wingTopY,
          rotationY: w.rotationY,
        });
      }
    }

    enterableBuildings.push({
      id: ebId,
      cityBlockId: cb.id,
      role,
      meshId: cand.meshId,
      x: frame.cx,
      z: frame.cz,
      width,
      depth,
      ceilingHeight: CEILING_H,
      rotationY: frame.rotY,
      ...(coreMeta ? { core: coreMeta } : {}),
      ...(buildingTransits.length > 0 ? { transits: buildingTransits } : {}),
      floors: floorPlans,
      upperWings,
      wallBlockIds,
      doorIds,
    });
  }

  // Emit Walkable High-Altitude Skybridges + enclosed parapet collider walls
  const walkableSkybridges: Skybridge[] = [];
  highSkybridgePairings.forEach((pair, pIdx) => {
    const ebIdA = ebIdBySelectedIdx.get(pair.candAIdx);
    const ebIdB = ebIdBySelectedIdx.get(pair.candBIdx);
    if (!ebIdA || !ebIdB) return;

    const elevY = floorToElevationY(pair.sharedFloor);
    const midX = round2((pair.facePtA.x + pair.facePtB.x) * 0.5);
    const midZ = round2((pair.facePtA.z + pair.facePtB.z) * 0.5);

    const cos = Math.cos(pair.rotationY);
    const sin = Math.sin(pair.rotationY);
    // Bridge local +Z normal perpendicular to bridge axis
    const latX = sin;
    const latZ = cos;
    const latOff = SKYBRIDGE_CLEAR_W * 0.5 + SKYBRIDGE_PARAPET_T * 0.5; // 2.16m
    // Exact angular end-inset keeps parapets clear of tilted tower FULL_WALLs while < 0.42m seam blocks player escape
    const parapetLen = round2(Math.max(1.2, pair.span - pair.endInset * 2));

    for (const side of [-1, 1] as const) {
      blocks.push({
        id: `skybridge_walk_${pIdx + 1}_wall_${side > 0 ? 'r' : 'l'}`,
        meshId: 'enterable_skybridge_wall',
        x: round2(midX + latX * side * latOff),
        z: round2(midZ + latZ * side * latOff),
        width: parapetLen,
        depth: SKYBRIDGE_PARAPET_T,
        visualHeight: CEILING_H,
        rotationY: pair.rotationY,
        coverType: 'FULL_WALL',
        floor: pair.sharedFloor,
      });
    }

    const portalDoors = skybridgeDoorIdsByPair.get(pIdx);
    const sbDoorIds = [portalDoors?.doorA, portalDoors?.doorB].filter((x): x is string => Boolean(x));

    walkableSkybridges.push({
      id: `skybridge_walk_${pIdx + 1}`,
      fromBuildingId: ebIdA,
      toBuildingId: ebIdB,
      x: midX,
      z: midZ,
      length: round2(pair.span + 0.5),
      width: round2(SKYBRIDGE_CLEAR_W + SKYBRIDGE_PARAPET_T * 2),
      thickness: 0.44,
      elevationY: elevY,
      rotationY: pair.rotationY,
      walkable: true,
      floor: pair.sharedFloor,
      ...(sbDoorIds.length > 0 ? { doorIds: sbDoorIds } : {}),
    });
  });

  return {
    enterableBuildings,
    doors: allDoors,
    transits: allTransits,
    walkableSkybridges,
    lootSpawns,
  };
}
