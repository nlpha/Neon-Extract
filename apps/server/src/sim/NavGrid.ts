import {
  SpatialRaycastGrid,
  circleIntersectsOBB,
  clampInt,
  doorToColliderBlock,
  getBlockAABB,
  getBlockOBB,
  gridToWorld,
  rasterizeNavGrid,
  worldToGrid,
  type AABB2D,
  type MapDefinition,
  type MapDoor,
  type OBB2D,
  type RasterizedGrid,
} from '@neon-extract/shared';

const NAV_CLEARANCE_R = 0.52;
const SERVER_NAV_CELL_M = 1.0;

interface NavDoorEntry {
  door: MapDoor;
  aabb: AABB2D;
  obb: OBB2D;
  isOpen: boolean;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

export class NavGrid {
  public readonly map: MapDefinition;
  public readonly losGrid: SpatialRaycastGrid;
  public readonly solidGrid: SpatialRaycastGrid;
  public readonly walkableGrid: RasterizedGrid;

  private readonly baseBlocked: Uint8Array;
  private readonly doorEntries: NavDoorEntry[] = [];
  private readonly doorById = new Map<string, NavDoorEntry>();

  private readonly gScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly closed: Uint8Array;
  private readonly seenVersion: Uint32Array;
  private searchId = 0;

  private heapIdx: Int32Array;
  private heapF: Float32Array;
  private heapSize = 0;

  constructor(map: MapDefinition) {
    this.map = map;
    const losAABBs: AABB2D[] = [];
    const allSolidAABBs: AABB2D[] = [];

    for (const block of map.blocks) {
      if (block.coverType === 'DECOR_ONLY' || block.coverType === 'LOW_OBSTACLE') continue;
      const aabb = getBlockAABB(block);
      allSolidAABBs.push(aabb);
      if (block.coverType === 'FULL_WALL' || block.coverType === 'MID_COVER') {
        losAABBs.push(aabb);
      }
    }

    for (const door of map.doors ?? []) {
      const asBlk = doorToColliderBlock(door);
      const aabb = getBlockAABB(asBlk);
      allSolidAABBs.push(aabb);
      losAABBs.push(aabb);
    }

    this.losGrid = new SpatialRaycastGrid(losAABBs, map.bounds, 8);
    this.solidGrid = new SpatialRaycastGrid(allSolidAABBs, map.bounds, 8);

    const cellSize = Math.min(SERVER_NAV_CELL_M, map.navGridCellSize);
    this.walkableGrid = rasterizeNavGrid(map, NAV_CLEARANCE_R, true, cellSize);
    this.baseBlocked = new Uint8Array(this.walkableGrid.blocked);

    const g = this.walkableGrid;
    const invCell = 1 / g.cellSize;
    for (const door of map.doors ?? []) {
      const asBlk = doorToColliderBlock(door);
      const aabb = getBlockAABB(asBlk);
      const obb = getBlockOBB(asBlk);
      const c0 = clampInt(Math.floor((aabb.minX - NAV_CLEARANCE_R + g.halfW) * invCell - 0.5), 0, g.cols - 1);
      const c1 = clampInt(Math.ceil((aabb.maxX + NAV_CLEARANCE_R + g.halfW) * invCell - 0.5), 0, g.cols - 1);
      const r0 = clampInt(Math.floor((aabb.minZ - NAV_CLEARANCE_R + g.halfD) * invCell - 0.5), 0, g.rows - 1);
      const r1 = clampInt(Math.ceil((aabb.maxZ + NAV_CLEARANCE_R + g.halfD) * invCell - 0.5), 0, g.rows - 1);
      const entry: NavDoorEntry = {
        door,
        aabb,
        obb,
        isOpen: door.initiallyOpen,
        c0,
        c1,
        r0,
        r1,
      };
      this.doorEntries.push(entry);
      this.doorById.set(door.id, entry);
      this.losGrid.setItemEnabled(door.id, !door.initiallyOpen);
      this.solidGrid.setItemEnabled(door.id, !door.initiallyOpen);
    }

    for (const entry of this.doorEntries) {
      if (!entry.isOpen) {
        this.stampClosedDoor(entry);
      }
    }

    const total = this.walkableGrid.cols * this.walkableGrid.rows;
    this.gScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.closed = new Uint8Array(total);
    this.seenVersion = new Uint32Array(total);

    const initCap = Math.max(1024, total);
    this.heapIdx = new Int32Array(initCap);
    this.heapF = new Float32Array(initCap);
  }

  private stampClosedDoor(entry: NavDoorEntry): void {
    const g = this.walkableGrid;
    for (let row = entry.r0; row <= entry.r1; row++) {
      const cz = -g.halfD + (row + 0.5) * g.cellSize;
      const rowOff = row * g.cols;
      for (let col = entry.c0; col <= entry.c1; col++) {
        if (g.blocked[rowOff + col] === 1) continue;
        const cx = -g.halfW + (col + 0.5) * g.cellSize;
        if (circleIntersectsOBB(cx, cz, NAV_CLEARANCE_R, entry.obb)) {
          g.blocked[rowOff + col] = 1;
        }
      }
    }
  }

