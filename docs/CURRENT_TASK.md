# Current Task — Phase 4A: Seeded `540m` Organic City Layout & Preview QA

## Goal
Build a deterministic, seeded `540m × 540m` Outer Layer 2D layout generator in `packages/shared` that produces organic, non-rectangular city blocks, and verify layouts visually via `npm run map:preview`.

## Scope
1. **Macro-Skeleton (`WorldGenerator.ts`):**
   - Fixed `540m × 540m` footprint (no variable `mapSize` parameter).
   - Outer Quarantine Border on one edge, Sealed Inner-City Bulkhead Wall on the opposite edge, with `0° / 90° / 180° / 270°` orientation support.
   - 1–2 major crossing arteries (e.g., diagonal freight rail + meandering `y < 0` canal) with guaranteed bridge/underpass crossings.
2. **Organic Block Carving:**
   - Clip the playable area against the arteries and subdivide into non-rectangular city blocks with clean street clearances.
   - Tag each block with one of **3 functional archetypes**:
     - `STREET` — open-curb urban/industrial fabric
     - `ALLEY` — tight CQB slum/service lanes
     - `COMPOUND` — walled dominant-corp facility with 1–2 gates/breaches (driven by `corpTheme`)
   - Reserve 2–4 clean POI/objective anchor slots per map (for future contracts and map events).
3. **Validation & Visual QA (`validateMap.ts`, `npm run map:preview`):**
   - Render clear 2D top-down blueprints showing arteries, bridges, block archetypes, compound walls/gates, and objective anchors.
   - Validate determinism (same seed = identical output), zero overlapping blocks, and full walkability across bridges (no isolated islands).

## Out of Scope (Do Not Build Yet)
- Do **not** strip or rewrite existing 3D assets or `MapRenderer` art kits (keep them as working placeholders until Phase 5).
- No pre-drop contracts, Territory matchmaking pools, roguelike map events, or `MapFixture` mechanics.
- No `?editor=1` parcel template authoring.

## Done Criteria
- `npm run build` and `npm test` pass (including determinism + connectivity tests across multiple seeds).
- `npm run map:preview` produces clean, believable city layouts across all 3 `corpTheme` values and all 4 orientations for visual review.
