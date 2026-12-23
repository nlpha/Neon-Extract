import * as THREE from 'three';
import {
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  angleDiff,
  doorToColliderBlock,
  getBlockAABB,
  getBlockCorners2D,
  getMapElevatorDoors,
  isAngleWithinFov,
  isElevatorDoorOpen,
  normalizeAngle,
  type AABB2D,
  type ElevatorDoorColliderSpec,
  type ElevatorSnapshot,
  type MapDefinition,
  type MapDoor,
} from '@neon-extract/shared';
import { FloorRaycastGridSet } from './FloorRaycastGridSet.js';

interface Segment2D {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  doorIndex: number;
  floor: number;
}

interface Corner2D {
  x: number;
  z: number;
  doorIndex: number;
  floor: number;
}

interface MidCoverEntry {
  aabb: AABB2D;
  cx: number;
  cz: number;
  floor: number;
  corners: Array<{ x: number; z: number }>;
  paddedCorners: Array<{ x: number; z: number }>;
}

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Exact CPU 2D Visibility Polygon rendered into a 384x384 offscreen CanvasTexture
 * centered on the player. FULL_WALL and MID_COVER blocks cast FOV shadows; LOW_COVER does not.
 * Uses 8-dir OBB segments for rotated MID_COVER and 16m spatial bucketing (~45m query radius)
 * so extraction stays fast on 800m x 800m maps.
 */
export class VisibilitySystem {
  public readonly maskHalfSize = 38;
  public readonly maskTexture: THREE.CanvasTexture;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly midCoverEntries: MidCoverEntry[] = [];
  private readonly fullWallGrids: FloorRaycastGridSet;
  private readonly wallSegments: Segment2D[] = [];
  private readonly wallCorners: Corner2D[] = [];
  private readonly doors: readonly MapDoor[];
  private readonly elevatorDoors: readonly ElevatorDoorColliderSpec[];
  private readonly doorOpenStates: boolean[];
  private activeFloor = 0;

  // Uniform 16m spatial hash for O(local) segment, corner & mid-cover queries
  private readonly cellSize = 16;
  private readonly gridCols: number;
  private readonly gridRows: number;
  private readonly gridHalfW: number;
  private readonly gridHalfD: number;
  private readonly segCells: number[][];
  private readonly cornerCells: number[][];
  private readonly midCells: number[][];
  private readonly segStamp: Uint32Array;
  private readonly midStamp: Uint32Array;
  private stampCounter = 0;

  // Reusable scratch buffers to avoid per-frame allocations
  private readonly nearbySegments: Segment2D[] = [];
  private readonly nearbyMidCovers: MidCoverEntry[] = [];
  private readonly relAngles: number[] = [];
  private readonly uniqueRel: number[] = [];
  private readonly polyX: number[] = [];
  private readonly polyZ: number[] = [];

  private hasRendered = false;
  private isFullBright = false;
  private lastOriginX = 0;
  private lastOriginZ = 0;
  private lastAimYaw = 0;
  private lastFovDeg = DEFAULT_FOV_DEG;
  private lastRangeM = DEFAULT_FOV_RANGE_M;
  private lastHalfFovRad = (DEFAULT_FOV_DEG * Math.PI) / 180 / 2;

  private cachedGrad: CanvasGradient | null = null;
  private lastGradRangeM = -1;

  constructor(map: MapDefinition) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 384;
    this.canvas.height = 384;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to acquire 2D context for FOV mask');
    this.ctx = ctx;

    this.maskTexture = new THREE.CanvasTexture(this.canvas);
    this.maskTexture.minFilter = THREE.LinearFilter;
    this.maskTexture.magFilter = THREE.LinearFilter;
    this.maskTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.maskTexture.wrapT = THREE.ClampToEdgeWrapping;

    this.gridHalfW = map.bounds.width * 0.5;
    this.gridHalfD = map.bounds.depth * 0.5;
    this.gridCols = Math.max(1, Math.ceil(map.bounds.width / this.cellSize));
    this.gridRows = Math.max(1, Math.ceil(map.bounds.depth / this.cellSize));
    const totalCells = this.gridCols * this.gridRows;

    this.segCells = Array.from({ length: totalCells }, () => []);
    this.cornerCells = Array.from({ length: totalCells }, () => []);
    this.midCells = Array.from({ length: totalCells }, () => []);

