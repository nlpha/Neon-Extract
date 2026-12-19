import crypto from 'node:crypto';
import type http from 'node:http';
import {
  CORP_THEMES,
  LATE_JOIN_LOCK_SEC,
  MAP_ORIENTATIONS,
  SKELETON_STYLES,
  generateOuterLayerMap,
  type CorpTheme,
  type EquippedLoadout,
  type InventoryItemInstance,
  type LoadoutSlotKey,
  type MapDefinition,
  type MapOrientationDeg,
  type SkeletonStyle,
} from '@neon-extract/shared';
import { signGuestToken, verifyGuestToken } from '../api/AuthToken.js';
import { DbClientError, type DbWorkerClient } from '../db/DbWorkerClient.js';
import type { InstanceManager } from '../sim/InstanceManager.js';

const MAX_HTTP_BODY_BYTES = 64 * 1024;

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export interface TicketInfo {
  mode: 'NEW_SPAWN' | 'RECONNECT';
  instanceId: string;
  playerId: string;
  guestId: string;
  callsign: string;
  loadout?: EquippedLoadout;
  backpack?: Array<InventoryItemInstance | null>;
  createdAt: number;
}

export interface HttpRouterContext {
  getMap: () => MapDefinition;
  replaceMap: (nextMap: MapDefinition) => Promise<void>;
  instances: InstanceManager;
  db: DbWorkerClient;
  tickets: Map<string, TicketInfo>;
  getPort: () => number;
  supersedeGuestConnection: (guestId: string) => void;
}

export class HttpRouter {
  private readonly deployingGuests = new Set<string>();

  constructor(private readonly ctx: HttpRouterContext) {}

