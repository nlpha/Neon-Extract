import {
  SpatialRaycastGrid,
  circleIntersectsOBB,
  clampInt,
  collectMapFloors,
  doorToColliderBlock,
  findNearestWalkableCell,
  getBlockAABB,
  getBlockOBB,
  getElevatorDoorId,
  getMapElevatorDoors,
  gridToWorld,
  rasterizeNavGrid,
  worldToGrid,
  type AABB2D,
  type MapColliderBlock,
  type MapDefinition,
  type OBB2D,
  type RasterizedGrid,
} from '@neon-extract/shared';

const NAV_CLEARANCE_R = 0.52;
const SERVER_NAV_CELL_M = 1.0;
const OCTILE_K = Math.SQRT2 - 2;

function octileDistance(dx: number, dz: number): number {
  const adx = Math.abs(dx);
  const adz = Math.abs(dz);
  return adx + adz + OCTILE_K * (adx < adz ? adx : adz);
}

interface NavDoorEntry {
  id: string;
  floor: number;
  aabb: AABB2D;
  obb: OBB2D;
  isOpen: boolean;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}

interface FloorNavPlane {
  floor: number;
  losGrid: SpatialRaycastGrid;
  solidGrid: SpatialRaycastGrid;
  walkableGrid: RasterizedGrid;
  baseBlocked: Uint8Array;
  doorEntries: NavDoorEntry[];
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
  /** Default floor-0 grids exposed directly for backward compatibility. */
  public readonly losGrid: SpatialRaycastGrid;
  public readonly solidGrid: SpatialRaycastGrid;
  public readonly walkableGrid: RasterizedGrid;

  private readonly planes = new Map<number, FloorNavPlane>();
  private readonly doorById = new Map<string, { plane: FloorNavPlane; entry: NavDoorEntry }>();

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
    const cellSize = Math.min(SERVER_NAV_CELL_M, map.navGridCellSize);
    const floors = collectMapFloors(map);

    for (const floor of floors) {
      this.planes.set(floor, this.buildFloorPlane(map, floor, cellSize));
    }

    const plane0 = this.planes.get(0)!;
    this.losGrid = plane0.losGrid;
    this.solidGrid = plane0.solidGrid;
    this.walkableGrid = plane0.walkableGrid;

    const total = plane0.walkableGrid.cols * plane0.walkableGrid.rows;
    this.gScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.closed = new Uint8Array(total);
    this.seenVersion = new Uint32Array(total);

