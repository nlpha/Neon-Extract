import { circleIntersectsOBB, getBlockAABB, type AABB2D } from './geometry.js';
import {
  isAxisAlignedRotation,
  isOctantRotation,
  type MapDefinition,
  type MapValidationResult,
} from './mapSchema.js';

export interface RasterizedGrid {
  cols: number;
  rows: number;
  cellSize: number;
  halfW: number;
  halfD: number;
  blocked: Uint8Array; // 1 = blocked, 0 = walkable
}

export function worldToGrid(
  x: number,
  z: number,
  grid: RasterizedGrid
): { col: number; row: number } {
  const col = Math.max(0, Math.min(grid.cols - 1, Math.floor((x + grid.halfW) / grid.cellSize)));
  const row = Math.max(0, Math.min(grid.rows - 1, Math.floor((z + grid.halfD) / grid.cellSize)));
  return { col, row };
}

export function gridToWorld(col: number, row: number, grid: RasterizedGrid): { x: number; z: number } {
  return {
    x: -grid.halfW + (col + 0.5) * grid.cellSize,
    z: -grid.halfD + (row + 0.5) * grid.cellSize,
  };
}

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function rasterizeNavGrid(
  map: MapDefinition,
  clearanceRadius: number,
  includeLowCover = true
): RasterizedGrid {
  const cellSize = map.navGridCellSize;
  const cols = Math.ceil(map.bounds.width / cellSize);
  const rows = Math.ceil(map.bounds.depth / cellSize);
  const halfW = map.bounds.width * 0.5;
  const halfD = map.bounds.depth * 0.5;
  const blocked = new Uint8Array(cols * rows);

  // 1. Perimeter clearance against map bounds (O(cols + rows) border strips)
  const minValidCol = Math.ceil((clearanceRadius - cellSize * 0.5) / cellSize);
  const maxValidCol = Math.floor((map.bounds.width - clearanceRadius - cellSize * 0.5) / cellSize);
  const minValidRow = Math.ceil((clearanceRadius - cellSize * 0.5) / cellSize);
  const maxValidRow = Math.floor((map.bounds.depth - clearanceRadius - cellSize * 0.5) / cellSize);

  for (let row = 0; row < rows; row++) {
    const cz = -halfD + (row + 0.5) * cellSize;
    const rowBlocked = cz - clearanceRadius < -halfD || cz + clearanceRadius > halfD;
    const rowOffset = row * cols;
    if (rowBlocked) {
      blocked.fill(1, rowOffset, rowOffset + cols);
      continue;
    }
    const leftEnd = clampInt(minValidCol, 0, cols);
    for (let col = 0; col < leftEnd; col++) {
      const cx = -halfW + (col + 0.5) * cellSize;
      if (cx - clearanceRadius < -halfW) blocked[rowOffset + col] = 1;
    }
    const rightStart = clampInt(maxValidCol, 0, cols);
    for (let col = rightStart; col < cols; col++) {
      const cx = -halfW + (col + 0.5) * cellSize;
      if (cx + clearanceRadius > halfW) blocked[rowOffset + col] = 1;
    }
  }
  // Ensure top/bottom strips beyond minValidRow/maxValidRow are checked accurately
  for (let row = 0; row < clampInt(minValidRow, 0, rows); row++) {
    const cz = -halfD + (row + 0.5) * cellSize;
    if (cz - clearanceRadius < -halfD) blocked.fill(1, row * cols, (row + 1) * cols);
  }
  for (let row = clampInt(maxValidRow, 0, rows); row < rows; row++) {
    const cz = -halfD + (row + 0.5) * cellSize;
    if (cz + clearanceRadius > halfD) blocked.fill(1, row * cols, (row + 1) * cols);
  }

  // 2. Rasterize each solid block strictly inside its conservative outer-AABB cell span
  const invCell = 1 / cellSize;
  for (const block of map.blocks) {
    if (block.coverType === 'DECOR_ONLY') continue;
    if (!includeLowCover && block.coverType === 'LOW_COVER') continue;
    const b = getBlockAABB(block);

    const c0 = clampInt(
      Math.floor((b.minX - clearanceRadius + halfW) * invCell - 0.5),
      0,
      cols - 1
    );
    const c1 = clampInt(
      Math.ceil((b.maxX + clearanceRadius + halfW) * invCell - 0.5),
      0,
      cols - 1
    );
    const r0 = clampInt(
      Math.floor((b.minZ - clearanceRadius + halfD) * invCell - 0.5),
      0,
      rows - 1
    );
    const r1 = clampInt(
      Math.ceil((b.maxZ + clearanceRadius + halfD) * invCell - 0.5),
      0,
      rows - 1
    );

    if (b.obb) {
      const obb = b.obb;
      for (let row = r0; row <= r1; row++) {
        const cz = -halfD + (row + 0.5) * cellSize;
        const rowOffset = row * cols;
        for (let col = c0; col <= c1; col++) {
          if (blocked[rowOffset + col] === 1) continue;
          const cx = -halfW + (col + 0.5) * cellSize;
          if (circleIntersectsOBB(cx, cz, clearanceRadius, obb)) {
            blocked[rowOffset + col] = 1;
          }
        }
      }
    } else {
      for (let row = r0; row <= r1; row++) {
        const cz = -halfD + (row + 0.5) * cellSize;
        if (cz + clearanceRadius <= b.minZ || cz - clearanceRadius >= b.maxZ) continue;
        const rowOffset = row * cols;
        for (let col = c0; col <= c1; col++) {
          if (blocked[rowOffset + col] === 1) continue;
          const cx = -halfW + (col + 0.5) * cellSize;
          if (cx + clearanceRadius > b.minX && cx - clearanceRadius < b.maxX) {
            blocked[rowOffset + col] = 1;
          }
        }
      }
    }
  }

  return { cols, rows, cellSize, halfW, halfD, blocked };
}

