import type { CorpTheme } from '@neon-extract/shared';
import {
  POOL_ACCENT_AEGIS,
  POOL_ACCENT_AMBER,
  POOL_ACCENT_CRIMSON,
  POOL_ACCENT_TEAL,
  POOL_ACCENT_TEAL_OCT,
  POOL_ACCENT_VANGUARD,
  POOL_AEGIS_CONCRETE,
  POOL_ALLOY,
  POOL_BOARD_CONCRETE,
  POOL_BULKHEAD_ARMOR,
  POOL_CONCRETE,
  POOL_CORRUGATED,
  POOL_DARK_STEEL,
  POOL_DARK_STEEL_OCT,
  POOL_HAZARD_CHEVRON,
  POOL_KUROGANE_STEEL,
  POOL_LOUVER,
  POOL_PIPE,
  POOL_PRECAST_STAINED,
  POOL_ROOF,
  POOL_RUST_ALLOY,
  POOL_VANGUARD_ARMOR,
  getCorpAccentPoolForTheme,
  getCorpPrimaryPoolForTheme,
  type BuildingPartBuilder,
  type CorpHqArchetype,
  type StencilAnchor,
} from './buildingTypes.js';

function buildKuroganeHq(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const podiumH = Math.min(4.8, h * 0.22);
  const crownH = Math.min(5.0, h * 0.22);
  const shaftH = Math.max(4.0, h - podiumH - crownH);

  // Crisp stepped anodized steel podium
  b.pushBox(POOL_KUROGANE_STEEL, 0, podiumH * 0.5, 0, w - 0.14, podiumH, d - 0.14);
  b.addCornerBeams(w, d, podiumH, 0.58, POOL_ALLOY, 0);
  b.pushBox(POOL_ALLOY, 0, podiumH + 0.1, 0, w - 0.02, 0.2, d - 0.02);
  b.pushBox(POOL_ACCENT_TEAL, 0, podiumH - 0.24, 0, w - 0.04, 0.16, d - 0.04, false, false);

  // Sleek dark anodized steel monolith shaft with razor vertical alloy fins & window slits
  const shaftBase = podiumH + 0.2;
  const shaftBodyH = Math.max(3.2, shaftH - 0.2);
  const sw = w * 0.88;
  const sd = d * 0.88;
  b.pushBox(POOL_KUROGANE_STEEL, 0, shaftBase + shaftBodyH * 0.5, 0, sw - 0.24, shaftBodyH, sd - 0.24);
  b.addWindowSlitBands(sw - 0.14, sd - 0.14, shaftBase + 1.2, shaftBase + shaftBodyH - 1.0, 3.3, 0.64);

  const finCountX = sw >= 10 ? 5 : 4;
  const finCountZ = sd >= 10 ? 5 : 4;
  for (let i = 0; i < finCountX; i++) {
    const t = (i / (finCountX - 1) - 0.5) * 0.78;
    b.pushBox(POOL_ALLOY, sw * t, shaftBase + shaftBodyH * 0.5, 0, 0.22, shaftBodyH, sd, false, false);
  }
  for (let i = 0; i < finCountZ; i++) {
    const t = (i / (finCountZ - 1) - 0.5) * 0.78;
    b.pushBox(POOL_ALLOY, 0, shaftBase + shaftBodyH * 0.5, sd * t, sw, shaftBodyH, 0.22, false, false);
  }
  b.pushBox(POOL_ALLOY, 0, shaftBase + shaftBodyH - 0.1, 0, sw + 0.06, 0.2, sd + 0.06);

  // Angular octagonal crown with cyan accent ring
  const crownBase = shaftBase + shaftBodyH;
  const octR = Math.min(sw, sd) * 0.44;
  b.pushCyl(POOL_DARK_STEEL_OCT, 0, crownBase + crownH * 0.5, 0, octR, crownH, 0, 0, Math.PI / 8);
  b.pushCyl(POOL_ACCENT_TEAL_OCT, 0, crownBase + crownH * 0.72, 0, octR + 0.05, 0.26, 0, 0, Math.PI / 8, false, false);
  b.pushBox(POOL_ALLOY, 0, h - 0.12, 0, octR * 1.44, 0.24, octR * 1.44);

  // Rooftop radar dish, HVAC & razor spire
  b.pushRooftop('radar_dish', -octR * 0.22, h, 0, octR * 0.9, 2.2, octR * 0.9, 0.25);
  b.pushRooftop('roof_hvac', octR * 0.26, h, octR * 0.18, 1.8, 1.0, 1.5, 0);
  b.pushCyl(POOL_PIPE, octR * 0.2, h + 1.8, -octR * 0.2, 0.12, 3.6, 0, 0, 0, false, false);
  b.pushBox(POOL_ACCENT_TEAL, octR * 0.2, h + 3.68, -octR * 0.2, 0.24, 0.18, 0.24, false, false);

  return {
    stencilZ: d * 0.5 - 0.05,
    stencilMaxY: Math.min(podiumH * 0.52, 2.4),
    stencilSpanW: w * 0.76,
    preferCorpStencil: true,
  };
}

