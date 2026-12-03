import {
  getBlockAABB,
  hasLineOfSight,
  rasterizeNavGrid,
  worldToGrid,
  gridToWorld,
  type AABB2D,
  type MapDefinition,
  type RasterizedGrid,
} from '@neon-extract/shared';

interface AStarNode {
  idx: number;
  f: number;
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

function heapPush(heap: AStarNode[], node: AStarNode): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p].f <= heap[i].f) break;
    const tmp = heap[p];
    heap[p] = heap[i];
    heap[i] = tmp;
    i = p;
  }
}

function heapPop(heap: AStarNode[]): AStarNode {
  const top = heap[0];
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    const n = heap.length;
    while (true) {
      let smallest = i;
      const l = (i << 1) + 1;
      const r = l + 1;
      if (l < n && heap[l].f < heap[smallest].f) smallest = l;
      if (r < n && heap[r].f < heap[smallest].f) smallest = r;
      if (smallest === i) break;
      const tmp = heap[i];
      heap[i] = heap[smallest];
      heap[smallest] = tmp;
      i = smallest;
    }
  }
  return top;
}

export class NavGrid {
  public readonly map: MapDefinition;
  public readonly fullWallAABBs: AABB2D[];
  public readonly allSolidAABBs: AABB2D[];
  public readonly walkableGrid: RasterizedGrid;

  private readonly gScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly closed: Uint8Array;

  constructor(map: MapDefinition) {
    this.map = map;
    this.fullWallAABBs = [];
    this.allSolidAABBs = [];

    for (const block of map.blocks) {
      if (block.coverType === 'DECOR_ONLY') continue;
      const aabb = getBlockAABB(block);
      this.allSolidAABBs.push(aabb);
      if (block.coverType === 'FULL_WALL') {
        this.fullWallAABBs.push(aabb);
      }
    }

    this.walkableGrid = rasterizeNavGrid(map, 0.55, true);
    const total = this.walkableGrid.cols * this.walkableGrid.rows;
    this.gScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.closed = new Uint8Array(total);
  }

  public hasWallLOS(x1: number, z1: number, x2: number, z2: number): boolean {
    return hasLineOfSight(x1, z1, x2, z2, this.fullWallAABBs);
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
   * 8-directional A* pathfinding using a binary min-heap and pre-allocated buffers.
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
    gScore.fill(Infinity);
    cameFrom.fill(-1);
    closed.fill(0);

    const goalCol = goalIdx % g.cols;
    const goalRow = (goalIdx - goalCol) / g.cols;

    const heuristic = (idx: number): number => {
      const c = idx % g.cols;
      const r = (idx - c) / g.cols;
      return Math.hypot(goalCol - c, goalRow - r);
    };

    const open: AStarNode[] = [{ idx: startIdx, f: heuristic(startIdx) }];
    gScore[startIdx] = 0;

    let iterations = 0;
    const maxIterations = 2500;

    while (open.length > 0 && iterations++ < maxIterations) {
      const current = heapPop(open);
      if (current.idx === goalIdx) {
        return this.reconstructPath(cameFrom, startIdx, goalIdx, goalX, goalZ);
      }

      if (closed[current.idx] === 1) continue;
      closed[current.idx] = 1;

      const col = current.idx % g.cols;
      const row = (current.idx - col) / g.cols;

      for (let d = 0; d < DIRS.length; d++) {
        const dc = DIRS[d][0];
        const dr = DIRS[d][1];
        const cost = DIRS[d][2];
        const nc = col + dc;
        const nr = row + dr;

        if (nc < 0 || nc >= g.cols || nr < 0 || nr >= g.rows) continue;
        const nIdx = nr * g.cols + nc;
        if (closed[nIdx] === 1 || g.blocked[nIdx] === 1) continue;

        if (dc !== 0 && dr !== 0) {
          if (g.blocked[row * g.cols + nc] === 1 || g.blocked[nr * g.cols + col] === 1) {
            continue;
          }
        }

        const tentativeG = gScore[current.idx] + cost;
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = current.idx;
          gScore[nIdx] = tentativeG;
          heapPush(open, { idx: nIdx, f: tentativeG + heuristic(nIdx) });
        }
      }
    }

    return [{ x: goalX, z: goalZ }];
  }

  private reconstructPath(
    cameFrom: Int32Array,
    startIdx: number,
    goalIdx: number,
    exactGoalX: number,
    exactGoalZ: number
  ): Array<{ x: number; z: number }> {
    const raw: Array<{ x: number; z: number }> = [];
    let curr = goalIdx;
    while (curr !== -1 && curr !== startIdx) {
      const col = curr % this.walkableGrid.cols;
      const row = (curr - col) / this.walkableGrid.cols;
      raw.push(gridToWorld(col, row, this.walkableGrid));
      curr = cameFrom[curr];
    }
    raw.reverse();
    if (raw.length > 0) {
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
