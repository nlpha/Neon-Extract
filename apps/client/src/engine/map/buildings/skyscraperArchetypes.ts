import {
  POOL_ACCENT_CRIMSON,
  POOL_ACCENT_TEAL_OCT,
  POOL_ALLOY,
  POOL_BOARD_CONCRETE,
  POOL_BONE_CONCRETE,
  POOL_CONCRETE,
  POOL_DARK_STEEL,
  POOL_DARK_STEEL_OCT,
  POOL_KUROGANE_STEEL,
  POOL_LOUVER,
  POOL_OCTAGON,
  POOL_PIPE,
  POOL_PRECAST_STAINED,
  POOL_WINDOW_BAND,
  type BuildingPartBuilder,
  type SkyscraperArchetype,
  type StencilAnchor,
} from './buildingTypes.js';

function buildZigguratTower(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const tier1H = h * 0.42;
  const tier2H = h * 0.34;
  const tier3H = Math.max(3.0, h - tier1H - tier2H);
  const t2W = w * 0.8;
  const t2D = d * 0.8;
  const t3W = w * 0.58;
  const t3D = d * 0.58;

  // Tier 1: Heavy dark-steel & board-concrete podium with flush corner piers
  const t1BodyH = tier1H - 0.24;
  b.pushBox(POOL_DARK_STEEL, 0, t1BodyH * 0.5, 0, w - 0.22, t1BodyH, d - 0.22);
  b.addCornerBeams(w, d, t1BodyH, Math.min(0.75, Math.min(w, d) * 0.09), POOL_BOARD_CONCRETE, 0);
  // Recessed mechanical louver belt on lower podium
  b.pushBox(POOL_LOUVER, 0, Math.min(t1BodyH * 0.62, 5.2), 0, w - 0.14, 1.35, d - 0.14, false, false);
  b.addWindowSlitBands(w - 0.12, d - 0.12, 2.2, t1BodyH - 1.2, 3.6, 0.72);
  // Tier 1 cornice belt
  b.pushBox(POOL_ALLOY, 0, t1BodyH + 0.12, 0, w - 0.02, 0.24, d - 0.02);

  // Tier 2: Stepped precast stained concrete shaft with alloy vertical ribs & window slits
  const t2Base = tier1H;
  const t2BodyH = tier2H - 0.22;
  const t2Top = t2Base + tier2H;
  b.pushBox(POOL_PRECAST_STAINED, 0, t2Base + t2BodyH * 0.5, 0, t2W - 0.22, t2BodyH, t2D - 0.22, true);
  b.addWindowSlitBands(t2W - 0.12, t2D - 0.12, t2Base + 1.4, t2Base + t2BodyH - 1.0, 3.5, 0.68);
  const ribH = t2BodyH - 0.04;
  for (const s of [-1, 1]) {
    b.pushBox(POOL_ALLOY, s * (t2W * 0.5 - 0.2), t2Base + ribH * 0.5, 0, 0.38, ribH, t2D * 0.64, false, false);
    b.pushBox(POOL_ALLOY, 0, t2Base + ribH * 0.5, s * (t2D * 0.5 - 0.2), t2W * 0.64, ribH, 0.38, false, false);
  }
  b.pushBox(POOL_ALLOY, 0, t2Top - 0.11, 0, t2W, 0.22, t2D);

  // Tier 3: Dark steel crown with parapet & mechanical deck
  const t3Base = t2Top;
  const t3BodyH = Math.max(1.8, tier3H - 0.62);
  b.pushBox(POOL_DARK_STEEL, 0, t3Base + t3BodyH * 0.5, 0, t3W - 0.14, t3BodyH, t3D - 0.14);
  b.addCornerBeams(t3W, t3D, t3BodyH, 0.42, POOL_ALLOY, t3Base);
  b.pushBox(b.getCorpAccentPool(), 0, t3Base + t3BodyH - 0.28, 0, t3W - 0.04, 0.16, t3D - 0.04, false, false);

  const deckTop = b.addParapetAndRoof(t3W, t3D, h, 0.62, 0.36, POOL_DARK_STEEL, false);
  b.pushRooftop('roof_hvac', -t3W * 0.18, deckTop, 0, t3W * 0.44, 1.1, t3D * 0.42, 0);
  b.pushRooftop('smokestack', t3W * 0.2, deckTop, -t3D * 0.16, 0.9, 2.2, 0.9, 0);
  b.pushRooftop('roof_chimney', t3W * 0.2, deckTop, t3D * 0.18, 0.75, 1.8, 0.75, 0);
  // Aviation mast & crimson beacon
  b.pushCyl(POOL_PIPE, t3W * 0.16, deckTop + 1.35, -t3D * 0.14, 0.1, 2.7, 0, 0, 0, false, false);
  b.pushBox(POOL_ACCENT_CRIMSON, t3W * 0.16, deckTop + 2.76, -t3D * 0.14, 0.22, 0.16, 0.22, false, false);

  return {
    stencilZ: d * 0.5 - 0.09,
    stencilMaxY: Math.min(t1BodyH * 0.36, 3.2),
    stencilSpanW: w * 0.82,
  };
}

