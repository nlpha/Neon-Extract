import * as THREE from 'three';
import type { MapDefinition } from '@neon-extract/shared';
import type { AssetLoader } from '../AssetLoader.js';
import {
  createExtractionPadTexture,
  createVaultPadTexture,
} from '../textures/padTextures.js';
import type { MapTextureSet } from './MapTextureSet.js';
import {
  createCyberpunkWorldMaterial,
  createNoirDecalMaterial,
  type SharedShaderUniforms,
} from '../Shaders.js';
import type { AtmosphereController } from './AtmosphereController.js';
import {
  applyCylinderWorldUVs,
  applyWorldBoxProjectedUVs,
  METERS_PER_TILE_128,
  METERS_PER_TILE_64,
  normalizeForMerge,
  type ExtractVisual,
  type MapResourceTracker,
} from './MeshGeometryUtils.js';
import type { OcclusionCutawaySystem } from './OcclusionCutawaySystem.js';

export interface StreetLayerBuilderContext {
  group: THREE.Group;
  tracker: MapResourceTracker;
  assetLoader?: AssetLoader;
  cutaway: OcclusionCutawaySystem;
  atmosphere: AtmosphereController;
  extractVisuals: ExtractVisual[];
}

export function buildGround(
  ctx: StreetLayerBuilderContext,
  map: MapDefinition,
  sharedUniforms: SharedShaderUniforms,
  shadowProxyMat: THREE.MeshBasicMaterial,
  textures: MapTextureSet
): void {
  const { map: asphaltTex, bump: asphaltBump, rough: asphaltRough } = textures.asphalt;
  const { map: concreteTex, bump: concreteBump, rough: concreteRough } = textures.concrete;
  const repX = map.bounds.width / METERS_PER_TILE_128;
  const repZ = map.bounds.depth / METERS_PER_TILE_128;
  asphaltTex.repeat.set(repX, repZ);
  asphaltBump.repeat.set(repX, repZ);
  asphaltRough.repeat.set(repX, repZ);

  const groundGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(map.bounds.width, map.bounds.depth));
  groundGeo.rotateX(-Math.PI / 2);

  const groundMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0xffffff,
      map: asphaltTex,
      bumpMap: asphaltBump,
      bumpScale: 0.035,
      roughnessMap: asphaltRough,
      roughness: 1.0,
      metalness: 0.04,
      groundVariation: true,
      fovDimFactor: 0.34,
      sharedUniforms,
    })
  );

  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  ctx.group.add(ground);

  const hw = map.bounds.width * 0.5;
  const hd = map.bounds.depth * 0.5;
  const borderMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0xffffff,
      map: concreteTex,
      bumpMap: concreteBump,
      bumpScale: 0.045,
      roughnessMap: concreteRough,
      emissive: 0x000000,
      roughness: 1.0,
      metalness: 0.08,
      topSideContrast: true,
      contactAO: true,
      side: THREE.FrontSide,
      fovDimFactor: 0.36,
      sharedUniforms,
    })
  );

  const wallSpecs: Array<[number, number, number, number]> = [
    [0, -hd - 1, map.bounds.width + 4, 2],
    [0, hd + 1, map.bounds.width + 4, 2],
    [-hw - 1, 0, 2, map.bounds.depth],
    [hw + 1, 0, 2, map.bounds.depth],
  ];
  for (const [bx, bz, bw, bd] of wallSpecs) {
    const wallGeo = ctx.tracker.trackGeo(new THREE.BoxGeometry(bw, 5, bd));
    wallGeo.translate(0, 2.5, 0);
    applyWorldBoxProjectedUVs(wallGeo, METERS_PER_TILE_128);

    const shadowMesh = new THREE.Mesh(wallGeo, shadowProxyMat);
    shadowMesh.position.set(bx, 0, bz);
    shadowMesh.castShadow = true;
    shadowMesh.receiveShadow = false;

    const opaqueMesh = new THREE.Mesh(wallGeo, borderMat);
    opaqueMesh.position.set(bx, 0, bz);
    opaqueMesh.castShadow = false;
    opaqueMesh.receiveShadow = true;

    const ghostMat = ctx.tracker.trackMat(
      createCyberpunkWorldMaterial({
        color: 0xffffff,
        map: concreteTex,
        bumpMap: concreteBump,
        bumpScale: 0.045,
        roughnessMap: concreteRough,
        emissive: 0x000000,
        roughness: 1.0,
        metalness: 0.08,
        topSideContrast: true,
        contactAO: true,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
        side: THREE.FrontSide,
        fovDimFactor: 0.36,
        sharedUniforms,
      })
    );
    const ghostMesh = new THREE.Mesh(wallGeo, ghostMat);
    ghostMesh.position.set(bx, 0, bz);
    ghostMesh.castShadow = false;
    ghostMesh.receiveShadow = true;
    ghostMesh.renderOrder = 5;
    ghostMesh.visible = false;

    ctx.group.add(shadowMesh, opaqueMesh, ghostMesh);
    ctx.cutaway.borderWallEntries.push({
      aabb: {
        minX: bx - bw * 0.5,
        maxX: bx + bw * 0.5,
        minZ: bz - bd * 0.5,
        maxZ: bz + bd * 0.5,
      },
      height: 5,
      opaqueMesh,
      ghostMesh,
      ghostMat,
      fadeFactor: 0,
      holdTimerSec: 0,
      isGhostVisible: false,
    });
  }
}

