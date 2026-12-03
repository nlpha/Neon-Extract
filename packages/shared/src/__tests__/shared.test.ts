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
  createStarterKit,
  getBlockAABB,
  getItemSellValue,
  getScaledWeaponStats,
  hasLineOfSight,
  insertIntoGridBackpack,
  isItemValidForSlot,
  isWeaponItem,
  moveItemInGrid,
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
