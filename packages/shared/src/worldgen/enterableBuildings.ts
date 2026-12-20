import {
  circleIntersectsOBB,
  distancePointToSegment,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  obbsStrictOverlap,
  type AABB2D,
  type OBB2D,
} from '../geometry.js';
import type {
  BoulevardCorridor,
  CardinalSide,
  CityBlock,
  CivicPlaza,
  DoorKind,
  EnterableBuilding,
  EnterableBuildingRole,
  EnterableCore,
  EnterableRoom,
  EnterableRoomKind,
  EnterableUpperWing,
  MapColliderBlock,
  MapDoor,
  Vec2,
} from '../mapSchema.js';
import {
  HALF_SIZE,
  clamp,
  pick,
  randRange,
  round2,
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

const CEILING_H = 3.8;
const WALL_T = 0.62;
const HALF_WALL = WALL_T * 0.5;
const CORNER_GAP = 0.025;
const DOOR_JAMB_GAP = 0.025;
const DOOR_DEPTH = 0.36;
const DOOR_HEIGHT = 3.25;
const BLAST_DOOR_W = 3.2;
const INTERIOR_DOOR_W = 3.2;
const CARGO_DOOR_W = 4.6;
const CORRIDOR_W = 4.2;
const MIN_ROOM_SPAN = 7.8;

const INDOOR_COVER_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.6, depth: 1.2, visualHeight: 2.05 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 2.2, depth: 1.1, visualHeight: 1.95 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.8, depth: 1.05, visualHeight: 1.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 2.2, depth: 1.0, visualHeight: 1.05 },
];

const WAREHOUSE_INDOOR_TEMPLATES: readonly CoverTemplate[] = [
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 5.2, depth: 2.2, visualHeight: 2.35 },
  { meshId: 'demo_cover_mid', coverType: 'MID_COVER', width: 3.4, depth: 1.8, visualHeight: 2.1 },
  { meshId: 'demo_cover_low', coverType: 'LOW_COVER', width: 3.4, depth: 1.2, visualHeight: 1.15 },
];

interface WingClusterCandidate {
  cityBlock: CityBlock;
  role: EnterableBuildingRole;
  wings: MapColliderBlock[];
  frame: LocalFrame;
  width: number;
  depth: number;
  area: number;
  meshId: string;
  displacedCoverIds: Set<string>;
  score: number;
}

interface LocalRect {
  id: number;
  kind: EnterableRoomKind;
  isCorridor: boolean;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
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

export interface CarveEnterableResult {
  enterableBuildings: EnterableBuilding[];
  doors: MapDoor[];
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
      distancePointToSegment(
        cb.centroid.x,
        cb.centroid.z,
        blvd.a.x,
        blvd.a.z,
        blvd.b.x,
        blvd.b.z
      ) -
      blvd.width * 0.5;
    if (d < best) best = d;
  }
  return best;
}

function evaluateUnifiedFootprint(
  cb: CityBlock,
  wings: MapColliderBlock[],
  allBlocks: readonly MapColliderBlock[],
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
        if (isWall) {
          return null;
        }
        displacedCoverIds.add(entry.block.id);
      }
    }

    // Never displace vast container yards—cap incidental notch cover cleanup to <= 4 props
    if (displacedCoverIds.size > 4) return null;

    return {
      frame: makeFrame(worldCenter.x, worldCenter.z, refFrame.rotY),
      width,
      depth,
      displacedCoverIds,
      usedWings: subset,
    };
  };

  // Option A: Try full merged multi-wing footprint first; fall back to primary wing if L-notch hits another wall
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
  blocks: readonly MapColliderBlock[]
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

    // Group 0.12m-seam attached wings with matching orientation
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

    for (const wingGroup of clusters.values()) {
      const fit = evaluateUnifiedFootprint(cb, wingGroup, blocks, allEntries);
      if (!fit) continue;
      const area = fit.width * fit.depth;
      const maxTopY = Math.max(...fit.usedWings.map((w) => w.visualHeight));
      let score = area + Math.min(maxTopY, 120) * 4;
      if (role === 'WAREHOUSE' && cb.blockLayout === 'WAREHOUSE_YARD') {
        score += 1800;
      }
      if (role === 'CIVIC_PODIUM') {
        const dHub = distBlockToPlazaOrBlvd(cb, plazas, boulevards);
        if (dHub < 35) score += 2600 - Math.max(0, dHub) * 35;
        if (cb.neighborhood === 'DOWNTOWN') score += 500;
      }

      candidates.push({
        cityBlock: cb,
        role,
        wings: fit.usedWings,
        frame: fit.frame,
        width: fit.width,
        depth: fit.depth,
        area,
        meshId: fit.usedWings[0].meshId,
        displacedCoverIds: fit.displacedCoverIds,
        score,
      });
    }
  }

  return candidates;
}