    const initCap = Math.max(1024, total);
    this.heapIdx = new Int32Array(initCap);
    this.heapF = new Float32Array(initCap);
  }

  private buildFloorPlane(map: MapDefinition, floor: number, cellSize: number): FloorNavPlane {
    const losAABBs: AABB2D[] = [];
    const allSolidAABBs: AABB2D[] = [];

    for (const block of map.blocks) {
      if ((block.floor ?? 0) !== floor) continue;
      if (block.coverType === 'DECOR_ONLY' || block.coverType === 'LOW_OBSTACLE') continue;
      const aabb = getBlockAABB(block);
      allSolidAABBs.push(aabb);
      if (block.coverType === 'FULL_WALL' || block.coverType === 'MID_COVER') {
        losAABBs.push(aabb);
      }
    }

    const dynamicDoorSpecs: Array<{
      id: string;
      floor: number;
      initiallyOpen: boolean;
      block: MapColliderBlock;
    }> = [
      ...(map.doors ?? [])
        .filter((d) => d.floor === floor)
        .map((d) => ({
          id: d.id,
          floor: d.floor,
          initiallyOpen: d.initiallyOpen,
          block: doorToColliderBlock(d),
        })),
      ...getMapElevatorDoors(map).filter((ed) => ed.floor === floor),
    ];

    for (const spec of dynamicDoorSpecs) {
      const aabb = getBlockAABB(spec.block);
      allSolidAABBs.push(aabb);
      losAABBs.push(aabb);
    }

    const losGrid = new SpatialRaycastGrid(losAABBs, map.bounds, 8);
    const solidGrid = new SpatialRaycastGrid(allSolidAABBs, map.bounds, 8);
    const walkableGrid = rasterizeNavGrid(map, NAV_CLEARANCE_R, true, cellSize, floor, floor > 0);
    const baseBlocked = new Uint8Array(walkableGrid.blocked);
    const doorEntries: NavDoorEntry[] = [];

    const invCell = 1 / walkableGrid.cellSize;
    for (const spec of dynamicDoorSpecs) {
      const aabb = getBlockAABB(spec.block);
      const obb = getBlockOBB(spec.block);
      const c0 = clampInt(
        Math.floor((aabb.minX - NAV_CLEARANCE_R - walkableGrid.originX) * invCell - 0.5),
        0,
        walkableGrid.cols - 1
      );
      const c1 = clampInt(
        Math.ceil((aabb.maxX + NAV_CLEARANCE_R - walkableGrid.originX) * invCell - 0.5),
        0,
        walkableGrid.cols - 1
      );
      const r0 = clampInt(
        Math.floor((aabb.minZ - NAV_CLEARANCE_R - walkableGrid.originZ) * invCell - 0.5),
        0,
        walkableGrid.rows - 1
      );
      const r1 = clampInt(
        Math.ceil((aabb.maxZ + NAV_CLEARANCE_R - walkableGrid.originZ) * invCell - 0.5),
        0,
        walkableGrid.rows - 1
      );
      const entry: NavDoorEntry = {
        id: spec.id,
        floor: spec.floor,
        aabb,
        obb,
        isOpen: spec.initiallyOpen,
        c0,
        c1,
        r0,
        r1,
      };
      doorEntries.push(entry);
      losGrid.setItemEnabled(spec.id, !spec.initiallyOpen);
      solidGrid.setItemEnabled(spec.id, !spec.initiallyOpen);
    }

    const plane: FloorNavPlane = {
      floor,
      losGrid,
      solidGrid,
      walkableGrid,
      baseBlocked,
      doorEntries,
    };

    for (const entry of doorEntries) {
      this.doorById.set(entry.id, { plane, entry });
      if (!entry.isOpen) {
        this.stampClosedDoor(plane, entry);
      }
    }

    return plane;
  }

  private getPlane(floor = 0): FloorNavPlane {
    return this.planes.get(floor) ?? this.planes.get(0)!;
  }

  public getLosGrid(floor = 0): SpatialRaycastGrid {
    return this.getPlane(floor).losGrid;
  }

  public getSolidGrid(floor = 0): SpatialRaycastGrid {
    return this.getPlane(floor).solidGrid;
  }

  public getWalkableGrid(floor = 0): RasterizedGrid {
    return this.getPlane(floor).walkableGrid;
  }

  private stampClosedDoor(
    plane: FloorNavPlane,
    entry: NavDoorEntry,
    rStart = entry.r0,
    rEnd = entry.r1,
    cStart = entry.c0,
    cEnd = entry.c1
  ): void {
    const g = plane.walkableGrid;
    for (let row = rStart; row <= rEnd; row++) {
      const cz = g.originZ + (row + 0.5) * g.cellSize;
      const rowOff = row * g.cols;
      for (let col = cStart; col <= cEnd; col++) {
        if (g.blocked[rowOff + col] === 1) continue;
        const cx = g.originX + (col + 0.5) * g.cellSize;
        if (circleIntersectsOBB(cx, cz, NAV_CLEARANCE_R, entry.obb)) {
          g.blocked[rowOff + col] = 1;
        }
      }
    }
  }

  public setElevatorDoorOpen(shaftId: string, floor: number, isOpen: boolean): void {
    this.setDoorOpen(getElevatorDoorId(shaftId, floor), isOpen);
  }

  public setDoorOpen(doorId: string, isOpen: boolean): void {
    const found = this.doorById.get(doorId);
    if (!found || found.entry.isOpen === isOpen) return;
    const { plane, entry } = found;
    entry.isOpen = isOpen;
    plane.losGrid.setItemEnabled(doorId, !isOpen);
    plane.solidGrid.setItemEnabled(doorId, !isOpen);

    const g = plane.walkableGrid;
    for (let row = entry.r0; row <= entry.r1; row++) {
      const rowOff = row * g.cols;
      for (let col = entry.c0; col <= entry.c1; col++) {
        g.blocked[rowOff + col] = plane.baseBlocked[rowOff + col];
      }
    }

    for (const other of plane.doorEntries) {
      if (other.isOpen) continue;
      if (
        other.c1 < entry.c0 ||
        other.c0 > entry.c1 ||
        other.r1 < entry.r0 ||
        other.r0 > entry.r1
      ) {
        continue;
      }
      this.stampClosedDoor(
        plane,
        other,
        Math.max(entry.r0, other.r0),
        Math.min(entry.r1, other.r1),
        Math.max(entry.c0, other.c0),
        Math.min(entry.c1, other.c1)
      );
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

  public hasWallLOS(x1: number, z1: number, x2: number, z2: number, floor = 0): boolean {
    return this.getPlane(floor).losGrid.hasLineOfSight(x1, z1, x2, z2);
  }

  public isWalkableWorld(x: number, z: number, floor = 0): boolean {
    const g = this.getPlane(floor).walkableGrid;
    if (
      x < g.originX ||
      x >= g.originX + g.cols * g.cellSize ||
      z < g.originZ ||
      z >= g.originZ + g.rows * g.cellSize
    ) {
      return false;
    }
    const { col, row } = worldToGrid(x, z, g);
    return g.blocked[row * g.cols + col] === 0;
  }

  public findPath(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    floor = 0
  ): Array<{ x: number; z: number }> {
    const g = this.getPlane(floor).walkableGrid;
    const rawStart = worldToGrid(startX, startZ, g);
    const rawGoal = worldToGrid(goalX, goalZ, g);
    const startCell = findNearestWalkableCell(g.blocked, g.cols, rawStart.col, rawStart.row, 4);
    const goalCell = findNearestWalkableCell(g.blocked, g.cols, rawGoal.col, rawGoal.row, 4);
    if (!startCell || !goalCell) return [];
    const startIdx = startCell.gz * g.cols + startCell.gx;
    const goalIdx = goalCell.gz * g.cols + goalCell.gx;
    if (startIdx === goalIdx) return [{ x: goalX, z: goalZ }];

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

    const goalCol = goalCell.gx;
    const goalRow = goalCell.gz;
    const startH = octileDistance(goalCol - startCell.gx, goalRow - startCell.gz);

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
        return this.reconstructPath(g, cameFrom, startIdx, goalIdx, goalX, goalZ);
      }

      if (seenVersion[currentIdx] === sid && closed[currentIdx] === 1) continue;
      closed[currentIdx] = 1;

      const col = currentIdx % g.cols;
      const row = (currentIdx - col) / g.cols;
      const curH = octileDistance(goalCol - col, goalRow - row);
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
          const nH = octileDistance(goalCol - nc, goalRow - nr);
          this.heapPush(nIdx, tentativeG + nH * 1.25);
        }
      }
    }

    if (bestNodeIdx !== startIdx) {
      return this.reconstructPath(g, cameFrom, startIdx, bestNodeIdx, null, null);
    }
    return [];
  }

  private reconstructPath(
    g: RasterizedGrid,
    cameFrom: Int32Array,
    startIdx: number,
    endIdx: number,
    exactGoalX: number | null,
    exactGoalZ: number | null
  ): Array<{ x: number; z: number }> {
    const raw: Array<{ x: number; z: number }> = [];
    let curr = endIdx;
    while (curr !== -1 && curr !== startIdx) {
      const col = curr % g.cols;
      const row = (curr - col) / g.cols;
      raw.push(gridToWorld(col, row, g));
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
