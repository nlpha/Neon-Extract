import type * as THREE from 'three';
import {
  createAegisConcretePbr,
  createBoardConcretePbr,
  createBulkheadArmorPbr,
  createCorrugatedSidingPbr,
  createKuroganeSteelPbr,
  createLouverVentPbr,
  createPrecastStainedPbr,
  createSkyscraperWindowPbr,
  createTarGravelRoofPbr,
  createVanguardArmorPbr,
  type PbrTextureSet,
} from './textures/phase5WallTextures.js';
import {
  createAlleyPaverPbr,
  createBoulevardAsphaltPbr,
  createHighwayAsphaltPbr,
  createLocalAsphaltPbr,
  createPlazaPavingPbr,
  createRailBallastPbr,
  createSidewalkSlabPbr,
} from './textures/phase5GroundTextures.js';
import {
  createContainerRustPbr,
  createHazardChevronPbr,
  createVehicleDistressedPbr,
} from './textures/phase5PropTextures.js';
import {
  createPhase5StencilSet,
  type Phase5StencilSet,
} from './textures/phase5Stencils.js';

export * from './textures/groundTextures.js';
export * from './textures/wallTextures.js';
export * from './textures/propTextures.js';
export * from './textures/padTextures.js';

export * from './textures/phase5WallTextures.js';
export * from './textures/phase5GroundTextures.js';
export * from './textures/phase5PropTextures.js';
export * from './textures/phase5Stencils.js';

export interface Phase5TextureBundle {
  walls: {
    boardConcrete: PbrTextureSet;
    precastStained: PbrTextureSet;
    kuroganeSteel: PbrTextureSet;
    vanguardArmor: PbrTextureSet;
    aegisConcrete: PbrTextureSet;
    corrugatedSiding: PbrTextureSet;
    louverVent: PbrTextureSet;
    skyscraperWindow: PbrTextureSet;
    tarGravelRoof: PbrTextureSet;
    bulkheadArmor: PbrTextureSet;
  };
  ground: {
    highwayAsphalt: PbrTextureSet;
    boulevardAsphalt: PbrTextureSet;
    localAsphalt: PbrTextureSet;
    alleyPaver: PbrTextureSet;
    sidewalkSlab: PbrTextureSet;
    plazaPaving: PbrTextureSet;
    railBallast: PbrTextureSet;
  };
  props: {
    containerRust: PbrTextureSet;
    vehicleDistressed: PbrTextureSet;
    hazardChevron: PbrTextureSet;
  };
  stencils: Phase5StencilSet;
  stencilList: THREE.CanvasTexture[];
}

function trackPbrSet(
  set: PbrTextureSet,
  trackTex: <T extends THREE.Texture>(t: T) => T
): PbrTextureSet {
  trackTex(set.map);
  trackTex(set.bumpMap);
  trackTex(set.roughnessMap);
  if (set.emissiveMap) {
    trackTex(set.emissiveMap);
  }
  return set;
}

export function createPhase5TextureBundle(
  trackTex: <T extends THREE.Texture>(t: T) => T
): Phase5TextureBundle {
  const walls = {
    boardConcrete: trackPbrSet(createBoardConcretePbr(), trackTex),
    precastStained: trackPbrSet(createPrecastStainedPbr(), trackTex),
    kuroganeSteel: trackPbrSet(createKuroganeSteelPbr(), trackTex),
    vanguardArmor: trackPbrSet(createVanguardArmorPbr(), trackTex),
    aegisConcrete: trackPbrSet(createAegisConcretePbr(), trackTex),
    corrugatedSiding: trackPbrSet(createCorrugatedSidingPbr(), trackTex),
    louverVent: trackPbrSet(createLouverVentPbr(), trackTex),
    skyscraperWindow: trackPbrSet(createSkyscraperWindowPbr(), trackTex),
    tarGravelRoof: trackPbrSet(createTarGravelRoofPbr(), trackTex),
    bulkheadArmor: trackPbrSet(createBulkheadArmorPbr(), trackTex),
  };

  const ground = {
    highwayAsphalt: trackPbrSet(createHighwayAsphaltPbr(), trackTex),
    boulevardAsphalt: trackPbrSet(createBoulevardAsphaltPbr(), trackTex),
    localAsphalt: trackPbrSet(createLocalAsphaltPbr(), trackTex),
    alleyPaver: trackPbrSet(createAlleyPaverPbr(), trackTex),
    sidewalkSlab: trackPbrSet(createSidewalkSlabPbr(), trackTex),
    plazaPaving: trackPbrSet(createPlazaPavingPbr(), trackTex),
    railBallast: trackPbrSet(createRailBallastPbr(), trackTex),
  };

  const props = {
    containerRust: trackPbrSet(createContainerRustPbr(), trackTex),
    vehicleDistressed: trackPbrSet(createVehicleDistressedPbr(), trackTex),
    hazardChevron: trackPbrSet(createHazardChevronPbr(), trackTex),
  };

  const rawStencils = createPhase5StencilSet();
  const stencils: Phase5StencilSet = {
    sector04: trackTex(rawStencils.sector04),
    sector09: trackTex(rawStencils.sector09),
    quarantineBio: trackTex(rawStencils.quarantineBio),
    kuroganeLogo: trackTex(rawStencils.kuroganeLogo),
    vanguardLogo: trackTex(rawStencils.vanguardLogo),
    aegisLogo: trackTex(rawStencils.aegisLogo),
    evacArrow: trackTex(rawStencils.evacArrow),
    bulkheadWarn: trackTex(rawStencils.bulkheadWarn),
    highVoltage: trackTex(rawStencils.highVoltage),
    freightYard: trackTex(rawStencils.freightYard),
  };

  const stencilList: THREE.CanvasTexture[] = [
    stencils.sector04,
    stencils.sector09,
    stencils.quarantineBio,
    stencils.kuroganeLogo,
    stencils.vanguardLogo,
    stencils.aegisLogo,
    stencils.evacArrow,
    stencils.bulkheadWarn,
    stencils.highVoltage,
    stencils.freightYard,
  ];

  return {
    walls,
    ground,
    props,
    stencils,
    stencilList,
  };
}
