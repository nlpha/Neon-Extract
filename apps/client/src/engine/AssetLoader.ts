import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MAX_CLIENT_ASSET_BUDGET_BYTES = 10 * 1024 * 1024; // 10MB gzipped budget contract

export interface AssetManifestEntry {
  id: string;
  url: string;
  estimatedBytes: number;
}

export const CLIENT_ASSET_MANIFEST: AssetManifestEntry[] = [
  // Existing Phase 1–4 models (12)
  { id: 'sedan', url: '/assets/models/sedan.glb', estimatedBytes: 219388 },
  { id: 'van', url: '/assets/models/van.glb', estimatedBytes: 224452 },
  { id: 'truck', url: '/assets/models/truck.glb', estimatedBytes: 273876 },
  { id: 'generator', url: '/assets/models/generator.glb', estimatedBytes: 10220 },
  { id: 'cargo_crate', url: '/assets/models/cargo_crate.glb', estimatedBytes: 44616 },
  { id: 'barrier', url: '/assets/models/barrier.glb', estimatedBytes: 8928 },
  { id: 'roadblock', url: '/assets/models/roadblock.glb', estimatedBytes: 36876 },
  { id: 'pipe_rack', url: '/assets/models/pipe_rack.glb', estimatedBytes: 32528 },
  { id: 'streetlamp', url: '/assets/models/streetlamp.glb', estimatedBytes: 8920 },
  { id: 'roof_hvac', url: '/assets/models/roof_hvac.glb', estimatedBytes: 28044 },
  { id: 'roof_chimney', url: '/assets/models/roof_chimney.glb', estimatedBytes: 19356 },
  { id: 'roof_tank', url: '/assets/models/roof_tank.glb', estimatedBytes: 61312 },

  // Phase 5 Art Pass — Rail & Freight (5)
  { id: 'train_locomotive', url: '/assets/models/train_locomotive.glb', estimatedBytes: 109728 },
  { id: 'train_boxcar', url: '/assets/models/train_boxcar.glb', estimatedBytes: 69744 },
  { id: 'train_tanker', url: '/assets/models/train_tanker.glb', estimatedBytes: 75308 },
  { id: 'train_flatbed', url: '/assets/models/train_flatbed.glb', estimatedBytes: 70520 },
  { id: 'rail_buffer', url: '/assets/models/rail_buffer.glb', estimatedBytes: 10404 },

  // Phase 5 Art Pass — Vehicles (7)
  { id: 'police_cruiser', url: '/assets/models/police_cruiser.glb', estimatedBytes: 138568 },
  { id: 'ambulance_van', url: '/assets/models/ambulance_van.glb', estimatedBytes: 165468 },
  { id: 'hatchback', url: '/assets/models/hatchback.glb', estimatedBytes: 138708 },
  { id: 'suv_armored', url: '/assets/models/suv_armored.glb', estimatedBytes: 124092 },
  { id: 'semi_hauler', url: '/assets/models/semi_hauler.glb', estimatedBytes: 124348 },
  { id: 'truck_flatbed', url: '/assets/models/truck_flatbed.glb', estimatedBytes: 146176 },
  { id: 'wreck_chassis', url: '/assets/models/wreck_chassis.glb', estimatedBytes: 166748 },

  // Phase 5 Art Pass — Street, Utility & Rooftop Greebles (11)
  { id: 'jersey_barrier', url: '/assets/models/jersey_barrier.glb', estimatedBytes: 4036 },
  { id: 'bollard_post', url: '/assets/models/bollard_post.glb', estimatedBytes: 2836 },
  { id: 'dumpster', url: '/assets/models/dumpster.glb', estimatedBytes: 18124 },
  { id: 'container_b', url: '/assets/models/container_b.glb', estimatedBytes: 48724 },
  { id: 'transformer_unit', url: '/assets/models/transformer_unit.glb', estimatedBytes: 51424 },
  { id: 'cooling_tank', url: '/assets/models/cooling_tank.glb', estimatedBytes: 22624 },
  { id: 'radar_dish', url: '/assets/models/radar_dish.glb', estimatedBytes: 32876 },
  { id: 'smokestack', url: '/assets/models/smokestack.glb', estimatedBytes: 15716 },
  { id: 'roof_crane', url: '/assets/models/roof_crane.glb', estimatedBytes: 38084 },
  { id: 'security_booth', url: '/assets/models/security_booth.glb', estimatedBytes: 14496 },
  { id: 'floodlight', url: '/assets/models/floodlight.glb', estimatedBytes: 11432 },
];

export interface AssetBudgetReport {
  ok: boolean;
  totalBytes: number;
  budgetBytes: number;
}

const TEXTURE_SLOTS = ['map', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'normalMap'] as const;

function enforceNearestOnMaterial(mat: THREE.Material): void {
  const record = mat as unknown as Record<string, unknown>;
  for (const slot of TEXTURE_SLOTS) {
    const tex = record[slot];
    if (tex instanceof THREE.Texture) {
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
    }
  }
}

export class AssetLoader {
  private readonly gltfLoader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly cache = new Map<string, GLTF>();
  private readonly inflight = new Map<string, Promise<GLTF>>();

  constructor(dracoDecoderPath = '/assets/draco/') {
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(dracoDecoderPath);

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }

  public verifyBudget(manifest: AssetManifestEntry[]): AssetBudgetReport {
    let totalBytes = 0;
    for (const entry of manifest) {
      totalBytes += entry.estimatedBytes;
    }
    return {
      ok: totalBytes <= MAX_CLIENT_ASSET_BUDGET_BYTES,
      totalBytes,
      budgetBytes: MAX_CLIENT_ASSET_BUDGET_BYTES,
    };
  }

  public async preloadManifest(manifest: AssetManifestEntry[]): Promise<AssetBudgetReport> {
    const report = this.verifyBudget(manifest);
    if (!report.ok) {
      throw new Error(
        `Client asset manifest exceeds budget: ${report.totalBytes} bytes > ${report.budgetBytes} bytes`
      );
    }
    await Promise.all(manifest.map((entry) => this.loadGLB(entry.id, entry.url)));
    return report;
  }

  public async loadGLB(id: string, url: string): Promise<GLTF> {
    const cached = this.cache.get(id);
    if (cached) return cached;

    const pending = this.inflight.get(id);
    if (pending) return pending;

    const promise = this.gltfLoader
      .loadAsync(url)
      .then((gltf) => {
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (Array.isArray(obj.material)) {
              for (const m of obj.material) enforceNearestOnMaterial(m);
            } else if (obj.material) {
              enforceNearestOnMaterial(obj.material);
            }
          }
        });
        this.cache.set(id, gltf);
        return gltf;
      })
      .finally(() => {
        this.inflight.delete(id);
      });

    this.inflight.set(id, promise);
    return promise;
  }

  public getCached(id: string): GLTF | undefined {
    return this.cache.get(id);
  }

  public dispose(): void {
    this.cache.clear();
    this.inflight.clear();
    this.dracoLoader.dispose();
  }
}
