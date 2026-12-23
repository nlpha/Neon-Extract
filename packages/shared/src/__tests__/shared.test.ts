import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  DOOR_CLOSE_CLEARANCE_PAD,
  DOOR_REACH_PAD,
  ElevatorSimulation,
  OUTER_LAYER_MAP_SIZE_M,
  STORY_HEIGHT_M,
  SpatialRaycastGrid,
  TRANSIT_OCCUPANCY_PAD,
  buildElevatorDirectory,
  canPlaceInGrid,
  castBulletRay,
  circleIntersectsOBB,
  computeFalloffDamage,
  createEmptyLoadout,
  createStarterKit,
  evaluateStairwellMotion,
  findNearestInteractableDoor,
  findTransitAtPoint,
  floorToElevationY,
  generateOuterLayerMap,
  getBlockAABB,
  getBlockCorners2D,
  getBlockOBB,
  getItemSellValue,
  getLoadoutSlot,
  getScaledWeaponStats,
  hasEntityLOS,
  hasLineOfSight,
  insertIntoGridBackpack,
  isItemValidForSlot,
  isLoadoutEmpty,
  isPlayerBlockingDoorClose,
  isPointInsideTransit,
  isWeaponItem,
  moveItemInGrid,
  normalizeAngle,
  pointInOBB,
  rasterizeNavGrid,
  rayIntersectOBB,
  resolveTransitDestination,
  resolveTransitOptions,
  setLoadoutSlot,
  snapPointToWalkable,
  stripGridPlacement,
  validateMap,
  type EnterableTransitShaft,
  type InventoryItemInstance,
  type MapColliderBlock,
  type MapDefinition,
  type MapDoor,
} from '../index.js';

test('generated 800m Outer Layer map passes startup validateMap with 0 errors', () => {
  const map = generateOuterLayerMap({
    seed: 'shared-test-alpha',
    corpTheme: 'KUROGANE',
    orientationDeg: 0,
  });
  const result = validateMap(map);
  assert.equal(result.valid, true, `Validation errors: ${result.errors.join('; ')}`);
  assert.equal(result.errors.length, 0);
});

test('computeFalloffDamage follows locked v1.5 curve', () => {
  const base = 20;
  const eff = 16;
  assert.equal(computeFalloffDamage(base, 0, eff), 20);
  assert.equal(computeFalloffDamage(base, 16, eff), 20);
  assert.equal(computeFalloffDamage(base, 20, eff), 15); // midpoint between 16 and 24 => 75%
  assert.equal(computeFalloffDamage(base, 24, eff), 10); // 1.5x eff => 50%
  assert.equal(computeFalloffDamage(base, 24.01, eff), 0); // beyond 1.5x => 0
});

test('weapon tier scaling matches locked table', () => {
  const t1 = getScaledWeaponStats('vx9_smg', 1);
  assert.equal(t1.damage, 8);
  assert.equal(t1.magSize, 30);

  const t3 = getScaledWeaponStats('vx9_smg', 3);
  assert.ok(Math.abs(t3.damage - 8 * 1.16) < 1e-6);
  assert.equal(t3.magSize, Math.ceil(30 * 1.15)); // 35

  const t4 = getScaledWeaponStats('sidearm_9mm', 4);
  assert.ok(Math.abs(t4.damage - 10 * 1.24) < 1e-6);
  assert.equal(t4.magSize, Math.ceil(14 * 1.25)); // 18
});

