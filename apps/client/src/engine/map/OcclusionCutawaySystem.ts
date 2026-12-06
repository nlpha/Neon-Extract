import * as THREE from 'three';
import type { AABB2D } from '@neon-extract/shared';
import {
  segmentIntersectsAABB3D,
  type BorderWallEntry,
  type MergedBuildingEntry,
} from './MeshGeometryUtils.js';

export class OcclusionCutawaySystem {
  public readonly mergedBuildings: MergedBuildingEntry[] = [];
  public readonly borderWallEntries: BorderWallEntry[] = [];
  public sharedStencilMats: THREE.MeshStandardMaterial[] = [];
  public makeGhostMat: ((poolIdx: number, shadeIdx: number) => THREE.Material) | null = null;
  public makeGhostStencilMat: ((texIdx: number) => THREE.MeshStandardMaterial) | null = null;

  private readonly tmpAimLook = new THREE.Vector3();
  private readonly tmpCursorPoint = new THREE.Vector3();

  private evaluateStrictOcclusion(
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    b: AABB2D,
    height: number,
    fadeFactor: number,
    aimLookPoint?: THREE.Vector3,
    aimCursorPoint?: THREE.Vector3
  ): boolean {
    const basePad = 0.6;
    const hysteresis = fadeFactor > 0.05 ? 0.35 : 0;
    const effPad = basePad + hysteresis;

    const res = segmentIntersectsAABB3D(
      cameraPos,
      playerPos,
      b.minX - effPad,
      b.maxX + effPad,
      0,
      height,
      b.minZ - effPad,
      b.maxZ + effPad
    );

    if (res.hit && res.tmin < 0.95 && res.tmax > 0.02) {
      return true;
    }

    if (aimLookPoint) {
      const aimPad = 0.35 + hysteresis;
      const aimRes = segmentIntersectsAABB3D(
        cameraPos,
        aimLookPoint,
        b.minX - aimPad,
        b.maxX + aimPad,
        0,
        height,
        b.minZ - aimPad,
        b.maxZ + aimPad
      );
      if (aimRes.hit && aimRes.tmin < 0.96 && aimRes.tmax > 0.02) {
        return true;
      }
    }

    if (aimCursorPoint) {
      const curPad = 0.25 + hysteresis;
      const curRes = segmentIntersectsAABB3D(
        cameraPos,
        aimCursorPoint,
        b.minX - curPad,
        b.maxX + curPad,
        0,
        height,
        b.minZ - curPad,
        b.maxZ + curPad
      );
      if (curRes.hit && curRes.tmin < 0.96 && curRes.tmax > 0.02) {
        return true;
      }
    }

    if (
      cameraPos.y <= height + 1.5 &&
      cameraPos.x >= b.minX - 1.2 &&
      cameraPos.x <= b.maxX + 1.2 &&
      cameraPos.z >= b.minZ - 1.2 &&
      cameraPos.z <= b.maxZ + 1.2
    ) {
      return true;
    }

    return false;
  }

  private stepOcclusionFade(
    entry: { fadeFactor: number; holdTimerSec: number },
    occludes: boolean,
    dtSec: number,
    dampIn: number,
    dampOut: number
  ): number {
    let target = 0;
    if (occludes) {
      entry.holdTimerSec = 0.02;
      target = 1.0;
    } else if (entry.holdTimerSec > 0) {
      entry.holdTimerSec = Math.max(0, entry.holdTimerSec - dtSec);
      target = 1.0;
    }

    const damp = target > entry.fadeFactor ? dampIn : dampOut;
    let next = entry.fadeFactor + (target - entry.fadeFactor) * damp;
    if (next < 0.005 && target === 0) next = 0;
    else if (next > 0.995 && target === 1) next = 1;
    entry.fadeFactor = next;
    return next;
  }

  public updateCutaway(
    dtSec: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    aimTargetPos?: THREE.Vector3
  ): void {
    const dampIn = 1 - Math.exp(-12.0 * dtSec);
    const dampOut = 1 - Math.exp(-22.0 * dtSec);

    let hasAimLook = false;
    let hasCursorTarget = false;
    if (aimTargetPos) {
      const dx = aimTargetPos.x - playerPos.x;
      const dz = aimTargetPos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const step = Math.min(dist, 6.0);
        this.tmpAimLook.set(
          playerPos.x + (dx / dist) * step,
          0.9,
          playerPos.z + (dz / dist) * step
        );
        hasAimLook = true;
        if (dist <= 16.0) {
          this.tmpCursorPoint.set(aimTargetPos.x, 0.9, aimTargetPos.z);
          hasCursorTarget = true;
        }
      }
    }

