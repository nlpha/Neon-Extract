import { getBlockAABB, type AABB2D } from './geometry.js';
import type { MapDefinition, MapValidationResult } from './mapSchema.js';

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

  const solidAABBs: AABB2D[] = [];
  for (const block of map.blocks) {
    if (block.coverType === 'DECOR_ONLY') continue;
    if (!includeLowCover && block.coverType === 'LOW_COVER') continue;
    solidAABBs.push(getBlockAABB(block));
  }

  for (let row = 0; row < rows; row++) {
    const cz = -halfD + (row + 0.5) * cellSize;
    for (let col = 0; col < cols; col++) {
      const cx = -halfW + (col + 0.5) * cellSize;

      // Perimeter clearance against map bounds
      if (
        cx - clearanceRadius < -halfW ||
        cx + clearanceRadius > halfW ||
        cz - clearanceRadius < -halfD ||
        cz + clearanceRadius > halfD
      ) {
        blocked[row * cols + col] = 1;
        continue;
      }

      for (let i = 0; i < solidAABBs.length; i++) {
        const b = solidAABBs[i];
        if (
          cx + clearanceRadius > b.minX &&
          cx - clearanceRadius < b.maxX &&
          cz + clearanceRadius > b.minZ &&
          cz - clearanceRadius < b.maxZ
        ) {
          blocked[row * cols + col] = 1;
          break;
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

/**
 * Validates map bounds, cover heights, non-overlapping FULL_WALL colliders,
 * and walkable path connectivity with >= 2.0m clearance (1.0m radius) between
 * every SPAWN_AIRLOCK and every EXTRACTION_PAD.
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

  // Connectivity BFS with 1.0m clearance radius (min 2.0m passage)
  const navGrid = rasterizeNavGrid(map, 1.0, true);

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

  for (const spawn of spawns) {
    const startIdx = findNearestWalkable(spawn.x, spawn.z);
    if (startIdx === null) {
      errors.push(`SPAWN_AIRLOCK '${spawn.id}' is blocked on nav-grid (1.0m clearance)`);
      continue;
    }

    const visited = new Uint8Array(navGrid.cols * navGrid.rows);
    const queue = [startIdx];
    visited[startIdx] = 1;

    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      const col = curr % navGrid.cols;
      const row = (curr - col) / navGrid.cols;

      const neighbors = [
        [col + 1, row],
        [col - 1, row],
        [col, row + 1],
        [col, row - 1],
      ];
      for (let i = 0; i < 4; i++) {
        const nc = neighbors[i][0];
        const nr = neighbors[i][1];
        if (nc >= 0 && nc < navGrid.cols && nr >= 0 && nr < navGrid.rows) {
          const nIdx = nr * navGrid.cols + nc;
          if (visited[nIdx] === 0 && navGrid.blocked[nIdx] === 0) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }

    for (const extract of extracts) {
      const targetIdx = findNearestWalkable(extract.x, extract.z);
      if (targetIdx === null || visited[targetIdx] === 0) {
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
