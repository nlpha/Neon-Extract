# Current Task — Phase 4B: Block Population (`STREET` / `ALLEY` / `COMPOUND`) & Live Walkable Integration

## Goal
Restore the `ALLEY` block archetype, populate every carved block with playable OBB buildings, cover, and loot spawns in a dedicated `BlockPopulator.ts` module, and wire a generated `540m × 540m` seed into the live client/server demo using existing assets so you can walk and fight in it.

## Scope
1. **Restore `ALLEY` Archetype (`mapSchema.ts`, `WorldGenerator.ts`, `renderMapPreview.ts`, `worldGenerator.test.ts`):**
   - Expand `BlockArchetype` to `'STREET' | 'ALLEY' | 'COMPOUND'`.
   - Assign a subset (~30–40%) of non-compound blocks as `ALLEY` (tight CQB slum/service blocks) and render them distinctly in `map:preview`.
2. **Modular Block Population (`packages/shared/src/BlockPopulator.ts` — do NOT append to `WorldGenerator.ts`):**
   - Keep `WorldGenerator.ts` focused on macro-layout; call `BlockPopulator.ts` to fill each carved block polygon with valid OBBs (`FULL_WALL`, `MID_COVER`, `LOW_COVER`) and `lootSpawns`:
     - **`STREET`:** 2–3 chunky brutalist buildings, open courtyard/flanking lanes, mid-range street cover (`15–25m` sightlines).
     - **`ALLEY`:** Dense staggered shanties/containers with tight `3–6m` crooked CQB walkways and blind corners (`4–12m` sightlines).
     - **`COMPOUND`:** Structured corporate interior (guard booths near gates/breaches, central vault/facility structures, armored yard cover, higher-tier loot near the `COMPOUND_CORE` anchor).
   - Ensure all generated OBBs stay inside their parent block polygons, keep gates/breaches unblocked, and pass `validateMap` full walkability checks.
3. **Live Client/Server Integration (`apps/server`, `apps/client`):**
   - Load a generated `540m` Outer Layer seed into `SimulationWorld` and `MapRenderer` using **existing textures/materials/props** (do not strip or rebuild 3D art kits yet).
   - Verify FOV cone, ghost cutaway, OBB collisions, and `< 5ms` server tick performance on the live `540m` map.

## Out of Scope (Do Not Build Yet)
- No Phase 5 3D art kit overhaul or stripping existing working assets.
- No 10–12 player scaling or min-distance spawn/extract routing overhaul (Phase 4C).
- No pre-drop contracts, Territory matchmaking pools, roguelike map events, or `MapFixture` mechanics.
- No `?editor=1` parcel template authoring.

## Done Criteria
- `npm run build` and `npm test` pass (determinism, zero overlapping blocks/OBBs, `STREET` / `ALLEY` / `COMPOUND` coverage, zero isolated nav islands).
- `npm run map:preview` shows populated buildings, cover, and distinct `ALLEY` vs. `STREET` vs. `COMPOUND` layouts.
- Live browser check confirms you can drop into a generated `540m` seed, walk through all 3 archetypes, and shoot/occlude cleanly at `60+ FPS`.
