import * as THREE from 'three';
import { floorToElevationY, type AABB2D, type ElevatorSnapshot } from '@neon-extract/shared';
import {
  segmentIntersectsAABB3D,
  type BorderWallEntry,
  type ElevatorVisualEntry,
  type EnterableBuildingCutawayEntry,
  type EnterableWallTrimEntry,
  type MergedBuildingEntry,
  type SlidingDoorVisualEntry,
  type WalkableSkybridgeCutawayEntry,
} from './MeshGeometryUtils.js';

export class OcclusionCutawaySystem {
  public readonly mergedBuildings: MergedBuildingEntry[] = [];
  public readonly borderWallEntries: BorderWallEntry[] = [];
  public readonly enterableBuildings: EnterableBuildingCutawayEntry[] = [];
  public readonly walkableSkybridges: WalkableSkybridgeCutawayEntry[] = [];
  public readonly doorVisuals: SlidingDoorVisualEntry[] = [];
  public readonly elevatorVisuals: ElevatorVisualEntry[] = [];
  public doorOpenStates: boolean[] = [];
  public getOpaqueMat: ((poolIdx: number, shadeIdx: number) => THREE.Material) | null = null;
  public sharedStencilMats: THREE.MeshStandardMaterial[] = [];
  public makeGhostMat: ((poolIdx: number, shadeIdx: number) => THREE.Material) | null = null;
  public makeGhostStencilMat: ((texIdx: number) => THREE.MeshStandardMaterial) | null = null;

  private readonly tmpAimLook = new THREE.Vector3();
  private readonly tmpCursorPoint = new THREE.Vector3();
  private readonly scratchOccupiedBuildings = new Set<string>();
  private readonly scratchSkybridgeBuildings = new Set<string>();

  public syncElevators(snapshots: readonly ElevatorSnapshot[]): void {
    for (let i = 0; i < this.elevatorVisuals.length; i++) {
      const ev = this.elevatorVisuals[i];
      const snap = snapshots.find((s) => s.id === ev.shaftId);
      if (!snap) continue;
      ev.targetY = snap.y;
      ev.currentFloor = snap.currentFloor;
      ev.doorOpen = snap.doorOpen;
      ev.phase = snap.phase;
    }
  }

  public syncDoorStates(openStates: readonly boolean[]): void {
    const len = openStates.length;
    if (this.doorOpenStates.length !== len) {
      this.doorOpenStates = [...openStates];
    } else {
      for (let i = 0; i < len; i++) {
        this.doorOpenStates[i] = openStates[i];
      }
    }
    for (let i = 0; i < this.doorVisuals.length; i++) {
      const dv = this.doorVisuals[i];
      if (dv.doorIndex < len) {
        const nextOpen = openStates[dv.doorIndex];
        if (dv.isOpen !== nextOpen) {
          dv.isOpen = nextOpen;
          dv.openIndicatorMesh.visible = nextOpen;
          dv.closedIndicatorMesh.visible = !nextOpen;
        }
      }
    }
  }

