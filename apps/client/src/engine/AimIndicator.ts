import * as THREE from 'three';
import {
  WEAPON_MUZZLE_OFFSET_M,
  castBulletRay,
  getBlockAABB,
  type AABB2D,
  type MapDefinition,
} from '@neon-extract/shared';
import { AIM_PLANE_Y } from './CameraController.js';

/**
 * Renders subtle laser aim line from muzzle to cursor and displays a crisp
 * red obstruction 'X' whenever LOW_COVER or FULL_WALL blocks the shot line.
 */
export class AimIndicator {
  public readonly group = new THREE.Group();
  private readonly solidAABBs: AABB2D[] = [];

  private readonly clearLine: THREE.Line;
  private readonly blockedLine: THREE.Line;
  private readonly cursorRing: THREE.Mesh;
  private readonly obstructX: THREE.Group;

  constructor(map: MapDefinition) {
    for (const b of map.blocks) {
      if (b.coverType !== 'DECOR_ONLY') {
        this.solidAABBs.push(getBlockAABB(b));
      }
    }

    const clearGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(1, 0, 0),
    ]);
    this.clearLine = new THREE.Line(
      clearGeo,
      new THREE.LineBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.45 })
    );
    this.clearLine.frustumCulled = false;

    const blockedGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(1, 0, 0),
    ]);
    this.blockedLine = new THREE.Line(
      blockedGeo,
      new THREE.LineBasicMaterial({
        color: 0xff3355,
        transparent: true,
        opacity: 0.35,
        depthTest: false,
      })
    );
    this.blockedLine.frustumCulled = false;
    this.blockedLine.renderOrder = 19;

    const ringGeo = new THREE.RingGeometry(0.22, 0.3, 16);
    ringGeo.rotateX(-Math.PI / 2);
    this.cursorRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        side: THREE.DoubleSide,
        depthTest: false,
      })
    );
    this.cursorRing.renderOrder = 20;

    this.obstructX = new THREE.Group();
    const xMat = new THREE.LineBasicMaterial({ color: 0xff2244, depthTest: false });
    const l1 = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.32, 0, -0.32),
        new THREE.Vector3(0.32, 0, 0.32),
      ]),
      xMat
    );
    l1.frustumCulled = false;
    l1.renderOrder = 20;
    const l2 = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.32, 0, 0.32),
        new THREE.Vector3(0.32, 0, -0.32),
      ]),
      xMat
    );
    l2.frustumCulled = false;
    l2.renderOrder = 20;
    this.obstructX.add(l1, l2);
    this.obstructX.renderOrder = 20;
    this.obstructX.visible = false;

    this.group.add(this.clearLine, this.blockedLine, this.cursorRing, this.obstructX);
  }

  public update(
    playerX: number,
    playerZ: number,
    aimYaw: number,
    cursorX: number,
    cursorZ: number
  ): void {
    const dx = Math.cos(aimYaw);
    const dz = Math.sin(aimYaw);
    const muzzleX = playerX + dx * WEAPON_MUZZLE_OFFSET_M;
    const muzzleZ = playerZ + dz * WEAPON_MUZZLE_OFFSET_M;

    const playerToCursorDist = Math.hypot(cursorX - playerX, cursorZ - playerZ);
    const rayDist = Math.max(0, playerToCursorDist - WEAPON_MUZZLE_OFFSET_M);

    const muzzleBlocked = castBulletRay(
      playerX,
      playerZ,
      dx,
      dz,
      WEAPON_MUZZLE_OFFSET_M,
      this.solidAABBs
    );
    const hit =
      muzzleBlocked ??
      (rayDist > 1e-4
        ? castBulletRay(muzzleX, muzzleZ, dx, dz, rayDist, this.solidAABBs)
        : null);

    const y = AIM_PLANE_Y;
    this.cursorRing.position.set(cursorX, y, cursorZ);

    if (hit) {
      this.clearLine.visible = true;
      this.setLineEndpoints(this.clearLine, muzzleX, y, muzzleZ, hit.x, y, hit.z);
      this.setLineEndpoints(this.blockedLine, hit.x, y, hit.z, cursorX, y, cursorZ);
      this.blockedLine.visible = true;
      this.obstructX.visible = true;
      this.obstructX.position.set(hit.x, y, hit.z);
      (this.cursorRing.material as THREE.MeshBasicMaterial).color.setHex(0xff3355);
    } else {
      if (playerToCursorDist <= WEAPON_MUZZLE_OFFSET_M) {
        this.clearLine.visible = false;
      } else {
        this.clearLine.visible = true;
        this.setLineEndpoints(this.clearLine, muzzleX, y, muzzleZ, cursorX, y, cursorZ);
      }
      this.blockedLine.visible = false;
      this.obstructX.visible = false;
      (this.cursorRing.material as THREE.MeshBasicMaterial).color.setHex(0x00f0ff);
    }
  }

  private setLineEndpoints(
    line: THREE.Line,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ): void {
    const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, x1, y1, z1);
    pos.setXYZ(1, x2, y2, z2);
    pos.needsUpdate = true;
  }
}
