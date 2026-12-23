import type * as THREE from 'three';
import {
  createDryAsphaltBumpMap,
  createDryAsphaltRoughnessMap,
  createDryAsphaltTexture,
  createSidewalkConcreteBumpMap,
  createSidewalkConcreteRoughnessMap,
  createSidewalkConcreteTexture,
} from '../textures/groundTextures.js';
import {
  createGeneratorBumpMap,
  createGeneratorRoughnessMap,
  createGeneratorTexture,
} from '../textures/propTextures.js';
import {
  createConcreteWallBumpMap,
  createConcreteWallRoughnessMap,
  createConcreteWallTexture,
  createDarkSteelCladdingBumpMap,
  createDarkSteelCladdingRoughnessMap,
  createDarkSteelCladdingTexture,
  createIndustrialPipeBumpMap,
  createIndustrialPipeRoughnessMap,
  createIndustrialPipeTexture,
  createPrecastBoneConcreteBumpMap,
  createPrecastBoneConcreteRoughnessMap,
  createPrecastBoneConcreteTexture,
  createRoofDeckBumpMap,
  createRoofDeckRoughnessMap,
  createRoofDeckTexture,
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
} from '../textures/wallTextures.js';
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
  gen: PbrTextureTriplet;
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
    gen: trackTriplet(tracker, createGeneratorTexture(), createGeneratorBumpMap(), createGeneratorRoughnessMap()),
    roof: trackTriplet(tracker, createRoofDeckTexture(), createRoofDeckBumpMap(), createRoofDeckRoughnessMap()),
    wallDecals: [
      tracker.trackTex(createWallStencil09Texture()),
      tracker.trackTex(createWallStencilBldgA04Texture()),
      tracker.trackTex(createWallStencilRd04Texture()),
      tracker.trackTex(createWallStencilUtilityBayTexture()),
    ],
  };
}
