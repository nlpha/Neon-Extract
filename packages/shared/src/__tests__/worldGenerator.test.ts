import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CORP_THEMES,
  MAP_ORIENTATIONS,
  OUTER_LAYER_MAP_SIZE_M,
  SKELETON_STYLES,
  generateOuterLayerMap,
  validateMap,
  type MapDefinition,
  type SkeletonStyle,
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

test('WorldGenerator produces valid 800m v3 layouts with open arteries, mega-compounds, city utilities, and overhead pipes', () => {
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

    assert.ok(layout.arteries.length >= 1 && layout.arteries.length <= 3);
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
    const hasSuperMega = compounds.some((c) => c.compoundTier === 'SUPER_MEGA');
    const minCompounds = hasSuperMega ? 2 : 3;
    assert.ok(
      compounds.length >= minCompounds && compounds.length <= 6,
      `Seed ${seed}: expected ${minCompounds}-6 compounds, got ${compounds.length}`
    );
    assert.ok(streets.length >= 4);
    assert.equal(compounds.length + streets.length, layout.cityBlocks.length);

    if (compounds.some((c) => c.gates?.some((g) => g.kind === 'BREACH'))) {
      sawBreach = true;
    }

    const avgCompArea = compounds.reduce((s, c) => s + c.area, 0) / compounds.length;
    const avgStrArea = streets.reduce((s, c) => s + c.area, 0) / streets.length;
    const minAreaRatio = corpTheme === 'AEGIS' ? 1.4 : 1.8;
    assert.ok(
      avgCompArea > avgStrArea * minAreaRatio,
      `Seed ${seed} (${corpTheme}): expected avgCompArea (${avgCompArea.toFixed(0)}) > avgStrArea (${avgStrArea.toFixed(0)}) * ${minAreaRatio}`
    );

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

test('WorldGenerator multi-seed x all-corpTheme x hasBulkhead sweep produces valid macro skeletons, plazas, and skybridges', () => {
  const sweepSeeds = [
    'sweep-01',
    'sweep-02',
    'sweep-03',
    'sweep-04',
    'sweep-05',
    'sweep-06',
    'sweep-07',
    'sweep-08',
    'sweep-09',
    'sweep-10',
    'sweep-11',
    'sweep-12',
  ];

  const seenStyles = new Set<SkeletonStyle>();

  for (const seed of sweepSeeds) {
    for (const corpTheme of CORP_THEMES) {
      for (const hasBulkhead of [true, false]) {
        const map = generateOuterLayerMap({ seed, corpTheme, hasBulkhead });
        const layout = map.layout!;

        seenStyles.add(layout.skeletonStyle);
        assert.ok(SKELETON_STYLES.includes(layout.skeletonStyle));

        // Highway mouth & evacCheckpoint must never breach sealed North Bulkhead Wall
        if (hasBulkhead) {
          assert.equal(layout.bulkheadEdge, 'N');
          assert.notEqual(layout.evacCheckpoint?.edge, 'N');
          const hwy = layout.arteries.find((a) => a.kind === 'HIGHWAY')!;
          assert.ok(
            hwy.points.every((p) => p.z > -(OUTER_LAYER_MAP_SIZE_M * 0.5 - 25)),
            `Seed ${seed}: highway punched through North Bulkhead`
          );
        }

        // Open Civic Plazas (1-2 per map)
        assert.ok(
          layout.plazas.length >= 1 && layout.plazas.length <= 2,
          `Seed ${seed} (${corpTheme}, bh=${hasBulkhead}): expected 1-2 plazas, got ${layout.plazas.length}`
        );

        // Overhead Skybridges (y > 4.0m)
        assert.ok(
          layout.skybridges.length >= 4 && layout.skybridges.length <= 14,
          `Seed ${seed} (${corpTheme}, bh=${hasBulkhead}): expected 4-14 skybridges, got ${layout.skybridges.length}`
        );
        assert.ok(layout.skybridges.every((sb) => sb.elevationY > 4.0));

        const compounds = layout.cityBlocks.filter((b) => b.archetype === 'COMPOUND');
        const hasSuperMega = compounds.some((c) => c.compoundTier === 'SUPER_MEGA');
        if (corpTheme === 'AEGIS') {
          assert.ok(
            compounds.length >= 4 && compounds.length <= 6,
            `Seed ${seed} (AEGIS): expected 4-6 compounds, got ${compounds.length}`
          );
        } else {
          const minKV = hasSuperMega ? 2 : 3;
          assert.ok(
            compounds.length >= minKV && compounds.length <= 4,
            `Seed ${seed} (${corpTheme}): expected ${minKV}-4 compounds, got ${compounds.length}`
          );
        }

        const res = validateMap(map);
        assert.equal(
          res.valid,
          true,
          `Sweep failed for seed='${seed}' corp=${corpTheme} bh=${hasBulkhead} style=${layout.skeletonStyle}: ${res.errors.join('; ')}`
        );
      }
    }
  }

  for (const style of SKELETON_STYLES) {
    assert.ok(
      seenStyles.has(style),
      `Expected sweep seeds to cover all skeleton styles; missing '${style}'`
    );

    // Explicitly verify parallel non-crossing railway mode on every skeleton style
    const parMap = generateOuterLayerMap({
      seed: `par-${style.toLowerCase()}`,
      corpTheme: 'KUROGANE',
      skeletonStyle: style,
      hasRail: true,
      railCrossesHighway: false,
    });
    const parRes = validateMap(parMap);
    assert.equal(
      parRes.valid,
      true,
      `Parallel rail failed for ${style}: ${parRes.errors.join('; ')}`
    );
    assert.ok(
      parMap.layout!.arteries.some((a) => a.kind === 'FREIGHT_RAIL'),
      `Expected FREIGHT_RAIL in parallel mode for ${style}`
    );
  }
});

test('Priority 2 brutalist block layouts populate CANYON_CORE, SPRAWL_MAZE, and CARGO_FRINGE with unique IDs and variants', () => {
  const seeds = [
    'sector-alpha',
    'sector-bravo',
    'sector-charlie',
    'sector-delta',
    'sector-echo',
    'sector-foxtrot',
  ];
  let sawCanyonMonolith = false;
  let sawSprawlTrenchUtility = false;
  let sawCargoYardPiersAndContainers = false;
  const seenVariants = new Set<string>();
  const seenCompoundVariants = new Set<string>();

  for (let i = 0; i < seeds.length; i++) {
    const seed = seeds[i];
    const corpTheme = i % 2 === 0 ? 'KUROGANE' : 'AEGIS';
    const map = generateOuterLayerMap({ seed, corpTheme, orientationDeg: 0 });
    const res = validateMap(map);
    assert.equal(res.valid, true, `Seed '${seed}' failed validation: ${res.errors.join('; ')}`);

    const seenIds = new Set<string>();
    for (const b of map.blocks) {
      assert.equal(seenIds.has(b.id), false, `Duplicate block id '${b.id}' in seed '${seed}'`);
      seenIds.add(b.id);
    }

    for (const cb of map.layout!.cityBlocks) {
      if (cb.archetype === 'COMPOUND') {
        assert.ok(cb.blockLayoutVariant, `Compound '${cb.id}' in seed '${seed}' missing blockLayoutVariant`);
        seenCompoundVariants.add(`${cb.compoundTier ?? 'STANDARD'}:${cb.blockLayoutVariant}`);
        continue;
      }
      if (cb.blockLayout && cb.blockLayoutVariant) {
        seenVariants.add(`${cb.blockLayout}:${cb.blockLayoutVariant}`);
      }
      const mine = map.blocks.filter((b) => b.id.startsWith(`${cb.id}_`));

      if (cb.neighborhood === 'CANYON_CORE') {
        const hasMonolith = mine.some(
          (b) => b.coverType === 'FULL_WALL' && b.visualHeight >= 80.0 && b.visualHeight <= 144.0
        );
        if (hasMonolith) sawCanyonMonolith = true;
      } else if (cb.neighborhood === 'SPRAWL_MAZE') {
        const slabCount = mine.filter((b) => b.coverType === 'FULL_WALL' && b.id.includes('_bldg_')).length;
        const utilCovCount = mine.filter(
          (b) => (b.coverType === 'MID_COVER' || b.coverType === 'LOW_COVER') && b.id.includes('_cov_')
        ).length;
        if (slabCount >= 2 && utilCovCount >= 1) sawSprawlTrenchUtility = true;
      } else if (cb.neighborhood === 'CARGO_FRINGE') {
        const hasWarehouse = mine.some((b) => b.coverType === 'FULL_WALL' && b.id.includes('_bldg_'));
        const containerCount = mine.filter(
          (b) => b.coverType === 'MID_COVER' && b.id.includes('_cov_') && b.width >= 5.5
        ).length;
        const pierCount = mine.filter((b) => b.coverType === 'FULL_WALL' && b.id.includes('_pier_')).length;
        if (hasWarehouse && containerCount >= 2 && pierCount >= 2) {
          sawCargoYardPiersAndContainers = true;
        }
      }
    }
  }

  assert.ok(sawCanyonMonolith, 'Expected CANYON_CORE MONOLITH_SLAB towering monoliths (80-144m)');
  assert.ok(sawSprawlTrenchUtility, 'Expected SPRAWL_MAZE SERVICE_TRENCH slabs + industrial utility cover');
  assert.ok(
    sawCargoYardPiersAndContainers,
    'Expected CARGO_FRINGE INDUSTRIAL_YARD warehouse + shipping containers + concrete support piers'
  );

  for (const expected of [
    'MONOLITH_SLAB:STEPPED_PODIUM',
    'MONOLITH_SLAB:BLOCK_CLUSTER',
    'MONOLITH_SLAB:TWIN_SLABS',
    'MONOLITH_SLAB:ZIGGURAT',
    'MONOLITH_SLAB:TWIN_TOWER_PLINTH',
    'SERVICE_TRENCH:LINEAR_TRENCH',
    'SERVICE_TRENCH:CROSS_TRENCH',
    'SERVICE_TRENCH:Z_BAFFLE',
    'INDUSTRIAL_YARD:SIDE_WAREHOUSE',
    'INDUSTRIAL_YARD:CORRIDOR_YARD',
    'INDUSTRIAL_YARD:CORNER_STAGE',
  ]) {
    assert.ok(
      seenVariants.has(expected),
      `Expected variant '${expected}' to appear across seeds; saw: ${Array.from(seenVariants).sort().join(', ')}`
    );
  }
  assert.ok(
    seenCompoundVariants.size >= 4,
    `Expected >= 4 distinct compound variants across seeds; saw: ${Array.from(seenCompoundVariants).sort().join(', ')}`
  );
});