export function buildZones(
  ctx: StreetLayerBuilderContext,
  map: MapDefinition,
  sharedUniforms: SharedShaderUniforms,
  unitBox: THREE.BoxGeometry,
  unitCylinder: THREE.CylinderGeometry,
  textures: MapTextureSet
): void {
  const { map: alloyTex, bump: alloyBump, rough: alloyRough } = textures.alloy;
  const extractDeckMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createExtractionPadTexture()), sharedUniforms, {
      fovDimFactor: 0.38,
    })
  );
  const vaultDeckMat = ctx.tracker.trackMat(
    createNoirDecalMaterial(ctx.tracker.trackTex(createVaultPadTexture()), sharedUniforms, {
      fovDimFactor: 0.38,
    })
  );
  const zoneSteelMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0xffffff,
      map: alloyTex,
      bumpMap: alloyBump,
      bumpScale: 0.035,
      roughnessMap: alloyRough,
      roughness: 1.0,
      metalness: 0.42,
      contactAO: true,
      fovDimFactor: 0.36,
      sharedUniforms,
    })
  );
  const vaultConsoleMat = ctx.tracker.trackMat(
    createCyberpunkWorldMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.55,
      roughness: 0.4,
      metalness: 0.25,
      fovDimFactor: 0.42,
      sharedUniforms,
    })
  );
  const extractBeaconHeadMat = ctx.tracker.trackMat(
    new THREE.MeshBasicMaterial({ color: 0xff9633 })
  );

  const poleGeo = ctx.tracker.trackGeo(normalizeForMerge(unitCylinder));
  applyCylinderWorldUVs(poleGeo, 0.09, 2.8, METERS_PER_TILE_64);
  poleGeo.scale(0.18, 2.8, 0.18);

  const postGeo = ctx.tracker.trackGeo(normalizeForMerge(unitBox));
  postGeo.scale(0.32, 2.9, 0.32);
  applyWorldBoxProjectedUVs(postGeo, METERS_PER_TILE_64);

  for (const z of map.zones) {
    const deckSize = z.radius * 2.15;
    const deckGeo = ctx.tracker.trackGeo(new THREE.PlaneGeometry(deckSize, deckSize));
    deckGeo.rotateX(-Math.PI / 2);

    if (z.type === 'EXTRACTION_PAD') {
      const deckMesh = new THREE.Mesh(deckGeo, extractDeckMat);
      deckMesh.position.set(z.x, 0.025, z.z);
      deckMesh.receiveShadow = true;

      const ringGeo = ctx.tracker.trackGeo(new THREE.RingGeometry(0.45, 0.62, 8));
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = ctx.tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff9633,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.set(z.x, 0.045, z.z);

      const beaconGeo = ctx.tracker.trackGeo(new THREE.CylinderGeometry(0.22, 0.48, 24, 10, 1, true));
      const beaconMat = ctx.tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff9633,
          transparent: true,
          opacity: 0.05,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
      beaconMesh.position.set(z.x, 12, z.z);

      ctx.group.add(deckMesh, ringMesh, beaconMesh);
      ctx.atmosphere.sodiumAnchors.push({ x: z.x, y: 5.8, z: z.z });

      const stanchionOff = z.radius * 0.88;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const px = z.x + sx * stanchionOff;
          const pz = z.z + sz * stanchionOff;
          const pole = new THREE.Mesh(poleGeo, zoneSteelMat);
          pole.position.set(px, 1.4, pz);
          pole.castShadow = true;
          const lamp = new THREE.Mesh(unitBox, extractBeaconHeadMat);
          lamp.position.set(px, 2.85, pz);
          lamp.scale.set(0.26, 0.14, 0.26);
          ctx.group.add(pole, lamp);
        }
      }

      ctx.extractVisuals.push({
        zoneId: z.id,
        x: z.x,
        z: z.z,
        radius: z.radius,
        ringMesh,
        beaconMesh,
        beaconMat,
        lastActive: null,
      });
    } else if (z.type === 'RD_VAULT') {
      const deckMesh = new THREE.Mesh(deckGeo, vaultDeckMat);
      deckMesh.position.set(z.x, 0.024, z.z);
      deckMesh.receiveShadow = true;
      ctx.group.add(deckMesh);
      ctx.atmosphere.vaultAnchors.push({ x: z.x, y: 4.5, z: z.z });

      const offX = z.radius - 0.1;
      for (const sx of [-1, 1]) {
        const px = z.x + sx * offX;
        const post = new THREE.Mesh(postGeo, zoneSteelMat);
        post.position.set(px, 1.45, z.z);
        post.castShadow = true;
        const screen = new THREE.Mesh(unitBox, vaultConsoleMat);
        screen.position.set(px, 1.25, z.z + 0.18);
        screen.scale.set(0.24, 0.36, 0.08);
        ctx.group.add(post, screen);
      }
      const beamW = offX * 2 + 0.32;
      const beamGeo = ctx.tracker.trackGeo(normalizeForMerge(unitBox));
      beamGeo.scale(beamW, 0.26, 0.32);
      applyWorldBoxProjectedUVs(beamGeo, METERS_PER_TILE_64);
      const beam = new THREE.Mesh(beamGeo, zoneSteelMat);
      beam.position.set(z.x, 2.95, z.z);
      beam.castShadow = true;
      ctx.group.add(beam);
    }
  }
}
