# Phase 4B Refinement — Next Stages (Brutalist Mega-Industrial Direction)

> Saved handoff for upcoming sessions.
> - **Core Vibe:** Post-apocalyptic, dark brutalist cyberpunk mega-industrial city.
> - **Primary References:** *Deus Ex: Mankind Divided (Golem City)*, *The Ascent*, *RUINER*, *BLAME!*.
> - **Strict Scope:** Gray-box demo geometry ONLY (no Phase 5 art pass, textures, or new art directions) and **no enterable buildings** yet.

---

## Completed in Previous Session (`aeea23d` on `phase-4-environment`)
- **4-Tier Road Hierarchy & Neighborhoods:**
  - Orthogonal city grid (`CANYON_CORE`, `SPRAWL_MAZE`, `CARGO_FRINGE`), continuous Highway-frontage blocks, strict road hierarchy (`Highway ↔ Boulevard / Collector` only; `Local Street / Pedestrian Alley ↔ Boulevard / Collector` only), unified car-road asphalt, visual-only raised sidewalk curbs, and `rail_corridor_wall` (`4.5m` `FULL_WALL`) + `rail_wall_rubble` with 3–5 irregular wide shattered breaches per rail side, dead-end turnarounds, and big-road grade crossings.
- **Structured Road Furniture:**
  - Boulevard-to-Highway pileups, boulevard sector checkpoints, transit stops, median strips, and collector curb pockets (`packages/shared/src/worldgen/roadFurniture.ts`).
- **DevTools & Showcase:**
  - Upgraded HiDPI Dev Inspector minimap (`2x` toggle, neighborhood colors, full road network), **View Bookmark (`COPY` / `LOAD` / `LAST` + URL `?dev=1&seed=...&x=...&z=...&h=...&yaw=...` auto-load)**, and Row 5 **Path Hierarchy Diorama** + `rail_corridor_wall` in `apps/client/src/engine/ShowcaseMap.ts`.
- **Priority 2 — Brutalist Mega-Industrial Block & Compound Layouts (Completed):**
  - `STREET` layouts in `packages/shared/src/worldgen/blockPopulation.ts`: **`MONOLITH_SLAB`** (5 variants: `STEPPED_PODIUM`, `BLOCK_CLUSTER`, `TWIN_SLABS`, `ZIGGURAT`, `TWIN_TOWER_PLINTH`), **`SERVICE_TRENCH`** (3 variants: `LINEAR_TRENCH`, `CROSS_TRENCH`, `Z_BAFFLE`), and **`INDUSTRIAL_YARD`** (3 variants: `SIDE_WAREHOUSE`, `CORRIDOR_YARD`, `CORNER_STAGE`), with graceful greedy fallback.
  - `COMPOUND` layouts by tier: **`STANDARD`** (`CITADEL_COURTYARD`, `TWIN_WING_HQ`, `LOGISTICS_DEPOT`), **`MEGA`** (`FORTRESS_CITADEL`, `DATA_VAULT_CAMPUS`, `REACTOR_FOUNDRY`), and **`SUPER_MEGA`** (`MEGACORP_ARCOLOGY`, `BLACKSITE_GRID`).
  - Expanded DevTools panel (`apps/client/src/dev/devTools.css`, `DevTools.ts`) with `MON` / `TRN` / `YRD` & compound tier/variant minimap badges, live `BLOCK` HUD readout, and `MONOLITH` / `TRENCH` / `YARD` jump buttons.
  - Extended Asset Showcase (`apps/client/src/engine/ShowcaseMap.ts`) with Rows 6–10 covering all brutalist block variants plus `STANDARD`, `MEGA`, and `SUPER_MEGA` compounds.

---

## Priority 1 — Overhead Megastructure Layer & Camera Cutaway (Formerly Stage 4)
*Highest impact for the Golem City / The Ascent / BLAME! oppressive vertical feel.*

**Target files:**
- `packages/shared/src/mapSchema.ts` & `packages/shared/src/validateMap.ts`
- `packages/shared/src/worldgen/overheadPipes.ts`
- `packages/shared/src/worldgen/skybridges.ts`
- `apps/client/src/engine/map/OrganicLayoutBuilder.ts`
- `apps/client/src/engine/map/OcclusionCutawaySystem.ts`
- `apps/client/src/dev/DevTools.ts` & `scripts/renderMapPreview.ts`

### Plan
1. **Schema (`overheadGantries?: OverheadGantry[]`):**
   - Visual-only overhead structures (`elevationY > 4.0`, zero ground collision) with kinds: `CHECKPOINT_GANTRY`, `SIGNAL_ARCH`, `ALLEY_TRUSS`.
   - Validate in `validateMap.ts` (`elevationY > 4.0`, finite dimensions).
2. **Overhead Generators:**
   - **Heavy Security Checkpoint Gantries (`y = 6.5m`):** Brutalist concrete/steel portal frames spanning Boulevard checkpoints & Highway approaches (*RUINER* / *The Ascent*).
   - **Massive Signal / Structural Arches (`y = 7.5–9.0m`):** Spanning Highways & Boulevards near intersections (*BLAME!* / *The Ascent*).
   - **Claustrophobic Alley Truss & Pipe Bundles (`y = 4.8–6.2m`):** Dense overhead utility trusses and conduit bundles crisscrossing above `SPRAWL_MAZE` alleys and `CANYON_CORE` canyons so the sky feels blocked out (*Golem City*).
   - **Boulevard-Spanning & Stacked Skybridges (`skybridges.ts`):** Support `24–36m` skybridges crossing Boulevards (with optional center median support pier) and multi-level stacked skybridge pairs in `CANYON_CORE` (*BLAME!* / *Golem City*).
3. **3D Rendering & Camera Cutaway:**
   - Render all overhead gantries/trusses/skybridges with `castShadow = true` for harsh brutalist street shadows.
   - Register wide/tall overhead decks (`y >= 7.0m`, including skybridges and boulevard gantries) with `OcclusionCutawaySystem.ts` so they smoothly fade when the player walks underneath (gameplay camera sits at `height = 20.5m, horizontalDist = 14.0m`).
4. **Minimap & Preview Updates:**
   - Draw `overheadGantries` in `DevTools.ts` minimap and `scripts/renderMapPreview.ts`.

---

## Verification Checklist for Next Session
- `npm.cmd run build` (`shared` + `server` + `client` Vite)
- `npm.cmd --workspace=@neon-extract/shared run test` (18/18 worldgen invariants & multi-seed sweep)
- `npm.cmd --workspace=@neon-extract/server run test` (3/3 integration tests)
- `npm.cmd run map:preview -- --batch` (6/6 SVG previews)
- Use Dev Inspector `COPY` / `LOAD` bookmarks to inspect specific spots before & after changes.
