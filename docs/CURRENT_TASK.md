# Phase 5: Brutalist Cyberpunk 3D Art, Asset & Texture Overhaul (`phase-5-art-pass`)

## Summary of Changes

### 1. Procedural Pixel-PBR Texture & Stencil Foundry
- Added 20 `NearestFilter` PBR texture sets (`20 px/m` world-space UVs: Albedo + Bump + Roughness + optional Emissive) and 10 transparent noir wall/ground stencils across:
  - `apps/client/src/engine/textures/phase5WallTextures.ts` (`boardConcrete`, `precastStained`, `kuroganeSteel`, `vanguardArmor`, `aegisConcrete`, `corrugatedSiding`, `louverVent`, `skyscraperWindow` with `emissiveMap`, `tarGravelRoof`, `bulkheadArmor`)
  - `apps/client/src/engine/textures/phase5GroundTextures.ts` (`highwayAsphalt`, `boulevardAsphalt`, `localAsphalt`, `alleyPaver`, `sidewalkSlab`, `plazaPaving`, `railBallast`)
  - `apps/client/src/engine/textures/phase5PropTextures.ts` (`containerRust`, `vehicleDistressed`, `hazardChevron`)
  - `apps/client/src/engine/textures/phase5Stencils.ts` (`sector04`, `sector09`, `quarantineBio`, `kuroganeLogo`, `vanguardLogo`, `aegisLogo`, `evacArrow`, `bulkheadWarn`, `highVoltage`, `freightYard`)
- Re-exported all sets via `createPhase5TextureBundle()` in `apps/client/src/engine/ProceduralTextures.ts`, added `emissiveMap` support to `apps/client/src/engine/Shaders.ts`, and wired the bundle into `apps/client/src/engine/MapRenderer.ts`.

### 2. CC0 Low-Poly `.glb` Harvester & Normalizer
- Added deterministic normalizer script `scripts/prepareAssets.mjs` that strips external textures/bright vertex colors and maps official **Kenney.nl CC0 1.0** models into `noir_*` semantic materials (`noir_body`, `noir_dark_steel`, `noir_alloy_trim`, `noir_tire`, `noir_glass`, `noir_amber_light`, `noir_crimson_light`).
- Added **23 new normalized CC0 `.glb` models** (35 total models in `apps/client/public/assets/models/`, total manifest payload **2,568,700 bytes / ~2.45 MB**, well under the 8.5 MB target and 10 MB hard cap):
  - **Rail & Freight (5):** `train_locomotive`, `train_boxcar`, `train_tanker`, `train_flatbed`, `rail_buffer`
  - **Vehicles (7):** `police_cruiser`, `ambulance_van`, `hatchback`, `suv_armored`, `semi_hauler`, `truck_flatbed`, `wreck_chassis`
  - **Street, Utility & Rooftop Greebles (11):** `jersey_barrier`, `bollard_post`, `dumpster`, `container_b`, `transformer_unit`, `cooling_tank`, `radar_dish`, `smokestack`, `roof_crane`, `security_booth`, `floodlight`
- Updated `apps/client/src/engine/AssetLoader.ts` and `apps/client/public/assets/CREDITS.md` with full pack provenance, licenses, URLs, and verified byte sizes.

### 3. Skyscrapers, Corp HQs & Perimeter Walls (`BuildingMeshBuilder.ts` + `buildings/`)
- Removed the Phase 4B gray-box fallback on organic maps while preserving `OcclusionCutawaySystem` whole-building ghost fade, instanced shadow proxies, and strict OBB footprint fidelity.
- Added **16 distinct procedural architectural archetypes**:
  - **7 High-Rise Skyscrapers (`30–65m`):** `ziggurat_tower`, `buttressed_megatower`, `blade_monolith`, `server_fin_tower`, `octagonal_citadel`, `twin_core_tower`, `spire_crown_tower`
  - **6 Mid/Low Industrial (`10–30m`):** `foundry_hall`, `cooling_silo_battery`, `armored_substation`, `cargo_warehouse`, `data_bunker`, `hab_slab`
  - **3 Corp-Themed Compound HQs:** `hq_kurogane` (sleek dark steel, razor fins, `#38bdf8`), `hq_vanguard` (sloped military bastion, armor piers, `#f97316`), `hq_aegis` (civic reactor hall, pipe spines, `#eab308`)
- Detailed compound perimeter walls, Inner-City Bulkhead walls, quarantine walls, rail corridor walls, convoy wreck barriers, collapse rubble walls, and manifold support piers, plus rooftop `.glb` mechanical decks and noir wall stencils.

### 4. Vehicles, Trains & Tactical Cover (`CoverPropBuilder.ts` + `cover/`)
- Removed the Phase 4B gray-box early-return in `CoverPropBuilder.ts` and merged static geometries by material pool.
- Added **22+ distinct train, vehicle, wreck, and tactical cover archetypes** fitted tightly to `LOW_OBSTACLE`, `LOW_COVER`, `MID_COVER`, and `DECOR_ONLY` OBB colliders (4 freight rail car types, 10 vehicle/wreck types with 4 weathered body tints, and 15 street/compound/plaza cover & obstacle designs).

### 5. 4-Tier Roads, Railbeds, Plazas, Recessed `y < 0` Utilities & Skybridges (`OrganicLayoutBuilder.ts` + `StreetLayerBuilder.ts`)
- Upgraded 4-tier road hierarchy (Highways + `evacCheckpoint` gantry/apron, Boulevards + raised medians, Collectors + crosswalks/manholes/drains, Local Streets, Pedestrian Alleys + drainage grates/bollards).
- Upgraded Freight Rail corridors with ballast shoulders, separate timber/concrete ties, twin steel rails, and ribbed grade crossings with signal masts and broken boom arms.
- Added ground-plane circular cutouts in `StreetLayerBuilder.ts` so `CITY_UTILITIES` render genuine recessed `y < 0` shafts (`VENTILATION_SHAFT`, `TURBINE_WELL`, `INCINERATOR_PIT`, `COOLING_BASIN`) with inner walls, ribs, multi-blade turbines, and glowing ember grates.
- Upgraded skybridges into enclosed brutalist truss corridors and `POWER_TRUSS` runs into elevated monorail guideways (`castShadow = true`).

### 6. Expanded Asset & Material Showcase (`ShowcaseMap.ts`)
- Expanded `?showcase=1` into a 7-row labeled museum covering all 7 skyscrapers, 6 industrial buildings, 3 Corp HQs, 7 perimeter/boundary walls, 4 rail cars, 10 vehicles/wrecks, 15 cover/obstacle props, recessed `y < 0` utilities, overhead steam/monorail runs, enclosed skybridges, and the 4-tier road & freight rail diorama.

## Verification Status
- `npm run build` (`shared`, `server`, `client`): **PASS**
- `npm --workspace=@neon-extract/shared run test` (18/18 tests): **PASS**
- `npm run map:preview -- --batch` (6/6 seeds): **PASS**