  private async readJsonBody<T = Record<string, unknown>>(req: http.IncomingMessage): Promise<T> {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_HTTP_BODY_BYTES) {
        throw new HttpError(413, 'Request body too large');
      }
      chunks.push(buf);
    }
    const body = Buffer.concat(chunks).toString('utf-8');
    if (!body.trim()) return {} as T;
    try {
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new HttpError(400, 'Invalid JSON object body');
      }
      return parsed as T;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, 'Invalid JSON body');
    }
  }

  private sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  }

  private extractAuthGuestId(req: http.IncomingMessage): string | null {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) return null;
    const verified = verifyGuestToken(auth.slice(7).trim());
    return verified?.guestId ?? null;
  }

  public async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = (req.url ?? '/').split('?')[0];

    try {
      if (req.method === 'GET' && url === '/health') {
        this.sendJson(res, 200, {
          ok: true,
          instances: this.ctx.instances.getInstances().length,
          players: this.ctx.instances.getTotalPlayerCount(),
          drones: this.ctx.instances.getTotalDroneCount(),
          lastTickMs: Number(this.ctx.instances.lastTickMs.toFixed(3)),
          avgTickMs: Number(this.ctx.instances.avgTickMs.toFixed(3)),
          maxTickMs: Number(this.ctx.instances.maxTickMs.toFixed(3)),
        });
        return;
      }

      if (req.method === 'GET' && url === '/api/map') {
        this.sendJson(res, 200, this.ctx.getMap());
        return;
      }

      if (
        req.method === 'POST' &&
        url === '/api/dev/regenerate-map' &&
        process.env.NODE_ENV !== 'production'
      ) {
        if (this.ctx.instances.getTotalPlayerCount() > 0) {
          this.sendJson(res, 409, {
            error: 'Cannot regenerate map while players are actively in raid',
          });
          return;
        }
        const body = await this.readJsonBody<{
          seed?: string;
          corpTheme?: string;
          orientationDeg?: number;
          hasBulkhead?: boolean;
          skeletonStyle?: string;
          hasRail?: boolean;
          railCrossesHighway?: boolean;
        }>(req);
        const curLayout = this.ctx.getMap().layout;
        const seed =
          typeof body.seed === 'string' && body.seed.trim()
            ? body.seed.trim()
            : `sec-${crypto.randomBytes(3).toString('hex')}`;
        const rawCorp =
          typeof body.corpTheme === 'string' ? body.corpTheme.trim().toUpperCase() : undefined;
        const corpTheme: CorpTheme = CORP_THEMES.includes(rawCorp as CorpTheme)
          ? (rawCorp as CorpTheme)
          : (curLayout?.corpTheme ?? CORP_THEMES[crypto.randomInt(CORP_THEMES.length)]);
        const orientationDeg: MapOrientationDeg = MAP_ORIENTATIONS.includes(
          body.orientationDeg as MapOrientationDeg
        )
          ? (body.orientationDeg as MapOrientationDeg)
          : (curLayout?.orientationDeg ?? 0);
        const hasBulkhead =
          typeof body.hasBulkhead === 'boolean' ? body.hasBulkhead : undefined;
        const rawStyle =
          typeof body.skeletonStyle === 'string' ? body.skeletonStyle.trim().toUpperCase() : undefined;
        const normalizedStyle =
          rawStyle === 'CROSS_GRID'
            ? 'CROSS_ROAD'
            : rawStyle === 'T_JUNCTION'
              ? 'T_ROAD'
              : rawStyle;
        const skeletonStyle: SkeletonStyle | undefined = SKELETON_STYLES.includes(
          normalizedStyle as SkeletonStyle
        )
          ? (normalizedStyle as SkeletonStyle)
          : undefined;

        const hasRail = typeof body.hasRail === 'boolean' ? body.hasRail : undefined;
        const railCrossesHighway =
          typeof body.railCrossesHighway === 'boolean' ? body.railCrossesHighway : undefined;

        const nextMap = generateOuterLayerMap({
          seed,
          corpTheme,
          orientationDeg,
          hasBulkhead,
          skeletonStyle,
          hasRail,
          railCrossesHighway,
        });
        await this.ctx.replaceMap(nextMap);
        this.sendJson(res, 200, nextMap);
        return;
      }

      if (req.method === 'POST' && url === '/api/auth/guest') {
        const body = await this.readJsonBody<{ guestToken?: string }>(req);
        let guestId: string | null = null;
        if (typeof body.guestToken === 'string') {
          guestId = verifyGuestToken(body.guestToken)?.guestId ?? null;
        }
        if (!guestId) {
          guestId = `guest_${crypto.randomUUID()}`;
        }
        const profile = await this.ctx.db.authGuest(guestId);
        const guestToken = signGuestToken(guestId);
        this.sendJson(res, 200, { guestToken, profile });
        return;
      }

      if (req.method === 'GET' && url === '/api/market') {
        const market = await this.ctx.db.getMarket();
        this.sendJson(res, 200, market);
        return;
      }

      // Authenticated endpoints below
      const guestId = this.extractAuthGuestId(req);
      if (!guestId) {
        this.sendJson(res, 401, { error: 'Unauthorized: missing or invalid Guest JWT' });
        return;
      }

      if (req.method === 'GET' && url === '/api/profile') {
        const profile = await this.ctx.db.getProfile(guestId);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/equip') {
        const body = await this.readJsonBody<{ instanceId: string; targetSlot: LoadoutSlotKey }>(
          req
        );
        const profile = await this.ctx.db.stashEquip(guestId, body.instanceId, body.targetSlot);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/unequip') {
        const body = await this.readJsonBody<{
          sourceSlot: LoadoutSlotKey;
          toBackpack?: { gridX: number; gridY: number; rotated: boolean };
        }>(req);
        const profile = await this.ctx.db.stashUnequip(
          guestId,
          body.sourceSlot,
          body.toBackpack
        );
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/move-to-backpack') {
        const body = await this.readJsonBody<{
          stashSlot: number;
          gridX?: number;
          gridY?: number;
          rotated?: boolean;
        }>(req);
        const profile = await this.ctx.db.moveToBackpack(
          guestId,
          body.stashSlot,
          body.gridX,
          body.gridY,
          body.rotated
        );
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/move-backpack-item') {
        const body = await this.readJsonBody<{
          instanceId: string;
          gridX: number;
          gridY: number;
          rotated: boolean;
        }>(req);
        const profile = await this.ctx.db.moveBackpackItem(
          guestId,
          body.instanceId,
          body.gridX,
          body.gridY,
          body.rotated
        );
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/move-to-stash') {
        const body = await this.readJsonBody<{
          backpackSlot?: number;
          instanceId?: string;
          stashSlot?: number;
        }>(req);
        const profile = await this.ctx.db.moveToStash(
          guestId,
          body.instanceId ?? body.backpackSlot ?? -1,
          body.stashSlot
        );
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/sell') {
        const body = await this.readJsonBody<{ instanceId: string }>(req);
        const result = await this.ctx.db.stashSell(guestId, body.instanceId);
        this.sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/resolve-overflow') {
        const body = await this.readJsonBody<{
          instanceId: string;
          action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD';
        }>(req);
        const profile = await this.ctx.db.resolveOverflow(guestId, body.instanceId, body.action);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/sell-valuables') {
        const result = await this.ctx.db.sellValuables(guestId);
        this.sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url === '/api/market/buy') {
        const body = await this.readJsonBody<{ offerId: string; quantity?: number }>(req);
        const profile = await this.ctx.db.marketBuy(guestId, body.offerId, body.quantity);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/deploy') {
        const body = await this.readJsonBody<{ callsign?: string }>(req);
        const callsign =
          typeof body.callsign === 'string' && body.callsign.trim()
            ? body.callsign.trim().slice(0, 20)
            : `Proxy-${crypto.randomInt(100, 999)}`;

        const host = req.headers.host ?? `localhost:${this.ctx.getPort()}`;
        const proto = req.headers['x-forwarded-proto'] === 'https' ? 'wss' : 'ws';

        // Single-session enforcement: reattach if guest already has an active/lingering Proxy
        const existing = this.ctx.instances.findPlayerByGuestId(guestId);
        if (existing) {
          this.ctx.supersedeGuestConnection(guestId);

          const raidTicket = crypto.randomUUID();
          this.ctx.tickets.set(raidTicket, {
            mode: 'RECONNECT',
            instanceId: existing.instance.instanceId,
            playerId: existing.player.id,
            guestId,
            callsign,
            createdAt: Date.now(),
          });

          this.sendJson(res, 200, {
            wsUrl: `${proto}://${host}/ws`,
            raidTicket,
            instanceId: existing.instance.instanceId,
          });
          return;
        }

        if (this.deployingGuests.has(guestId)) {
          this.sendJson(res, 409, { error: 'Deploy already in progress', code: 'DEPLOY_IN_FLIGHT' });
          return;
        }
        this.deployingGuests.add(guestId);
        try {
          // Reuse any unclaimed NEW_SPAWN ticket so double-deploy never forfeits committed gear
          for (const [oldTicketId, existingTicket] of this.ctx.tickets) {
            if (existingTicket.guestId === guestId && existingTicket.mode === 'NEW_SPAWN') {
              const prevSim = this.ctx.instances.getById(existingTicket.instanceId);
              const targetInstance =
                prevSim && !prevSim.expired && prevSim.sectorTimeRemainingSec > LATE_JOIN_LOCK_SEC
                  ? prevSim
                  : await this.ctx.instances.getDeployableInstance();
              this.ctx.tickets.delete(oldTicketId);
              const raidTicket = crypto.randomUUID();
              this.ctx.tickets.set(raidTicket, {
                ...existingTicket,
                instanceId: targetInstance.instanceId,
                callsign,
                createdAt: Date.now(),
              });
              this.sendJson(res, 200, {
                wsUrl: `${proto}://${host}/ws`,
                raidTicket,
                instanceId: targetInstance.instanceId,
              });
              return;
            }
          }

          const prepared = await this.ctx.db.prepareDeploy(guestId);
          const targetInstance = await this.ctx.instances.getDeployableInstance();
          const raidTicket = crypto.randomUUID();
          const playerId = `proxy_${crypto.randomUUID().slice(0, 8)}`;

          this.ctx.tickets.set(raidTicket, {
            mode: 'NEW_SPAWN',
            instanceId: targetInstance.instanceId,
            playerId,
            guestId,
            callsign,
            loadout: prepared.loadout,
            backpack: prepared.backpack,
            createdAt: Date.now(),
          });

          this.sendJson(res, 200, {
            wsUrl: `${proto}://${host}/ws`,
            raidTicket,
            instanceId: targetInstance.instanceId,
          });
          return;
        } finally {
          this.deployingGuests.delete(guestId);
        }
      }

      this.sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof DbClientError) {
        this.sendJson(res, err.status, { error: err.message, code: err.code });
      } else if (err instanceof HttpError) {
        this.sendJson(res, err.status, { error: err.message });
      } else {
        this.sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Internal server error',
        });
      }
    }
  }
}
