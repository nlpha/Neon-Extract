import {
  SpatialRaycastGrid,
  collectMapFloors,
  doorToColliderBlock,
  getBlockAABB,
  getMapElevatorDoors,
  isElevatorDoorOpen,
  type AABB2D,
  type ElevatorDoorColliderSpec,
  type ElevatorSnapshot,
  type MapColliderBlock,
  type MapDefinition,
  type MapDoor,
} from '@neon-extract/shared';

export class FloorRaycastGridSet {
  private readonly grids = new Map<number, SpatialRaycastGrid>();
  private readonly doors: readonly MapDoor[];
  private readonly elevatorDoors: readonly ElevatorDoorColliderSpec[];
  public readonly blockById = new Map<string, AABB2D>();

  constructor(
    map: MapDefinition,
    blockFilter: (block: MapColliderBlock) => boolean = (b) =>
      b.coverType !== 'DECOR_ONLY' && b.coverType !== 'LOW_OBSTACLE',
    cellSize = 8
  ) {
    this.doors = map.doors ?? [];
    this.elevatorDoors = getMapElevatorDoors(map);
    const aabbsByFloor = new Map<number, AABB2D[]>();
    for (const fl of collectMapFloors(map)) {
      aabbsByFloor.set(fl, []);
    }

    const pushAABB = (fl: number, aabb: AABB2D): void => {
      let list = aabbsByFloor.get(fl);
      if (!list) {
        list = [];
        aabbsByFloor.set(fl, list);
      }
      list.push(aabb);
      if (aabb.id) this.blockById.set(aabb.id, aabb);
    };

    for (const block of map.blocks) {
      if (!blockFilter(block)) continue;
      pushAABB(block.floor ?? 0, getBlockAABB(block));
    }

    for (const door of this.doors) {
      pushAABB(door.floor, getBlockAABB(doorToColliderBlock(door)));
    }

    for (const ed of this.elevatorDoors) {
      pushAABB(ed.floor, getBlockAABB(ed.block));
    }

    for (const [fl, aabbs] of aabbsByFloor) {
      this.grids.set(fl, new SpatialRaycastGrid(aabbs, map.bounds, cellSize));
    }

    for (const door of this.doors) {
      this.grids.get(door.floor)?.setItemEnabled(door.id, !door.initiallyOpen);
    }

    for (const ed of this.elevatorDoors) {
      this.grids.get(ed.floor)?.setItemEnabled(ed.id, !ed.initiallyOpen);
    }
  }

  public getGrid(floor: number): SpatialRaycastGrid {
    return this.grids.get(floor) ?? this.grids.get(0)!;
  }

  public syncDoorStates(openStates: readonly boolean[]): void {
    const len = Math.min(this.doors.length, openStates.length);
    for (let i = 0; i < len; i++) {
      const door = this.doors[i];
      this.grids.get(door.floor)?.setItemEnabled(door.id, !openStates[i]);
    }
  }

  public syncElevators(elevators: readonly ElevatorSnapshot[]): void {
    if (this.elevatorDoors.length === 0) return;
    for (let i = 0; i < this.elevatorDoors.length; i++) {
      const ed = this.elevatorDoors[i];
      const snap = elevators.find((e) => e.id === ed.shaftId);
      if (!snap) continue;
      this.grids.get(ed.floor)?.setItemEnabled(ed.id, !isElevatorDoorOpen(snap, ed.floor));
    }
  }
}
