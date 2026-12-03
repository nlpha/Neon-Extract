export interface RewindEntityState {
  id: string;
  kind: 'PLAYER' | 'AI_DRONE';
  x: number;
  z: number;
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
  private frames: RewindTickFrame[] = [];

  constructor(maxFrames = 30) {
    this.maxFrames = maxFrames;
  }

  public record(tick: number, serverTime: number, entities: RewindEntityState[]): void {
    const map = new Map<string, RewindEntityState>();
    for (const e of entities) {
      map.set(e.id, { ...e });
    }
    this.frames.push({ tick, serverTime, entities: map });
    if (this.frames.length > this.maxFrames) {
      this.frames.shift();
    }
  }

  /**
   * Samples interpolated entity hitboxes at an arbitrary float tick.
   */
  public sampleAtTick(targetFloatTick: number): Map<string, RewindEntityState> {
    if (this.frames.length === 0) return new Map();

    const first = this.frames[0];
    const last = this.frames[this.frames.length - 1];

    if (targetFloatTick <= first.tick) return first.entities;
    if (targetFloatTick >= last.tick) return last.entities;

    const lowerTick = Math.floor(targetFloatTick);
    const upperTick = Math.ceil(targetFloatTick);
    const alpha = targetFloatTick - lowerTick;

    let lowerFrame = first;
    let upperFrame = last;

    for (let i = 0; i < this.frames.length; i++) {
      if (this.frames[i].tick === lowerTick) lowerFrame = this.frames[i];
      if (this.frames[i].tick === upperTick) upperFrame = this.frames[i];
    }

    if (lowerFrame === upperFrame || alpha <= 1e-4) {
      return lowerFrame.entities;
    }

    const result = new Map<string, RewindEntityState>();
    for (const [id, upper] of upperFrame.entities) {
      const lower = lowerFrame.entities.get(id);
      if (!lower) {
        result.set(id, { ...upper });
      } else {
        result.set(id, {
          id,
          kind: upper.kind,
          x: lower.x + (upper.x - lower.x) * alpha,
          z: lower.z + (upper.z - lower.z) * alpha,
          radius: upper.radius,
          alive: upper.alive && lower.alive,
          spawnProtected: upper.spawnProtected,
        });
      }
    }
    return result;
  }
}