function buildButtressedMegatower(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const bodyH = h - 0.68;

  // Deep board-formed concrete structural core
  const coreW = w * 0.8;
  const coreD = d * 0.8;
  b.pushBox(POOL_BOARD_CONCRETE, 0, bodyH * 0.5, 0, coreW, bodyH, coreD, true);

  // Ground-level armored base collar filling ~96% of OBB footprint cleanly
  const plinthH = Math.min(3.4, h * 0.14);
  b.pushBox(POOL_DARK_STEEL, 0, plinthH * 0.5, 0, w - 0.16, plinthH, d - 0.16);
  b.pushBox(POOL_ALLOY, 0, plinthH + 0.1, 0, w - 0.04, 0.2, d - 0.04);

  // Tapered exterior flying-buttress ribs in 3 stepped vertical stages on all 4 faces
  const s1H = bodyH * 0.38;
  const s2H = bodyH * 0.34;
  const s3H = bodyH - s1H - s2H;
  const ribThickX = Math.min(0.85, w * 0.09);
  const ribThickZ = Math.min(0.85, d * 0.09);
  const ribOffsetsX = w >= 12 ? [-0.28, 0, 0.28] : [-0.22, 0.22];
  const ribOffsetsZ = d >= 12 ? [-0.28, 0, 0.28] : [-0.22, 0.22];

  for (const t of ribOffsetsX) {
    const rx = w * t;
    b.pushBox(POOL_CONCRETE, rx, s1H * 0.5, 0, ribThickX, s1H, d - 0.02, true);
    b.pushBox(POOL_PRECAST_STAINED, rx, s1H + s2H * 0.5, 0, ribThickX * 0.88, s2H, d * 0.92, true);
    b.pushBox(POOL_ALLOY, rx, s1H + s2H + s3H * 0.5, 0, ribThickX * 0.72, s3H, d * 0.85, false, false);
  }
  for (const t of ribOffsetsZ) {
    const rz = d * t;
    b.pushBox(POOL_CONCRETE, 0, s1H * 0.5, rz, w - 0.02, s1H, ribThickZ, true);
    b.pushBox(POOL_PRECAST_STAINED, 0, s1H + s2H * 0.5, rz, w * 0.92, s2H, ribThickZ * 0.88, true);
    b.pushBox(POOL_ALLOY, 0, s1H + s2H + s3H * 0.5, rz, w * 0.85, s3H, ribThickZ * 0.72, false, false);
  }

  // Recessed louver mechanical floors & window slits
  b.pushBox(POOL_LOUVER, 0, bodyH * 0.36, 0, coreW + 0.14, 1.5, coreD + 0.14, false, false);
  b.pushBox(POOL_LOUVER, 0, bodyH * 0.69, 0, coreW + 0.14, 1.5, coreD + 0.14, false, false);
  b.addWindowSlitBands(coreW + 0.08, coreD + 0.08, plinthH + 1.8, bodyH - 1.5, 3.8, 0.7);

  // Heavy cornice & rooftop mechanical deck
  const deckTop = b.addParapetAndRoof(coreW + 0.3, coreD + 0.3, h, 0.68, 0.42, POOL_BOARD_CONCRETE, true);
  b.pushRooftop('roof_crane', -coreW * 0.14, deckTop, -coreD * 0.1, coreW * 0.52, 2.8, coreD * 0.45, 0.3);
  b.pushRooftop('roof_hvac', coreW * 0.18, deckTop, coreD * 0.16, 2.2, 1.2, 1.8, 0);
  b.pushRooftop('smokestack', -coreW * 0.22, deckTop, coreD * 0.2, 0.9, 2.6, 0.9, 0);
  b.pushBox(POOL_ACCENT_CRIMSON, coreW * 0.36, h + 0.1, coreD * 0.36, 0.24, 0.18, 0.24, false, false);

  return {
    stencilZ: d * 0.5 - 0.06,
    stencilMaxY: Math.min(plinthH * 0.58, 2.4),
    stencilSpanW: w * 0.72,
  };
}

