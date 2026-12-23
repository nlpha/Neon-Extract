import * as THREE from 'three';

export const AIM_PLANE_Y = 0.9;

const DEFAULT_CAMERA_FAR = 160;
const MAX_KICK_OFFSET_M = 0.26;
const KICK_DECAY_RATE = 22;

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public yaw = 0;

  private readonly targetPos = new THREE.Vector3();
  private readonly currentAnchor = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  // THREE.Plane uses normal · p + constant = 0, so y = AIM_PLANE_Y requires -AIM_PLANE_Y.
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -AIM_PLANE_Y);
  private readonly ndcVec = new THREE.Vector2();
  private readonly hitVec = new THREE.Vector3();
  private readonly projVec = new THREE.Vector3();

  private kickX = 0;
  private kickZ = 0;

  private readonly height = 20.5;
  private readonly horizontalDist = 14.0; // ~54.6 deg pitch; 26m+ skyscrapers pierce above frustum while 4.8-5.8m sheds sit below
  private _devZoom = 1.0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, DEFAULT_CAMERA_FAR);
    this.updateCameraTransform(1);
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public rotateYaw(deltaRad: number): void {
    this.yaw += deltaRad;
  }

  public setYaw(rad: number): void {
    if (Number.isFinite(rad)) {
      this.yaw = rad;
    }
  }

  public getAnchor(): { x: number; y: number; z: number } {
    return { x: this.currentAnchor.x, y: this.currentAnchor.y, z: this.currentAnchor.z };
  }

  public snapTo(x: number, z: number, elevationY = 0): void {
    this.currentAnchor.set(x, elevationY, z);
    this.targetPos.set(x, elevationY, z);
    this.kickX = 0;
    this.kickZ = 0;
    this.setAimElevationY(elevationY);
    this.updateCameraTransform(1);
  }

  public setAimElevationY(elevationY: number): void {
    this.aimPlane.constant = -(elevationY + AIM_PLANE_Y);
  }

  public setFreeCamTransform(anchorX: number, anchorZ: number, height: number, far?: number): void {
    this.currentAnchor.set(anchorX, 0, anchorZ);
    const scaledDist = height * (this.horizontalDist / this.height);
    const offsetX = Math.sin(this.yaw) * scaledDist;
    const offsetZ = Math.cos(this.yaw) * scaledDist;
    this.camera.position.set(anchorX + offsetX, height, anchorZ + offsetZ);
    this.camera.lookAt(anchorX, 0.8, anchorZ);

    if (far !== undefined && this.camera.far !== far) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }

  public get devZoom(): number {
    return this._devZoom;
  }

  public setDevZoom(mult: number): void {
    const clamped = Number.isFinite(mult) ? Math.max(0.6, Math.min(3.5, mult)) : 1.0;
    this._devZoom = clamped;
    const targetFar = Math.max(DEFAULT_CAMERA_FAR, Math.round(DEFAULT_CAMERA_FAR * clamped * 1.15));
    if (this.camera.far !== targetFar) {
      this.camera.far = targetFar;
      this.camera.updateProjectionMatrix();
    }
  }

  public resetProjectionFar(): void {
    const targetFar = Math.max(
      DEFAULT_CAMERA_FAR,
      Math.round(DEFAULT_CAMERA_FAR * this._devZoom * 1.15)
    );
    if (this.camera.far !== targetFar) {
      this.camera.far = targetFar;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Applies a brief, clamped directional recoil impulse opposite the shot vector.
   * Decays smoothly in ~80ms without drifting the underlying aim anchor.
   */
  public addRecoilKick(shotDirX: number, shotDirZ: number, magnitude: number): void {
    const len = Math.hypot(shotDirX, shotDirZ);
    if (len < 1e-4) return;
    this.kickX -= (shotDirX / len) * magnitude;
    this.kickZ -= (shotDirZ / len) * magnitude;
    this.clampKick();
  }

  public addDamageJolt(magnitude: number): void {
    const angle = Math.random() * Math.PI * 2;
    this.kickX += Math.cos(angle) * magnitude;
    this.kickZ += Math.sin(angle) * magnitude;
    this.clampKick();
  }

  private clampKick(): void {
    const len = Math.hypot(this.kickX, this.kickZ);
    if (len > MAX_KICK_OFFSET_M) {
      const scale = MAX_KICK_OFFSET_M / len;
      this.kickX *= scale;
      this.kickZ *= scale;
    }
  }

  public update(
    dtSec: number,
    playerX: number,
    playerZ: number,
    cursorWorldX: number,
    cursorWorldZ: number,
    playerElevationY = 0
  ): void {
    // Subtle cursor look-ahead clamped to 1.8m
    let lookDx = (cursorWorldX - playerX) * 0.14;
    let lookDz = (cursorWorldZ - playerZ) * 0.14;
    const lookLen = Math.hypot(lookDx, lookDz);
    if (lookLen > 1.8) {
      lookDx = (lookDx / lookLen) * 1.8;
      lookDz = (lookDz / lookLen) * 1.8;
    }

    this.setAimElevationY(playerElevationY);
    this.targetPos.set(playerX + lookDx, playerElevationY, playerZ + lookDz);
    const alpha = 1 - Math.exp(-12 * dtSec);
    const alphaY = 1 - Math.exp(-16 * dtSec);
    this.currentAnchor.x += (this.targetPos.x - this.currentAnchor.x) * alpha;
    this.currentAnchor.y += (this.targetPos.y - this.currentAnchor.y) * alphaY;
    this.currentAnchor.z += (this.targetPos.z - this.currentAnchor.z) * alpha;

    // Ensure far plane reaches the street level when viewing from high-altitude floors
    const minFar = Math.max(
      DEFAULT_CAMERA_FAR,
      Math.round((DEFAULT_CAMERA_FAR + Math.max(0, playerElevationY) * 1.45) * this._devZoom)
    );
    if (Math.abs(this.camera.far - minFar) > 8) {
      this.camera.far = minFar;
      this.camera.updateProjectionMatrix();
    }

    const kickDecay = Math.exp(-KICK_DECAY_RATE * dtSec);
    this.kickX *= kickDecay;
    this.kickZ *= kickDecay;
    if (Math.abs(this.kickX) < 1e-4) this.kickX = 0;
    if (Math.abs(this.kickZ) < 1e-4) this.kickZ = 0;

    this.updateCameraTransform(alpha);
  }

  private updateCameraTransform(_alpha: number): void {
    const effDist = this.horizontalDist * this._devZoom;
    const effHeight = this.height * this._devZoom;
    const offsetX = Math.sin(this.yaw) * effDist;
    const offsetZ = Math.cos(this.yaw) * effDist;
    const ax = this.currentAnchor.x + this.kickX;
    const ay = this.currentAnchor.y;
    const az = this.currentAnchor.z + this.kickZ;
    this.camera.position.set(ax + offsetX, ay + effHeight, az + offsetZ);
    this.camera.lookAt(ax, ay + 0.8, az);
  }

  public screenToAimPlane(clientX: number, clientY: number, width: number, height: number): { x: number; z: number } {
    this.ndcVec.set((clientX / width) * 2 - 1, -(clientY / height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndcVec, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.aimPlane, this.hitVec);
    if (!hit) return { x: this.currentAnchor.x, z: this.currentAnchor.z };
    return { x: hit.x, z: hit.z };
  }

  public screenToGround(clientX: number, clientY: number, width: number, height: number): { x: number; z: number } {
    return this.screenToAimPlane(clientX, clientY, width, height);
  }

  /**
   * Transforms WASD input (forward=+1 W / -1 S, right=+1 D / -1 A)
   * into world XZ vector relative to current camera yaw.
   */
  public transformWASD(forward: number, right: number): { moveX: number; moveZ: number } {
    if (forward === 0 && right === 0) return { moveX: 0, moveZ: 0 };
    // Camera looks toward (-sin(yaw), -cos(yaw))
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    // Screen right is (+cos(yaw), -sin(yaw))
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let mx = fwdX * forward + rightX * right;
    let mz = fwdZ * forward + rightZ * right;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    return { moveX: mx, moveZ: mz };
  }

  public projectToScreen(
    wx: number,
    wy: number,
    wz: number,
    width: number,
    height: number
  ): { x: number; y: number; inFront: boolean } {
    const v = this.projVec.set(wx, wy, wz);
    v.project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * width,
      y: (-v.y * 0.5 + 0.5) * height,
      inFront: v.z < 1.0,
    };
  }
}