  public setDoorOpen(doorId: string, isOpen: boolean): void {
    const entry = this.doorById.get(doorId);
    if (!entry || entry.isOpen === isOpen) return;
    entry.isOpen = isOpen;
    this.losGrid.setItemEnabled(doorId, !isOpen);
    this.solidGrid.setItemEnabled(doorId, !isOpen);

    const g = this.walkableGrid;
    for (let row = entry.r0; row <= entry.r1; row++) {
      const rowOff = row * g.cols;
      for (let col = entry.c0; col <= entry.c1; col++) {
        g.blocked[rowOff + col] = this.baseBlocked[rowOff + col];
      }
    }

    for (const other of this.doorEntries) {
      if (other.isOpen) continue;
      if (
        other.c1 < entry.c0 ||
        other.c0 > entry.c1 ||
        other.r1 < entry.r0 ||
        other.r0 > entry.r1
      ) {
        continue;
      }
      const rStart = Math.max(entry.r0, other.r0);
      const rEnd = Math.min(entry.r1, other.r1);
      const cStart = Math.max(entry.c0, other.c0);
      const cEnd = Math.min(entry.c1, other.c1);
      for (let row = rStart; row <= rEnd; row++) {
        const cz = -g.halfD + (row + 0.5) * g.cellSize;
        const rowOff = row * g.cols;
        for (let col = cStart; col <= cEnd; col++) {
          if (g.blocked[rowOff + col] === 1) continue;
          const cx = -g.halfW + (col + 0.5) * g.cellSize;
          if (circleIntersectsOBB(cx, cz, NAV_CLEARANCE_R, other.obb)) {
            g.blocked[rowOff + col] = 1;
          }
        }
      }
    }
  }