    const padM = 0.08;
    for (const block of map.blocks) {
      if (block.coverType !== 'FULL_WALL' && block.coverType !== 'MID_COVER') continue;
      const fl = block.floor ?? 0;
      const b = getBlockAABB(block);

      const corners = getBlockCorners2D(block);
      if (block.coverType === 'MID_COVER') {
        const paddedCorners = getBlockCorners2D({
          x: block.x,
          z: block.z,
          width: block.width + padM * 2,
          depth: block.depth + padM * 2,
          rotationY: block.rotationY,
        });
        this.midCoverEntries.push({
          aabb: b,
          cx: block.x,
          cz: block.z,
          floor: fl,
          corners,
          paddedCorners,
        });
      }

      for (let k = 0; k < 4; k++) {
        const p0 = corners[k];
        const p1 = corners[(k + 1) % 4];
        this.wallSegments.push({
          ax: p0.x,
          az: p0.z,
          bx: p1.x,
          bz: p1.z,
          minX: Math.min(p0.x, p1.x),
          maxX: Math.max(p0.x, p1.x),
          minZ: Math.min(p0.z, p1.z),
          maxZ: Math.max(p0.z, p1.z),
          doorIndex: -1,
          floor: fl,
        });
        this.wallCorners.push({ x: p0.x, z: p0.z, doorIndex: -1, floor: fl });
      }
    }

    this.doors = map.doors ?? [];
    this.elevatorDoors = getMapElevatorDoors(map);
    this.doorOpenStates = [
      ...this.doors.map((d) => d.initiallyOpen),
      ...this.elevatorDoors.map((ed) => ed.initiallyOpen),
    ];

    const pushDoorPoly = (
      corners: ReadonlyArray<{ x: number; z: number }>,
      doorIndex: number,
      floor: number
    ): void => {
      for (let k = 0; k < 4; k++) {
        const p0 = corners[k];
        const p1 = corners[(k + 1) % 4];
        this.wallSegments.push({
          ax: p0.x,
          az: p0.z,
          bx: p1.x,
          bz: p1.z,
          minX: Math.min(p0.x, p1.x),
          maxX: Math.max(p0.x, p1.x),
          minZ: Math.min(p0.z, p1.z),
          maxZ: Math.max(p0.z, p1.z),
          doorIndex,
          floor,
        });
        this.wallCorners.push({ x: p0.x, z: p0.z, doorIndex, floor });
      }
    };

    for (let dIdx = 0; dIdx < this.doors.length; dIdx++) {
      const door = this.doors[dIdx];
      pushDoorPoly(getBlockCorners2D(doorToColliderBlock(door)), dIdx, door.floor);
    }

    const elevBaseIdx = this.doors.length;
    for (let eIdx = 0; eIdx < this.elevatorDoors.length; eIdx++) {
      const ed = this.elevatorDoors[eIdx];
      pushDoorPoly(getBlockCorners2D(ed.block), elevBaseIdx + eIdx, ed.floor);
    }

    const invCell = 1 / this.cellSize;
    for (let i = 0; i < this.wallSegments.length; i++) {
      const s = this.wallSegments[i];
      const c0 = clampInt(Math.floor((s.minX + this.gridHalfW) * invCell), 0, this.gridCols - 1);
      const c1 = clampInt(Math.floor((s.maxX + this.gridHalfW) * invCell), 0, this.gridCols - 1);
      const r0 = clampInt(Math.floor((s.minZ + this.gridHalfD) * invCell), 0, this.gridRows - 1);
      const r1 = clampInt(Math.floor((s.maxZ + this.gridHalfD) * invCell), 0, this.gridRows - 1);
      for (let r = r0; r <= r1; r++) {
        const rowOff = r * this.gridCols;
        for (let c = c0; c <= c1; c++) {
          this.segCells[rowOff + c].push(i);
        }
      }
    }

    for (let i = 0; i < this.wallCorners.length; i++) {
      const pt = this.wallCorners[i];
      const c = clampInt(Math.floor((pt.x + this.gridHalfW) * invCell), 0, this.gridCols - 1);
      const r = clampInt(Math.floor((pt.z + this.gridHalfD) * invCell), 0, this.gridRows - 1);
      this.cornerCells[r * this.gridCols + c].push(i);
    }

    for (let i = 0; i < this.midCoverEntries.length; i++) {
      const b = this.midCoverEntries[i].aabb;
      const c0 = clampInt(Math.floor((b.minX + this.gridHalfW) * invCell), 0, this.gridCols - 1);
      const c1 = clampInt(Math.floor((b.maxX + this.gridHalfW) * invCell), 0, this.gridCols - 1);
      const r0 = clampInt(Math.floor((b.minZ + this.gridHalfD) * invCell), 0, this.gridRows - 1);
      const r1 = clampInt(Math.floor((b.maxZ + this.gridHalfD) * invCell), 0, this.gridRows - 1);
      for (let r = r0; r <= r1; r++) {
        const rowOff = r * this.gridCols;
        for (let c = c0; c <= c1; c++) {
          this.midCells[rowOff + c].push(i);
        }
      }
    }

