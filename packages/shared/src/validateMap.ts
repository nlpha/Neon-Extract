import {
  circleIntersectsOBB,
  clampInt,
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

export function rasterizeNavGrid(
  map: MapDefinition,
  clearanceRadius: number,
  includeLowCover = true,
  cellSizeOverride?: number,
  targetFloor = 0
): RasterizedGrid {
  const cellSize = cellSizeOverride ?? map.navGridCellSize;
  const cols = Math.ceil(map.bounds.width / cellSize);
  const rows = Math.ceil(map.bounds.depth / cellSize);
  const halfW = map.bounds.width * 0.5;
  const halfD = map.bounds.depth * 0.5;
  const blocked = new Uint8Array(cols * rows);

  const minValidCol = Math.ceil((clearanceRadius - cellSize * 0.5) / cellSize);
  const maxValidCol = Math.floor((map.bounds.width - clearanceRadius - cellSize * 0.5) / cellSize);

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

  const invCell = 1 / cellSize;
  for (const block of map.blocks) {
    if ((block.floor ?? 0) !== targetFloor) continue;
    if (block.coverType === 'DECOR_ONLY') continue;
    if (!includeLowCover && block.coverType === 'LOW_COVER') continue;
    const b = getBlockAABB(block);

    const c0 = clampInt(Math.floor((b.minX - clearanceRadius + halfW) * invCell - 0.5), 0, cols - 1);
    const c1 = clampInt(Math.ceil((b.maxX + clearanceRadius + halfW) * invCell - 0.5), 0, cols - 1);
    const r0 = clampInt(Math.floor((b.minZ - clearanceRadius + halfD) * invCell - 0.5), 0, rows - 1);
    const r1 = clampInt(Math.ceil((b.maxZ + clearanceRadius + halfD) * invCell - 0.5), 0, rows - 1);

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

const VALID_ENTRY_SIDES = new Set<string>(['N', 'S', 'E', 'W']);
const VALID_CORP_THEMES = new Set<string>(CORP_THEMES);
const VALID_ARCHETYPES = new Set<string>(['STREET', 'COMPOUND']);
const VALID_ARTERY_KINDS = new Set<string>(['HIGHWAY', 'FREIGHT_RAIL']);
const VALID_CROSSING_KINDS = new Set<string>(['INTERSECTION', 'GRADE_CROSSING']);
const VALID_LOCAL_ROAD_KINDS = new Set<string>(['COLLECTOR', 'LOCAL_STREET', 'PEDESTRIAN_ALLEY']);
const VALID_SKELETON_STYLES = new Set<string>(SKELETON_STYLES);

export function validateMap(map: MapDefinition): MapValidationResult {
  const errors: string[] = [];
  const halfW = map.bounds.width * 0.5;
  const halfD = map.bounds.depth * 0.5;
  const isOrganicLayout = Boolean(map.layout);

  const fullWalls: Array<{ id: string; floor: number; aabb: AABB2D; obb: OBB2D }> = [];

  for (const block of map.blocks) {
    const aabb = getBlockAABB(block);
    if (
      aabb.minX < -halfW - 1e-3 ||
      aabb.maxX > halfW + 1e-3 ||
      aabb.minZ < -halfD - 1e-3 ||
      aabb.maxZ > halfD + 1e-3
    ) {
      errors.push(`Block '${block.id}' lies outside map bounds`);
    }

    if (!Number.isFinite(block.rotationY)) {
      errors.push(`Block '${block.id}' has non-finite rotationY`);
    } else if (!isOrganicLayout) {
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
    if (
      block.coverType === 'LOW_OBSTACLE' &&
      (block.visualHeight < 0.25 || block.visualHeight > 0.75)
    ) {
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
      if (!isOrganicLayout || obbsStrictOverlap(fullWalls[i].obb, fullWalls[j].obb, 1e-2)) {
        errors.push(`FULL_WALL blocks '${fullWalls[i].id}' and '${fullWalls[j].id}' overlap`);
      }
    }
  }

  // Phase 4A/4B Organic Layout validation
  if (map.layout) {
    const layout = map.layout;
    if (
      map.bounds.width !== OUTER_LAYER_MAP_SIZE_M ||
      map.bounds.depth !== OUTER_LAYER_MAP_SIZE_M
    ) {
      errors.push(
        `Organic layout map bounds must be ${OUTER_LAYER_MAP_SIZE_M}m x ${OUTER_LAYER_MAP_SIZE_M}m`
      );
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
      errors.push(
        `Layout must reserve 2-4 objective anchors (got ${layout.objectiveAnchors.length})`
      );
    }

    const blockPolys: Array<{
      id: string;
      aabb: AABB2D;
      poly: (typeof layout.cityBlocks)[number]['polygon'];
    }> = [];
    const blockIds = new Set<string>();
    let compoundCount = 0;

    for (const cb of layout.cityBlocks) {
      if (blockIds.has(cb.id)) {
        errors.push(`Duplicate cityBlock id '${cb.id}'`);
      }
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
      if (
        aabb.minX < -halfW - 1e-3 ||
        aabb.maxX > halfW + 1e-3 ||
        aabb.minZ < -halfD - 1e-3 ||
        aabb.maxZ > halfD + 1e-3
      ) {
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
        const bothConvex = isConvexPolygon(polyA) && isConvexPolygon(polyB);
        const overlaps = bothConvex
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
      if (plazaIds.has(plaza.id)) {
        errors.push(`Duplicate plaza id '${plaza.id}'`);
      }
      plazaIds.add(plaza.id);
      if (!isConvexPolygon(plaza.polygon) || polygonArea(plaza.polygon) < 50) {
        errors.push(`CivicPlaza '${plaza.id}' must have a valid non-degenerate convex polygon`);
        continue;
      }
      const pAabb = getPolygonAABB(plaza.polygon);
      if (
        pAabb.minX < -halfW - 1e-3 ||
        pAabb.maxX > halfW + 1e-3 ||
        pAabb.minZ < -halfD - 1e-3 ||
        pAabb.maxZ > halfD + 1e-3
      ) {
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
      for (const uw of eb.upperWings) {
        blockIdSet.add(uw.id);
      }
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

  // Optional districts validation
  const districtIds = new Set<string>();
  if (map.districts) {
    for (const dist of map.districts) {
      if (districtIds.has(dist.id)) errors.push(`Duplicate district id '${dist.id}'`);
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
      if (!(minX < maxX && minZ < maxZ)) errors.push(`District '${dist.id}' has degenerate bounds`);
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

  // Enterable buildings & interactive doors validation
  const ebById = new Map<string, NonNullable<MapDefinition['enterableBuildings']>[number]>();
  if (map.enterableBuildings) {
    for (const eb of map.enterableBuildings) {
      if (ebById.has(eb.id)) {
        errors.push(`Duplicate enterableBuilding id '${eb.id}'`);
      }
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
  }

  const doorObbs: Array<{ id: string; floor: number; aabb: AABB2D; obb: OBB2D }> = [];
  const extDoorsPerBuilding = new Map<string, number>();
  if (map.doors) {
    const doorIds = new Set<string>();
    for (const door of map.doors) {
      if (doorIds.has(door.id)) {
        errors.push(`Duplicate door id '${door.id}'`);
      }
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
      if (
        dAabb.minX < -halfW - 1e-3 ||
        dAabb.maxX > halfW + 1e-3 ||
        dAabb.minZ < -halfD - 1e-3 ||
        dAabb.maxZ > halfD + 1e-3
      ) {
        errors.push(`Door '${door.id}' lies outside map bounds`);
      }
      for (const fw of fullWalls) {
        if (fw.floor !== door.floor) continue;
        if (!aabbStrictOverlap(dAabb, fw.aabb)) continue;
        if (obbsStrictOverlap(dObb, fw.obb, 2e-2)) {
          errors.push(`Door '${door.id}' overlaps FULL_WALL '${fw.id}'`);
        }
      }
      for (const prev of doorObbs) {
        if (prev.floor !== door.floor) continue;
        if (!aabbStrictOverlap(dAabb, prev.aabb)) continue;
        if (obbsStrictOverlap(dObb, prev.obb, 2e-2)) {
          errors.push(`Door '${door.id}' overlaps Door '${prev.id}'`);
        }
      }
      doorObbs.push({ id: door.id, floor: door.floor, aabb: dAabb, obb: dObb });
      if (door.isExterior && door.floor === 0) {
        extDoorsPerBuilding.set(door.buildingId, (extDoorsPerBuilding.get(door.buildingId) ?? 0) + 1);
      }
    }
  }

  for (const eb of map.enterableBuildings ?? []) {
    const extCount = extDoorsPerBuilding.get(eb.id) ?? 0;
    if (extCount < 2) {
      errors.push(`EnterableBuilding '${eb.id}' must have at least 2 exterior doors (got ${extCount})`);
    }
  }

  // Connectivity BFS with 1.0m clearance radius (min 2.0m passage); sample at 1.0m cells when enterable interiors exist
  const connectivityCellSize =
    map.enterableBuildings && map.enterableBuildings.length > 0
      ? Math.min(1.0, map.navGridCellSize)
      : map.navGridCellSize;
  const navGrid = rasterizeNavGrid(map, 1.0, true, connectivityCellSize);
  const totalCells = navGrid.cols * navGrid.rows;
  const compId = new Int32Array(totalCells);
  const queue = new Int32Array(totalCells);

  const findNearestWalkable = (wx: number, wz: number, maxRadiusCells = 3): number | null => {
    const start = worldToGrid(wx, wz, navGrid);
    const startIdx = start.row * navGrid.cols + start.col;
    if (navGrid.blocked[startIdx] === 0) return startIdx;
    for (let r = 1; r <= maxRadiusCells; r++) {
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
  let primaryComp = 0;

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
      const idx = findNearestWalkable(cr.x, cr.z, 2);
      if (idx === null || compId[idx] !== primaryComp) {
        errors.push(`Crossing '${cr.id}' is not walkable/connected to primary map component`);
      }
    }
    for (const anchor of map.layout.objectiveAnchors) {
      const idx = findNearestWalkable(anchor.x, anchor.z, 2);
      if (idx === null || compId[idx] !== primaryComp) {
        errors.push(
          `ObjectiveAnchor '${anchor.id}' is not reachable from spawns (>=2.0m clearance)`
        );
      }
    }
    for (const plaza of map.layout.plazas ?? []) {
      const idx = findNearestWalkable(plaza.x, plaza.z, 4);
      if (idx === null || compId[idx] !== primaryComp) {
        errors.push(`CivicPlaza '${plaza.id}' is not walkable/connected to primary map component`);
      }
    }
    for (const cb of map.layout.cityBlocks) {
      let connected = false;
      const centerIdx = findNearestWalkable(cb.centroid.x, cb.centroid.z, 3);
      if (
        centerIdx !== null &&
        compId[centerIdx] === primaryComp &&
        pointInPolygon(cb.centroid.x, cb.centroid.z, cb.polygon)
      ) {
        connected = true;
      } else {
        // Verify at least one interior walkable cell inside the block polygon (convex or L-shaped) connects to primaryComp.
        const pb = getPolygonAABB(cb.polygon);
        const minG = worldToGrid(pb.minX, pb.minZ, navGrid);
        const maxG = worldToGrid(pb.maxX, pb.maxZ, navGrid);
        const minEdgeDist = cb.archetype === 'COMPOUND' ? 3.0 : 0;
        for (let r = minG.row; r <= maxG.row && !connected; r++) {
          for (let c = minG.col; c <= maxG.col; c++) {
            const idx = r * cols + c;
            if (compId[idx] !== primaryComp) continue;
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
        errors.push(
          `CityBlock '${cb.id}' (${cb.archetype}) is isolated from primary walkable component`
        );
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
          const tIdx = findNearestWalkable(tr.x, tr.z, roomSearchCells);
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
          const idx = findNearestWalkable(room.x, room.z, roomSearchCells);
          if (idx === null || compId[idx] !== primaryComp) {
            errors.push(
              `EnterableBuilding '${eb.id}' room '${room.id}' is not reachable from primary walkable component`
            );
          }
        }
      }
    }

    // Upper-floor reachability: every upper-floor room & walkable skybridge must connect to a transit shaft
    for (const uFloor of upperFloors) {
      const uNav = rasterizeNavGrid(map, 0.85, true, connectivityCellSize, uFloor);
      const uTotal = uNav.cols * uNav.rows;
      const uReach = new Uint8Array(uTotal);
      const uQueue = new Int32Array(uTotal);
      let uHead = 0;
      let uTail = 0;

      const findUpperCell = (wx: number, wz: number, radCells = roomSearchCells): number | null => {
        const s = worldToGrid(wx, wz, uNav);
        const sIdx = s.row * uNav.cols + s.col;
        if (uNav.blocked[sIdx] === 0) return sIdx;
        for (let r = 1; r <= radCells; r++) {
          for (let dr = -r; dr <= r; dr++) {
            for (let dc = -r; dc <= r; dc++) {
              const nc = s.col + dc;
              const nr = s.row + dr;
              if (nc >= 0 && nc < uNav.cols && nr >= 0 && nr < uNav.rows) {
                const idx = nr * uNav.cols + nc;
                if (uNav.blocked[idx] === 0) return idx;
              }
            }
          }
        }
        return null;
      };

      for (const eb of map.enterableBuildings) {
        for (const tr of eb.transits ?? []) {
          if (!tr.floors.includes(uFloor)) continue;
          const tIdx = findUpperCell(tr.x, tr.z);
          if (tIdx === null) {
            errors.push(`Upper floor ${uFloor} transit '${tr.id}' in '${eb.id}' is blocked`);
          } else if (uReach[tIdx] === 0) {
            uReach[tIdx] = 1;
            uQueue[uTail++] = tIdx;
          }
        }
      }

      while (uHead < uTail) {
        const curr = uQueue[uHead++];
        const col = curr % uNav.cols;
        const row = (curr - col) / uNav.cols;
        if (col + 1 < uNav.cols && uReach[curr + 1] === 0 && uNav.blocked[curr + 1] === 0) {
          uReach[curr + 1] = 1;
          uQueue[uTail++] = curr + 1;
        }
        if (col - 1 >= 0 && uReach[curr - 1] === 0 && uNav.blocked[curr - 1] === 0) {
          uReach[curr - 1] = 1;
          uQueue[uTail++] = curr - 1;
        }
        if (row + 1 < uNav.rows && uReach[curr + uNav.cols] === 0 && uNav.blocked[curr + uNav.cols] === 0) {
          uReach[curr + uNav.cols] = 1;
          uQueue[uTail++] = curr + uNav.cols;
        }
        if (row - 1 >= 0 && uReach[curr - uNav.cols] === 0 && uNav.blocked[curr - uNav.cols] === 0) {
          uReach[curr - uNav.cols] = 1;
          uQueue[uTail++] = curr - uNav.cols;
        }
      }

      for (const eb of map.enterableBuildings) {
        for (const fl of eb.floors) {
          if (fl.floor !== uFloor) continue;
          for (const room of fl.rooms) {
            const rIdx = findUpperCell(room.x, room.z);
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
        const sbIdx = findUpperCell(sb.x, sb.z, 3);
        if (sbIdx === null || uReach[sbIdx] === 0) {
          errors.push(`Walkable Skybridge '${sb.id}' on floor ${uFloor} is not reachable from transit shafts`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
