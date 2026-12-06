import {
  POOL_ACCENT_AMBER,
  POOL_ALLOY,
  POOL_BOARD_CONCRETE,
  POOL_BONE_CONCRETE,
  POOL_BONE_CYL,
  POOL_CONCRETE,
  POOL_CONCRETE_CYL,
  POOL_CORRUGATED,
  POOL_DARK_STEEL,
  POOL_HAZARD_CHEVRON,
  POOL_LOUVER,
  POOL_PIPE,
  POOL_PRECAST_STAINED,
  POOL_RUST_ALLOY,
  POOL_VANGUARD_ARMOR,
  type BuildingPartBuilder,
  type IndustrialArchetype,
  type StencilAnchor,
} from './buildingTypes.js';

function buildFoundryHall(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const plinthH = Math.min(2.2, h * 0.24);
  const parapetH = 0.56;
  const hallH = Math.max(2.6, h - plinthH - parapetH);
  const alongX = w >= d;

  // Heavy concrete plinth + alloy belt
  b.pushBox(POOL_BOARD_CONCRETE, 0, plinthH * 0.5, 0, w - 0.14, plinthH, d - 0.14, true);
  b.pushBox(POOL_ALLOY, 0, plinthH + 0.09, 0, w - 0.02, 0.18, d - 0.02);

  // Corrugated & rust-alloy main foundry hall
  const hallBase = plinthH + 0.18;
  const hallSpanH = Math.max(1.6, hallH - 0.18);
  const lowerBandH = hallSpanH * 0.52;
  const upperBandH = hallSpanH - lowerBandH;
  b.pushBox(POOL_CORRUGATED, 0, hallBase + lowerBandH * 0.5, 0, w - 0.24, lowerBandH, d - 0.24);
  b.pushBox(POOL_RUST_ALLOY, 0, hallBase + lowerBandH + upperBandH * 0.5, 0, w - 0.22, upperBandH, d - 0.22);

  // Louver clerestory band near upper third
  b.pushBox(
    POOL_LOUVER,
    0,
    hallBase + hallSpanH * 0.72,
    0,
    w - 0.14,
    Math.min(1.25, hallSpanH * 0.28),
    d - 0.14,
    false,
    false
  );

  // Exterior steel pilasters evenly spaced along the long walls
  const longSpan = alongX ? w : d;
  const pilCount = longSpan >= 14 ? 4 : longSpan >= 9 ? 3 : 2;
  const pilH = Math.max(1.2, hallSpanH - 0.04);
  for (let i = 0; i < pilCount; i++) {
    const t = pilCount === 2 ? (i === 0 ? -0.34 : 0.34) : (i / (pilCount - 1) - 0.5) * 0.76;
    if (alongX) {
      b.pushBox(POOL_ALLOY, w * t, hallBase + pilH * 0.5, 0, 0.44, pilH, d - 0.02, false, false);
    } else {
      b.pushBox(POOL_ALLOY, 0, hallBase + pilH * 0.5, d * t, w - 0.02, pilH, 0.44, false, false);
    }
  }

  // Parapet & roof with horizontal exhaust manifold pipe + smokestacks & HVAC
  const deckTop = b.addParapetAndRoof(w, d, h, parapetH, 0.38, POOL_DARK_STEEL, false);
  b.pushBox(
    POOL_ALLOY,
    0,
    deckTop + 0.24,
    0,
    alongX ? w * 0.66 : 1.05,
    0.48,
    alongX ? 1.05 : d * 0.66
  );
  b.pushBox(
    POOL_ACCENT_AMBER,
    0,
    deckTop + 0.5,
    0,
    alongX ? w * 0.44 : 0.18,
    0.1,
    alongX ? 0.18 : d * 0.44,
    false,
    false
  );

  const pipeOff = (alongX ? d : w) * 0.24;
  b.pushCyl(
    POOL_PIPE,
    alongX ? 0 : pipeOff,
    deckTop + 0.26,
    alongX ? pipeOff : 0,
    0.22,
    longSpan * 0.7,
    alongX ? 0 : Math.PI * 0.5,
    alongX ? Math.PI * 0.5 : 0,
    0,
    false,
    false
  );

  const unitOff = longSpan * 0.24;
  b.pushRooftop('roof_hvac', alongX ? -unitOff : 0, deckTop, alongX ? 0 : -unitOff, 2.3, 1.25, 1.9, alongX ? 0 : Math.PI * 0.5);
  b.pushRooftop('smokestack', alongX ? unitOff : 0, deckTop, alongX ? 0 : unitOff, 1.1, 2.5, 1.1, 0);
  b.pushRooftop('roof_chimney', alongX ? unitOff * 0.4 : -pipeOff, deckTop, alongX ? -pipeOff : unitOff * 0.4, 0.9, 2.0, 0.9, 0);

  return {
    stencilZ: d * 0.5 - 0.05,
    stencilMaxY: Math.min(plinthH * 0.56, 1.5),
    stencilSpanW: w * 0.76,
  };
}