function buildVanguardHq(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const tier1H = h * 0.48;
  const tier2H = h * 0.34;
  const tier3H = Math.max(2.6, h - tier1H - tier2H);

  // Heavy military bunker bastion base with bolted armor plate & massive corner piers
  b.pushBox(POOL_VANGUARD_ARMOR, 0, tier1H * 0.5, 0, w - 0.24, tier1H, d - 0.24);
  const cornerSize = Math.min(1.5, Math.min(w, d) * 0.17);
  b.addCornerBeams(w, d, tier1H, cornerSize, POOL_BULKHEAD_ARMOR, 0);
  // Sloped-feel stepped armor skirt belt
  b.pushBox(POOL_DARK_STEEL, 0, 1.1, 0, w - 0.06, 2.2, d - 0.06);
  b.pushBox(POOL_LOUVER, 0, tier1H * 0.64, 0, w - 0.16, 1.25, d - 0.16, false, false);
  b.pushBox(POOL_ALLOY, 0, tier1H - 0.14, 0, w - 0.02, 0.28, d - 0.02);
  // Tactical orange beacon strip
  b.pushBox(POOL_ACCENT_VANGUARD, 0, tier1H - 0.44, 0, w - 0.04, 0.18, d - 0.04, false, false);

  // Stepped mid armored bastion tier
  const t2W = w * 0.84;
  const t2D = d * 0.84;
  b.pushBox(POOL_VANGUARD_ARMOR, 0, tier1H + tier2H * 0.5, 0, t2W - 0.18, tier2H, t2D - 0.18);
  b.addCornerBeams(t2W, t2D, tier2H, cornerSize * 0.78, POOL_DARK_STEEL, tier1H);
  b.pushBox(POOL_LOUVER, 0, tier1H + tier2H * 0.52, 0, t2W - 0.1, 1.15, t2D - 0.1, false, false);
  b.pushBox(POOL_ALLOY, 0, tier1H + tier2H - 0.12, 0, t2W, 0.24, t2D);

  // Upper command citadel with fortified parapet & tactical beacon markers
  const t3Base = tier1H + tier2H;
  const t3W = w * 0.66;
  const t3D = d * 0.66;
  const parapetH = 0.68;
  const t3BodyH = Math.max(1.5, tier3H - parapetH);
  b.pushBox(POOL_BULKHEAD_ARMOR, 0, t3Base + t3BodyH * 0.5, 0, t3W - 0.14, t3BodyH, t3D - 0.14);
  b.pushBox(POOL_ACCENT_VANGUARD, 0, t3Base + t3BodyH - 0.22, 0, t3W - 0.02, 0.18, t3D - 0.02, false, false);

  const deckTop = b.addParapetAndRoof(t3W, t3D, h, parapetH, 0.46, POOL_VANGUARD_ARMOR, false);
  b.pushRooftop('radar_dish', -t3W * 0.2, deckTop, -t3D * 0.12, t3W * 0.46, 2.1, t3D * 0.46, 0);
  b.pushRooftop('smokestack', t3W * 0.22, deckTop, -t3D * 0.16, 1.0, 2.5, 1.0, 0);
  b.pushRooftop('roof_chimney', t3W * 0.22, deckTop, t3D * 0.16, 0.85, 2.0, 0.85, 0);
  b.pushRooftop('roof_hvac', -t3W * 0.18, deckTop, t3D * 0.18, 1.8, 1.0, 1.5, 0);
  // Tactical mast
  b.pushCyl(POOL_PIPE, t3W * 0.24, deckTop + 1.5, 0, 0.13, 3.0, 0, 0, 0, false, false);
  b.pushBox(POOL_ACCENT_VANGUARD, t3W * 0.24, deckTop + 3.08, 0, 0.26, 0.2, 0.26, false, false);

  return {
    stencilZ: d * 0.5 - 0.02,
    stencilMaxY: Math.min(tier1H * 0.34, 2.6),
    stencilSpanW: w * 0.7,
    preferCorpStencil: true,
  };
}

