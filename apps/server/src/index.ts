import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CORP_THEMES,
  MAP_ORIENTATIONS,
  generateOuterLayerMap,
  type CorpTheme,
  type MapOrientationDeg,
} from '@neon-extract/shared';
import { GameServer } from './net/GameServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDbDir = path.resolve(__dirname, '../data');

function resolveStartupMapConfig(): {
  seed: string;
  corpTheme: CorpTheme;
  orientationDeg: MapOrientationDeg;
  hasBulkhead?: boolean;
} {
  const seed =
    process.env.MAP_SEED?.trim() || `sec-${crypto.randomBytes(3).toString('hex')}`;

  const envCorp = process.env.MAP_CORP?.trim().toUpperCase();
  const corpTheme: CorpTheme = CORP_THEMES.includes(envCorp as CorpTheme)
    ? (envCorp as CorpTheme)
    : CORP_THEMES[crypto.randomInt(CORP_THEMES.length)];

  const envRot = Number(process.env.MAP_ROT);
  const orientationDeg: MapOrientationDeg = MAP_ORIENTATIONS.includes(envRot as MapOrientationDeg)
    ? (envRot as MapOrientationDeg)
    : MAP_ORIENTATIONS[crypto.randomInt(MAP_ORIENTATIONS.length)];

  const envBulkhead = process.env.MAP_BULKHEAD?.trim().toLowerCase();
  const hasBulkhead =
    envBulkhead === 'true' || envBulkhead === '1'
      ? true
      : envBulkhead === 'false' || envBulkhead === '0'
        ? false
        : undefined;

  return { seed, corpTheme, orientationDeg, hasBulkhead };
}

async function main(): Promise<void> {
  const cfg = resolveStartupMapConfig();
  const map = generateOuterLayerMap(cfg);
  const dbPath = process.env.NEON_DB_PATH || path.join(defaultDbDir, 'neon-extract.sqlite');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const server = await GameServer.create(map, dbPath);
  const port = Number(process.env.PORT) || 3001;
  const boundPort = await server.listen(port);
  console.log(
    `[NEON EXTRACT] Server listening on http://localhost:${boundPort} (ws://localhost:${boundPort}/ws) DB=${dbPath}`
  );
  console.log(
    `[NEON EXTRACT] Map=${map.id} (${map.bounds.width}x${map.bounds.depth}m) seed=${cfg.seed} corp=${cfg.corpTheme} rot=${cfg.orientationDeg}deg bulkhead=${map.layout?.bulkheadEdge ?? 'NONE'} blocks=${map.blocks.length}`
  );

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    await server.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[NEON EXTRACT] Fatal startup error:', err);
  process.exit(1);
});
