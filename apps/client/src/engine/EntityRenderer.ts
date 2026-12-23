import * as THREE from 'three';
import { floorToElevationY, type EntitySnapshot } from '@neon-extract/shared';
import { AIM_PLANE_Y } from './CameraController.js';
import { createSilhouetteMaterial } from './Shaders.js';

// Shared static geometries (never disposed on entity removal)
const PROXY_TORSO_GEO = new THREE.CylinderGeometry(0.32, 0.38, 1.0, 8);
const PROXY_SHOULDER_GEO = new THREE.BoxGeometry(0.26, 0.24, 0.28);
const PROXY_HEAD_GEO = new THREE.BoxGeometry(0.42, 0.36, 0.42);
const PROXY_HEADCAP_GEO = new THREE.BoxGeometry(0.38, 0.08, 0.38);
const PROXY_VISOR_GEO = new THREE.BoxGeometry(0.12, 0.12, 0.36);
const PROXY_BARREL_GEO = new THREE.BoxGeometry(0.65, 0.12, 0.14);
const PROXY_AURA_GEO = new THREE.SphereGeometry(0.68, 12, 10);
const PROXY_SIL_TORSO_GEO = new THREE.CylinderGeometry(0.34, 0.4, 1.02, 8);
const PROXY_SIL_HEAD_GEO = new THREE.BoxGeometry(0.44, 0.38, 0.44);

const DRONE_CORE_GEO = new THREE.OctahedronGeometry(0.38, 1);
const DRONE_EYE_GEO = new THREE.SphereGeometry(0.14, 8, 8);
const DRONE_RING_GEO = new THREE.TorusGeometry(0.46, 0.05, 6, 16);

const LOOT_GEM_GEO = new THREE.OctahedronGeometry(0.28, 0);
const LOOT_BEAM_GEO = new THREE.CylinderGeometry(0.06, 0.24, 2.2, 8, 1, true);

const CONT_BODY_GEO = new THREE.BoxGeometry(1.15, 0.72, 0.85);
const CONT_LID_GEO = new THREE.BoxGeometry(1.2, 0.1, 0.9);
const CONT_BEACON_GEO = new THREE.CylinderGeometry(0.08, 0.32, 2.4, 8, 1, true);

// Shared static materials
const LOCAL_BODY_MAT = new THREE.MeshStandardMaterial({
  color: 0x4a5566,
  roughness: 0.68,
  metalness: 0.35,
});
const REMOTE_BODY_MAT = new THREE.MeshStandardMaterial({
  color: 0x3d4756,
  roughness: 0.68,
  metalness: 0.35,
});
const HIGHLIGHT_MAT = new THREE.MeshStandardMaterial({
  color: 0xe2e8f0,
  roughness: 0.55,
  metalness: 0.35,
});
const BARREL_MAT = new THREE.MeshStandardMaterial({
  color: 0x8c9baa,
  metalness: 0.6,
  roughness: 0.42,
});
const LOCAL_VISOR_MAT = new THREE.MeshStandardMaterial({
  color: 0xff2e4c,
  emissive: 0xff2e4c,
  emissiveIntensity: 1.15,
  roughness: 0.3,
});
const REMOTE_VISOR_MAT = new THREE.MeshStandardMaterial({
  color: 0xff2e4c,
  emissive: 0xff2e4c,
  emissiveIntensity: 1.25,
  roughness: 0.3,
});
const AURA_MAT = new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  wireframe: true,
  transparent: true,
  opacity: 0.35,
});
const SIL_MAT = createSilhouetteMaterial();

const DRONE_HULL_MAT = new THREE.MeshStandardMaterial({
  color: 0x4a5566,
  metalness: 0.52,
  roughness: 0.55,
});
const DRONE_EYE_MAT = new THREE.MeshBasicMaterial({ color: 0xff2e4c });
const DRONE_RING_MAT = new THREE.MeshStandardMaterial({
  color: 0x9aa9b8,
  metalness: 0.6,
  roughness: 0.45,
});

const LOOT_GEM_MAT = new THREE.MeshBasicMaterial({ color: 0xff9633 });
const LOOT_BEAM_MAT = new THREE.MeshBasicMaterial({
  color: 0xff9633,
  transparent: true,
  opacity: 0.16,
  side: THREE.DoubleSide,
  depthWrite: false,
});