    this.segStamp = new Uint32Array(this.wallSegments.length);
    this.midStamp = new Uint32Array(this.midCoverEntries.length);
    this.fullWallGrids = new FloorRaycastGridSet(
      map,
      (b) => b.coverType === 'FULL_WALL' || b.coverType === 'MID_COVER',
      8
    );
  }

  public setActiveFloor(floor: number): void {
    if (this.activeFloor !== floor) {
      this.activeFloor = floor;
      this.hasRendered = false;
    }
  }

  public getActiveFloor(): number {
    return this.activeFloor;
  }

  public syncDoorStates(openStates: readonly boolean[]): void {
    let changed = false;
    const len = Math.min(this.doors.length, openStates.length);
    for (let i = 0; i < len; i++) {
      const next = openStates[i];
      if (this.doorOpenStates[i] !== next) {
        this.doorOpenStates[i] = next;
        if (this.doors[i].floor === this.activeFloor) changed = true;
      }
    }
    this.fullWallGrids.syncDoorStates(openStates);
    if (changed) {
      this.hasRendered = false;
    }
  }

  public syncElevators(elevators: readonly ElevatorSnapshot[]): void {
    if (this.elevatorDoors.length === 0) return;
    let changed = false;
    const baseIdx = this.doors.length;
    for (let i = 0; i < this.elevatorDoors.length; i++) {
      const ed = this.elevatorDoors[i];
      const snap = elevators.find((e) => e.id === ed.shaftId);
      if (!snap) continue;
      const next = isElevatorDoorOpen(snap, ed.floor);
      if (this.doorOpenStates[baseIdx + i] !== next) {
        this.doorOpenStates[baseIdx + i] = next;
        if (ed.floor === this.activeFloor) changed = true;
      }
    }
    this.fullWallGrids.syncElevators(elevators);
    if (changed) {
      this.hasRendered = false;
    }
  }

  private nextStamp(): number {
    if (this.stampCounter >= 0xffffffff) {
      this.segStamp.fill(0);
      this.midStamp.fill(0);
      this.stampCounter = 0;
    }
    this.stampCounter++;
    return this.stampCounter;
  }

  private raycastWallsDist(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number
  ): number {
    let bestT = maxDist;
    const segments = this.nearbySegments;
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const sx = s.bx - s.ax;
      const sz = s.bz - s.az;
      const denom = dx * sz - dz * sx;
      if (Math.abs(denom) < 1e-7) continue;

      const qpx = s.ax - ox;
      const qpz = s.az - oz;
      const t = (qpx * sz - qpz * sx) / denom;
      if (t < 0 || t >= bestT) continue;
      const u = (qpx * dz - qpz * dx) / denom;
      if (u >= -1e-4 && u <= 1 + 1e-4) {
        bestT = t;
      }
    }
    return bestT;
  }

  public setFullBright(): void {
    if (this.isFullBright) return;
    const size = this.canvas.width;
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, size, size);
    this.maskTexture.needsUpdate = true;
    this.isFullBright = true;
    this.hasRendered = false;
  }

  public update(
    originX: number,
    originZ: number,
    aimYaw: number,
    fovDeg = DEFAULT_FOV_DEG,
    rangeM = DEFAULT_FOV_RANGE_M
  ): void {
    if (
      this.hasRendered &&
      Math.abs(originX - this.lastOriginX) < 0.005 &&
      Math.abs(originZ - this.lastOriginZ) < 0.005 &&
      angleDiff(aimYaw, this.lastAimYaw) < 0.002 &&
      fovDeg === this.lastFovDeg &&
      rangeM === this.lastRangeM
    ) {
      return;
    }

    this.isFullBright = false;
    this.hasRendered = true;
    this.lastOriginX = originX;
    this.lastOriginZ = originZ;
    this.lastAimYaw = aimYaw;
    this.lastFovDeg = fovDeg;
    this.lastRangeM = rangeM;
    const halfFov = (fovDeg * Math.PI) / 180 / 2;
    this.lastHalfFovRad = halfFov;

    const searchPad = rangeM + 4;
    const filterRadius = Math.max(45, searchPad);
    const minSearchX = originX - filterRadius;
    const maxSearchX = originX + filterRadius;
    const minSearchZ = originZ - filterRadius;
    const maxSearchZ = originZ + filterRadius;
    const searchPadSq = searchPad * searchPad;

    const invCell = 1 / this.cellSize;
    const c0 = clampInt(Math.floor((minSearchX + this.gridHalfW) * invCell), 0, this.gridCols - 1);
    const c1 = clampInt(Math.floor((maxSearchX + this.gridHalfW) * invCell), 0, this.gridCols - 1);
    const r0 = clampInt(Math.floor((minSearchZ + this.gridHalfD) * invCell), 0, this.gridRows - 1);
    const r1 = clampInt(Math.floor((maxSearchZ + this.gridHalfD) * invCell), 0, this.gridRows - 1);

    const stamp = this.nextStamp();
    this.nearbySegments.length = 0;
    this.nearbyMidCovers.length = 0;

    this.relAngles.length = 0;
    const arcSteps = 36;
    for (let i = 0; i <= arcSteps; i++) {
      this.relAngles.push(-halfFov + (i / arcSteps) * (halfFov * 2));
    }

    for (let r = r0; r <= r1; r++) {
      const rowOff = r * this.gridCols;
      for (let c = c0; c <= c1; c++) {
        const cellIdx = rowOff + c;

        const segList = this.segCells[cellIdx];
        for (let i = 0; i < segList.length; i++) {
          const idx = segList[i];
          if (this.segStamp[idx] === stamp) continue;
          this.segStamp[idx] = stamp;
          const s = this.wallSegments[idx];
          if (s.floor !== this.activeFloor) continue;
          if (s.doorIndex >= 0 && this.doorOpenStates[s.doorIndex]) continue;
          if (
            s.maxX >= minSearchX &&
            s.minX <= maxSearchX &&
            s.maxZ >= minSearchZ &&
            s.minZ <= maxSearchZ
          ) {
            this.nearbySegments.push(s);
          }
        }

        const cList = this.cornerCells[cellIdx];
        for (let i = 0; i < cList.length; i++) {
          const pt = this.wallCorners[cList[i]];
          if (pt.floor !== this.activeFloor) continue;
          if (pt.doorIndex >= 0 && this.doorOpenStates[pt.doorIndex]) continue;
          const dx = pt.x - originX;
          const dz = pt.z - originZ;
          if (dx * dx + dz * dz > searchPadSq) continue;
          const angle = Math.atan2(dz, dx);
          const rel = normalizeAngle(angle - aimYaw);
          if (rel >= -halfFov && rel <= halfFov) {
            this.relAngles.push(Math.max(-halfFov, rel - 0.0006));
            this.relAngles.push(rel);
            this.relAngles.push(Math.min(halfFov, rel + 0.0006));
          }
        }

        const mList = this.midCells[cellIdx];
        for (let i = 0; i < mList.length; i++) {
          const idx = mList[i];
          if (this.midStamp[idx] === stamp) continue;
          this.midStamp[idx] = stamp;
          const mid = this.midCoverEntries[idx];
          if (mid.floor !== this.activeFloor) continue;
          this.nearbyMidCovers.push(mid);
        }
      }
    }

    this.relAngles.sort((a, b) => a - b);

    // Deduplicate very close angles
    this.uniqueRel.length = 0;
    for (let i = 0; i < this.relAngles.length; i++) {
      const len = this.uniqueRel.length;
      if (len === 0 || this.relAngles[i] - this.uniqueRel[len - 1] > 0.0002) {
        this.uniqueRel.push(this.relAngles[i]);
      }
    }

    this.polyX.length = 0;
    this.polyZ.length = 0;
    this.polyX.push(originX);
    this.polyZ.push(originZ);
    for (let i = 0; i < this.uniqueRel.length; i++) {
      const worldAngle = aimYaw + this.uniqueRel[i];
      const dx = Math.cos(worldAngle);
      const dz = Math.sin(worldAngle);
      const dist = this.raycastWallsDist(originX, originZ, dx, dz, rangeM);
      this.polyX.push(originX + dx * dist);
      this.polyZ.push(originZ + dz * dist);
    }

    // Draw into offscreen mask centered at (originX, originZ)
    const size = this.canvas.width;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);

    const invMaskSpan = size / (2 * this.maskHalfSize);
    const halfCanvas = size * 0.5;

    if (!this.cachedGrad || this.lastGradRangeM !== rangeM) {
      this.lastGradRangeM = rangeM;
      const radiusPx = rangeM * invMaskSpan;
      const grad = ctx.createRadialGradient(
        halfCanvas,
        halfCanvas,
        radiusPx * 0.72,
        halfCanvas,
        halfCanvas,
        radiusPx
      );
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.92, '#e8e8e8');
      grad.addColorStop(1, '#202020');
      this.cachedGrad = grad;
    }

    ctx.save();
    ctx.filter = 'blur(1.5px)';
    ctx.fillStyle = this.cachedGrad;
    ctx.beginPath();
    for (let i = 0; i < this.polyX.length; i++) {
      const px = (this.polyX[i] - originX) * invMaskSpan + halfCanvas;
      const py = (this.polyZ[i] - originZ) * invMaskSpan + halfCanvas;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Subtle 2.2m self-feet illumination so local character is never silhouetted in black
    const selfRadPx = 2.2 * invMaskSpan;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(halfCanvas, halfCanvas, selfRadPx, 0, Math.PI * 2);
    ctx.fill();

    // Illuminate visible MID_COVER prop footprints (clipped to FOV wedge + 2.2m self-feet circle)
    // so cover props render in full color while the ground behind them stays in dark FOV shadow.
    ctx.save();
    ctx.filter = 'none';
    ctx.beginPath();
    ctx.moveTo(halfCanvas, halfCanvas);
    const wedgeRadiusPx = (rangeM + 1.0) * invMaskSpan;
    ctx.arc(
      halfCanvas,
      halfCanvas,
      wedgeRadiusPx,
      aimYaw - halfFov - 0.04,
      aimYaw + halfFov + 0.04
    );
    ctx.closePath();
    ctx.moveTo(halfCanvas + selfRadPx, halfCanvas);
    ctx.arc(halfCanvas, halfCanvas, selfRadPx, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = this.cachedGrad;
    for (let i = 0; i < this.nearbyMidCovers.length; i++) {
      const entry = this.nearbyMidCovers[i];
      const b = entry.aabb;
      const clx = Math.max(b.minX, Math.min(originX, b.maxX));
      const clz = Math.max(b.minZ, Math.min(originZ, b.maxZ));
      const clDist = Math.hypot(clx - originX, clz - originZ);
      if (clDist > rangeM + 0.5) continue;

      let visible = false;
      const corners = entry.corners;
      for (let p = -1; p < corners.length; p++) {
        const px = p === -1 ? entry.cx : corners[p].x;
        const pz = p === -1 ? entry.cz : corners[p].z;
        const dx = px - originX;
        const dz = pz - originZ;
        const dist = Math.hypot(dx, dz);
        if (dist < 1e-4) {
          visible = true;
          break;
        }
        const inCone =
          dist <= 2.2 ||
          (dist <= rangeM &&
            isAngleWithinFov(originX, originZ, aimYaw, halfFov + 0.04, px, pz));
        if (!inCone) continue;
        const hitDist = this.raycastWallsDist(originX, originZ, dx / dist, dz / dist, dist + 0.05);
        if (hitDist >= dist - 0.14) {
          visible = true;
          break;
        }
      }

      if (visible) {
        const pc = entry.paddedCorners;
        ctx.beginPath();
        for (let k = 0; k < pc.length; k++) {
          const rx = (pc[k].x - originX) * invMaskSpan + halfCanvas;
          const rz = (pc[k].z - originZ) * invMaskSpan + halfCanvas;
          if (k === 0) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.restore();

    this.maskTexture.needsUpdate = true;
  }

  /**
   * Client-side exact visual culling for dynamic entities (players, drones, loot).
   * Matches the expanded FOV cone + FULL_WALL LOS (with 2.4m feet radius).
   */
  public isPointInVisualFov(wx: number, wz: number): boolean {
    const dist = Math.hypot(wx - this.lastOriginX, wz - this.lastOriginZ);
    if (dist <= 2.4) return true;
    if (dist > this.lastRangeM + 0.6) return false;
    if (
      !isAngleWithinFov(
        this.lastOriginX,
        this.lastOriginZ,
        this.lastAimYaw,
        this.lastHalfFovRad + 0.04,
        wx,
        wz
      )
    ) {
      return false;
    }
    return this.fullWallGrids.getGrid(this.activeFloor).hasEntityLOS(
      this.lastOriginX,
      this.lastOriginZ,
      wx,
      wz,
      0.42
    );
  }

  public hasWallLOS(x1: number, z1: number, x2: number, z2: number): boolean {
    return this.fullWallGrids.getGrid(this.activeFloor).hasLineOfSight(x1, z1, x2, z2);
  }

  public getRelativeBearing(wx: number, wz: number): number {
    return angleDiff(this.lastAimYaw, Math.atan2(wz - this.lastOriginZ, wx - this.lastOriginX));
  }
}