test('LOW_COVER blocks bullets only; MID_COVER & FULL_WALL block bullets and LOS', () => {
  const synthBlocks: MapColliderBlock[] = [
    {
      id: 'wall_test',
      meshId: 'corp_block',
      x: 0,
      z: 0,
      width: 6,
      depth: 6,
      visualHeight: 10,
      rotationY: 0,
      coverType: 'FULL_WALL',
    },
    {
      id: 'low_test',
      meshId: 'barricade_low',
      x: 20,
      z: 0,
      width: 4,
      depth: 1.2,
      visualHeight: 1.1,
      rotationY: 0,
      coverType: 'LOW_COVER',
    },
    {
      id: 'mid_test',
      meshId: 'cargo_crate_low',
      x: -20,
      z: 0,
      width: 3,
      depth: 2.2,
      visualHeight: 2.1,
      rotationY: 0,
      coverType: 'MID_COVER',
    },
  ];
  const fullWalls = synthBlocks.filter((b) => b.coverType === 'FULL_WALL').map(getBlockAABB);
  const losBlocks = synthBlocks
    .filter((b) => b.coverType === 'FULL_WALL' || b.coverType === 'MID_COVER')
    .map(getBlockAABB);
  const allSolids = synthBlocks.map(getBlockAABB);

  // FULL_WALL at (0, 0) -> blocks both LOS and bullets
  assert.equal(hasLineOfSight(0, -8, 0, 8, fullWalls), false);
  assert.equal(hasLineOfSight(0, -8, 0, 8, losBlocks), false);

  // LOW_COVER at (20, 0) -> does NOT block LOS, DOES block bullets
  assert.equal(hasLineOfSight(20, -4, 20, 4, losBlocks), true);
  const hitA = castBulletRay(20, -4, 0, 1, 10, allSolids);
  const hitB = castBulletRay(20, 4, 0, -1, 10, allSolids);
  assert.equal(hitA?.blockId, 'low_test');
  assert.equal(hitB?.blockId, 'low_test');

  // MID_COVER at (-20, 0) -> blocks BOTH LOS and bullets
  assert.equal(hasLineOfSight(-20, -4, -20, 4, fullWalls), true);
  assert.equal(hasLineOfSight(-20, -4, -20, 4, losBlocks), false);
  assert.equal(castBulletRay(-20, -4, 0, 1, 10, allSolids)?.blockId, 'mid_test');
});

test('Phase 2 item catalog: starterBound=0Cr, weapon check, slot validation', () => {
  let seq = 1;
  const starter = createStarterKit(() => `st_${seq++}`);
  assert.equal(starter.loadout.weapons[0]?.starterBound, true);
  assert.equal(starter.loadout.weapons[0]?.itemId, 'vx9_smg');
  assert.equal(starter.loadout.implants.subdermal?.itemId, 'subdermal_plating');
  assert.equal(starter.consumables.length, 2);

  // Starter items must have 0 Cr sell value
  assert.equal(getItemSellValue(starter.loadout.weapons[0]!), 0);
  assert.equal(getItemSellValue(starter.consumables[0]!), 0);

  // Non-starter items have positive sell value
  assert.ok(
    getItemSellValue({
      instanceId: 'x',
      itemId: 'prototype_core_shard',
      tier: 3,
      quantity: 1,
      starterBound: false,
    }) > 0
  );

  assert.equal(isWeaponItem('vx9_smg'), true);
  assert.equal(isWeaponItem('med_stim'), false);
  assert.equal(isWeaponItem('prototype_core_shard'), false);

  assert.equal(isItemValidForSlot('kestrel_ar', 'weapon0'), true);
  assert.equal(isItemValidForSlot('kestrel_ar', 'weapon1'), false);
  assert.equal(isItemValidForSlot('sandevistan_os', 'neural'), true);
  assert.equal(isItemValidForSlot('sandevistan_os', 'optics'), false);
});

test('6x5 Tarkov grid inventory supports multi-cell placement, rotation, overlap check & stacking', () => {
  const bp: InventoryItemInstance[] = [];
  const gun: InventoryItemInstance = {
    instanceId: 'g1',
    itemId: 'kestrel_ar', // 4x2
    tier: 1,
    quantity: 1,
    starterBound: false,
  };
  assert.equal(
    insertIntoGridBackpack(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, gun, {
      gridX: 0,
      gridY: 0,
      rotated: false,
    }),
    true
  );

  // Overlapping 2x2 subdermal at (2, 1) must be rejected
  assert.equal(
    canPlaceInGrid(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, 'subdermal_plating', 2, 1, false),
    false
  );
  // Out of bounds 4x2 at x=3 must be rejected
  assert.equal(
    canPlaceInGrid(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, 'kestrel_ar', 3, 2, false),
    false
  );
  // Rotated 2x4 gun fits at (4, 0) (columns 4..5, rows 0..3)!
  assert.equal(
    moveItemInGrid(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, 'g1', 4, 0, true),
    true
  );

  // Consumable stacking up to 3
  assert.equal(
    insertIntoGridBackpack(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, {
      instanceId: 'm1',
      itemId: 'med_stim',
      tier: 1,
      quantity: 2,
      starterBound: false,
    }),
    true
  );
  assert.equal(
    insertIntoGridBackpack(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, {
      instanceId: 'm2',
      itemId: 'med_stim',
      tier: 1,
      quantity: 1,
      starterBound: false,
    }),
    true
  );
  const med = bp.find((i) => i.itemId === 'med_stim')!;
  assert.equal(med.quantity, 3);
});

