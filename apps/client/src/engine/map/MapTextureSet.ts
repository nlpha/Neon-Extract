import type * as THREE from 'three';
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
} from '../ProceduralTextures.js';
import type { MapResourceTracker } from './MeshGeometryUtils.js';

export interface PbrTextureTriplet {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture;
}

export interface MapTextureSet {
  asphalt: PbrTextureTriplet;
  sidewalk: PbrTextureTriplet;
  concrete: PbrTextureTriplet;
  darkSteel: PbrTextureTriplet;
  bone: PbrTextureTriplet;
  rust: PbrTextureTriplet;
  alloy: PbrTextureTriplet;
  pipe: PbrTextureTriplet;
  lowCover: PbrTextureTriplet;
  crate: PbrTextureTriplet;
  gen: PbrTextureTriplet;
  ballast: PbrTextureTriplet;
  roadblock: PbrTextureTriplet;
  vehicle: PbrTextureTriplet;
  roof: PbrTextureTriplet;
  wallDecals: THREE.CanvasTexture[];
}

function trackTriplet(
  tracker: MapResourceTracker,
  map: THREE.CanvasTexture,
  bump: THREE.CanvasTexture,
  rough: THREE.CanvasTexture
): PbrTextureTriplet {
  return {
    map: tracker.trackTex(map),
    bump: tracker.trackTex(bump),
    rough: tracker.trackTex(rough),
  };
}

export function createMapTextureSet(tracker: MapResourceTracker): MapTextureSet {
  return {
    asphalt: trackTriplet(tracker, createDryAsphaltTexture(), createDryAsphaltBumpMap(), createDryAsphaltRoughnessMap()),
    sidewalk: trackTriplet(tracker, createSidewalkConcreteTexture(), createSidewalkConcreteBumpMap(), createSidewalkConcreteRoughnessMap()),
    concrete: trackTriplet(tracker, createConcreteWallTexture(), createConcreteWallBumpMap(), createConcreteWallRoughnessMap()),
    darkSteel: trackTriplet(tracker, createDarkSteelCladdingTexture(), createDarkSteelCladdingBumpMap(), createDarkSteelCladdingRoughnessMap()),
    bone: trackTriplet(tracker, createPrecastBoneConcreteTexture(), createPrecastBoneConcreteBumpMap(), createPrecastBoneConcreteRoughnessMap()),
    rust: trackTriplet(tracker, createWeatheredRustAlloyTexture(), createWeatheredRustAlloyBumpMap(), createWeatheredRustAlloyRoughnessMap()),
    alloy: trackTriplet(tracker, createWeatheredAlloyTexture(), createWeatheredAlloyBumpMap(), createWeatheredAlloyRoughnessMap()),
    pipe: trackTriplet(tracker, createIndustrialPipeTexture(), createIndustrialPipeBumpMap(), createIndustrialPipeRoughnessMap()),
    lowCover: trackTriplet(tracker, createLowCoverTexture(), createLowCoverBumpMap(), createLowCoverRoughnessMap()),
    crate: trackTriplet(tracker, createCorrugatedMetalTexture(), createCorrugatedMetalBumpMap(), createCorrugatedMetalRoughnessMap()),
    gen: trackTriplet(tracker, createGeneratorTexture(), createGeneratorBumpMap(), createGeneratorRoughnessMap()),
    ballast: trackTriplet(tracker, createBallastBagTexture(), createBallastBagBumpMap(), createBallastBagRoughnessMap()),
    roadblock: trackTriplet(tracker, createRoadblockTexture(), createRoadblockBumpMap(), createRoadblockRoughnessMap()),
    vehicle: trackTriplet(tracker, createVehicleArmorTexture(), createVehicleArmorBumpMap(), createVehicleArmorRoughnessMap()),
    roof: trackTriplet(tracker, createRoofDeckTexture(), createRoofDeckBumpMap(), createRoofDeckRoughnessMap()),
    wallDecals: [
      tracker.trackTex(createWallStencil09Texture()),
      tracker.trackTex(createWallStencilBldgA04Texture()),
      tracker.trackTex(createWallStencilRd04Texture()),
      tracker.trackTex(createWallStencilUtilityBayTexture()),
    ],
  };
}
