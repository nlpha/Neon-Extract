import './style.css';
import * as THREE from 'three';
import type { MapDefinition, MapValidationResult } from '@neon-extract/shared';
import { GameSession } from './app/GameSession.js';
import { LOFI_RENDER_SCALE, RenderPipeline } from './app/RenderPipeline.js';
import { AssetLoader, CLIENT_ASSET_MANIFEST } from './engine/AssetLoader.js';
import { createSharedShaderUniforms } from './engine/Shaders.js';
import { createShowcaseSceneData } from './engine/ShowcaseMap.js';

export { LOFI_RENDER_SCALE };

async function loadInitialMap(
  isEditorMode: boolean,
  searchParams: URLSearchParams
): Promise<{ mapDef: MapDefinition; initialValidation?: MapValidationResult }> {
  if (isEditorMode) {
    try {
      const devRes = await fetch('/__dev/load-map');
      if (devRes.ok) {
        const payload = (await devRes.json()) as {
          map: MapDefinition;
          validation?: MapValidationResult;
        };
        return { mapDef: payload.map, initialValidation: payload.validation };
      }
    } catch {
      // Fallback to /api/map below
    }
  }

  const reqSeed = searchParams.get('seed')?.trim();
  const reqCorp = searchParams.get('corp')?.trim();
  const reqRotRaw = searchParams.get('rot')?.trim();
  if (reqSeed || reqCorp || reqRotRaw) {
    try {
      const regenRes = await fetch('/api/dev/regenerate-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(reqSeed ? { seed: reqSeed } : {}),
          ...(reqCorp ? { corpTheme: reqCorp } : {}),
          ...(reqRotRaw !== undefined && reqRotRaw !== '' ? { orientationDeg: Number(reqRotRaw) } : {}),
        }),
      });
      if (regenRes.ok) {
        return { mapDef: (await regenRes.json()) as MapDefinition };
      }
    } catch {
      // Ignore if dev endpoint is disabled or players are in raid; fall back to active /api/map
    }
  }

  try {
    const apiRes = await fetch('/api/map');
    if (apiRes.ok) {
      return { mapDef: (await apiRes.json()) as MapDefinition };
    }
  } catch {
    if (searchParams.get('showcase') === '1') {
      return { mapDef: createShowcaseSceneData().map };
    }
    throw new Error('Failed to fetch /api/map from server');
  }
  if (searchParams.get('showcase') === '1') {
    return { mapDef: createShowcaseSceneData().map };
  }
  throw new Error('Failed to fetch /api/map from server');
}

async function bootstrap(): Promise<void> {
  const appEl = document.getElementById('app')!;
  const searchParams = new URLSearchParams(window.location.search);
  const isEditorMode = searchParams.get('editor') === '1';
  const isDevToolsEnabled = import.meta.env.DEV || searchParams.get('dev') === '1';

  const { mapDef, initialValidation } = await loadInitialMap(isEditorMode, searchParams);

  const assetLoader = new AssetLoader();
  const budgetReport = await assetLoader.preloadManifest(CLIENT_ASSET_MANIFEST);
  if (CLIENT_ASSET_MANIFEST.length > 0) {
    console.info(
      `[AssetLoader] Preloaded ${CLIENT_ASSET_MANIFEST.length} GLB models (${budgetReport.totalBytes} / ${budgetReport.budgetBytes} bytes)`
    );
  } else {
    console.info(
      `[AssetLoader] 0 GLB models registered — running procedural gray-box massing (budget: ${budgetReport.budgetBytes} bytes)`
    );
  }

  const pipeline = new RenderPipeline(appEl);
  pipeline.bindResize();

  if (isEditorMode) {
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    dummyTex.needsUpdate = true;
    const sharedUniforms = createSharedShaderUniforms(dummyTex);

    const { MapEditor } = await import('./editor/MapEditor.js');
    const editor = new MapEditor({
      appEl,
      renderer: pipeline.renderer,
      scene: pipeline.scene,
      camera: pipeline.camCtrl.camera,
      sharedUniforms,
      assetLoader,
      initialMap: mapDef,
      initialValidation,
      updateShadowFocus: pipeline.updateShadowFocus,
      renderFrame: pipeline.render,
    });

    let lastEdTime = performance.now();
    const editorFrame = (now: number): void => {
      requestAnimationFrame(editorFrame);
      const dtMs = Math.min(100, now - lastEdTime);
      lastEdTime = now;
      editor.update(dtMs, now);
      pipeline.render();
    };
    requestAnimationFrame(editorFrame);
    return;
  }

  const session = await GameSession.create({
    appEl,
    pipeline,
    assetLoader,
    mapDef,
    enableDevTools: isDevToolsEnabled,
  });
  await session.start();
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap NEON EXTRACT client:', err);
});
