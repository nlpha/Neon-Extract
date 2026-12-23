import { getBlockOBB, type OBB2D } from '../geometry.js';
import {
  floorToElevationY,
  type BoulevardCorridor,
  type CityBlock,
  type CivicPlaza,
  type CorpTheme,
  type EnterableBuilding,
  type EnterableCore,
  type EnterableFloorPlan,
  type EnterableTransitShaft,
  type EnterableUpperWing,
  type MapColliderBlock,
  type MapDoor,
  type Skybridge,
} from '../mapSchema.js';
import { chooseFloorVariant, type CoreLocalPlacement, type SkybridgePortalSlot } from './floorVariants.js';
import { randRange, round2, type Rng } from './primitives.js';
import { toWorld } from './population/placement.js';
import {
  BLAST_DOOR_W,
  CEILING_H,
  SKYBRIDGE_CLEAR_W,
  SKYBRIDGE_PARAPET_T,
  computeCirculationLayout,
  getLocalFrameFaces,
  type CarveEnterableResult,
  type ExteriorEntranceSpec,
} from './enterable/enterableHelpers.js';
import {
  collectBlockCandidates,
  findExteriorEntrances,
  pairWalkableHighSkybridges,
  selectHotSpotClusters,
} from './enterable/enterableCandidates.js';
import { emitEnterableFloor } from './enterable/enterableFloorEmitter.js';

export { getLocalFrameFaces, type CarveEnterableResult };

