import { decode, encode } from '@msgpack/msgpack';
import {
  CLIENT_INTERP_BUFFER_MS,
  SIM_TICK_MS,
  normalizeAngle,
  type ClientActionPacket,
  type ClientInputPacket,
  type ClientPacket,
  type ContainerSyncPacket,
  type EntitySnapshot,
  type InventorySyncPacket,
  type RaidLifecyclePacket,
  type ServerJoinAckPacket,
  type ServerPacket,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';

export interface LatchedInputState {
  firingHeld: boolean;
  firingLatched: boolean;
  reloadingLatched: boolean;
  useOSLatched: boolean;
  useLegsLatched: boolean;
  cancelLatched: boolean;
  activeWeaponSlot: 0 | 1;
}

export class NetClient {
  private ws: WebSocket | null = null;
  private seq = 0;

  public selfEntityId: string | null = null;
  public latestSnapshot: ServerSnapshotPacket | null = null;
  public rttMs = 0;

  private snapshotBuffer: Array<{ receivedPerfMs: number; snapshot: ServerSnapshotPacket }> = [];
  private readonly interpMapA = new Map<string, EntitySnapshot>();
  private serverTimeOffsetMs = 0;
  private pendingJoinResolve: (() => void) | null = null;
  private pendingJoinReject: ((err: Error) => void) | null = null;

  public onJoinAck?: (ack: ServerJoinAckPacket) => void;
  public onSnapshot?: (snap: ServerSnapshotPacket) => void;
  public onInventorySync?: (inv: InventorySyncPacket) => void;
  public onContainerSync?: (cont: ContainerSyncPacket) => void;
  public onRaidEvent?: (ev: RaidLifecyclePacket) => void;
  public onDisconnect?: () => void;

  public readonly latched: LatchedInputState = {
    firingHeld: false,
    firingLatched: false,
    reloadingLatched: false,
    useOSLatched: false,
    useLegsLatched: false,
    cancelLatched: false,
    activeWeaponSlot: 0,
  };

  public async connectWithTicket(raidTicket: string, fallbackWsUrl?: string): Promise<void> {
    this.close();
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${location.host}/ws`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl || fallbackWsUrl || '');
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      let settled = false;
      this.pendingJoinResolve = () => {
        if (settled) return;
        settled = true;
        this.pendingJoinResolve = null;
        this.pendingJoinReject = null;
        resolve();
      };
      this.pendingJoinReject = (err: Error) => {
        if (settled) return;
        settled = true;
        this.pendingJoinResolve = null;
        this.pendingJoinReject = null;
        reject(err);
      };

      ws.onopen = () => {
        this.send({ type: 'JOIN', raidTicket });
      };

      ws.onerror = () => {
        this.pendingJoinReject?.(new Error('WebSocket connection failed'));
      };

      ws.onmessage = (msg) => {
        const pkt = decode(new Uint8Array(msg.data as ArrayBuffer)) as ServerPacket;
        this.handleServerPacket(pkt);
      };

      ws.onclose = (ev) => {
        this.selfEntityId = null;
        if (!settled) {
          this.pendingJoinReject?.(
            new Error(ev.reason || `Raid join rejected (code ${ev.code})`)
          );
          return;
        }
        this.onDisconnect?.();
      };
    });
  }

  public close(): void {
    if (this.pendingJoinReject) {
      this.pendingJoinReject(new Error('Connection closed'));
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    this.selfEntityId = null;
    this.latestSnapshot = null;
    this.snapshotBuffer = [];
    this.interpMapA.clear();
    this.seq = 0;
    this.latched.firingHeld = false;
    this.latched.firingLatched = false;
    this.latched.reloadingLatched = false;
    this.latched.useOSLatched = false;
    this.latched.useLegsLatched = false;
    this.latched.cancelLatched = false;
    this.latched.activeWeaponSlot = 0;
  }

  private send(packet: ClientPacket): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(encode(packet));
    }
  }

  private handleServerPacket(pkt: ServerPacket): void {
    if (pkt.type === 'JOIN_ACK') {
      this.selfEntityId = pkt.selfEntityId;
      this.serverTimeOffsetMs = pkt.serverTime - performance.now();
      this.pendingJoinResolve?.();
      this.onJoinAck?.(pkt);
      return;
    }

    if (pkt.type === 'PING') {
      this.send({ type: 'PONG', pingId: pkt.pingId });
      this.serverTimeOffsetMs = pkt.serverTime - performance.now();
      return;
    }

    if (pkt.type === 'SNAPSHOT') {
      this.latestSnapshot = pkt;
      this.snapshotBuffer.push({ receivedPerfMs: performance.now(), snapshot: pkt });
      if (this.snapshotBuffer.length > 25) {
        this.snapshotBuffer.shift();
      }
      this.onSnapshot?.(pkt);
      return;
    }

    if (pkt.type === 'INVENTORY_SYNC') {
      this.onInventorySync?.(pkt);
      return;
    }

    if (pkt.type === 'CONTAINER_SYNC') {
      this.onContainerSync?.(pkt);
      return;
    }

    if (pkt.type === 'RAID_EVENT') {
      this.onRaidEvent?.(pkt);
    }
  }

  public sendInput(moveX: number, moveZ: number, aimYaw: number): number {
    this.seq++;
    const renderedTick = this.getRenderedTick();
    const pkt: ClientInputPacket = {
      type: 'INPUT',
      seq: this.seq,
      renderedSnapshotTick: renderedTick,
      moveX,
      moveZ,
      aimYaw,
      firing: this.latched.firingHeld || this.latched.firingLatched,
      reloading: this.latched.reloadingLatched,
      useOS: this.latched.useOSLatched,
      useLegs: this.latched.useLegsLatched,
      cancelChannel: this.latched.cancelLatched,
      activeWeaponSlot: this.latched.activeWeaponSlot,
    };

    this.latched.firingLatched = false;
    this.latched.reloadingLatched = false;
    this.latched.useOSLatched = false;
    this.latched.useLegsLatched = false;
    this.latched.cancelLatched = false;

    this.send(pkt);
    return this.seq;
  }

  public sendAction(pkt: ClientActionPacket): void {
    this.send(pkt);
  }

  public getRenderedTick(): number {
    const len = this.snapshotBuffer.length;
    if (len === 0) return 0;
    if (len === 1) return this.snapshotBuffer[0].snapshot.tick;

    const renderTime = performance.now() - CLIENT_INTERP_BUFFER_MS;
    const first = this.snapshotBuffer[0];
    const last = this.snapshotBuffer[len - 1];
    if (renderTime <= first.receivedPerfMs) return first.snapshot.tick;
    if (renderTime >= last.receivedPerfMs) {
      const extraTicks = Math.min(2, (renderTime - last.receivedPerfMs) / SIM_TICK_MS);
      return last.snapshot.tick + extraTicks;
    }

    for (let i = 0; i < len - 1; i++) {
      const a = this.snapshotBuffer[i];
      const b = this.snapshotBuffer[i + 1];
      if (a.receivedPerfMs <= renderTime && b.receivedPerfMs >= renderTime) {
        const span = Math.max(1, b.receivedPerfMs - a.receivedPerfMs);
        const t = Math.max(0, Math.min(1, (renderTime - a.receivedPerfMs) / span));
        return a.snapshot.tick + (b.snapshot.tick - a.snapshot.tick) * t;
      }
    }
    return last.snapshot.tick;
  }

  public getInterpolatedEntities(): { entities: EntitySnapshot[]; renderedTick: number } {
    const len = this.snapshotBuffer.length;
    if (len === 0) return { entities: [], renderedTick: 0 };
    if (len === 1) {
      return {
        entities: this.snapshotBuffer[0].snapshot.visibleEntities,
        renderedTick: this.snapshotBuffer[0].snapshot.tick,
      };
    }

    const renderTime = performance.now() - CLIENT_INTERP_BUFFER_MS;
    let a = this.snapshotBuffer[0];
    let b = this.snapshotBuffer[len - 1];

    if (renderTime <= a.receivedPerfMs) {
      return { entities: a.snapshot.visibleEntities, renderedTick: a.snapshot.tick };
    }
    if (renderTime >= b.receivedPerfMs) {
      const extraTicks = Math.min(2, (renderTime - b.receivedPerfMs) / SIM_TICK_MS);
      return {
        entities: b.snapshot.visibleEntities,
        renderedTick: b.snapshot.tick + extraTicks,
      };
    }

    for (let i = 0; i < len - 1; i++) {
      if (
        this.snapshotBuffer[i].receivedPerfMs <= renderTime &&
        this.snapshotBuffer[i + 1].receivedPerfMs >= renderTime
      ) {
        a = this.snapshotBuffer[i];
        b = this.snapshotBuffer[i + 1];
        break;
      }
    }

    const span = Math.max(1, b.receivedPerfMs - a.receivedPerfMs);
    const t = Math.max(0, Math.min(1, (renderTime - a.receivedPerfMs) / span));
    const renderedTick = a.snapshot.tick + (b.snapshot.tick - a.snapshot.tick) * t;

    this.interpMapA.clear();
    for (const e of a.snapshot.visibleEntities) {
      this.interpMapA.set(e.id, e);
    }

    const out: EntitySnapshot[] = [];
    for (const eb of b.snapshot.visibleEntities) {
      const ea = this.interpMapA.get(eb.id);
      if (!ea || eb.kind === 'LOOT' || eb.kind === 'LOOT_CONTAINER') {
        out.push(eb);
      } else {
        const dyaw = normalizeAngle(eb.yaw - ea.yaw);
        out.push({
          ...eb,
          x: ea.x + (eb.x - ea.x) * t,
          z: ea.z + (eb.z - ea.z) * t,
          yaw: ea.yaw + dyaw * t,
        });
      }
    }

    return { entities: out, renderedTick };
  }

  public getEstimatedServerTime(): number {
    return performance.now() + this.serverTimeOffsetMs;
  }
}