function buildBladeMonolith(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const alongX = w >= d;
  const plinthH = Math.min(3.0, h * 0.12);

  // Grounded plinth matching full OBB footprint (~95%)
  b.pushBox(POOL_BOARD_CONCRETE, 0, plinthH * 0.5, 0, w - 0.14, plinthH, d - 0.14, true);
  b.pushBox(POOL_ALLOY, 0, plinthH + 0.1, 0, w - 0.04, 0.2, d - 0.04);

  // Asymmetric vertical service core spine at one end of the long axis
  const coreSpan = (alongX ? w : d) * 0.26;
  const coreOff = (alongX ? w : d) * 0.5 - coreSpan * 0.5 - 0.1;
  const coreH = h - 0.2;
  if (alongX) {
    b.pushBox(POOL_BOARD_CONCRETE, coreOff, coreH * 0.5, 0, coreSpan, coreH, d - 0.24, true);
    b.pushBox(POOL_ALLOY, coreOff, coreH + 0.1, 0, coreSpan + 0.06, 0.2, d - 0.18);
  } else {
    b.pushBox(POOL_BOARD_CONCRETE, 0, coreH * 0.5, coreOff, w - 0.24, coreH, coreSpan, true);
    b.pushBox(POOL_ALLOY, 0, coreH + 0.1, coreOff, w - 0.18, 0.2, coreSpan + 0.06);
  }

  // Sleek dark-steel blade slab with dramatic upper cantilever step (still strictly inside OBB!)
  const bladeSpan = (alongX ? w : d) - coreSpan - 0.18;
  const bladeOff = -((alongX ? w : d) * 0.5) + bladeSpan * 0.5 + 0.12;
  const splitY = plinthH + (h - plinthH) * 0.44;
  const lowerBladeH = splitY - plinthH;
  const upperBladeH = h - 0.62 - splitY;
  const lowerThick = (alongX ? d : w) * 0.78;
  const upperThick = (alongX ? d : w) * 0.94;

  if (alongX) {
    b.pushBox(POOL_KUROGANE_STEEL, bladeOff, plinthH + lowerBladeH * 0.5, 0, bladeSpan, lowerBladeH, lowerThick);
    b.pushBox(POOL_KUROGANE_STEEL, bladeOff, splitY + upperBladeH * 0.5, 0, bladeSpan, upperBladeH, upperThick);
    // Horizontal window bands on upper blade
    const bandCount = Math.max(2, Math.floor(upperBladeH / 3.8));
    for (let i = 0; i < bandCount; i++) {
      const by = splitY + 1.4 + i * (upperBladeH / bandCount);
      if (by + 0.45 < h - 0.8) {
        b.pushBox(POOL_WINDOW_BAND, bladeOff, by, 0, bladeSpan + 0.06, 0.74, upperThick + 0.04, false, false);
      }
    }
    // Crisp corp accent strip along cantilever soffit
    b.pushBox(b.getCorpAccentPool(), bladeOff, splitY + 0.12, 0, bladeSpan + 0.08, 0.16, upperThick + 0.06, false, false);
    b.addParapetAndRoof(bladeSpan, upperThick, h, 0.62, 0.32, POOL_DARK_STEEL, false);
  } else {
    b.pushBox(POOL_KUROGANE_STEEL, 0, plinthH + lowerBladeH * 0.5, bladeOff, lowerThick, lowerBladeH, bladeSpan);
    b.pushBox(POOL_KUROGANE_STEEL, 0, splitY + upperBladeH * 0.5, bladeOff, upperThick, upperBladeH, bladeSpan);
    const bandCount = Math.max(2, Math.floor(upperBladeH / 3.8));
    for (let i = 0; i < bandCount; i++) {
      const by = splitY + 1.4 + i * (upperBladeH / bandCount);
      if (by + 0.45 < h - 0.8) {
        b.pushBox(POOL_WINDOW_BAND, 0, by, bladeOff, upperThick + 0.04, 0.74, bladeSpan + 0.06, false, false);
      }
    }
    b.pushBox(b.getCorpAccentPool(), 0, splitY + 0.12, bladeOff, upperThick + 0.06, 0.16, bladeSpan + 0.08, false, false);
    b.addParapetAndRoof(upperThick, bladeSpan, h, 0.62, 0.32, POOL_DARK_STEEL, false);
  }

  // Rooftop spire & twin comms needles on the service core
  const spireX = alongX ? coreOff : 0;
  const spireZ = alongX ? 0 : coreOff;
  b.pushCyl(POOL_PIPE, spireX, h + 2.4, spireZ, 0.14, 4.8, 0, 0, 0, false, false);
  b.pushCyl(POOL_PIPE, spireX + (alongX ? 0 : 0.65), h + 1.4, spireZ + (alongX ? 0.65 : 0), 0.07, 2.8, 0, 0, 0, false, false);
  b.pushBox(POOL_ACCENT_CRIMSON, spireX, h + 4.88, spireZ, 0.24, 0.2, 0.24, false, false);
  b.pushRooftop('roof_hvac', alongX ? bladeOff : 0, h - 0.35, alongX ? 0 : bladeOff, 2.2, 1.1, 1.8, 0);

  return {
    stencilZ: d * 0.5 - 0.05,
    stencilMaxY: Math.min(plinthH * 0.55, 2.0),
    stencilSpanW: w * 0.75,
  };
}