test('normalizeAngle runs in O(1) and handles extreme or non-finite inputs', () => {
  assert.equal(normalizeAngle(0), 0);
  assert.ok(Math.abs(normalizeAngle(Math.PI) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngle(-Math.PI) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngle(3 * Math.PI) - Math.PI) < 1e-12);

  const largePos = normalizeAngle(1e9);
  const largeNeg = normalizeAngle(-1e9);
  assert.ok(largePos > -Math.PI && largePos <= Math.PI);
  assert.ok(largeNeg > -Math.PI && largeNeg <= Math.PI);

  assert.equal(normalizeAngle(Number.NaN), 0);
  assert.equal(normalizeAngle(Number.POSITIVE_INFINITY), 0);
  assert.equal(normalizeAngle(Number.NEGATIVE_INFINITY), 0);
});

test('insertIntoGridBackpack is atomic on failure (no partial consumable stack mutation)', () => {
  const bp: InventoryItemInstance[] = [];
  // Fill 6x5 grid with 7x 2x2 subdermal_plating (28 cells) + 1x 1x1 med_stim (qty 2) + 1x 1x1 shield_cell
  // Layout: 3 cols of 2x2 in rows 0..3 -> wait: 6 cols = 3 * 2x2 across, 2 rows of 2x2 = 6 items (rows 0..3, cols 0..5 = 24 cells)
  // Row 4 (6 cells): fill cols 0..4 with 1x1 items and col 5 with med_stim (qty 2)
  for (let gy = 0; gy < 4; gy += 2) {
    for (let gx = 0; gx < 6; gx += 2) {
      assert.equal(
        insertIntoGridBackpack(
          bp,
          BACKPACK_GRID_COLS,
          BACKPACK_GRID_ROWS,
          {
            instanceId: `sub_${gx}_${gy}`,
            itemId: 'subdermal_plating',
            tier: 1,
            quantity: 1,
            starterBound: false,
          },
          { gridX: gx, gridY: gy, rotated: false }
        ),
        true
      );
    }
  }
  for (let gx = 0; gx < 5; gx++) {
    assert.equal(
      insertIntoGridBackpack(
        bp,
        BACKPACK_GRID_COLS,
        BACKPACK_GRID_ROWS,
        {
          instanceId: `sc_${gx}`,
          itemId: 'shield_cell',
          tier: 1,
          quantity: 3,
          starterBound: false,
        },
        { gridX: gx, gridY: 4, rotated: false }
      ),
      true
    );
  }
  assert.equal(
    insertIntoGridBackpack(
      bp,
      BACKPACK_GRID_COLS,
      BACKPACK_GRID_ROWS,
      {
        instanceId: 'med_existing',
        itemId: 'med_stim',
        tier: 1,
        quantity: 2,
        starterBound: false,
      },
      { gridX: 5, gridY: 4, rotated: false }
    ),
    true
  );

  // Attempt to insert 3 med_stims: 1 fits into existing stack, 2 would need a new cell (grid is full!)
  const inserted = insertIntoGridBackpack(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, {
    instanceId: 'med_incoming',
    itemId: 'med_stim',
    tier: 1,
    quantity: 3,
    starterBound: false,
  });
  assert.equal(inserted, false);
  const existing = bp.find((i) => i.instanceId === 'med_existing')!;
  assert.equal(existing.quantity, 2, 'Existing stack must remain untouched on failed insert');
  assert.equal(moveItemInGrid(bp, BACKPACK_GRID_COLS, BACKPACK_GRID_ROWS, 'med_existing', 1.5, 4, false), false);
});

