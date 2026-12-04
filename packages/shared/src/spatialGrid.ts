import { rayIntersectAABB, type AABB2D, type BulletRayHit } from './geometry.js';

export interface SpatialGridBounds {
  width: number;
  depth: number;
}

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Lightweight 2D uniform spatial grid with Amanatides & Woo DDA ray traversal
 * and zero per-query heap allocations (version-stamped deduplication).
 */
export class SpatialRaycastGrid {
  public readonly cellSize: number;
  public readonly cols: number;
  public readonly rows: number;
  public readonly halfW: number;
  public readonly halfD: number;

  private readonly items: readonly AABB2D[];
  private readonly cells: number[][];
  private readonly visitStamp: Uint32Array;
  private stampCounter = 0;

  constructor(aabbs: readonly AABB2D[], bounds: SpatialGridBounds, cellSize = 8) {
    this.cellSize = Math.max(0.5, cellSize);
    this.halfW = bounds.width * 0.5;
    this.halfD = bounds.depth * 0.5;
    this.cols = Math.max(1, Math.ceil(bounds.width / this.cellSize));
    this.rows = Math.max(1, Math.ceil(bounds.depth / this.cellSize));
    this.items = aabbs;

    const totalCells = this.cols * this.rows;
    this.cells = new Array<number[]>(totalCells);
    for (let i = 0; i < totalCells; i++) {
      this.cells[i] = [];
    }
    this.visitStamp = new Uint32Array(aabbs.length);

    const invCell = 1 / this.cellSize;
    const eps = 1e-6;
    for (let i = 0; i < aabbs.length; i++) {
      const b = aabbs[i];
      const c0 = clampInt(Math.floor((b.minX + this.halfW - eps) * invCell), 0, this.cols - 1);
      const c1 = clampInt(Math.floor((b.maxX + this.halfW + eps) * invCell), 0, this.cols - 1);
      const r0 = clampInt(Math.floor((b.minZ + this.halfD - eps) * invCell), 0, this.rows - 1);
      const r1 = clampInt(Math.floor((b.maxZ + this.halfD + eps) * invCell), 0, this.rows - 1);

      for (let r = r0; r <= r1; r++) {
        const rowOffset = r * this.cols;
        for (let c = c0; c <= c1; c++) {
          this.cells[rowOffset + c].push(i);
        }
      }
    }
  }

  private nextStamp(): number {
    if (this.stampCounter >= 0xffffffff) {
      this.visitStamp.fill(0);
      this.stampCounter = 0;
    }
    this.stampCounter++;
    return this.stampCounter;
  }