function buildServerFinTower(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const bodyH = h - 0.64;
  const plinthH = Math.min(2.6, h * 0.1);

  // Heavy concrete base plinth
  b.pushBox(POOL_BOARD_CONCRETE, 0, plinthH * 0.5, 0, w - 0.12, plinthH, d - 0.12, true);
  b.addCornerBeams(w, d, bodyH - 0.04, 0.56, POOL_ALLOY, 0);

  // Recessed dark steel core
  b.pushBox(POOL_DARK_STEEL, 0, plinthH + (bodyH - plinthH) * 0.5, 0, w - 0.38, bodyH - plinthH, d - 0.38);

  // Dense vertical cooling fins along both axes
  const finH = bodyH - plinthH - 0.08;
  const finY = plinthH + finH * 0.5;
  const finCountX = w >= 14 ? 7 : w >= 10 ? 5 : 4;
  const finCountZ = d >= 14 ? 7 : d >= 10 ? 5 : 4;
  for (let i = 0; i < finCountX; i++) {
    const t = (i / (finCountX - 1) - 0.5) * 0.74;
    b.pushBox(POOL_ALLOY, w * t, finY, 0, 0.26, finH, d - 0.04, false, false);
  }
  for (let i = 0; i < finCountZ; i++) {
    const t = (i / (finCountZ - 1) - 0.5) * 0.74;
    b.pushBox(POOL_ALLOY, 0, finY, d * t, w - 0.04, finH, 0.26, false, false);
  }

  // Two recessed louver vent bands + subtle corp-tinted data-strip
  const band1Y = bodyH * 0.34;
  const band2Y = bodyH * 0.68;
  b.pushBox(POOL_LOUVER, 0, band1Y, 0, w - 0.2, 1.8, d - 0.2, false, false);
  b.pushBox(POOL_LOUVER, 0, band2Y, 0, w - 0.2, 1.8, d - 0.2, false, false);
  b.pushBox(b.getCorpAccentPool(), 0, band1Y, 0, w - 0.12, 0.16, d - 0.12, false, false);
  b.pushBox(b.getCorpAccentPool(), 0, band2Y, 0, w - 0.12, 0.16, d - 0.12, false, false);

  // Parapet, twin rooftop cooling drums, HVAC & transformer
  const deckTop = b.addParapetAndRoof(w, d, h, 0.64, 0.4, POOL_DARK_STEEL, false);
  const alongX = w >= d;
  const drumOff = (alongX ? d : w) * 0.19;
  const drumLen = Math.max(2.4, (alongX ? w : d) * 0.6);
  for (const s of [-1, 1]) {
    b.pushCyl(
      POOL_PIPE,
      alongX ? 0 : s * drumOff,
      deckTop + 0.4,
      alongX ? s * drumOff : 0,
      0.42,
      drumLen,
      alongX ? 0 : Math.PI * 0.5,
      alongX ? Math.PI * 0.5 : 0,
      0,
      false,
      false
    );
  }
  b.pushRooftop('roof_hvac', alongX ? -w * 0.22 : 0, deckTop, alongX ? 0 : -d * 0.22, 2.1, 1.15, 1.7, 0);
  b.pushRooftop('transformer_unit', alongX ? w * 0.22 : 0, deckTop, alongX ? 0 : d * 0.22, 1.8, 1.1, 1.5, 0);

  return {
    stencilZ: d * 0.5 - 0.04,
    stencilMaxY: Math.min(plinthH * 0.65, 2.0),
    stencilSpanW: w * 0.78,
  };
}