function aabbStrictOverlap(a: AABB2D, b: AABB2D): boolean {
  const eps = 1e-4;
  return (
    a.minX < b.maxX - eps &&
    a.maxX > b.minX + eps &&
    a.minZ < b.maxZ - eps &&
    a.maxZ > b.minZ + eps
  );
}

const VALID_ENTRY_SIDES = new Set(['N', 'S', 'E', 'W']);

/**
 * Validates map bounds, block rotations, cover heights, non-overlapping FULL_WALL colliders,
 * optional districts & reservedMegaBuildings, and walkable path connectivity with >= 2.0m clearance
 * (1.0m radius) between every SPAWN_AIRLOCK and every EXTRACTION_PAD.
 */
export function validateMap(map: MapDefinition): MapValidationResult {
  const errors: string[] = [];
  const halfW = map.bounds.width * 0.5;
  const halfD = map.bounds.depth * 0.5;

  const fullWallAABBs: Array<{ id: string; aabb: AABB2D }> = [];

  for (const block of map.blocks) {
    const aabb = getBlockAABB(block);
    if (
      aabb.minX < -halfW - 1e-4 ||
      aabb.maxX > halfW + 1e-4 ||
      aabb.minZ < -halfD - 1e-4 ||
      aabb.maxZ > halfD + 1e-4
    ) {
      errors.push(`Block '${block.id}' lies outside map bounds`);
    }

    if (block.coverType === 'FULL_WALL') {
      if (!isAxisAlignedRotation(block.rotationY)) {
        errors.push(
          `FULL_WALL block '${block.id}' rotationY=${block.rotationY} must be axis-aligned (0 or Math.PI/2)`
        );
      }
    } else if (!isOctantRotation(block.rotationY)) {
      errors.push(
        `Block '${block.id}' rotationY=${block.rotationY} must align to 8 octant directions (k * Math.PI/4)`
      );
    }

    if (block.coverType === 'FULL_WALL' && block.visualHeight < 3.0) {
      errors.push(`FULL_WALL block '${block.id}' has visualHeight ${block.visualHeight} < 3.0m`);
    }
    if (
      block.coverType === 'MID_COVER' &&
      (block.visualHeight < 1.5 || block.visualHeight > 2.8)
    ) {
      errors.push(
        `MID_COVER block '${block.id}' has visualHeight ${block.visualHeight} outside [1.5, 2.8]`
      );
    }
    if (
      block.coverType === 'LOW_COVER' &&
      (block.visualHeight < 0.85 || block.visualHeight > 1.35)
    ) {
      errors.push(
        `LOW_COVER block '${block.id}' has visualHeight ${block.visualHeight} outside [0.85, 1.35]`
      );
    }

    if (block.coverType === 'FULL_WALL') {
      fullWallAABBs.push({ id: block.id, aabb });
    }
  }

  // Check overlapping FULL_WALL colliders
  for (let i = 0; i < fullWallAABBs.length; i++) {
    for (let j = i + 1; j < fullWallAABBs.length; j++) {
      if (aabbStrictOverlap(fullWallAABBs[i].aabb, fullWallAABBs[j].aabb)) {
        errors.push(
          `FULL_WALL blocks '${fullWallAABBs[i].id}' and '${fullWallAABBs[j].id}' overlap`
        );
      }
    }
  }

  // Optional districts validation
  const districtIds = new Set<string>();
  if (map.districts) {
    for (const dist of map.districts) {
      if (districtIds.has(dist.id)) {
        errors.push(`Duplicate district id '${dist.id}'`);
      }
      districtIds.add(dist.id);
      if (
        dist.dangerTier !== 1 &&
        dist.dangerTier !== 2 &&
        dist.dangerTier !== 3 &&
        dist.dangerTier !== 4
      ) {
        errors.push(`District '${dist.id}' has invalid dangerTier ${dist.dangerTier}`);
      }
      const { minX, maxX, minZ, maxZ } = dist.bounds;
      if (!(minX < maxX && minZ < maxZ)) {
        errors.push(`District '${dist.id}' has degenerate bounds`);
      }
      if (
        minX < -halfW - 1e-4 ||
        maxX > halfW + 1e-4 ||
        minZ < -halfD - 1e-4 ||
        maxZ > halfD + 1e-4
      ) {
        errors.push(`District '${dist.id}' lies outside map bounds`);
      }
    }
  }

  // Optional reservedMegaBuildings validation
  if (map.reservedMegaBuildings) {
    const padIds = new Set<string>();
    for (const pad of map.reservedMegaBuildings) {
      if (padIds.has(pad.buildingId)) {
        errors.push(`Duplicate reservedMegaBuildings id '${pad.buildingId}'`);
      }
      padIds.add(pad.buildingId);
      if (!(pad.width > 0 && pad.depth > 0)) {
        errors.push(`Reserved pad '${pad.buildingId}' must have positive width and depth`);
      }
      const pMinX = pad.x - pad.width * 0.5;
      const pMaxX = pad.x + pad.width * 0.5;
      const pMinZ = pad.z - pad.depth * 0.5;
      const pMaxZ = pad.z + pad.depth * 0.5;
      if (
        pMinX < -halfW - 1e-4 ||
        pMaxX > halfW + 1e-4 ||
        pMinZ < -halfD - 1e-4 ||
        pMaxZ > halfD + 1e-4
      ) {
        errors.push(`Reserved pad '${pad.buildingId}' lies outside map bounds`);
      }
      if (map.districts && map.districts.length > 0 && !districtIds.has(pad.districtId)) {
        errors.push(
          `Reserved pad '${pad.buildingId}' references unknown districtId '${pad.districtId}'`
        );
      }
      for (const side of pad.entrySides) {
        if (!VALID_ENTRY_SIDES.has(side)) {
          errors.push(`Reserved pad '${pad.buildingId}' has invalid entrySide '${side}'`);
        }
      }
    }
  }

  // Zones bounds
  const spawns = map.zones.filter((z) => z.type === 'SPAWN_AIRLOCK');
  const extracts = map.zones.filter((z) => z.type === 'EXTRACTION_PAD');

  if (spawns.length === 0) errors.push('Map must define at least one SPAWN_AIRLOCK zone');
  if (extracts.length === 0) errors.push('Map must define at least one EXTRACTION_PAD zone');

  for (const zone of map.zones) {
    if (
      zone.x - zone.radius < -halfW ||
      zone.x + zone.radius > halfW ||
      zone.z - zone.radius < -halfD ||
      zone.z + zone.radius > halfD
    ) {
      errors.push(`Zone '${zone.id}' lies outside map bounds`);
    }
  }

  for (let i = 0; i < map.lootSpawns.length; i++) {
    const ls = map.lootSpawns[i];
    if (ls.x < -halfW || ls.x > halfW || ls.z < -halfD || ls.z > halfD) {
      errors.push(`Loot spawn #${i} (${ls.x}, ${ls.z}) lies outside map bounds`);
    }
  }

  // Connectivity BFS with 1.0m clearance radius (min 2.0m passage), single component pass per spawn component
  const navGrid = rasterizeNavGrid(map, 1.0, true);
  const totalCells = navGrid.cols * navGrid.rows;
  const compId = new Int32Array(totalCells);
  const queue = new Int32Array(totalCells);

  const findNearestWalkable = (wx: number, wz: number): number | null => {
    const start = worldToGrid(wx, wz, navGrid);
    const startIdx = start.row * navGrid.cols + start.col;
    if (navGrid.blocked[startIdx] === 0) return startIdx;
    for (let r = 1; r <= 3; r++) {
      for (let dr = -r; dr <= r; dr++) {
        for (let dc = -r; dc <= r; dc++) {
          const nc = start.col + dc;
          const nr = start.row + dr;
          if (nc >= 0 && nc < navGrid.cols && nr >= 0 && nr < navGrid.rows) {
            const idx = nr * navGrid.cols + nc;
            if (navGrid.blocked[idx] === 0) return idx;
          }
        }
      }
    }
    return null;
  };

  const extractIndices = extracts.map((e) => ({
    id: e.id,
    idx: findNearestWalkable(e.x, e.z),
  }));

  let nextComp = 1;
  const cols = navGrid.cols;
  const rows = navGrid.rows;
  const blocked = navGrid.blocked;

  for (const spawn of spawns) {
    const startIdx = findNearestWalkable(spawn.x, spawn.z);
    if (startIdx === null) {
      errors.push(`SPAWN_AIRLOCK '${spawn.id}' is blocked on nav-grid (1.0m clearance)`);
      continue;
    }

    let spawnComp = compId[startIdx];
    if (spawnComp === 0) {
      spawnComp = nextComp++;
      compId[startIdx] = spawnComp;
      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;

      while (head < tail) {
        const curr = queue[head++];
        const col = curr % cols;
        const row = (curr - col) / cols;

        if (col + 1 < cols) {
          const nIdx = curr + 1;
          if (compId[nIdx] === 0 && blocked[nIdx] === 0) {
            compId[nIdx] = spawnComp;
            queue[tail++] = nIdx;
          }
        }
        if (col - 1 >= 0) {
          const nIdx = curr - 1;
          if (compId[nIdx] === 0 && blocked[nIdx] === 0) {
            compId[nIdx] = spawnComp;
            queue[tail++] = nIdx;
          }
        }
        if (row + 1 < rows) {
          const nIdx = curr + cols;
          if (compId[nIdx] === 0 && blocked[nIdx] === 0) {
            compId[nIdx] = spawnComp;
            queue[tail++] = nIdx;
          }
        }
        if (row - 1 >= 0) {
          const nIdx = curr - cols;
          if (compId[nIdx] === 0 && blocked[nIdx] === 0) {
            compId[nIdx] = spawnComp;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    for (const extract of extractIndices) {
      if (extract.idx === null || compId[extract.idx] !== spawnComp) {
        errors.push(
          `SPAWN_AIRLOCK '${spawn.id}' has no >=2.0m clearance path to EXTRACTION_PAD '${extract.id}'`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