function buildCoolingSiloBattery(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h, hVal } = b;
  const plinthH = Math.min(2.6, Math.max(1.8, h * 0.24));
  const plinthBodyH = plinthH - 0.18;

  // Armored plinth base
  b.pushBox(POOL_RUST_ALLOY, 0, plinthBodyH * 0.5, 0, w - 0.18, plinthBodyH, d - 0.18);
  b.addCornerBeams(w, d, plinthBodyH, 0.52, POOL_DARK_STEEL, 0);
  b.pushBox(POOL_HAZARD_CHEVRON, 0, plinthBodyH * 0.35, 0, w - 0.1, 0.36, d - 0.1, false, false);
  b.pushBox(POOL_ALLOY, 0, plinthBodyH + 0.09, 0, w - 0.02, 0.18, d - 0.02);

  const siloH = Math.max(3.6, h - plinthH - 0.22);
  const siloY = plinthH + siloH * 0.5;
  const longDim = Math.max(w, d);
  const shortDim = Math.min(w, d);
  const alongX = w >= d;
  const siloPool = (hVal & 1) === 0 ? POOL_BONE_CYL : POOL_CONCRETE_CYL;

  // Single, twin, or triple silo battery depending on footprint aspect/length
  const siloCount = longDim >= 17.5 ? 3 : longDim >= 11.2 ? 2 : 1;
  const r =
    siloCount === 3
      ? Math.min((longDim - 1.2) / 6, (shortDim - 0.6) * 0.5)
      : siloCount === 2
        ? Math.min((longDim - 0.9) * 0.25, (shortDim - 0.6) * 0.5)
        : Math.max(1.2, shortDim * 0.5 - 0.36);

  const offsets =
    siloCount === 3
      ? [-(longDim * 0.5 - r - 0.3), 0, longDim * 0.5 - r - 0.3]
      : siloCount === 2
        ? [-(longDim * 0.5 - r - 0.28), longDim * 0.5 - r - 0.28]
        : [0];

  for (const off of offsets) {
    const sx = alongX ? off : 0;
    const sz = alongX ? 0 : off;
    b.pushCyl(siloPool, sx, siloY, sz, r, siloH, 0, 0, 0, siloPool === POOL_CONCRETE_CYL, true);
    b.pushCyl(POOL_PIPE, sx, plinthH + siloH * 0.32, sz, r + 0.12, 0.26, 0, 0, 0, false, false);
    b.pushCyl(POOL_PIPE, sx, plinthH + siloH * 0.68, sz, r + 0.12, 0.26, 0, 0, 0, false, false);
    b.pushCyl(POOL_PIPE, sx, h - 0.12, sz, r * 0.72, 0.3, 0, 0, 0, false, false);
    b.pushRooftop('cooling_tank', sx, h + 0.02, sz, r * 1.08, 1.05, r * 1.08, 0);
    b.pushRooftop('roof_tank', sx, h + 0.02, sz, r * 1.02, 0.95, r * 1.02, 0);
  }

  // Overhead catwalk bridge + connecting pipe manifold when 2+ silos
  if (siloCount >= 2) {
    const bridgeLen = offsets[offsets.length - 1] - offsets[0];
    b.pushBox(
      POOL_ALLOY,
      0,
      h - 0.56,
      0,
      alongX ? bridgeLen : Math.max(1.1, r * 0.7),
      0.2,
      alongX ? Math.max(1.1, r * 0.7) : bridgeLen
    );
    b.pushCyl(
      POOL_PIPE,
      0,
      h - 0.22,
      0,
      0.22,
      bridgeLen,
      alongX ? 0 : Math.PI * 0.5,
      alongX ? Math.PI * 0.5 : 0,
      0,
      false,
      false
    );
  }

  return {
    stencilZ: d * 0.5 - 0.07,
    stencilMaxY: Math.min(plinthBodyH * 0.56, 1.35),
    stencilSpanW: w * 0.76,
  };
}

