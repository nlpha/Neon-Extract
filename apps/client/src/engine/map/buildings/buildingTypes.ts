import * as THREE from 'three';
import type { CorpTheme } from '@neon-extract/shared';
import type { AssetLoader } from '../../AssetLoader.js';
import {
  METERS_PER_TILE_64,
  METERS_PER_TILE_128,
  POOL_ACCENT_AMBER,
  POOL_ACCENT_CRIMSON,
  POOL_ACCENT_TEAL,
  POOL_ACCENT_TEAL_OCT,
  POOL_ALLOY,
  POOL_BONE_CONCRETE,
  POOL_BONE_CYL,
  POOL_CONCRETE,
  POOL_CONCRETE_CYL,
  POOL_DARK_STEEL,
  POOL_DARK_STEEL_OCT,
  POOL_LOUVER,
  POOL_OCTAGON,
  POOL_PIPE,
  POOL_ROOF,
  POOL_RUST_ALLOY,
  POOL_STENCIL,
  type PartSpec,
} from '../MeshGeometryUtils.js';

// Re-export base pool IDs (0..16) so archetype modules have a single import source.
export {
  POOL_ACCENT_AMBER,
  POOL_ACCENT_CRIMSON,
  POOL_ACCENT_TEAL,
  POOL_ACCENT_TEAL_OCT,
  POOL_ALLOY,
  POOL_BONE_CONCRETE,
  POOL_BONE_CYL,
  POOL_CONCRETE,
  POOL_CONCRETE_CYL,
  POOL_DARK_STEEL,
  POOL_DARK_STEEL_OCT,
  POOL_LOUVER,
  POOL_OCTAGON,
  POOL_PIPE,
  POOL_ROOF,
  POOL_RUST_ALLOY,
  POOL_STENCIL,
};

// Phase 5 extended material pools (17..27)
export const POOL_BOARD_CONCRETE = 17;
export const POOL_PRECAST_STAINED = 18;
export const POOL_KUROGANE_STEEL = 19;
export const POOL_VANGUARD_ARMOR = 20;
export const POOL_AEGIS_CONCRETE = 21;
export const POOL_CORRUGATED = 22;
export const POOL_WINDOW_BAND = 23;
export const POOL_BULKHEAD_ARMOR = 24;
export const POOL_ACCENT_VANGUARD = 25;
export const POOL_ACCENT_AEGIS = 26;
export const POOL_HAZARD_CHEVRON = 27;

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture;
  emissive?: THREE.CanvasTexture;
}

export interface Phase5BuildingTextures {
  boardConcrete?: PBRTextureSet;
  precastStained?: PBRTextureSet;
  kuroganeSteel?: PBRTextureSet;
  vanguardArmor?: PBRTextureSet;
  aegisConcrete?: PBRTextureSet;
  corrugated?: PBRTextureSet;
  windowBand?: PBRTextureSet;
  bulkheadArmor?: PBRTextureSet;
  hazardChevron?: PBRTextureSet;
  extraStencils?: THREE.CanvasTexture[];
}

export const SKYSCRAPER_ARCHETYPES = [
  'ziggurat_tower',
  'buttressed_megatower',
  'blade_monolith',
  'server_fin_tower',
  'octagonal_citadel',
  'twin_core_tower',
  'spire_crown_tower',
] as const;

export type SkyscraperArchetype = (typeof SKYSCRAPER_ARCHETYPES)[number];

export const INDUSTRIAL_ARCHETYPES = [
  'foundry_hall',
  'cooling_silo_battery',
  'armored_substation',
  'cargo_warehouse',
  'data_bunker',
  'hab_slab',
] as const;

export type IndustrialArchetype = (typeof INDUSTRIAL_ARCHETYPES)[number];

export const CORP_HQ_ARCHETYPES = [
  'hq_kurogane',
  'hq_vanguard',
  'hq_aegis',
] as const;

export type CorpHqArchetype = (typeof CORP_HQ_ARCHETYPES)[number];

export const ALL_BUILDING_ARCHETYPES = [
  ...SKYSCRAPER_ARCHETYPES,
  ...INDUSTRIAL_ARCHETYPES,
  ...CORP_HQ_ARCHETYPES,
] as const;