test('shared loadout helpers work consistently', () => {
  const loadout = createEmptyLoadout();
  assert.equal(isLoadoutEmpty(loadout), true);

  const gun: InventoryItemInstance = {
    instanceId: 'g_test',
    itemId: 'vx9_smg',
    tier: 2,
    quantity: 1,
    starterBound: false,
    gridX: 1,
    gridY: 2,
    rotated: true,
  };
  const stripped = stripGridPlacement(gun);
  assert.equal(stripped.gridX, undefined);
  assert.equal(stripped.gridY, undefined);
  assert.equal(stripped.rotated, undefined);

  setLoadoutSlot(loadout, 'weapon0', stripped);
  assert.equal(isLoadoutEmpty(loadout), false);
  assert.equal(getLoadoutSlot(loadout, 'weapon0')?.instanceId, 'g_test');
  setLoadoutSlot(loadout, 'weapon0', null);
  assert.equal(isLoadoutEmpty(loadout), true);
});

test('Phase 4B generated 800m map has spawns, extracts, vaults & populated building/cover archetypes', () => {
  const map = generateOuterLayerMap({
    seed: 'shared-test-alpha',
    corpTheme: 'KUROGANE',
    orientationDeg: 0,
  });

  assert.equal(map.bounds.width, OUTER_LAYER_MAP_SIZE_M);
  assert.equal(map.bounds.depth, OUTER_LAYER_MAP_SIZE_M);

  const extracts = map.zones.filter((z) => z.type === 'EXTRACTION_PAD');
  const spawns = map.zones.filter((z) => z.type === 'SPAWN_AIRLOCK');
  const vaults = map.zones.filter((z) => z.type === 'RD_VAULT');
  assert.ok(extracts.length >= 2, 'Phase 4 requires at least 2 EXTRACTION_PAD zones');
  assert.ok(spawns.length >= 4, 'Requires perimeter SPAWN_AIRLOCK zones');
  assert.ok(vaults.length >= 1, 'Requires at least 1 RD_VAULT zone');

  const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
  const covers = map.blocks.filter(
    (b) => b.coverType === 'LOW_COVER' || b.coverType === 'MID_COVER'
  );
  assert.ok(fullWalls.length >= 40, 'Expected populated FULL_WALL buildings and perimeter walls');
  assert.ok(covers.length >= 25, 'Expected populated tactical MID_COVER and LOW_COVER props');
});