    const aimLookPtr = hasAimLook ? this.tmpAimLook : undefined;
    const cursorPtr = hasCursorTarget ? this.tmpCursorPoint : undefined;

    for (let i = 0; i < this.mergedBuildings.length; i++) {
      const entry = this.mergedBuildings[i];
      let occludes = false;
      for (let w = 0; w < entry.wings.length; w++) {
        const wing = entry.wings[w];
        if (
          this.evaluateStrictOcclusion(
            cameraPos,
            playerPos,
            wing.aabb,
            wing.height,
            entry.fadeFactor,
            aimLookPtr,
            cursorPtr
          )
        ) {
          occludes = true;
          break;
        }
      }

      const fade = this.stepOcclusionFade(entry, occludes, dtSec, dampIn, dampOut);

      if (fade > 0.005) {
        if (!entry.isGhostVisible) {
          if (!entry.ghostMats && this.makeGhostMat) {
            entry.ghostMats = entry.poolKeys.map((k) => this.makeGhostMat!(k.poolIdx, k.shadeIdx));
          }
          if (entry.stencilMeshes.length > 0 && !entry.ghostStencilMats && this.makeGhostStencilMat) {
            entry.ghostStencilMats = entry.stencilMeshes.map((s) =>
              this.makeGhostStencilMat!(s.texIdx)
            );
          }
          if (entry.ghostMats) {
            entry.solidMesh.material = entry.ghostMats;
          }
          entry.solidMesh.receiveShadow = false;
          entry.solidMesh.renderOrder = 9;
          entry.prepassMesh.visible = true;
          if (entry.ghostStencilMats) {
            for (let s = 0; s < entry.stencilMeshes.length; s++) {
              entry.stencilMeshes[s].mesh.material = entry.ghostStencilMats[s];
              entry.stencilMeshes[s].mesh.receiveShadow = false;
              entry.stencilMeshes[s].mesh.renderOrder = 10;
            }
          }
          entry.isGhostVisible = true;
        }
        const opacity = 1.0 - 0.82 * fade;
        if (entry.ghostMats) {
          for (let m = 0; m < entry.ghostMats.length; m++) {
            entry.ghostMats[m].opacity = opacity;
          }
        }
        if (entry.ghostStencilMats) {
          for (let s = 0; s < entry.ghostStencilMats.length; s++) {
            entry.ghostStencilMats[s].opacity = opacity;
          }
        }
      } else {
        if (entry.isGhostVisible) {
          entry.prepassMesh.visible = false;
          entry.solidMesh.material = entry.opaqueMats;
          entry.solidMesh.receiveShadow = true;
          entry.solidMesh.renderOrder = 0;
          for (let s = 0; s < entry.stencilMeshes.length; s++) {
            const st = entry.stencilMeshes[s];
            st.mesh.material = this.sharedStencilMats[st.texIdx % this.sharedStencilMats.length];
            st.mesh.receiveShadow = true;
            st.mesh.renderOrder = 1;
          }
          entry.isGhostVisible = false;
        }
      }
    }

    for (const entry of this.borderWallEntries) {
      const occludes = this.evaluateStrictOcclusion(
        cameraPos,
        playerPos,
        entry.aabb,
        entry.height,
        entry.fadeFactor,
        aimLookPtr,
        cursorPtr
      );
      const fade = this.stepOcclusionFade(entry, occludes, dtSec, dampIn, dampOut);

      if (fade > 0.005) {
        if (!entry.isGhostVisible) {
          entry.opaqueMesh.visible = false;
          entry.ghostMesh.visible = true;
          entry.isGhostVisible = true;
        }
        const opacity = 1.0 - 0.82 * fade;
        entry.ghostMat.opacity = opacity;
        entry.ghostMat.depthWrite = opacity > 0.72;
      } else {
        if (entry.isGhostVisible) {
          entry.opaqueMesh.visible = true;
          entry.ghostMesh.visible = false;
          entry.isGhostVisible = false;
        }
      }
    }
  }

  public clear(): void {
    this.mergedBuildings.length = 0;
    this.borderWallEntries.length = 0;
    this.sharedStencilMats.length = 0;
    this.makeGhostMat = null;
    this.makeGhostStencilMat = null;
  }
}
