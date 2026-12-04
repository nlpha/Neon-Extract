import * as THREE from 'three';
import {
  DEFAULT_FOV_DEG,
  DEFAULT_FOV_RANGE_M,
  SpatialRaycastGrid,
  angleDiff,
  getBlockAABB,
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
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface Corner2D {
  x: number;
  z: number;
}

/**
 * Exact CPU 2D Visibility Polygon rendered into a 384x384 offscreen CanvasTexture
 * centered on the player. FULL_WALL and MID_COVER blocks cast FOV shadows; LOW_COVER does not.
 */
export class VisibilitySystem {
  public readonly maskHalfSize = 38;
  public readonly maskTexture: THREE.CanvasTexture;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly fullWallAABBs: AABB2D[] = [];
  private readonly midCoverAABBs: AABB2D[] = [];
  private readonly fullWallGrid: SpatialRaycastGrid;
  private readonly wallSegments: Segment2D[] = [];
  private readonly wallCorners: Corner2D[] = [];

  // Reusable scratch buffers to avoid per-frame allocations
  private readonly nearbySegments: Segment2D[] = [];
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

    for (const block of map.blocks) {
      if (block.coverType !== 'FULL_WALL' && block.coverType !== 'MID_COVER') continue;
      const b = getBlockAABB(block);
      this.fullWallAABBs.push(b);
      if (block.coverType === 'MID_COVER') {
        this.midCoverAABBs.push(b);
      }

      const addSeg = (ax: number, az: number, bx: number, bz: number) => {
        this.wallSegments.push({
          ax,
          az,
          bx,
          bz,
          minX: Math.min(ax, bx),
          maxX: Math.max(ax, bx),
          minZ: Math.min(az, bz),
          maxZ: Math.max(az, bz),
        });
      };

      addSeg(b.minX, b.minZ, b.maxX, b.minZ);
      addSeg(b.maxX, b.minZ, b.maxX, b.maxZ);
      addSeg(b.maxX, b.maxZ, b.minX, b.maxZ);
      addSeg(b.minX, b.maxZ, b.minX, b.minZ);

      this.wallCorners.push(
        { x: b.minX, z: b.minZ },
        { x: b.maxX, z: b.minZ },
        { x: b.maxX, z: b.maxZ },
        { x: b.minX, z: b.maxZ }
      );
    }

    this.fullWallGrid = new SpatialRaycastGrid(this.fullWallAABBs, map.bounds, 8);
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
    const minSearchX = originX - searchPad;
    const maxSearchX = originX + searchPad;
    const minSearchZ = originZ - searchPad;
    const maxSearchZ = originZ + searchPad;
    const searchPadSq = searchPad * searchPad;

    this.nearbySegments.length = 0;
    for (let i = 0; i < this.wallSegments.length; i++) {
      const s = this.wallSegments[i];
      if (
        s.maxX >= minSearchX &&
        s.minX <= maxSearchX &&
        s.maxZ >= minSearchZ &&
        s.minZ <= maxSearchZ
      ) {
        this.nearbySegments.push(s);
      }
    }

    this.relAngles.length = 0;
    const arcSteps = 36;
    for (let i = 0; i <= arcSteps; i++) {
      this.relAngles.push(-halfFov + (i / arcSteps) * (halfFov * 2));
    }

    for (let i = 0; i < this.wallCorners.length; i++) {
      const c = this.wallCorners[i];
      const dx = c.x - originX;
      const dz = c.z - originZ;
      if (dx * dx + dz * dz > searchPadSq) continue;
      const angle = Math.atan2(dz, dx);
      const rel = normalizeAngle(angle - aimYaw);
      if (rel >= -halfFov && rel <= halfFov) {
        this.relAngles.push(Math.max(-halfFov, rel - 0.0006));
        this.relAngles.push(rel);
        this.relAngles.push(Math.min(halfFov, rel + 0.0006));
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
    const padM = 0.08;
    for (let i = 0; i < this.midCoverAABBs.length; i++) {
      const b = this.midCoverAABBs[i];
      const clx = Math.max(b.minX, Math.min(originX, b.maxX));
      const clz = Math.max(b.minZ, Math.min(originZ, b.maxZ));
      const clDist = Math.hypot(clx - originX, clz - originZ);
      if (clDist > rangeM + 0.5) continue;

      const testPts: Array<[number, number]> = [
        [clx, clz],
        [b.minX, b.minZ],
        [b.maxX, b.minZ],
        [b.maxX, b.maxZ],
        [b.minX, b.maxZ],
      ];
      let visible = false;
      for (let p = 0; p < testPts.length; p++) {
        const px = testPts[p][0];
        const pz = testPts[p][1];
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
        const rx = (b.minX - padM - originX) * invMaskSpan + halfCanvas;
        const rz = (b.minZ - padM - originZ) * invMaskSpan + halfCanvas;
        const rw = (b.maxX - b.minX + padM * 2) * invMaskSpan;
        const rh = (b.maxZ - b.minZ + padM * 2) * invMaskSpan;
        ctx.fillRect(rx, rz, rw, rh);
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
    return this.fullWallGrid.hasEntityLOS(
      this.lastOriginX,
      this.lastOriginZ,
      wx,
      wz,
      0.42
    );
  }

  public getRelativeBearing(wx: number, wz: number): number {
    return angleDiff(this.lastAimYaw, Math.atan2(wz - this.lastOriginZ, wx - this.lastOriginX));
  }
}