function selectHotSpotClusters(candidates: readonly WingClusterCandidate[]): WingClusterCandidate[] {
  const chosen: WingClusterCandidate[] = [];
  const usedBlockIds = new Set<string>();

  // 1. Flagship HQ in every COMPOUND (3-5 per map)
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

  // 2. 1-2 Industrial Mega-Warehouses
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

  // 3. 1-2 Downtown / Civic Corner Podiums (target total 5-8 enterable hot spots)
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

interface ExteriorEntranceSpec {
  side: CardinalSide;
  offsetAlong: number; // U coordinate for N/S, V coordinate for E/W
  width: number;
  kind: DoorKind;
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
        ((side === 'N' || side === 'S') ? width >= 22 : depth >= 22);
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

  // Fallback: allow a second spaced entrance on an already-clear long facade if 3 walls are tight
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

function subdivideRoomSectorBSP(
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  rng: Rng,
  nextId: () => number,
  role: EnterableBuildingRole,
  out: LocalRect[],
  depth = 0
): void {
  const spanU = u1 - u0;
  const spanV = v1 - v0;
  if (spanU < 3.2 || spanV < 3.2) return;

  const canSplitU = spanU >= MIN_ROOM_SPAN * 2 + 1.4 && spanU >= 17.2;
  const canSplitV = spanV >= MIN_ROOM_SPAN * 2 + 1.4 && spanV >= 17.2;
  const maxDepth = 2;

  if (depth < maxDepth && (canSplitU || canSplitV)) {
    const splitAlongU =
      canSplitU && canSplitV
        ? spanU > spanV * 1.15
          ? true
          : spanV > spanU * 1.15
            ? false
            : rng() < 0.5
        : canSplitU;

    if (splitAlongU) {
      const lo = u0 + MIN_ROOM_SPAN + 0.3;
      const hi = u1 - MIN_ROOM_SPAN - 0.3;
      if (hi > lo) {
        const cut = round2(lo + (hi - lo) * randRange(rng, 0.36, 0.64));
        subdivideRoomSectorBSP(u0, cut, v0, v1, rng, nextId, role, out, depth + 1);
        subdivideRoomSectorBSP(cut, u1, v0, v1, rng, nextId, role, out, depth + 1);
        return;
      }
    } else {
      const lo = v0 + MIN_ROOM_SPAN + 0.3;
      const hi = v1 - MIN_ROOM_SPAN - 0.3;
      if (hi > lo) {
        const cut = round2(lo + (hi - lo) * randRange(rng, 0.36, 0.64));
        subdivideRoomSectorBSP(u0, u1, v0, cut, rng, nextId, role, out, depth + 1);
        subdivideRoomSectorBSP(u0, u1, cut, v1, rng, nextId, role, out, depth + 1);
        return;
      }
    }
  }

  const area = spanU * spanV;
  const kindPool: EnterableRoomKind[] =
    role === 'COMPOUND_HQ'
      ? area >= 110
        ? ['SERVER_BAY', 'OFFICE', 'SECURITY']
        : ['SECURITY', 'SERVER_BAY', 'OFFICE', 'STORAGE']
      : role === 'WAREHOUSE'
        ? ['STORAGE', 'OFFICE', 'SECURITY']
        : ['OFFICE', 'LOBBY', 'STORAGE', 'SERVER_BAY'];

  out.push({
    id: nextId(),
    kind: pick(kindPool, rng),
    isCorridor: false,
    u0,
    u1,
    v0,
    v1,
  });
}

interface SharedPartitionEdge {
  key: string;
  rectA: LocalRect;
  rectB: LocalRect;
  axis: 'H' | 'V'; // 'H' => constant V, U in [s0, s1]; 'V' => constant U, V in [s0, s1]
  coord: number;
  s0: number;
  s1: number;
  open: boolean;
  hasDoorLeaf: boolean;
  doorWidth: number;
}

function findSharedEdges(rects: readonly LocalRect[]): SharedPartitionEdge[] {
  const edges: SharedPartitionEdge[] = [];
  const eps = 0.08;

  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      // Horizontal shared boundary (constant V)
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
      // Vertical shared boundary (constant U)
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
  rects: readonly LocalRect[],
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

  // 1. All corridor segments seamlessly merge where they meet (open archway, no wall between corridor strips)
  for (const e of edges) {
    if (e.rectA.isCorridor && e.rectB.isCorridor && usableSpan(e) >= 2.8) {
      e.open = true;
      e.hasDoorLeaf = false;
      e.doorWidth = round2(Math.max(2.8, usableSpan(e) - 0.1));
    }
  }

  for (const r of rects) {
    if (r.isCorridor) connected.add(r.id);
  }
  if (connected.size === 0 && rects.length > 0) {
    connected.add(rects[0].id);
  }

  const minDoorUsableSpan = INTERIOR_DOOR_W + 0.55;

  // 2. Spanning tree: connect every room to the corridor/cargo network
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

  // Fallback for any compact room whose longest shared wall has 3.05-3.7m usable span
  if (connected.size < rects.length) {
    let fallbackProgress = true;
    while (connected.size < rects.length && fallbackProgress) {
      fallbackProgress = false;
      for (const e of edges) {
        if (e.open || usableSpan(e) < 3.05) continue;
        const aIn = connected.has(e.rectA.id);
        const bIn = connected.has(e.rectB.id);
        if (aIn !== bIn) {
          e.open = true;
          e.hasDoorLeaf = true;
          e.doorWidth = 2.7;
          connected.add(e.rectA.id);
          connected.add(e.rectB.id);
          fallbackProgress = true;
        }
      }
    }
  }

  // 3. Add loop doorways (~55% of remaining eligible Room<->Room & Room<->Corridor walls) for flanking gameplay
  for (const e of edges) {
    if (e.open) continue;
    if (usableSpan(e) < minDoorUsableSpan + 0.25) continue;
    const touchesCargo = e.rectA.kind === 'CARGO_HALL' || e.rectB.kind === 'CARGO_HALL';
    const chance = touchesCargo ? 0.45 : 0.55;
    if (rng() < chance) {
      e.open = true;
      e.hasDoorLeaf = touchesCargo ? true : rng() < 0.86;
      e.doorWidth = INTERIOR_DOOR_W;
    }
  }
}

function buildCitadelRects(
  width: number,
  depth: number,
  role: EnterableBuildingRole,
  rng: Rng
): {
  rects: LocalRect[];
  coreLocal: { w: number; d: number; expressSide: CardinalSide } | null;
  preferredDoorSlots: Record<CardinalSide, number[]>;
} {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: LocalRect[] = [];

  const hasCore = width >= 27.0 && depth >= 23.0;
  let coreLocal: { w: number; d: number; expressSide: CardinalSide } | null = null;

  if (hasCore) {
    const coreW = round2(clamp(width * 0.19, 6.4, 11.2));
    const coreD = round2(clamp(depth * 0.19, 6.0, 10.0));
    const expressSide: CardinalSide = pick(['S', 'N', 'W', 'E'] as const, rng);
    coreLocal = { w: coreW, d: coreD, expressSide };

    const cU = coreW * 0.5;
    const cV = coreD * 0.5;
    const rU = round2(Math.min(hw, cU + CORRIDOR_W));
    const rV = round2(Math.min(hd, cV + CORRIDOR_W));

    // 4 segments of the Core Ring Corridor wrapping [-cU..cU] x [-cV..cV]
    rects.push(
      { id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: -rU, u1: rU, v0: -rV, v1: -cV },
      { id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: -rU, u1: rU, v0: cV, v1: rV },
      { id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: -rU, u1: -cU, v0: -cV, v1: cV },
      { id: nextId(), kind: 'CORE_RING', isCorridor: true, u0: cU, u1: rU, v0: -cV, v1: cV }
    );

    const hCorr = CORRIDOR_W * 0.5;
    const remU = hw - rU;
    const remV = hd - rV;

    // North & South outer bands (split by N-S radial lobby hall at u = 0)
    if (remV >= MIN_ROOM_SPAN) {
      rects.push(
        { id: nextId(), kind: 'LOBBY', isCorridor: true, u0: -hCorr, u1: hCorr, v0: -hd, v1: -rV },
        { id: nextId(), kind: 'LOBBY', isCorridor: true, u0: -hCorr, u1: hCorr, v0: rV, v1: hd }
      );
      if (remU >= MIN_ROOM_SPAN) {
        subdivideRoomSectorBSP(-hw, -hCorr, -hd, -rV, rng, nextId, role, rects);
        subdivideRoomSectorBSP(hCorr, hw, -hd, -rV, rng, nextId, role, rects);
        subdivideRoomSectorBSP(-hw, -hCorr, rV, hd, rng, nextId, role, rects);
        subdivideRoomSectorBSP(hCorr, hw, rV, hd, rng, nextId, role, rects);

        if (rV - hCorr >= MIN_ROOM_SPAN) {
          // West & East radial entry halls at v = 0, plus 4 spacious flank room suites
          rects.push(
            { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -hw, u1: -rU, v0: -hCorr, v1: hCorr },
            { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: rU, u1: hw, v0: -hCorr, v1: hCorr }
          );
          subdivideRoomSectorBSP(-hw, -rU, -rV, -hCorr, rng, nextId, role, rects);
          subdivideRoomSectorBSP(-hw, -rU, hCorr, rV, rng, nextId, role, rects);
          subdivideRoomSectorBSP(rU, hw, -rV, -hCorr, rng, nextId, role, rects);
          subdivideRoomSectorBSP(rU, hw, hCorr, rV, rng, nextId, role, rects);
        } else {
          // Compact core depth: subdivide full [-rV .. +rV] West & East side bands directly (14m+ tall rooms)
          subdivideRoomSectorBSP(-hw, -rU, -rV, rV, rng, nextId, role, rects);
          subdivideRoomSectorBSP(rU, hw, -rV, rV, rng, nextId, role, rects);
        }
      } else {
        // Expand ring horizontally to outer wall; subdivide North & South quadrants
        for (const r of rects) {
          if (r.kind === 'CORE_RING') {
            if (r.u0 === -rU) r.u0 = -hw;
            if (r.u1 === rU) r.u1 = hw;
          }
        }
        subdivideRoomSectorBSP(-hw, -hCorr, -hd, -rV, rng, nextId, role, rects);
        subdivideRoomSectorBSP(hCorr, hw, -hd, -rV, rng, nextId, role, rects);
        subdivideRoomSectorBSP(-hw, -hCorr, rV, hd, rng, nextId, role, rects);
        subdivideRoomSectorBSP(hCorr, hw, rV, hd, rng, nextId, role, rects);
      }
    } else {
      // Narrow depth: expand ring vertically to outer N/S facades, subdivide West & East wings
      for (const r of rects) {
        if (r.kind === 'CORE_RING') {
          if (r.v0 === -rV) r.v0 = -hd;
          if (r.v1 === rV) r.v1 = hd;
        }
      }
      if (remU >= MIN_ROOM_SPAN) {
        rects.push(
          { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -hw, u1: -rU, v0: -hCorr, v1: hCorr },
          { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: rU, u1: hw, v0: -hCorr, v1: hCorr }
        );
        subdivideRoomSectorBSP(-hw, -rU, -hd, -hCorr, rng, nextId, role, rects);
        subdivideRoomSectorBSP(-hw, -rU, hCorr, hd, rng, nextId, role, rects);
        subdivideRoomSectorBSP(rU, hw, -hd, -hCorr, rng, nextId, role, rects);
        subdivideRoomSectorBSP(rU, hw, hCorr, hd, rng, nextId, role, rects);
      }
    }
  } else {
    // Compact podium (22-27m): cross-corridor spine + 4 corner room suites
    const hCorr = CORRIDOR_W * 0.5;
    rects.push(
      { id: nextId(), kind: 'LOBBY', isCorridor: true, u0: -hw, u1: hw, v0: -hCorr, v1: hCorr },
      { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -hCorr, u1: hCorr, v0: -hd, v1: -hCorr },
      { id: nextId(), kind: 'CORRIDOR', isCorridor: true, u0: -hCorr, u1: hCorr, v0: hCorr, v1: hd }
    );
    subdivideRoomSectorBSP(-hw, -hCorr, -hd, -hCorr, rng, nextId, role, rects);
    subdivideRoomSectorBSP(hCorr, hw, -hd, -hCorr, rng, nextId, role, rects);
    subdivideRoomSectorBSP(-hw, -hCorr, hCorr, hd, rng, nextId, role, rects);
    subdivideRoomSectorBSP(hCorr, hw, hCorr, hd, rng, nextId, role, rects);
  }

  return {
    rects,
    coreLocal,
    preferredDoorSlots: {
      N: [0, -round2(width * 0.27), round2(width * 0.27)],
      S: [0, round2(width * 0.27), -round2(width * 0.27)],
      W: [0, -round2(depth * 0.27), round2(depth * 0.27)],
      E: [0, round2(depth * 0.27), -round2(depth * 0.27)],
    },
  };
}

function buildWarehouseRects(
  width: number,
  depth: number,
  rng: Rng
): {
  rects: LocalRect[];
  preferredDoorSlots: Record<CardinalSide, number[]>;
} {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  let seq = 1;
  const nextId = (): number => seq++;
  const rects: LocalRect[] = [];
  const hCorr = CORRIDOR_W * 0.5;

  if (width >= depth) {
    // Cargo Hall on -U half, Multi-Room Office/Cage Labyrinth on +U half
    const splitU = round2(width * randRange(rng, -0.04, 0.06));
    const cargoCenterU = round2((-hw + splitU) * 0.5);
    const officeCenterU = round2((splitU + hw) * 0.5);
    rects.push({
      id: nextId(),
      kind: 'CARGO_HALL',
      isCorridor: true,
      u0: -hw,
      u1: splitU,
      v0: -hd,
      v1: hd,
    });
    rects.push({
      id: nextId(),
      kind: 'CORRIDOR',
      isCorridor: true,
      u0: splitU,
      u1: hw,
      v0: -hCorr,
      v1: hCorr,
    });
    subdivideRoomSectorBSP(splitU, hw, -hd, -hCorr, rng, nextId, 'WAREHOUSE', rects);
    subdivideRoomSectorBSP(splitU, hw, hCorr, hd, rng, nextId, 'WAREHOUSE', rects);

    return {
      rects,
      preferredDoorSlots: {
        N: [cargoCenterU, officeCenterU, 0],
        S: [cargoCenterU, officeCenterU, 0],
        W: [0, -round2(depth * 0.25), round2(depth * 0.25)],
        E: [0, round2(depth * 0.25), -round2(depth * 0.25)],
      },
    };
  } else {
    // Cargo Hall on -V half, Multi-Room Office/Cage Labyrinth on +V half
    const splitV = round2(depth * randRange(rng, -0.04, 0.06));
    const cargoCenterV = round2((-hd + splitV) * 0.5);
    const officeCenterV = round2((splitV + hd) * 0.5);
    rects.push({
      id: nextId(),
      kind: 'CARGO_HALL',
      isCorridor: true,
      u0: -hw,
      u1: hw,
      v0: -hd,
      v1: splitV,
    });
    rects.push({
      id: nextId(),
      kind: 'CORRIDOR',
      isCorridor: true,
      u0: -hCorr,
      u1: hCorr,
      v0: splitV,
      v1: hd,
    });
    subdivideRoomSectorBSP(-hw, -hCorr, splitV, hd, rng, nextId, 'WAREHOUSE', rects);
    subdivideRoomSectorBSP(hCorr, hw, splitV, hd, rng, nextId, 'WAREHOUSE', rects);

    return {
      rects,
      preferredDoorSlots: {
        N: [0, -round2(width * 0.25), round2(width * 0.25)],
        S: [0, round2(width * 0.25), -round2(width * 0.25)],
        W: [cargoCenterV, officeCenterV, 0],
        E: [cargoCenterV, officeCenterV, 0],
      },
    };
  }
}

function emitSegmentedWall(
  frame: LocalFrame,
  axis: 'H' | 'V',
  coord: number,
  start: number,
  end: number,
  openings: readonly WallOpening[],
  bldgId: string,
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
        meshId: 'enterable_wall',
        x: wp.x,
        z: wp.z,
        width: axis === 'H' ? segLen : WALL_T,
        depth: axis === 'H' ? WALL_T : segLen,
        visualHeight: CEILING_H,
        rotationY: frame.rotY,
        coverType: 'FULL_WALL',
      });
    }

    if (op.hasDoor) {
      const dp = axis === 'H' ? toWorld(frame, op.center, coord) : toWorld(frame, coord, op.center);
      const doorRot = axis === 'H' ? frame.rotY : round2(frame.rotY + Math.PI * 0.5);
      commitDoor({
        id: nextDoorId(),
        buildingId: bldgId,
        floor: 0,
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
      meshId: 'enterable_wall',
      x: wp.x,
      z: wp.z,
      width: axis === 'H' ? segLen : WALL_T,
      depth: axis === 'H' ? WALL_T : segLen,
      visualHeight: CEILING_H,
      rotationY: frame.rotY,
      coverType: 'FULL_WALL',
    });
  }
}

