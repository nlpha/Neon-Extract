import fs from 'node:fs';
import path from 'node:path';
import {
  CORP_ACCENT_HEX,
  CORP_THEMES,
  MAP_ORIENTATIONS,
  generateOuterLayerMap,
  getBlockCorners2D,
  isBlockRotatedOffAxis,
  validateMap,
  type BorderKind,
  type CardinalSide,
  type CorpTheme,
  type MapDefinition,
  type MapOrientationDeg,
} from '../packages/shared/dist/index.js';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CORP_ACCENT: Record<CorpTheme, { fill: string; stroke: string; label: string }> = {
  KUROGANE: { fill: '#083344', stroke: CORP_ACCENT_HEX.KUROGANE, label: 'KUROGANE' },
  VANGUARD: { fill: '#431407', stroke: CORP_ACCENT_HEX.VANGUARD, label: 'VANGUARD' },
  AEGIS: { fill: '#422006', stroke: CORP_ACCENT_HEX.AEGIS, label: 'AEGIS' },
};

const BOUNDARY_STYLE: Record<BorderKind, { label: string; color: string }> = {
  CITY_WALL: { label: '▲ SEALED INNER-CITY NORTH WALL ▲', color: '#ff6b81' },
  RUBBLE_WALL: { label: '▓▓ COLLAPSED RUBBLE WALL ▓▓', color: '#fb923c' },
  TRUCK_WRECK_WALL: { label: '╬ CRASHED TRUCK WRECKAGE WALL ╬', color: '#facc15' },
  SECURITY_WALL: { label: '── SECURITY BORDER WALL ──', color: '#4ade80' },
};