const CONT_BODY_MAT = new THREE.MeshStandardMaterial({
  color: 0x4a5566,
  metalness: 0.42,
  roughness: 0.65,
});
const VAULT_LID_MAT = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
const DEATHBOX_LID_MAT = new THREE.MeshBasicMaterial({ color: 0xff9633 });
const VAULT_BEACON_MAT = new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  transparent: true,
  opacity: 0.16,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const DEATHBOX_BEACON_MAT = new THREE.MeshBasicMaterial({
  color: 0xff9633,
  transparent: true,
  opacity: 0.14,
  side: THREE.DoubleSide,
  depthWrite: false,
});

function createProxyMesh(
  isLocal: boolean,
  includeSilhouette: boolean
): { root: THREE.Group; auraMesh: THREE.Mesh } {
  const root = new THREE.Group();
  const bodyMat = isLocal ? LOCAL_BODY_MAT : REMOTE_BODY_MAT;
  const visorMat = isLocal ? LOCAL_VISOR_MAT : REMOTE_VISOR_MAT;

  const torso = new THREE.Mesh(PROXY_TORSO_GEO, bodyMat);
  torso.position.y = 0.65;
  torso.castShadow = true;
  torso.receiveShadow = true;

  const shoulderCap = new THREE.Mesh(PROXY_SHOULDER_GEO, HIGHLIGHT_MAT);
  shoulderCap.position.set(0, 1.04, -0.32);
  shoulderCap.castShadow = true;
  shoulderCap.receiveShadow = true;

  const head = new THREE.Mesh(PROXY_HEAD_GEO, bodyMat);
  head.position.y = 1.32;
  head.castShadow = true;
  head.receiveShadow = true;

  const headCap = new THREE.Mesh(PROXY_HEADCAP_GEO, HIGHLIGHT_MAT);
  headCap.position.y = 1.52;
  headCap.castShadow = true;
  headCap.receiveShadow = true;

  const visor = new THREE.Mesh(PROXY_VISOR_GEO, visorMat);
  visor.position.set(0.2, 1.34, 0);

  const barrel = new THREE.Mesh(PROXY_BARREL_GEO, BARREL_MAT);
  barrel.position.set(0.42, AIM_PLANE_Y, 0.22);
  barrel.castShadow = true;
  barrel.receiveShadow = true;

  const auraMesh = new THREE.Mesh(PROXY_AURA_GEO, AURA_MAT);
  auraMesh.position.y = 0.85;
  auraMesh.name = 'spawn_aura';
  auraMesh.visible = false;

  root.add(torso, shoulderCap, head, headCap, visor, barrel, auraMesh);

  if (includeSilhouette) {
    const silTorso = new THREE.Mesh(PROXY_SIL_TORSO_GEO, SIL_MAT);
    silTorso.position.y = 0.65;
    silTorso.renderOrder = 10;
    const silHead = new THREE.Mesh(PROXY_SIL_HEAD_GEO, SIL_MAT);
    silHead.position.y = 1.32;
    silHead.renderOrder = 10;
    root.add(silTorso, silHead);
  }

  return { root, auraMesh };
}

function createDroneMesh(): THREE.Group {
  const root = new THREE.Group();

  const core = new THREE.Mesh(DRONE_CORE_GEO, DRONE_HULL_MAT);
  core.position.y = 1.05;
  core.castShadow = true;
  core.receiveShadow = true;

  const eye = new THREE.Mesh(DRONE_EYE_GEO, DRONE_EYE_MAT);
  eye.position.set(0.32, 1.05, 0);

  const ring = new THREE.Mesh(DRONE_RING_GEO, DRONE_RING_MAT);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1.05;

  root.add(core, eye, ring);
  return root;
}

function createLootMesh(): THREE.Group {
  const root = new THREE.Group();
  const gem = new THREE.Mesh(LOOT_GEM_GEO, LOOT_GEM_MAT);
  gem.position.y = 0.55;

  const beam = new THREE.Mesh(LOOT_BEAM_GEO, LOOT_BEAM_MAT);
  beam.position.y = 1.1;
  root.add(gem, beam);
  return root;
}