function buildArmoredSubstation(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const lowerH = Math.max(3.6, h * 0.56);
  const upperH = Math.max(2.4, h - lowerH);
  const lowerBodyH = lowerH - 0.2;

  // Heavy concrete bunker base with dark steel corner piers
  b.pushBox(POOL_BOARD_CONCRETE, 0, lowerBodyH * 0.5, 0, w - 0.18, lowerBodyH, d - 0.18, true);
  b.addCornerBeams(w, d, lowerBodyH, 0.56, POOL_DARK_STEEL, 0);
  b.pushBox(POOL_ALLOY, 0, lowerBodyH + 0.1, 0, w - 0.02, 0.2, d - 0.02);

  // Bolted armor upper transformer deck
  const upW = w * 0.86;
  const upD = d * 0.86;
  const parapetH = 0.55;
  const upBodyH = Math.max(1.4, upperH - parapetH);
  b.pushBox(POOL_VANGUARD_ARMOR, 0, lowerH + upBodyH * 0.5, 0, upW - 0.16, upBodyH, upD - 0.16);
  b.pushBox(POOL_LOUVER, 0, lowerH + upBodyH * 0.5, 0, upW - 0.08, Math.min(1.2, upBodyH * 0.52), upD - 0.08, false, false);
  b.pushBox(POOL_ACCENT_AMBER, 0, lowerH + upBodyH - 0.16, 0, upW - 0.04, 0.14, upD - 0.04, false, false);

  // Parapet, busbar conduits, transformer unit & HVAC
  const deckTop = b.addParapetAndRoof(upW, upD, h, parapetH, 0.36, POOL_DARK_STEEL, false);
  const alongX = upW >= upD;
  const pipeLen = Math.max(1.8, Math.max(upW, upD) * 0.62);
  for (const s of [-1, 1]) {
    const off = (alongX ? upD : upW) * 0.2;
    b.pushCyl(
      POOL_PIPE,
      alongX ? 0 : s * off,
      deckTop + 0.22,
      alongX ? s * off : 0,
      0.18,
      pipeLen,
      alongX ? 0 : Math.PI * 0.5,
      alongX ? Math.PI * 0.5 : 0,
      0,
      false,
      false
    );
  }
  b.pushRooftop('transformer_unit', -upW * 0.18, deckTop, 0, Math.min(2.4, upW * 0.42), 1.3, Math.min(2.0, upD * 0.42), 0);
  b.pushRooftop('roof_hvac', upW * 0.18, deckTop, upD * 0.12, Math.min(2.2, upW * 0.4), 1.1, Math.min(1.8, upD * 0.4), 0);
  b.pushRooftop('roof_chimney', upW * 0.2, deckTop, -upD * 0.16, 0.85, 1.85, 0.85, 0);

  return {
    stencilZ: d * 0.5 - 0.07,
    stencilMaxY: Math.min(lowerBodyH * 0.48, 2.5),
    stencilSpanW: w * 0.78,
  };
}

