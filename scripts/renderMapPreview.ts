import fs from 'node:fs';
import path from 'node:path';
import {
  getBlockCorners2D,
  isBlockRotatedOffAxis,
  validateMap,
  type MapDefinition,
} from '../packages/shared/dist/index.js';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function main(): void {
  const inputRel = process.argv[2] ?? 'assets/maps/sector09_v1.json';
  const outputRel = process.argv[3] ?? 'docs/preview/sector09_blueprint.svg';
  const inputPath = path.resolve(process.cwd(), inputRel);
  const outputPath = path.resolve(process.cwd(), outputRel);

  const raw = fs.readFileSync(inputPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;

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

  // SVG Layout: 1600 x 1240 (1180x1180 map viewport + sidebar)
  const svgW = 1600;
  const svgH = 1240;
  const pad = 40;
  const mapBox = 1160;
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
    <pattern id="padHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#ff9633" stroke-opacity="0.35" stroke-width="2" />
    </pattern>
  </defs>`);
  parts.push(`<rect width="${svgW}" height="${svgH}" fill="#080c12" />`);

  // Map outer rect
  const mx0 = tx(-hw);
  const my0 = ty(-hd);
  const mw = map.bounds.width * scale;
  const mh = map.bounds.depth * scale;
  parts.push(`<rect x="${mx0.toFixed(1)}" y="${my0.toFixed(1)}" width="${mw.toFixed(1)}" height="${mh.toFixed(1)}" fill="#0d131c" stroke="#ff9633" stroke-width="2" />`);

  // Grid lines (10m minor, 50m major)
  const step = 10;
  for (let x = -hw; x <= hw; x += step) {
    const px = tx(x).toFixed(1);
    const major = x % 50 === 0;
    parts.push(
      `<line x1="${px}" y1="${my0.toFixed(1)}" x2="${px}" y2="${(my0 + mh).toFixed(1)}" stroke="${major ? '#243447' : '#131d29'}" stroke-width="${major ? 1.2 : 0.7}" />`
    );
    if (major) {
      parts.push(
        `<text x="${px}" y="${(my0 - 8).toFixed(1)}" fill="#64748b" font-family="Consolas,monospace" font-size="11" text-anchor="middle">${x}</text>`
      );
    }
  }
  for (let z = -hd; z <= hd; z += step) {
    const py = ty(z).toFixed(1);
    const major = z % 50 === 0;
    parts.push(
      `<line x1="${mx0.toFixed(1)}" y1="${py}" x2="${(mx0 + mw).toFixed(1)}" y2="${py}" stroke="${major ? '#243447' : '#131d29'}" stroke-width="${major ? 1.2 : 0.7}" />`
    );
    if (major) {
      parts.push(
        `<text x="${(mx0 - 8).toFixed(1)}" y="${(Number(py) + 4).toFixed(1)}" fill="#64748b" font-family="Consolas,monospace" font-size="11" text-anchor="end">${z}</text>`
      );
    }
  }

  // Districts
  const tierColors = ['', '#94a3b8', '#38bdf8', '#ff9633', '#ff2e4c'];
  for (const d of map.districts ?? []) {
    const dx0 = tx(d.bounds.minX);
    const dy0 = ty(d.bounds.minZ);
    const dw = (d.bounds.maxX - d.bounds.minX) * scale;
    const dh = (d.bounds.maxZ - d.bounds.minZ) * scale;
    const col = tierColors[d.dangerTier] ?? '#94a3b8';
    parts.push(
      `<rect x="${dx0.toFixed(1)}" y="${dy0.toFixed(1)}" width="${dw.toFixed(1)}" height="${dh.toFixed(1)}" fill="${col}" fill-opacity="0.06" stroke="${col}" stroke-width="1.5" stroke-dasharray="6,4" />`
    );
    parts.push(
      `<text x="${(dx0 + 8).toFixed(1)}" y="${(dy0 + 18).toFixed(1)}" fill="${col}" font-family="Consolas,monospace" font-size="12" font-weight="bold">${esc(d.name)} [T${d.dangerTier}]</text>`
    );
  }

  // Reserved Mega Buildings
  for (const p of map.reservedMegaBuildings ?? []) {
    const px0 = tx(p.x - p.width * 0.5);
    const py0 = ty(p.z - p.depth * 0.5);
    const pw = p.width * scale;
    const pd = p.depth * scale;
    parts.push(
      `<rect x="${px0.toFixed(1)}" y="${py0.toFixed(1)}" width="${pw.toFixed(1)}" height="${pd.toFixed(1)}" fill="url(#padHatch)" stroke="#ff9633" stroke-width="2" />`
    );
    parts.push(
      `<text x="${tx(p.x).toFixed(1)}" y="${ty(p.z).toFixed(1)}" fill="#ffd1a1" font-family="Consolas,monospace" font-size="11" font-weight="bold" text-anchor="middle">${esc(p.buildingId)}</text>`
    );
    for (const side of p.entrySides) {
      let ax = p.x;
      let az = p.z;
      if (side === 'N') az = p.z - p.depth * 0.5;
      else if (side === 'S') az = p.z + p.depth * 0.5;
      else if (side === 'W') ax = p.x - p.width * 0.5;
      else if (side === 'E') ax = p.x + p.width * 0.5;
      parts.push(
        `<circle cx="${tx(ax).toFixed(1)}" cy="${ty(az).toFixed(1)}" r="4" fill="#ff9633" />`
      );
    }
  }

  // Blocks (OBB polygon rendering)
  for (const b of map.blocks) {
    const corners = getBlockCorners2D(b);
    const pts = corners.map((c) => `${tx(c.x).toFixed(1)},${ty(c.z).toFixed(1)}`).join(' ');
    let fill = '#334155';
    let stroke = '#94a3b8';
    let fillOp = '0.9';
    if (b.coverType === 'MID_COVER') {
      fill = '#0ea5e9';
      stroke = '#38bdf8';
      fillOp = '0.45';
    } else if (b.coverType === 'LOW_COVER') {
      fill = '#ea580c';
      stroke = '#ff9633';
      fillOp = '0.45';
    } else if (b.coverType === 'DECOR_ONLY') {
      fill = '#475569';
      stroke = '#64748b';
      fillOp = '0.3';
    }
    parts.push(
      `<polygon points="${pts}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="1.2" />`
    );
    if (b.coverType === 'FULL_WALL' && b.width * scale >= 36 && b.depth * scale >= 24) {
      parts.push(
        `<text x="${tx(b.x).toFixed(1)}" y="${(ty(b.z) + 3).toFixed(1)}" fill="#cbd5e1" font-family="Consolas,monospace" font-size="9" text-anchor="middle">${esc(b.id)}</text>`
      );
    } else if (b.coverType !== 'FULL_WALL') {
      const fx = b.x + Math.cos(b.rotationY) * (b.width * 0.4);
      const fz = b.z - Math.sin(b.rotationY) * (b.width * 0.4);
      parts.push(
        `<line x1="${tx(b.x).toFixed(1)}" y1="${ty(b.z).toFixed(1)}" x2="${tx(fx).toFixed(1)}" y2="${ty(fz).toFixed(1)}" stroke="#ffffff" stroke-width="1.2" />`
      );
    }
  }

  // Zones
  for (const z of map.zones) {
    const zx = tx(z.x);
    const zy = ty(z.z);
    const zr = z.radius * scale;
    const col =
      z.type === 'SPAWN_AIRLOCK'
        ? '#22c55e'
        : z.type === 'EXTRACTION_PAD'
          ? '#ff9633'
          : '#38bdf8';
    parts.push(
      `<circle cx="${zx.toFixed(1)}" cy="${zy.toFixed(1)}" r="${zr.toFixed(1)}" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="2" />`
    );
    parts.push(
      `<text x="${(zx + zr + 5).toFixed(1)}" y="${(zy + 4).toFixed(1)}" fill="${col}" font-family="Consolas,monospace" font-size="11" font-weight="bold">${esc(z.id)}</text>`
    );
  }

  // Loot Spawns
  for (const ls of map.lootSpawns) {
    const col = ls.tier === 3 ? '#ff2e4c' : ls.tier === 2 ? '#ff9633' : '#38bdf8';
    parts.push(
      `<circle cx="${tx(ls.x).toFixed(1)}" cy="${ty(ls.z).toFixed(1)}" r="${Math.max(3, 0.7 * scale).toFixed(1)}" fill="${col}" stroke="#080c12" stroke-width="1" />`
    );
  }

  // Red validation markers (if any error mentions a block/zone/loot id or coords)
  for (const err of validation.errors) {
    const mId = err.match(/'([^']+)'/);
    let ex: number | undefined;
    let ez: number | undefined;
    if (mId) {
      const blk = map.blocks.find((b) => b.id === mId[1]);
      const zn = map.zones.find((z) => z.id === mId[1]);
      const padItem = map.reservedMegaBuildings?.find((p) => p.buildingId === mId[1]);
      if (blk) {
        ex = blk.x;
        ez = blk.z;
      } else if (zn) {
        ex = zn.x;
        ez = zn.z;
      } else if (padItem) {
        ex = padItem.x;
        ez = padItem.z;
      }
    }
    if (ex !== undefined && ez !== undefined) {
      parts.push(
        `<circle cx="${tx(ex).toFixed(1)}" cy="${ty(ez).toFixed(1)}" r="16" fill="none" stroke="#ff2e4c" stroke-width="3" />`
      );
    }
  }

  // Right Sidebar Stats & Legend
  const sx = pad + mapBox + 28;
  parts.push(
    `<rect x="${sx}" y="${pad}" width="${svgW - sx - pad}" height="${mapBox}" fill="#0c121b" stroke="#243447" stroke-width="1.5" rx="6" />`
  );
  const lines: Array<{ text: string; color: string; size?: number; bold?: boolean }> = [
    { text: 'SECTOR 09 // BLUEPRINT QA', color: '#ff9633', size: 16, bold: true },
    { text: `Map: ${map.id} (v${map.version})`, color: '#e2e8f0', size: 13 },
    { text: `Bounds: ${map.bounds.width}m x ${map.bounds.depth}m`, color: '#94a3b8', size: 12 },
    { text: `Nav Cell: ${map.navGridCellSize}m`, color: '#94a3b8', size: 12 },
    { text: '--------------------------------', color: '#1e293b', size: 12 },
    { text: `Total Blocks: ${map.blocks.length}`, color: '#e2e8f0', size: 12 },
    { text: `  FULL_WALL:  ${fullWalls.length}`, color: '#cbd5e1', size: 12 },
    { text: `  MID_COVER:  ${midCovers.length}`, color: '#38bdf8', size: 12 },
    { text: `  LOW_COVER:  ${lowCovers.length}`, color: '#ff9633', size: 12 },
    { text: `  DECOR_ONLY: ${decorBlocks.length}`, color: '#94a3b8', size: 12 },
    { text: `  Rotated 45°/OBB: ${rotatedOffAxis.length}`, color: '#e2e8f0', size: 12 },
    { text: `Districts: ${map.districts?.length ?? 0}`, color: '#38bdf8', size: 12 },
    { text: `Reserved Pads: ${map.reservedMegaBuildings?.length ?? 0}`, color: '#ff9633', size: 12 },
    { text: `Zones: ${map.zones.length} (S:${spawns.length} E:${extracts.length} V:${vaults.length})`, color: '#22c55e', size: 12 },
    { text: `Loot Spawns: ${map.lootSpawns.length}`, color: '#e2e8f0', size: 12 },
    { text: '--------------------------------', color: '#1e293b', size: 12 },
    {
      text: `Validation: ${validation.valid ? 'PASS (0 errors)' : `FAIL (${validation.errors.length} error(s))`}`,
      color: validation.valid ? '#38bdf8' : '#ff2e4c',
      size: 13,
      bold: true,
    },
    { text: `Validator Time: ${validateMs.toFixed(1)} ms`, color: '#94a3b8', size: 11 },
  ];

  for (const err of validation.errors.slice(0, 12)) {
    lines.push({ text: `• ${err.slice(0, 44)}`, color: '#ff8da1', size: 10 });
  }

  let ly = pad + 34;
  for (const ln of lines) {
    parts.push(
      `<text x="${sx + 18}" y="${ly}" fill="${ln.color}" font-family="Consolas,monospace" font-size="${ln.size ?? 12}" ${ln.bold ? 'font-weight="bold"' : ''}>${esc(ln.text)}</text>`
    );
    ly += (ln.size ?? 12) + 9;
  }

  parts.push('</svg>');

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, parts.join('\n'), 'utf-8');

  console.log(`[map:preview] Input: ${inputPath}`);
  console.log(`[map:preview] Output: ${outputPath}`);
  console.log(
    `[map:preview] Bounds: ${map.bounds.width}m x ${map.bounds.depth}m | Blocks: ${map.blocks.length} (FULL_WALL=${fullWalls.length}, MID_COVER=${midCovers.length}, LOW_COVER=${lowCovers.length}, DECOR=${decorBlocks.length}, OffAxis=${rotatedOffAxis.length})`
  );
  console.log(
    `[map:preview] Zones: ${map.zones.length} (SPAWN=${spawns.length}, EXTRACT=${extracts.length}, VAULT=${vaults.length}) | Loot: ${map.lootSpawns.length} | Districts: ${map.districts?.length ?? 0} | ReservedPads: ${map.reservedMegaBuildings?.length ?? 0}`
  );
  console.log(
    `[map:preview] Validation: ${validation.valid ? 'PASS' : 'FAIL'} (${validation.errors.length} errors) in ${validateMs.toFixed(1)}ms`
  );
  if (!validation.valid) {
    for (const err of validation.errors) {
      console.error(`  - ${err}`);
    }
  }
}

main();
