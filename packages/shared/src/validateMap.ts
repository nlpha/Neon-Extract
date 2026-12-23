import {
  circleIntersectsOBB,
  clampInt,
  findNearestWalkableCell,
  getBlockAABB,
  getBlockOBB,
  getPolygonAABB,
  isConvexPolygon,
  minDistToPolygonEdges,
  obbsStrictOverlap,
  pointInConvexPolygon,
  pointInPolygon,
  polygonArea,
  polygonsStrictOverlap,
  type AABB2D,
  type OBB2D,
} from './geometry.js';
import {
  CORP_THEMES,
  OUTER_LAYER_MAP_SIZE_M,
  SKELETON_STYLES,
  doorToColliderBlock,
  type MapDefinition,
  type MapValidationResult,
  type MapZone,
} from './mapSchema.js';

export interface RasterizedGrid {
  cols: number;
  rows: number;
  cellSize: number;
  halfW: number;
  halfD: number;
  originX: number;
  originZ: number;
  blocked: Uint8Array;
}

export function worldToGrid(
  x: number,
  z: number,
  grid: RasterizedGrid
): { col: number; row: number } {
  const col = Math.max(0, Math.min(grid.cols - 1, Math.floor((x - grid.originX) / grid.cellSize)));
  const row = Math.max(0, Math.min(grid.rows - 1, Math.floor((z - grid.originZ) / grid.cellSize)));
  return { col, row };
}

export function gridToWorld(col: number, row: number, grid: RasterizedGrid): { x: number; z: number } {
  return {
    x: grid.originX + (col + 0.5) * grid.cellSize,
    z: grid.originZ + (row + 0.5) * grid.cellSize,
  };
}

function computeFloorTightBounds(
  map: MapDefinition,
  targetFloor: number,
  pad: number,
  halfW: number,
  halfD: number
): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const includeAabb = (a: AABB2D): void => {
    if (a.minX < minX) minX = a.minX;
    if (a.maxX > maxX) maxX = a.maxX;
    if (a.minZ < minZ) minZ = a.minZ;
    if (a.maxZ > maxZ) maxZ = a.maxZ;
  };

  for (const block of map.blocks) {
    if ((block.floor ?? 0) !== targetFloor) continue;
    if (block.coverType === 'DECOR_ONLY') continue;
    includeAabb(getBlockAABB(block));
  }
  for (const door of map.doors ?? []) {
    if (door.floor !== targetFloor) continue;
    includeAabb(getBlockAABB(doorToColliderBlock(door)));
  }
  for (const eb of map.enterableBuildings ?? []) {
    for (const fl of eb.floors) {
      if (fl.floor !== targetFloor) continue;
      for (const rm of fl.rooms) {
        includeAabb(
          getBlockAABB({
            id: rm.id,
            meshId: '',
            x: rm.x,
            z: rm.z,
            width: rm.width,
            depth: rm.depth,
            visualHeight: 4,
            rotationY: rm.rotationY,
            coverType: 'FULL_WALL',
          })
        );
      }
    }
    for (const tr of eb.transits ?? []) {
      if (!tr.floors.includes(targetFloor)) continue;
      includeAabb(
        getBlockAABB({
          id: tr.id,
          meshId: '',
          x: tr.x,
          z: tr.z,
          width: tr.width,
          depth: tr.depth,
          visualHeight: 4,
          rotationY: tr.rotationY,
          coverType: 'FULL_WALL',
        })
      );
    }
  }
  for (const sb of map.layout?.skybridges ?? []) {
    if (!sb.walkable || sb.floor !== targetFloor) continue;
    includeAabb(
      getBlockAABB({
        id: sb.id,
        meshId: '',
        x: sb.x,
        z: sb.z,
        width: sb.length,
        depth: sb.width,
        visualHeight: 4,
        rotationY: sb.rotationY,
        coverType: 'FULL_WALL',
      })
    );
  }

  if (!Number.isFinite(minX)) return null;
  return {
    minX: Math.max(-halfW, minX - pad),
    maxX: Math.min(halfW, maxX + pad),
    minZ: Math.max(-halfD, minZ - pad),
    maxZ: Math.min(halfD, maxZ + pad),
  };
}