function createContainerMesh(isVault: boolean): THREE.Group {
  const root = new THREE.Group();

  const body = new THREE.Mesh(CONT_BODY_GEO, CONT_BODY_MAT);
  body.position.y = 0.36;
  body.castShadow = true;
  body.receiveShadow = true;

  const lidTrim = new THREE.Mesh(CONT_LID_GEO, isVault ? VAULT_LID_MAT : DEATHBOX_LID_MAT);
  lidTrim.position.y = 0.74;

  const beacon = new THREE.Mesh(CONT_BEACON_GEO, isVault ? VAULT_BEACON_MAT : DEATHBOX_BEACON_MAT);
  beacon.position.y = 1.4;

  root.add(body, lidTrim, beacon);
  return root;
}

interface RemoteEntityEntry {
  kind: string;
  mesh: THREE.Group;
  auraMesh: THREE.Mesh | null;
  lastVisibleAtSec: number;
}

export class EntityRenderer {
  public readonly group = new THREE.Group();
  private readonly localMesh: THREE.Group;
  private readonly localAura: THREE.Mesh;
  private readonly remoteMeshes = new Map<string, RemoteEntityEntry>();
  private readonly activeIds = new Set<string>();

  constructor() {
    const local = createProxyMesh(true, true);
    this.localMesh = local.root;
    this.localAura = local.auraMesh;
    this.group.add(this.localMesh);
  }

  public updateLocal(
    x: number,
    z: number,
    yaw: number,
    spawnProtected: boolean,
    sandevistanActive: boolean,
    elevationY = 0
  ): void {
    this.localMesh.position.set(x, elevationY, z);
    this.localMesh.rotation.y = -yaw;
    this.localAura.visible = spawnProtected || sandevistanActive;
  }

  public clearRemoteEntities(): void {
    for (const entry of this.remoteMeshes.values()) {
      this.group.remove(entry.mesh);
    }
    this.remoteMeshes.clear();
  }

  public updateRemoteEntities(
    entities: EntitySnapshot[],
    isVisibleInFov: (x: number, z: number) => boolean,
    timeSec: number
  ): void {
    this.activeIds.clear();

    for (const e of entities) {
      this.activeIds.add(e.id);
      let entry = this.remoteMeshes.get(e.id);
      if (!entry || entry.kind !== e.kind) {
        if (entry) this.group.remove(entry.mesh);
        let mesh: THREE.Group;
        let auraMesh: THREE.Mesh | null = null;
        if (e.kind === 'AI_DRONE') {
          mesh = createDroneMesh();
        } else if (e.kind === 'LOOT') {
          mesh = createLootMesh();
        } else if (e.kind === 'LOOT_CONTAINER') {
          mesh = createContainerMesh(e.itemId === 'VAULT');
        } else {
          const proxy = createProxyMesh(false, false);
          mesh = proxy.root;
          auraMesh = proxy.auraMesh;
        }
        this.group.add(mesh);
        entry = { kind: e.kind, mesh, auraMesh, lastVisibleAtSec: -1 };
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

      const baseY = e.elevationY ?? floorToElevationY(e.floor ?? 0);
      entry.mesh.position.set(e.x, baseY, e.z);
      if (e.kind === 'LOOT') {
        entry.mesh.rotation.y = timeSec * 2.2;
        entry.mesh.position.y = baseY + Math.sin(timeSec * 4) * 0.08;
      } else if (e.kind === 'LOOT_CONTAINER') {
        entry.mesh.rotation.y = e.yaw;
      } else if (e.kind === 'AI_DRONE') {
        entry.mesh.rotation.y = -e.yaw;
        entry.mesh.position.y = baseY + Math.sin(timeSec * 5 + e.x) * 0.1;
      } else {
        entry.mesh.rotation.y = -e.yaw;
        if (entry.auraMesh) {
          entry.auraMesh.visible = Boolean(e.statusEffects?.includes('SPAWN_PROTECT'));
        }
      }
    }

    for (const [id, entry] of this.remoteMeshes) {
      if (!this.activeIds.has(id)) {
        this.group.remove(entry.mesh);
        this.remoteMeshes.delete(id);
      }
    }
  }
}
