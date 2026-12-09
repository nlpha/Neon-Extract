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

/**
 * Active `.glb` asset manifest preloaded at client boot.
 * Legacy Kenney CC0 placeholders were removed; add Phase 5 custom `.glb` entries here
 * keyed by their cityscape `meshId` (see `CITYSCAPE_ASSET_SLOTS` in `AssetCatalog.ts`).
 */
export const CLIENT_ASSET_MANIFEST: AssetManifestEntry[] = [];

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

  public hasLoaded(id: string): boolean {
    return this.cache.has(id);
  }

  public getLoadedIds(): string[] {
    return Array.from(this.cache.keys());
  }

  public dispose(): void {
    this.cache.clear();
    this.inflight.clear();
    this.dracoLoader.dispose();
  }
}
