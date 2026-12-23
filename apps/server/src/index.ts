import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateOuterLayerMap } from '@neon-extract/shared';
import { GameServer } from './net/GameServer.js';
import { parseMapConfig } from './net/HttpRouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDbDir = path.resolve(__dirname, '../data');

async function main(): Promise<void> {
  const cfg = parseMapConfig({
    seed: process.env.MAP_SEED,
    corpTheme: process.env.MAP_CORP,
    orientationDeg: process.env.MAP_ROT,
    hasBulkhead: process.env.MAP_BULKHEAD,
  });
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