function populateIndoorCover(
  bldgPrefix: string,
  frame: LocalFrame,
  rects: readonly LocalRect[],
  doorLocals: ReadonlyArray<{ u: number; v: number; clearR: number }>,
  buildingWallObbs: readonly OBB2D[],
  rng: Rng,
  commitCover: (blk: MapColliderBlock) => void
): void {
  let covSeq = 1;

  const isClear = (lu: number, lv: number, w: number, d: number, rotOff: number): boolean => {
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
    for (const wObb of buildingWallObbs) {
      if (paddedObbOverlap(candObb, wObb, 3.55)) return false;
    }
    return true;
  };

  for (const r of rects) {
    const spanU = r.u1 - r.u0;
    const spanV = r.v1 - r.v0;
    const midU = (r.u0 + r.u1) * 0.5;
    const midV = (r.v0 + r.v1) * 0.5;

    if (r.kind === 'CARGO_HALL' && spanU >= 13 && spanV >= 13) {
      const placedInCargo: OBB2D[] = [];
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
            id: `${bldgPrefix}_icov_${covSeq}`,
            meshId: tmpl.meshId,
            x: wp.x,
            z: wp.z,
            width: tmpl.width,
            depth: tmpl.depth,
            visualHeight: tmpl.visualHeight,
            rotationY: round2(frame.rotY + rotOff),
            coverType: tmpl.coverType,
          };
          const candObb = getBlockOBB(cand);
          if (placedInCargo.some((p) => paddedObbOverlap(candObb, p, 3.55))) continue;
          placedInCargo.push(candObb);
          commitCover(cand);
          covSeq++;
        }
      }
      continue;
    }

    if (r.isCorridor) continue;
    if (spanU < 9.6 || spanV < 9.2) continue;
    if (rng() < 0.22) continue;

    const tmpl = pick(INDOOR_COVER_TEMPLATES, rng);
    const rotOff = spanU >= spanV ? 0 : Math.PI * 0.5;
    if (!isClear(midU, midV, tmpl.width, tmpl.depth, rotOff)) continue;
    const wp = toWorld(frame, midU, midV);
    commitCover({
      id: `${bldgPrefix}_icov_${covSeq++}`,
      meshId: tmpl.meshId,
      x: wp.x,
      z: wp.z,
      width: tmpl.width,
      depth: tmpl.depth,
      visualHeight: tmpl.visualHeight,
      rotationY: round2(frame.rotY + rotOff),
      coverType: tmpl.coverType,
    });
  }
}