export type BuildingArchetype = (typeof ALL_BUILDING_ARCHETYPES)[number];

export interface StencilAnchor {
  stencilZ: number;
  stencilMaxY: number;
  stencilSpanW: number;
  preferCorpStencil?: boolean;
}

export interface BuildingPartBuilder {
  readonly w: number;
  readonly d: number;
  readonly h: number;
  readonly hVal: number;
  readonly corpTheme: CorpTheme;
  readonly shadeHex: number;
  readonly parts: PartSpec[];
  readonly assetLoader?: AssetLoader;

  pushBox(
    poolIdx: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    useShade?: boolean,
    castShadow?: boolean
  ): void;

  pushRotBox(
    poolIdx: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    useShade?: boolean,
    castShadow?: boolean
  ): void;

  pushCyl(
    poolIdx: number,
    lx: number,
    ly: number,
    lz: number,
    radius: number,
    length: number,
    rotX: number,
    rotZ: number,
    rotY?: number,
    useShade?: boolean,
    castShadow?: boolean
  ): void;

  addParapetAndRoof(
    rw: number,
    rd: number,
    topY: number,
    parapetH?: number,
    parapetThick?: number,
    wallPool?: number,
    useShade?: boolean
  ): number;

  addCornerBeams(
    bw: number,
    bd: number,
    beamH: number,
    beamSize?: number,
    poolIdx?: number,
    baseY?: number
  ): void;

  addWindowSlitBands(
    bw: number,
    bd: number,
    yStart: number,
    yEnd: number,
    floorPitch: number,
    bandH: number,
    poolIdx?: number
  ): void;

  pushRooftop(
    glbId: string,
    lx: number,
    ly: number,
    lz: number,
    targetW: number,
    targetH: number,
    targetD: number,
    rotY?: number
  ): void;

  getCorpAccentPool(): number;
  getCorpPrimaryPool(): number;
}

export function getCorpAccentPoolForTheme(corpTheme: CorpTheme): number {
  if (corpTheme === 'VANGUARD') return POOL_ACCENT_VANGUARD;
  if (corpTheme === 'AEGIS') return POOL_ACCENT_AEGIS;
  return POOL_ACCENT_TEAL;
}

export function getCorpPrimaryPoolForTheme(corpTheme: CorpTheme): number {
  if (corpTheme === 'VANGUARD') return POOL_VANGUARD_ARMOR;
  if (corpTheme === 'AEGIS') return POOL_AEGIS_CONCRETE;
  return POOL_KUROGANE_STEEL;
}

export function isOpaqueBoxShadowPool(poolIdx: number): boolean {
  return (
    poolIdx === POOL_CONCRETE ||
    poolIdx === POOL_ALLOY ||
    poolIdx === POOL_DARK_STEEL ||
    poolIdx === POOL_BONE_CONCRETE ||
    poolIdx === POOL_RUST_ALLOY ||
    poolIdx === POOL_BOARD_CONCRETE ||
    poolIdx === POOL_PRECAST_STAINED ||
    poolIdx === POOL_KUROGANE_STEEL ||
    poolIdx === POOL_VANGUARD_ARMOR ||
    poolIdx === POOL_AEGIS_CONCRETE ||
    poolIdx === POOL_CORRUGATED ||
    poolIdx === POOL_WINDOW_BAND ||
    poolIdx === POOL_BULKHEAD_ARMOR ||
    poolIdx === POOL_HAZARD_CHEVRON
  );
}

export function isShadedConcretePool(poolIdx: number): boolean {
  return (
    poolIdx === POOL_CONCRETE ||
    poolIdx === POOL_BOARD_CONCRETE ||
    poolIdx === POOL_PRECAST_STAINED
  );
}

export function getExtendedPoolMetersPerTile(poolIdx: number): number {
  if (
    poolIdx === POOL_ROOF ||
    poolIdx === POOL_ALLOY ||
    poolIdx === POOL_LOUVER ||
    poolIdx === POOL_PIPE ||
    poolIdx === POOL_CORRUGATED ||
    poolIdx === POOL_HAZARD_CHEVRON
  ) {
    return METERS_PER_TILE_64;
  }
  return METERS_PER_TILE_128;
}