  private heapPush(idx: number, f: number): void {
    if (this.heapSize >= this.heapIdx.length) {
      const nextCap = this.heapIdx.length * 2;
      const nextIdx = new Int32Array(nextCap);
      const nextF = new Float32Array(nextCap);
      nextIdx.set(this.heapIdx);
      nextF.set(this.heapF);
      this.heapIdx = nextIdx;
      this.heapF = nextF;
    }

    let i = this.heapSize++;
    this.heapIdx[i] = idx;
    this.heapF[i] = f;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heapF[p] <= this.heapF[i]) break;
      const tmpIdx = this.heapIdx[p];
      const tmpF = this.heapF[p];
      this.heapIdx[p] = this.heapIdx[i];
      this.heapF[p] = this.heapF[i];
      this.heapIdx[i] = tmpIdx;
      this.heapF[i] = tmpF;
      i = p;
    }
  }

  private heapPopIdx(): number {
    const topIdx = this.heapIdx[0];
    const lastPos = --this.heapSize;
    if (lastPos > 0) {
      this.heapIdx[0] = this.heapIdx[lastPos];
      this.heapF[0] = this.heapF[lastPos];
      let i = 0;
      const n = lastPos;
      while (true) {
        let smallest = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < n && this.heapF[l] < this.heapF[smallest]) smallest = l;
        if (r < n && this.heapF[r] < this.heapF[smallest]) smallest = r;
        if (smallest === i) break;
        const tmpIdx = this.heapIdx[i];
        const tmpF = this.heapF[i];
        this.heapIdx[i] = this.heapIdx[smallest];
        this.heapF[i] = this.heapF[smallest];
        this.heapIdx[smallest] = tmpIdx;
        this.heapF[smallest] = tmpF;
        i = smallest;
      }
    }
    return topIdx;
  }

  public hasWallLOS(x1: number, z1: number, x2: number, z2: number): boolean {
    return this.losGrid.hasLineOfSight(x1, z1, x2, z2);
  }

  public isWalkableWorld(x: number, z: number): boolean {
    const { col, row } = worldToGrid(x, z, this.walkableGrid);
    return this.walkableGrid.blocked[row * this.walkableGrid.cols + col] === 0;
  }

  private findNearestWalkableIdx(wx: number, wz: number): number | null {
    const g = this.walkableGrid;
    const start = worldToGrid(wx, wz, g);
    const sIdx = start.row * g.cols + start.col;
    if (g.blocked[sIdx] === 0) return sIdx;

    for (let r = 1; r <= 4; r++) {
      for (let dr = -r; dr <= r; dr++) {
        for (let dc = -r; dc <= r; dc++) {
          const nc = start.col + dc;
          const nr = start.row + dr;
          if (nc >= 0 && nc < g.cols && nr >= 0 && nr < g.rows) {
            const idx = nr * g.cols + nc;
            if (g.blocked[idx] === 0) return idx;
          }
        }
      }
    }
    return null;
  }

  /**
   * 8-directional A* pathfinding using version-stamped buffers and typed-array min-heap.
   */
  public findPath(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number
  ): Array<{ x: number; z: number }> {
    const startIdx = this.findNearestWalkableIdx(startX, startZ);
    const goalIdx = this.findNearestWalkableIdx(goalX, goalZ);
    if (startIdx === null || goalIdx === null) return [];
    if (startIdx === goalIdx) return [{ x: goalX, z: goalZ }];

    const g = this.walkableGrid;
    const gScore = this.gScore;
    const cameFrom = this.cameFrom;
    const closed = this.closed;
    const seenVersion = this.seenVersion;

    this.searchId++;
    if (this.searchId >= 0xffffffff) {
      seenVersion.fill(0);
      this.searchId = 1;
    }
    const sid = this.searchId;

    const goalCol = goalIdx % g.cols;
    const goalRow = (goalIdx - goalCol) / g.cols;
    const octileK = Math.SQRT2 - 2;

    const startCol = startIdx % g.cols;
    const startRow = (startIdx - startCol) / g.cols;
    const sdx = Math.abs(goalCol - startCol);
    const sdy = Math.abs(goalRow - startRow);
    const startH = sdx + sdy + octileK * (sdx < sdy ? sdx : sdy);

    seenVersion[startIdx] = sid;
    gScore[startIdx] = 0;
    cameFrom[startIdx] = -1;
    closed[startIdx] = 0;

    this.heapSize = 0;
    this.heapPush(startIdx, startH);

    let bestNodeIdx = startIdx;
    let bestH = startH;

    let iterations = 0;
    const maxIterations = 2600;

    while (this.heapSize > 0 && iterations++ < maxIterations) {
      const currentIdx = this.heapPopIdx();
      if (currentIdx === goalIdx) {
        return this.reconstructPath(cameFrom, startIdx, goalIdx, goalX, goalZ);
      }

      if (seenVersion[currentIdx] === sid && closed[currentIdx] === 1) continue;
      closed[currentIdx] = 1;

      const col = currentIdx % g.cols;
      const row = (currentIdx - col) / g.cols;
      const cdx = Math.abs(goalCol - col);
      const cdy = Math.abs(goalRow - row);
      const curH = cdx + cdy + octileK * (cdx < cdy ? cdx : cdy);
      if (curH < bestH) {
        bestH = curH;
        bestNodeIdx = currentIdx;
      }

      for (let d = 0; d < DIRS.length; d++) {
        const dc = DIRS[d][0];
        const dr = DIRS[d][1];
        const cost = DIRS[d][2];
        const nc = col + dc;
        const nr = row + dr;

        if (nc < 0 || nc >= g.cols || nr < 0 || nr >= g.rows) continue;
        const nIdx = nr * g.cols + nc;
        if (g.blocked[nIdx] === 1) continue;

        const isSeen = seenVersion[nIdx] === sid;
        if (isSeen && closed[nIdx] === 1) continue;

        if (dc !== 0 && dr !== 0) {
          if (g.blocked[row * g.cols + nc] === 1 || g.blocked[nr * g.cols + col] === 1) {
            continue;
          }
        }

        const tentativeG = gScore[currentIdx] + cost;
        const prevG = isSeen ? gScore[nIdx] : Infinity;
        if (tentativeG < prevG) {
          seenVersion[nIdx] = sid;
          closed[nIdx] = 0;
          cameFrom[nIdx] = currentIdx;
          gScore[nIdx] = tentativeG;
          const ndx = Math.abs(goalCol - nc);
          const ndy = Math.abs(goalRow - nr);
          const nH = ndx + ndy + octileK * (ndx < ndy ? ndx : ndy);
          this.heapPush(nIdx, tentativeG + nH * 1.25);
        }
      }
    }

    if (bestNodeIdx !== startIdx) {
      return this.reconstructPath(cameFrom, startIdx, bestNodeIdx, null, null);
    }
    return [];
  }

  private reconstructPath(
    cameFrom: Int32Array,
    startIdx: number,
    endIdx: number,
    exactGoalX: number | null,
    exactGoalZ: number | null
  ): Array<{ x: number; z: number }> {
    const raw: Array<{ x: number; z: number }> = [];
    let curr = endIdx;
    while (curr !== -1 && curr !== startIdx) {
      const col = curr % this.walkableGrid.cols;
      const row = (curr - col) / this.walkableGrid.cols;
      raw.push(gridToWorld(col, row, this.walkableGrid));
      curr = cameFrom[curr];
    }
    raw.reverse();
    if (raw.length > 0 && exactGoalX !== null && exactGoalZ !== null) {
      raw[raw.length - 1] = { x: exactGoalX, z: exactGoalZ };
    }
    if (raw.length <= 2) return raw;

    const simplified: Array<{ x: number; z: number }> = [raw[0]];
    for (let i = 1; i < raw.length - 1; i++) {
      const prev = simplified[simplified.length - 1];
      const next = raw[i + 1];
      const dx1 = raw[i].x - prev.x;
      const dz1 = raw[i].z - prev.z;
      const dx2 = next.x - raw[i].x;
      const dz2 = next.z - raw[i].z;
      if (Math.abs(dx1 * dz2 - dz1 * dx2) > 0.05) {
        simplified.push(raw[i]);
      }
    }
    simplified.push(raw[raw.length - 1]);
    return simplified;
  }
}