function buildOctagonalCitadel(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const baseH = Math.min(7.5, h * 0.26);
  const octR = Math.min(w, d) * 0.49;

  // Heavy cross-plinth + octagonal concrete fortress base
  b.pushBox(POOL_PRECAST_STAINED, 0, (baseH - 0.18) * 0.5, 0, w - 0.12, baseH - 0.18, d * 0.74, true);
  b.pushBox(POOL_PRECAST_STAINED, 0, (baseH - 0.1) * 0.5, 0, w * 0.74, baseH - 0.1, d - 0.12, true);
  b.pushCyl(POOL_OCTAGON, 0, baseH * 0.5, 0, octR, baseH, 0, 0, Math.PI / 8, true);
  b.pushBox(POOL_ALLOY, 0, baseH + 0.12, 0, w * 0.86, 0.24, d * 0.86);

  // Tall octagonal dark-steel shaft with pipe rings
  const capH = 0.24;
  const upperTotalH = Math.max(4.0, h - baseH - 0.24 - capH);
  const deckH = Math.min(5.2, upperTotalH * 0.24);
  const shaftH = Math.max(2.0, upperTotalH - deckH);
  const shaftR = octR * 0.78;
  const deckR = octR * 0.92;

  const shaftBottom = baseH + 0.24;
  const deckBottom = shaftBottom + shaftH;
  b.pushCyl(POOL_DARK_STEEL_OCT, 0, shaftBottom + shaftH * 0.5, 0, shaftR, shaftH, 0, 0, Math.PI / 8);
  // Structural collar rings along the shaft
  b.pushCyl(POOL_PIPE, 0, shaftBottom + shaftH * 0.35, 0, shaftR + 0.12, 0.32, 0, 0, 0, false, false);
  b.pushCyl(POOL_PIPE, 0, shaftBottom + shaftH * 0.7, 0, shaftR + 0.12, 0.32, 0, 0, 0, false, false);

  // Flared collared upper fortress deck
  const deckY = deckBottom + deckH * 0.5;
  b.pushCyl(POOL_DARK_STEEL_OCT, 0, deckY, 0, deckR, deckH, 0, 0, Math.PI / 8);
  b.pushCyl(POOL_ACCENT_TEAL_OCT, 0, deckY + deckH * 0.18, 0, deckR + 0.04, 0.28, 0, 0, Math.PI / 8, false, false);
  b.pushCyl(POOL_PIPE, 0, deckBottom - 0.1, 0, deckR + 0.02, 0.2, 0, 0, 0, false, false);

  // Crown alloy deck + radar dish + comms mast
  b.pushBox(POOL_ALLOY, 0, h - capH * 0.5, 0, deckR * 1.48, capH, deckR * 1.48);
  b.pushRooftop('radar_dish', 0, h, 0, deckR * 0.95, 2.4, deckR * 0.95, 0.4);
  b.pushRooftop('roof_hvac', -deckR * 0.32, h, deckR * 0.28, 1.8, 1.0, 1.5, 0);
  // Procedural mast & aviation beacon (ensures crisp silhouette even before radar GLB loads)
  b.pushCyl(POOL_PIPE, deckR * 0.32, h + 1.25, -deckR * 0.25, 0.12, 2.5, 0, 0, 0, false, false);
  b.pushBox(POOL_ALLOY, deckR * 0.32, h + 2.1, -deckR * 0.25, 1.5, 0.18, 0.24, false, false);
  b.pushBox(POOL_ACCENT_CRIMSON, deckR * 0.32, h + 2.56, -deckR * 0.25, 0.22, 0.16, 0.22, false, false);

  return {
    stencilZ: d * 0.5 - 0.04,
    stencilMaxY: Math.min(baseH * 0.45, 3.0),
    stencilSpanW: w * 0.68,
  };
}

