import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { validateMap, type MapDefinition } from '@neon-extract/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAP_FILE_PATH = path.resolve(__dirname, '../../assets/maps/sector09_v1.json');

function readRequestBody(req: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

function devMapEditorPlugin(): Plugin {
  return {
    name: 'neon-extract-dev-map-editor',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/load-map', (_req, res) => {
        try {
          const raw = fs.readFileSync(MAP_FILE_PATH, 'utf-8');
          const map = JSON.parse(raw) as MapDefinition;
          const validation = validateMap(map);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ map, validation }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: (err as Error).message }));
        }
      });

      server.middlewares.use('/__dev/save-map', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method not allowed; use POST' }));
          return;
        }
        try {
          const rawBody = await readRequestBody(req);
          const parsed = JSON.parse(rawBody) as { map?: MapDefinition } | MapDefinition;
          const map = ('map' in parsed && parsed.map ? parsed.map : parsed) as MapDefinition;
          if (!map || !map.bounds || !Array.isArray(map.blocks) || !Array.isArray(map.zones)) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Invalid MapDefinition payload' }));
            return;
          }
          const validation = validateMap(map);
          fs.writeFileSync(MAP_FILE_PATH, `${JSON.stringify(map, null, 2)}\n`, 'utf-8');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, validation }));
        } catch (err) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: (err as Error).message }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [devMapEditorPlugin()],
  resolve: {
    alias: {
      '@neon-extract/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
    },
  },
});
