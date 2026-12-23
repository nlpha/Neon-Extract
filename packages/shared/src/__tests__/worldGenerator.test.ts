import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CORP_THEMES,
  MAP_ORIENTATIONS,
  OUTER_LAYER_MAP_SIZE_M,
  SKELETON_STYLES,
  decodeDoorBits,
  encodeDoorBits,
  generateOuterLayerMap,
  gridToWorld,
  rasterizeNavGrid,
  validateMap,
  worldToGrid,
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
    const hasGiant = compounds.some((c) => c.compoundTier === 'GIANT');
    const minCompounds = hasGiant ? 2 : 3;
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
        const hasGiant = compounds.some((c) => c.compoundTier === 'GIANT');
        if (corpTheme === 'AEGIS') {
          assert.ok(
            compounds.length >= 4 && compounds.length <= 6,
            `Seed ${seed} (AEGIS): expected 4-6 compounds, got ${compounds.length}`
          );
        } else {
          const minKV = hasGiant ? 2 : 3;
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

test('Priority 2 street block layouts populate DOWNTOWN, RESIDENTIAL, and INDUSTRIAL with unique IDs and variants', () => {
  const seeds = [
    'sector-alpha',
    'sector-bravo',
    'sector-charlie',
    'sector-delta',
    'sector-echo',
    'sector-foxtrot',
  ];
  let sawDowntownTower = false;
  let sawResidentialAlleyUtility = false;
  let sawIndustrialYardPiersAndContainers = false;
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

      if (cb.neighborhood === 'DOWNTOWN') {
        const hasTower = mine.some(
          (b) => b.coverType === 'FULL_WALL' && b.visualHeight >= 80.0 && b.visualHeight <= 144.0
        );
        if (hasTower) sawDowntownTower = true;
      } else if (cb.neighborhood === 'RESIDENTIAL') {
        const slabCount = mine.filter((b) => b.coverType === 'FULL_WALL' && b.id.includes('_bldg_')).length;
        const utilCovCount = mine.filter(
          (b) => (b.coverType === 'MID_COVER' || b.coverType === 'LOW_COVER') && b.id.includes('_cov_')
        ).length;
        if (slabCount >= 2 && utilCovCount >= 1) sawResidentialAlleyUtility = true;
      } else if (cb.neighborhood === 'INDUSTRIAL') {
        const hasWarehouse = mine.some((b) => b.coverType === 'FULL_WALL' && b.id.includes('_bldg_'));
        const containerCount = mine.filter(
          (b) => b.coverType === 'MID_COVER' && b.id.includes('_cov_') && b.width >= 5.5
        ).length;
        const pierCount = mine.filter((b) => b.coverType === 'FULL_WALL' && b.id.includes('_pier_')).length;
        if (hasWarehouse && containerCount >= 2 && pierCount >= 2) {
          sawIndustrialYardPiersAndContainers = true;
        }
      }
    }
  }

  assert.ok(sawDowntownTower, 'Expected DOWNTOWN TOWER_BLOCK high-rises (80-144m)');
  assert.ok(sawResidentialAlleyUtility, 'Expected RESIDENTIAL ALLEY_BLOCK buildings + utility cover');
  assert.ok(
    sawIndustrialYardPiersAndContainers,
    'Expected INDUSTRIAL WAREHOUSE_YARD warehouse + shipping containers + concrete support piers'
  );

  for (const expected of [
    'TOWER_BLOCK:STEPPED_TOWER',
    'TOWER_BLOCK:TOWER_GRID',
    'TOWER_BLOCK:PARALLEL_TOWERS',
    'TOWER_BLOCK:CENTER_TOWER',
    'TOWER_BLOCK:TWIN_TOWERS',
    'ALLEY_BLOCK:STRAIGHT_ALLEY',
    'ALLEY_BLOCK:CROSS_ALLEY',
    'ALLEY_BLOCK:Z_ALLEY',
    'WAREHOUSE_YARD:SINGLE_WAREHOUSE',
    'WAREHOUSE_YARD:DUAL_WAREHOUSE',
    'WAREHOUSE_YARD:CORNER_WAREHOUSE',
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

test('Enterable 0F hot-spot buildings generate unified multi-room labyrinths, preserved upper shells, and valid sliding doors', () => {
  const seeds = ['ent-alpha', 'ent-bravo', 'ent-charlie', 'ent-delta', 'ent-echo', 'ent-foxtrot'];
  let sawCompoundHq = false;
  let sawWarehouse = false;
  let sawCivicPodium = false;
  let totalDoors = 0;
  let totalInitiallyOpen = 0;

  for (let i = 0; i < seeds.length; i++) {
    const corpTheme = CORP_THEMES[i % CORP_THEMES.length];
    const map = generateOuterLayerMap({ seed: seeds[i], corpTheme });
    const res = validateMap(map);
    assert.equal(res.valid, true, `Seed ${seeds[i]} failed validation: ${res.errors.join('; ')}`);

    const enterables = map.enterableBuildings ?? [];
    const doors = map.doors ?? [];
    assert.ok(
      enterables.length >= 4 && enterables.length <= 9,
      `Seed ${seeds[i]}: expected 4-9 enterable hot spots, got ${enterables.length}`
    );
    assert.ok(doors.length >= enterables.length * 4, `Seed ${seeds[i]}: expected multi-door interiors`);

    const compounds = map.layout!.cityBlocks.filter((b) => b.archetype === 'COMPOUND');
    const hqEnterables = enterables.filter((e) => e.role === 'COMPOUND_HQ');
    assert.equal(
      hqEnterables.length,
      compounds.length,
      `Seed ${seeds[i]}: every COMPOUND should have 1 flagship enterable HQ`
    );

    for (const eb of enterables) {
      if (eb.role === 'COMPOUND_HQ') sawCompoundHq = true;
      if (eb.role === 'WAREHOUSE') sawWarehouse = true;
      if (eb.role === 'CIVIC_PODIUM') sawCivicPodium = true;

      assert.ok(eb.floors.length >= 1 && eb.floors[0].floor === 0);
      assert.ok(
        eb.floors[0].rooms.length >= 5,
        `Enterable '${eb.id}' expected >= 5 rooms/corridors, got ${eb.floors[0].rooms.length}`
      );
      assert.ok(eb.upperWings.length >= 1 && eb.upperWings.every((u) => u.baseY >= 3.6));

      const myDoors = doors.filter((d) => d.buildingId === eb.id);
      const extDoors = myDoors.filter((d) => d.isExterior);
      assert.ok(extDoors.length >= 2, `Enterable '${eb.id}' must have >= 2 exterior doors`);
      assert.ok(extDoors.some((d) => !d.initiallyOpen), `Enterable '${eb.id}' must keep >= 1 exterior door closed`);
    }

    const states = doors.map((d) => d.initiallyOpen);
    const packed = encodeDoorBits(states);
    assert.deepEqual(decodeDoorBits(packed, doors), states);

    totalDoors += doors.length;
    totalInitiallyOpen += doors.filter((d) => d.initiallyOpen).length;
  }

  assert.ok(sawCompoundHq, 'Expected COMPOUND_HQ enterable buildings');
  assert.ok(sawWarehouse, 'Expected WAREHOUSE enterable buildings');
  assert.ok(sawCivicPodium, 'Expected CIVIC_PODIUM enterable buildings');
  const openRatio = totalInitiallyOpen / Math.max(1, totalDoors);
  assert.ok(
    openRatio >= 0.14 && openRatio <= 0.45,
    `Expected ~28% initial open doors across seeds, got ${(openRatio * 100).toFixed(1)}%`
  );
});

test('Multi-floor enterable buildings generate 0F Grand Lobby variants, 1F podiums, high-altitude Express floors, walk-in transit shafts, and walkable skybridges', () => {
  const seeds = ['mf-alpha', 'mf-bravo', 'mf-charlie', 'mf-delta', 'mf-echo', 'mf-foxtrot'];
  let sawGrandLobby0F = false;
  let sawSecurityLabyrinth0F = false;
  let sawFloor1 = false;
  let sawHighExpressFloor = false;
  let sawElevatorShaft = false;
  let sawStairShaft = false;
  let sawWalkableSkybridge = false;

  for (let i = 0; i < seeds.length; i++) {
    const corpTheme = CORP_THEMES[i % CORP_THEMES.length];
    const map = generateOuterLayerMap({ seed: seeds[i], corpTheme });
    const res = validateMap(map);
    assert.equal(res.valid, true, `Seed ${seeds[i]} failed validation: ${res.errors.join('; ')}`);

    for (const eb of map.enterableBuildings ?? []) {
      const f0 = eb.floors.find((f) => f.floor === 0);
      assert.ok(f0, `Enterable '${eb.id}' must include 0F`);
      if (f0.variant === 'GRAND_LOBBY') sawGrandLobby0F = true;
      if (f0.variant === 'SECURITY_LABYRINTH') sawSecurityLabyrinth0F = true;

      if (eb.floors.some((f) => f.floor === 1)) sawFloor1 = true;
      if (eb.floors.some((f) => f.floor >= 14)) sawHighExpressFloor = true;

      for (const tr of eb.transits ?? []) {
        if (tr.kind === 'ELEVATOR') sawElevatorShaft = true;
        if (tr.kind === 'STAIRS') sawStairShaft = true;
        assert.ok(tr.floors.length >= 2 && tr.floors.includes(0));
      }
    }

    for (const sb of map.layout?.skybridges ?? []) {
      if (sb.walkable) {
        sawWalkableSkybridge = true;
        assert.ok((sb.floor ?? 0) >= 14, `Walkable skybridge '${sb.id}' should connect high floors`);
      }
    }
  }

  assert.ok(sawGrandLobby0F, 'Expected spacious GRAND_LOBBY 0F variant across seeds');
  assert.ok(sawSecurityLabyrinth0F, 'Expected CQB SECURITY_LABYRINTH 0F variant across seeds');
  assert.ok(sawFloor1, 'Expected 1F podium floors across seeds');
  assert.ok(sawHighExpressFloor, 'Expected high-altitude (14F-36F) Express floors across seeds');
  assert.ok(sawElevatorShaft, 'Expected physical walk-in ELEVATOR shafts across seeds');
  assert.ok(sawStairShaft, 'Expected physical walk-in STAIRS landings across seeds');
  assert.ok(sawWalkableSkybridge, 'Expected walkable high-altitude skybridges across seeds');
});

test('validateMap rejects upper-floor perimeter leaks into the outer void', () => {
  const map = generateOuterLayerMap({ seed: 'mf-leak-check', corpTheme: 'KUROGANE' });
  assert.equal(validateMap(map).valid, true);

  const upperBlock = map.blocks.find(
    (b) => (b.floor ?? 0) > 0 && b.coverType === 'FULL_WALL' && b.meshId === 'enterable_wall'
  );
  assert.ok(upperBlock, 'Expected an upper-floor enterable perimeter/partition wall');
  const targetFloor = upperBlock.floor!;

  const breached: MapDefinition = structuredClone(map);
  breached.blocks = breached.blocks.filter(
    (b) => !((b.floor ?? 0) === targetFloor && b.coverType === 'FULL_WALL' && b.meshId === 'enterable_wall')
  );
  const res = validateMap(breached);
  assert.equal(res.valid, false);
  assert.ok(
    res.errors.some((e) => e.includes(`Upper floor ${targetFloor}`) && e.includes('leaks')),
    `Expected upper-floor leak error, got: ${res.errors.join('; ')}`
  );
});

test('validateMap validates upper-floor ObjectiveAnchor and MapZone reachability and keeps door density bounded', () => {
  const map = generateOuterLayerMap({ seed: 'upper-hook-check', corpTheme: 'VANGUARD' });
  assert.equal(validateMap(map).valid, true);

  const enterables = map.enterableBuildings ?? [];
  const doors = map.doors ?? [];
  assert.ok(
    doors.length <= enterables.length * 32,
    `Expected trimmed door density (<= 32/building avg), got ${doors.length} across ${enterables.length} buildings`
  );

  const upperFloorPlan = enterables
    .flatMap((eb) => eb.floors)
    .find((fl) => fl.floor >= 14 && fl.rooms.length > 0);
  assert.ok(upperFloorPlan, 'Expected an Express upper floor with rooms');
  const validRoom = upperFloorPlan.rooms[0];

  const validUpperHook: MapDefinition = structuredClone(map);
  validUpperHook.zones.push({
    id: 'vault_upper_ok',
    type: 'RD_VAULT',
    x: validRoom.x,
    z: validRoom.z,
    radius: 3.0,
    floor: upperFloorPlan.floor,
  });
  validUpperHook.layout!.objectiveAnchors[0] = {
    ...validUpperHook.layout!.objectiveAnchors[0],
    x: validRoom.x,
    z: validRoom.z,
    floor: upperFloorPlan.floor,
  };
  assert.equal(validateMap(validUpperHook).valid, true);

  const invalidUpperHook: MapDefinition = structuredClone(map);
  invalidUpperHook.zones.push({
    id: 'vault_upper_void',
    type: 'RD_VAULT',
    x: -380,
    z: -380,
    radius: 3.0,
    floor: upperFloorPlan.floor,
  });
  const badRes = validateMap(invalidUpperHook);
  assert.equal(badRes.valid, false);
  assert.ok(
    badRes.errors.some((e) => e.includes('vault_upper_void') && e.includes('not reachable')),
    `Expected unreachable upper-floor zone error, got: ${badRes.errors.join('; ')}`
  );
});

test('rasterizeNavGrid with tightBounds shrinks upper-floor grids while preserving interior walkability parity', () => {
  const map = generateOuterLayerMap({ seed: 'tight-upper-nav', corpTheme: 'KUROGANE' });
  const upperPlan = (map.enterableBuildings ?? [])
    .flatMap((eb) => eb.floors)
    .find((fl) => fl.floor >= 14 && fl.rooms.length > 0);
  assert.ok(upperPlan, 'Expected a high-altitude Express floor');

  const fullGrid = rasterizeNavGrid(map, 0.52, true, 1.0, upperPlan.floor, false);
  const tightGrid = rasterizeNavGrid(map, 0.52, true, 1.0, upperPlan.floor, true);

  assert.ok(
    tightGrid.blocked.byteLength < fullGrid.blocked.byteLength * 0.15,
    `Expected tight upper-floor grid (${tightGrid.blocked.byteLength}B) to be < 15% of full grid (${fullGrid.blocked.byteLength}B)`
  );

  for (const rm of upperPlan.rooms) {
    const fg = worldToGrid(rm.x, rm.z, fullGrid);
    const tg = worldToGrid(rm.x, rm.z, tightGrid);
    const fw = gridToWorld(fg.col, fg.row, fullGrid);
    const tw = gridToWorld(tg.col, tg.row, tightGrid);
    assert.ok(Math.hypot(fw.x - tw.x, fw.z - tw.z) < 0.01, 'Tight grid cell centers must align with full grid');
    assert.equal(
      tightGrid.blocked[tg.row * tightGrid.cols + tg.col],
      fullGrid.blocked[fg.row * fullGrid.cols + fg.col],
      `Walkability mismatch at room '${rm.id}'`
    );
  }

  // Far outer void clamps onto blocked border ring
  const voidCell = worldToGrid(-395, -395, tightGrid);
  assert.equal(tightGrid.blocked[voidCell.row * tightGrid.cols + voidCell.col], 1);
});
