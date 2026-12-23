import './style.css';
import {
  CORP_THEMES,
  MAP_ORIENTATIONS,
  generateOuterLayerMap,
  type CorpTheme,
  type MapDefinition,
  type MapOrientationDeg,
} from '@neon-extract/shared';
import { GameSession } from './app/GameSession.js';
import { RenderPipeline } from './app/RenderPipeline.js';
import { AssetLoader, CLIENT_ASSET_MANIFEST } from './engine/AssetLoader.js';
import { createShowcaseSceneData } from './engine/ShowcaseMap.js';

async function loadInitialMap(
  searchParams: URLSearchParams,
  allowLocalFallback: boolean
): Promise<MapDefinition> {
  const reqSeed = searchParams.get('seed')?.trim();
  const reqCorp = searchParams.get('corp')?.trim()?.toUpperCase();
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
        return (await regenRes.json()) as MapDefinition;
      }
    } catch {
      // Ignore if dev endpoint is disabled or players are in raid; fall back to active /api/map
    }
  }

  try {
    const apiRes = await fetch('/api/map');
    if (apiRes.ok) {
      return (await apiRes.json()) as MapDefinition;
    }
  } catch {
    // Handled by fallback below
  }
  if (searchParams.get('showcase') === '1') {
    return createShowcaseSceneData().map;
  }
  if (allowLocalFallback) {
    const corpTheme: CorpTheme = CORP_THEMES.includes(reqCorp as CorpTheme)
      ? (reqCorp as CorpTheme)
      : 'KUROGANE';
    const parsedRot = reqRotRaw ? Number(reqRotRaw) : 0;
    const orientationDeg: MapOrientationDeg = MAP_ORIENTATIONS.includes(parsedRot as MapOrientationDeg)
      ? (parsedRot as MapOrientationDeg)
      : 0;
    return generateOuterLayerMap({
      seed: reqSeed || 'dev-local',
      corpTheme,
      orientationDeg,
    });
  }
  throw new Error('Failed to fetch /api/map from server');
}

async function bootstrap(): Promise<void> {
  const appEl = document.getElementById('app')!;
  const searchParams = new URLSearchParams(window.location.search);
  const isDevToolsEnabled = import.meta.env.DEV || searchParams.get('dev') === '1';

  const mapDef = await loadInitialMap(searchParams, isDevToolsEnabled);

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
