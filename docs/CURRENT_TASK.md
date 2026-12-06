# Current Task — Phase 4A (Completed): Seeded `540m` Organic City Layout & Preview QA

## Status
**Phase 4A is complete** and committed on `phase-4-environment`. Ready to start **Phase 4B** (block cover/interior population + live client/server demo wiring using existing assets).

## What Was Built (Phase 4A)
1. **Macro-Skeleton (`packages/shared/src/WorldGenerator.ts`):**
   - Fixed `540m × 540m` footprint (`2.0m` nav-grid) generated in canonical world orientation (Bulkhead on North `-Z` when present); `orientationDeg` (`0° / 90° / 180° / 270°`) is preserved as metadata for initial spawn camera yaw and future HUD/minimap rotation.
   - **Optional Bulkhead & Chaotic Sector Boundaries:** ~45% of seeds feature the Sealed Inner-City Bulkhead Wall on North; deep Outer-District seeds are sealed on all four edges by mixed chaotic blockages (`COLLAPSE_BLOCKADE`, `JACKKNIFED_CONVOY`, `QUARANTINE_WALL`).
   - **Open At-Grade Arteries (No Overpasses / No Canals):** 1–2 major at-grade (`y = 0`) thoroughfares—a ruined multi-lane `HIGHWAY` (with low median dividers, wrecked convoy cover, and an abandoned `evacCheckpoint` at one mouth) plus an optional diagonal `FREIGHT_RAIL` (with intermittent derailed boxcar cover)—walkable across almost anywhere with clean `INTERSECTION` / `GRADE_CROSSING` gaps.
2. **Two-Tier Organic Carving, City Utilities & Overhead Pipes:**
   - **Block Archetypes (`STREET` / `COMPOUND`, no `ALLEY`):** Reserves **3–5 mega-`COMPOUND` super-blocks** (3–4 street blocks combined, walled with mitered `FULL_WALL` perimeters and 2–3 `GATE` / blown-out `BREACH` openings, driven by `corpTheme`) before subdividing remaining fabric into organic `STREET` blocks.
   - **`CITY_UTILITIES` (2–4 per map):** Reserves open industrial/civic set-piece parcels (`VENTILATION_SHAFT`, `TURBINE_WELL`, `INCINERATOR_PIT`, `SINKHOLE_CHASM`, `SUBSTATION_YARD`, `PIPE_MANIFOLD_HUB`, `CARGO_GANTRY_YARD`, `COOLING_BASIN`) with corp-flavored synergy.
   - **Overhead Industrial Pipe Runs (`y > 4m`):** 2–3 visual-only elevated conduit runs (`STEAM_CONDUIT`, `COOLANT_MAIN`, `POWER_TRUSS`) connecting `CITY_UTILITIES` into nearby `COMPOUND`s and the Bulkhead Wall.
   - Reserves **2–4 clean POI/objective anchor slots** per map.
3. **Validation & Visual QA (`validateMap.ts`, `scripts/renderMapPreview.ts`):**
   - Exact 2D SAT overlap checks for `FULL_WALL` colliders and `cityBlocks`, layout invariants, and single-component walkable connectivity (`>= 2.0m` clearance).
   - `npm run map:preview -- --batch` (and `--seed=... --corp=... --rot=...`) renders 2D SVG blueprints across all 3 `corpTheme` values and orientations.

## Next Up (Phase 4B)
- Populate `STREET` and `COMPOUND` blocks with OBB cover + interiors, and wire generated `540m` maps into the live client/server demo using existing assets (no 3D art rewrite yet).