test('SpatialRaycastGrid matches brute-force raycasts, LOS, entity LOS & handles edge cases', () => {
  const map = generateOuterLayerMap({
    seed: 'shared-test-raycast',
    corpTheme: 'VANGUARD',
    orientationDeg: 0,
  });
  const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL').map(getBlockAABB);
  const allSolids = map.blocks.filter((b) => b.coverType !== 'DECOR_ONLY').map(getBlockAABB);

  const wallGrid = new SpatialRaycastGrid(fullWalls, map.bounds, 8);
  const solidGrid = new SpatialRaycastGrid(allSolids, map.bounds, 8);

  // Deterministic PRNG for 600 randomized rays & LOS queries across 200m x 200m map
  let seed = 0x0950a71a;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 600; i++) {
    const ox = (rand() - 0.5) * 220; // includes rays starting outside [-100, 100]
    const oz = (rand() - 0.5) * 220;
    const yaw = rand() * Math.PI * 2;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const maxDist = 2 + rand() * 110;

    const linearHit = castBulletRay(ox, oz, dx, dz, maxDist, allSolids);
    const gridHit = solidGrid.castBulletRay(ox, oz, dx, dz, maxDist);
    if (linearHit === null) {
      assert.equal(gridHit, null, `Ray #${i} expected null hit`);
    } else {
      assert.ok(gridHit !== null, `Ray #${i} expected hit ${linearHit.blockId}`);
      assert.ok(Math.abs(gridHit.dist - linearHit.dist) < 1e-6);
      assert.equal(gridHit.blockId, linearHit.blockId);
    }

    const tx = (rand() - 0.5) * 200;
    const tz = (rand() - 0.5) * 200;
    assert.equal(
      wallGrid.hasLineOfSight(ox, oz, tx, tz),
      hasLineOfSight(ox, oz, tx, tz, fullWalls),
      `LOS parity mismatch on sample #${i}`
    );
    assert.equal(
      wallGrid.hasEntityLOS(ox, oz, tx, tz, 0.55),
      hasEntityLOS(ox, oz, tx, tz, 0.55, fullWalls),
      `Entity LOS parity mismatch on sample #${i}`
    );
  }

  // Zero-length segment inside a wall, at a walkable spawn, outside bounds & queryAABB
  const sampleWall = map.blocks.find((b) => b.coverType === 'FULL_WALL')!;
  const sampleSpawn = map.zones.find((z) => z.type === 'SPAWN_AIRLOCK')!;
  assert.equal(wallGrid.hasLineOfSight(sampleWall.x, sampleWall.z, sampleWall.x, sampleWall.z), false);
  assert.equal(wallGrid.hasLineOfSight(sampleSpawn.x, sampleSpawn.z, sampleSpawn.x, sampleSpawn.z), true);
  const outX = -(map.bounds.width * 0.5 + 50);
  const outZ = -(map.bounds.depth * 0.5 + 50);
  assert.equal(solidGrid.castBulletRay(outX, outZ, -1, 0, 20), null);

  const nearby = solidGrid.queryAABB(
    sampleWall.x - 10,
    sampleWall.z - 10,
    sampleWall.x + 10,
    sampleWall.z + 10
  );
  assert.ok(nearby.some((b) => b.id === sampleWall.id));

  // Performance sanity: 2,000 raycasts well under 25ms
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) {
    solidGrid.castBulletRay((i % 80) - 40, ((i * 7) % 80) - 40, 0.8, 0.6, 45);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 50, `2000 spatial raycasts took ${elapsedMs.toFixed(2)}ms`);
});

test('45-deg and 135-deg OBB cover raycasts, LOS, pointInOBB & SpatialRaycastGrid parity', () => {
  const obb45: MapColliderBlock = {
    id: 'car_45',
    meshId: 'armored_sedan',
    x: 0,
    z: 0,
    width: 6.0, // local X half = 3.0
    depth: 1.0, // local Z half = 0.5
    visualHeight: 1.6,
    rotationY: Math.PI / 4 as MapColliderBlock['rotationY'],
    coverType: 'MID_COVER',
  };
  const obb135: MapColliderBlock = {
    id: 'barricade_135',
    meshId: 'barricade_low',
    x: 20,
    z: 0,
    width: 4.0,
    depth: 1.0,
    visualHeight: 1.1,
    rotationY: (3 * Math.PI) / 4 as MapColliderBlock['rotationY'],
    coverType: 'LOW_COVER',
  };

  const aabb45 = getBlockAABB(obb45);
  const aabb135 = getBlockAABB(obb135);
  assert.ok(aabb45.obb !== undefined);
  assert.ok(aabb135.obb !== undefined);

  // Outer AABB corner at (2.4, 2.4) is inside outer AABB [-2.47, 2.47],
  // but OUTSIDE the rotated narrow strip (along +X-Z diagonal)!
  assert.equal(pointInOBB(2.4, 2.4, aabb45.obb!), false);
  // Point along the +X, -Z diagonal (x=2, z=-2) IS inside the rotated car!
  assert.equal(pointInOBB(2.0, -2.0, aabb45.obb!), true);
  assert.equal(circleIntersectsOBB(2.4, 2.4, 0.5, aabb45.obb!), false);

  // Ray from (1.5, 4) heading -Z to (1.5, 0.5) enters the outer AABB [-2.47, 2.47]
  // at z=2.47, yet misses the 45-deg OBB completely!
  assert.equal(rayIntersectOBB(1.5, 4, 0, -1, 3.5, aabb45.obb!), null);
  assert.equal(castBulletRay(1.5, 4, 0, -1, 3.5, [aabb45]), null);

  // Ray straight through center (0,0) along +X must HIT
  const centerHit = rayIntersectOBB(-5, 0, 1, 0, 10, aabb45.obb!);
  assert.ok(centerHit !== null && centerHit > 4.0 && centerHit < 5.0);

  // SpatialRaycastGrid matches OBB narrowphase on both 45-deg and 135-deg covers
  const grid = new SpatialRaycastGrid([aabb45, aabb135], { width: 80, depth: 80 }, 8);
  assert.equal(grid.castBulletRay(1.5, 4, 0, -1, 3.5), null);
  assert.equal(grid.castBulletRay(-5, 0, 1, 0, 10)?.blockId, 'car_45');
  assert.equal(grid.hasLineOfSight(1.5, 4, 1.5, 0.5), true);
  assert.equal(grid.hasLineOfSight(-5, 0, 5, 0), false);
  assert.equal(grid.castBulletRay(15, 0, 1, 0, 10)?.blockId, 'barricade_135');

  const corners = getBlockCorners2D(obb45);
  assert.equal(corners.length, 4);
  const rawObb = getBlockOBB(obb45);
  for (const c of corners) {
    assert.equal(pointInOBB(c.x, c.z, rawObb, 1e-4), true);
  }
});

