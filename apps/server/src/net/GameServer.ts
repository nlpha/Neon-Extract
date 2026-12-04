import crypto from 'node:crypto';
import http from 'node:http';
import { decode, encode } from '@msgpack/msgpack';
import {
  LATE_JOIN_LOCK_SEC,
  PING_INTERVAL_MS,
  SIM_TICK_HZ,
  SIM_TICK_MS,
  validateMap,
  type ClientPacket,
  type EquippedLoadout,
  type InventoryItemInstance,
  type LoadoutSlotKey,
  type MapDefinition,
  type ServerJoinAckPacket,
  type ServerPacket,
  type ServerPingPacket,
} from '@neon-extract/shared';
import { WebSocket, WebSocketServer } from 'ws';
import { signGuestToken, verifyGuestToken } from '../api/AuthToken.js';
import { DbClientError, DbWorkerClient } from '../db/DbWorkerClient.js';
import { InstanceManager } from '../sim/InstanceManager.js';

const MAX_HTTP_BODY_BYTES = 64 * 1024;
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
const TICKET_TTL_MS = 60_000;

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

interface TicketInfo {
  mode: 'NEW_SPAWN' | 'RECONNECT';
  instanceId: string;
  playerId: string;
  guestId: string;
  callsign: string;
  loadout?: EquippedLoadout;
  backpack?: Array<InventoryItemInstance | null>;
  createdAt: number;
}

interface ConnectedClient {
  ws: WebSocket;
  playerId: string | null;
  guestId: string | null;
  instanceId: string | null;
  pendingPings: Map<number, number>;
}

export class GameServer {
  public readonly map: MapDefinition;
  public readonly instances: InstanceManager;
  public readonly db: DbWorkerClient;
  public readonly httpServer: http.Server;
  public readonly wss: WebSocketServer;

  private tickets = new Map<string, TicketInfo>();
  private deployingGuests = new Set<string>();
  private clientsByWs = new Map<WebSocket, ConnectedClient>();
  private clientsByPlayerId = new Map<string, ConnectedClient>();
  private clientsByGuestId = new Map<string, ConnectedClient>();

  private tickTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private nextPingId = 1;
  private port = 0;

  private constructor(map: MapDefinition, instances: InstanceManager, db: DbWorkerClient) {
    this.map = map;
    this.instances = instances;
    this.db = db;
    this.httpServer = http.createServer((req, res) => {
      void this.handleHttp(req, res);
    });
    this.wss = new WebSocketServer({
      server: this.httpServer,
      path: '/ws',
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    });
    this.wss.on('connection', (ws) => this.handleWsConnection(ws));
  }

  public static async create(map: MapDefinition, dbPath = ':memory:'): Promise<GameServer> {
    const validation = validateMap(map);
    if (!validation.valid) {
      throw new Error(`Map validation failed: ${validation.errors.join('; ')}`);
    }
    const db = new DbWorkerClient(dbPath);
    const instances = await InstanceManager.create(map);
    return new GameServer(map, instances, db);
  }

  public async listen(port = 3001): Promise<number> {
    await new Promise<void>((resolve) => {
      this.httpServer.listen(port, '0.0.0.0', () => {
        const addr = this.httpServer.address();
        this.port = typeof addr === 'object' && addr ? addr.port : port;
        resolve();
      });
    });

    this.startLoops();
    return this.port;
  }