  private evaluateStrictOcclusion(
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    b: AABB2D,
    baseY: number,
    topY: number,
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
      baseY,
      topY,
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
        baseY,
        topY,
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
        baseY,
        topY,
        b.minZ - curPad,
        b.maxZ + curPad
      );
      if (curRes.hit && curRes.tmin < 0.96 && curRes.tmax > 0.02) {
        return true;
      }
    }

    if (
      cameraPos.y >= baseY - 1.0 &&
      cameraPos.y <= topY + 1.5 &&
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

  private applyMergedBuildingFade(
    entry: MergedBuildingEntry,
    occludes: boolean,
    dtSec: number,
    dampIn: number,
    dampOut: number
  ): void {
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
    } else if (entry.isGhostVisible) {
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

  private isInsideLocalBox(
    px: number,
    pz: number,
    cx: number,
    cz: number,
    halfW: number,
    halfD: number,
    cos: number,
    sin: number,
    pad: number
  ): boolean {
    const relX = px - cx;
    const relZ = pz - cz;
    const lu = relX * cos - relZ * sin;
    const lv = relX * sin + relZ * cos;
    return Math.abs(lu) <= halfW + pad && Math.abs(lv) <= halfD + pad;
  }

  private shouldSliceEnterable0F(
    eb: EnterableBuildingCutawayEntry,
    playerPos: THREE.Vector3,
    aimTargetPos: THREE.Vector3 | undefined,
    hasWallLOS?: (x1: number, z1: number, x2: number, z2: number) => boolean
  ): boolean {
    const hyst = eb.slicedAtFloor === 0 ? 0.45 : 0;
    if (
      this.isInsideLocalBox(
        playerPos.x,
        playerPos.z,
        eb.cx,
        eb.cz,
        eb.halfW,
        eb.halfD,
        eb.cos,
        eb.sin,
        0.3 + hyst
      )
    ) {
      return true;
    }

    let aimDirX = 0;
    let aimDirZ = 0;
    let hasAimDir = false;
    if (aimTargetPos) {
      const adx = aimTargetPos.x - playerPos.x;
      const adz = aimTargetPos.z - playerPos.z;
      const aLen = Math.hypot(adx, adz);
      if (aLen > 0.2) {
        aimDirX = adx / aLen;
        aimDirZ = adz / aLen;
        hasAimDir = true;
      }
    }

    for (let i = 0; i < eb.exteriorDoors.length; i++) {
      const ed = eb.exteriorDoors[i];
      const isOpen = this.doorOpenStates[ed.doorIndex] ?? false;
      if (!isOpen) continue;

      const toDoorX = ed.x - playerPos.x;
      const toDoorZ = ed.z - playerPos.z;
      const dist = Math.hypot(toDoorX, toDoorZ);

      if (dist <= 1.75 + hyst) {
        return true;
      }

      if (hasAimDir && dist <= 16.5 + hyst) {
        const along = toDoorX * aimDirX + toDoorZ * aimDirZ;
        if (along <= 0) continue;
        const inwardDot = aimDirX * ed.inwardNx + aimDirZ * ed.inwardNz;
        if (inwardDot < 0.16) continue;
        const perp = Math.abs(toDoorX * aimDirZ - toDoorZ * aimDirX);
        if (perp > ed.halfWidth + 0.35 + hyst * 0.5) continue;
        if (
          hasWallLOS &&
          !hasWallLOS(
            playerPos.x,
            playerPos.z,
            ed.x - ed.inwardNx * 0.55,
            ed.z - ed.inwardNz * 0.55
          )
        ) {
          continue;
        }
        return true;
      }
    }

    return false;
  }

  private updateWallStubs(
    wallEntries: EnterableWallTrimEntry[],
    active: boolean,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3
  ): void {
    for (let w = 0; w < wallEntries.length; w++) {
      const we = wallEntries[w];
      let trim = false;
      if (active) {
        const pad = we.isTrimmed ? 0.65 : 0.42;
        const res = segmentIntersectsAABB3D(
          cameraPos,
          playerPos,
          we.aabb.minX - pad,
          we.aabb.maxX + pad,
          we.baseY,
          we.baseY + we.height,
          we.aabb.minZ - pad,
          we.aabb.maxZ + pad
        );
        trim = res.hit && res.tmin < 0.94 && res.tmax > 0.02;
      }
      if (we.isTrimmed !== trim) {
        we.isTrimmed = trim;
        we.fullMesh.visible = !trim;
        we.stubMesh.visible = trim;
      }
    }
  }

  private hasOccludingWing(
    entry: MergedBuildingEntry,
    baseY: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    aimLookPtr?: THREE.Vector3,
    cursorPtr?: THREE.Vector3
  ): boolean {
    for (let w = 0; w < entry.wings.length; w++) {
      const wing = entry.wings[w];
      if (
        this.evaluateStrictOcclusion(
          cameraPos,
          playerPos,
          wing.aabb,
          baseY,
          wing.height,
          entry.fadeFactor,
          aimLookPtr,
          cursorPtr
        )
      ) {
        return true;
      }
    }
    return false;
  }

  public updateCutaway(
    dtSec: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    aimTargetPos?: THREE.Vector3,
    hasWallLOS?: (x1: number, z1: number, x2: number, z2: number) => boolean,
    playerFloor = 0,
    playerElevY?: number,
    ridingElevatorId?: string | null
  ): void {
    const dampIn = 1 - Math.exp(-12.0 * dtSec);
    const dampOut = 1 - Math.exp(-22.0 * dtSec);
    const doorDamp = 1 - Math.exp(-16.0 * dtSec);
    const elevYDamp = 1 - Math.exp(-20.0 * dtSec);
    const effPlayerElevY = playerElevY ?? floorToElevationY(playerFloor);

    // Animate physical elevator cabs, cab doors, and per-floor landing shaft doors
    let ridingBuildingId: string | null = null;
    for (let i = 0; i < this.elevatorVisuals.length; i++) {
      const ev = this.elevatorVisuals[i];
      if (ridingElevatorId && ev.shaftId === ridingElevatorId) {
        ridingBuildingId = ev.buildingId;
      }
      if (Math.abs(ev.targetY - ev.currentY) > 1e-4) {
        ev.currentY += (ev.targetY - ev.currentY) * elevYDamp;
        if (Math.abs(ev.targetY - ev.currentY) < 0.005) ev.currentY = ev.targetY;
      }
      ev.cabGroup.position.y = ev.currentY;

      const cabOpen = ev.doorOpen;
      ev.cabLeftLeaf.position
        .copy(ev.cabLeftClosedPos)
        .addScaledVector(ev.cabSlideAxis, -ev.cabSlideDist * cabOpen);
      ev.cabRightLeaf.position
        .copy(ev.cabRightClosedPos)
        .addScaledVector(ev.cabSlideAxis, ev.cabSlideDist * cabOpen);

      for (let li = 0; li < ev.landings.length; li++) {
        const ld = ev.landings[li];
        const isDockedHere =
          ev.currentFloor === ld.floor &&
          (ev.phase === 'IDLE_OPEN' || ev.phase === 'OPENING' || ev.phase === 'CLOSING');
        const targetOpen = isDockedHere ? ev.doorOpen : 0;
        if (Math.abs(targetOpen - ld.progress) > 1e-4) {
          ld.progress += (targetOpen - ld.progress) * doorDamp;
          if (Math.abs(targetOpen - ld.progress) < 0.004) ld.progress = targetOpen;
        }
        ld.leftLeaf.position
          .copy(ld.leftClosedPos)
          .addScaledVector(ld.slideAxis, -ld.slideDist * ld.progress);
        ld.rightLeaf.position
          .copy(ld.rightClosedPos)
          .addScaledVector(ld.slideAxis, ld.slideDist * ld.progress);
        const showReady = ev.phase === 'IDLE_OPEN' && ev.currentFloor === ld.floor;
        ld.openIndicator.visible = showReady;
        ld.busyIndicator.visible = !showReady;
      }
    }

    for (let i = 0; i < this.doorVisuals.length; i++) {
      const dv = this.doorVisuals[i];
      const target = dv.isOpen ? 1 : 0;
      if (Math.abs(target - dv.progress) > 1e-4) {
        let next = dv.progress + (target - dv.progress) * doorDamp;
        if (Math.abs(target - next) < 0.004) next = target;
        dv.progress = next;
        dv.leafMesh.position.set(
          dv.closedX + (dv.openX - dv.closedX) * next,
          dv.baseY,
          dv.closedZ + (dv.openZ - dv.closedZ) * next
        );
        dv.leafMesh.scale.z = 1.0 - 0.18 * next;
      }
    }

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
          effPlayerElevY + 0.9,
          playerPos.z + (dz / dist) * step
        );
        hasAimLook = true;
        if (dist <= 16.0) {
          this.tmpCursorPoint.set(aimTargetPos.x, effPlayerElevY + 0.9, aimTargetPos.z);
          hasCursorTarget = true;
        }
      }
    }

    const aimLookPtr = hasAimLook ? this.tmpAimLook : undefined;
    const cursorPtr = hasCursorTarget ? this.tmpCursorPoint : undefined;

    for (let i = 0; i < this.mergedBuildings.length; i++) {
      const entry = this.mergedBuildings[i];
      const occludes = this.hasOccludingWing(
        entry,
        0,
        cameraPos,
        playerPos,
        aimLookPtr,
        cursorPtr
      );
      this.applyMergedBuildingFade(entry, occludes, dtSec, dampIn, dampOut);
    }

    const directlyOccupiedBuildingIds = this.scratchOccupiedBuildings;
    const activeSkybridgeBuildingIds = this.scratchSkybridgeBuildings;
    directlyOccupiedBuildingIds.clear();
    activeSkybridgeBuildingIds.clear();

    if (playerFloor > 0) {
      for (const eb of this.enterableBuildings) {
        const tier = eb.floorTiers.find((t) => t.floor === playerFloor);
        if (
          tier &&
          this.isInsideLocalBox(
            playerPos.x,
            playerPos.z,
            tier.cx,
            tier.cz,
            tier.halfW,
            tier.halfD,
            tier.cos,
            tier.sin,
            1.6
          )
        ) {
          directlyOccupiedBuildingIds.add(eb.buildingId);
          for (const partnerId of eb.skybridgePartnerIdsByFloor.get(playerFloor) ?? []) {
            activeSkybridgeBuildingIds.add(partnerId);
          }
        }
      }
      for (const wsb of this.walkableSkybridges) {
        if (wsb.floor !== playerFloor) continue;
        const onBridge = this.isInsideLocalBox(
          playerPos.x,
          playerPos.z,
          wsb.cx,
          wsb.cz,
          wsb.halfW,
          wsb.halfD,
          wsb.cos,
          wsb.sin,
          2.0
        );
        if (
          onBridge ||
          directlyOccupiedBuildingIds.has(wsb.fromBuildingId) ||
          directlyOccupiedBuildingIds.has(wsb.toBuildingId)
        ) {
          activeSkybridgeBuildingIds.add(wsb.fromBuildingId);
          activeSkybridgeBuildingIds.add(wsb.toBuildingId);
        }
      }
    }

    for (let i = 0; i < this.enterableBuildings.length; i++) {
      const eb = this.enterableBuildings[i];
      const isRidingThisBuilding = ridingBuildingId === eb.buildingId;
      let sliceFloor: number | null = null;
      if (isRidingThisBuilding) {
        sliceFloor = Math.max(0, Math.floor((effPlayerElevY + 0.6) / 3.8));
      } else if (playerFloor === 0) {
        if (this.shouldSliceEnterable0F(eb, playerPos, aimTargetPos, hasWallLOS)) {
          sliceFloor = 0;
        }
      } else if (
        directlyOccupiedBuildingIds.has(eb.buildingId) ||
        activeSkybridgeBuildingIds.has(eb.buildingId)
      ) {
        if (eb.floorTiers.some((t) => t.floor === playerFloor)) {
          sliceFloor = playerFloor;
        }
      }

      eb.slicedAtFloor = sliceFloor;
      const sliceElevY = isRidingThisBuilding
        ? effPlayerElevY
        : sliceFloor !== null
          ? floorToElevationY(sliceFloor)
          : null;

      for (const tier of eb.floorTiers) {
        if (isRidingThisBuilding) {
          tier.tierGroup.visible = tier.elevationY <= effPlayerElevY + 1.8;
          tier.ceilingCapGroup.visible = tier.ceilingY < effPlayerElevY - 0.6;
          this.updateWallStubs(tier.wallEntries, false, cameraPos, playerPos);
        } else if (sliceFloor !== null) {
          tier.tierGroup.visible = tier.floor <= sliceFloor;
          tier.ceilingCapGroup.visible = tier.floor < sliceFloor;
          const trimWalls =
            tier.floor === sliceFloor &&
            this.isInsideLocalBox(
              playerPos.x,
              playerPos.z,
              tier.cx,
              tier.cz,
              tier.halfW,
              tier.halfD,
              tier.cos,
              tier.sin,
              1.4
            );
          this.updateWallStubs(tier.wallEntries, trimWalls, cameraPos, playerPos);
        } else {
          tier.tierGroup.visible = true;
          tier.ceilingCapGroup.visible = true;
          this.updateWallStubs(tier.wallEntries, false, cameraPos, playerPos);
        }
      }

      for (const seg of eb.shaftSegments) {
        const keepSupportingShaft = isRidingThisBuilding
          ? seg.topY <= effPlayerElevY - 0.8
          : sliceElevY === null || seg.baseY < sliceElevY - 0.15;
        if (!keepSupportingShaft) {
          seg.shell.solidMesh.visible = false;
          seg.shell.prepassMesh.visible = false;
          if (seg.shadowMesh) seg.shadowMesh.visible = false;
        } else {
          seg.shell.solidMesh.visible = true;
          if (seg.shadowMesh) seg.shadowMesh.visible = true;
          if (sliceFloor !== null) {
            this.applyMergedBuildingFade(seg.shell, false, dtSec, dampIn, dampOut);
          } else {
            const occludes = this.hasOccludingWing(
              seg.shell,
              seg.baseY,
              cameraPos,
              playerPos,
              aimLookPtr,
              cursorPtr
            );
            this.applyMergedBuildingFade(seg.shell, occludes, dtSec, dampIn, dampOut);
          }
        }
      }

      // Show moving cab & vertical shaft interior whenever the building is sliced or player is riding it
      const showElevatorInterior = isRidingThisBuilding || sliceFloor !== null;
      for (let ei = 0; ei < this.elevatorVisuals.length; ei++) {
        const ev = this.elevatorVisuals[ei];
        if (ev.buildingId !== eb.buildingId) continue;
        ev.cabGroup.visible = showElevatorInterior;
        ev.shaftInteriorGroup.visible = isRidingThisBuilding;
      }
    }

    for (const wsb of this.walkableSkybridges) {
      const sliceBridge =
        playerFloor === wsb.floor &&
        (activeSkybridgeBuildingIds.has(wsb.fromBuildingId) ||
          activeSkybridgeBuildingIds.has(wsb.toBuildingId));
      wsb.isSliced = sliceBridge;
      wsb.roofMesh.visible = !sliceBridge;
      const playerNearBridge =
        sliceBridge &&
        this.isInsideLocalBox(
          playerPos.x,
          playerPos.z,
          wsb.cx,
          wsb.cz,
          wsb.halfW,
          wsb.halfD,
          wsb.cos,
          wsb.sin,
          2.2
        );
      this.updateWallStubs(wsb.wallEntries, playerNearBridge, cameraPos, playerPos);
    }

    for (const entry of this.borderWallEntries) {
      const occludes = this.evaluateStrictOcclusion(
        cameraPos,
        playerPos,
        entry.aabb,
        0,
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
      } else if (entry.isGhostVisible) {
        entry.opaqueMesh.visible = true;
        entry.ghostMesh.visible = false;
        entry.isGhostVisible = false;
      }
    }
  }

  public clear(): void {
    this.mergedBuildings.length = 0;
    this.borderWallEntries.length = 0;
    this.enterableBuildings.length = 0;
    this.walkableSkybridges.length = 0;
    this.doorVisuals.length = 0;
    this.elevatorVisuals.length = 0;
    this.doorOpenStates.length = 0;
    this.getOpaqueMat = null;
    this.sharedStencilMats.length = 0;
    this.makeGhostMat = null;
    this.makeGhostStencilMat = null;
  }
}