test('validateMap rejects out-of-bounds/non-finite blocks and validates 400x400 < 2s', () => {
  const baseMap: MapDefinition = {
    id: 'test_400',
    version: 1,
    bounds: { width: 400, depth: 400 },
    navGridCellSize: 1,
    blocks: [
      {
        id: 'wall_a',
        meshId: 'brutalist_tower_a',
        x: -30,
        z: 0,
        width: 8,
        depth: 8,
        visualHeight: 12,
        rotationY: 0,
        coverType: 'FULL_WALL',
      },
      {
        id: 'cover_45',
        meshId: 'armored_sedan',
        x: 20,
        z: 20,
        width: 4.4,
        depth: 2.0,
        visualHeight: 1.6,
        rotationY: Math.PI / 4,
        coverType: 'MID_COVER',
      },
    ],
    zones: [
      { id: 'sp_n', type: 'SPAWN_AIRLOCK', x: 0, z: -180, radius: 3 },
      { id: 'sp_s', type: 'SPAWN_AIRLOCK', x: 0, z: 180, radius: 3 },
      { id: 'ex_e', type: 'EXTRACTION_PAD', x: 170, z: 0, radius: 4.5 },
      { id: 'ex_w', type: 'EXTRACTION_PAD', x: -170, z: 0, radius: 4.5 },
    ],
    lootSpawns: [{ x: 30, z: -20, tier: 3 }],
  };

  const t0 = performance.now();
  const okRes = validateMap(baseMap);
  const elapsedMs = performance.now() - t0;
  assert.equal(okRes.valid, true, okRes.errors.join('; '));
  assert.ok(elapsedMs < 2000, `400x400 validateMap took ${elapsedMs.toFixed(1)}ms`);

  // Reject non-finite rotationY & out-of-bounds block
  const badMap: MapDefinition = {
    ...baseMap,
    blocks: [
      {
        ...baseMap.blocks[0],
        x: 250,
      },
      {
        ...baseMap.blocks[1],
        rotationY: Number.NaN,
      },
    ],
  };
  const badRes = validateMap(badMap);
  assert.equal(badRes.valid, false);
  assert.ok(badRes.errors.some((e) => e.includes('outside map bounds')));
  assert.ok(badRes.errors.some((e) => e.includes('non-finite rotationY')));
});