  public async close(): Promise<void> {
    if (this.tickTimer) clearTimeout(this.tickTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.tickTimer = null;
    this.pingTimer = null;

    for (const client of this.clientsByWs.values()) {
      client.ws.terminate();
    }
    this.clientsByWs.clear();
    this.clientsByPlayerId.clear();
    this.clientsByGuestId.clear();

    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
    await new Promise<void>((resolve) => this.httpServer.close(() => resolve()));
    this.instances.dispose();
    await this.db.close();
  }

  private startLoops(): void {
    let nextTickAt = performance.now() + SIM_TICK_MS;
    const runTick = () => {
      const results = this.instances.stepAll();

      for (const step of results) {
        for (const [playerId, invSync] of step.inventorySyncs) {
          const client = this.clientsByPlayerId.get(playerId);
          if (client && client.ws.readyState === WebSocket.OPEN) {
            this.sendPacket(client.ws, invSync);
          }
        }

        for (const [playerId, contSync] of step.containerSyncs) {
          const client = this.clientsByPlayerId.get(playerId);
          if (client && client.ws.readyState === WebSocket.OPEN) {
            this.sendPacket(client.ws, contSync);
          }
        }

        for (const [playerId, snapshot] of step.snapshots) {
          const client = this.clientsByPlayerId.get(playerId);
          if (client && client.ws.readyState === WebSocket.OPEN) {
            this.sendPacket(client.ws, snapshot);
          }
        }

        for (const [playerId, events] of step.lifecycleEvents) {
          const client = this.clientsByPlayerId.get(playerId);
          if (client && client.ws.readyState === WebSocket.OPEN) {
            for (const ev of events) {
              this.sendPacket(client.ws, ev);
            }
          }
        }

        // Persist extractions to worker SQLite before sending EXTRACT_SUCCESS
        for (const ext of step.extractedPlayers) {
          const client = this.clientsByPlayerId.get(ext.playerId);
          void this.db
            .commitExtract(
              ext.guestId,
              ext.credits,
              ext.loadout,
              ext.backpack,
              ext.neuralCache
            )
            .then((res) => {
              if (client && client.ws.readyState === WebSocket.OPEN) {
                this.sendPacket(client.ws, {
                  type: 'RAID_EVENT',
                  event: 'EXTRACT_SUCCESS',
                  creditsExtracted: res.creditsExtracted,
                  itemsExtractedCount: res.itemsExtractedCount,
                  overflowCount: res.overflowCount,
                });
              }
            })
            .catch((err) => {
              console.error('[NEON EXTRACT] Failed commitExtract:', err);
            })
            .finally(() => {
              this.cleanupPlayerMapping(ext.playerId, ext.guestId);
            });
        }

        for (const died of step.diedPlayers) {
          void this.db.commitDeath(died.guestId, died.neuralCache).catch((err) => {
            console.error('[NEON EXTRACT] Failed commitDeath:', err);
          });
          this.cleanupPlayerMapping(died.playerId, died.guestId);
        }

        for (const despawnedId of step.despawnedPlayerIds) {
          const client = this.clientsByPlayerId.get(despawnedId);
          if (client) {
            this.cleanupPlayerMapping(despawnedId, client.guestId);
          }
        }
      }

      const now = performance.now();
      nextTickAt += SIM_TICK_MS;
      const delay = Math.max(0, nextTickAt - now);
      if (now - nextTickAt > SIM_TICK_MS * 3) {
        nextTickAt = now + SIM_TICK_MS;
      }
      this.tickTimer = setTimeout(runTick, delay);
    };
    this.tickTimer = setTimeout(runTick, SIM_TICK_MS);

    this.pingTimer = setInterval(() => {
      const now = Date.now();
      const pingId = this.nextPingId++;
      const pkt: ServerPingPacket = { type: 'PING', pingId, serverTime: now };
      const encoded = encode(pkt);

      for (const client of this.clientsByWs.values()) {
        if (client.playerId && client.ws.readyState === WebSocket.OPEN) {
          client.pendingPings.set(pingId, performance.now());
          if (client.pendingPings.size > 10) {
            const oldestKey = client.pendingPings.keys().next().value;
            if (oldestKey !== undefined) client.pendingPings.delete(oldestKey);
          }
          client.ws.send(encoded);
        }
      }

      // Expire unclaimed raid tickets and refund committed NEW_SPAWN gear
      const ticketCutoff = now - TICKET_TTL_MS;
      for (const [ticketId, ticket] of this.tickets) {
        if (ticket.createdAt >= ticketCutoff) continue;
        this.tickets.delete(ticketId);
        if (
          ticket.mode === 'NEW_SPAWN' &&
          ticket.loadout &&
          ticket.backpack &&
          !this.instances.findPlayerByGuestId(ticket.guestId)
        ) {
          void this.db
            .refundDeploy(ticket.guestId, ticket.loadout, ticket.backpack)
            .catch((err) => {
              console.error('[NEON EXTRACT] Failed refundDeploy on ticket expiry:', err);
            });
        }
      }
    }, PING_INTERVAL_MS);
  }

  private cleanupPlayerMapping(playerId: string, guestId: string | null): void {
    const client = this.clientsByPlayerId.get(playerId);
    if (client) {
      client.playerId = null;
      client.instanceId = null;
    }
    this.clientsByPlayerId.delete(playerId);
    if (guestId && this.clientsByGuestId.get(guestId)?.playerId === null) {
      this.clientsByGuestId.delete(guestId);
    }
  }

  private sendPacket(ws: WebSocket, packet: ServerPacket): void {
    ws.send(encode(packet));
  }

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

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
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
          instances: this.instances.getInstances().length,
          players: this.instances.getTotalPlayerCount(),
          drones: this.instances.getTotalDroneCount(),
          lastTickMs: Number(this.instances.lastTickMs.toFixed(3)),
          avgTickMs: Number(this.instances.avgTickMs.toFixed(3)),
          maxTickMs: Number(this.instances.maxTickMs.toFixed(3)),
        });
        return;
      }

      if (req.method === 'GET' && url === '/api/map') {
        this.sendJson(res, 200, this.map);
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
        const profile = await this.db.authGuest(guestId);
        const guestToken = signGuestToken(guestId);
        this.sendJson(res, 200, { guestToken, profile });
        return;
      }

      if (req.method === 'GET' && url === '/api/market') {
        const market = await this.db.getMarket();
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
        const profile = await this.db.getProfile(guestId);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/equip') {
        const body = await this.readJsonBody<{ instanceId: string; targetSlot: LoadoutSlotKey }>(
          req
        );
        const profile = await this.db.stashEquip(guestId, body.instanceId, body.targetSlot);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/unequip') {
        const body = await this.readJsonBody<{
          sourceSlot: LoadoutSlotKey;
          toBackpack?: { gridX: number; gridY: number; rotated: boolean };
        }>(req);
        const profile = await this.db.stashUnequip(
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
        const profile = await this.db.moveToBackpack(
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
        const profile = await this.db.moveBackpackItem(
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
        const profile = await this.db.moveToStash(
          guestId,
          body.instanceId ?? body.backpackSlot ?? -1,
          body.stashSlot
        );
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/sell') {
        const body = await this.readJsonBody<{ instanceId: string }>(req);
        const result = await this.db.stashSell(guestId, body.instanceId);
        this.sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/resolve-overflow') {
        const body = await this.readJsonBody<{
          instanceId: string;
          action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD';
        }>(req);
        const profile = await this.db.resolveOverflow(guestId, body.instanceId, body.action);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/stash/sell-valuables') {
        const result = await this.db.sellValuables(guestId);
        this.sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url === '/api/market/buy') {
        const body = await this.readJsonBody<{ offerId: string; quantity?: number }>(req);
        const profile = await this.db.marketBuy(guestId, body.offerId, body.quantity);
        this.sendJson(res, 200, profile);
        return;
      }

      if (req.method === 'POST' && url === '/api/deploy') {
        const body = await this.readJsonBody<{ callsign?: string }>(req);
        const callsign =
          typeof body.callsign === 'string' && body.callsign.trim()
            ? body.callsign.trim().slice(0, 20)
            : `Proxy-${crypto.randomInt(100, 999)}`;

        const host = req.headers.host ?? `localhost:${this.port}`;
        const proto = req.headers['x-forwarded-proto'] === 'https' ? 'wss' : 'ws';

        // Single-session enforcement: reattach if guest already has an active/lingering Proxy
        const existing = this.instances.findPlayerByGuestId(guestId);
        if (existing) {
          const priorClient = this.clientsByGuestId.get(guestId);
          if (priorClient && priorClient.ws.readyState === WebSocket.OPEN) {
            priorClient.playerId = null;
            priorClient.guestId = null;
            priorClient.ws.close(4002, 'Session superseded by new tab');
          }

          const raidTicket = crypto.randomUUID();
          this.tickets.set(raidTicket, {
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
          for (const [oldTicketId, existingTicket] of this.tickets) {
            if (existingTicket.guestId === guestId && existingTicket.mode === 'NEW_SPAWN') {
              const prevSim = this.instances.getById(existingTicket.instanceId);
              const targetInstance =
                prevSim && !prevSim.expired && prevSim.sectorTimeRemainingSec > LATE_JOIN_LOCK_SEC
                  ? prevSim
                  : await this.instances.getDeployableInstance();
              this.tickets.delete(oldTicketId);
              const raidTicket = crypto.randomUUID();
              this.tickets.set(raidTicket, {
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

          const prepared = await this.db.prepareDeploy(guestId);
          const targetInstance = await this.instances.getDeployableInstance();
          const raidTicket = crypto.randomUUID();
          const playerId = `proxy_${crypto.randomUUID().slice(0, 8)}`;

          this.tickets.set(raidTicket, {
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

  private handleWsConnection(ws: WebSocket): void {
    const client: ConnectedClient = {
      ws,
      playerId: null,
      guestId: null,
      instanceId: null,
      pendingPings: new Map(),
    };
    this.clientsByWs.set(ws, client);

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      let pkt: ClientPacket;
      try {
        const buf = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(data);
        const decoded = decode(buf);
        if (
          !decoded ||
          typeof decoded !== 'object' ||
          typeof (decoded as { type?: unknown }).type !== 'string'
        ) {
          return;
        }
        pkt = decoded as ClientPacket;
      } catch {
        return;
      }

      try {
        if (pkt.type === 'JOIN') {
          if (typeof pkt.raidTicket !== 'string') {
            ws.close(4001, 'Invalid raidTicket');
            return;
          }
          const ticket = this.tickets.get(pkt.raidTicket);
          if (!ticket) {
            ws.close(4001, 'Invalid raidTicket');
            return;
          }
          this.tickets.delete(pkt.raidTicket);

          const sim = this.instances.getById(ticket.instanceId);
          if (!sim) {
            ws.close(4003, 'Instance unavailable');
            return;
          }

          // Kick any existing WS mapped to this guestId
          const prior = this.clientsByGuestId.get(ticket.guestId);
          if (prior && prior.ws !== ws) {
            prior.playerId = null;
            prior.guestId = null;
            if (prior.ws.readyState === WebSocket.OPEN) {
              prior.ws.close(4002, 'Duplicate session');
            }
          }

          let session;
          if (ticket.mode === 'RECONNECT') {
            session = sim.resumePlayerSession(ticket.playerId);
          } else if (ticket.loadout && ticket.backpack) {
            session = sim.addPlayer(
              ticket.playerId,
              ticket.guestId,
              ticket.callsign,
              ticket.loadout,
              ticket.backpack
            );
          }

          if (!session) {
            ws.close(4004, 'Player session expired');
            return;
          }

          client.playerId = session.id;
          client.guestId = ticket.guestId;
          client.instanceId = sim.instanceId;
          this.clientsByPlayerId.set(session.id, client);
          this.clientsByGuestId.set(ticket.guestId, client);

          const ack: ServerJoinAckPacket = {
            type: 'JOIN_ACK',
            selfEntityId: session.id,
            instanceId: sim.instanceId,
            mapId: this.map.id,
            tickRateHz: SIM_TICK_HZ,
            serverTime: Date.now(),
          };
          this.sendPacket(ws, ack);
          this.sendPacket(ws, sim.getInventorySyncForPlayer(session));
          return;
        }

        if (!client.playerId || !client.instanceId) return;
        const sim = this.instances.getById(client.instanceId);
        if (!sim) return;

        if (pkt.type === 'PONG') {
          if (typeof pkt.pingId !== 'number') return;
          const sentAt = client.pendingPings.get(pkt.pingId);
          if (sentAt !== undefined) {
            client.pendingPings.delete(pkt.pingId);
            sim.updatePlayerRtt(client.playerId, performance.now() - sentAt);
          }
          return;
        }

        if (pkt.type === 'INPUT') {
          sim.enqueueInput(client.playerId, pkt);
          return;
        }

        if (pkt.type === 'ACTION') {
          if (typeof pkt.action !== 'string') return;
          sim.handleAction(client.playerId, pkt);
        }
      } catch (err) {
        console.error('[NEON EXTRACT] WS message error:', err);
      }
    });

    ws.on('close', () => {
      if (client.playerId && client.instanceId) {
        const sim = this.instances.getById(client.instanceId);
        sim?.startCombatLogLinger(client.playerId);
        if (this.clientsByPlayerId.get(client.playerId) === client) {
          this.clientsByPlayerId.delete(client.playerId);
        }
      }
      if (client.guestId && this.clientsByGuestId.get(client.guestId) === client) {
        this.clientsByGuestId.delete(client.guestId);
      }
      this.clientsByWs.delete(ws);
    });
  }
}
