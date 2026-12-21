import {
  SpatialRaycastGrid,
  collectMapFloors,
  doorToColliderBlock,
  getBlockAABB,
  type AABB2D,
  type MapColliderBlock,
  type MapDefinition,
  type MapDoor,
} from '@neon-extract/shared';

export class FloorRaycastGridSet {
  private readonly grids = new Map<number, SpatialRaycastGrid>();
  private readonly doors: readonly MapDoor[];
  public readonly blockById = new Map<string, AABB2D>();

  constructor(
    map: MapDefinition,
    blockFilter: (block: MapColliderBlock) => boolean = (b) =>
      b.coverType !== 'DECOR_ONLY' && b.coverType !== 'LOW_OBSTACLE',
    cellSize = 8
  ) {
    this.doors = map.doors ?? [];
    const aabbsByFloor = new Map<number, AABB2D[]>();
    for (const fl of collectMapFloors(map)) {
      aabbsByFloor.set(fl, []);
    }

    for (const block of map.blocks) {
      if (!blockFilter(block)) continue;
      const fl = block.floor ?? 0;
      const aabb = getBlockAABB(block);
      let list = aabbsByFloor.get(fl);
      if (!list) {
        list = [];
        aabbsByFloor.set(fl, list);
      }
      list.push(aabb);
      if (aabb.id) this.blockById.set(aabb.id, aabb);
    }

    for (const door of this.doors) {
      const aabb = getBlockAABB(doorToColliderBlock(door));
      let list = aabbsByFloor.get(door.floor);
      if (!list) {
        list = [];
        aabbsByFloor.set(door.floor, list);
      }
      list.push(aabb);
      if (aabb.id) this.blockById.set(aabb.id, aabb);
    }

    for (const [fl, aabbs] of aabbsByFloor) {
      this.grids.set(fl, new SpatialRaycastGrid(aabbs, map.bounds, cellSize));
    }

    for (const door of this.doors) {
      this.grids.get(door.floor)?.setItemEnabled(door.id, !door.initiallyOpen);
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
}