function renderMapToSvg(
  map: MapDefinition,
  outputPath: string
): { valid: boolean; errors: string[]; validateMs: number } {
  const t0 = performance.now();
  const validation = validateMap(map);
  const validateMs = performance.now() - t0;

  const fullWalls = map.blocks.filter((b) => b.coverType === 'FULL_WALL');
  const midCovers = map.blocks.filter((b) => b.coverType === 'MID_COVER');
  const lowCovers = map.blocks.filter((b) => b.coverType === 'LOW_COVER');
  const decorBlocks = map.blocks.filter((b) => b.coverType === 'DECOR_ONLY');
  const rotatedOffAxis = map.blocks.filter((b) => isBlockRotatedOffAxis(b.rotationY));

  const spawns = map.zones.filter((z) => z.type === 'SPAWN_AIRLOCK');
  const extracts = map.zones.filter((z) => z.type === 'EXTRACTION_PAD');
  const vaults = map.zones.filter((z) => z.type === 'RD_VAULT');
  const layout = map.layout;

  const svgW = 1620;
  const svgH = 1240;
  const pad = 44;
  const mapBox = 1152;
  const maxDim = Math.max(map.bounds.width, map.bounds.depth);
  const scale = mapBox / maxDim;
  const mapCenterX = pad + mapBox * 0.5;
  const mapCenterY = pad + mapBox * 0.5;

  const tx = (wx: number): number => mapCenterX + wx * scale;
  const ty = (wz: number): number => mapCenterY + wz * scale;

  const hw = map.bounds.width * 0.5;
  const hd = map.bounds.depth * 0.5;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">`
  );
  parts.push(`<defs>
    <pattern id="bulkheadHazard" width="12" height="12" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="#3b0a14" />
      <line x1="0" y1="0" x2="0" y2="12" stroke="#ff2e4c" stroke-opacity="0.55" stroke-width="4" />
    </pattern>
    <pattern id="rubbleHatch" width="10" height="10" patternTransform="rotate(-35 0 0)" patternUnits="userSpaceOnUse">
      <rect width="10" height="10" fill="#29170b" />
      <line x1="0" y1="0" x2="0" y2="10" stroke="#fb923c" stroke-opacity="0.45" stroke-width="3" />
    </pattern>
    <clipPath id="mapClip">
      <rect x="${tx(-hw).toFixed(1)}" y="${ty(-hd).toFixed(1)}" width="${(map.bounds.width * scale).toFixed(1)}" height="${(map.bounds.depth * scale).toFixed(1)}" />
    </clipPath>
  </defs>`);
  parts.push(`<rect width="${svgW}" height="${svgH}" fill="#080c12" />`);

  const mx0 = tx(-hw);
  const my0 = ty(-hd);
  const mw = map.bounds.width * scale;
  const mh = map.bounds.depth * scale;
  parts.push(
    `<rect x="${mx0.toFixed(1)}" y="${my0.toFixed(1)}" width="${mw.toFixed(1)}" height="${mh.toFixed(1)}" fill="#0d131c" stroke="#334155" stroke-width="2" />`
  );

  const step = maxDim >= 400 ? 30 : 10;
  const majorEvery = maxDim >= 400 ? 90 : 50;
  for (let x = -hw; x <= hw; x += step) {
    const px = tx(x).toFixed(1);
    const major = x % majorEvery === 0;
    parts.push(
      `<line x1="${px}" y1="${my0.toFixed(1)}" x2="${px}" y2="${(my0 + mh).toFixed(1)}" stroke="${major ? '#203042' : '#121b27'}" stroke-width="${major ? 1.1 : 0.6}" />`
    );
    if (major) {
      parts.push(
        `<text x="${px}" y="${(my0 - 8).toFixed(1)}" fill="#64748b" font-family="Consolas,monospace" font-size="11" text-anchor="middle">${x}</text>`
      );
    }
  }
  for (let z = -hd; z <= hd; z += step) {
    const py = ty(z).toFixed(1);
    const major = z % majorEvery === 0;
    parts.push(
      `<line x1="${mx0.toFixed(1)}" y1="${py}" x2="${(mx0 + mw).toFixed(1)}" y2="${py}" stroke="${major ? '#203042' : '#121b27'}" stroke-width="${major ? 1.1 : 0.6}" />`
    );
    if (major) {
      parts.push(
        `<text x="${(mx0 - 8).toFixed(1)}" y="${(Number(py) + 4).toFixed(1)}" fill="#64748b" font-family="Consolas,monospace" font-size="11" text-anchor="end">${z}</text>`
      );
    }
  }

  parts.push(`<g clip-path="url(#mapClip)">`);

  if (layout) {
    // 0a. Local Road Network (Collectors, Local Car Streets & Sprawl Pedestrian Alleys)
    for (const road of layout.localRoads ?? []) {
      const x1 = tx(road.a.x).toFixed(1);
      const y1 = ty(road.a.z).toFixed(1);
      const x2 = tx(road.b.x).toFixed(1);
      const y2 = ty(road.b.z).toFixed(1);
      if (road.kind === 'COLLECTOR') {
        parts.push(
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1c2635" stroke-width="${((road.width + 2.4) * scale).toFixed(1)}" stroke-linecap="butt" />`
        );
        parts.push(
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#94a3b8" stroke-opacity="0.28" stroke-width="0.9" stroke-dasharray="5,6" />`
        );
      } else if (road.kind === 'LOCAL_STREET') {
        parts.push(
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#16202d" stroke-width="${((road.width + 1.2) * scale).toFixed(1)}" stroke-linecap="butt" />`
        );
      } else {
        parts.push(
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#64748b" stroke-opacity="0.4" stroke-width="${((road.width + 1.0) * scale).toFixed(1)}" stroke-linecap="butt" />`
        );
      }
    }

    // 0b. Wide City Boulevards (18-21m secondary avenues)
    for (const blvd of layout.boulevards ?? []) {
      const x1 = tx(blvd.a.x).toFixed(1);
      const y1 = ty(blvd.a.z).toFixed(1);
      const x2 = tx(blvd.b.x).toFixed(1);
      const y2 = ty(blvd.b.z).toFixed(1);
      parts.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#334155" stroke-width="${(blvd.width * scale + 1.8).toFixed(1)}" />`
      );
      parts.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#141c28" stroke-width="${(blvd.width * scale).toFixed(1)}" />`
      );
      parts.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#94a3b8" stroke-opacity="0.35" stroke-width="1.1" stroke-dasharray="8,8" />`
      );
    }

    // 1. Open At-Grade Highway & Freight Rail Arteries
    for (const art of layout.arteries) {
      const pts = art.points.map((p) => `${tx(p.x).toFixed(1)},${ty(p.z).toFixed(1)}`).join(' ');
      const strokeW = (art.width * scale).toFixed(1);
      if (art.kind === 'HIGHWAY') {
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="#475569" stroke-width="${(art.width * scale + 2.5).toFixed(1)}" stroke-linecap="butt" stroke-linejoin="round" />`
        );
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="#18202c" stroke-width="${strokeW}" stroke-linecap="butt" stroke-linejoin="round" />`
        );
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="#f59e0b" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="10,8" />`
        );
      } else {
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="#64748b" stroke-width="${(art.width * scale + 2.0).toFixed(1)}" stroke-linecap="butt" stroke-linejoin="round" />`
        );
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="#1e1b26" stroke-width="${strokeW}" stroke-linecap="butt" stroke-linejoin="round" />`
        );
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="#cbd5e1" stroke-opacity="0.55" stroke-width="2.0" stroke-dasharray="3,6" />`
        );
      }
    }

    // Evac Checkpoint floor zone
    if (layout.evacCheckpoint) {
      const cp = layout.evacCheckpoint;
      const corners = getBlockCorners2D({
        x: cp.x,
        z: cp.z,
        width: cp.length,
        depth: cp.width,
        rotationY: cp.rotationY,
      });
      const pts = corners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
      parts.push(
        `<polygon points="${pts}" fill="#facc15" fill-opacity="0.10" stroke="#facc15" stroke-width="1.5" stroke-dasharray="6,4" />`
      );
      parts.push(
        `<text x="${tx(cp.x).toFixed(1)}" y="${(ty(cp.z) - 10).toFixed(1)}" fill="#fde047" font-family="Consolas,monospace" font-size="8.5" font-weight="bold" text-anchor="middle">EVAC CHECKPOINT</text>`
      );
    }

    // 2. City Utilities (8 Industrial/Civic Set-Pieces)
    for (const u of layout.cityUtilities) {
      const cx = tx(u.x);
      const cy = ty(u.z);
      if (u.polygon && u.polygon.length >= 3) {
        const pts = u.polygon.map((p) => `${tx(p.x).toFixed(1)},${ty(p.z).toFixed(1)}`).join(' ');
        parts.push(
          `<polygon points="${pts}" fill="#0f172a" fill-opacity="0.62" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1.1" stroke-dasharray="6,4" />`
        );
      }

      if (u.kind === 'FAN_PIT' || u.kind === 'TURBINE_PIT') {
        const pr = u.pitRadius * scale;
        const accent = u.kind === 'FAN_PIT' ? '#fb923c' : '#38bdf8';
        parts.push(
          `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(pr + 6).toFixed(1)}" fill="none" stroke="${accent}" stroke-opacity="0.4" stroke-width="2" stroke-dasharray="5,3" />`
        );
        parts.push(
          `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${pr.toFixed(1)}" fill="#020617" stroke="${accent}" stroke-width="2.2" />`
        );
        const blades = u.bladeCount ?? 6;
        for (let b = 0; b < blades; b++) {
          const ang = (b * Math.PI * 2) / blades;
          parts.push(
            `<line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(cx + Math.cos(ang) * pr * 0.92).toFixed(1)}" y2="${(cy + Math.sin(ang) * pr * 0.92).toFixed(1)}" stroke="${accent}" stroke-opacity="0.65" stroke-width="${u.kind === 'FAN_PIT' ? '3.0' : '1.9'}" />`
          );
        }
        parts.push(
          `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${Math.max(4, pr * 0.22).toFixed(1)}" fill="#1e293b" stroke="${accent}" stroke-width="1.5" />`
        );
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy + pr + 15).toFixed(1)}" fill="${accent}" font-family="Consolas,monospace" font-size="9" font-weight="bold" text-anchor="middle">${u.kind === 'FAN_PIT' ? 'FAN PIT' : 'TURBINE PIT'} (${u.depthY}m)</text>`
        );
      } else if (u.kind === 'FURNACE_PIT') {
        const pr = u.pitRadius * scale;
        parts.push(
          `<rect x="${(cx - pr).toFixed(1)}" y="${(cy - pr * 0.78).toFixed(1)}" width="${(pr * 2).toFixed(1)}" height="${(pr * 1.56).toFixed(1)}" fill="#1a0505" stroke="#ef4444" stroke-width="2.2" />`
        );
        for (let g = -2; g <= 2; g++) {
          parts.push(
            `<line x1="${(cx - pr * 0.85).toFixed(1)}" y1="${(cy + g * pr * 0.28).toFixed(1)}" x2="${(cx + pr * 0.85).toFixed(1)}" y2="${(cy + g * pr * 0.28).toFixed(1)}" stroke="#f97316" stroke-opacity="0.55" stroke-width="1.5" />`
          );
        }
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy + pr + 13).toFixed(1)}" fill="#f87171" font-family="Consolas,monospace" font-size="9" font-weight="bold" text-anchor="middle">FURNACE PIT (${u.depthY}m)</text>`
        );
      } else if (u.kind === 'SINKHOLE_PIT') {
        const pr = u.pitRadius * scale;
        const jagged: string[] = [];
        for (let k = 0; k < 12; k++) {
          const ang = (k * Math.PI * 2) / 12;
          const rad = pr * (k % 2 === 0 ? 1.08 : 0.8);
          jagged.push(`${(cx + Math.cos(ang) * rad).toFixed(1)},${(cy + Math.sin(ang) * rad).toFixed(1)}`);
        }
        parts.push(`<polygon points="${jagged.join(' ')}" fill="#020617" stroke="#f43f5e" stroke-width="2" />`);
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy + pr + 14).toFixed(1)}" fill="#fda4af" font-family="Consolas,monospace" font-size="9" font-weight="bold" text-anchor="middle">SINKHOLE PIT (${u.depthY}m)</text>`
        );
      } else if (u.kind === 'WATER_BASIN') {
        const rr = u.radius * scale * 0.58;
        parts.push(
          `<rect x="${(cx - rr).toFixed(1)}" y="${(cy - rr * 0.7).toFixed(1)}" width="${(rr * 2).toFixed(1)}" height="${(rr * 1.4).toFixed(1)}" fill="#0c2a3a" stroke="#0ea5e9" stroke-width="1.6" stroke-dasharray="5,3" />`
        );
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy + 3).toFixed(1)}" fill="#7dd3fc" font-family="Consolas,monospace" font-size="9" font-weight="bold" text-anchor="middle">WATER BASIN</text>`
        );
      } else {
        // POWER_YARD / PIPE_STATION / CRANE_YARD
        const labelMap: Record<string, { txt: string; col: string }> = {
          POWER_YARD: { txt: 'POWER YARD', col: '#facc15' },
          PIPE_STATION: { txt: 'PIPE STATION', col: '#2dd4bf' },
          CRANE_YARD: { txt: 'CRANE YARD', col: '#fb923c' },
        };
        const st = labelMap[u.kind] ?? { txt: u.kind, col: '#cbd5e1' };
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy + u.radius * scale * 0.72).toFixed(1)}" fill="${st.col}" font-family="Consolas,monospace" font-size="9" font-weight="bold" text-anchor="middle">${st.txt}</text>`
        );
      }
    }

    // 2b. Open Civic Plazas
    for (const plaza of layout.plazas ?? []) {
      const pts = plaza.polygon.map((p) => `${tx(p.x).toFixed(1)},${ty(p.z).toFixed(1)}`).join(' ');
      parts.push(
        `<polygon points="${pts}" fill="#1e2f3d" fill-opacity="0.82" stroke="#38bdf8" stroke-opacity="0.72" stroke-width="1.6" stroke-dasharray="5,3" />`
      );
      parts.push(
        `<circle cx="${tx(plaza.x).toFixed(1)}" cy="${ty(plaza.z).toFixed(1)}" r="${(plaza.radius * 0.42 * scale).toFixed(1)}" fill="none" stroke="#7dd3fc" stroke-opacity="0.38" stroke-width="1.2" />`
      );
      parts.push(
        `<text x="${tx(plaza.x).toFixed(1)}" y="${(ty(plaza.z) + 3).toFixed(1)}" fill="#7dd3fc" font-family="Consolas,monospace" font-size="9.5" font-weight="bold" text-anchor="middle">CIVIC PLAZA</text>`
      );
    }

    // 3. City Blocks (COMPOUND & STREET)
    const corpStyle = CORP_ACCENT[layout.corpTheme];
    for (const cb of layout.cityBlocks) {
      const pts = cb.polygon.map((p) => `${tx(p.x).toFixed(1)},${ty(p.z).toFixed(1)}`).join(' ');
      const isComp = cb.archetype === 'COMPOUND';
      const isGiant = cb.compoundTier === 'GIANT';
      const isRareAegisLarge = layout.corpTheme === 'AEGIS' && cb.compoundTier === 'LARGE';
      const isRare = isGiant || isRareAegisLarge;
      const neighborhoodFill =
        cb.neighborhood === 'DOWNTOWN'
          ? '#1a273b'
          : cb.neighborhood === 'RESIDENTIAL'
            ? '#242230'
            : '#1e293b';
      const neighborhoodStroke =
        cb.neighborhood === 'DOWNTOWN'
          ? '#60a5fa'
          : cb.neighborhood === 'RESIDENTIAL'
            ? '#a78bfa'
            : '#64748b';
      const strokeCol = isRare ? '#f472b6' : isComp ? corpStyle.stroke : neighborhoodStroke;
      const fillCol = isRare ? '#3b0764' : isComp ? corpStyle.fill : neighborhoodFill;
      const streetTag =
        cb.neighborhood === 'DOWNTOWN'
          ? 'DOWNTOWN'
          : cb.neighborhood === 'RESIDENTIAL'
            ? 'RESIDENTIAL'
            : 'INDUSTRIAL';
      const compLabel = isGiant
        ? `${corpStyle.label} GIANT`
        : isRareAegisLarge
          ? `${corpStyle.label} RARE LARGE`
          : cb.compoundTier === 'STANDARD'
            ? `${corpStyle.label} COMPOUND`
            : `${corpStyle.label} LARGE`;
      parts.push(
        `<polygon points="${pts}" fill="${fillCol}" fill-opacity="${isComp ? '0.82' : '0.72'}" stroke="${strokeCol}" stroke-width="${isRare ? '3.4' : isComp ? '2.2' : '1.1'}" />`
      );
      parts.push(
        `<text x="${tx(cb.centroid.x).toFixed(1)}" y="${(ty(cb.centroid.z) + 3).toFixed(1)}" fill="${strokeCol}" font-family="Consolas,monospace" font-size="${isRare ? 12 : isComp ? 11 : 8.5}" font-weight="${isComp ? 'bold' : 'normal'}" text-anchor="middle">${esc(isComp ? compLabel : streetTag)}</text>`
      );
    }

    // 4. Clean At-Grade Intersections & Rail Crossings (subtle road markings, NO overpasses)
    for (const cr of layout.crossings) {
      const corners = getBlockCorners2D({
        x: cr.x,
        z: cr.z,
        width: cr.width,
        depth: cr.length,
        rotationY: cr.rotationY,
      });
      const pts = corners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
      const col = cr.kind === 'INTERSECTION' ? '#94a3b8' : '#38bdf8';
      parts.push(
        `<polygon points="${pts}" fill="${col}" fill-opacity="0.12" stroke="${col}" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="4,3" />`
      );
    }
  }

  // 5a. Enterable Hot-Spot 0F Floorplates & Room Subdivisions
  for (const eb of map.enterableBuildings ?? []) {
    const ebCorners = getBlockCorners2D({
      x: eb.x,
      z: eb.z,
      width: eb.width,
      depth: eb.depth,
      rotationY: eb.rotationY,
    });
    const ebPts = ebCorners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
    parts.push(
      `<polygon points="${ebPts}" fill="#064e3b" fill-opacity="0.42" stroke="#34d399" stroke-width="1.6" />`
    );
    const fl0 = eb.floors.find((f) => f.floor === 0);
    for (const rm of fl0?.rooms ?? []) {
      const rmCorners = getBlockCorners2D({
        x: rm.x,
        z: rm.z,
        width: rm.width,
        depth: rm.depth,
        rotationY: rm.rotationY,
      });
      const rmPts = rmCorners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
      const isCorr =
        rm.kind === 'CORRIDOR' ||
        rm.kind === 'LOBBY' ||
        rm.kind === 'ATRIUM' ||
        rm.kind === 'CORE_RING';
      parts.push(
        `<polygon points="${rmPts}" fill="${isCorr ? '#0f293a' : '#132030'}" fill-opacity="0.82" stroke="#1e3a5f" stroke-opacity="0.5" stroke-width="0.5" />`
      );
    }
  }

  // 5. Solid Colliders (0F Ground Walls, Highway Wrecks, Medians, Boxcars, Utility Piers/Transformers)
  for (const b of map.blocks) {
    if ((b.floor ?? 0) !== 0) continue;
    if (layout && b.meshId === 'pit_void_barrier') continue;
    const corners = getBlockCorners2D(b);
    const pts = corners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
    let fill = '#334155';
    let stroke = '#94a3b8';
    let fillOp = '0.92';

    if (b.meshId.startsWith('bulkhead')) {
      fill = 'url(#bulkheadHazard)';
      stroke = '#ff2e4c';
      fillOp = '1.0';
    } else if (b.meshId.startsWith('collapse') || b.meshId.startsWith('rubble')) {
      fill = 'url(#rubbleHatch)';
      stroke = '#fb923c';
      fillOp = '0.95';
    } else if (b.meshId.startsWith('convoy') || b.meshId.startsWith('jackknifed')) {
      fill = '#422006';
      stroke = '#facc15';
      fillOp = '0.95';
    } else if (b.meshId.startsWith('quarantine')) {
      fill = '#1e293b';
      stroke = '#22c55e';
      fillOp = '0.9';
    } else if (b.meshId.startsWith('compound_wall') && layout) {
      fill = CORP_ACCENT[layout.corpTheme].stroke;
      stroke = '#ffffff';
      fillOp = '0.95';
    } else if (b.meshId === 'highway_median_barrier') {
      fill = '#64748b';
      stroke = '#f59e0b';
      fillOp = '0.85';
    } else if (b.meshId === 'highway_convoy_wreck' || b.meshId === 'evac_scanner_booth') {
      fill = '#854d0e';
      stroke = '#facc15';
      fillOp = '0.9';
    } else if (b.meshId === 'derailed_freight_car') {
      fill = '#334155';
      stroke = '#cbd5e1';
      fillOp = '0.92';
    } else if (b.meshId === 'manifold_support_pier') {
      fill = '#0f766e';
      stroke = '#2dd4bf';
      fillOp = '0.95';
    } else if (b.meshId === 'substation_transformer') {
      fill = '#713f12';
      stroke = '#facc15';
      fillOp = '0.88';
    } else if (b.meshId.startsWith('enterable_core')) {
      fill = '#1e293b';
      stroke = '#f43f5e';
      fillOp = '0.98';
    } else if (b.meshId === 'enterable_wall') {
      fill = '#e2e8f0';
      stroke = '#0f172a';
      fillOp = '0.95';
    } else if (b.meshId === 'gantry_container_stack') {
      fill = '#7c2d12';
      stroke = '#fb923c';
      fillOp = '0.88';
    }
    parts.push(
      `<polygon points="${pts}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="1.0" />`
    );
  }

  // 5b. Interactive 0F Sliding Doors (Teal = Initially Open, Amber = Closed)
  for (const door of map.doors ?? []) {
    if (door.floor !== 0) continue;
    const dCorners = getBlockCorners2D({
      x: door.x,
      z: door.z,
      width: door.width,
      depth: Math.max(0.75, door.depth * 2),
      rotationY: door.rotationY,
    });
    const dPts = dCorners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
    const dCol = door.initiallyOpen ? '#2dd4bf' : '#f59e0b';
    parts.push(
      `<polygon points="${dPts}" fill="${dCol}" fill-opacity="0.95" stroke="#080c12" stroke-width="0.6" />`
    );
  }

  // 6. Overhead Industrial Pipe Runs (y > 4m elevated visual conduits drawn cleanly above ground layer)
  if (layout) {
    for (const pipe of layout.overheadPipes) {
      const pts = pipe.points.map((p) => `${tx(p.x).toFixed(1)},${ty(p.z).toFixed(1)}`).join(' ');
      const col =
        pipe.kind === 'STEAM_PIPE'
          ? '#2dd4bf'
          : pipe.kind === 'COOLANT_PIPE'
            ? '#38bdf8'
            : '#facc15';
      parts.push(
        `<polyline points="${pts}" fill="none" stroke="${col}" stroke-opacity="0.22" stroke-width="${(pipe.width * scale + 3).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      parts.push(
        `<polyline points="${pts}" fill="none" stroke="${col}" stroke-opacity="0.82" stroke-width="2.4" stroke-dasharray="9,4" stroke-linecap="round" stroke-linejoin="round" />`
      );
    }

    // 6b. Overhead Tower-to-Tower Skybridges (y > 4m; Cyan = Walkable High-Altitude Skybridge)
    for (const sb of layout.skybridges ?? []) {
      const corners = getBlockCorners2D({
        x: sb.x,
        z: sb.z,
        width: sb.length,
        depth: sb.width,
        rotationY: sb.rotationY,
      });
      const pts = corners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
      if (sb.walkable) {
        parts.push(
          `<polygon points="${pts}" fill="#22d3ee" fill-opacity="0.38" stroke="#22d3ee" stroke-opacity="0.98" stroke-width="1.8" />`
        );
      } else {
        parts.push(
          `<polygon points="${pts}" fill="#e2e8f0" fill-opacity="0.24" stroke="#f8fafc" stroke-opacity="0.85" stroke-width="1.3" stroke-dasharray="4,2" />`
        );
      }
    }

    // Compound Gates (green) & Blown-Out Breaches (amber-red diamond)
    for (const cb of layout.cityBlocks) {
      for (const g of cb.gates ?? []) {
        const gx = tx(g.x);
        const gy = ty(g.z);
        if (g.kind === 'BREACH') {
          parts.push(
            `<polygon points="${gx.toFixed(1)},${(gy - 6).toFixed(1)} ${(gx + 6).toFixed(1)},${gy.toFixed(1)} ${gx.toFixed(1)},${(gy + 6).toFixed(1)} ${(gx - 6).toFixed(1)},${gy.toFixed(1)}" fill="#fb923c" stroke="#ffffff" stroke-width="1.4" />`
          );
        } else {
          parts.push(
            `<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="5" fill="#22c55e" stroke="#080c12" stroke-width="1.5" />`
          );
        }
      }
    }

    // Objective Anchors
    for (const anc of layout.objectiveAnchors) {
      const ax = tx(anc.x);
      const ay = ty(anc.z);
      const ar = Math.max(8, anc.radius * scale);
      parts.push(
        `<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="${ar.toFixed(1)}" fill="#f43f5e" fill-opacity="0.16" stroke="#f43f5e" stroke-width="1.8" stroke-dasharray="4,2" />`
      );
      parts.push(
        `<polygon points="${ax.toFixed(1)},${(ay - 6).toFixed(1)} ${(ax + 6).toFixed(1)},${ay.toFixed(1)} ${ax.toFixed(1)},${(ay + 6).toFixed(1)} ${(ax - 6).toFixed(1)},${ay.toFixed(1)}" fill="#f43f5e" stroke="#ffffff" stroke-width="1.2" />`
      );
      parts.push(
        `<text x="${ax.toFixed(1)}" y="${(ay - ar - 4).toFixed(1)}" fill="#fda4af" font-family="Consolas,monospace" font-size="9.5" font-weight="bold" text-anchor="middle">${esc(anc.id.toUpperCase())}</text>`
      );
    }
  }

  // Zones
  for (const z of map.zones) {
    const zx = tx(z.x);
    const zy = ty(z.z);
    const zr = Math.max(6, z.radius * scale);
    const col =
      z.type === 'SPAWN_AIRLOCK' ? '#22c55e' : z.type === 'EXTRACTION_PAD' ? '#ff9633' : '#38bdf8';
    parts.push(
      `<circle cx="${zx.toFixed(1)}" cy="${zy.toFixed(1)}" r="${zr.toFixed(1)}" fill="${col}" fill-opacity="0.28" stroke="${col}" stroke-width="2" />`
    );
    parts.push(
      `<text x="${(zx + zr + 4).toFixed(1)}" y="${(zy + 3).toFixed(1)}" fill="${col}" font-family="Consolas,monospace" font-size="9.5" font-weight="bold">${esc(z.id)}</text>`
    );
  }

  parts.push(`</g>`);

  // Edge Labels
  if (layout) {
    const drawEdgeLabel = (side: CardinalSide) => {
      const style = BOUNDARY_STYLE[layout.boundaries[side]];
      if (side === 'N') {
        parts.push(
          `<text x="${(mx0 + mw * 0.5).toFixed(1)}" y="${(my0 + 18).toFixed(1)}" fill="${style.color}" font-family="Consolas,monospace" font-size="11.5" font-weight="bold" text-anchor="middle">${esc(style.label)}</text>`
        );
      } else if (side === 'S') {
        parts.push(
          `<text x="${(mx0 + mw * 0.5).toFixed(1)}" y="${(my0 + mh - 6).toFixed(1)}" fill="${style.color}" font-family="Consolas,monospace" font-size="11.5" font-weight="bold" text-anchor="middle">${esc(style.label)}</text>`
        );
      } else if (side === 'E') {
        parts.push(
          `<text x="${(mx0 + mw - 14).toFixed(1)}" y="${(my0 + mh * 0.5).toFixed(1)}" fill="${style.color}" font-family="Consolas,monospace" font-size="11.5" font-weight="bold" text-anchor="middle" transform="rotate(90 ${(mx0 + mw - 14).toFixed(1)} ${(my0 + mh * 0.5).toFixed(1)})">${esc(style.label)}</text>`
        );
      } else {
        parts.push(
          `<text x="${(mx0 + 16).toFixed(1)}" y="${(my0 + mh * 0.5).toFixed(1)}" fill="${style.color}" font-family="Consolas,monospace" font-size="11.5" font-weight="bold" text-anchor="middle" transform="rotate(-90 ${(mx0 + 16).toFixed(1)} ${(my0 + mh * 0.5).toFixed(1)})">${esc(style.label)}</text>`
        );
      }
    };
    drawEdgeLabel('N');
    drawEdgeLabel('S');
    drawEdgeLabel('E');
    drawEdgeLabel('W');
  }

  // Right Sidebar
  const sx = pad + mapBox + 28;
  parts.push(
    `<rect x="${sx}" y="${pad}" width="${svgW - sx - pad}" height="${mapBox}" fill="#0c121b" stroke="#243447" stroke-width="1.5" rx="6" />`
  );

  const lines: Array<{ text: string; color: string; size?: number; bold?: boolean }> = [];
  if (layout) {
    const streetCount = layout.cityBlocks.filter((b) => b.archetype === 'STREET').length;
    const compoundCount = layout.cityBlocks.filter((b) => b.archetype === 'COMPOUND').length;
    const gateCount = layout.cityBlocks.reduce(
      (acc, b) => acc + (b.gates?.filter((g) => g.kind === 'GATE').length ?? 0),
      0
    );
    const breachCount = layout.cityBlocks.reduce(
      (acc, b) => acc + (b.gates?.filter((g) => g.kind === 'BREACH').length ?? 0),
      0
    );
    const corpCol = CORP_ACCENT[layout.corpTheme].stroke;

    lines.push(
      { text: 'ORGANIC CITY QA', color: corpCol, size: 16, bold: true },
      { text: `Seed: ${layout.seed}`, color: '#e2e8f0', size: 13, bold: true },
      { text: `Corp Theme: ${layout.corpTheme}`, color: corpCol, size: 13, bold: true },
      { text: `Skeleton: ${layout.skeletonStyle}`, color: '#38bdf8', size: 12, bold: true },
      {
        text: `Bulkhead Wall: ${layout.bulkheadEdge ? `Edge ${layout.bulkheadEdge}` : 'NONE (Deep Outer Sector)'}`,
        color: layout.bulkheadEdge ? '#ff6b81' : '#fb923c',
        size: 12,
        bold: true,
      },
      { text: `Spawn View/HUD Yaw: ${layout.orientationDeg}°`, color: '#cbd5e1', size: 12 },
      { text: `Bounds: ${map.bounds.width}m x ${map.bounds.depth}m (Nav ${map.navGridCellSize}m)`, color: '#94a3b8', size: 12 },
      { text: '------------------------------------', color: '#1e293b', size: 12 },
      { text: `At-Grade Arteries: ${layout.arteries.map((a) => a.kind).join(' + ')}`, color: '#f59e0b', size: 12 },
      { text: `Civic Plazas: ${layout.plazas.length}`, color: '#7dd3fc', size: 12 },
      { text: `Overhead Pipes (y>4m): ${layout.overheadPipes.length}`, color: '#2dd4bf', size: 12 },
      {
        text: `Skybridges: ${layout.skybridges.length} (Walkable High-Floor: ${layout.skybridges.filter((s) => s.walkable).length})`,
        color: '#22d3ee',
        size: 12,
      },
      {
        text: `Enterable Hot Spots: ${map.enterableBuildings?.length ?? 0} (${(map.enterableBuildings ?? []).reduce((a, e) => a + e.floors.length, 0)} floors, ${map.transits?.length ?? 0} lifts/stairs, ${map.doors?.length ?? 0} doors)`,
        color: '#34d399',
        size: 12,
        bold: true,
      },
      { text: `City Blocks: ${layout.cityBlocks.length}`, color: '#e2e8f0', size: 12, bold: true },
      { text: `  COMPOUND: ${compoundCount} (${gateCount} gates, ${breachCount} breaches)`, color: corpCol, size: 12 },
      { text: `  STREET:   ${streetCount}`, color: '#94a3b8', size: 12 },
      { text: `City Utilities: ${layout.cityUtilities.length}`, color: '#fb923c', size: 12, bold: true },
      ...layout.cityUtilities.map((u) => ({
        text: `  • ${u.kind}${u.depthY < 0 ? ` (${u.depthY}m)` : ''}`,
        color: '#cbd5e1',
        size: 11,
      })),
      { text: `Objective Anchors: ${layout.objectiveAnchors.length}`, color: '#fda4af', size: 12 },
      { text: `Zones: ${map.zones.length} (S:${spawns.length} E:${extracts.length})`, color: '#4ade80', size: 12 },
      { text: '------------------------------------', color: '#1e293b', size: 12 },
      { text: 'LEGEND:', color: '#e2e8f0', size: 12, bold: true },
      { text: '  ■ Open Highway / Freight Rail (y=0)', color: '#f59e0b', size: 11 },
      { text: '  ■ Civic Plaza Square (y=0)', color: '#7dd3fc', size: 11 },
      { text: '  ┅ Overhead Industrial Pipes (y>4m)', color: '#2dd4bf', size: 11 },
      { text: '  ▭ Tower-to-Tower Skybridges (y>4m)', color: '#f8fafc', size: 11 },
      { text: `  ■ ${layout.corpTheme} COMPOUND (● Gate / ◆ Breach)`, color: corpCol, size: 11 },
      { text: '  ◎ City Utilities (Fans/Pits/Yards)', color: '#fb923c', size: 11 },
      { text: '  ◆ Reserved Objective Anchor', color: '#fda4af', size: 11 },
      { text: '------------------------------------', color: '#1e293b', size: 12 }
    );
  } else {
    lines.push(
      { text: 'SECTOR 09 // BLUEPRINT QA', color: '#ff9633', size: 16, bold: true },
      { text: `Map: ${map.id} (v${map.version})`, color: '#e2e8f0', size: 13 },
      { text: `Total Blocks: ${map.blocks.length} (W:${fullWalls.length} M:${midCovers.length} L:${lowCovers.length} D:${decorBlocks.length} OBB:${rotatedOffAxis.length})`, color: '#cbd5e1', size: 11 },
      { text: `Zones: ${map.zones.length} (S:${spawns.length} E:${extracts.length} V:${vaults.length})`, color: '#22c55e', size: 12 },
      { text: '------------------------------------', color: '#1e293b', size: 12 }
    );
  }

  lines.push(
    {
      text: `Validation: ${validation.valid ? 'PASS (0 errors)' : `FAIL (${validation.errors.length} error(s))`}`,
      color: validation.valid ? '#38bdf8' : '#ff2e4c',
      size: 13,
      bold: true,
    },
    { text: `Validator Time: ${validateMs.toFixed(1)} ms`, color: '#94a3b8', size: 11 }
  );

  for (const err of validation.errors.slice(0, 12)) {
    lines.push({ text: `• ${err.slice(0, 44)}`, color: '#ff8da1', size: 10 });
  }

  let ly = pad + 34;
  for (const ln of lines) {
    parts.push(
      `<text x="${sx + 18}" y="${ly}" fill="${ln.color}" font-family="Consolas,monospace" font-size="${ln.size ?? 12}" ${ln.bold ? 'font-weight="bold"' : ''}>${esc(ln.text)}</text>`
    );
    ly += (ln.size ?? 12) + 8;
  }

  parts.push('</svg>');

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, parts.join('\n'), 'utf-8');

  return { valid: validation.valid, errors: validation.errors, validateMs };
}

function parseFlag(args: string[], prefix: string): string | undefined {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

function main(): void {
  const args = process.argv.slice(2);

  if (args.includes('--batch')) {
    const outDir = path.resolve(process.cwd(), parseFlag(args, '--outDir=') ?? 'docs/preview/phase4a');
    const matrix: Array<{ seed: string; corp: CorpTheme; rot: MapOrientationDeg; hasBulkhead?: boolean }> = [
      { seed: 'sector-alpha', corp: 'KUROGANE', rot: 0, hasBulkhead: true },
      { seed: 'sector-bravo', corp: 'VANGUARD', rot: 90, hasBulkhead: false },
      { seed: 'sector-charlie', corp: 'AEGIS', rot: 180, hasBulkhead: false },
      { seed: 'sector-delta', corp: 'KUROGANE', rot: 270, hasBulkhead: true },
      { seed: 'sector-echo', corp: 'VANGUARD', rot: 0 },
      { seed: 'sector-foxtrot', corp: 'AEGIS', rot: 90 },
    ];

    let allPass = true;
    for (const item of matrix) {
      const map = generateOuterLayerMap({
        seed: item.seed,
        corpTheme: item.corp,
        orientationDeg: item.rot,
        ...(item.hasBulkhead !== undefined ? { hasBulkhead: item.hasBulkhead } : {}),
      });
      const outPath = path.join(outDir, `${item.seed}_${item.corp.toLowerCase()}_r${item.rot}.svg`);
      const res = renderMapToSvg(map, outPath);
      if (!res.valid) allPass = false;
      const layout = map.layout!;
      const compounds = layout.cityBlocks.filter((b) => b.archetype === 'COMPOUND').length;
      console.log(
        `[map:preview] ${path.basename(outPath)} | Style=${layout.skeletonStyle} BH=${layout.bulkheadEdge ?? 'NONE'} Plazas=${layout.plazas.length} Skybridges=${layout.skybridges.length} Compounds=${compounds} | ${res.valid ? 'PASS' : 'FAIL'} (${res.validateMs.toFixed(1)}ms)`
      );
      for (const err of res.errors) console.error(`  - ${err}`);
    }
    if (!allPass) process.exit(1);
    return;
  }

  const seedArg = parseFlag(args, '--seed=');
  if (seedArg !== undefined) {
    const corpRaw = (parseFlag(args, '--corp=') ?? 'KUROGANE').toUpperCase() as CorpTheme;
    const corpTheme: CorpTheme = CORP_THEMES.includes(corpRaw) ? corpRaw : 'KUROGANE';
    const rotRaw = Number(parseFlag(args, '--rot=') ?? '0') as MapOrientationDeg;
    const orientationDeg: MapOrientationDeg = MAP_ORIENTATIONS.includes(rotRaw) ? rotRaw : 0;
    const outRel =
      parseFlag(args, '--out=') ??
      `docs/preview/phase4a/${seedArg}_${corpTheme.toLowerCase()}_r${orientationDeg}.svg`;
    const outPath = path.resolve(process.cwd(), outRel);

    const map = generateOuterLayerMap({ seed: seedArg, corpTheme, orientationDeg });
    const res = renderMapToSvg(map, outPath);
    const layout = map.layout!;
    console.log(
      `[map:preview] Generated seed='${seedArg}' corp=${corpTheme} rot=${orientationDeg}° BH=${layout.bulkheadEdge ?? 'NONE'} Utilities=${layout.cityUtilities.length} Pipes=${layout.overheadPipes.length} -> ${outPath} | ${res.valid ? 'PASS' : 'FAIL'} (${res.validateMs.toFixed(1)}ms)`
    );
    if (!res.valid) {
      for (const err of res.errors) console.error(`  - ${err}`);
      process.exit(1);
    }
    return;
  }

  const inputRel = args[0];
  if (!inputRel) {
    const map = generateOuterLayerMap({ seed: 'alpha-1', corpTheme: 'KUROGANE', orientationDeg: 0 });
    const outputPath = path.resolve(process.cwd(), 'docs/preview/organic_alpha-1_kurogane_0.svg');
    const res = renderMapToSvg(map, outputPath);
    console.log(`[map:preview] Generated default seed='alpha-1' -> ${outputPath} | ${res.valid ? 'PASS' : 'FAIL'} (${res.validateMs.toFixed(1)}ms)`);
    return;
  }
  const outputRel = args[1] ?? 'docs/preview/map_blueprint.svg';
  const inputPath = path.resolve(process.cwd(), inputRel);
  const outputPath = path.resolve(process.cwd(), outputRel);

  const raw = fs.readFileSync(inputPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;
  const res = renderMapToSvg(map, outputPath);
  console.log(`[map:preview] Input: ${inputPath} -> ${outputPath} | ${res.valid ? 'PASS' : 'FAIL'} (${res.validateMs.toFixed(1)}ms)`);
}

main();
