import { LATE_JOIN_LOCK_SEC, type MapDefinition } from '@neon-extract/shared';
import {
  SimulationWorld,
  type DiedPlayerPayload,
  type ExtractedPlayerPayload,
  type PlayerSession,
} from './SimulationWorld.js';
import type {
  ContainerSyncPacket,
  InventorySyncPacket,
  RaidLifecyclePacket,
  ServerSnapshotPacket,
} from '@neon-extract/shared';

export interface InstanceStepAggregate {
  instance: SimulationWorld;
  snapshots: Map<string, ServerSnapshotPacket>;
  inventorySyncs: Map<string, InventorySyncPacket>;
  containerSyncs: Map<string, ContainerSyncPacket>;
  lifecycleEvents: Map<string, RaidLifecyclePacket[]>;
  extractedPlayers: ExtractedPlayerPayload[];
  diedPlayers: DiedPlayerPayload[];
  despawnedPlayerIds: string[];
}

export class InstanceManager {
  public map: MapDefinition;
  private instances: SimulationWorld[] = [];
  private nextInstanceNum = 1;

  public lastTickMs = 0;
  public avgTickMs = 0;
  public maxTickMs = 0;
  private totalTicks = 0;

  private constructor(map: MapDefinition, initial: SimulationWorld) {
    this.map = map;
    this.instances.push(initial);
  }

  public static async create(map: MapDefinition): Promise<InstanceManager> {
    const initial = await SimulationWorld.create(map, 'sector09-1');
    const mgr = new InstanceManager(map, initial);
    mgr.nextInstanceNum = 2;
    return mgr;
  }

  public getInstances(): readonly SimulationWorld[] {
    return this.instances;
  }

  public getById(instanceId: string): SimulationWorld | undefined {
    return this.instances.find((i) => i.instanceId === instanceId);
  }

  /**
   * Returns the newest active instance not in the final 2-minute late-join lock window,
   * or spins up a fresh overlapping Sector 09 instance if needed.
   */
  public async getDeployableInstance(): Promise<SimulationWorld> {
    for (let i = this.instances.length - 1; i >= 0; i--) {
      const inst = this.instances[i];
      if (!inst.expired && inst.sectorTimeRemainingSec > LATE_JOIN_LOCK_SEC) {
        return inst;
      }
    }
    const id = `sector09-${this.nextInstanceNum++}`;
    const fresh = await SimulationWorld.create(this.map, id);
    this.instances.push(fresh);
    return fresh;
  }

  public findPlayerByGuestId(
    guestId: string
  ): { instance: SimulationWorld; player: PlayerSession } | null {
    for (const inst of this.instances) {
      const player = inst.findPlayerByGuestId(guestId);
      if (player) return { instance: inst, player };
    }
    return null;
  }

  public stepAll(): InstanceStepAggregate[] {
    const tStart = performance.now();
    this.totalTicks++;
    const results: InstanceStepAggregate[] = [];

    for (const inst of this.instances) {
      const out = inst.stepTick();
      results.push({
        instance: inst,
        ...out,
      });
    }

    // Prune expired empty instances and free their Rapier WASM worlds
    const kept: SimulationWorld[] = [];
    for (const inst of this.instances) {
      if (inst.expired && inst.getPlayerCount() === 0) {
        inst.dispose();
      } else {
        kept.push(inst);
      }
    }
    this.instances = kept;

    const elapsedMs = performance.now() - tStart;
    this.lastTickMs = elapsedMs;
    this.avgTickMs =
      this.totalTicks === 1 ? elapsedMs : this.avgTickMs * 0.9 + elapsedMs * 0.1;
    this.maxTickMs = Math.max(this.maxTickMs, elapsedMs);

    return results;
  }

  public getTotalPlayerCount(): number {
    let sum = 0;
    for (const inst of this.instances) sum += inst.getPlayerCount();
    return sum;
  }

  public async replaceMap(nextMap: MapDefinition): Promise<void> {
    for (const inst of this.instances) {
      inst.dispose();
    }
    this.instances = [];
    this.map = nextMap;
    const id = `outer-${this.nextInstanceNum++}`;
    const fresh = await SimulationWorld.create(nextMap, id);
    this.instances.push(fresh);
  }

  public getTotalDroneCount(): number {
    let sum = 0;
    for (const inst of this.instances) sum += inst.getDroneCount();
    return sum;
  }

  public dispose(): void {
    for (const inst of this.instances) {
      inst.dispose();
    }
    this.instances = [];
  }
}