/**
 * Post-population worldgen pass: converts 5-8 selected hot-spot buildings (1 flagship HQ per COMPOUND,
 * 1-2 INDUSTRIAL warehouses, 1-2 DOWNTOWN/CIVIC podiums) into unified 1:1 0F multi-room labyrinths
 * with interactive sliding doors (~28% initially open) and preserved upper stepped skyscraper shells.
 */
export function carveEnterableBuildings(
  cityBlocks: readonly CityBlock[],
  plazas: readonly CivicPlaza[],
  boulevards: readonly BoulevardCorridor[],
  rng: Rng,
  blocks: MapColliderBlock[]
): CarveEnterableResult {
  const candidates = collectBlockCandidates(cityBlocks, plazas, boulevards, blocks);
  const selected = selectHotSpotClusters(candidates);

  const enterableBuildings: EnterableBuilding[] = [];
  const allDoors: MapDoor[] = [];

  for (let bIdx = 0; bIdx < selected.length; bIdx++) {
    const cand = selected[bIdx];
    const { cityBlock: cb, frame, width, depth, role } = cand;
    const hw = width * 0.5;
    const hd = depth * 0.5;

    const wingIdSet = new Set(cand.wings.map((w) => w.id));
    const outsideWalls: OBB2D[] = [];
    const outsideCovers: Array<{ id: string; obb: OBB2D }> = [];
    for (const blk of blocks) {
      if (wingIdSet.has(blk.id) || cand.displacedCoverIds.has(blk.id)) continue;
      if (blk.coverType === 'DECOR_ONLY') continue;
      if (Math.hypot(blk.x - frame.cx, blk.z - frame.cz) > Math.hypot(hw, hd) + Math.max(blk.width, blk.depth) + 12) {
        continue;
      }
      const obb = getBlockOBB(blk);
      if (blk.coverType === 'FULL_WALL') outsideWalls.push(obb);
      else outsideCovers.push({ id: blk.id, obb });
    }

    const plan =
      role === 'WAREHOUSE'
        ? { ...buildWarehouseRects(width, depth, rng), coreLocal: null }
        : buildCitadelRects(width, depth, role, rng);

    const doorsToClearCoverIds = new Set<string>(cand.displacedCoverIds);
    const extEntrances = findExteriorEntrances(
      frame,
      width,
      depth,
      role,
      outsideWalls,
      outsideCovers,
      plan.preferredDoorSlots,
      doorsToClearCoverIds
    );

    // Require >= 2 clear exterior entrances to prevent 1-door rat traps
    if (extEntrances.length < 2) continue;

    // Remove displaced solid 0F wings & cleared doorstep props from map.blocks
    const removeIds = new Set<string>([...wingIdSet, ...doorsToClearCoverIds]);
    for (let i = blocks.length - 1; i >= 0; i--) {
      if (removeIds.has(blocks[i].id)) {
        blocks.splice(i, 1);
      }
    }

    const ebId = `ent_${cb.id}_${bIdx + 1}`;
    const idPrefix = cb.archetype === 'COMPOUND' ? `${cb.id}_hq_ent${bIdx + 1}` : `${cb.id}_bldg_ent${bIdx + 1}`;
    let wallSeq = 1;
    let doorSeq = 1;
    const wallBlockIds: string[] = [];
    const doorIds: string[] = [];
    const buildingWallObbs: OBB2D[] = [];
    const buildingDoors: MapDoor[] = [];
    const doorLocals: Array<{ u: number; v: number; clearR: number }> = [];

    const commitWall = (blk: MapColliderBlock): void => {
      blocks.push(blk);
      wallBlockIds.push(blk.id);
      buildingWallObbs.push(getBlockOBB(blk));
    };

    const commitDoor = (door: MapDoor): void => {
      allDoors.push(door);
      buildingDoors.push(door);
      doorIds.push(door.id);
      const loc = toLocal(frame, door.x, door.z);
      doorLocals.push({ u: loc.x, v: loc.z, clearR: door.width * 0.5 + 1.8 });
    };

    const nextWallId = (): string => `${idPrefix}_w_${wallSeq++}`;
    const nextDoorId = (): string => `${ebId}_door_${doorSeq++}`;

    // Connect interior partition graph (spanning tree + ~55% loop doors)
    const edges = findSharedEdges(plan.rects);
    connectRectGraph(plan.rects, edges, hw, hd, rng);

    // Ensure every exterior entrance opens into a room/corridor and is never blocked by a perpendicular partition T-junction!
    const perpWallHitsOnSide = (side: CardinalSide, coord: number, halfSpan: number): boolean => {
      for (const e of edges) {
        if (e.open && !e.hasDoorLeaf && e.doorWidth >= e.s1 - e.s0 - WALL_T - 0.1) continue;
        if ((side === 'N' || side === 'S') && e.axis === 'V') {
          const touchesFace = side === 'N' ? Math.abs(e.s0 - -hd) < 0.2 : Math.abs(e.s1 - hd) < 0.2;
          if (touchesFace && Math.abs(e.coord - coord) < halfSpan + HALF_WALL + 0.35) return true;
        }
        if ((side === 'W' || side === 'E') && e.axis === 'H') {
          const touchesFace = side === 'W' ? Math.abs(e.s0 - -hw) < 0.2 : Math.abs(e.s1 - hw) < 0.2;
          if (touchesFace && Math.abs(e.coord - coord) < halfSpan + HALF_WALL + 0.35) return true;
        }
      }
      return false;
    };

    const adjustedEntrances: ExteriorEntranceSpec[] = [];
    for (const ent of extEntrances) {
      let off = ent.offsetAlong;
      if (perpWallHitsOnSide(ent.side, off, ent.width * 0.5)) {
        // Nudge into the adjacent room/corridor bay centered away from the T-junction wall
        const sideRects = plan.rects.filter((r) =>
          ent.side === 'N'
            ? Math.abs(r.v0 - -hd) < 0.15 && r.u1 - r.u0 >= ent.width + 1.4
            : ent.side === 'S'
              ? Math.abs(r.v1 - hd) < 0.15 && r.u1 - r.u0 >= ent.width + 1.4
              : ent.side === 'W'
                ? Math.abs(r.u0 - -hw) < 0.15 && r.v1 - r.v0 >= ent.width + 1.4
                : Math.abs(r.u1 - hw) < 0.15 && r.v1 - r.v0 >= ent.width + 1.4
        );
        if (sideRects.length > 0) {
          sideRects.sort((a, b) => {
            const ca = ent.side === 'N' || ent.side === 'S' ? (a.u0 + a.u1) * 0.5 : (a.v0 + a.v1) * 0.5;
            const cbMid = ent.side === 'N' || ent.side === 'S' ? (b.u0 + b.u1) * 0.5 : (b.v0 + b.v1) * 0.5;
            return Math.abs(ca - off) - Math.abs(cbMid - off);
          });
          const bestR = sideRects[0];
          off = round2(ent.side === 'N' || ent.side === 'S' ? (bestR.u0 + bestR.u1) * 0.5 : (bestR.v0 + bestR.v1) * 0.5);
        }
      }
      adjustedEntrances.push({ ...ent, offsetAlong: off });
    }

    // 1. Emit Central Solid Elevator & Mechanical Core (for Citadels / Skyscrapers)
    let coreMeta: EnterableCore | undefined;
    if (plan.coreLocal) {
      const coreId = `${idPrefix}_core`;
      const coreBlk: MapColliderBlock = {
        id: coreId,
        meshId: role === 'COMPOUND_HQ' ? 'enterable_core_hq' : 'enterable_core',
        x: frame.cx,
        z: frame.cz,
        width: plan.coreLocal.w,
        depth: plan.coreLocal.d,
        visualHeight: CEILING_H,
        rotationY: frame.rotY,
        coverType: 'FULL_WALL',
      };
      commitWall(coreBlk);
      coreMeta = {
        id: coreId,
        x: frame.cx,
        z: frame.cz,
        width: plan.coreLocal.w,
        depth: plan.coreLocal.d,
        visualHeight: CEILING_H,
        rotationY: frame.rotY,
        expressDoorSide: plan.coreLocal.expressSide,
      };
    }

    // 2. Emit 4 Outer Perimeter Walls (inset by HALF_WALL so outer face is flush with [width x depth])
    const northCoord = round2(-hd + HALF_WALL);
    const southCoord = round2(hd - HALF_WALL);
    const westCoord = round2(-hw + HALF_WALL);
    const eastCoord = round2(hw - HALF_WALL);

    const makeExtOpenings = (side: CardinalSide): WallOpening[] =>
      adjustedEntrances
        .filter((e) => e.side === side)
        .map((e, idx) => ({
          center: e.offsetAlong,
          width: e.width,
          hasDoor: true,
          doorKind: e.kind,
          isExterior: true,
          initiallyOpen: rng() < 0.28,
          slideDir: idx % 2 === 0 ? 1 : -1,
        }));

    // North & South run full [-hw .. +hw]; West & East butt cleanly inside [-hd + WALL_T .. +hd - WALL_T]
    emitSegmentedWall(
      frame, 'H', northCoord, -hw, hw, makeExtOpenings('N'),
      ebId, nextWallId, nextDoorId, commitWall, commitDoor
    );
    emitSegmentedWall(
      frame, 'H', southCoord, -hw, hw, makeExtOpenings('S'),
      ebId, nextWallId, nextDoorId, commitWall, commitDoor
    );
    emitSegmentedWall(
      frame, 'V', westCoord, -hd + WALL_T + CORNER_GAP, hd - WALL_T - CORNER_GAP, makeExtOpenings('W'),
      ebId, nextWallId, nextDoorId, commitWall, commitDoor
    );
    emitSegmentedWall(
      frame, 'V', eastCoord, -hd + WALL_T + CORNER_GAP, hd - WALL_T - CORNER_GAP, makeExtOpenings('E'),
      ebId, nextWallId, nextDoorId, commitWall, commitDoor
    );

    // 3. Merge collinear interior partition edges so cross-walls never double-emit or overlap at T-junctions
    const hGroups = new Map<number, SharedPartitionEdge[]>();
    const vGroups = new Map<number, SharedPartitionEdge[]>();
    const coreHalfU = plan.coreLocal ? plan.coreLocal.w * 0.5 + CORNER_GAP : -1;
    const coreHalfV = plan.coreLocal ? plan.coreLocal.d * 0.5 + CORNER_GAP : -1;

    for (const e of edges) {
      // Skip open corridor-to-corridor merges (no wall at all)
      if (e.open && !e.hasDoorLeaf && e.rectA.isCorridor && e.rectB.isCorridor) continue;
      const key = Math.round(e.coord * 20); // 0.05m snapping key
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

    const innerMinU = -hw + WALL_T + CORNER_GAP;
    const innerMaxU = hw - WALL_T - CORNER_GAP;
    const innerMinV = -hd + WALL_T + CORNER_GAP;
    const innerMaxV = hd - WALL_T - CORNER_GAP;

    const placedHIntervals: Array<{ coord: number; s0: number; s1: number }> = [];

    // Emit Horizontal interior walls (clipped clear of outer W/E walls and central core)
    for (const group of hGroups.values()) {
      const coord = group[0].coord;
      if (Math.abs(coord - northCoord) < WALL_T + 0.2 || Math.abs(coord - southCoord) < WALL_T + 0.2) {
        continue;
      }
      for (const e of group) {
        let s0 = Math.max(innerMinU, e.s0 + CORNER_GAP);
        let s1 = Math.min(innerMaxU, e.s1 - CORNER_GAP);
        if (s1 - s0 < 0.35) continue;

        // Clip against central core if this horizontal line passes through core V band
        const hitsCoreV = coreHalfV > 0 && Math.abs(coord) < coreHalfV + HALF_WALL;
        const subSpans: Array<[number, number]> =
          hitsCoreV && s0 < coreHalfU && s1 > -coreHalfU
            ? ([
                [s0, Math.min(s1, -coreHalfU)],
                [Math.max(s0, coreHalfU), s1],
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
            frame, 'H', coord, a, b, ops,
            ebId, nextWallId, nextDoorId, commitWall, commitDoor
          );
          placedHIntervals.push({ coord, s0: a, s1: b });
        }
      }
    }

    // Emit Vertical interior walls (additionally clipped clear of any intersecting Horizontal interior walls!)
    for (const group of vGroups.values()) {
      const coord = group[0].coord;
      if (Math.abs(coord - westCoord) < WALL_T + 0.2 || Math.abs(coord - eastCoord) < WALL_T + 0.2) {
        continue;
      }
      for (const e of group) {
        const base0 = Math.max(innerMinV, e.s0 + CORNER_GAP);
        const base1 = Math.min(innerMaxV, e.s1 - CORNER_GAP);
        if (base1 - base0 < 0.35) continue;

        // Collect V cut bands from central core + crossing horizontal walls
        const cuts: Array<[number, number]> = [];
        if (coreHalfU > 0 && Math.abs(coord) < coreHalfU + HALF_WALL) {
          cuts.push([-coreHalfV, coreHalfV]);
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
            frame, 'V', coord, a, b, ops,
            ebId, nextWallId, nextDoorId, commitWall, commitDoor
          );
        }
      }
    }

    // Guarantee at least 1 closed exterior door and mixed initial door states per building
    const extDoors = buildingDoors.filter((d) => d.isExterior);
    if (extDoors.length > 0 && extDoors.every((d) => d.initiallyOpen)) {
      extDoors[0].initiallyOpen = false;
    }
    if (buildingDoors.length >= 4 && buildingDoors.every((d) => !d.initiallyOpen)) {
      buildingDoors[buildingDoors.length - 1].initiallyOpen = true;
    }

    // 4. Populate non-blocking indoor cover inside rooms & cargo halls
    populateIndoorCover(
      idPrefix,
      frame,
      plan.rects,
      doorLocals,
      buildingWallObbs,
      rng,
      (cov) => blocks.push(cov)
    );

    // 5. Record rooms & preserved stepped upper wings (baseY = CEILING_H .. topY)
    const rooms: EnterableRoom[] = plan.rects.map((r, rIdx) => {
      const wp = toWorld(frame, (r.u0 + r.u1) * 0.5, (r.v0 + r.v1) * 0.5);
      return {
        id: `${ebId}_rm_${rIdx + 1}`,
        kind: r.kind,
        x: wp.x,
        z: wp.z,
        width: round2(r.u1 - r.u0),
        depth: round2(r.v1 - r.v0),
        rotationY: frame.rotY,
      };
    });

    const upperWings: EnterableUpperWing[] = cand.wings.map((w) => ({
      id: w.id,
      meshId: w.meshId,
      x: w.x,
      z: w.z,
      width: w.width,
      depth: w.depth,
      baseY: CEILING_H,
      topY: Math.max(CEILING_H + 1.2, w.visualHeight),
      rotationY: w.rotationY,
    }));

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
      floors: [
        {
          floor: 0,
          elevationY: 0,
          ceilingHeight: CEILING_H,
          rooms,
        },
      ],
      upperWings,
      wallBlockIds,
      doorIds,
    });
  }

  return { enterableBuildings, doors: allDoors };
}