test('interactionHelpers door, transit, and snapPointToWalkable behave consistently', () => {
  assert.equal(DOOR_REACH_PAD, 2.65);
  assert.equal(DOOR_CLOSE_CLEARANCE_PAD, 0.08);
  assert.equal(TRANSIT_OCCUPANCY_PAD, 0.35);

  const doorF0A: MapDoor = {
    id: 'door_a',
    buildingId: 'b1',
    floor: 0,
    kind: 'INTERIOR_DOOR',
    lockKind: 'NONE',
    x: 0,
    z: 0,
    width: 3.2,
    depth: 0.36,
    visualHeight: 3.25,
    rotationY: 0,
    slideDir: 1,
    isExterior: false,
    initiallyOpen: true,
  };
  const doorF0B: MapDoor = { ...doorF0A, id: 'door_b', x: 1.5, z: 0 };
  const doorF1: MapDoor = { ...doorF0A, id: 'door_f1', floor: 1, x: 0, z: 0 };

  const elevator: EnterableTransitShaft = {
    id: 'elev_1',
    buildingId: 'b1',
    kind: 'ELEVATOR',
    x: 10,
    z: 10,
    width: 3,
    depth: 3,
    rotationY: 0,
    doorSide: 'S',
    floors: [0, 1, 2],
  };
  const stairs: EnterableTransitShaft = {
    ...elevator,
    id: 'stairs_1',
    kind: 'STAIRS',
    x: 20,
    z: 20,
  };

  const mockMap = { doors: [doorF0A, doorF0B, doorF1], transits: [elevator, stairs] };

  // Door reach & nearest selection
  const nearest = findNearestInteractableDoor(mockMap, 0.2, 1.0, 0);
  assert.equal(nearest?.id, 'door_a');
  assert.equal(nearest?.index, 0);
  assert.equal(findNearestInteractableDoor(mockMap, 0.2, 1.0, 1)?.id, 'door_f1');
  assert.equal(findNearestInteractableDoor(mockMap, 0.2, 1.0, 0, { targetDoorId: 'door_b' })?.id, 'door_b');
  assert.equal(findNearestInteractableDoor(mockMap, 50, 50, 0), null);

  // Door close clearance
  assert.equal(isPlayerBlockingDoorClose(doorF0A, 0, 0.3), true);
  assert.equal(isPlayerBlockingDoorClose(doorF0A, 0, 2.0), false);

  // Transit occupancy & floor destination resolution
  assert.equal(isPointInsideTransit(elevator, 10, 10), true);
  assert.equal(isPointInsideTransit(elevator, 0, 0), false);
  assert.equal(findTransitAtPoint(mockMap, 10, 10, 0)?.id, 'elev_1');
  assert.equal(findTransitAtPoint(mockMap, 10, 10, 5), null);

  assert.deepEqual(resolveTransitOptions(elevator, 0), { primary: 2, secondary: 1 });
  assert.deepEqual(resolveTransitOptions(elevator, 2), { primary: 0, secondary: 1 });
  assert.equal(resolveTransitDestination(elevator, 0), 2);
  assert.equal(resolveTransitDestination(elevator, 0, 1), 1);
  assert.equal(resolveTransitDestination(elevator, 2), 0);
  assert.deepEqual(resolveTransitOptions(stairs, 0), { primary: 1, secondary: 2 });
  assert.equal(resolveTransitDestination(stairs, 0), 1);

  // Walkable snapping
  const smallMap: MapDefinition = {
    id: 'snap_test',
    name: 'Snap Test',
    bounds: { width: 40, depth: 40 },
    navGridCellSize: 1,
    blocks: [
      {
        id: 'center_wall',
        meshId: 'demo_building',
        x: 0,
        z: 0,
        width: 6,
        depth: 6,
        visualHeight: 5,
        rotationY: 0,
        coverType: 'FULL_WALL',
      },
    ],
    zones: [],
    lootSpawns: [],
  };
  const nav = rasterizeNavGrid(smallMap, 0.75, true);
  const openPt = snapPointToWalkable(nav, 10, 10);
  assert.deepEqual(openPt, { x: 10, z: 10 });
  const snapped = snapPointToWalkable(nav, 0, 0);
  assert.ok(Math.hypot(snapped.x, snapped.z) >= 3.0, 'Blocked center must snap outside wall');
});

