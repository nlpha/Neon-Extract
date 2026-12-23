import * as THREE from 'three';
import {
  getBlockAABB,
  type AABB2D,
  type ExtractionZoneState,
  type MapDefinition,
} from '@neon-extract/shared';
import type { AssetLoader } from './AssetLoader.js';
import type { SharedShaderUniforms } from './Shaders.js';
import { AtmosphereController } from './map/AtmosphereController.js';
import {
  buildFullWallBuildings,
  createBuildingMaterialFactory,
} from './map/BuildingMeshBuilder.js';
import { buildCovers } from './map/CoverPropBuilder.js';
import { buildEnterableBuildings } from './map/EnterableBuildingBuilder.js';
import { createMapTextureSet } from './map/MapTextureSet.js';
import type { ExtractVisual, MapResourceTracker } from './map/MeshGeometryUtils.js';
import { OcclusionCutawaySystem } from './map/OcclusionCutawaySystem.js';
import { buildOrganicLayoutLayer } from './map/OrganicLayoutBuilder.js';
import {
  buildGround,
  buildReservedPads,
  buildSidewalkPlinths,
  buildStreetFurnitureAndLights,
  buildStreetMarkings,
  buildZones,
  type StreetLayerBuilderContext,
} from './map/StreetLayerBuilder.js';

interface MapBuildContext extends StreetLayerBuilderContext {
  depthPrepassMat: THREE.MeshBasicMaterial;
  getOpaqueMat: (poolIdx: number, shadeIdx: number) => THREE.Material;
  sharedStencilMats: THREE.MeshStandardMaterial[];
}

export class MapRenderer {
  public readonly group = new THREE.Group();
  private readonly extractVisuals: ExtractVisual[] = [];
  private readonly atmosphere = new AtmosphereController();
  private readonly cutaway = new OcclusionCutawaySystem();

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstancedMeshes: THREE.InstancedMesh[] = [];

  private readonly blockAABBs: AABB2D[] = [];
  private disposed = false;

  private readonly tracker: MapResourceTracker = {
    trackGeo: <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedGeometries.push(g);
      return g;
    },
    trackMat: <T extends THREE.Material>(m: T): T => {
      this.ownedMaterials.push(m);
      return m;
    },
    trackTex: <T extends THREE.Texture>(t: T): T => {
      this.ownedTextures.push(t);
      return t;
    },
    trackInst: (inst: THREE.InstancedMesh): THREE.InstancedMesh => {
      this.ownedInstancedMeshes.push(inst);
      return inst;
    },
  };

  constructor(map: MapDefinition, sharedUniforms: SharedShaderUniforms, assetLoader?: AssetLoader) {
    for (const b of map.blocks) {
      if (b.coverType !== 'DECOR_ONLY') {
        this.blockAABBs.push(getBlockAABB(b));
      }
    }

    const textures = createMapTextureSet(this.tracker);

    const shadowProxyMat = this.tracker.trackMat(
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    );
    const depthPrepassMat = this.tracker.trackMat(
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        transparent: true,
      })
    );

    const buildingMaterials = createBuildingMaterialFactory(this.tracker, textures, sharedUniforms);
    this.cutaway.getOpaqueMat = buildingMaterials.getOpaqueMat;
    this.cutaway.sharedStencilMats = buildingMaterials.sharedStencilMats;
    this.cutaway.makeGhostMat = buildingMaterials.makeGhostMat;
    this.cutaway.makeGhostStencilMat = buildingMaterials.makeGhostStencilMat;

    const unitBox = this.tracker.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const unitCylinder = this.tracker.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 12));
    const unitOctagon = this.tracker.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
    const unitPlane = this.tracker.trackGeo(new THREE.PlaneGeometry(1, 1));

    const ctx: MapBuildContext = {
      group: this.group,
      tracker: this.tracker,
      assetLoader,
      blockAABBs: this.blockAABBs,
      cutaway: this.cutaway,
      atmosphere: this.atmosphere,
      extractVisuals: this.extractVisuals,
      depthPrepassMat,
      getOpaqueMat: buildingMaterials.getOpaqueMat,
      sharedStencilMats: buildingMaterials.sharedStencilMats,
    };

    buildGround(ctx, map, sharedUniforms, shadowProxyMat, textures);
    if (map.layout) {
      buildOrganicLayoutLayer(ctx, map, sharedUniforms, textures);
    } else {
      buildSidewalkPlinths(ctx, map, sharedUniforms, textures);
    }
    buildFullWallBuildings(
      ctx,
      map,
      shadowProxyMat,
      unitBox,
      unitCylinder,
      unitOctagon,
      unitPlane
    );
    buildEnterableBuildings(ctx, map, sharedUniforms, shadowProxyMat, unitBox, textures);
    buildCovers(ctx, map, sharedUniforms, unitBox, unitCylinder, textures);
    if (!map.layout) {
      buildReservedPads(ctx, map, sharedUniforms);
      buildStreetMarkings(ctx, map, sharedUniforms);
    }
    buildZones(ctx, map, sharedUniforms, unitBox, unitCylinder, textures);
    if (!map.layout) {
      buildStreetFurnitureAndLights(ctx, map, sharedUniforms, unitBox, unitCylinder, textures);
    }
    this.atmosphere.buildDustWisps(this.group, this.tracker);
    this.atmosphere.updatePooledLights(0, 0);
  }

  public updateAtmosphere(dtSec: number, focusX: number, focusZ: number): void {
    this.atmosphere.updateAtmosphere(dtSec, focusX, focusZ);
  }

  public syncDoorStates(openStates: readonly boolean[]): void {
    this.cutaway.syncDoorStates(openStates);
  }

  public updateCutaway(
    dtSec: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    aimTargetPos?: THREE.Vector3,
    hasWallLOS?: (x1: number, z1: number, x2: number, z2: number) => boolean,
    playerFloor = 0
  ): void {
    this.cutaway.updateCutaway(dtSec, cameraPos, playerPos, aimTargetPos, hasWallLOS, playerFloor);
  }

  public updateExtractionZones(zones: ExtractionZoneState[], timeSec: number): void {
    for (const ev of this.extractVisuals) {
      const state = zones.find((z) => z.zoneId === ev.zoneId);
      const beaconActive = state?.beaconActive ?? false;
      if (beaconActive) {
        const pulse = 0.24 + 0.18 * (0.5 + 0.5 * Math.sin(timeSec * 8));
        ev.beaconMat.opacity = pulse;
        if (ev.lastActive !== true) {
          ev.beaconMesh.scale.set(1.35, 1.0, 1.35);
          ev.lastActive = true;
        }
      } else if (ev.lastActive !== false) {
        ev.beaconMat.opacity = 0.05;
        ev.beaconMesh.scale.set(1.0, 1.0, 1.0);
        ev.lastActive = false;
      }
      ev.ringMesh.rotation.y = timeSec * 0.4;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const inst of this.ownedInstancedMeshes) inst.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedInstancedMeshes.length = 0;
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;
    this.cutaway.clear();
    this.atmosphere.clear();
    this.extractVisuals.length = 0;
    this.group.clear();
  }
}
