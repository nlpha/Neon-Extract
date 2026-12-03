import * as THREE from 'three';
import type { EntitySnapshot } from '@neon-extract/shared';
import { AIM_PLANE_Y } from './CameraController.js';
import { createSilhouetteMaterial } from './Shaders.js';

function createProxyMesh(
  bodyHex: number,
  visorHex: number,
  emissiveIntensity: number,
  includeSilhouette: boolean
): THREE.Group {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyHex,
    roughness: 0.68,
    metalness: 0.35,
  });
  const highlightMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.55,
    metalness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: visorHex,
    emissive: visorHex,
    emissiveIntensity,
    roughness: 0.3,
  });

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 1.0, 8), bodyMat);
  torso.position.y = 0.65;
  torso.castShadow = true;
  torso.receiveShadow = true;

  const shoulderCap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.28), highlightMat);
  shoulderCap.position.set(0, 1.04, -0.32);
  shoulderCap.castShadow = true;
  shoulderCap.receiveShadow = true;

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.42), bodyMat);
  head.position.y = 1.32;
  head.castShadow = true;
  head.receiveShadow = true;

  const headCap = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 0.38), highlightMat);
  headCap.position.y = 1.52;
  headCap.castShadow = true;
  headCap.receiveShadow = true;

  // Crimson optic visor slit facing +X
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.36), accentMat);
  visor.position.set(0.2, 1.34, 0);

  // Weathered titanium weapon barrel pointing +X
  const barrel = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 0.12, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x8c9baa, metalness: 0.6, roughness: 0.42 })
  );
  barrel.position.set(0.42, AIM_PLANE_Y, 0.22);
  barrel.castShadow = true;
  barrel.receiveShadow = true;

  // Ice-Teal Subdermal / OS shield aura
  const aura = new THREE.Mesh(
    new THREE.SphereGeometry(0.68, 12, 10),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.35,
    })
  );
  aura.position.y = 0.85;
  aura.name = 'spawn_aura';
  aura.visible = false;

  root.add(torso, shoulderCap, head, headCap, visor, barrel, aura);

  if (includeSilhouette) {
    const silMat = createSilhouetteMaterial();
    const silTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 1.02, 8), silMat);
    silTorso.position.y = 0.65;
    silTorso.renderOrder = 10;
    const silHead = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.38, 0.44), silMat);
    silHead.position.y = 1.32;
    silHead.renderOrder = 10;
    root.add(silTorso, silHead);
  }

  return root;
}

function createDroneMesh(): THREE.Group {
  const root = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x4a5566,
    metalness: 0.52,
    roughness: 0.55,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2e4c });
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x9aa9b8,
    metalness: 0.6,
    roughness: 0.45,
  });

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 1), hullMat);
  core.position.y = 1.05;
  core.castShadow = true;
  core.receiveShadow = true;

  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), eyeMat);
  eye.position.set(0.32, 1.05, 0);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.05, 6, 16), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1.05;

  root.add(core, eye, ring);
  return root;
}

function createLootMesh(): THREE.Group {
  const root = new THREE.Group();
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    new THREE.MeshBasicMaterial({ color: 0xff9633 })
  );
  gem.position.y = 0.55;

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.24, 2.2, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xff9633,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.y = 1.1;
  root.add(gem, beam);
  return root;
}

function createContainerMesh(isVault: boolean): THREE.Group {
  const root = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x4a5566,
    metalness: 0.42,
    roughness: 0.65,
  });
  const holoHex = isVault ? 0x38bdf8 : 0xff9633;
  const lidMat = new THREE.MeshBasicMaterial({ color: holoHex });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 0.85), baseMat);
  body.position.y = 0.36;
  body.castShadow = true;
  body.receiveShadow = true;

  const lidTrim = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.9), lidMat);
  lidTrim.position.y = 0.74;

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.32, 2.4, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: holoHex,
      transparent: true,
      opacity: isVault ? 0.16 : 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beacon.position.y = 1.4;

  root.add(body, lidTrim, beacon);
  return root;
}

export class EntityRenderer {
  public readonly group = new THREE.Group();
  private readonly localMesh: THREE.Group;
  private readonly remoteMeshes = new Map<
    string,
    { kind: string; mesh: THREE.Group; lastVisibleAtSec: number }
  >();

  constructor() {
    this.localMesh = createProxyMesh(0x4a5566, 0xff2e4c, 1.15, true);
    this.group.add(this.localMesh);
  }

  public updateLocal(
    x: number,
    z: number,
    yaw: number,
    spawnProtected: boolean,
    sandevistanActive: boolean
  ): void {
    this.localMesh.position.set(x, 0, z);
    this.localMesh.rotation.y = -yaw;
    const aura = this.localMesh.getObjectByName('spawn_aura');
    if (aura) {
      aura.visible = spawnProtected || sandevistanActive;
      if (aura instanceof THREE.Mesh) {
        (aura.material as THREE.MeshBasicMaterial).color.setHex(0x38bdf8);
      }
    }
  }

  public updateRemoteEntities(
    entities: EntitySnapshot[],
    isVisibleInFov: (x: number, z: number) => boolean,
    timeSec: number
  ): void {
    const activeIds = new Set<string>();

    for (const e of entities) {
      activeIds.add(e.id);
      let entry = this.remoteMeshes.get(e.id);
      if (!entry || entry.kind !== e.kind) {
        if (entry) this.group.remove(entry.mesh);
        let mesh: THREE.Group;
        if (e.kind === 'AI_DRONE') mesh = createDroneMesh();
        else if (e.kind === 'LOOT') mesh = createLootMesh();
        else if (e.kind === 'LOOT_CONTAINER') mesh = createContainerMesh(e.itemId === 'VAULT');
        else mesh = createProxyMesh(0x3d4756, 0xff2e4c, 1.25, false);
        this.group.add(mesh);
        entry = { kind: e.kind, mesh, lastVisibleAtSec: -1 };
        this.remoteMeshes.set(e.id, entry);
      }

      const rawVisible = isVisibleInFov(e.x, e.z);
      if (rawVisible) {
        entry.lastVisibleAtSec = timeSec;
      }
      // 0.14s hysteresis grace prevents single-frame strobing at wall corners
      const visible =
        rawVisible || (entry.lastVisibleAtSec >= 0 && timeSec - entry.lastVisibleAtSec <= 0.14);
      entry.mesh.visible = visible;
      if (!visible) continue;

      entry.mesh.position.set(e.x, 0, e.z);
      if (e.kind === 'LOOT') {
        entry.mesh.rotation.y = timeSec * 2.2;
        entry.mesh.position.y = Math.sin(timeSec * 4) * 0.08;
      } else if (e.kind === 'LOOT_CONTAINER') {
        entry.mesh.rotation.y = e.yaw;
      } else if (e.kind === 'AI_DRONE') {
        entry.mesh.rotation.y = -e.yaw;
        entry.mesh.position.y = Math.sin(timeSec * 5 + e.x) * 0.1;
      } else {
        entry.mesh.rotation.y = -e.yaw;
        const aura = entry.mesh.getObjectByName('spawn_aura');
        if (aura) {
          aura.visible = Boolean(e.statusEffects?.includes('SPAWN_PROTECT'));
        }
      }
    }

    for (const [id, entry] of this.remoteMeshes) {
      if (!activeIds.has(id)) {
        this.group.remove(entry.mesh);
        this.remoteMeshes.delete(id);
      }
    }
  }
}
