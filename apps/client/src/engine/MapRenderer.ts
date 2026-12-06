import * as THREE from 'three';
import {
  getBlockAABB,
  type AABB2D,
  type ExtractionZoneState,
  type MapDefinition,
} from '@neon-extract/shared';
import type { AssetLoader } from './AssetLoader.js';
import {
  createBallastBagBumpMap,
  createBallastBagRoughnessMap,
  createBallastBagTexture,
  createConcreteWallBumpMap,
  createConcreteWallRoughnessMap,
  createConcreteWallTexture,
  createCorrugatedMetalBumpMap,
  createCorrugatedMetalRoughnessMap,
  createCorrugatedMetalTexture,
  createDarkSteelCladdingBumpMap,
  createDarkSteelCladdingRoughnessMap,
  createDarkSteelCladdingTexture,
  createDryAsphaltBumpMap,
  createDryAsphaltRoughnessMap,
  createDryAsphaltTexture,
  createGeneratorBumpMap,
  createGeneratorRoughnessMap,
  createGeneratorTexture,
  createIndustrialPipeBumpMap,
  createIndustrialPipeRoughnessMap,
  createIndustrialPipeTexture,
  createLowCoverBumpMap,
  createLowCoverRoughnessMap,
  createLowCoverTexture,
  createPhase5TextureBundle,
  createPrecastBoneConcreteBumpMap,
  createPrecastBoneConcreteRoughnessMap,
  createPrecastBoneConcreteTexture,
  createRoadblockBumpMap,
  createRoadblockRoughnessMap,
  createRoadblockTexture,
  createRoofDeckBumpMap,
  createRoofDeckRoughnessMap,
  createRoofDeckTexture,
  createSidewalkConcreteBumpMap,
  createSidewalkConcreteRoughnessMap,
  createSidewalkConcreteTexture,
  createVehicleArmorBumpMap,
  createVehicleArmorRoughnessMap,
  createVehicleArmorTexture,
  createWallStencil09Texture,
  createWallStencilBldgA04Texture,
  createWallStencilRd04Texture,
  createWallStencilUtilityBayTexture,
  createWeatheredAlloyBumpMap,
  createWeatheredAlloyRoughnessMap,
  createWeatheredAlloyTexture,
  createWeatheredRustAlloyBumpMap,
  createWeatheredRustAlloyRoughnessMap,
  createWeatheredRustAlloyTexture,
  type PbrTextureSet,
} from './ProceduralTextures.js';
import type { SharedShaderUniforms } from './Shaders.js';
import { AtmosphereController } from './map/AtmosphereController.js';
import {
  buildFullWallBuildings,
  type Phase5BuildingTextures,
} from './map/BuildingMeshBuilder.js';
import { buildCovers, type Phase5CoverTextures } from './map/CoverPropBuilder.js';
import type { ExtractVisual, MapResourceTracker } from './map/MeshGeometryUtils.js';
import { OcclusionCutawaySystem } from './map/OcclusionCutawaySystem.js';
import {
  buildOrganicLayoutLayer,
  type Phase5LayoutTextures,
} from './map/OrganicLayoutBuilder.js';
import {
  buildGround,
  buildReservedPads,
  buildSidewalkPlinths,
  buildStreetFurnitureAndLights,
  buildStreetMarkings,
  buildZones,
  type StreetLayerBuilderContext,
} from './map/StreetLayerBuilder.js';

function toBuildingPbr(set: PbrTextureSet) {
  return {
    map: set.map,
    bump: set.bumpMap,
    rough: set.roughnessMap,
    emissive: set.emissiveMap,
  };
}

