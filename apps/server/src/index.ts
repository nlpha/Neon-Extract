import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MapDefinition } from '@neon-extract/shared';
import { GameServer } from './net/GameServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mapPath = path.resolve(__dirname, '../../../assets/maps/sector09_v1.json');
const defaultDbDir = path.resolve(__dirname, '../data');

async function main(): Promise<void> {
  const raw = fs.readFileSync(mapPath, 'utf-8');
  const map = JSON.parse(raw) as MapDefinition;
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
}

main().catch((err) => {
  console.error('[NEON EXTRACT] Fatal startup error:', err);
  process.exit(1);
});
