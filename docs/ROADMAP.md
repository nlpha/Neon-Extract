# NEON EXTRACT — Directional Roadmap

> **Note to Agents:** Phases below are directional context only. Discuss details with the developer when starting a phase—do not pre-build abstractions or systems for future phases unless explicitly asked.

## Completed
- **Phases 1–3 & Hardening:** Playable 3D vertical slice, 20Hz Rapier2D combat, cursor FOV/cutaway, Tarkov `6×5` grid & Body Rig, Worker SQLite stash/market, lo-fi `0.65×` `NearestFilter` rendering, modular server/HUD refactor.
- **Phase 4A:** Seeded `540m` organic macro-layout (`WorldGenerator.ts`), open at-grade `HIGHWAY`/`FREIGHT_RAIL` arteries, optional Bulkhead + chaotic evac boundaries, `CityUtilitySite`, `OverheadPipeRun`, and `map:preview` QA.
- **Early Combat Juice (PR #2):** Pooled combat VFX, material-aware impact sparks, Web Audio gunshot punch, and micro-recoil.

## Phase 4 (Active): Playable Procedural City
- **4B (Now):** Restore `ALLEY` archetype, populate `STREET` / `ALLEY` / `COMPOUND` blocks with OBB buildings/cover/loot via `BlockPopulator.ts`, and wire generated `540m` maps into the live client/server demo using existing assets.
- **4C:** Basic 10–12 player scaling and min-distance spawn/extract placement.

## Phase 5: Brutalist 3D Art Pass & Core Raid Loop
- Upgrade 3D dark brutalist industrial kit incrementally + `y < 0` utility pits / `y > 4m` overhead pipes and distant Inner-City horizon.
- First pass on raid objectives and random roguelike map events (city/corp hazards + Rogue AI escalations) to make the map fun to run.

## Phase 6: Combat Feel & PvPvE Threats
- Better character, weapon, and drone silhouettes (building on PR #2's VFX/audio pass).
- Distinct AI archetypes (turrets, street raiders, corp security, roaming heavy units) with sleep culling for `540m`, plus optional 15-min Hunter-Killer sweep escalation.

## Phase 7: Contracts, Inventory Depth & Meta-Progression
- Pre-drop Contract Board (routing into matching corp territory) + Corp Reputation weapon/gear unlocks.
- Physical weapon magazines, loose-ammo auto-fill, tiered backpacks, and diegetic UI/2D item art polish.

## Parking Lot (Someday — Unscoped)
- Multi-level enterable buildings (`floor: 0, 1, 2`).
- Expanded Cyberware/OS matrix, special ammo, weapon modding, endgame sets.
- Map 2: Inner Layer (T5+ tech).
- Accounts, leaderboards, seasonal wipes, multi-region scaling.