function buildTwinCoreTower(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const alongX = w >= d;
  const longSpan = alongX ? w : d;
  const shortSpan = alongX ? d : w;

  // Grounded podium base
  const podiumH = Math.min(6.0, h * 0.2);
  b.pushBox(POOL_BOARD_CONCRETE, 0, podiumH * 0.5, 0, w - 0.16, podiumH, d - 0.16, true);
  b.addCornerBeams(w, d, podiumH, 0.52, POOL_DARK_STEEL, 0);
  b.pushBox(POOL_LOUVER, 0, podiumH * 0.55, 0, w - 0.1, 1.1, d - 0.1, false, false);
  b.pushBox(POOL_ALLOY, 0, podiumH + 0.12, 0, w - 0.02, 0.24, d - 0.02);

  // Split twin shafts rising from podium
  const gap = Math.max(1.2, longSpan * 0.16);
  const shaftLong = (longSpan - gap - 0.24) * 0.5;
  const shaftShort = shortSpan - 0.24;
  const shaftOffset = gap * 0.5 + shaftLong * 0.5;
  const shaftBase = podiumH + 0.24;
  const shaftTop = h - 0.62;
  const shaftH = Math.max(4.0, shaftTop - shaftBase);

  for (const s of [-1, 1]) {
    const sx = alongX ? s * shaftOffset : 0;
    const sz = alongX ? 0 : s * shaftOffset;
    const sw = alongX ? shaftLong : shaftShort;
    const sd = alongX ? shaftShort : shaftLong;
    b.pushBox(POOL_PRECAST_STAINED, sx, shaftBase + shaftH * 0.5, sz, sw - 0.12, shaftH, sd - 0.12, true);
    // Window bands on each shaft
    const floors = Math.max(3, Math.floor(shaftH / 3.8));
    for (let f = 0; f < floors; f++) {
      const fy = shaftBase + 1.6 + f * (shaftH / floors);
      if (fy + 0.5 < shaftTop - 0.8) {
        b.pushBox(POOL_WINDOW_BAND, sx, fy, sz, sw - 0.04, 0.68, sd - 0.04, false, false);
      }
    }
    // Shaft rooftop parapet cap
    b.pushBox(POOL_DARK_STEEL, sx, shaftTop + 0.31, sz, sw, 0.62, sd);
  }

  // Central sky-core vertical spine + upper transfer bridge deck
  const coreThick = shortSpan * 0.44;
  b.pushBox(
    POOL_DARK_STEEL,
    0,
    shaftBase + shaftH * 0.44,
    0,
    alongX ? gap + 0.3 : coreThick,
    shaftH * 0.88,
    alongX ? coreThick : gap + 0.3
  );
  const bridgeY = podiumH + (h - podiumH) * 0.68;
  const bridgeH = Math.min(3.4, h * 0.11);
  b.pushBox(
    POOL_ALLOY,
    0,
    bridgeY,
    0,
    alongX ? longSpan - 0.18 : shortSpan - 0.28,
    bridgeH,
    alongX ? shortSpan - 0.28 : longSpan - 0.18
  );
  b.pushBox(
    b.getCorpAccentPool(),
    0,
    bridgeY - bridgeH * 0.5 - 0.08,
    0,
    alongX ? gap + 0.2 : shortSpan * 0.62,
    0.16,
    alongX ? shortSpan * 0.62 : gap + 0.2,
    false,
    false
  );

  // Rooftop mechanical penthouse on positive shaft + GLBs
  const pentX = alongX ? shaftOffset : 0;
  const pentZ = alongX ? 0 : shaftOffset;
  const pentW = alongX ? shaftLong * 0.65 : shaftShort * 0.65;
  const pentD = alongX ? shaftShort * 0.65 : shaftLong * 0.65;
  b.pushBox(POOL_DARK_STEEL, pentX, h + 0.75, pentZ, pentW, 1.5, pentD);
  b.pushBox(POOL_ACCENT_CRIMSON, pentX, h + 1.58, pentZ, 0.24, 0.16, 0.24, false, false);

  b.pushRooftop('roof_hvac', alongX ? -shaftOffset : 0, h, alongX ? 0 : -shaftOffset, 2.0, 1.1, 1.7, 0);
  b.pushRooftop('cooling_tank', pentX, h + 1.5, pentZ, 1.6, 1.1, 1.6, 0);

  return {
    stencilZ: d * 0.5 - 0.06,
    stencilMaxY: Math.min(podiumH * 0.46, 2.6),
    stencilSpanW: w * 0.76,
  };
}