  private clipRayToBounds(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number
  ): { tStart: number; tEnd: number } | null {
    let tmin = 0;
    let tmax = maxDist;
    const minX = -this.halfW;
    const maxX = this.halfW;
    const minZ = -this.halfD;
    const maxZ = this.halfD;

    if (Math.abs(dx) < 1e-12) {
      if (ox < minX || ox > maxX) return null;
    } else {
      const invD = 1 / dx;
      let t1 = (minX - ox) * invD;
      let t2 = (maxX - ox) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (Math.abs(dz) < 1e-12) {
      if (oz < minZ || oz > maxZ) return null;
    } else {
      const invD = 1 / dz;
      let t1 = (minZ - oz) * invD;
      let t2 = (maxZ - oz) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    return { tStart: tmin, tEnd: tmax };
  }

  public castBulletRay(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number
  ): BulletRayHit | null {
    if (this.items.length === 0 || maxDist < 0) return null;

    const clipped = this.clipRayToBounds(ox, oz, dx, dz, maxDist);
    if (!clipped) return null;

    const { tStart, tEnd } = clipped;
    const sx = ox + dx * tStart;
    const sz = oz + dz * tStart;

    let col = clampInt(Math.floor((sx + this.halfW) / this.cellSize), 0, this.cols - 1);
    let row = clampInt(Math.floor((sz + this.halfD) / this.cellSize), 0, this.rows - 1);

    const stepX = dx > 1e-12 ? 1 : dx < -1e-12 ? -1 : 0;
    const stepZ = dz > 1e-12 ? 1 : dz < -1e-12 ? -1 : 0;

    const tDeltaX = stepX !== 0 ? Math.abs(this.cellSize / dx) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(this.cellSize / dz) : Infinity;

    let tMaxX =
      stepX > 0
        ? tStart + (-this.halfW + (col + 1) * this.cellSize - sx) / dx
        : stepX < 0
          ? tStart + (-this.halfW + col * this.cellSize - sx) / dx
          : Infinity;

    let tMaxZ =
      stepZ > 0
        ? tStart + (-this.halfD + (row + 1) * this.cellSize - sz) / dz
        : stepZ < 0
          ? tStart + (-this.halfD + row * this.cellSize - sz) / dz
          : Infinity;

    const stamp = this.nextStamp();
    let bestDist = maxDist;
    let bestHit: BulletRayHit | null = null;

    while (col >= 0 && col < this.cols && row >= 0 && row < this.rows) {
      const bucket = this.cells[row * this.cols + col];
      for (let i = 0; i < bucket.length; i++) {
        const idx = bucket[i];
        if (this.visitStamp[idx] === stamp) continue;
        this.visitStamp[idx] = stamp;

        const aabb = this.items[idx];
        const dist = rayIntersectAABB(ox, oz, dx, dz, bestDist, aabb);
        if (dist !== null && dist < bestDist) {
          bestDist = dist;
          bestHit = {
            dist,
            x: ox + dx * dist,
            z: oz + dz * dist,
            blockId: aabb.id,
            coverType: aabb.coverType,
          };
        }
      }

      const tNext = Math.min(tMaxX, tMaxZ);
      if (tNext > bestDist + 1e-6 || tNext > tEnd + 1e-6) {
        break;
      }

      if (tMaxX <= tMaxZ) {
        col += stepX;
        tMaxX += tDeltaX;
      } else {
        row += stepZ;
        tMaxZ += tDeltaZ;
      }
    }

    return bestHit;
  }

  public hasLineOfSight(x1: number, z1: number, x2: number, z2: number): boolean {
    if (this.items.length === 0) return true;

    const rdx = x2 - x1;
    const rdz = z2 - z1;
    const dist = Math.hypot(rdx, rdz);

    if (dist < 1e-6) {
      if (x1 < -this.halfW || x1 > this.halfW || z1 < -this.halfD || z1 > this.halfD) {
        return true;
      }
      const col = clampInt(Math.floor((x1 + this.halfW) / this.cellSize), 0, this.cols - 1);
      const row = clampInt(Math.floor((z1 + this.halfD) / this.cellSize), 0, this.rows - 1);
      const bucket = this.cells[row * this.cols + col];
      for (let i = 0; i < bucket.length; i++) {
        const aabb = this.items[bucket[i]];
        if (x1 >= aabb.minX && x1 <= aabb.maxX && z1 >= aabb.minZ && z1 <= aabb.maxZ) {
          return false;
        }
      }
      return true;
    }

    const dx = rdx / dist;
    const dz = rdz / dist;
    const clipped = this.clipRayToBounds(x1, z1, dx, dz, dist);
    if (!clipped) return true;

    const { tStart, tEnd } = clipped;
    const sx = x1 + dx * tStart;
    const sz = z1 + dz * tStart;

    let col = clampInt(Math.floor((sx + this.halfW) / this.cellSize), 0, this.cols - 1);
    let row = clampInt(Math.floor((sz + this.halfD) / this.cellSize), 0, this.rows - 1);

    const stepX = dx > 1e-12 ? 1 : dx < -1e-12 ? -1 : 0;
    const stepZ = dz > 1e-12 ? 1 : dz < -1e-12 ? -1 : 0;

    const tDeltaX = stepX !== 0 ? Math.abs(this.cellSize / dx) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(this.cellSize / dz) : Infinity;

    let tMaxX =
      stepX > 0
        ? tStart + (-this.halfW + (col + 1) * this.cellSize - sx) / dx
        : stepX < 0
          ? tStart + (-this.halfW + col * this.cellSize - sx) / dx
          : Infinity;

    let tMaxZ =
      stepZ > 0
        ? tStart + (-this.halfD + (row + 1) * this.cellSize - sz) / dz
        : stepZ < 0
          ? tStart + (-this.halfD + row * this.cellSize - sz) / dz
          : Infinity;

    const stamp = this.nextStamp();
    const stopDist = dist - 1e-4;

    while (col >= 0 && col < this.cols && row >= 0 && row < this.rows) {
      const bucket = this.cells[row * this.cols + col];
      for (let i = 0; i < bucket.length; i++) {
        const idx = bucket[i];
        if (this.visitStamp[idx] === stamp) continue;
        this.visitStamp[idx] = stamp;

        const hit = rayIntersectAABB(x1, z1, dx, dz, dist, this.items[idx]);
        if (hit !== null && hit < stopDist) {
          return false;
        }
      }

      const tNext = Math.min(tMaxX, tMaxZ);
      if (tNext > tEnd + 1e-6) {
        break;
      }

      if (tMaxX <= tMaxZ) {
        col += stepX;
        tMaxX += tDeltaX;
      } else {
        row += stepZ;
        tMaxZ += tDeltaZ;
      }
    }

    return true;
  }

  public hasEntityLOS(
    ox: number,
    oz: number,
    tx: number,
    tz: number,
    entityRadius: number
  ): boolean {
    if (this.hasLineOfSight(ox, oz, tx, tz)) return true;
    if (entityRadius <= 0) return false;
    const dx = tx - ox;
    const dz = tz - oz;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return true;
    const px = (-dz / dist) * entityRadius;
    const pz = (dx / dist) * entityRadius;
    return (
      this.hasLineOfSight(ox, oz, tx + px, tz + pz) ||
      this.hasLineOfSight(ox, oz, tx - px, tz - pz)
    );
  }

  public queryAABB(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    out: AABB2D[] = []
  ): AABB2D[] {
    out.length = 0;
    if (this.items.length === 0) return out;
    if (maxX < -this.halfW || minX > this.halfW || maxZ < -this.halfD || minZ > this.halfD) {
      return out;
    }

    const invCell = 1 / this.cellSize;
    const c0 = clampInt(Math.floor((minX + this.halfW) * invCell), 0, this.cols - 1);
    const c1 = clampInt(Math.floor((maxX + this.halfW) * invCell), 0, this.cols - 1);
    const r0 = clampInt(Math.floor((minZ + this.halfD) * invCell), 0, this.rows - 1);
    const r1 = clampInt(Math.floor((maxZ + this.halfD) * invCell), 0, this.rows - 1);

    const stamp = this.nextStamp();
    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * this.cols;
      for (let c = c0; c <= c1; c++) {
        const bucket = this.cells[rowOffset + c];
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (this.visitStamp[idx] === stamp) continue;
          this.visitStamp[idx] = stamp;

          const b = this.items[idx];
          if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) {
            out.push(b);
          }
        }
      }
    }
    return out;
  }
}