export function rasterizeNavGrid(
  map: MapDefinition,
  clearanceRadius: number,
  includeLowCover = true,
  cellSizeOverride?: number,
  targetFloor = 0,
  tightBounds = false
): RasterizedGrid {
  const cellSize = cellSizeOverride ?? map.navGridCellSize;
  const halfW = map.bounds.width * 0.5;
  const halfD = map.bounds.depth * 0.5;

  let originX = -halfW;
  let originZ = -halfD;
  let cols = Math.ceil(map.bounds.width / cellSize);
  let rows = Math.ceil(map.bounds.depth / cellSize);
  let isTightUpper = false;

  if (tightBounds && targetFloor > 0) {
    const pad = Math.max(8, clearanceRadius * 2 + cellSize * 2);
    const bounds = computeFloorTightBounds(map, targetFloor, pad, halfW, halfD);
    if (!bounds) {
      const blocked = new Uint8Array(4).fill(1);
      return { cols: 2, rows: 2, cellSize, halfW, halfD, originX: -cellSize, originZ: -cellSize, blocked };
    }
    originX = Math.max(-halfW, Math.floor(bounds.minX / cellSize) * cellSize);
    originZ = Math.max(-halfD, Math.floor(bounds.minZ / cellSize) * cellSize);
    cols = Math.max(2, Math.ceil((bounds.maxX - originX) / cellSize));
    rows = Math.max(2, Math.ceil((bounds.maxZ - originZ) / cellSize));
    isTightUpper = true;
  }

  const blocked = new Uint8Array(cols * rows);

  for (let row = 0; row < rows; row++) {
    const cz = originZ + (row + 0.5) * cellSize;
    const rowBlocked =
      cz - clearanceRadius < -halfD ||
      cz + clearanceRadius > halfD ||
      (isTightUpper && (row === 0 || row === rows - 1));
    const rowOffset = row * cols;
    if (rowBlocked) {
      blocked.fill(1, rowOffset, rowOffset + cols);
      continue;
    }
    if (isTightUpper) {
      blocked[rowOffset] = 1;
      blocked[rowOffset + cols - 1] = 1;
    }
    for (let col = 0; col < cols; col++) {
      const cx = originX + (col + 0.5) * cellSize;
      if (cx - clearanceRadius < -halfW) blocked[rowOffset + col] = 1;
      else break;
    }
    for (let col = cols - 1; col >= 0; col--) {
      const cx = originX + (col + 0.5) * cellSize;
      if (cx + clearanceRadius > halfW) blocked[rowOffset + col] = 1;
      else break;
    }
  }

  const invCell = 1 / cellSize;
  for (const block of map.blocks) {
    if ((block.floor ?? 0) !== targetFloor) continue;
    if (block.coverType === 'DECOR_ONLY') continue;
    if (!includeLowCover && block.coverType === 'LOW_COVER') continue;
    const b = getBlockAABB(block);

    const c0 = clampInt(Math.floor((b.minX - clearanceRadius - originX) * invCell - 0.5), 0, cols - 1);
    const c1 = clampInt(Math.ceil((b.maxX + clearanceRadius - originX) * invCell - 0.5), 0, cols - 1);
    const r0 = clampInt(Math.floor((b.minZ - clearanceRadius - originZ) * invCell - 0.5), 0, rows - 1);
    const r1 = clampInt(Math.ceil((b.maxZ + clearanceRadius - originZ) * invCell - 0.5), 0, rows - 1);

    if (b.obb) {
      const obb = b.obb;
      for (let row = r0; row <= r1; row++) {
        const cz = originZ + (row + 0.5) * cellSize;
        const rowOffset = row * cols;
        for (let col = c0; col <= c1; col++) {
          if (blocked[rowOffset + col] === 1) continue;
          const cx = originX + (col + 0.5) * cellSize;
          if (circleIntersectsOBB(cx, cz, clearanceRadius, obb)) {
            blocked[rowOffset + col] = 1;
          }
        }
      }
    } else {
      for (let row = r0; row <= r1; row++) {
        const cz = originZ + (row + 0.5) * cellSize;
        if (cz + clearanceRadius <= b.minZ || cz - clearanceRadius >= b.maxZ) continue;
        const rowOffset = row * cols;
        for (let col = c0; col <= c1; col++) {
          if (blocked[rowOffset + col] === 1) continue;
          const cx = originX + (col + 0.5) * cellSize;
          if (cx + clearanceRadius > b.minX && cx - clearanceRadius < b.maxX) {
            blocked[rowOffset + col] = 1;
          }
        }
      }
    }
  }

  return { cols, rows, cellSize, halfW, halfD, originX, originZ, blocked };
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

function isAabbOutsideBounds(aabb: AABB2D, halfW: number, halfD: number, tol = 1e-3): boolean {
  return (
    aabb.minX < -halfW - tol ||
    aabb.maxX > halfW + tol ||
    aabb.minZ < -halfD - tol ||
    aabb.maxZ > halfD + tol
  );
}

const VALID_CORP_THEMES = new Set<string>(CORP_THEMES);
const VALID_ARCHETYPES = new Set<string>(['STREET', 'COMPOUND']);
const VALID_ARTERY_KINDS = new Set<string>(['HIGHWAY', 'FREIGHT_RAIL']);
const VALID_CROSSING_KINDS = new Set<string>(['INTERSECTION', 'GRADE_CROSSING']);
const VALID_LOCAL_ROAD_KINDS = new Set<string>(['COLLECTOR', 'LOCAL_STREET', 'PEDESTRIAN_ALLEY']);
const VALID_SKELETON_STYLES = new Set<string>(SKELETON_STYLES);

interface FullWallEntry {
  id: string;
  floor: number;
  aabb: AABB2D;
  obb: OBB2D;
}

function validateBlockOverlaps(
  map: MapDefinition,
  halfW: number,
  halfD: number,
  errors: string[]
): FullWallEntry[] {
  const fullWalls: FullWallEntry[] = [];

  for (const block of map.blocks) {
    const aabb = getBlockAABB(block);
    if (isAabbOutsideBounds(aabb, halfW, halfD)) {
      errors.push(`Block '${block.id}' lies outside map bounds`);
    }

    if (!Number.isFinite(block.rotationY)) {
      errors.push(`Block '${block.id}' has non-finite rotationY`);
    }

    if (block.coverType === 'FULL_WALL' && block.visualHeight < 3.0) {
      errors.push(`FULL_WALL block '${block.id}' has visualHeight ${block.visualHeight} < 3.0m`);
    }
    if (block.coverType === 'MID_COVER' && (block.visualHeight < 1.5 || block.visualHeight > 2.8)) {
      errors.push(`MID_COVER block '${block.id}' has visualHeight ${block.visualHeight} outside [1.5, 2.8]`);
    }
    if (block.coverType === 'LOW_COVER' && (block.visualHeight < 0.85 || block.visualHeight > 1.35)) {
      errors.push(`LOW_COVER block '${block.id}' has visualHeight ${block.visualHeight} outside [0.85, 1.35]`);
    }
    if (block.coverType === 'LOW_OBSTACLE' && (block.visualHeight < 0.25 || block.visualHeight > 0.75)) {
      errors.push(
        `LOW_OBSTACLE block '${block.id}' has visualHeight ${block.visualHeight} outside [0.25, 0.75]`
      );
    }

    if (block.coverType === 'FULL_WALL') {
      fullWalls.push({ id: block.id, floor: block.floor ?? 0, aabb, obb: getBlockOBB(block) });
    }
  }

  for (let i = 0; i < fullWalls.length; i++) {
    for (let j = i + 1; j < fullWalls.length; j++) {
      if (fullWalls[i].floor !== fullWalls[j].floor) continue;
      if (!aabbStrictOverlap(fullWalls[i].aabb, fullWalls[j].aabb)) continue;
      if (obbsStrictOverlap(fullWalls[i].obb, fullWalls[j].obb, 1e-2)) {
        errors.push(`FULL_WALL blocks '${fullWalls[i].id}' and '${fullWalls[j].id}' overlap`);
      }
    }
  }

  return fullWalls;
}

function validateOrganicLayout(
  map: MapDefinition,
  halfW: number,
  halfD: number,
  errors: string[]
): void {
  const layout = map.layout;
  if (!layout) return;

  if (map.bounds.width !== OUTER_LAYER_MAP_SIZE_M || map.bounds.depth !== OUTER_LAYER_MAP_SIZE_M) {
    errors.push(`Organic layout map bounds must be ${OUTER_LAYER_MAP_SIZE_M}m x ${OUTER_LAYER_MAP_SIZE_M}m`);
  }
  if (!VALID_CORP_THEMES.has(layout.corpTheme)) {
    errors.push(`Invalid layout corpTheme '${layout.corpTheme}'`);
  }
  if (!VALID_SKELETON_STYLES.has(layout.skeletonStyle)) {
    errors.push(`Invalid layout skeletonStyle '${String(layout.skeletonStyle)}'`);
  }
  if (layout.bulkheadEdge !== null && layout.boundaries[layout.bulkheadEdge] !== 'CITY_WALL') {
    errors.push(`bulkheadEdge '${layout.bulkheadEdge}' must have border kind 'CITY_WALL'`);
  }
  if (
    layout.bulkheadEdge !== null &&
    layout.evacCheckpoint &&
    layout.evacCheckpoint.edge === layout.bulkheadEdge
  ) {
    errors.push(
      `EvacCheckpoint '${layout.evacCheckpoint.id}' cannot attach to sealed bulkhead edge '${layout.bulkheadEdge}'`
    );
  }
  if (layout.arteries.length < 1 || layout.arteries.length > 3) {
    errors.push(`Layout must define 1-3 major arteries (got ${layout.arteries.length})`);
  }
  for (const art of layout.arteries) {
    if (!VALID_ARTERY_KINDS.has(art.kind)) {
      errors.push(`Artery '${art.id}' has invalid kind '${art.kind}'`);
    }
  }
  for (const blvd of layout.boulevards ?? []) {
    const len = Math.hypot(blvd.b.x - blvd.a.x, blvd.b.z - blvd.a.z);
    if (!(blvd.width > 0) || !Number.isFinite(len) || len < 10) {
      errors.push(`Boulevard '${blvd.id}' has invalid dimensions`);
    }
  }
  for (const road of layout.localRoads ?? []) {
    const len = Math.hypot(road.b.x - road.a.x, road.b.z - road.a.z);
    if (!VALID_LOCAL_ROAD_KINDS.has(road.kind)) {
      errors.push(`LocalRoad '${road.id}' has invalid kind '${road.kind}'`);
    }
    if (!(road.width > 0) || !Number.isFinite(len) || len < 2) {
      errors.push(`LocalRoad '${road.id}' has invalid dimensions`);
    }
  }
  for (const cr of layout.crossings) {
    if (!VALID_CROSSING_KINDS.has(cr.kind)) {
      errors.push(`Crossing '${cr.id}' has invalid kind '${cr.kind}'`);
    }
  }
  if (layout.objectiveAnchors.length < 2 || layout.objectiveAnchors.length > 4) {
    errors.push(`Layout must reserve 2-4 objective anchors (got ${layout.objectiveAnchors.length})`);
  }

  const blockPolys: Array<{
    id: string;
    aabb: AABB2D;
    poly: (typeof layout.cityBlocks)[number]['polygon'];
  }> = [];
  const blockIds = new Set<string>();
  let compoundCount = 0;

  for (const cb of layout.cityBlocks) {
    if (blockIds.has(cb.id)) errors.push(`Duplicate cityBlock id '${cb.id}'`);
    blockIds.add(cb.id);
    if (!VALID_ARCHETYPES.has(cb.archetype)) {
      errors.push(`CityBlock '${cb.id}' has invalid archetype '${cb.archetype}'`);
    }
    const validPoly =
      cb.archetype === 'COMPOUND'
        ? cb.polygon.length >= 3 && polygonArea(cb.polygon) >= 50
        : isConvexPolygon(cb.polygon) && polygonArea(cb.polygon) >= 50;
    if (!validPoly) {
      errors.push(`CityBlock '${cb.id}' must be a valid non-degenerate polygon`);
      continue;
    }
    const aabb = getPolygonAABB(cb.polygon);
    if (isAabbOutsideBounds(aabb, halfW, halfD)) {
      errors.push(`CityBlock '${cb.id}' lies outside map bounds`);
    }
    if (cb.archetype === 'COMPOUND') {
      compoundCount++;
      if (cb.corpTheme !== layout.corpTheme) {
        errors.push(`COMPOUND '${cb.id}' corpTheme must match map corpTheme '${layout.corpTheme}'`);
      }
      const gateCount = cb.gates?.length ?? 0;
      if (gateCount < 1 || gateCount > 5) {
        errors.push(`COMPOUND '${cb.id}' must have 1-5 gates/breaches (got ${gateCount})`);
      }
    }
    blockPolys.push({ id: cb.id, aabb, poly: cb.polygon });
  }

  if (compoundCount < 2) {
    errors.push(`Layout must contain at least 2 COMPOUND cityBlocks (got ${compoundCount})`);
  }

  for (let i = 0; i < blockPolys.length; i++) {
    for (let j = i + 1; j < blockPolys.length; j++) {
      if (!aabbStrictOverlap(blockPolys[i].aabb, blockPolys[j].aabb)) continue;
      const polyA = blockPolys[i].poly;
      const polyB = blockPolys[j].poly;
      const overlaps =
        isConvexPolygon(polyA) && isConvexPolygon(polyB)
          ? polygonsStrictOverlap(polyA, polyB, 1e-2)
          : polyA.some((p) => pointInPolygon(p.x, p.z, polyB)) ||
            polyB.some((p) => pointInPolygon(p.x, p.z, polyA));
      if (overlaps) {
        errors.push(`CityBlocks '${blockPolys[i].id}' and '${blockPolys[j].id}' overlap`);
      }
    }
  }

  for (const util of layout.cityUtilities) {
    if (
      util.x - util.radius < -halfW - 1e-3 ||
      util.x + util.radius > halfW + 1e-3 ||
      util.z - util.radius < -halfD - 1e-3 ||
      util.z + util.radius > halfD + 1e-3
    ) {
      errors.push(`CityUtility '${util.id}' lies outside map bounds`);
    }
  }

  for (const pipe of layout.overheadPipes) {
    if (pipe.elevationY <= 4.0) {
      errors.push(`OverheadPipe '${pipe.id}' must have elevationY > 4.0m (got ${pipe.elevationY})`);
    }
    if (pipe.points.length < 2) {
      errors.push(`OverheadPipe '${pipe.id}' must have at least 2 points`);
    }
  }

  const plazaIds = new Set<string>();
  for (const plaza of layout.plazas ?? []) {
    if (plazaIds.has(plaza.id)) errors.push(`Duplicate plaza id '${plaza.id}'`);
    plazaIds.add(plaza.id);
    if (!isConvexPolygon(plaza.polygon) || polygonArea(plaza.polygon) < 50) {
      errors.push(`CivicPlaza '${plaza.id}' must have a valid non-degenerate convex polygon`);
      continue;
    }
    const pAabb = getPolygonAABB(plaza.polygon);
    if (isAabbOutsideBounds(pAabb, halfW, halfD)) {
      errors.push(`CivicPlaza '${plaza.id}' lies outside map bounds`);
    }
    for (const bp of blockPolys) {
      if (!aabbStrictOverlap(pAabb, bp.aabb)) continue;
      const overlaps = isConvexPolygon(bp.poly)
        ? polygonsStrictOverlap(plaza.polygon, bp.poly, 1e-2)
        : plaza.polygon.some((p) => pointInPolygon(p.x, p.z, bp.poly)) ||
          bp.poly.some((p) => pointInPolygon(p.x, p.z, plaza.polygon));
      if (overlaps) {
        errors.push(`CivicPlaza '${plaza.id}' overlaps CityBlock '${bp.id}'`);
      }
    }
  }

  const blockIdSet = new Set(map.blocks.map((b) => b.id));
  for (const eb of map.enterableBuildings ?? []) {
    blockIdSet.add(eb.id);
    for (const uw of eb.upperWings) blockIdSet.add(uw.id);
  }
  for (const sb of layout.skybridges ?? []) {
    if (sb.elevationY <= 4.0) {
      errors.push(`Skybridge '${sb.id}' must have elevationY > 4.0m (got ${sb.elevationY})`);
    }
    if (!(sb.length > 0 && sb.width > 0 && sb.thickness > 0) || !Number.isFinite(sb.rotationY)) {
      errors.push(`Skybridge '${sb.id}' has invalid dimensions or rotation`);
    }
    if (!blockIdSet.has(sb.fromBuildingId) || !blockIdSet.has(sb.toBuildingId)) {
      errors.push(`Skybridge '${sb.id}' references missing building id`);
    }
  }

  for (const anchor of layout.objectiveAnchors) {
    if (
      anchor.x - anchor.radius < -halfW ||
      anchor.x + anchor.radius > halfW ||
      anchor.z - anchor.radius < -halfD ||
      anchor.z + anchor.radius > halfD
    ) {
      errors.push(`ObjectiveAnchor '${anchor.id}' lies outside map bounds`);
    }
  }
}

function validateSchemaAndBounds(
  map: MapDefinition,
  halfW: number,
  halfD: number,
  errors: string[]
): { spawns: MapZone[]; extracts: MapZone[] } {
  validateOrganicLayout(map, halfW, halfD, errors);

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

  return { spawns, extracts };
}

function validateEnterablesAndDoors(
  map: MapDefinition,
  halfW: number,
  halfD: number,
  fullWalls: readonly FullWallEntry[],
  errors: string[]
): void {
  const ebById = new Map<string, NonNullable<MapDefinition['enterableBuildings']>[number]>();
  for (const eb of map.enterableBuildings ?? []) {
    if (ebById.has(eb.id)) errors.push(`Duplicate enterableBuilding id '${eb.id}'`);
    ebById.set(eb.id, eb);
    if (!(eb.width >= 10 && eb.depth >= 10 && eb.ceilingHeight >= 3.2) || !Number.isFinite(eb.rotationY)) {
      errors.push(`EnterableBuilding '${eb.id}' has invalid footprint or ceilingHeight`);
    }
    if (eb.floors.length === 0) {
      errors.push(`EnterableBuilding '${eb.id}' must define at least one floor plan`);
    }
    for (const uw of eb.upperWings) {
      if (!(uw.width > 0 && uw.depth > 0 && uw.topY > uw.baseY && uw.baseY >= 3.2)) {
        errors.push(`EnterableBuilding '${eb.id}' upperWing '${uw.id}' has invalid dimensions`);
      }
    }
  }

  const doorObbs: FullWallEntry[] = [];
  const extDoorsPerBuilding = new Map<string, number>();
  const doorIds = new Set<string>();

  for (const door of map.doors ?? []) {
    if (doorIds.has(door.id)) errors.push(`Duplicate door id '${door.id}'`);
    doorIds.add(door.id);
    if (!ebById.has(door.buildingId)) {
      errors.push(`Door '${door.id}' references unknown enterableBuilding '${door.buildingId}'`);
    }
    if (!(door.width >= 2.2 && door.depth >= 0.15 && door.visualHeight >= 2.4) || !Number.isFinite(door.rotationY)) {
      errors.push(`Door '${door.id}' has invalid dimensions or rotationY`);
    }
    const asBlk = doorToColliderBlock(door);
    const dAabb = getBlockAABB(asBlk);
    const dObb = getBlockOBB(asBlk);
    if (isAabbOutsideBounds(dAabb, halfW, halfD)) {
      errors.push(`Door '${door.id}' lies outside map bounds`);
    }
    for (const fw of fullWalls) {
      if (fw.floor !== door.floor) continue;
      if (aabbStrictOverlap(dAabb, fw.aabb) && obbsStrictOverlap(dObb, fw.obb, 2e-2)) {
        errors.push(`Door '${door.id}' overlaps FULL_WALL '${fw.id}'`);
      }
    }
    for (const prev of doorObbs) {
      if (prev.floor !== door.floor) continue;
      if (aabbStrictOverlap(dAabb, prev.aabb) && obbsStrictOverlap(dObb, prev.obb, 2e-2)) {
        errors.push(`Door '${door.id}' overlaps Door '${prev.id}'`);
      }
    }
    doorObbs.push({ id: door.id, floor: door.floor, aabb: dAabb, obb: dObb });
    if (door.isExterior && door.floor === 0) {
      extDoorsPerBuilding.set(door.buildingId, (extDoorsPerBuilding.get(door.buildingId) ?? 0) + 1);
    }
  }

  for (const eb of map.enterableBuildings ?? []) {
    const extCount = extDoorsPerBuilding.get(eb.id) ?? 0;
    if (extCount < 2) {
      errors.push(`EnterableBuilding '${eb.id}' must have at least 2 exterior doors (got ${extCount})`);
    }
  }
}

function findNearestWalkableIdx(
  navGrid: RasterizedGrid,
  wx: number,
  wz: number,
  maxRadiusCells = 3
): number | null {
  const start = worldToGrid(wx, wz, navGrid);
  const cell = findNearestWalkableCell(navGrid.blocked, navGrid.cols, start.col, start.row, maxRadiusCells);
  return cell ? cell.gz * navGrid.cols + cell.gx : null;
}

function floodFillWalkable(
  navGrid: RasterizedGrid,
  startGx: number,
  startGz: number,
  visited: Int32Array | Uint8Array,
  markValue: number,
  queue: Int32Array
): void {
  const { cols, rows, blocked } = navGrid;
  const startIdx = startGz * cols + startGx;
  if (visited[startIdx] !== 0 || blocked[startIdx] !== 0) return;

  visited[startIdx] = markValue;
  let head = 0;
  let tail = 0;
  queue[tail++] = startIdx;

  while (head < tail) {
    const curr = queue[head++];
    const col = curr % cols;
    const row = (curr - col) / cols;

    if (col + 1 < cols && visited[curr + 1] === 0 && blocked[curr + 1] === 0) {
      visited[curr + 1] = markValue;
      queue[tail++] = curr + 1;
    }
    if (col - 1 >= 0 && visited[curr - 1] === 0 && blocked[curr - 1] === 0) {
      visited[curr - 1] = markValue;
      queue[tail++] = curr - 1;
    }
    if (row + 1 < rows && visited[curr + cols] === 0 && blocked[curr + cols] === 0) {
      visited[curr + cols] = markValue;
      queue[tail++] = curr + cols;
    }
    if (row - 1 >= 0 && visited[curr - cols] === 0 && blocked[curr - cols] === 0) {
      visited[curr - cols] = markValue;
      queue[tail++] = curr - cols;
    }
  }
}

function validateConnectivity(
  map: MapDefinition,
  spawns: readonly MapZone[],
  extracts: readonly MapZone[],
  errors: string[]
): void {
  const connectivityCellSize =
    map.enterableBuildings && map.enterableBuildings.length > 0
      ? Math.min(1.0, map.navGridCellSize)
      : map.navGridCellSize;
  const navGrid = rasterizeNavGrid(map, 1.0, true, connectivityCellSize);
  const totalCells = navGrid.cols * navGrid.rows;
  const compId = new Int32Array(totalCells);
  const queue = new Int32Array(totalCells);

  const extractIndices = extracts.map((e) => ({
    id: e.id,
    idx: findNearestWalkableIdx(navGrid, e.x, e.z),
  }));

  let nextComp = 1;
  let primaryComp = 0;

  for (const spawn of spawns) {
    const startIdx = findNearestWalkableIdx(navGrid, spawn.x, spawn.z);
    if (startIdx === null) {
      errors.push(`SPAWN_AIRLOCK '${spawn.id}' is blocked on nav-grid (1.0m clearance)`);
      continue;
    }

    let spawnComp = compId[startIdx];
    if (spawnComp === 0) {
      spawnComp = nextComp++;
      const gx = startIdx % navGrid.cols;
      const gz = (startIdx - gx) / navGrid.cols;
      floodFillWalkable(navGrid, gx, gz, compId, spawnComp, queue);
    }

    if (primaryComp === 0) primaryComp = spawnComp;

    for (const extract of extractIndices) {
      if (extract.idx === null || compId[extract.idx] !== spawnComp) {
        errors.push(
          `SPAWN_AIRLOCK '${spawn.id}' has no >=2.0m clearance path to EXTRACTION_PAD '${extract.id}'`
        );
      }
    }
  }

  if (map.layout && primaryComp !== 0) {
    for (const cr of map.layout.crossings) {
      const idx = findNearestWalkableIdx(navGrid, cr.x, cr.z, 2);
      if (idx === null || compId[idx] !== primaryComp) {
        errors.push(`Crossing '${cr.id}' is not walkable/connected to primary map component`);
      }
    }
    for (const anchor of map.layout.objectiveAnchors) {
      if ((anchor.floor ?? 0) !== 0) continue;
      const idx = findNearestWalkableIdx(navGrid, anchor.x, anchor.z, 2);
      if (idx === null || compId[idx] !== primaryComp) {
        errors.push(`ObjectiveAnchor '${anchor.id}' is not reachable from spawns (>=2.0m clearance)`);
      }
    }
    for (const plaza of map.layout.plazas ?? []) {
      const idx = findNearestWalkableIdx(navGrid, plaza.x, plaza.z, 4);
      if (idx === null || compId[idx] !== primaryComp) {
        errors.push(`CivicPlaza '${plaza.id}' is not walkable/connected to primary map component`);
      }
    }
    for (const cb of map.layout.cityBlocks) {
      let connected = false;
      const centerIdx = findNearestWalkableIdx(navGrid, cb.centroid.x, cb.centroid.z, 3);
      if (
        centerIdx !== null &&
        compId[centerIdx] === primaryComp &&
        pointInPolygon(cb.centroid.x, cb.centroid.z, cb.polygon)
      ) {
        connected = true;
      } else {
        const pb = getPolygonAABB(cb.polygon);
        const minG = worldToGrid(pb.minX, pb.minZ, navGrid);
        const maxG = worldToGrid(pb.maxX, pb.maxZ, navGrid);
        const minEdgeDist = cb.archetype === 'COMPOUND' ? 3.0 : 0;
        for (let r = minG.row; r <= maxG.row && !connected; r++) {
          for (let c = minG.col; c <= maxG.col; c++) {
            if (compId[r * navGrid.cols + c] !== primaryComp) continue;
            const wp = gridToWorld(c, r, navGrid);
            const inside =
              cb.archetype === 'COMPOUND'
                ? pointInPolygon(wp.x, wp.z, cb.polygon) &&
                  minDistToPolygonEdges(wp.x, wp.z, cb.polygon) >= minEdgeDist
                : pointInConvexPolygon(wp.x, wp.z, cb.polygon, 0);
            if (inside) {
              connected = true;
              break;
            }
          }
        }
      }
      if (!connected) {
        errors.push(`CityBlock '${cb.id}' (${cb.archetype}) is isolated from primary walkable component`);
      }
    }
  }

  if (primaryComp !== 0 && map.enterableBuildings) {
    const roomSearchCells = Math.max(3, Math.ceil(4.0 / connectivityCellSize));
    const upperFloors = new Set<number>();

    for (const eb of map.enterableBuildings) {
      for (const tr of eb.transits ?? []) {
        if (!(tr.width >= 2.0 && tr.depth >= 2.0) || tr.floors.length < 2) {
          errors.push(`EnterableBuilding '${eb.id}' transit '${tr.id}' has invalid dimensions or floors`);
        }
        if (tr.floors.includes(0)) {
          const tIdx = findNearestWalkableIdx(navGrid, tr.x, tr.z, roomSearchCells);
          if (tIdx === null || compId[tIdx] !== primaryComp) {
            errors.push(
              `EnterableBuilding '${eb.id}' 0F transit '${tr.id}' is not reachable from primary walkable component`
            );
          }
        }
      }

      for (const fl of eb.floors) {
        if (fl.floor !== 0) {
          upperFloors.add(fl.floor);
          continue;
        }
        for (const room of fl.rooms) {
          const idx = findNearestWalkableIdx(navGrid, room.x, room.z, roomSearchCells);
          if (idx === null || compId[idx] !== primaryComp) {
            errors.push(
              `EnterableBuilding '${eb.id}' room '${room.id}' is not reachable from primary walkable component`
            );
          }
        }
      }
    }

    for (const uFloor of upperFloors) {
      const uNav = rasterizeNavGrid(map, 0.85, true, connectivityCellSize, uFloor);
      const uTotal = uNav.cols * uNav.rows;
      const uReach = new Uint8Array(uTotal);
      const uQueue = new Int32Array(uTotal);

      for (const eb of map.enterableBuildings) {
        for (const tr of eb.transits ?? []) {
          if (!tr.floors.includes(uFloor)) continue;
          const tIdx = findNearestWalkableIdx(uNav, tr.x, tr.z, roomSearchCells);
          if (tIdx === null) {
            errors.push(`Upper floor ${uFloor} transit '${tr.id}' in '${eb.id}' is blocked`);
          } else if (uReach[tIdx] === 0) {
            const gx = tIdx % uNav.cols;
            const gz = (tIdx - gx) / uNav.cols;
            floodFillWalkable(uNav, gx, gz, uReach, 1, uQueue);
          }
        }
      }

      for (const eb of map.enterableBuildings) {
        for (const fl of eb.floors) {
          if (fl.floor !== uFloor) continue;
          for (const room of fl.rooms) {
            const rIdx = findNearestWalkableIdx(uNav, room.x, room.z, roomSearchCells);
            if (rIdx === null || uReach[rIdx] === 0) {
              errors.push(
                `EnterableBuilding '${eb.id}' upper floor ${uFloor} room '${room.id}' is not reachable from any transit shaft`
              );
            }
          }
        }
      }

      for (const sb of map.layout?.skybridges ?? []) {
        if (!sb.walkable || sb.floor !== uFloor) continue;
        const sbIdx = findNearestWalkableIdx(uNav, sb.x, sb.z, 3);
        if (sbIdx === null || uReach[sbIdx] === 0) {
          errors.push(`Walkable Skybridge '${sb.id}' on floor ${uFloor} is not reachable from transit shafts`);
        }
      }

      for (const anchor of map.layout?.objectiveAnchors ?? []) {
        if ((anchor.floor ?? 0) !== uFloor) continue;
        const aIdx = findNearestWalkableIdx(uNav, anchor.x, anchor.z, 3);
        if (aIdx === null || uReach[aIdx] === 0) {
          errors.push(`ObjectiveAnchor '${anchor.id}' on floor ${uFloor} is not reachable from transit shafts`);
        }
      }

      for (const zone of map.zones) {
        if ((zone.floor ?? 0) !== uFloor) continue;
        const zIdx = findNearestWalkableIdx(uNav, zone.x, zone.z, 3);
        if (zIdx === null || uReach[zIdx] === 0) {
          errors.push(`Zone '${zone.id}' on floor ${uFloor} is not reachable from transit shafts`);
        }
      }

      // Verify upper-floor flood-fill never leaks outside sealed building/skybridge perimeters into the outer void
      const borderRing = Math.max(1, Math.ceil(1.0 / uNav.cellSize));
      if (uNav.cols > borderRing * 2 + 1 && uNav.rows > borderRing * 2 + 1) {
        let leakedToVoid = false;
        const topRowOff = borderRing * uNav.cols;
        const botRowOff = (uNav.rows - 1 - borderRing) * uNav.cols;
        for (let c = borderRing; c < uNav.cols - borderRing; c++) {
          if (uReach[topRowOff + c] === 1 || uReach[botRowOff + c] === 1) {
            leakedToVoid = true;
            break;
          }
        }
        const rightCol = uNav.cols - 1 - borderRing;
        for (let r = borderRing; r < uNav.rows - borderRing && !leakedToVoid; r++) {
          const rowOff = r * uNav.cols;
          if (uReach[rowOff + borderRing] === 1 || uReach[rowOff + rightCol] === 1) {
            leakedToVoid = true;
          }
        }
        if (leakedToVoid) {
          errors.push(
            `Upper floor ${uFloor} walkable area leaks outside sealed building/skybridge perimeter`
          );
        }
      }
    }
  }
}

export function validateMap(map: MapDefinition): MapValidationResult {
  const errors: string[] = [];
  const halfW = map.bounds.width * 0.5;
  const halfD = map.bounds.depth * 0.5;

  const fullWalls = validateBlockOverlaps(map, halfW, halfD, errors);
  const { spawns, extracts } = validateSchemaAndBounds(map, halfW, halfD, errors);
  validateEnterablesAndDoors(map, halfW, halfD, fullWalls, errors);
  validateConnectivity(map, spawns, extracts, errors);

  return {
    valid: errors.length === 0,
    errors,
  };
}
