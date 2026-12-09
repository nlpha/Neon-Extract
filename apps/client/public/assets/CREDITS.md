# Client 3D Asset Credits & Future GLB Pipeline

Legacy CC0 Kenney `.glb` placeholder models have been removed from `apps/client/public/assets/models/`.

## Adding Future `.glb` Assets (Phase 5 Art Pass)

1. Place compressed `.glb` files in `apps/client/public/assets/models/<meshId>.glb`.
2. Register each entry in `CLIENT_ASSET_MANIFEST` inside `apps/client/src/engine/AssetLoader.ts` using its cityscape `meshId` (see `CITYSCAPE_ASSET_SLOTS` in `apps/client/src/engine/AssetCatalog.ts`).
3. `AssetLoader` automatically enforces `NearestFilter` textures and the `10 MB` gzipped client asset budget (`MAX_CLIENT_ASSET_BUDGET_BYTES`).
4. Both the live 800m cityscape (`CoverPropBuilder` / `BuildingMeshBuilder`) and the **Asset Showcase** (`?showcase=1`) will automatically pick up registered `.glb` models and update their status from `GRAY-BOX` to `GLB READY`.

**Current Payload:** `0` bytes (`0` registered `.glb` assets; procedural gray-box massing active).
