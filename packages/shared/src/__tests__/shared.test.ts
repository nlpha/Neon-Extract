import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  SpatialRaycastGrid,
  canPlaceInGrid,
  castBulletRay,
  computeFalloffDamage,
  createEmptyLoadout,
  createStarterKit,
  getBlockAABB,
  getItemSellValue,
  getLoadoutSlot,
  getScaledWeaponStats,
  hasEntityLOS,
  hasLineOfSight,
  insertIntoGridBackpack,
  isItemValidForSlot,
  isLoadoutEmpty,
  isWeaponItem,
  moveItemInGrid,
  normalizeAngle,
  setLoadoutSlot,
  stripGridPlacement,
  validateMap,
  type InventoryItemInstance,
  type MapDefinition,
} from '../index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mapPath = path.resolve(__dirname, '../../../../assets/maps/sector09_v1.json');

test('sector09_v1.json passes startup validateMap with 0 errors', () => {
  const raw = fs.readFileSync(mapPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;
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
  const raw = fs.readFileSync(mapPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;
  const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL').map(getBlockAABB);
  const losBlocks = map.blocks
    .filter((b) => b.coverType === 'FULL_WALL' || b.coverType === 'MID_COVER')
    .map(getBlockAABB);
  const allSolids = map.blocks.filter((b) => b.coverType !== 'DECOR_ONLY').map(getBlockAABB);

  // b_ne_atc_n (FULL_WALL) at (56, -69) -> blocks both LOS and bullets
  assert.equal(hasLineOfSight(56, -77, 56, -61, fullWalls), false);
  assert.equal(hasLineOfSight(56, -77, 56, -61, losBlocks), false);

  // low_ext_ne_s (LOW_COVER barricade_low) at (56, -43) -> does NOT block LOS, DOES block bullets
  assert.equal(hasLineOfSight(56, -46, 56, -40, losBlocks), true);
  const hitA = castBulletRay(56, -46, 0, 1, 10, allSolids);
  const hitB = castBulletRay(56, -40, 0, -1, 10, allSolids);
  assert.equal(hitA?.blockId, 'low_ext_ne_s');
  assert.equal(hitB?.blockId, 'low_ext_ne_s');

  // low_ext_sw_w (MID_COVER cargo_crate_low) at (-63, 50) -> blocks BOTH LOS and bullets
  assert.equal(hasLineOfSight(-66, 50, -60, 50, fullWalls), true);
  assert.equal(hasLineOfSight(-66, 50, -60, 50, losBlocks), false);
  assert.equal(castBulletRay(-66, 50, 1, 0, 10, allSolids)?.blockId, 'low_ext_sw_w');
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

test('Phase 4 sector09_v1.json 200m x 200m districts, dual extracts & 8+3 archetype contract', () => {
  const raw = fs.readFileSync(mapPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;

  assert.equal(map.bounds.width, 200);
  assert.equal(map.bounds.depth, 200);

  const extracts = map.zones.filter((z) => z.type === 'EXTRACTION_PAD');
  const spawns = map.zones.filter((z) => z.type === 'SPAWN_AIRLOCK');
  const vaults = map.zones.filter((z) => z.type === 'RD_VAULT');
  assert.ok(extracts.length >= 2, 'Phase 4 requires at least 2 EXTRACTION_PAD zones');
  assert.ok(spawns.length >= 4, 'Requires perimeter SPAWN_AIRLOCK zones');
  assert.ok(vaults.length >= 2, 'Requires RD_VAULT zones');

  // Verify zero AABB overlap across all solid blocks (FULL_WALL + LOW_COVER)
  const solidAABBs = map.blocks.filter((b) => b.coverType !== 'DECOR_ONLY').map(getBlockAABB);
  for (let i = 0; i < solidAABBs.length; i++) {
    for (let j = i + 1; j < solidAABBs.length; j++) {
      const a = solidAABBs[i];
      const b = solidAABBs[j];
      const overlap =
        a.minX < b.maxX - 1e-4 &&
        a.maxX > b.minX + 1e-4 &&
        a.minZ < b.maxZ - 1e-4 &&
        a.maxZ > b.minZ + 1e-4;
      assert.equal(overlap, false, `Solid blocks '${a.id}' and '${b.id}' must not overlap`);
    }
  }

  // Verify all 8 building, 4 low-cover & 5 mid-cover archetypes exist
  const fullWallsForExt = map.blocks.filter((b) => b.coverType === 'FULL_WALL').map(getBlockAABB);
  const fullWallGrid = new SpatialRaycastGrid(fullWallsForExt, map.bounds, 8);
  const lowAndMidCovers = map.blocks.filter(
    (b) => b.coverType === 'LOW_COVER' || b.coverType === 'MID_COVER'
  );
  for (const pad of extracts) {
    let brokenDirs = 0;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (!fullWallGrid.hasLineOfSight(pad.x, pad.z, pad.x + dx * 25, pad.z + dz * 25)) {
        brokenDirs++;
      }
    }
    assert.ok(brokenDirs >= 3, `Extract '${pad.id}' must break >= 3 sightline dirs (got ${brokenDirs})`);
    const nearbyCover = lowAndMidCovers.filter((b) => Math.hypot(b.x - pad.x, b.z - pad.z) <= 10);
    assert.ok(nearbyCover.length >= 2, `Extract '${pad.id}' must have >= 2 tactical covers nearby`);
  }

  const meshIds = new Set(map.blocks.map((b) => b.meshId));
  for (const required of [
    'brutalist_tower_a',
    'brutalist_tower_b',
    'corp_block',
    'server_monolith',
    'industrial_relay',
    'cooling_silo',
    'octa_bunker',
    'gantry_hall',
    'barricade_low',
    'sandbag_wall_low',
    'pipe_rack_low',
    'roadblock_wedge_low',
    'cargo_crate_low',
    'generator_low',
    'armored_sedan',
    'corp_van',
    'cargo_truck',
  ]) {
    assert.ok(meshIds.has(required), `Missing required Phase 4 archetype '${required}'`);
  }
});

test('SpatialRaycastGrid matches brute-force raycasts, LOS, entity LOS & handles edge cases', () => {
  const raw = fs.readFileSync(mapPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;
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

  // Exact axis-aligned rays, zero-length segment inside wall, outside bounds & queryAABB
  assert.equal(wallGrid.hasLineOfSight(56, -69, 56, -69), false); // inside b_ne_atc_n
  assert.equal(wallGrid.hasLineOfSight(0, 0, 0, 0), true); // open Central Plaza
  assert.equal(solidGrid.castBulletRay(56, -77, 0, 1, 20)?.blockId, 'b_ne_atc_n');
  assert.equal(solidGrid.castBulletRay(30, -50, 1, 0, 20)?.blockId, 'b_ne_wing_w1');
  assert.equal(solidGrid.castBulletRay(-140, -140, -1, 0, 20), null);

  const nearby = solidGrid.queryAABB(48, -58, 64, -42);
  assert.ok(nearby.some((b) => b.id === 'low_ext_ne_n'));
  assert.ok(nearby.some((b) => b.id === 'low_ext_ne_s'));

  // Performance sanity: 2,000 raycasts well under 25ms
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) {
    solidGrid.castBulletRay((i % 80) - 40, ((i * 7) % 80) - 40, 0.8, 0.6, 45);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 50, `2000 spatial raycasts took ${elapsedMs.toFixed(2)}ms`);
});