function buildAegisHq(b: BuildingPartBuilder): StencilAnchor {
  const { w, d, h } = b;
  const alongX = w >= d;
  const plinthH = Math.min(3.4, h * 0.2);
  const parapetH = 0.64;
  const hallH = Math.max(4.5, h * 0.58 - plinthH);
  const pentH = Math.max(2.6, h - plinthH - hallH - parapetH);

  // Heavy civic concrete base with hazard chevron band
  b.pushBox(POOL_AEGIS_CONCRETE, 0, plinthH * 0.5, 0, w - 0.12, plinthH, d - 0.12);
  b.pushBox(POOL_HAZARD_CHEVRON, 0, 0.55, 0, w - 0.04, 0.52, d - 0.04, false, false);
  b.pushBox(POOL_ALLOY, 0, plinthH + 0.12, 0, w - 0.02, 0.24, d - 0.02);

  // Civic reactor / turbine hall with exterior pipe spines & yellow grid strips
  const hallBase = plinthH + 0.24;
  const hallBodyH = Math.max(3.0, hallH - 0.24);
  b.pushBox(POOL_AEGIS_CONCRETE, 0, hallBase + hallBodyH * 0.5, 0, w - 0.32, hallBodyH, d - 0.32);
  b.addCornerBeams(w - 0.06, d - 0.06, hallBodyH, 0.72, POOL_BOARD_CONCRETE, hallBase);
  b.pushBox(POOL_LOUVER, 0, hallBase + hallBodyH * 0.52, 0, w - 0.2, Math.min(2.0, hallBodyH * 0.36), d - 0.2, false, false);
  b.pushBox(POOL_ACCENT_AEGIS, 0, hallBase + hallBodyH - 0.32, 0, w - 0.14, 0.2, d - 0.14, false, false);

  // Prominent vertical exterior pipe spines clamped to the long faces (strictly inside OBB!)
  const pipeOffsets = [-0.26, 0, 0.26];
  const pipeRadius = 0.24;
  for (const t of pipeOffsets) {
    if (alongX) {
      b.pushCyl(POOL_PIPE, w * t, hallBase + hallBodyH * 0.5, d * 0.5 - pipeRadius - 0.02, pipeRadius, hallBodyH, 0, 0, 0, false, false);
      b.pushCyl(POOL_PIPE, w * t, hallBase + hallBodyH * 0.5, -(d * 0.5 - pipeRadius - 0.02), pipeRadius, hallBodyH, 0, 0, 0, false, false);
    } else {
      b.pushCyl(POOL_PIPE, w * 0.5 - pipeRadius - 0.02, hallBase + hallBodyH * 0.5, d * t, pipeRadius, hallBodyH, 0, 0, 0, false, false);
      b.pushCyl(POOL_PIPE, -(w * 0.5 - pipeRadius - 0.02), hallBase + hallBodyH * 0.5, d * t, pipeRadius, hallBodyH, 0, 0, 0, false, false);
    }
  }

  // Upper stepped turbine deck with parapet, cooling tanks & chimney stack
  const deckBase = hallBase + hallBodyH;
  b.pushBox(POOL_ALLOY, 0, deckBase + 0.12, 0, w - 0.04, 0.24, d - 0.04);
  const pentW = w * 0.74;
  const pentD = d * 0.74;
  b.pushBox(POOL_BOARD_CONCRETE, 0, deckBase + 0.24 + (pentH - 0.24) * 0.5, 0, pentW - 0.14, Math.max(1.2, pentH - 0.24), pentD - 0.14, true);
  b.pushBox(POOL_ACCENT_AEGIS, 0, h - parapetH - 0.14, 0, pentW - 0.04, 0.18, pentD - 0.04, false, false);

  const deckTop = b.addParapetAndRoof(pentW, pentD, h, parapetH, 0.42, POOL_AEGIS_CONCRETE, false);
  // Overhead horizontal pipe manifold across reactor penthouse
  b.pushCyl(
    POOL_PIPE,
    0,
    deckTop + 0.38,
    0,
    0.34,
    (alongX ? pentW : pentD) * 0.68,
    alongX ? 0 : Math.PI * 0.5,
    alongX ? Math.PI * 0.5 : 0,
    0,
    false,
    false
  );
  b.pushRooftop('cooling_tank', alongX ? -pentW * 0.22 : 0, deckTop, alongX ? 0 : -pentD * 0.22, 2.0, 1.4, 2.0, 0);
  b.pushRooftop('roof_tank', alongX ? -pentW * 0.22 : 0, deckTop, alongX ? 0 : -pentD * 0.22, 1.8, 1.2, 1.8, 0);
  b.pushRooftop('smokestack', alongX ? pentW * 0.24 : 0, deckTop, alongX ? 0 : pentD * 0.24, 1.15, 2.8, 1.15, 0);
  b.pushRooftop('roof_chimney', alongX ? pentW * 0.24 : -pentW * 0.16, deckTop, alongX ? -pentD * 0.16 : pentD * 0.24, 0.95, 2.2, 0.95, 0);

  return {
    stencilZ: d * 0.5 - 0.05,
    stencilMaxY: Math.min(plinthH * 0.64, 2.2),
    stencilSpanW: w * 0.74,
    preferCorpStencil: true,
  };
}