function toCoverTriple(set: PbrTextureSet) {
  return {
    map: set.map,
    bump: set.bumpMap,
    rough: set.roughnessMap,
  };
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

    const asphaltTex = this.tracker.trackTex(createDryAsphaltTexture());
    const asphaltBump = this.tracker.trackTex(createDryAsphaltBumpMap());
    const asphaltRough = this.tracker.trackTex(createDryAsphaltRoughnessMap());
    const sidewalkTex = this.tracker.trackTex(createSidewalkConcreteTexture());
    const sidewalkBump = this.tracker.trackTex(createSidewalkConcreteBumpMap());
    const sidewalkRough = this.tracker.trackTex(createSidewalkConcreteRoughnessMap());
    const concreteTex = this.tracker.trackTex(createConcreteWallTexture());
    const concreteBump = this.tracker.trackTex(createConcreteWallBumpMap());
    const concreteRough = this.tracker.trackTex(createConcreteWallRoughnessMap());
    const darkSteelTex = this.tracker.trackTex(createDarkSteelCladdingTexture());
    const darkSteelBump = this.tracker.trackTex(createDarkSteelCladdingBumpMap());
    const darkSteelRough = this.tracker.trackTex(createDarkSteelCladdingRoughnessMap());
    const boneTex = this.tracker.trackTex(createPrecastBoneConcreteTexture());
    const boneBump = this.tracker.trackTex(createPrecastBoneConcreteBumpMap());
    const boneRough = this.tracker.trackTex(createPrecastBoneConcreteRoughnessMap());
    const rustTex = this.tracker.trackTex(createWeatheredRustAlloyTexture());
    const rustBump = this.tracker.trackTex(createWeatheredRustAlloyBumpMap());
    const rustRough = this.tracker.trackTex(createWeatheredRustAlloyRoughnessMap());
    const alloyTex = this.tracker.trackTex(createWeatheredAlloyTexture());
    const alloyBump = this.tracker.trackTex(createWeatheredAlloyBumpMap());
    const alloyRough = this.tracker.trackTex(createWeatheredAlloyRoughnessMap());
    const pipeTex = this.tracker.trackTex(createIndustrialPipeTexture());
    const pipeBump = this.tracker.trackTex(createIndustrialPipeBumpMap());
    const pipeRough = this.tracker.trackTex(createIndustrialPipeRoughnessMap());
    const lowCoverTex = this.tracker.trackTex(createLowCoverTexture());
    const lowCoverBump = this.tracker.trackTex(createLowCoverBumpMap());
    const lowCoverRough = this.tracker.trackTex(createLowCoverRoughnessMap());
    const crateTex = this.tracker.trackTex(createCorrugatedMetalTexture());
    const crateBump = this.tracker.trackTex(createCorrugatedMetalBumpMap());
    const crateRough = this.tracker.trackTex(createCorrugatedMetalRoughnessMap());
    const genTex = this.tracker.trackTex(createGeneratorTexture());
    const genBump = this.tracker.trackTex(createGeneratorBumpMap());
    const genRough = this.tracker.trackTex(createGeneratorRoughnessMap());
    const ballastTex = this.tracker.trackTex(createBallastBagTexture());
    const ballastBump = this.tracker.trackTex(createBallastBagBumpMap());
    const ballastRough = this.tracker.trackTex(createBallastBagRoughnessMap());
    const roadblockTex = this.tracker.trackTex(createRoadblockTexture());
    const roadblockBump = this.tracker.trackTex(createRoadblockBumpMap());
    const roadblockRough = this.tracker.trackTex(createRoadblockRoughnessMap());
    const vehicleTex = this.tracker.trackTex(createVehicleArmorTexture());
    const vehicleBump = this.tracker.trackTex(createVehicleArmorBumpMap());
    const vehicleRough = this.tracker.trackTex(createVehicleArmorRoughnessMap());
    const roofTex = this.tracker.trackTex(createRoofDeckTexture());
    const roofBump = this.tracker.trackTex(createRoofDeckBumpMap());
    const roofRough = this.tracker.trackTex(createRoofDeckRoughnessMap());

    // Phase 5 Brutalist Cyberpunk PBR Texture & Stencil Bundle (20 PBR sets + 10 noir stencils)
    const phase5Bundle = createPhase5TextureBundle(this.tracker.trackTex);

    const wallDecalTextures = [
      this.tracker.trackTex(createWallStencil09Texture()),
      this.tracker.trackTex(createWallStencilBldgA04Texture()),
      this.tracker.trackTex(createWallStencilRd04Texture()),
      this.tracker.trackTex(createWallStencilUtilityBayTexture()),
      ...phase5Bundle.stencilList,
    ];

    const phase5BuildingTex: Phase5BuildingTextures = {
      boardConcrete: toBuildingPbr(phase5Bundle.walls.boardConcrete),
      precastStained: toBuildingPbr(phase5Bundle.walls.precastStained),
      kuroganeSteel: toBuildingPbr(phase5Bundle.walls.kuroganeSteel),
      vanguardArmor: toBuildingPbr(phase5Bundle.walls.vanguardArmor),
      aegisConcrete: toBuildingPbr(phase5Bundle.walls.aegisConcrete),
      corrugated: toBuildingPbr(phase5Bundle.walls.corrugatedSiding),
      windowBand: toBuildingPbr(phase5Bundle.walls.skyscraperWindow),
      bulkheadArmor: toBuildingPbr(phase5Bundle.walls.bulkheadArmor),
      hazardChevron: toBuildingPbr(phase5Bundle.props.hazardChevron),
      extraStencils: phase5Bundle.stencilList,
    };

    const phase5CoverTex: Phase5CoverTextures = {
      containerRust: toCoverTriple(phase5Bundle.props.containerRust),
      vehicleDistressed: toCoverTriple(phase5Bundle.props.vehicleDistressed),
      hazardChevron: toCoverTriple(phase5Bundle.props.hazardChevron),
      louverVent: toCoverTriple(phase5Bundle.walls.louverVent),
      corpTheme: map.layout?.corpTheme,
    };

    const phase5LayoutTex: Phase5LayoutTextures = {
      highwayAsphalt: phase5Bundle.ground.highwayAsphalt,
      boulevardAsphalt: phase5Bundle.ground.boulevardAsphalt,
      localAsphalt: phase5Bundle.ground.localAsphalt,
      alleyPaver: phase5Bundle.ground.alleyPaver,
      sidewalkSlab: phase5Bundle.ground.sidewalkSlab,
      plazaPaving: phase5Bundle.ground.plazaPaving,
      railBallast: phase5Bundle.ground.railBallast,
      hazardChevron: phase5Bundle.props.hazardChevron,
      louverVent: phase5Bundle.walls.louverVent,
      darkSteel: phase5Bundle.walls.kuroganeSteel,
      concrete: phase5Bundle.walls.boardConcrete,
    };

    const shadowProxyMat = this.tracker.trackMat(
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    );

    const unitBox = this.tracker.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const unitCylinder = this.tracker.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 12));
    const unitOctagon = this.tracker.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
    const unitPlane = this.tracker.trackGeo(new THREE.PlaneGeometry(1, 1));

    const streetCtx: StreetLayerBuilderContext = {
      group: this.group,
      tracker: this.tracker,
      assetLoader,
      blockAABBs: this.blockAABBs,
      cutaway: this.cutaway,
      atmosphere: this.atmosphere,
      extractVisuals: this.extractVisuals,
    };

    buildGround(
      streetCtx,
      map,
      sharedUniforms,
      shadowProxyMat,
      asphaltTex,
      asphaltBump,
      asphaltRough,
      concreteTex,
      concreteBump,
      concreteRough
    );
    if (map.layout) {
      buildOrganicLayoutLayer(
        { group: this.group, tracker: this.tracker, atmosphere: this.atmosphere },
        map,
        sharedUniforms,
        sidewalkTex,
        sidewalkBump,
        sidewalkRough,
        alloyTex,
        alloyBump,
        alloyRough,
        pipeTex,
        pipeBump,
        pipeRough,
        phase5LayoutTex
      );
    } else {
      buildSidewalkPlinths(
        streetCtx,
        map,
        sharedUniforms,
        sidewalkTex,
        sidewalkBump,
        sidewalkRough,
        alloyTex,
        alloyBump,
        alloyRough
      );
    }
    buildFullWallBuildings(
      {
        group: this.group,
        tracker: this.tracker,
        assetLoader,
        cutaway: this.cutaway,
      },
      map,
      sharedUniforms,
      shadowProxyMat,
      unitBox,
      unitCylinder,
      unitOctagon,
      unitPlane,
      concreteTex,
      concreteBump,
      concreteRough,
      darkSteelTex,
      darkSteelBump,
      darkSteelRough,
      boneTex,
      boneBump,
      boneRough,
      rustTex,
      rustBump,
      rustRough,
      alloyTex,
      alloyBump,
      alloyRough,
      pipeTex,
      pipeBump,
      pipeRough,
      phase5Bundle.walls.louverVent.map,
      phase5Bundle.walls.louverVent.bumpMap,
      phase5Bundle.walls.louverVent.roughnessMap,
      phase5Bundle.walls.tarGravelRoof.map,
      phase5Bundle.walls.tarGravelRoof.bumpMap,
      phase5Bundle.walls.tarGravelRoof.roughnessMap,
      wallDecalTextures,
      phase5BuildingTex
    );
    buildCovers(
      {
        group: this.group,
        tracker: this.tracker,
        assetLoader,
      },
      map,
      sharedUniforms,
      unitBox,
      unitCylinder,
      lowCoverTex,
      lowCoverBump,
      lowCoverRough,
      crateTex,
      crateBump,
      crateRough,
      genTex,
      genBump,
      genRough,
      ballastTex,
      ballastBump,
      ballastRough,
      roadblockTex,
      roadblockBump,
      roadblockRough,
      vehicleTex,
      vehicleBump,
      vehicleRough,
      boneTex,
      boneBump,
      boneRough,
      rustTex,
      rustBump,
      rustRough,
      alloyTex,
      alloyBump,
      alloyRough,
      pipeTex,
      pipeBump,
      pipeRough,
      phase5CoverTex
    );
    if (!map.layout) {
      buildReservedPads(streetCtx, map, sharedUniforms);
      buildStreetMarkings(streetCtx, map, sharedUniforms);
    }
    buildZones(
      streetCtx,
      map,
      sharedUniforms,
      unitBox,
      unitCylinder,
      alloyTex,
      alloyBump,
      alloyRough
    );
    if (!map.layout) {
      buildStreetFurnitureAndLights(
        streetCtx,
        map,
        sharedUniforms,
        unitBox,
        unitCylinder,
        alloyTex,
        alloyBump,
        alloyRough,
        pipeTex,
        pipeBump,
        pipeRough
      );
    }
    this.atmosphere.buildDustWisps(this.group, this.tracker);
    this.atmosphere.updatePooledLights(0, 0);
  }

  public updateAtmosphere(dtSec: number, focusX: number, focusZ: number): void {
    this.atmosphere.updateAtmosphere(dtSec, focusX, focusZ);
  }

  public updateCutaway(
    dtSec: number,
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    aimTargetPos?: THREE.Vector3
  ): void {
    this.cutaway.updateCutaway(dtSec, cameraPos, playerPos, aimTargetPos);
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
