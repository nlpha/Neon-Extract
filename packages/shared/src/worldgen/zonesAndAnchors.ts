import {
  OUTER_LAYER_MAP_SIZE_M,
  type CityBlock,
  type CityUtilitySite,
  type EvacCheckpoint,
  type MapColliderBlock,
  type MapDefinition,
  type MapZone,
  type ObjectiveAnchor,
} from '../mapSchema.js';
import type { Vec2 } from '../mapSchema.js';
import { gridToWorld, rasterizeNavGrid, worldToGrid } from '../validateMap.js';
import { HALF_SIZE, NAV_CELL_SIZE, round2 } from './primitives.js';

export interface ZonesAndAnchorsInput {
  blocks: MapColliderBlock[];
  cityBlocks: CityBlock[];
  cityUtilities: CityUtilitySite[];
  evacCheckpoint: EvacCheckpoint;
  hasBulkhead: boolean;
}

export interface ZonesAndAnchorsResult {
  zones: MapZone[];
  objectiveAnchors: ObjectiveAnchor[];
}

/**
 * Stage 8: Rasterizes a temporary nav grid to snap spawn airlocks, extraction pads,
 * and 2-4 reserved objective anchors onto verified walkable cells.
 */
export function placeZonesAndAnchors(input: ZonesAndAnchorsInput): ZonesAndAnchorsResult {
  const { blocks, cityBlocks, cityUtilities, evacCheckpoint, hasBulkhead } = input;

  const tempMapForNav: MapDefinition = {
    id: 'tmp',
    version: 2,
    bounds: { width: OUTER_LAYER_MAP_SIZE_M, depth: OUTER_LAYER_MAP_SIZE_M },
    navGridCellSize: NAV_CELL_SIZE,
    blocks,
    zones: [],
    lootSpawns: [],
  };
  const nav = rasterizeNavGrid(tempMapForNav, 1.0, true, 1.0);
  const totalCells = nav.cols * nav.rows;
  const reachable = new Uint8Array(totalCells);

  const snapAnyWalkable = (wx: number, wz: number, maxRadius = 24): number | null => {
    const start = worldToGrid(wx, wz, nav);
    const idx0 = start.row * nav.cols + start.col;
    if (nav.blocked[idx0] === 0) return idx0;
    for (let r = 1; r <= maxRadius; r++) {
      for (let dr = -r; dr <= r; dr++) {
        for (let dc = -r; dc <= r; dc++) {
          if (Math.abs(dr) !== r && Math.abs(dc) !== r) continue;
          const nc = start.col + dc;
          const nr = start.row + dr;
          if (nc >= 1 && nc < nav.cols - 1 && nr >= 1 && nr < nav.rows - 1) {
            const idx = nr * nav.cols + nc;
            if (nav.blocked[idx] === 0) return idx;
          }
        }
      }
    }
    return null;
  };

  // Flood-fill primary walkable component from the first southern spawn candidate
  const southSpawnZ = HALF_SIZE - 20;
  const seedIdx =
    snapAnyWalkable(-280, southSpawnZ, 36) ?? snapAnyWalkable(0, southSpawnZ, 56);
  if (seedIdx !== null) {
    const queue = new Int32Array(totalCells);
    let head = 0;
    let tail = 0;
    reachable[seedIdx] = 1;
    queue[tail++] = seedIdx;
    while (head < tail) {
      const curr = queue[head++];
      const col = curr % nav.cols;
      const row = (curr - col) / nav.cols;
      if (col + 1 < nav.cols && reachable[curr + 1] === 0 && nav.blocked[curr + 1] === 0) {
        reachable[curr + 1] = 1;
        queue[tail++] = curr + 1;
      }
      if (col - 1 >= 0 && reachable[curr - 1] === 0 && nav.blocked[curr - 1] === 0) {
        reachable[curr - 1] = 1;
        queue[tail++] = curr - 1;
      }
      if (row + 1 < nav.rows && reachable[curr + nav.cols] === 0 && nav.blocked[curr + nav.cols] === 0) {
        reachable[curr + nav.cols] = 1;
        queue[tail++] = curr + nav.cols;
      }
      if (row - 1 >= 0 && reachable[curr - nav.cols] === 0 && nav.blocked[curr - nav.cols] === 0) {
        reachable[curr - nav.cols] = 1;
        queue[tail++] = curr - nav.cols;
      }
    }
  }

  const snapWalkable = (wx: number, wz: number, maxRadius = 28): Vec2 => {
    const start = worldToGrid(wx, wz, nav);
    const idx0 = start.row * nav.cols + start.col;
    if (nav.blocked[idx0] === 0 && reachable[idx0] === 1) {
      const p = gridToWorld(start.col, start.row, nav);
      return { x: round2(p.x), z: round2(p.z) };
    }
    for (let r = 1; r <= maxRadius; r++) {
      for (let dr = -r; dr <= r; dr++) {
        for (let dc = -r; dc <= r; dc++) {
          if (Math.abs(dr) !== r && Math.abs(dc) !== r) continue;
          const nc = start.col + dc;
          const nr = start.row + dr;
          if (nc >= 1 && nc < nav.cols - 1 && nr >= 1 && nr < nav.rows - 1) {
            const idx = nr * nav.cols + nc;
            if (nav.blocked[idx] === 0 && reachable[idx] === 1) {
              const p = gridToWorld(nc, nr, nav);
              return { x: round2(p.x), z: round2(p.z) };
            }
          }
        }
      }
    }
    return { x: round2(wx), z: round2(wz) };
  };

  const zones: MapZone[] = [];
  const spawnXs = [-280, -95, 95, 280];
  for (let i = 0; i < spawnXs.length; i++) {
    const p = snapWalkable(spawnXs[i], southSpawnZ, 36);
    zones.push({ id: `spawn_${i + 1}`, type: 'SPAWN_AIRLOCK', x: p.x, z: p.z, radius: 4.0 });
  }

  const extractTargets: Array<{ id: string; x: number; z: number }> = [
    { id: 'extract_n', x: 0, z: hasBulkhead ? -(HALF_SIZE - 28) : -(HALF_SIZE - 22) },
    { id: 'extract_w', x: -(HALF_SIZE - 24), z: -190 },
    { id: 'extract_e', x: HALF_SIZE - 24, z: -190 },
  ];
  for (const et of extractTargets) {
    const p = snapWalkable(et.x, et.z, 36);
    zones.push({ id: et.id, type: 'EXTRACTION_PAD', x: p.x, z: p.z, radius: 5.0 });
  }

  const objectiveAnchors: ObjectiveAnchor[] = [];
  const addAnchor = (
    kind: ObjectiveAnchor['kind'],
    wx: number,
    wz: number,
    radius: number,
    blockId?: string
  ): boolean => {
    const p = snapWalkable(wx, wz, 36);
    if (objectiveAnchors.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < 135)) return false;
    objectiveAnchors.push({
      id: `obj_${objectiveAnchors.length + 1}_${kind.toLowerCase()}`,
      kind,
      x: p.x,
      z: p.z,
      radius,
      ...(blockId ? { blockId } : {}),
    });
    return true;
  };

  const compoundBlocks = cityBlocks.filter((b) => b.archetype === 'COMPOUND');
  let vaultSeq = 1;
  for (const comp of compoundBlocks.slice(0, 2)) {
    if (addAnchor('COMPOUND_CORE', comp.centroid.x, comp.centroid.z, 9.0, comp.id)) {
      const anc = objectiveAnchors[objectiveAnchors.length - 1];
      zones.push({
        id: `vault_${vaultSeq++}`,
        type: 'RD_VAULT',
        x: anc.x,
        z: anc.z,
        radius: 3.5,
      });
    }
  }
  if (cityUtilities.length > 0) {
    const u = cityUtilities[0];
    const offset = u.pitRadius > 0 ? u.pitRadius + 7 : 0;
    addAnchor('UTILITY_HUB', u.x + offset, u.z, 7.5);
  }
  if (objectiveAnchors.length < 4) {
    addAnchor('CHECKPOINT', evacCheckpoint.x, evacCheckpoint.z, 7.0);
  }

  return { zones, objectiveAnchors };
}