function buildSpireCrownTower(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const plinthH = Math.min(6.5, h * 0.22);
  const crownStart = h * 0.76;
  const shaftH = Math.max(4.0, crownStart - plinthH - 0.24);

  // Heavy brutalist plinth
  b.pushBox(POOL_BOARD_CONCRETE, 0, plinthH * 0.5, 0, w - 0.14, plinthH, d - 0.14, true);
  b.addCornerBeams(w, d, plinthH, 0.68, POOL_DARK_STEEL, 0);
  b.pushBox(POOL_ALLOY, 0, plinthH + 0.12, 0, w - 0.02, 0.24, d - 0.02);

  // Fluted precast shaft with vertical alloy flutes & recessed window slits
  const shaftBase = plinthH + 0.24;
  const shaftW = w * 0.86;
  const shaftD = d * 0.86;
  b.pushBox(POOL_PRECAST_STAINED, 0, shaftBase + shaftH * 0.5, 0, shaftW - 0.16, shaftH, shaftD - 0.16, true);
  b.addWindowSlitBands(shaftW - 0.08, shaftD - 0.08, shaftBase + 1.5, shaftBase + shaftH - 1.2, 3.6, 0.68);
  for (const t of [-0.34, 0, 0.34]) {
    b.pushBox(POOL_BONE_CONCRETE, shaftW * t, shaftBase + shaftH * 0.5, 0, 0.34, shaftH, shaftD, false, false);
    b.pushBox(POOL_BONE_CONCRETE, 0, shaftBase + shaftH * 0.5, shaftD * t, shaftW, shaftH, 0.34, false, false);
  }

  // Stepped 2-tier dark steel crown collar
  const crownTotalH = Math.max(3.2, h - crownStart);
  const c1H = crownTotalH * 0.55;
  const c2H = crownTotalH - c1H;
  const c1W = w * 0.72;
  const c1D = d * 0.72;
  const c2W = w * 0.48;
  const c2D = d * 0.48;

  b.pushBox(POOL_DARK_STEEL, 0, crownStart + c1H * 0.5, 0, c1W, c1H, c1D);
  b.pushBox(POOL_LOUVER, 0, crownStart + c1H * 0.5, 0, c1W + 0.08, Math.min(1.3, c1H * 0.45), c1D + 0.08, false, false);
  b.pushBox(POOL_ALLOY, 0, crownStart + c1H - 0.1, 0, c1W + 0.06, 0.2, c1D + 0.06);

  const c2Base = crownStart + c1H;
  b.pushBox(POOL_DARK_STEEL, 0, c2Base + c2H * 0.5, 0, c2W, c2H, c2D);
  b.pushBox(b.getCorpAccentPool(), 0, h - 0.24, 0, c2W + 0.04, 0.16, c2D + 0.04, false, false);
  b.pushBox(POOL_ALLOY, 0, h - 0.08, 0, c2W + 0.06, 0.16, c2D + 0.06);

  // Tall comm spire / antenna array with crimson aviation beacon
  const spireH = Math.min(6.2, Math.max(3.8, h * 0.16));
  b.pushCyl(POOL_PIPE, 0, h + spireH * 0.5, 0, 0.16, spireH, 0, 0, 0, false, false);
  b.pushBox(POOL_ALLOY, 0, h + spireH * 0.58, 0, Math.min(2.4, c2W * 0.7), 0.16, 0.22, false, false);
  b.pushCyl(POOL_PIPE, -c2W * 0.22, h + spireH * 0.34, 0, 0.08, spireH * 0.68, 0, 0, 0, false, false);
  b.pushCyl(POOL_PIPE, c2W * 0.22, h + spireH * 0.34, 0, 0.08, spireH * 0.68, 0, 0, 0, false, false);
  b.pushBox(POOL_ACCENT_CRIMSON, 0, h + spireH + 0.1, 0, 0.26, 0.22, 0.26, false, false);

  b.pushRooftop('radar_dish', -c1W * 0.3, crownStart + c1H, c1D * 0.24, 1.5, 1.4, 1.5, 0);
  b.pushRooftop('roof_hvac', c1W * 0.28, crownStart + c1H, -c1D * 0.24, 1.6, 0.9, 1.4, 0);

  return {
    stencilZ: d * 0.5 - 0.05,
    stencilMaxY: Math.min(plinthH * 0.48, 2.8),
    stencilSpanW: w * 0.78,
  };
}

export function buildSkyscraperArchetype(
  archetype: SkyscraperArchetype,
  b: BuildingPartBuilder
): StencilAnchor {
  switch (archetype) {
    case 'ziggurat_tower':
      return buildZigguratTower(b);
    case 'buttressed_megatower':
      return buildButtressedMegatower(b);
    case 'blade_monolith':
      return buildBladeMonolith(b);
    case 'server_fin_tower':
      return buildServerFinTower(b);
    case 'octagonal_citadel':
      return buildOctagonalCitadel(b);
    case 'twin_core_tower':
      return buildTwinCoreTower(b);
    case 'spire_crown_tower':
      return buildSpireCrownTower(b);
  }
}
