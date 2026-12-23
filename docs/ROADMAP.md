# NEON EXTRACT — Directional Roadmap

> **Note to Agents:** Phases below are directional context only. Discuss details with the developer when starting a phase—do not pre-build abstractions or systems for future phases unless explicitly asked.

## Completed
- **Phases 1–3 & Hardening:** Playable 3D vertical slice, 20Hz Rapier2D combat, cursor FOV/cutaway, Tarkov `6×5` grid & Body Rig, Worker SQLite stash/market, lo-fi `0.65×` `NearestFilter` rendering, modular server/HUD refactor.
- **Phase 4 (Procedural City & Enterable Buildings):**
  - **4A (Macro Layout):** Seeded `800m` organic city (`STREET` districts + tiered mega-`COMPOUND`s, 4-tier road hierarchy with open at-grade `HIGHWAY` & `FREIGHT_RAIL`, optional Bulkhead vs chaotic boundaries, civic plazas, `CITY_UTILITIES`, `y > 4m` overhead industrial pipes & skybridges), SAT/connectivity validation, and `map:preview` + DevTools QA.
  - **4B (Buildings, Interiors & Live Wiring):** District & compound layout variants + structured road cover, multi-floor enterable buildings (`0F`/`1F`/high-altitude Express floors, sliding doors, walkable stairs, physical elevators, walkable high-altitude skybridges, dollhouse cutaway), wired into the live client/server sim.

## Phase 5 (Next): Brutalist 3D Art Pass & Core Raid Loop
- Upgrade 3D dark brutalist industrial kit incrementally + `y < 0` / `y > 4m` verticality and distant Inner-City horizon.
- First pass on raid objectives, outdoor/interior loot & vault placement, and random roguelike map events (city/corp hazards + Rogue AI escalations) to make the map fun to run.
- Basic 10–12 player scaling and min-distance spawn/extract placement (moved from Phase 4C).

## Phase 6: Combat Feel & PvPvE Threats
- Better character, weapon, and drone silhouettes + combat juice (muzzle flash, hit sparks, audio).
- Distinct AI archetypes (turrets, street raiders, corp security, roaming heavy units) with sleep culling for `800m`, plus optional 15-min Hunter-Killer sweep escalation.

## Phase 7: Contracts, Inventory Depth & Meta-Progression
- Pre-drop Contract Board (routing into matching corp territory) + Corp Reputation weapon/gear unlocks.
- Physical weapon magazines, loose-ammo auto-fill, tiered backpacks, and diegetic UI/2D item art polish.

## Parking Lot (Someday — Unscoped)
- Expanded Cyberware/OS matrix, special ammo, weapon modding, endgame sets.
- Map 2: Inner Layer (T5+ tech).
- Accounts, leaderboards, seasonal wipes, multi-region scaling.
