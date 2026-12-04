import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  canPlaceInGrid,
  castBulletRay,
  computeFalloffDamage,
  createEmptyLoadout,
  createStarterKit,
  getBlockAABB,
  getItemSellValue,
  getLoadoutSlot,
  getScaledWeaponStats,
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

test('LOW_COVER blocks bullets both ways while FULL_WALL blocks LOS', () => {
  const raw = fs.readFileSync(mapPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;
  const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL').map(getBlockAABB);
  const allSolids = map.blocks.filter((b) => b.coverType !== 'DECOR_ONLY').map(getBlockAABB);

  // b_pad_n is at (0, -18), depth 6 -> blocks LOS between (0, -25) and (0, -10)
  assert.equal(hasLineOfSight(0, -25, 0, -10, fullWalls), false);

  // low_pad_s is at (0, 1.5), depth 1.0 -> does NOT block wall LOS, DOES block bullets
  assert.equal(hasLineOfSight(0, -1, 0, 5, fullWalls), true);
  const hitA = castBulletRay(0, -1, 0, 1, 10, allSolids);
  const hitB = castBulletRay(0, 5, 0, -1, 10, allSolids);
  assert.equal(hitA?.blockId, 'low_pad_s');
  assert.equal(hitB?.blockId, 'low_pad_s');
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