export function buildCorpHqArchetype(
  archetype: CorpHqArchetype,
  b: BuildingPartBuilder
): StencilAnchor {
  switch (archetype) {
    case 'hq_kurogane':
      return buildKuroganeHq(b);
    case 'hq_vanguard':
      return buildVanguardHq(b);
    case 'hq_aegis':
      return buildAegisHq(b);
  }
}

export function resolveCorpFromWallId(arch: string, fallback: CorpTheme): CorpTheme {
  const lower = arch.toLowerCase();
  if (lower.includes('kurogane')) return 'KUROGANE';
  if (lower.includes('vanguard')) return 'VANGUARD';
  if (lower.includes('aegis')) return 'AEGIS';
  return fallback;
}

export function buildWallOrBoundaryArchetype(
  arch: string,
  b: BuildingPartBuilder
): StencilAnchor {
  const { w, d, h, hVal } = b;
  const alongX = w >= d;
  const spanLen = alongX ? w : d;
  const thick = alongX ? d : w;

  // 1. Compound Perimeter Walls (`compound_wall_*`)
  if (arch.startsWith('compound_wall')) {
    const wallCorp = resolveCorpFromWallId(arch, b.corpTheme);
    const primaryPool = getCorpPrimaryPoolForTheme(wallCorp);
    const accentPool = getCorpAccentPoolForTheme(wallCorp);
    const capH = Math.min(0.32, h * 0.1);
    const bodyH = Math.max(0.8, h - capH);
    const coreThick = Math.max(0.45, thick * 0.78);

    b.pushBox(
      primaryPool,
      0,
      bodyH * 0.5,
      0,
      alongX ? w - 0.04 : coreThick,
      bodyH,
      alongX ? coreThick : d - 0.04,
      primaryPool === POOL_CONCRETE
    );
    // Concrete/steel coping flush with OBB
    b.pushBox(POOL_ALLOY, 0, bodyH + capH * 0.5, 0, w, capH, d, false, false);

    // Vertical structural buttress ribs every ~5m + sparse corp-tinted security light nodes
    const ribCount = Math.max(2, Math.floor(spanLen / 5.0) + 1);
    const ribW = Math.min(0.62, Math.max(0.34, thick * 0.28));
    for (let i = 0; i < ribCount; i++) {
      const t = ribCount === 1 ? 0 : (i / (ribCount - 1) - 0.5) * (spanLen - ribW);
      if (alongX) {
        b.pushBox(POOL_DARK_STEEL, t, bodyH * 0.5, 0, ribW, bodyH, d, false, true);
        if (i % 2 === 0 && h >= 3.2) {
          b.pushBox(accentPool, t, bodyH * 0.86, 0, ribW * 0.56, 0.2, d, false, false);
        }
      } else {
        b.pushBox(POOL_DARK_STEEL, 0, bodyH * 0.5, t, w, bodyH, ribW, false, true);
        if (i % 2 === 0 && h >= 3.2) {
          b.pushBox(accentPool, 0, bodyH * 0.86, t, w, 0.2, ribW * 0.56, false, false);
        }
      }
    }
    return { stencilZ: d * 0.5, stencilMaxY: h * 0.4, stencilSpanW: w };
  }

  // 2. Monumental Inner-City Armored Bulkhead Wall & Buttress (`bulkhead_bastion_wall`, `bulkhead_buttress`)
  if (arch === 'bulkhead_bastion_wall' || arch === 'bulkhead_buttress' || arch.includes('bulkhead')) {
    const isButtress = arch === 'bulkhead_buttress' || spanLen < thick * 1.45;
    const capH = Math.min(0.48, h * 0.08);
    const bodyH = Math.max(1.2, h - capH);

    if (isButtress) {
      // Heavy stepped armored pylon buttress
      const lowerH = bodyH * 0.56;
      const upperH = bodyH - lowerH;
      b.pushBox(POOL_BULKHEAD_ARMOR, 0, lowerH * 0.5, 0, w, lowerH, d);
      b.pushBox(POOL_DARK_STEEL, 0, lowerH + upperH * 0.5, 0, w * 0.84, upperH, d * 0.84);
      b.addCornerBeams(w * 0.92, d * 0.92, bodyH, Math.min(0.55, thick * 0.18), POOL_ALLOY, 0);
      b.pushBox(POOL_ACCENT_CRIMSON, 0, h * 0.84, 0, w * 0.88, 0.28, d * 0.88, false, false);
      b.pushBox(POOL_ALLOY, 0, bodyH + capH * 0.5, 0, w * 0.88, capH, d * 0.88);
    } else {
      // Monumental bulkhead wall with blast-gate recesses, vertical ribs, conduit pipes & crimson warning strips
      const coreThick = Math.max(0.6, thick * 0.72);
      b.pushBox(
        POOL_BULKHEAD_ARMOR,
        0,
        bodyH * 0.5,
        0,
        alongX ? w - 0.04 : coreThick,
        bodyH,
        alongX ? coreThick : d - 0.04
      );
      // Recessed blast-gate louver panels
      const gateH = Math.min(bodyH * 0.45, 5.2);
      b.pushBox(
        POOL_LOUVER,
        0,
        gateH * 0.5 + 0.5,
        0,
        alongX ? w * 0.82 : coreThick + 0.14,
        gateH,
        alongX ? coreThick + 0.14 : d * 0.82,
        false,
        false
      );
      // Vertical reinforcement ribs every ~4.5m
      const ribCount = Math.max(2, Math.floor(spanLen / 4.5) + 1);
      const ribW = Math.min(0.85, Math.max(0.45, thick * 0.22));
      for (let i = 0; i < ribCount; i++) {
        const t = (i / (ribCount - 1) - 0.5) * (spanLen - ribW);
        if (alongX) {
          b.pushBox(POOL_DARK_STEEL, t, bodyH * 0.5, 0, ribW, bodyH, d, false, true);
        } else {
          b.pushBox(POOL_DARK_STEEL, 0, bodyH * 0.5, t, w, bodyH, ribW, false, true);
        }
      }
      // Overhead horizontal conduit pipes along upper face (within OBB thickness!)
      const pipeR = Math.min(0.24, (thick - coreThick) * 0.42);
      if (pipeR >= 0.08) {
        const pipeOff = coreThick * 0.5 + pipeR;
        for (const s of [-1, 1]) {
          b.pushCyl(
            POOL_PIPE,
            alongX ? 0 : s * pipeOff,
            bodyH * 0.72,
            alongX ? s * pipeOff : 0,
            pipeR,
            spanLen - 0.2,
            alongX ? 0 : Math.PI * 0.5,
            alongX ? Math.PI * 0.5 : 0,
            0,
            false,
            false
          );
        }
      }
      // Crimson warning strip + heavy alloy coping
      b.pushBox(
        POOL_ACCENT_CRIMSON,
        0,
        bodyH * 0.86,
        0,
        alongX ? w - 0.14 : thick - 0.04,
        0.3,
        alongX ? thick - 0.04 : d - 0.14,
        false,
        false
      );
      b.pushBox(POOL_ALLOY, 0, bodyH + capH * 0.5, 0, w, capH, d);
    }
    return { stencilZ: d * 0.5, stencilMaxY: h * 0.4, stencilSpanW: w };
  }

  // 3. Quarantine Wall (`quarantine_*`)
  if (arch.startsWith('quarantine') || arch.includes('quarantine')) {
    const capH = Math.min(0.36, h * 0.1);
    const bodyH = Math.max(0.9, h - capH);
    const coreThick = Math.max(0.45, thick * 0.78);
    const hazardH = Math.min(1.15, bodyH * 0.24);

    // Heavy concrete wall + hazard chevron base band
    b.pushBox(
      POOL_BOARD_CONCRETE,
      0,
      bodyH * 0.5,
      0,
      alongX ? w - 0.04 : coreThick,
      bodyH,
      alongX ? coreThick : d - 0.04,
      true
    );
    b.pushBox(
      POOL_HAZARD_CHEVRON,
      0,
      hazardH * 0.5,
      0,
      alongX ? w - 0.08 : coreThick + 0.1,
      hazardH,
      alongX ? coreThick + 0.1 : d - 0.08,
      false,
      false
    );
    // Buttress piers every ~4.5m
    const pierCount = Math.max(2, Math.floor(spanLen / 4.5) + 1);
    const pierW = Math.min(0.68, Math.max(0.36, thick * 0.3));
    for (let i = 0; i < pierCount; i++) {
      const t = (i / (pierCount - 1) - 0.5) * (spanLen - pierW);
      if (alongX) {
        b.pushBox(POOL_CONCRETE, t, bodyH * 0.5, 0, pierW, bodyH, d, true);
      } else {
        b.pushBox(POOL_CONCRETE, 0, bodyH * 0.5, t, w, bodyH, pierW, true);
      }
    }
    // Upper dark steel coping + horizontal deterrent pipe rail
    b.pushBox(POOL_DARK_STEEL, 0, bodyH + capH * 0.4, 0, w, capH * 0.8, d, false, false);
    b.pushCyl(
      POOL_PIPE,
      0,
      bodyH + capH + 0.12,
      0,
      0.1,
      spanLen - 0.16,
      alongX ? 0 : Math.PI * 0.5,
      alongX ? Math.PI * 0.5 : 0,
      0,
      false,
      false
    );
    return { stencilZ: d * 0.5, stencilMaxY: h * 0.4, stencilSpanW: w };
  }

  // 4. Rail Corridor Wall (`rail_corridor_wall`)
  if (arch === 'rail_corridor_wall') {
    const capH = 0.24;
    const bodyH = Math.max(0.8, h - capH);
    const coreThick = Math.max(0.35, thick * 0.76);

    b.pushBox(
      POOL_PRECAST_STAINED,
      0,
      bodyH * 0.5,
      0,
      alongX ? w - 0.04 : coreThick,
      bodyH,
      alongX ? coreThick : d - 0.04,
      true
    );
    const ribCount = Math.max(3, Math.floor(spanLen / 3.5) + 1);
    const ribW = Math.min(0.32, thick * 0.26);
    for (let i = 0; i < ribCount; i++) {
      const t = (i / (ribCount - 1) - 0.5) * (spanLen - ribW);
      if (alongX) {
        b.pushBox(POOL_ALLOY, t, bodyH * 0.5, 0, ribW, bodyH, d, false, false);
      } else {
        b.pushBox(POOL_ALLOY, 0, bodyH * 0.5, t, w, bodyH, ribW, false, false);
      }
    }
    b.pushBox(POOL_DARK_STEEL, 0, bodyH + capH * 0.5, 0, w, capH, d, false, false);
    return { stencilZ: d * 0.5, stencilMaxY: h * 0.4, stencilSpanW: w };
  }

  // 5. Convoy Wreck Barrier & Jackknifed Hauler (`convoy_wreck_barrier`, `jackknifed_hauler`)
  if (arch === 'convoy_wreck_barrier' || arch === 'jackknifed_hauler' || arch.includes('convoy')) {
    // Grounded chassis & lower rusted steel barrier blocks
    const baseH = Math.min(1.6, h * 0.34);
    b.pushBox(POOL_DARK_STEEL, 0, baseH * 0.5, 0, w * 0.94, baseH, d * 0.92);
    // Stacked corrugated rusted freight container / trailer hulk
    const midH = Math.max(1.2, h * 0.44);
    const midW = alongX ? w * 0.72 : w * 0.84;
    const midD = alongX ? d * 0.84 : d * 0.72;
    const shift = alongX ? -w * 0.1 : -d * 0.1;
    b.pushBox(
      POOL_RUST_ALLOY,
      alongX ? shift : 0,
      baseH + midH * 0.5,
      alongX ? 0 : shift,
      midW,
      midH,
      midD
    );
    b.pushBox(
      POOL_HAZARD_CHEVRON,
      alongX ? shift : 0,
      baseH + midH * 0.25,
      alongX ? 0 : shift,
      midW + 0.04,
      0.34,
      midD + 0.04,
      false,
      false
    );
    // Slightly angled wrecked cab / upper container block (safely inset inside OBB!)
    const cabH = Math.max(0.9, h - baseH - midH * 0.4);
    const cabOff = alongX ? w * 0.26 : d * 0.26;
    const tilt = ((hVal & 1) === 0 ? 1 : -1) * 0.12;
    b.pushRotBox(
      POOL_CORRUGATED,
      alongX ? cabOff : 0,
      baseH + cabH * 0.5,
      alongX ? 0 : cabOff,
      alongX ? w * 0.32 : w * 0.72,
      cabH,
      alongX ? d * 0.72 : d * 0.32,
      0,
      tilt,
      0
    );
    // Exposed exhaust / axle pipes & flickering amber hazard marker
    b.pushCyl(
      POOL_PIPE,
      alongX ? cabOff : 0,
      baseH + cabH + 0.35,
      alongX ? 0 : cabOff,
      0.16,
      0.9,
      0,
      0,
      0,
      false,
      false
    );
    b.pushBox(POOL_ACCENT_AMBER, 0, baseH + midH + 0.1, 0, 0.36, 0.16, 0.36, false, false);
    return { stencilZ: d * 0.5, stencilMaxY: h * 0.4, stencilSpanW: w };
  }

  // 6. Collapse Rubble Wall & Rubble Pile (`collapse_rubble_wall`, `rubble_pile_edge`, `rail_wall_rubble`)
  if (arch === 'collapse_rubble_wall' || arch === 'rubble_pile_edge' || arch.includes('rubble') || arch.includes('collapse')) {
    // Layered fractured concrete slabs stacked in stepped, slightly angled tiers (strictly inside OBB!)
    const t1H = Math.max(1.2, h * 0.42);
    const t2H = Math.max(1.0, h * 0.34);
    const t3H = Math.max(0.8, h - t1H - t2H);

    // Base massing slab
    b.pushBox(POOL_BOARD_CONCRETE, 0, t1H * 0.5, 0, w * 0.94, t1H, d * 0.94, true);

    // Mid fractured concrete slabs with slight yaw/pitch angles
    const sign = (hVal & 1) === 0 ? 1 : -1;
    b.pushRotBox(
      POOL_PRECAST_STAINED,
      alongX ? -w * 0.18 : 0,
      t1H + t2H * 0.46,
      alongX ? 0 : -d * 0.18,
      alongX ? w * 0.52 : w * 0.78,
      t2H,
      alongX ? d * 0.78 : d * 0.52,
      0.06 * sign,
      0.09 * sign,
      -0.05 * sign,
      true
    );
    b.pushRotBox(
      POOL_CONCRETE,
      alongX ? w * 0.2 : 0,
      t1H + t2H * 0.42,
      alongX ? 0 : d * 0.2,
      alongX ? w * 0.46 : w * 0.74,
      t2H * 0.92,
      alongX ? d * 0.74 : d * 0.46,
      -0.05 * sign,
      -0.1 * sign,
      0.06 * sign,
      true
    );

    // Upper jagged debris cap
    b.pushRotBox(
      POOL_BOARD_CONCRETE,
      0,
      t1H + t2H + t3H * 0.42,
      0,
      w * 0.62,
      t3H,
      d * 0.64,
      0.08 * sign,
      0.12 * sign,
      0.04 * sign,
      true
    );

    // Exposed rebar / bent steel I-beams protruding upward within footprint
    for (let i = 0; i < 3; i++) {
      const rx = (i - 1) * (w * 0.22);
      const rz = (i === 1 ? 0.14 : -0.14) * d;
      b.pushRotBox(
        POOL_RUST_ALLOY,
        rx,
        t1H + t2H + t3H * 0.55,
        rz,
        0.18,
        Math.min(2.2, h * 0.3),
        0.18,
        0.18 * (i - 1),
        0.3 * i,
        0.22 * sign,
        false,
        false
      );
    }
    return { stencilZ: d * 0.5, stencilMaxY: h * 0.4, stencilSpanW: w };
  }

  // 7. Manifold Support Pier (`manifold_support_pier`)
  if (arch === 'manifold_support_pier' || arch.includes('pier')) {
    const footH = Math.min(2.0, h * 0.25);
    const capH = Math.min(0.9, h * 0.14);
    const colH = Math.max(1.5, h - footH - capH);

    // Heavy concrete footing grounded at y = 0
    b.pushBox(POOL_BOARD_CONCRETE, 0, footH * 0.5, 0, w - 0.08, footH, d - 0.08, true);
    b.pushBox(POOL_HAZARD_CHEVRON, 0, footH - 0.22, 0, w - 0.04, 0.24, d - 0.04, false, false);

    // Central steel pier column + corner flanges
    const colW = w * 0.64;
    const colD = d * 0.64;
    b.pushBox(POOL_DARK_STEEL, 0, footH + colH * 0.5, 0, colW, colH, colD);
    b.addCornerBeams(colW + 0.18, colD + 0.18, colH, 0.24, POOL_ALLOY, footH);

    // Steel X cross-bracing on pier faces
    const braceLen = Math.hypot(colW * 0.85, colH * 0.72);
    const braceAngle = Math.atan2(colW * 0.85, colH * 0.72);
    for (const s of [-1, 1]) {
      b.pushRotBox(POOL_ALLOY, 0, footH + colH * 0.5, colD * 0.5 + 0.04, 0.16, braceLen, 0.12, 0, 0, s * braceAngle, false, false);
      b.pushRotBox(POOL_ALLOY, 0, footH + colH * 0.5, -(colD * 0.5 + 0.04), 0.16, braceLen, 0.12, 0, 0, s * braceAngle, false, false);
    }

    // Top pipe saddle cap
    b.pushBox(POOL_ALLOY, 0, footH + colH + capH * 0.4, 0, w - 0.04, capH * 0.8, d - 0.04);
    b.pushCyl(POOL_PIPE, 0, h - 0.1, 0, Math.min(w, d) * 0.22, Math.max(w, d) * 0.86, 0, Math.PI * 0.5, 0, false, false);
    return { stencilZ: d * 0.5, stencilMaxY: footH * 0.5, stencilSpanW: w };
  }

  // Fallback generic ribbed brutalist perimeter wall (strictly within OBB)
  const capH = Math.min(0.3, h * 0.12);
  const bodyH = Math.max(0.5, h - capH);
  const coreThick = Math.max(0.4, thick * 0.82);
  b.pushBox(
    POOL_BOARD_CONCRETE,
    0,
    bodyH * 0.5,
    0,
    alongX ? w - 0.04 : coreThick,
    bodyH,
    alongX ? coreThick : d - 0.04,
    true
  );
  const ribCount = Math.max(2, Math.floor(spanLen / 5.5) + 1);
  const ribW = Math.min(0.55, Math.max(0.3, thick * 0.25));
  for (let i = 0; i < ribCount; i++) {
    const t = (i / (ribCount - 1) - 0.5) * (spanLen - ribW);
    if (alongX) {
      b.pushBox(POOL_ALLOY, t, bodyH * 0.5, 0, ribW, bodyH, d, false, false);
    } else {
      b.pushBox(POOL_ALLOY, 0, bodyH * 0.5, t, w, bodyH, ribW, false, false);
    }
  }
  b.pushBox(POOL_ROOF, 0, bodyH + capH * 0.5, 0, w, capH, d, false, false);
  return { stencilZ: d * 0.5, stencilMaxY: h * 0.4, stencilSpanW: w };
}