function buildCargoWarehouse(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const parapetH = 0.56;
  const hallH = Math.max(4.4, h - parapetH);
  const baseH = Math.min(1.4, hallH * 0.2);
  const coreInset = 0.3;
  const alongX = w >= d;
  const spanLen = alongX ? w : d;
  const frameSpan = alongX ? d : w;

  // Concrete ground curb + corrugated warehouse body
  b.pushBox(POOL_CONCRETE, 0, baseH * 0.5, 0, w - coreInset, baseH, d - coreInset, true);
  b.pushBox(POOL_CORRUGATED, 0, baseH + (hallH - baseH) * 0.5, 0, w - coreInset, hallH - baseH, d - coreInset);

  // Recessed loading-bay framing along long walls (dark steel bay doors + hazard trim + alloy canopy lintel)
  const bayH = Math.min(3.2, hallH * 0.5);
  b.pushBox(
    POOL_DARK_STEEL,
    0,
    bayH * 0.5,
    0,
    alongX ? w * 0.72 : w - 0.2,
    bayH,
    alongX ? d - 0.2 : d * 0.72,
    false,
    false
  );
  b.pushBox(
    POOL_ALLOY,
    0,
    bayH + 0.14,
    0,
    alongX ? w - 0.08 : w - 0.04,
    0.26,
    alongX ? d - 0.04 : d - 0.08,
    false,
    false
  );
  b.pushBox(
    POOL_HAZARD_CHEVRON,
    0,
    bayH + 0.36,
    0,
    alongX ? w * 0.74 : w - 0.16,
    0.22,
    alongX ? d - 0.16 : d * 0.74,
    false,
    false
  );

  // Upper louver vent band
  b.pushBox(POOL_LOUVER, 0, hallH * 0.76, 0, w - 0.16, Math.min(1.15, hallH * 0.2), d - 0.16, false, false);

  // Structural steel framing ribs flush with OBB
  const ribCount = spanLen >= 14 ? 4 : 3;
  for (let i = 0; i < ribCount; i++) {
    const t = (i / (ribCount - 1) - 0.5) * 0.78;
    if (alongX) {
      b.pushBox(POOL_ALLOY, w * t, hallH * 0.5, 0, 0.46, hallH, d - 0.02, false, false);
    } else {
      b.pushBox(POOL_ALLOY, 0, hallH * 0.5, d * t, w - 0.02, hallH, 0.46, false, false);
    }
  }

  // Parapet & roof with duct rails, roof crane, HVAC & tank
  const deckTop = b.addParapetAndRoof(w, d, h, parapetH, 0.38, POOL_DARK_STEEL, false);
  const railOff = frameSpan * 0.22;
  for (const s of [-1, 1]) {
    b.pushCyl(
      POOL_PIPE,
      alongX ? 0 : s * railOff,
      deckTop + 0.2,
      alongX ? s * railOff : 0,
      0.18,
      spanLen * 0.76,
      alongX ? 0 : Math.PI * 0.5,
      alongX ? Math.PI * 0.5 : 0,
      0,
      false,
      false
    );
  }
  b.pushRooftop('roof_crane', 0, deckTop, 0, Math.min(3.4, spanLen * 0.38), 2.2, Math.min(2.6, frameSpan * 0.46), alongX ? 0 : Math.PI * 0.5);
  b.pushRooftop('roof_hvac', alongX ? -spanLen * 0.24 : 0, deckTop, alongX ? 0 : -spanLen * 0.24, 2.3, 1.2, 1.9, alongX ? 0 : Math.PI * 0.5);
  b.pushRooftop('roof_tank', alongX ? spanLen * 0.24 : 0, deckTop, alongX ? 0 : spanLen * 0.24, 1.8, 1.15, 1.8, 0);

  return {
    stencilZ: d * 0.5 - coreInset * 0.5 + 0.02,
    stencilMaxY: Math.min(hallH * 0.62, 3.8),
    stencilSpanW: w * 0.72,
  };
}

function buildDataBunker(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const parapetH = 0.58;
  const bodyH = Math.max(3.2, h - parapetH);
  const alongX = w >= d;

  // Low windowless dark-steel bunker core
  b.pushBox(POOL_DARK_STEEL, 0, bodyH * 0.5, 0, w - 0.26, bodyH, d - 0.26);

  // Heavy armor corner piers flush to OBB
  const pierSize = Math.min(1.05, Math.min(w, d) * 0.14);
  b.addCornerBeams(w, d, bodyH, pierSize, POOL_ALLOY, 0);

  // Deep horizontal louver intake bands + subtle corp accent line
  const midY = bodyH * 0.52;
  b.pushBox(POOL_LOUVER, 0, midY, 0, w - 0.16, Math.min(1.65, bodyH * 0.3), d - 0.16, false, false);
  b.pushBox(b.getCorpAccentPool(), 0, midY, 0, w - 0.08, 0.16, d - 0.08, false, false);
  b.pushBox(POOL_ALLOY, 0, bodyH - 0.12, 0, w - 0.02, 0.24, d - 0.02);

  // Parapet, twin horizontal cooling drums, HVAC & transformer
  const deckTop = b.addParapetAndRoof(w, d, h, parapetH, 0.4, POOL_DARK_STEEL, false);
  const drumOff = (alongX ? d : w) * 0.2;
  const drumLen = Math.max(2.0, (alongX ? w : d) * 0.58);
  for (const s of [-1, 1]) {
    b.pushCyl(
      POOL_PIPE,
      alongX ? 0 : s * drumOff,
      deckTop + 0.36,
      alongX ? s * drumOff : 0,
      0.36,
      drumLen,
      alongX ? 0 : Math.PI * 0.5,
      alongX ? Math.PI * 0.5 : 0,
      0,
      false,
      false
    );
  }
  b.pushRooftop('roof_hvac', alongX ? -w * 0.2 : 0, deckTop, alongX ? 0 : -d * 0.2, 2.0, 1.1, 1.6, 0);
  b.pushRooftop('transformer_unit', alongX ? w * 0.2 : 0, deckTop, alongX ? 0 : d * 0.2, 1.8, 1.05, 1.5, 0);

  return {
    stencilZ: d * 0.5 - 0.11,
    stencilMaxY: Math.min(bodyH * 0.26, 2.2),
    stencilSpanW: w * 0.72,
  };
}