test('Walkable stairs, shared physical ElevatorSimulation, and locked-floor directory behave deterministically', () => {
  const stairShaft: EnterableTransitShaft = {
    id: 'st_1',
    buildingId: 'b1',
    kind: 'STAIRS',
    x: 0,
    z: 0,
    width: 3.2,
    depth: 6.0,
    rotationY: 0,
    doorSide: 'N',
    floors: [0, 1],
    stairSpec: {
      fromFloor: 0,
      toFloor: 1,
      climbDirV: 1,
      runLength: 6.0,
      walkWidth: 3.2,
    },
  };

  // Bottom of ramp on 0F
  const bot = evaluateStairwellMotion([stairShaft], 0, -2.4, 0);
  assert.ok(bot && bot.insideRamp);
  assert.equal(bot.nextFloor, 0);
  assert.ok(bot.elevationY > 0.2 && bot.elevationY < 0.8);

  // Crossing midpoint going up switches to 1F seamlessly
  const upMid = evaluateStairwellMotion([stairShaft], 0, 0.4, 0);
  assert.ok(upMid);
  assert.equal(upMid.nextFloor, 1);
  assert.ok(upMid.elevationY > STORY_HEIGHT_M * 0.5);

  // Hysteresis: staying just past 0.5 while on 1F remains on 1F until <= 0.46
  const hold1F = evaluateStairwellMotion([stairShaft], 0, 0.0, 1);
  assert.equal(hold1F?.nextFloor, 1);
  const downMid = evaluateStairwellMotion([stairShaft], 0, -0.4, 1);
  assert.equal(downMid?.nextFloor, 0);

  // ElevatorSimulation: shared cab starts IDLE_OPEN at 0F, blocks 1F & 24F doors
  const elevShaft: EnterableTransitShaft = {
    id: 'el_1',
    buildingId: 'b1',
    kind: 'ELEVATOR',
    x: 10,
    z: 10,
    width: 3.4,
    depth: 3.4,
    rotationY: 0,
    doorSide: 'S',
    floors: [0, 1, 24],
    maxBuildingFloor: 28,
    doorWidth: 3.2,
  };
  const sim = new ElevatorSimulation([elevShaft]);
  assert.equal(sim.isDoorOpenOnFloor('el_1', 0), true);
  assert.equal(sim.isDoorOpenOnFloor('el_1', 1), false);
  assert.equal(sim.isDoorOpenOnFloor('el_1', 24), false);

  // Directory includes accessible floors AND restricted/locked floor ranges
  const dir = buildElevatorDirectory(elevShaft, 0);
  assert.ok(dir.some((e) => e.floor === 24 && e.accessible));
  assert.ok(dir.some((e) => e.floor === 1 && e.accessible));
  assert.ok(dir.some((e) => e.floor === 0 && e.isCurrent));
  assert.ok(dir.some((e) => !e.accessible && e.label === '2F–23F'));
  assert.ok(dir.some((e) => !e.accessible && e.label === '25F–28F'));

  // Dispatch to 24F -> CLOSING -> MOVING (continuous Y rise) -> OPENING -> IDLE_OPEN at 24F
  assert.equal(sim.requestFloor('el_1', 24), 'STARTED');
  assert.equal(sim.isDoorOpenOnFloor('el_1', 0), false);
  sim.step(0.5);
  assert.equal(sim.getState('el_1')?.phase, 'MOVING');
  sim.step(1.5);
  const mid = sim.getState('el_1')!;
  assert.ok(mid.y > 5 && mid.y < floorToElevationY(24), `Expected mid-flight Y, got ${mid.y}`);

  // Queue call back to 1F while still moving to 24F
  assert.equal(sim.requestFloor('el_1', 1), 'QUEUED');
  for (let i = 0; i < 60; i++) sim.step(0.1);
  // Should finish 24F, auto-dispatch queued 1F, and arrive IDLE_OPEN at 1F
  for (let i = 0; i < 60; i++) sim.step(0.1);
  const final = sim.getState('el_1')!;
  assert.equal(final.currentFloor, 1);
  assert.equal(final.phase, 'IDLE_OPEN');
  assert.equal(sim.isDoorOpenOnFloor('el_1', 1), true);
  assert.equal(sim.isDoorOpenOnFloor('el_1', 24), false);
});
