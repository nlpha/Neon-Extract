import * as THREE from 'three';
import {
  SpatialRaycastGrid,
  WEAPON_MUZZLE_OFFSET_M,
  collectMapFloors,
  doorToColliderBlock,
  floorToElevationY,
  getBlockAABB,
  type AABB2D,
  type MapDefinition,
  type MapDoor,
} from '@neon-extract/shared';
import { AIM_PLANE_Y } from './CameraController.js';

/**
 * Renders crisp ribbon laser aim line from muzzle to cursor and displays a crimson
 * obstruction 'X' whenever LOW_COVER or FULL_WALL blocks the shot line.
 * Uses flat horizontal ribbon meshes so lines remain unbroken at lo-fi render scales.
 */
export class AimIndicator {
  public readonly group = new THREE.Group();
  private readonly solidGrids = new Map<number, SpatialRaycastGrid>();
  private readonly doors: readonly MapDoor[];

  private readonly clearLine: THREE.Mesh;
  private readonly blockedLine: THREE.Mesh;
  private readonly cursorRing: THREE.Mesh;
  private readonly obstructX: THREE.Group;

  constructor(map: MapDefinition) {
    this.doors = map.doors ?? [];
    const aabbsByFloor = new Map<number, AABB2D[]>();
    for (const fl of collectMapFloors(map)) {
      aabbsByFloor.set(fl, []);
    }
    for (const b of map.blocks) {
      if (b.coverType !== 'DECOR_ONLY' && b.coverType !== 'LOW_OBSTACLE') {
        const fl = b.floor ?? 0;
        const list = aabbsByFloor.get(fl) ?? [];
        list.push(getBlockAABB(b));
        aabbsByFloor.set(fl, list);
      }
    }
    for (const d of this.doors) {
      const list = aabbsByFloor.get(d.floor) ?? [];
      list.push(getBlockAABB(doorToColliderBlock(d)));
      aabbsByFloor.set(d.floor, list);
    }
    for (const [fl, aabbs] of aabbsByFloor) {
      this.solidGrids.set(fl, new SpatialRaycastGrid(aabbs, map.bounds, 8));
    }
    for (const d of this.doors) {
      this.solidGrids.get(d.floor)?.setItemEnabled(d.id, !d.initiallyOpen);
    }

    const clearGeo = new THREE.PlaneGeometry(1, 0.04);
    clearGeo.rotateX(-Math.PI / 2);
    this.clearLine = new THREE.Mesh(
      clearGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff2e4c,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
      })
    );
    this.clearLine.frustumCulled = false;
    this.clearLine.renderOrder = 18;

    const blockedGeo = new THREE.PlaneGeometry(1, 0.032);
    blockedGeo.rotateX(-Math.PI / 2);
    this.blockedLine = new THREE.Mesh(
      blockedGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff2e4c,
        transparent: true,
        opacity: 0.28,
        depthTest: false,
        side: THREE.DoubleSide,
      })
    );
    this.blockedLine.frustumCulled = false;
    this.blockedLine.renderOrder = 19;

    const ringGeo = new THREE.RingGeometry(0.22, 0.3, 16);
    ringGeo.rotateX(-Math.PI / 2);
    this.cursorRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xd2dae2,
        side: THREE.DoubleSide,
        depthTest: false,
      })
    );
    this.cursorRing.renderOrder = 20;

    this.obstructX = new THREE.Group();
    const xMat = new THREE.MeshBasicMaterial({
      color: 0xff2e4c,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    const barGeo1 = new THREE.PlaneGeometry(0.68, 0.055);
    barGeo1.rotateX(-Math.PI / 2);
    const l1 = new THREE.Mesh(barGeo1, xMat);
    l1.rotation.y = Math.PI / 4;
    l1.frustumCulled = false;
    l1.renderOrder = 20;

    const barGeo2 = new THREE.PlaneGeometry(0.68, 0.055);
    barGeo2.rotateX(-Math.PI / 2);
    const l2 = new THREE.Mesh(barGeo2, xMat);
    l2.rotation.y = -Math.PI / 4;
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
    cursorZ: number,
    activeFloor = 0
  ): void {
    const dx = Math.cos(aimYaw);
    const dz = Math.sin(aimYaw);
    const muzzleX = playerX + dx * WEAPON_MUZZLE_OFFSET_M;
    const muzzleZ = playerZ + dz * WEAPON_MUZZLE_OFFSET_M;

    const playerToCursorDist = Math.hypot(cursorX - playerX, cursorZ - playerZ);
    const rayDist = Math.max(0, playerToCursorDist - WEAPON_MUZZLE_OFFSET_M);
    const grid = this.solidGrids.get(activeFloor) ?? this.solidGrids.get(0)!;

    const muzzleBlocked = grid.castBulletRay(
      playerX,
      playerZ,
      dx,
      dz,
      WEAPON_MUZZLE_OFFSET_M
    );
    const hit =
      muzzleBlocked ??
      (rayDist > 1e-4
        ? grid.castBulletRay(muzzleX, muzzleZ, dx, dz, rayDist)
        : null);

    const y = floorToElevationY(activeFloor) + AIM_PLANE_Y;
    this.cursorRing.position.set(cursorX, y, cursorZ);

    if (hit) {
      this.clearLine.visible = true;
      this.positionRibbon(this.clearLine, muzzleX, y, muzzleZ, hit.x, hit.z);
      this.positionRibbon(this.blockedLine, hit.x, y, hit.z, cursorX, cursorZ);
      this.blockedLine.visible = true;
      this.obstructX.visible = true;
      this.obstructX.position.set(hit.x, y, hit.z);
      (this.cursorRing.material as THREE.MeshBasicMaterial).color.setHex(0xff2e4c);
    } else {
      if (playerToCursorDist <= WEAPON_MUZZLE_OFFSET_M) {
        this.clearLine.visible = false;
      } else {
        this.clearLine.visible = true;
        this.positionRibbon(this.clearLine, muzzleX, y, muzzleZ, cursorX, cursorZ);
      }
      this.blockedLine.visible = false;
      this.obstructX.visible = false;
      (this.cursorRing.material as THREE.MeshBasicMaterial).color.setHex(0xd2dae2);
    }
  }

  private positionRibbon(
    mesh: THREE.Mesh,
    x1: number,
    y: number,
    z1: number,
    x2: number,
    z2: number
  ): void {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    mesh.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
    mesh.rotation.y = -Math.atan2(dz, dx);
    mesh.scale.set(Math.max(len, 1e-4), 1, 1);
  }

  public syncDoorStates(openStates: readonly boolean[]): void {
    const len = Math.min(this.doors.length, openStates.length);
    for (let i = 0; i < len; i++) {
      const d = this.doors[i];
      this.solidGrids.get(d.floor)?.setItemEnabled(d.id, !openStates[i]);
    }
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) m.dispose();
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