function buildHabSlab(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const parapetH = 0.58;
  const bodyH = Math.max(4.0, h - parapetH);
  const plinthH = Math.min(2.6, bodyH * 0.24);
  const upperH = Math.max(2.0, bodyH - plinthH);

  // Darker board-concrete ground podium
  b.pushBox(POOL_BOARD_CONCRETE, 0, plinthH * 0.5, 0, w - 0.14, plinthH, d - 0.14, true);
  b.pushBox(POOL_ALLOY, 0, plinthH + 0.08, 0, w - 0.04, 0.16, d - 0.04);

  // Precast concrete residential slab with staggered horizontal window-slit bands
  const slabBase = plinthH + 0.16;
  const slabH = Math.max(1.5, upperH - 0.16);
  b.pushBox(POOL_PRECAST_STAINED, 0, slabBase + slabH * 0.5, 0, w - 0.28, slabH, d - 0.28, true);
  b.addWindowSlitBands(w - 0.18, d - 0.18, slabBase + 1.1, bodyH - 0.8, 3.1, 0.68);

  // Vertical concrete balcony divider fins flush to OBB
  const finCountX = w >= 14 ? 5 : w >= 10 ? 4 : 3;
  const finCountZ = d >= 14 ? 5 : d >= 10 ? 4 : 3;
  for (let i = 0; i < finCountX; i++) {
    const t = (i / (finCountX - 1) - 0.5) * 0.8;
    b.pushBox(POOL_BONE_CONCRETE, w * t, slabBase + slabH * 0.5, 0, 0.32, slabH, d - 0.04, false, false);
  }
  for (let i = 0; i < finCountZ; i++) {
    const t = (i / (finCountZ - 1) - 0.5) * 0.8;
    b.pushBox(POOL_BONE_CONCRETE, 0, slabBase + slabH * 0.5, d * t, w - 0.04, slabH, 0.32, false, false);
  }

  // Parapet, stairhead mechanical penthouse, rooftop tanks & HVAC
  const deckTop = b.addParapetAndRoof(w, d, h, parapetH, 0.4, POOL_PRECAST_STAINED, true);
  const pentW = Math.min(3.4, w * 0.32);
  const pentD = Math.min(2.8, d * 0.32);
  b.pushBox(POOL_CONCRETE, -w * 0.18, deckTop + 0.85, -d * 0.14, pentW, 1.7, pentD, true);
  b.pushBox(POOL_ALLOY, -w * 0.18, deckTop + 1.74, -d * 0.14, pentW + 0.08, 0.1, pentD + 0.08);
  b.pushRooftop('cooling_tank', w * 0.2, deckTop, d * 0.14, 1.8, 1.15, 1.8, 0);
  b.pushRooftop('roof_tank', w * 0.2, deckTop, -d * 0.18, 1.5, 1.0, 1.5, 0);
  b.pushRooftop('roof_hvac', -w * 0.16, deckTop, d * 0.18, 1.9, 1.0, 1.6, 0);

  return {
    stencilZ: d * 0.5 - 0.05,
    stencilMaxY: Math.min(plinthH * 0.54, 1.7),
    stencilSpanW: w * 0.78,
  };
}

export function buildIndustrialArchetype(
  archetype: IndustrialArchetype,
  b: BuildingPartBuilder
): StencilAnchor {
  switch (archetype) {
    case 'foundry_hall':
      return buildFoundryHall(b);
    case 'cooling_silo_battery':
      return buildCoolingSiloBattery(b);
    case 'armored_substation':
      return buildArmoredSubstation(b);
    case 'cargo_warehouse':
      return buildCargoWarehouse(b);
    case 'data_bunker':
      return buildDataBunker(b);
    case 'hab_slab':
      return buildHabSlab(b);
  }
}
