export interface RewindEntityState {
  id: string;
  kind: 'PLAYER' | 'AI_DRONE';
  x: number;
  z: number;
  floor: number;
  radius: number;
  alive: boolean;
  spawnProtected: boolean;
}

export interface RewindTickFrame {
  tick: number;
  serverTime: number;
  entities: Map<string, RewindEntityState>;
}

export class RewindHistory {
  private readonly maxFrames: number;
  private readonly frames: Array<RewindTickFrame | undefined>;
  private head = 0;
  private count = 0;

  constructor(maxFrames = 30) {
    this.maxFrames = Math.max(1, maxFrames);
    this.frames = new Array<RewindTickFrame | undefined>(this.maxFrames);
  }

  private getFrame(offset: number): RewindTickFrame {
    return this.frames[(this.head + offset) % this.maxFrames]!;
  }

  public record(tick: number, serverTime: number, entities: RewindEntityState[]): void {
    const map = new Map<string, RewindEntityState>();
    for (const e of entities) {
      map.set(e.id, { ...e });
    }
    const frame: RewindTickFrame = { tick, serverTime, entities: map };
    if (this.count < this.maxFrames) {
      this.frames[(this.head + this.count) % this.maxFrames] = frame;
      this.count++;
    } else {
      this.frames[this.head] = frame;
      this.head = (this.head + 1) % this.maxFrames;
    }
  }

  /**
   * Samples interpolated entity hitboxes at an arbitrary float tick.
   */
  public sampleAtTick(targetFloatTick: number): Map<string, RewindEntityState> {
    if (this.count === 0) return new Map();

    const first = this.getFrame(0);
    const last = this.getFrame(this.count - 1);

    if (!Number.isFinite(targetFloatTick) || targetFloatTick >= last.tick) return last.entities;
    if (targetFloatTick <= first.tick) return first.entities;

    const lowerTick = Math.floor(targetFloatTick);
    const upperTick = Math.ceil(targetFloatTick);
    const alpha = targetFloatTick - lowerTick;

    let lowerFrame = first;
    let upperFrame = last;

    for (let i = 0; i < this.count; i++) {
      const f = this.getFrame(i);
      if (f.tick === lowerTick) lowerFrame = f;
      if (f.tick === upperTick) upperFrame = f;
    }

    if (lowerFrame === upperFrame || alpha <= 1e-4) {
      return lowerFrame.entities;
    }

    const result = new Map<string, RewindEntityState>();
    for (const [id, upper] of upperFrame.entities) {
      const lower = lowerFrame.entities.get(id);
      if (!lower || lower.floor !== upper.floor) {
        result.set(id, { ...upper });
      } else {
        result.set(id, {
          id,
          kind: upper.kind,
          x: lower.x + (upper.x - lower.x) * alpha,
          z: lower.z + (upper.z - lower.z) * alpha,
          floor: upper.floor,
          radius: upper.radius,
          alive: upper.alive && lower.alive,
          spawnProtected: upper.spawnProtected,
        });
      }
    }
    return result;
  }
}
