import * as THREE from 'three';
import {
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  angleDiff,
  getBlockAABB,
  hasEntityLOS,
  isAngleWithinFov,
  normalizeAngle,
  type AABB2D,
  type MapDefinition,
} from '@neon-extract/shared';

interface Segment2D {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

interface Corner2D {
  x: number;
  z: number;
}

/**
 * Exact CPU 2D Visibility Polygon rendered into a 256x256 offscreen CanvasTexture
 * centered on the player. Only FULL_WALL blocks cast FOV shadows (LOW_COVER does not).
 */
export class VisibilitySystem {
  public readonly maskHalfSize = 38;
  public readonly maskTexture: THREE.CanvasTexture;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly fullWallAABBs: AABB2D[] = [];
  private readonly wallSegments: Segment2D[] = [];
  private readonly wallCorners: Corner2D[] = [];

  private lastOriginX = 0;
  private lastOriginZ = 0;
  private lastAimYaw = 0;
  private lastRangeM = DEFAULT_FOV_RANGE_M;
  private lastHalfFovRad = (DEFAULT_FOV_DEG * Math.PI) / 180 / 2;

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

    for (const block of map.blocks) {
      if (block.coverType !== 'FULL_WALL') continue;
      const b = getBlockAABB(block);
      this.fullWallAABBs.push(b);

      this.wallSegments.push(
        { ax: b.minX, az: b.minZ, bx: b.maxX, bz: b.minZ },
        { ax: b.maxX, az: b.minZ, bx: b.maxX, bz: b.maxZ },
        { ax: b.maxX, az: b.maxZ, bx: b.minX, bz: b.maxZ },
        { ax: b.minX, az: b.maxZ, bx: b.minX, bz: b.minZ }
      );

      this.wallCorners.push(
        { x: b.minX, z: b.minZ },
        { x: b.maxX, z: b.minZ },
        { x: b.maxX, z: b.maxZ },
        { x: b.minX, z: b.maxZ }
      );
    }
  }

  private raycastWalls(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
    nearbySegments: Segment2D[]
  ): { x: number; z: number } {
    let bestT = maxDist;
    for (let i = 0; i < nearbySegments.length; i++) {
      const s = nearbySegments[i];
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
    return { x: ox + dx * bestT, z: oz + dz * bestT };
  }

  public update(
    originX: number,
    originZ: number,
    aimYaw: number,
    fovDeg = DEFAULT_FOV_DEG,
    rangeM = DEFAULT_FOV_RANGE_M
  ): void {
    this.lastOriginX = originX;
    this.lastOriginZ = originZ;
    this.lastAimYaw = aimYaw;
    this.lastRangeM = rangeM;
    const halfFov = (fovDeg * Math.PI) / 180 / 2;
    this.lastHalfFovRad = halfFov;

    const searchPad = rangeM + 4;
    const nearbySegments: Segment2D[] = [];
    for (let i = 0; i < this.wallSegments.length; i++) {
      const s = this.wallSegments[i];
      const minX = Math.min(s.ax, s.bx);
      const maxX = Math.max(s.ax, s.bx);
      const minZ = Math.min(s.az, s.bz);
      const maxZ = Math.max(s.az, s.bz);
      if (
        maxX >= originX - searchPad &&
        minX <= originX + searchPad &&
        maxZ >= originZ - searchPad &&
        minZ <= originZ + searchPad
      ) {
        nearbySegments.push(s);
      }
    }

    const relAngles: number[] = [];
    const arcSteps = 36;
    for (let i = 0; i <= arcSteps; i++) {
      relAngles.push(-halfFov + (i / arcSteps) * (halfFov * 2));
    }

    for (let i = 0; i < this.wallCorners.length; i++) {
      const c = this.wallCorners[i];
      const dx = c.x - originX;
      const dz = c.z - originZ;
      if (dx * dx + dz * dz > searchPad * searchPad) continue;
      const angle = Math.atan2(dz, dx);
      const rel = normalizeAngle(angle - aimYaw);
      if (rel >= -halfFov && rel <= halfFov) {
        relAngles.push(Math.max(-halfFov, rel - 0.0006));
        relAngles.push(rel);
        relAngles.push(Math.min(halfFov, rel + 0.0006));
      }
    }

    relAngles.sort((a, b) => a - b);

    // Deduplicate very close angles
    const uniqueRel: number[] = [];
    for (let i = 0; i < relAngles.length; i++) {
      if (uniqueRel.length === 0 || relAngles[i] - uniqueRel[uniqueRel.length - 1] > 0.0002) {
        uniqueRel.push(relAngles[i]);
      }
    }

    const polyPoints: Array<{ x: number; z: number }> = [{ x: originX, z: originZ }];
    for (let i = 0; i < uniqueRel.length; i++) {
      const worldAngle = aimYaw + uniqueRel[i];
      const dx = Math.cos(worldAngle);
      const dz = Math.sin(worldAngle);
      polyPoints.push(this.raycastWalls(originX, originZ, dx, dz, rangeM, nearbySegments));
    }

    // Draw into 256x256 offscreen mask centered at (originX, originZ)
    const size = this.canvas.width;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);

    const toPx = (wx: number, wz: number): [number, number] => {
      const px = ((wx - originX) / (2 * this.maskHalfSize) + 0.5) * size;
      const py = ((wz - originZ) / (2 * this.maskHalfSize) + 0.5) * size;
      return [px, py];
    };

    const [cx, cy] = toPx(originX, originZ);
    const radiusPx = (rangeM / (2 * this.maskHalfSize)) * size;
    const grad = ctx.createRadialGradient(cx, cy, radiusPx * 0.72, cx, cy, radiusPx);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.92, '#e8e8e8');
    grad.addColorStop(1, '#202020');

    ctx.save();
    ctx.filter = 'blur(1.5px)';
    ctx.fillStyle = grad;
    ctx.beginPath();
    for (let i = 0; i < polyPoints.length; i++) {
      const [px, py] = toPx(polyPoints[i].x, polyPoints[i].z);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Subtle 2.2m self-feet illumination so local character is never silhouetted in black
    const selfRadPx = (2.2 / (2 * this.maskHalfSize)) * size;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, selfRadPx, 0, Math.PI * 2);
    ctx.fill();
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
    return hasEntityLOS(
      this.lastOriginX,
      this.lastOriginZ,
      wx,
      wz,
      0.42,
      this.fullWallAABBs
    );
  }

  public getRelativeBearing(wx: number, wz: number): number {
    return angleDiff(this.lastAimYaw, Math.atan2(wz - this.lastOriginZ, wx - this.lastOriginX));
  }
}
