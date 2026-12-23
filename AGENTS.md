---
description: Compact architecture map, build/test commands, and token-saving navigation rules for neon-extract.
---

# neon-extract — Agent Guide

TypeScript ESM monorepo (`"type": "module"`, use `.js` extensions in relative TS imports) for a 3D top-down/isometric extraction shooter.

## Commands

* **Build shared (required after editing `packages/shared`):** `npm run build:shared`
* **Full build:** `npm run build` (`shared` -> `server` -> `client`)
* **Full tests:** `npm test` (`build:shared` + shared tests + server tests)
* **Targeted test (faster, less output):**
  * Shared: `npm --workspace=@neon-extract/shared exec -- node --import tsx --test src/__tests__/<file>.test.ts`
  * Server: `npm --workspace=@neon-extract/server exec -- node --import tsx --test src/__tests__/<file>.test.ts`
* **Client typecheck only:** `npm --workspace=@neon-extract/client exec -- tsc --noEmit`
* **Dev servers:** `npm run dev:server` (HTTP/WS on `:3001`, SQLite at `apps/server/data/neon-extract.sqlite`), `npm run dev:client` (Vite; query params: `?dev=1`, `?showcase=1`, `?seed=...&corp=...&rot=...`)
* **Map preview SVGs:** `npm run map:preview` (`scripts/renderMapPreview.ts`)
* **1-shot 3D QA contact sheet:** `npm run qa:capture -- --seed=qa-visual-01 --corp=KUROGANE` (or `--mode=showcase`; auto-starts Vite, drives `window.__neonDebug` via headless Chrome/Edge, outputs `qa-output/contact-sheet.png` + `qa-report.json`)

## Workspace Map

### `packages/shared/src/` (`@neon-extract/shared`, barrel: `index.ts`)
* **Contracts & core math:** `constants.ts`, `protocol.ts` (MsgPack/WS), `items.ts`, `gridInventory.ts`, `mapSchema.ts`, `geometry.ts`, `spatialGrid.ts`, `physicsHelpers.ts`, `validateMap.ts`
* **Procedural map gen:** `WorldGenerator.ts` (entry: `generateOuterLayerMap`) + `worldgen/`:
  * Layout/macro: `macroBoundaries.ts`, `arteries.ts`, `organicCarving.ts`, `plazas.ts`, `compounds.ts`, `zonesAndAnchors.ts`
  * Population/buildings: `blockPopulation.ts`, `blockFinalization.ts`, `enterableBuildings.ts`, `floorVariants.ts`, `population/` (`alleyBlock.ts`, `compound.ts`, `placement.ts`, `towerBlock.ts`, `warehouseYard.ts`)
  * Details/props: `overheadPipes.ts`, `skybridges.ts`, `roadFurniture.ts`, `cityUtilities.ts`, `primitives.ts`
* **Tests:** `src/__tests__/shared.test.ts`, `src/__tests__/worldGenerator.test.ts`

### `apps/server/src/` (`@neon-extract/server`, Rapier2D + `ws` + `better-sqlite3`)
* **Entry & network:** `index.ts` (env: `PORT`, `NEON_DB_PATH`, `MAP_SEED`, `MAP_CORP`, `MAP_ROT`, `MAP_BULKHEAD`), `net/GameServer.ts`, `net/HttpRouter.ts`, `api/AuthToken.ts`
* **Simulation (`sim/`):** `SimulationWorld.ts` (main loop), `InstanceManager.ts`, `PlayerTickSystem.ts`, `CombatSystem.ts`, `AIDrone.ts`, `NavGrid.ts`, `LootSystem.ts`, `ExtractionSystem.ts`, `RewindHistory.ts`, `SnapshotBuilder.ts`, `SimTypes.ts`
* **Persistence (`db/`):** `dbWorker.ts`, `DbWorkerClient.ts`, `profileRepo.ts`, `inventoryTx.ts`, `marketTx.ts`, `raidTx.ts`
* **Tests:** `src/__tests__/integration.test.ts`, `src/__tests__/phase2.test.ts`, `src/__tests__/robustness.test.ts`

### `apps/client/src/` (`@neon-extract/client`, Three.js + Vite + Rapier2D)
* **Entry & app loop:** `main.ts`, `app/GameSession.ts`, `app/InputController.ts`, `app/RenderPipeline.ts`
* **Engine (`engine/`):** `MapRenderer.ts`, `EntityRenderer.ts`, `CameraController.ts`, `VisibilitySystem.ts`, `VfxManager.ts`, `AimIndicator.ts`, `Shaders.ts`, `AssetLoader.ts`, `AssetCatalog.ts`, `ShowcaseMap.ts`
* **Map meshes (`engine/map/`):** `BuildingMeshBuilder.ts`, `EnterableBuildingBuilder.ts`, `OrganicLayoutBuilder.ts`, `StreetLayerBuilder.ts`, `CoverPropBuilder.ts`, `OcclusionCutawaySystem.ts`, `AtmosphereController.ts`, `MeshGeometryUtils.ts`, `MapTextureSet.ts`
* **Procedural textures (`engine/textures/`):** `groundTextures.ts`, `wallTextures.ts`, `propTextures.ts`, `padTextures.ts`, `textureUtils.ts`
* **Net & audio:** `net/NetClient.ts`, `net/ApiClient.ts`, `net/Prediction.ts`, `audio/SpatialAudio.ts`
* **UI (`ui/`):** `HUD.ts`, `LobbyUI.ts`, `RaidModals.ts`, `GridBackpackWidget.ts`, `EquipmentDollWidget.ts`, `ShowcaseOverlay.ts`
* **Dev:** `dev/` (`DevTools.ts`, `DebugBridge.ts` — dev-only `window.__neonDebug` API + `?dev=1` URL QA hooks (`?cam=x,z,h,yaw`, `?tp=x,z,floor`, `?hud=0`, `?walk=1`) + `body[data-neon-telemetry]` JSON mirror; works standalone with `dev:client`, `DevMinimap.ts`, `ScaleInspector.ts`)

## Navigation & Context Hygiene

* **Docs:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROADMAP.md](docs/ROADMAP.md) hold high-level pillars and plans; treat `packages/` and `apps/` as the source of truth for implementation details.
* **Avoid full reads of large files:** Use targeted symbol/regex search (or Serena MCP if enabled) and read only the needed line ranges, especially for 1,000+ line files (`enterableBuildings.ts`, `BuildingMeshBuilder.ts`, `OrganicLayoutBuilder.ts`, `VfxManager.ts`, `EnterableBuildingBuilder.ts`).
* **Shared package builds:** Server and client import `@neon-extract/shared` from `packages/shared/dist`. Rebuild `shared` before testing changes that cross package boundaries.
* **Token-efficient verification ladder:**
  * Logic/sim/worldgen balance -> `npm test` (no browser needed).
  * Macro layout/roads/compounds -> `npm run map:preview` SVGs.
  * 3D art/shaders/cutaway/lighting -> `npm run qa:capture` and inspect the single `qa-output/contact-sheet.png` (medium res) + `qa-output/qa-report.json` instead of multi-turn browser agent loops. Reserve the interactive browser agent for multi-step UI interaction flows.
