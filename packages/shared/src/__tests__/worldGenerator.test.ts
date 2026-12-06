import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CORP_THEMES,
  MAP_ORIENTATIONS,
  OUTER_LAYER_MAP_SIZE_M,
  generateOuterLayerMap,
  validateMap,
  type MapDefinition,
} from '../index.js';

test('WorldGenerator is strictly deterministic for identical inputs', () => {
  const a = generateOuterLayerMap({
    seed: 'neon-det-42',
    corpTheme: 'KUROGANE',
    orientationDeg: 90,
  });
  const b = generateOuterLayerMap({
    seed: 'neon-det-42',
    corpTheme: 'KUROGANE',
    orientationDeg: 90,
  });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('WorldGenerator produces valid 540m v3 layouts with open arteries, mega-compounds, city utilities, and overhead pipes', () => {
  const seeds = [
    'sector-alpha',
    'sector-bravo',
    'sector-charlie',
    'sector-delta',
    'sector-echo',
    'sector-foxtrot',
    '1001',
    '2049',
    '7777',
    '9999',
  ];

  let sawBulkhead = false;
  let sawNoBulkhead = false;
  let sawBreach = false;

  for (let i = 0; i < seeds.length; i++) {
    const seed = seeds[i];
    const corpTheme = CORP_THEMES[i % CORP_THEMES.length];
    const orientationDeg = MAP_ORIENTATIONS[i % MAP_ORIENTATIONS.length];

    const map = generateOuterLayerMap({ seed, corpTheme, orientationDeg });
    assert.equal(map.bounds.width, OUTER_LAYER_MAP_SIZE_M);
    assert.equal(map.bounds.depth, OUTER_LAYER_MAP_SIZE_M);
    assert.ok(map.layout, 'Expected layout metadata');

    const layout = map.layout!;
    assert.equal(layout.corpTheme, corpTheme);
    assert.equal(layout.orientationDeg, orientationDeg);
    if (layout.bulkheadEdge !== null) sawBulkhead = true;
    else sawNoBulkhead = true;

    assert.ok(layout.arteries.length >= 1 && layout.arteries.length <= 2);
    assert.ok(
      layout.arteries.every((a) => (a.kind === 'HIGHWAY' || a.kind === 'FREIGHT_RAIL') && a.elevationY === 0),
      'Arteries must be open at-grade HIGHWAY or FREIGHT_RAIL'
    );
    assert.ok(
      layout.crossings.every((c) => c.kind === 'INTERSECTION' || c.kind === 'GRADE_CROSSING'),
      'No OVERPASS or UNDERPASS crossings allowed'
    );
    assert.ok(layout.cityUtilities.length >= 2 && layout.cityUtilities.length <= 4);
    assert.ok(layout.overheadPipes.length >= 2, 'Expected overhead industrial pipe runs (y > 4m)');
    assert.ok(layout.overheadPipes.every((p) => p.elevationY > 4.0));
    assert.ok(layout.evacCheckpoint, 'Expected abandoned EvacCheckpoint');
    assert.ok(layout.objectiveAnchors.length >= 2 && layout.objectiveAnchors.length <= 4);

    const compounds = layout.cityBlocks.filter((b) => b.archetype === 'COMPOUND');
    const streets = layout.cityBlocks.filter((b) => b.archetype === 'STREET');
    assert.ok(compounds.length >= 3 && compounds.length <= 6, `Seed ${seed}: expected 3-6 compounds, got ${compounds.length}`);
    assert.ok(streets.length >= 4);
    assert.equal(compounds.length + streets.length, layout.cityBlocks.length);

    if (compounds.some((c) => c.gates?.some((g) => g.kind === 'BREACH'))) {
      sawBreach = true;
    }

    const avgCompArea = compounds.reduce((s, c) => s + c.area, 0) / compounds.length;
    const avgStrArea = streets.reduce((s, c) => s + c.area, 0) / streets.length;
    assert.ok(avgCompArea > avgStrArea * 1.8);

    const streetBuildings = map.blocks.filter(
      (b) => b.coverType === 'FULL_WALL' && b.id.includes('_bldg_')
    );
    const compoundHqs = map.blocks.filter(
      (b) => b.coverType === 'FULL_WALL' && b.id.includes('_hq_')
    );
    const highRises = map.blocks.filter(
      (b) => b.coverType === 'FULL_WALL' && b.visualHeight >= 28
    );
    const blockCovers = map.blocks.filter(
      (b) => (b.coverType === 'MID_COVER' || b.coverType === 'LOW_COVER') && b.id.includes('_cov_')
    );
    assert.ok(streetBuildings.length >= streets.length, `Seed ${seed}: expected street buildings`);
    assert.ok(compoundHqs.length >= compounds.length, `Seed ${seed}: expected compound HQ structures`);
    for (const comp of compounds) {
      assert.ok(
        compoundHqs.some((b) => b.id.startsWith(`${comp.id}_hq_`)),
        `Seed ${seed}: compound '${comp.id}' must not be cover-only`
      );
    }
    assert.ok(highRises.length >= 6, `Seed ${seed}: expected >= 6 high-rise towers (>=28m), got ${highRises.length}`);
    assert.ok(blockCovers.length >= 15, `Seed ${seed}: expected tactical courtyard/street cover`);

    const validation = validateMap(map);
    assert.equal(
      validation.valid,
      true,
      `Seed '${seed}' (${corpTheme}, ${orientationDeg}°) failed validation: ${validation.errors.join('; ')}`
    );
  }

  assert.ok(sawBulkhead, 'Expected some seeds with Inner-City Bulkhead Wall');
  assert.ok(sawNoBulkhead, 'Expected some deep outer-district seeds without Bulkhead Wall');
  assert.ok(sawBreach, 'Expected at least one blown-out compound BREACH');
});

test('WorldGenerator keeps canonical world geometry and stores orientationDeg as camera/HUD metadata', () => {
  const base = generateOuterLayerMap({
    seed: 'orient-test',
    corpTheme: 'VANGUARD',
    orientationDeg: 0,
    hasBulkhead: true,
  });

  for (const deg of MAP_ORIENTATIONS) {
    const m = generateOuterLayerMap({
      seed: 'orient-test',
      corpTheme: 'VANGUARD',
      orientationDeg: deg,
      hasBulkhead: true,
    });
    const res = validateMap(m);
    assert.equal(res.valid, true, `Orientation ${deg}° failed: ${res.errors.join('; ')}`);
    assert.equal(m.layout!.orientationDeg, deg);
    assert.equal(m.layout!.bulkheadEdge, 'N');
    assert.deepEqual(m.blocks, base.blocks);
    assert.deepEqual(m.layout!.cityBlocks, base.layout!.cityBlocks);
    assert.deepEqual(m.layout!.cityUtilities, base.layout!.cityUtilities);
    assert.deepEqual(m.layout!.overheadPipes, base.layout!.overheadPipes);
  }
});

test('validateMap rejects overlapping cityBlocks and isolated compounds on organic layouts', () => {
  const map = generateOuterLayerMap({
    seed: 'neg-check',
    corpTheme: 'KUROGANE',
    orientationDeg: 0,
  });
  assert.equal(validateMap(map).valid, true);

  // 1. Force two cityBlocks to overlap
  const overlapMap: MapDefinition = structuredClone(map);
  overlapMap.layout!.cityBlocks[1].polygon = overlapMap.layout!.cityBlocks[0].polygon.map((p) => ({
    x: p.x + 1,
    z: p.z + 1,
  }));
  const overlapRes = validateMap(overlapMap);
  assert.equal(overlapRes.valid, false);
  assert.ok(overlapRes.errors.some((e) => e.includes('overlap')));

  // 2. Seal all gates/breaches of the primary compound to isolate its interior
  const sealedMap: MapDefinition = structuredClone(map);
  const comp = sealedMap.layout!.cityBlocks.find((b) => b.archetype === 'COMPOUND')!;
  for (const g of comp.gates ?? []) {
    sealedMap.blocks.push({
      id: `seal_${g.id}`,
      meshId: 'seal_wall',
      x: g.x,
      z: g.z,
      width: g.width + 4,
      depth: 4,
      visualHeight: 5,
      rotationY: Math.atan2(-g.normalX, g.normalZ),
      coverType: 'FULL_WALL',
    });
  }
  const sealedRes = validateMap(sealedMap);
  assert.equal(sealedRes.valid, false);
  assert.ok(
    sealedRes.errors.some((e) => e.includes('isolated') || e.includes('not reachable')),
    `Expected isolation failure, got: ${sealedRes.errors.join('; ')}`
  );
});