export function carveEnterableBuildings(
  cityBlocks: readonly CityBlock[],
  plazas: readonly CivicPlaza[],
  boulevards: readonly BoulevardCorridor[],
  rng: Rng,
  blocks: MapColliderBlock[],
  corpTheme?: CorpTheme
): CarveEnterableResult {
  const candidates = collectBlockCandidates(cityBlocks, plazas, boulevards, blocks, rng);

  const precomputedEntrances = new Map<
    string,
    { entrances: ExteriorEntranceSpec[]; clearCoverIds: Set<string>; plan0F: ReturnType<typeof chooseFloorVariant> }
  >();
  for (const cand of candidates) {
    const hw = cand.width * 0.5;
    const hd = cand.depth * 0.5;
    const wingIdSet = new Set(cand.wings.map((w) => w.id));
    const outsideWalls: OBB2D[] = [];
    const outsideCovers: Array<{ id: string; obb: OBB2D }> = [];
    for (const blk of blocks) {
      if (wingIdSet.has(blk.id) || cand.displacedCoverIds.has(blk.id)) continue;
      if (blk.coverType === 'DECOR_ONLY') continue;
      if (
        Math.hypot(blk.x - cand.frame.cx, blk.z - cand.frame.cz) >
        Math.hypot(hw, hd) + Math.max(blk.width, blk.depth) + 12
      ) {
        continue;
      }
      const obb = getBlockOBB(blk);
      if (blk.coverType === 'FULL_WALL') outsideWalls.push(obb);
      else outsideCovers.push({ id: blk.id, obb });
    }

    const plan0F = chooseFloorVariant({
      floor: 0,
      width: cand.width,
      depth: cand.depth,
      role: cand.role,
      corpTheme,
      core: cand.coreInBase,
      rng,
    });
    const clearCoverIds = new Set<string>(cand.displacedCoverIds);
    const entrances = findExteriorEntrances(
      cand.frame,
      cand.width,
      cand.depth,
      cand.role,
      outsideWalls,
      outsideCovers,
      plan0F.preferredDoorSlots,
      clearCoverIds
    );
    if (entrances.length >= 2) {
      precomputedEntrances.set(cand.idKey, { entrances, clearCoverIds, plan0F });
    }
  }

  const validCandKeys = new Set(precomputedEntrances.keys());
  const validCandidates = candidates.filter((c) => validCandKeys.has(c.idKey));
  const selected = selectHotSpotClusters(validCandidates);

  const highSkybridgePairings = pairWalkableHighSkybridges(
    selected,
    validCandidates,
    validCandKeys,
    blocks,
    rng
  );

  const highFloorOverrideByIdx = new Map<number, number>();
  const skybridgePortalsByIdx = new Map<number, Array<SkybridgePortalSlot & { pairIdx: number; end: 'A' | 'B' }>>();
  highSkybridgePairings.forEach((pair, pIdx) => {
    highFloorOverrideByIdx.set(pair.candAIdx, pair.sharedFloor);
    highFloorOverrideByIdx.set(pair.candBIdx, pair.sharedFloor);
    const listA = skybridgePortalsByIdx.get(pair.candAIdx) ?? [];
    listA.push({ side: pair.sideA, offsetAlong: pair.offsetA, width: BLAST_DOOR_W, pairIdx: pIdx, end: 'A' });
    skybridgePortalsByIdx.set(pair.candAIdx, listA);
    const listB = skybridgePortalsByIdx.get(pair.candBIdx) ?? [];
    listB.push({ side: pair.sideB, offsetAlong: pair.offsetB, width: BLAST_DOOR_W, pairIdx: pIdx, end: 'B' });
    skybridgePortalsByIdx.set(pair.candBIdx, listB);
  });

  const allRemoveIds = new Set<string>();
  for (const cand of selected) {
    for (const w of cand.wings) allRemoveIds.add(w.id);
    const pre = precomputedEntrances.get(cand.idKey)!;
    for (const cid of pre.clearCoverIds) allRemoveIds.add(cid);
  }
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (allRemoveIds.has(blocks[i].id)) {
      blocks.splice(i, 1);
    }
  }

  const enterableBuildings: EnterableBuilding[] = [];
  const allDoors: MapDoor[] = [];
  const allTransits: EnterableTransitShaft[] = [];
  const lootSpawns: Array<{ x: number; z: number; tier: 1 | 2 | 3; floor?: number }> = [];
  const ebIdBySelectedIdx = new Map<number, string>();
  const skybridgeDoorIdsByPair = new Map<number, { doorA?: string; doorB?: string }>();

  for (let bIdx = 0; bIdx < selected.length; bIdx++) {
    const cand = selected[bIdx];
    const pre = precomputedEntrances.get(cand.idKey);
    if (!pre) continue;

    const { cityBlock: cb, frame, width, depth, role, primaryTower, coreInBase } = cand;
    const ebId = `ent_${cb.id}_${bIdx + 1}`;
    ebIdBySelectedIdx.set(bIdx, ebId);
    const idPrefix = cb.archetype === 'COMPOUND' ? `${cb.id}_hq_ent${bIdx + 1}` : `${cb.id}_bldg_ent${bIdx + 1}`;

    let highFloor: number | null = null;
    const forcedHigh = highFloorOverrideByIdx.get(bIdx);
    if (forcedHigh !== undefined) {
      highFloor = forcedHigh;
    } else if (role !== 'WAREHOUSE' && coreInBase !== null && primaryTower && primaryTower.topY >= 58.0) {
      const maxPossible = Math.min(36, Math.floor((primaryTower.topY - 5.0) / CEILING_H));
      if (maxPossible >= 14) {
        const minRoll = maxPossible >= 24 ? 24 : Math.max(14, maxPossible - 3);
        highFloor = Math.round(randRange(rng, minRoll, maxPossible));
      }
    }

    const canFitDualCoreChambers = coreInBase !== null && coreInBase.w >= 8.0 && coreInBase.d >= 7.2;
    const allWingsSupport1F = cand.wings.every((w) => w.visualHeight >= 8.8);
    const towerSupports1F = primaryTower !== null && primaryTower.topY >= 12.0;
    const has1F =
      role !== 'WAREHOUSE' &&
      coreInBase !== null &&
      (allWingsSupport1F || towerSupports1F) &&
      (highFloor === null || canFitDualCoreChambers);
    const fullFootprint1F = allWingsSupport1F;

    const buildingFloorNums: number[] = [0];
    if (has1F) buildingFloorNums.push(1);
    if (highFloor !== null) buildingFloorNums.push(highFloor);

    const hasElevator = highFloor !== null;
    const hasStairs = has1F;
    const maxWingTopY = cand.wings.reduce((m, w) => Math.max(m, w.visualHeight), CEILING_H);
    const maxBuildingFloor = Math.max(
      highFloor ?? (has1F ? 1 : 0),
      Math.floor((maxWingTopY - 1.0) / CEILING_H)
    );
    const hasBlockedUpperAbove1F = has1F && maxBuildingFloor >= 2;
    const elevatorFloors = hasElevator ? [...buildingFloorNums] : [];
    const stairFloors = hasStairs ? [0, 1] : [];

    let wallSeq = 1;
    let doorSeq = 1;
    const wallBlockIds: string[] = [];
    const doorIds: string[] = [];
    const floorPlans: EnterableFloorPlan[] = [];
    const buildingTransits: EnterableTransitShaft[] = [];
    const coreMeshId = role === 'COMPOUND_HQ' ? 'enterable_core_hq' : 'enterable_core';

    let coreMeta: EnterableCore | undefined;
    if (coreInBase) {
      const coreWorld = toWorld(frame, coreInBase.u, coreInBase.v);
      const circ = computeCirculationLayout(coreInBase, hasElevator, hasStairs, hasBlockedUpperAbove1F);

      if (hasElevator && circ.elevator) {
        const elevWorld = toWorld(frame, circ.elevator.clear.cx, circ.elevator.clear.cz);
        const elevShaft: EnterableTransitShaft = {
          id: `${ebId}_lift`,
          buildingId: ebId,
          kind: 'ELEVATOR',
          x: elevWorld.x,
          z: elevWorld.z,
          width: circ.elevator.clear.w,
          depth: circ.elevator.clear.d,
          rotationY: frame.rotY,
          doorSide: circ.elevator.doorSide,
          floors: elevatorFloors,
          maxBuildingFloor,
          doorWidth: circ.elevator.doorWidth,
        };
        buildingTransits.push(elevShaft);
        allTransits.push(elevShaft);
      }

      if (hasStairs && circ.stairs) {
        const stairWorld = toWorld(frame, circ.stairs.walkCenterU, circ.stairs.walkCenterV);
        const blockedWorld = circ.stairs.blockedUpper
          ? toWorld(frame, circ.stairs.blockedUpper.cx, circ.stairs.blockedUpper.cz)
          : null;
        const stairShaft: EnterableTransitShaft = {
          id: `${ebId}_stairs`,
          buildingId: ebId,
          kind: 'STAIRS',
          x: stairWorld.x,
          z: stairWorld.z,
          width: circ.stairs.walkWidth,
          depth: circ.stairs.runLength,
          rotationY: frame.rotY,
          doorSide: coreInBase.stairSide,
          floors: stairFloors,
          maxBuildingFloor,
          stairSpec: {
            fromFloor: 0,
            toFloor: 1,
            climbDirV: circ.stairs.climbDirV,
            runLength: circ.stairs.runLength,
            walkWidth: circ.stairs.walkWidth,
            ...(blockedWorld && circ.stairs.blockedUpper
              ? {
                  blockedUpperFlight: {
                    x: blockedWorld.x,
                    z: blockedWorld.z,
                    width: circ.stairs.blockedUpper.w,
                    depth: circ.stairs.blockedUpper.d,
                    blockedFromFloor: 1,
                    blockedToFloor: 2,
                  },
                }
              : {}),
          },
        };
        buildingTransits.push(stairShaft);
        allTransits.push(stairShaft);
      }

      coreMeta = {
        id: `${idPrefix}_core`,
        x: coreWorld.x,
        z: coreWorld.z,
        width: coreInBase.w,
        depth: coreInBase.d,
        visualHeight: CEILING_H,
        rotationY: frame.rotY,
        expressDoorSide: coreInBase.expressSide,
        ...(hasStairs ? { stairDoorSide: coreInBase.stairSide } : {}),
        floors: buildingFloorNums,
      };
    }

    for (const flNum of buildingFloorNums) {
      const useTowerFootprint =
        (flNum === 1 && !fullFootprint1F && primaryTower !== null) ||
        (flNum > 1 && primaryTower !== null);
      const flFrame = useTowerFootprint ? primaryTower!.worldFrame : frame;
      const flW = useTowerFootprint ? primaryTower!.width : width;
      const flD = useTowerFootprint ? primaryTower!.depth : depth;

      const flCore: CoreLocalPlacement | null = coreInBase
        ? {
            ...coreInBase,
            u: useTowerFootprint ? round2(coreInBase.u - primaryTower!.centerU) : coreInBase.u,
            v: useTowerFootprint ? round2(coreInBase.v - primaryTower!.centerV) : coreInBase.v,
          }
        : null;

      floorPlans.push(
        emitEnterableFloor({
          ebId,
          idPrefix,
          role,
          corpTheme,
          flNum,
          flFrame,
          flW,
          flD,
          flCore,
          coreMeshId,
          hasElevHere: hasElevator && elevatorFloors.includes(flNum),
          hasStairsHere: hasStairs && stairFloors.includes(flNum),
          hasElevatorInBuilding: hasElevator,
          hasStairsInBuilding: hasStairs,
          hasBlockedUpperAbove1F,
          plan0F: pre.plan0F,
          entrances0F: pre.entrances,
          sbPortalsOnFloor: flNum === highFloor ? (skybridgePortalsByIdx.get(bIdx) ?? []) : [],
          skybridgeDoorIdsByPair,
          rng,
          nextWallId: () => `${idPrefix}_f${flNum}_w_${wallSeq++}`,
          nextDoorId: () => `${ebId}_f${flNum}_door_${doorSeq++}`,
          commitWallBlock: (blk) => {
            blocks.push(blk);
            wallBlockIds.push(blk.id);
          },
          commitDoorRecord: (door) => {
            allDoors.push(door);
            doorIds.push(door.id);
          },
          commitCoverBlock: (cov) => blocks.push(cov),
          commitLoot: (ls) => lootSpawns.push(ls),
        })
      );
    }

    const upperWings: EnterableUpperWing[] = [];
    for (const w of cand.wings) {
      const isPrimaryTower = primaryTower !== null && w.id === primaryTower.wing.id;
      const wingHas1F = has1F && (fullFootprint1F || isPrimaryTower);
      const wingBaseY = wingHas1F ? round2(CEILING_H * 2) : CEILING_H;
      const wingTopY = Math.max(wingBaseY + 1.2, w.visualHeight);

      if (isPrimaryTower && highFloor !== null) {
        const highElevY = floorToElevationY(highFloor);
        const highTopY = round2(highElevY + CEILING_H);
        if (highElevY > wingBaseY + 0.6) {
          upperWings.push({
            id: w.id,
            meshId: w.meshId,
            x: w.x,
            z: w.z,
            width: w.width,
            depth: w.depth,
            baseY: wingBaseY,
            topY: highElevY,
            rotationY: w.rotationY,
          });
        }
        upperWings.push({
          id: `${w.id}_crown`,
          meshId: w.meshId,
          x: w.x,
          z: w.z,
          width: w.width,
          depth: w.depth,
          baseY: highTopY,
          topY: Math.max(highTopY + 1.2, w.visualHeight),
          rotationY: w.rotationY,
        });
      } else {
        upperWings.push({
          id: w.id,
          meshId: w.meshId,
          x: w.x,
          z: w.z,
          width: w.width,
          depth: w.depth,
          baseY: wingBaseY,
          topY: wingTopY,
          rotationY: w.rotationY,
        });
      }
    }

    enterableBuildings.push({
      id: ebId,
      cityBlockId: cb.id,
      role,
      meshId: cand.meshId,
      x: frame.cx,
      z: frame.cz,
      width,
      depth,
      ceilingHeight: CEILING_H,
      rotationY: frame.rotY,
      ...(coreMeta ? { core: coreMeta } : {}),
      ...(buildingTransits.length > 0 ? { transits: buildingTransits } : {}),
      floors: floorPlans,
      upperWings,
      wallBlockIds,
      doorIds,
    });
  }

  const walkableSkybridges: Skybridge[] = [];
  highSkybridgePairings.forEach((pair, pIdx) => {
    const ebIdA = ebIdBySelectedIdx.get(pair.candAIdx);
    const ebIdB = ebIdBySelectedIdx.get(pair.candBIdx);
    if (!ebIdA || !ebIdB) return;

    const elevY = floorToElevationY(pair.sharedFloor);
    const midX = round2((pair.facePtA.x + pair.facePtB.x) * 0.5);
    const midZ = round2((pair.facePtA.z + pair.facePtB.z) * 0.5);
    const latX = Math.sin(pair.rotationY);
    const latZ = Math.cos(pair.rotationY);
    const latOff = SKYBRIDGE_CLEAR_W * 0.5 + SKYBRIDGE_PARAPET_T * 0.5;
    const parapetLen = round2(Math.max(1.2, pair.span - pair.endInset * 2));

    for (const side of [-1, 1] as const) {
      blocks.push({
        id: `skybridge_walk_${pIdx + 1}_wall_${side > 0 ? 'r' : 'l'}`,
        meshId: 'enterable_skybridge_wall',
        x: round2(midX + latX * side * latOff),
        z: round2(midZ + latZ * side * latOff),
        width: parapetLen,
        depth: SKYBRIDGE_PARAPET_T,
        visualHeight: CEILING_H,
        rotationY: pair.rotationY,
        coverType: 'FULL_WALL',
        floor: pair.sharedFloor,
      });
    }

    const portalDoors = skybridgeDoorIdsByPair.get(pIdx);
    const sbDoorIds = [portalDoors?.doorA, portalDoors?.doorB].filter((x): x is string => Boolean(x));

    walkableSkybridges.push({
      id: `skybridge_walk_${pIdx + 1}`,
      fromBuildingId: ebIdA,
      toBuildingId: ebIdB,
      x: midX,
      z: midZ,
      length: round2(pair.span + 0.5),
      width: round2(SKYBRIDGE_CLEAR_W + SKYBRIDGE_PARAPET_T * 2),
      thickness: 0.44,
      elevationY: elevY,
      rotationY: pair.rotationY,
      walkable: true,
      floor: pair.sharedFloor,
      ...(sbDoorIds.length > 0 ? { doorIds: sbDoorIds } : {}),
    });
  });

  return {
    enterableBuildings,
    doors: allDoors,
    transits: allTransits,
    walkableSkybridges,
    lootSpawns,
  };
}
