# Master Game Design & Technical Specification: NEON EXTRACT (Locked v2.0 — 540m Outer Ring Procedural World Gen, 3-Megacorp Lore, Relaxed Cyberpunk Art Direction & Contract-Driven Instances)

**Genre:** 3D Top-Down Cyberpunk Extraction Shooter (`.io` Accessibility)  
**Mode:** Solo-Only PvPvE (v1.0 — no squads, parties, or friendly-fire logic)  
**Platform:** Desktop Web Browser  
**Tech Stack:** Three.js (TypeScript / Vite), Rapier2D (2D Authoritative Physics + 3D Visuals), Web Audio API, Authoritative Node.js Server (`ws` + MessagePack) + Worker-Isolated SQLite (WAL)  
**Intended Use:** Master Specification & Technical Contract for Solo Developer + Antigravity AI Coding Agents  

---

### Revision Summary (v1.9 → v2.0 Outer Ring World Gen, Lore, Art Direction & Contract-Driven Loop)
This revision preserves every verified Phase 1–3 mechanic, netcode guarantee, Tarkov grid/Body Rig inventory contract, and the completed **Pre-Phase 4 Hardening & Modular Refactoring** while replacing the static `400m × 400m` 5-district Sector 09 plan with a **540m × 540m procedural Outer Layer city architecture**, updated **3-Megacorp + Rogue AI lore**, **relaxed cyberpunk industrial art direction**, and **contract-driven territory matchmaking**:
1. **3-Megacorp + Rogue AI Lore & Relaxed Cyberpunk Art Direction (Section 2):** Replaces the strict 90/10 monochrome palette and static Sector 09 story with the **Special Industrial Zone** joint venture (**Kurogane**, **Vanguard**, **Aegis Technology**) sealed by a dual-sabotage **Rogue AI** cascade. Relaxes the palette to match *Deus Ex: Mankind Divided (Golem City)*, *The Ascent*, and *RUINER* at *Cyberpunk 2077* Northside urban scale—retaining `NearestFilter` texel crispness, dry atmosphere, restrained bloom, and zero Bayer dot filters.
2. **540m × 540m Procedural Outer Layer & 4-Way Ring Orientation (Sections 2, 4 & 7):** Replaces the static rectangular grid with a **7-step procedural macro-skeleton & half-plane polygon carver** that generates **14–18 organic, non-rectangular city blocks** around a diagonal freight rail viaduct, a meandering `y < 0` cooling canal, dynamic cycle bridges, and a sheer-straight or gently convex-outward **Sealed Inner-City Bulkhead Wall**—rotatable across `0° / 90° / 180° / 270°` (`S→N`, `N→S`, `W→E`, `E→W`) to represent different regions of the Outer Ring.
3. **Single-Corp Territory Cohesion & Majority Non-Corporate Urban Fabric (Sections 2 & 7):** Bans rival megacorp bases from spawning side-by-side. Each 15-minute instance locks to **1 dominant Corporate Territory** (`KUROGANE`, `VANGUARD`, or `AEGIS`) embedded inside **55–65% non-corporate Civic/Public (`CIV`) and Street/Golem (`STR`) blocks**. Most blocks remain **open-curb city streets**; only a minority of high-value corporate sites spawn as **fortified walled compounds** with 1–2 asymmetric gates or breaches.
4. **Contract-Driven Territory Routing, Enforced Distance Triangle & Conflict Resolution (Sections 3 & 7):** Scales instances to `MAX_PLAYERS_PER_INSTANCE = 12` (tunable `10–12`) across `540m × 540m`. Pre-drop mercenary contracts route Proxies into the matching Territory Sector Pool, inject signature Objective POIs (`WALLED_VAULT`, `SPIRE_YARD`, `BOSS_ARENA`, `SUBSTATION`), enforce per-player `Spawn ↔ Objective ↔ Extract` triangle distances (`180m / 160m / 220m` + `75m` proxy clearance), and resolve persistent-instance objective conflicts without soft-locking late arrivals.
5. **Aligned Phases 4–15 Roadmap (Section 8):** Updates Phases 4, 5, 6, and 11 (and Phase 14 Inner Layer / Map 2) to implement the procedural macro-bone generator, 540m Outer Layer art kits, contract-driven territory pools, and Corp Reputation weapon unlocks cleanly without bundling art overhauls with new gameplay systems.

*(Prior Phases 1–3 mechanics retained in full: `115° / 30m` client FOV, `155° / 36m` server culling, `AIM_PLANE_Y = 0.9` unified cursor/tracer plane, FIFO server `inputQueue` + smooth `PredictionEngine`, `6×5` Tarkov grid backpack with zero weight penalty, 7-slot anatomical Body Rig, drag-only looting/equipping, individual item selling, `DEATH_BOX` drops from destroyed AI Drones, and `0.65×` `NearestFilter` lo-fi rendering.)*

---

## 1. Executive Summary & Core Pillars

*NEON EXTRACT* merges the zero-friction, instant-play loop of `.io` browser games with the tactical tension of an extraction shooter. Players operate as mercenary **Proxies**—accepting pre-drop contracts from rival Megacorps and street brokers, dropping solo into a quarantined **540m × 540m Outer Layer** industrial district of a sealed megacity, executing high-risk objectives, and extracting before the lethal 15-minute **Blackout Surge** resets the sector.

1. **Zero-Friction `.io` Entry:** Open URL -> pick a Contract -> click **DEPLOY** -> drop into a matching persistent Territory instance in under 3 seconds with a free Starter Kit. No mandatory accounts, no long matchmaking queues, solo-only for v1.0.
2. **Tactical Vision, Camera & Negative-Space Verticality:** Combines *Project Zomboid*'s cursor-driven Field of View (FOV) cone (`115° / 30m`) and whole-building ghost cutaways with *Realm of the Mad God*'s `Q`/`E` and Middle-Mouse 360° camera rotation. Gameplay physics run cleanly on a flat 2D XZ plane (`y = 0`) through Phase 11, while `y < 0` industrial chasms/canals/moats and `y > 4m` overhead pipe/rail bridges sell massive urban verticality.
3. **Contract-Driven Territory Raids & Classless Builds:** Pre-drop contracts determine which corporate territory you deploy into and inject signature objective POIs into the generated city. No rigid character classes or separate body armor—players visually drag weapons, cyberware, and (**Phase 9+**) tiered backpacks onto an anatomical **Body Rig**, unlocking faction weapons via Corp Reputation (**Phase 11+**) and endgame ST Sets / 3-slot modding (**Phase 14**).
4. **High-Mobility PvPvE Combat:** Longer Time-to-Kill (2.5–5s) driven by Subdermal Shields, mobility implants, finite magazines, and OS abilities, rewarding corner-peeking, spatial audio awareness, ammo discipline, and street-level routing.

---

## 2. Setting, Lore, Art Direction & Outer Layer Zoning (Locked v2.0)

### Lore: The 3 Megacorps & The Rogue AI
A host government established a tax-free **Special Industrial Zone** to construct an automated megacity, forcing a joint venture between two global superpower rivals alongside a weaker municipal partner:
1. **KUROGANE (Japanese Zaibatsu — Peer Rival #1):** Touches everything; leads in neural cybernetics, AI architecture, and precision robotics. Architectural identity: sleek dark basalt-concrete, chamfered black steel, dense vertical conduit spines, and clinical cold-white / crimson industrial Kanji stencils.
2. **VANGUARD (US Defense-Industrial Titan — Peer Rival #2):** Touches everything; leads in heavy armaments, reactors, armored logistics, and security drones. Architectural identity: angular poured-concrete bunkers, olive-gunmetal blast plating, hazard-amber floodlights, and military-industrial English stencils.
3. **AEGIS TECHNOLOGY (Weaker 3rd Megacorp Partner):** Built the foundational municipal grids, containment/shielding infrastructure, freight docks, cooling canals, and worker blocks—underfunded and squeezed by Kurogane and Vanguard, with minor corps and independent scavenger slums bolted onto its decaying infrastructure.

**How the AI Went Rogue:** Kurogane and Vanguard cooperated on paper for government tax breaks while remaining cutthroat rivals under the table. Both secretly planted military black-ICE and sabotage backdoors inside the city's shared central management AI. When a covert clash triggered both sabotage protocols simultaneously, the AI mutated—classifying all corporate overrides and human presence as hostile intrusions and sealing the megacity behind colossal containment bulkheads.

**Map 1 Scope — The Outer Layer (Outer Industrial Perimeter):** Map 1 focuses exclusively on the **Outer Layer** ring wrapping the sealed Inner City (reserving Inner Layer arcologies for future major updates, teased visually by locked Inner-City Transit Elevators and towering background spires beyond the Bulkhead Wall).

### Art Direction: Relaxed Cyberpunk Industrial Palette (Not Monochrome)
* **Core Visual References:**
  1. *Deus Ex: Mankind Divided — Golem City:* Kowloon-style parasitic container shanties bolted onto brutalist megastructures, claustrophobic scaffolding, warm dirty sodium-amber vs. cold steel.
  2. *The Ascent:* Dense industrial machinery, `y < 0` abyssal shafts with giant spinning turbines, pipes and cables weaving across streets (`y > 4m`), rich oily/grimy metal surfaces.
  3. *RUINER:* Oppressive dark industrial brutalism, harsh pools of deep crimson light in AI-hijacked Red Zones and bulkhead quarantine aprons.
* **Scale Target:** *Cyberpunk 2077*'s Night City **"Northside"**—gritty, believable industrial urban district scale (`540m × 540m` playable slice), neither impossible infinite corridors nor tiny toy boxes on a flat grey parking lot.
* **Color & Lighting Calibration:**
  * **Grimy Industrial Base:** Charcoal-slate asphalt (`#141820`–`#3a4350` calibrated PBR albedo under `ACESFilmicToneMapping`, `exposure = 1.3`), weathered poured concrete, oily gunmetal steel, rust-streaked corrugated iron.
  * **Zone-Specific Accent Lighting:** Warm dirty sodium-amber (`#ff9633` / `#fb923c`) in Civic streets and Golem shanty alleys; clinical cold-white & crimson (`#e11d48` / `#ff2e4c`) in Kurogane enclaves and AI-hijacked Bulkhead Red Zones; olive-gunmetal & hazard-amber (`#f59e0b`) in Vanguard depots; weathered teal-slate (`#2dd4bf`) along Aegis cooling canals and utility grids; ice-teal (`#38bdf8`) reserved for Subdermal shields and tactical OS bursts.

### Territory Cohesion & 5 Urban Zoning Types (Outer Layer)
Rival superpower megacorp bases never spawn side-by-side on the same street. Each 15-minute instance locks to **1 Dominant Corporate Territory** (`KUROGANE`, `VANGUARD`, or `AEGIS`) embedded inside a **55–65% majority of non-corporate urban fabric**:

| Zoning Type | Ownership | Visual & Architectural Identity | Perimeter Rule | Sightline & Combat Profile |
| :--- | :--- | :--- | :--- | :--- |
| **Civic / Public (`CIV`)** | Non-Corporate | Commuter parking decks, worker tenement rows, abandoned bus depots, freight warehouses, municipal scrapyards | Always **Open-Curb** | `14–26m` urban blocks, courtyards, mid-range street duels |
| **Street / Golem (`STR`)** | Non-Corporate | Kowloon-style container souks, noodle-alley night markets, ripperdoc backstreets, tin-roof squatter stacks under dirty amber light | Always **Open-Curb** | `6–14m` crooked CQB alleys; neutralizes long rifles, rewards flanking |
| **Kurogane (`KURO`)** | Dominant Corp *(Kurogane Zone only)* | Chamfered basalt towers, diagonal server spines, clinical white/crimson Kanji floodlights | Open-Curb default; high-value sites **Walled (`🔒`)** w/ 1–2 asymmetric gates | `14–22m` tight clinical killboxes & guarded vault interiors |
| **Vanguard (`VANG`)** | Dominant Corp *(Vanguard Zone only)* | Terraced poured-concrete bunkers, armored motor pools, olive-gunmetal plating, hazard-amber strobes | Open-Curb default; high-value sites **Walled (`🔒`)** w/ 1–2 asymmetric gates | `18–26m` terraced firing lanes & armored vehicle cover |
| **Aegis Grid (`AEGI`)** | Dominant Corp *(Aegis Zone only)* | Decaying cooling-pump stations, transformer yards, sluice control annexes encrusted with shanties | Open-Curb with machinery barriers | `12–22m` dense pipe/machinery cover along canals |

### Rendering Discipline & Anti-Slop Constraints
Agents executing Phases 4–14 **must obey all of the following visual rules**:
1. **Lo-Fi Texel Crispness (YES), Dot/Checkerboard Overlays (NO):** Keep `THREE.NearestFilter` (`generateMipmaps = false` where crispness is desired) and `LOFI_RENDER_SCALE = 0.65` on the `EffectComposer` target while keeping DOM/SVG HUD text at native `devicePixelRatio`. **Never** apply Bayer dot matrices or halftone checkerboard filters over FOV shadows—render out-of-FOV shadow cleanly in deep slate darkness (`#0c0f14` / `#131820`).
2. **Dry Industrial Smog Atmosphere (NO Rain/Puddle Spam):** Use dry concrete/metal grain, grime decals, linear `THREE.Fog(0x141a22, 34, 95)`, `2048×2048` texel-snapped shadows, `NoirGradeShader` tuned for the relaxed cyberpunk palette, and drifting dry ash/smog motes.
3. **Restrained Bloom:** Keep `UnrealBloomPass` strictly restrained (`threshold >= 0.88`, `strength <= 0.35`, `radius <= 0.25`) so only muzzle flashes, lasers, crimson beacons, and small signage/optics glow.
4. **Non-Blocky Silhouettes & True Negative/Overhead Space:** Never ship bare uniform cubes. Use chamfered/angled compound footprints, recessed ground-floor colonnades/loading bays, `y < 0` canal/moat trenches with spinning turbines, `y > 4m` overhead pipe/cable gantries, and curated low-poly `.glb` packs (`~20px/m` texel density, `< 10MB` gzipped initial payload, `60+ FPS`).
5. **Locked Cover Height Classes & 8-Dir OBB Cover:** `FULL_WALL` (`>= 3.0m`, blocks movement, bullets, and FOV; triggers ghost cutaway), `MID_COVER` (`1.5m–2.8m`, 8-dir OBB, blocks movement, bullets, and FOV), `LOW_COVER` (`0.85m–1.35m`, 8-dir OBB, blocks movement and bullets from both sides without blocking FOV).

---

## 3. Session Structure, Mercenary Contracts, Routing & Conflict Resolution

### Persistent Drop-In / Drop-Out Territory Pools (Solo-Only v1.0)
* **3 Concurrent Territory Sector Pools:** Instead of generating private maps per player, `InstanceManager` maintains active 15-minute persistent instances per Corporate Territory (`KUROGANE`, `VANGUARD`, `AEGIS`). Each instance caps at **`MAX_PLAYERS_PER_INSTANCE = 12`** (tunable `10–12`) across `540m × 540m` (~155,000 m² walkable space), spinning up parallel instances horizontally as concurrency grows.
* **Pre-Drop Contract Selection & Territory Matchmaking:** Before clicking **DEPLOY**, the Proxy selects 1–2 Contracts from Kurogane, Vanguard, Aegis, or Street Brokers. The contract's **Target Territory** routes the Proxy into the matching active Sector Pool whose generated map already includes the required **Injected Objective POI** archetype. Completing contracts for a corporation builds **Corporation Reputation** to unlock faction-specific weapons and gear in the Black Market (**Phase 11+**).
* **Contract Objective Archetypes (Helldivers-2-Style Spatial Anchors):**
  1. **Retrieve / Infiltration (`WALLED_VAULT`):** Breach a fortified walled corporate compound via its 1–2 asymmetric gates/breaches, grab encrypted intel or a prototype core, and extract.
  2. **Sabotage / Destroy (`SPIRE_YARD`):** Plant demolition charges on an exposed outdoor structure (relay spire, radar dish, drone pad, cooling manifold). Triggers a loud countdown and blast plume that draws nearby Proxies.
  3. **Miniboss / HVT Hunt (`BOSS_ARENA`):** Eliminate a Rogue-AI-hijacked heavy unit patrolling an open yard or artery junction and loot its Black-Box core.
  4. **Unlock / Repair / Reboot (`SUBSTATION`):** Hold a canal-side power substation or bulkhead terminal for 20–30s while a loud beacon broadcasts to nearby Proxies.
  5. **Heavy Payload Carry:** Extract a bulky core or battery that restricts sprint, forcing deliberate routing across open Dynamic Bridges.
  6. **Multi-Point Recon / Triangulation:** Tag 2–3 street-level sensor relays or scan Locked Inner-City Transit Elevators across different blocks.

### Enforced Per-Player Distance Triangle & Extraction Rules
Spawn Airlocks (**8 perimeter airlocks**) and Extraction Pads (**6 pads** across flanks and bulkhead apron) are assigned **individually per player** by the server using strict minimum separation distances:
* **`MIN_SPAWN_TO_OBJ_M = 180`:** Guarantees every drop requires crossing at least one major artery (Rail or Canal) to reach the active objective.
* **`MIN_OBJ_TO_EXTRACT_M = 160`:** Guarantees a tense exfil run after completing the job rather than stepping onto an adjacent exit.
* **`MIN_SPAWN_TO_EXTRACT_M = 220` & `MIN_SPAWN_DIST_FROM_PROXY_M = 75`:** Prevents spawn-trapping and instant exit farming while letting rival routes cross naturally at objectives and central bridges.
* **Extraction Mechanics:** Each player receives **2 valid personal biased extraction pads** plus **1 conditional Bulkhead/Core extract** unlocked globally by a `POWER_BREAKER`. Triggering extraction broadcasts a loud **15-second beacon** globally, grants a passive **30m proximity warning** (suppressed by *Ghost-Protocol OS* camo), decays per-player progress at **`-2s/sec`** when stepping off, and **pauses (contested)** when 2+ hostile Proxies occupy the pad simultaneously.

### Persistent-Instance Objective Conflict Resolution (Zero Soft-Locks)
When 10–12 solos share a 15-minute instance, objective overlap drives PvPvE contention without soft-locking late arrivals:
* **Retrieve / Data Jobs:** Standard terminals remain reusable so multiple Proxies can pull their own copy; single-spawn physical prototypes emit a periodic carrier tracker ping (enabling ambushes) and unlock a **Backup Secondary Vault** if extracted.
* **Sabotage / Destroy Jobs:** Spawn **2–3 redundant target structures** per instance (destroy any 1); if all nodes are already destroyed late in the cycle, the contract auto-pivots to a **Crater Telemetry Scan** at the wreckage.
* **Miniboss / HVT Jobs:** Destroyed heavy units drop **2–3 lootable cores** for 90s before self-destructing; if already cleared before arrival, a **Reinforcement HVT Drop-Pod** deploys into another plaza.
* **Repair / Reboot Jobs:** Because the Rogue AI fights back continuously, rebooted substations re-corrupt after **`REPAIR_RECORRUPT_COOLDOWN_SEC = 75`** so subsequent Proxies can run the hold event cleanly.

### 15-Minute Blackout Surge, 7:30 Grid Fluctuation & Anti-Cheese Rules
* **15-Minute Blackout Surge (`900s`):** Lethal EM purge resets the sector; new deploys lock during the final **2 minutes (`120s`)** and route to a fresh instance.
* **7:30 Grid Fluctuation (`450s`, duration `45s`):** Flickering emergency lights, EM audio sweep, **1–2 Surge-Only Caches** unlocking briefly, and Vault crate restock, plus **1 dynamic mid-raid hotspot event** (e.g., downed courier drone or hackable Data Uplink).
* **Anti-Cheese & Session Integrity:** One-way drop-in airlocks with **3s spawn protection** (breaks on firing), airlock anti-camp checks (`12m` / `> 4s` after `10s` grace), **10s combat-log linger** on disconnect, `starterBound: true` (`0 Cr`, non-stashable) free Starter Kits, 1 active session per Guest UUID, atomic DB Worker transactions, and 60s deploy ticket reuse/refund.

---

## 4. Signature Mechanics: 3D Camera, Verticality, FOV, Occlusion & Firing Plane

### Locked Dimensionality & Visual Verticality Trick (`y < 0` & `y > 4m`)
* **Flat 2D Authoritative Physics (`Rapier2D`, Phases 1–11):** All movement, cover colliders, hitboxes, and bullet raycasts execute deterministically on `y = 0` (`AIM_PLANE_Y = 0.9`). In **Phase 12**, enterable multi-level buildings add discrete stacked 2D floor planes (`floor: 0, 1, 2`, `4.0m` spacing) linked by `STAIR_LINK` portals (`AIM_PLANE_Y = floor * 4.0 + 0.9`).
* **Visual Verticality Without 3D Physics Overhead:**
  * **Negative Space (`y < 0`):** The **Abyssal Bulkhead Security Moat** and meandering **Aegis Cooling Canal** carve `12m–20m` deep visual chasms below `y = 0` featuring spinning turbines, steam vents, and hazard strobes, bounded by impassable `y = 0` chasm edge colliders except across open **Dynamic Bridges**.
  * **Overhead Space (`y > 4m`):** Pipe/cable gantries, elevated monorail stubs, and cross-street industrial bridges span above streets and parcel seams, casting ground shadows and participating cleanly in whole-building ghost fade.

### Systems Specification

| System | Design Specification | Locked Technical Implementation (v2.0) |
| :--- | :--- | :--- |
| **3D Camera (`Q`/`E` + Mouse Drag)** | Angled top-down 3D perspective (~55.7° pitch; height `20.5m`, dist `14.0m` above active floor). `Q`/`E` or **Middle-Mouse drag** rotates 360° yaw; `WASD` is always camera-relative. | Follow camera anchored to `(x, floorY, z)` + `0.14×` cursor look-ahead clamped to `1.8m`, damped spring follow (`1 - exp(-12 * dt)`). Cursor raycasts onto `aimPlane` (`Plane(Y, -AIM_PLANE_Y)`). |
| **Outer-to-Inner Horizon & Bulkhead Wall** | One map edge is the **Exterior Quarantine Border** (tollgates, dry-docks, sea-wall); the opposite edge is the **sheer-straight or gently convex-outward Sealed Inner-City Bulkhead Wall** with buttresses, locked Transit Elevators, and towering distant arcologies. | Zero-collider `InstancedMesh` Inner-City arcology silhouettes (`55m–140m` tall) looming beyond the Bulkhead Wall (`fog: false` exponential distance-haze) so rotating the camera always communicates colossal megacity scale. |
| **Whole-Building & Overhead Ghost Cutaway** | Tall buildings and `y > 4m` overhead bridges/pipes never obscure the Proxy. | Strict `cameraPos -> playerPos` true-occlusion (`0.6m` pad + `0.35m` hysteresis, `0.25s` hold timer) swaps occluding meshes to matte ghost materials (`opacity 1.0 → 0.18`, `depthWrite: false`) with bone-steel Proxy silhouette. **Phase 12** adds per-floor roof/upper-story hiding (`floor > playerFloor`). |
| **Aim Indicator (`AimIndicator.ts`)** | Crisp crimson laser sightline from muzzle to cursor with red `×` obstruction marker when blocked by cover. | Flat horizontal `PlaneGeometry` ribbon quads on `AIM_PLANE_Y` (`frustumCulled = false`) remaining crisp under `0.65×` `NearestFilter` scaling. |
| **Client Cursor FOV Cone** | Character faces cursor yaw; default **`115°` arc, `30m` range** (`Optics` expands). Static world stays visible in dark shadow. | Dirty-checked zero-alloc CPU 2D visibility polygon (`VisibilitySystem.ts`, `384×384` mask, spatially filtered to active-floor wall, fortified compound blast-wall, and `MID_COVER` OBB segments within `~45m`). Dynamic entities toggle via `isPointInVisualFov` with `0.14s` exit hysteresis. |
| **8-Dir OBB Cover & Server Culling** | Supports angled compounds, diagonal railcars, and `45°` cover while keeping server ticks `< 5ms` on `540m × 540m`. | `rayIntersectOBB`, Rapier2D rotated bodies, conservative 2D spatial-grid broadphase. Server broadcasts same-floor entities inside **`155°` arc, `36m` range** (+ Optics) plus **`8m` 360° proximity bubble**, checked via distance → FOV → `hasEntityLOS`. |
| **Spatial Audio & Out-of-FOV Intel** | Directional footsteps, gunfire, blasts, and drones outside FOV. Visual out-of-FOV pings require Optics, Neural OS, Security Consoles, or Contract carrier beacons. | Web Audio API (`SpatialAudio`) bound to player pos & `cameraYaw` (`osc.onended` cleanup). Server emits `SoundEventPacket` and gated `IntelPingPacket` pulses. |

### Locked Controls & Keybinds

| Action | Default Binding | Notes |
| :--- | :--- | :--- |
| **Move** | `W` `A` `S` `D` | Camera-relative vector transformed by `cameraYaw` |
| **Aim / Fire / Melee** | `Mouse Cursor` / `Left-Click` | Raycasts onto active `AIM_PLANE_Y` (red `×` obstruction if cover blocks shot) |
| **Rotate Camera** | `Q` / `E` or `Middle-Mouse Drag` | 360° yaw rotation |
| **Neural (OS) Active** | `Space` or `Right-Click` | Triggers equipped Neural OS ability |
| **Legs Cyberware Active** | `Shift` | Triggers active Legs implant (e.g., Kerenzikov Dash) |
| **Reload** | `R` | Phases 1–8: mag refill; **Phase 9+**: swap-in-place into fullest compatible spare mag |
| **Rotate Grid Item** | `R` *(while dragging)* | Toggles 90° item orientation over Backpack grid |
| **Interact / Inspect Container** | `F` | Quick-pick loose `LOOT`, toggle nearest `LOOT_CONTAINER`, or channel `MapFixture` / Contract objectives |
| **Weapon Swap** | `1` / `2` or `Mouse Wheel` | Primary (`0`) / Secondary (`1`) |
| **Quick-Use Consumables** | `3` (Med-Stim) / `4` (Shield Cell) | Uses first matching stack in Backpack |
| **Body Rig & Inventory** | `Tab` | Toggles in-raid overlay (`EquipmentDollWidget`, Backpack Grid, 1-slot Neural Cache) |
| **Close UI / Cancel Channel** | `Esc` | Closes open modals or cancels active channels |

---

## 5. Combat, Loadout, Magazine/Ammo System & Classless Cyberware

### Combat Pacing, Health, Falloff & Hit Registration
* **TTK Target:** 2.5–5s in standard duels (optimal raw TTK 1.8–2.7s at Tier 1).
* **Health Pool:** **100 Base HP** (+40 HP over 2s via Med-Stims) + **Subdermal Shield** (Tier 1–4 shield pool; regenerates 15/sec after 5s out of combat, or +50 via Shield Cell in 1.5s).
* **Damage Falloff:** `100%` up to `Eff. Range`, linear drop to `50%` at `1.5× Eff. Range`, `0` beyond.
* **Lag Compensation:** Server-authoritative hitscan with **`150ms` max hitbox rewind**, 100ms remote interpolation buffer, and `2000ms` `PING`/`PONG` RTT measurement.

### Magazine & Ammo Model (Phases 1–8 Baseline → Phase 9+ Mags & Auto-Fill)
* **Phases 1–8 Baseline:** Infinite reserve ammo with magazine capacities and reload timers.
* **Phase 9+ Weapon-Specific Mags & Loose-Ammo Auto-Fill:** 4 calibers (`9mm`, `5.56mm`, `12G`, `Rail Cell`); physical `1×1`/`1×2` weapon-specific magazines storing `{ ammo, maxAmmo, ammoType }`; swap-in-place reload (`R`) into fullest compatible spare mag; non-grid loose enemy ammo drops auto-filling **spare backpack mags first → loaded mag**; Mag-to-Mag drag refill; `STANDARD` ammo in Phase 9 and `AP`/`EXPLOSIVE`/`EMP` in Phase 13.

### 8-Slot Loadout Architecture (Body Rig)
Currently **7 active slots** (`optics`, `neural`, `subdermal`, `arms`, `legs`, `weapon0`, `weapon1`); **Phase 9** adds the **8th Body Rig slot (`backpack`)**:
* **T1 Starter Rig-Pack (`6×5`, 30 cells)** → **T2 Tactical Pack (`7×5`, 35 cells)** → **T3 Recon Frame (`7×6`, 42 cells)** → **T4 Heavy Cargo Rig (`8×6`, 48 cells, raid-only)**.

#### Weapons Baseline (Tier 1 Reference Stats & Grid Sizes)

| Weapon | Slot | Caliber | Grid Size | Base Sell | Damage / Shot | Fire Rate | Mag / Reload | Move Speed | Eff. Range | Raw TTK (T1 / T4 Shield) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VX-9 SMG** *(Starter)* | `weapon0` | `9mm` | `3×1` | 260 Cr | 8 | 8.0 RPS | 30 / 1.6s | 100% | 16m | 2.25s / 3.50s |
| **Kestrel AR** | `weapon0` | `5.56mm` | `4×2` | 420 Cr | 11 | 6.5 RPS | 28 / 1.9s | 95% | 24m | 2.00s / 3.08s |
| **Breacher Shotgun** | `weapon0` | `12G` | `3×2` | 390 Cr | 10 × 6 pellets | 1.1 RPS | 6 / 2.2s | 98% | 9m | 1.82s / 2.73s |
| **Helios Rail-Carbine** | `weapon0` | `Rail Cell` | `4×2` | 680 Cr | 33 | 1.5 RPS | 10 / 2.1s | 92% | 28m | 2.67s / 4.00s |
| **9mm Sidearm** *(Starter)* | `weapon1` | `9mm` | `2×1` | 150 Cr | 10 | 4.5 RPS | 14 / 1.2s | 105% | 18m | 4.31s* / 6.31s* |
| **Mono-Edge Tech-Blade** | `weapon1` | — | `2×1` | 360 Cr | 33 (cone slash) | 1.5/s | — | 108% | 2.2m | 2.67s / 4.00s |

*\*Includes 1 reload (14-round mag). Starter Kit items carry `starterBound: true` (`0 Cr` sell value).*

#### Locked Weapon Tier Scaling
* **Tier 1 (Common, `#d2dae2`):** `1.00×` dmg, Base reload, Base mag, `1.00×` sell.
* **Tier 2 (Rare, `#38bdf8`):** `1.08×` dmg, `-10%` reload, Base mag, `1.45×` sell.
* **Tier 3 (Prototype, `#ff2e4c`):** `1.16×` dmg, `-15%` reload, `+15%` mag, `1.90×` sell.
* **Tier 4 (Black-Tech, `#ff9633`):** `1.24×` dmg, `-20%` reload, `+25%` mag, `2.35×` sell.

#### 5 Cyberware Slots & Neural (OS) Matrix
* **Optics:** *Wide-Angle Lens* (`1×1`, +25° FOV — Active); *Long-Range Optics*, *Acoustic Visualizer*, *Vault Scanner* (**Phase 13**).
* **Subdermal (Replaces Armor):** *Subdermal Plating* (`2×2`, `+50/75/100/125` Shield — Active); *Reactive Mesh*, *EMP Grounding* (**Phase 13**).
* **Legs (`Shift`):** *Kerenzikov Thrusters* (`2×2`, 4m dash, 6s CD — Active); *Silent Servos*, *Hydraulic Tendons* (**Phase 13**).
* **Arms (Passive):** *Smart-Link Grip* (`1×1`, -25% spread, -20% reload — Active); *Recoil Stabilizers*, *Mantis Blades* (**Phase 13**).
* **Neural (OS):** *Stock OS* (`1×1`, 12m pulse, 14s CD — Active), *Sandevistan OS* (`2×1`, +35% speed / +15% ROF / +25% reload, 20s CD — Active); **Phase 13** adds *Breach Cyberdeck*, *Swarm-Link OS*, *Ghost-Protocol OS*, *Oracle Recon OS*, and *Nano-Sustain OS* (*Aegis Mist*).
* **Endgame Build Depth (Phases 13–14):** Raid-only UT/Exotics, 3-slot Weapon Modding (Muzzle / Magazine Variant / Core Chip), and RotMG-style ST Corporate Prototype Sets.

**Free Starter Kit:** VX-9 SMG (T1), 9mm Sidearm (T1), T1 *Subdermal Plating*, *Stock OS*, (**Phase 9+**: T1 `6×5` Backpack + loaded & spare starter mags), 1× Med-Stim, 1× Shield Cell (`starterBound: true`, `0 Cr`, non-stashable).

---

## 6. Inventory, Economy, Corp Reputation & Persistence

* **Spatial Grid Backpack & Drag-Only UI:** `6×5` default (`6×5` → `8×6` in Phase 9), zero weight penalty, `R` rotates while dragging, stacks up to 3 for consumables. Drag-only transfers between Containers, Stash, Backpack, Neural Cache, and Body Rig (`EquipmentDollWidget`).
* **Death Boxes (`LOOT_CONTAINER`):** Both slain Proxies and destroyed AI Drones drop interactive `DEATH_BOX` containers (`F` to inspect, `F`/`Esc` to close); empty unviewed boxes prune automatically.
* **Individual Selling, 1-Slot Neural Cache & Worker SQLite WAL:** Non-`starterBound` Stash items sell individually (`POST /api/stash/sell`) or via **Sell All Valuables**, plus **Top Up All Mags** (**Phase 9+**). 1-slot Neural Cache survives death (weapons rejected server-side; 2s channel). Persistent 32-slot Stash + `stashOverflow` gate (`409 CONFLICT`) + Black Market rotating T3 stock (T4 raid-only) stored in Worker-isolated SQLite WAL (`dbWorker.ts`).
* **Pre-Drop Contract Board, Corp Reputation & Safe-House Upgrades (Phase 11+):**
  * **Contract Board:** Proxies accept jobs from Kurogane, Vanguard, Aegis, or Street Brokers before deploying.
  * **Corporation Reputation & Faction Weapon Unlocks:** Completing contracts for a Megacorp raises standing with that faction, permanently unlocking exclusive corporate weapon lines, cyberware blueprints, and discounted Black Market tiers.
  * **Safe-House Upgrades:** Permanent, non-losable Stash expansion (`32 → 48 → 64` slots) funded by Credits and extracted upgrade materials.

---

## 7. Technical Architecture, Procedural World Gen Pipeline & Shared Contracts

### 7-Step Contract-Driven Procedural World Generation Workflow (`WorldGenerator.ts`)
Every 15-minute Territory instance is built deterministically from a cycle seed (`sectorSeed`) on the Node.js server and replicated cleanly to the Three.js client (sharing exact collision/occluder geometry):
1. **Territory & Sector Pool Lock:** Lock the instance to one dominant corporate territory (`KUROGANE`, `VANGUARD`, or `AEGIS`) alongside non-corporate civic and street-level urban fabric, banning rival corporate architecture from spawning in the same district.
2. **Canonical `540m × 540m` Macro-Bone Generation:** Generate in canonical local space oriented from the Exterior Quarantine Border to the Sealed Inner-City Bulkhead. Generate the Bulkhead sheer straight or gently convex outward (lined with buttresses, abyssal `y < 0` security moat, locked Inner-City Transit Elevators, and distant background arcologies). Slice the district with two crossing non-orthogonal arteries: a diagonal freight rail viaduct (randomized chirality & angle) and a meandering `y < 0` cooling canal passing beneath it. Stamp dynamic canal bridges and rail underpasses, toggling a subset open and a subset sealed per cycle while preserving connectivity.
3. **Organic Polygon Carving:** Apply exact 2D half-plane polygon clipping to remove the rail and canal corridors from the playable envelope, then iteratively subdivide oversized quadrants along slightly angled secondary street cuts until the district resolves into **14–18 non-overlapping, non-rectangular city blocks** with guaranteed street clearances.
4. **Contract-Driven Objective POI Injection:** Before general zoning runs, active contract archetypes for that territory claim optimal carved lots by depth tier and override their interior footprints with signature objective architectures (`WALLED_VAULT`, `SPIRE_YARD`, `BOSS_ARENA`, `SUBSTATION`).
5. **Realistic Urban Zoning & Perimeter Rules:** Populate remaining carved lots with a majority (**55–65%**) of non-corporate Civic and Street/Golem blocks, clustering dominant corporate sites closer to the Inner Bulkhead Red Zone. Keep most blocks as **open-curb streets**; spawn fortified **walled compounds** (solid FOV-occluding blast walls with 1–2 asymmetric gates or breaches) only on a minority of high-value corporate lots. Stitch `y > 4m` overhead pipe/cable gantries across street seams and parcel gaps.
6. **4-Way Concentric Ring Orientation:** Rotate the completed canonical map—including geometry, Rapier2D colliders, FOV occluders, bridges, airlocks, and extraction pads—by `0°`, `90°`, `180°`, or `270°` to represent different cardinal regions around the megacity's outer ring.
7. **Per-Player Routing & Conflict Resolution:** Assign perimeter airlocks and biased extraction pads individually per Proxy enforcing minimum triangle separation distances (`Spawn → Obj ≥ 180m`, `Obj → Exit ≥ 160m`, `Spawn → Exit ≥ 220m`, `Spawn → Active Proxy ≥ 75m`). Resolve persistent-instance objective conflicts via reusable terminals, tracked carry assets with backup vault unlocks, redundant destructible nodes with crater-scan fallbacks, multi-core miniboss wreckage or reinforcement drops, and timed Rogue-AI re-corruption cooldowns.

### Monorepo Layout
```text
neon-extract/
├── packages/
│   └── shared/                   # Single source of truth (@neon-extract/shared)
│       └── src/
│           ├── constants.ts      # Tick rate, 540m scale, 12-player cap, triangle routing & conflict constants
│           ├── geometry.ts       # O(1) angle norm, half-plane clip, OBB raycasts, FOV checks
│           ├── gridInventory.ts  # Atomic spatial grid overlap, rotation, auto-fit & stacking
│           ├── items.ts          # Weapons, Cyberware, Consumables, Valuables & loadout helpers
│           ├── mapSchema.ts      # Declarative territory, parcel, wall-gate, fixture & POI schemas
│           ├── worldGenerator.ts # Deterministic seeded 7-step Outer Ring procedural generator (shared client/server)
│           ├── protocol.ts       # WS binary packets + REST DTOs (incl. pre-drop contracts)
│           └── validateMap.ts    # Startup bounds, polygon clearance & nav-grid BFS validator
├── assets/
│   └── maps/                     # Handcrafted parcel/POI templates & static Map 2 blueprints
├── docs/
│   └── neon_extract_master_spec_v2_0.md
├── scripts/
│   └── renderMapPreview.ts       # `npm run map:preview` headless 2D blueprint + validateMap reporter
├── apps/
│   ├── client/                   # Vite + Three.js + Web Audio + DOM/SVG UI (@neon-extract/client)
│   │   ├── public/assets/        # Curated GLB kits & 2D Tarkov PNG/SVG icons
│   │   ├── vite.config.ts        # Includes dev-only `/__dev/load-map` & `/__dev/save-map` middleware
│   │   └── src/
│   │       ├── audio/            # SpatialAudio (camera-bound listener, auto-disconnected nodes)
│   │       ├── editor/           # Dev-only `?editor=1` Parcel/POI Template Editor & Seed Inspector
│   │       ├── engine/           # AimIndicator, AssetLoader, CameraController, EntityRenderer,
│   │       │                     # MapRenderer, ProceduralTextures, Shaders, VfxManager, VisibilitySystem
│   │       ├── net/              # ApiClient, NetClient (MessagePack + latching), PredictionEngine
│   │       └── ui/               # EquipmentDollWidget, GridBackpackWidget, HUD, RaidModals, LobbyUI, ContractBoard
│   └── server/                   # Node.js authoritative simulation & DB (@neon-extract/server)
│       └── src/
│           ├── __tests__/        # integration.test.ts, phase2.test.ts, robustness.test.ts
│           ├── api/              # AuthToken.ts
│           ├── db/               # Worker-isolated SQLite WAL worker (dbWorker.ts, DbWorkerClient.ts)
│           ├── net/              # GameServer.ts (HTTP REST + WS Territory Pool router)
│           └── sim/              # SimulationWorld, InstanceManager, PlayerTickSystem, ExtractionSystem,
│                                 # CombatSystem, LootSystem, ContractSystem, SnapshotBuilder, SimTypes, AIDrone, NavGrid, RewindHistory
└── package.json                  # npm workspaces
```

### Core Simulation Constants (`packages/shared/src/constants.ts`)

```typescript
export const SIM_TICK_HZ = 20;
export const SIM_TICK_MS = 1000 / SIM_TICK_HZ; // 50ms
export const CLIENT_INTERP_BUFFER_MS = 100;
export const MAX_HITSCAN_REWIND_MS = 150;
export const PING_INTERVAL_MS = 2000;

export const MAP_SIZE_M = 540; // 540m x 540m Outer Ring sector slice
export const MAX_PLAYERS_PER_INSTANCE = 12; // Tunable 10-12 per Territory Sector Pool
export const MIN_SPAWN_DIST_FROM_PROXY_M = 75; // Minimum airlock distance from living Proxies
export const MIN_SPAWN_TO_OBJ_M = 180; // Enforced Drop -> Objective distance
export const MIN_OBJ_TO_EXTRACT_M = 160; // Enforced Objective -> Biased Extract distance
export const MIN_SPAWN_TO_EXTRACT_M = 220; // Enforced Drop -> Biased Extract distance

export const SECTOR_CYCLE_SEC = 900; // 15 minutes
export const VAULT_RESTOCK_AT_SEC = 450; // 7:30 midpoint Grid Fluctuation & Vault restock
export const GRID_FLUCTUATION_DURATION_SEC = 45; // 45s surge cache & flicker window
export const LATE_JOIN_LOCK_SEC = 120; // Final 2 minutes route to fresh instance
export const TARGET_ACTIVE_THREATS = 28; // Scales across 540m x 540m with 65m sleep culling

export const DEFAULT_FOV_DEG = 115;
export const DEFAULT_FOV_RANGE_M = 30;
export const SERVER_CULL_FOV_DEG = 155;
export const SERVER_CULL_RANGE_M = 36;
export const SERVER_PROXIMITY_BUBBLE_M = 8;

export const FALLOFF_MAX_MULTIPLIER = 1.5;
export const FALLOFF_MIN_DAMAGE_RATIO = 0.5;

export const EXTRACT_DURATION_SEC = 15;
export const EXTRACT_OFF_PAD_DECAY_PER_SEC = 2;
export const EXTRACT_PROXIMITY_WARN_M = 30;
export const COMBAT_LOG_LINGER_SEC = 10;
export const SPAWN_PROTECT_SEC = 3;
export const NEURAL_CACHE_CHANNEL_SEC = 2;

export const SECURITY_CONSOLE_CHANNEL_SEC = 2.0;
export const SECURITY_CONSOLE_PING_SEC = 6.0;
export const SECURITY_CONSOLE_COOLDOWN_SEC = 90;
export const REPAIR_RECORRUPT_COOLDOWN_SEC = 75; // Rogue AI re-corrupts rebooted substations

export const STASH_SIZE = 32;
export const BACKPACK_SIZE = 8;
export const BACKPACK_GRID_COLS = 6;
export const BACKPACK_GRID_ROWS = 5;
export const CONSUMABLE_MAX_STACK = 3;
export const MED_STIM_HEAL_HP = 40;
export const MED_STIM_CHANNEL_SEC = 2.0;
export const SHIELD_CELL_RESTORE = 50;
export const SHIELD_CELL_CHANNEL_SEC = 1.5;
export const MARKET_ROTATION_SEC = 900;
export const AIRLOCK_CAMP_RADIUS_M = 12;
export const AIRLOCK_CAMP_GRACE_SEC = 4;
export const AIRLOCK_SPAWN_GRACE_SEC = 10;

export const BASE_PLAYER_SPEED_MPS = 5.6;
export const PLAYER_RADIUS_M = 0.45;
export const DRONE_RADIUS_M = 0.42;
export const BASE_PLAYER_HP = 100;
export const SHIELD_REGEN_DELAY_SEC = 5;
export const SHIELD_REGEN_PER_SEC = 15;
export const WEAPON_MUZZLE_OFFSET_M = 0.55;
```

### Core HTTP REST & Binary WebSocket Contracts (`packages/shared/src/protocol.ts` & `GameServer.ts`)
* **REST Endpoints:** `POST /api/auth/guest`, `GET /api/profile`, `GET /api/contracts`, `POST /api/contracts/select`, `POST /api/stash/equip`, `POST /api/stash/unequip`, `POST /api/stash/move-to-backpack`, `POST /api/stash/move-backpack-item`, `POST /api/stash/move-to-stash`, `POST /api/stash/sell`, `POST /api/stash/sell-valuables`, `POST /api/stash/resolve-overflow`, `GET /api/market`, `POST /api/market/buy`, `POST /api/deploy` (accepts selected contract IDs to route into matching Territory Pool).
* **WS Packets:** `JOIN`, `JOIN_ACK` (includes `sectorSeed`, `territoryKey`, `orientationDeg`, personal airlock/extracts, and active contract objectives), `PING`/`PONG`, `INPUT`, `ACTION`, `SNAPSHOT`, `INVENTORY_SYNC`, `CONTAINER_SYNC`, `RAID_EVENT`.

---

## 8. Granular Phased Implementation Roadmap (v2.0)

> **Phase Exit Gate & Git Checkpoint Rule:** Every phase from Phase 3 onward MUST pass `npm run build`, `npm test`, **and** live browser visual inspection before merging/committing a clean Git checkpoint on `main`. Never bundle major art overhauls and new gameplay mechanics into the same phase.

### Phase 1: Playable Vertical Slice — `[COMPLETED & VERIFIED]`
* Initial vertical slice, Rapier2D 20Hz authoritative combat + rewind, `Q`/`E` & Middle-Mouse camera, CPU 2D FOV polygon (`115° / 30m`), `y = 0.9` unified aim/tracer plane, FIFO `inputQueue` + jiggle-free prediction.

### Phase 2: Extraction Loop, Tarkov `6×5` Grid & Worker SQLite — `[COMPLETED & VERIFIED]`
* `6×5` Spatial Grid Backpack, 7-slot anatomical Body Rig (`EquipmentDollWidget`), drag-only looting & equipping, Drone & Proxy Death Boxes (`F`/`Esc`), individual item selling, 1-slot Neural Cache, Worker-isolated SQLite WAL Stash/Overflow/Market, Blackout Surge & restock cycle.

### Phase 3: Lo-Fi Rendering & Lighting Baseline — `[COMPLETED & VERIFIED]`
* `0.65×` `NearestFilter` composer, `NoirGradeShader`, restrained `UnrealBloomPass`, `2048×2048` texel-snapped shadows, procedural `NearestFilter` albedo/bump/roughness maps, dry dust wisps/motes, strict true-occlusion matte ghost fade, `AssetLoader`.

### Pre-Phase 4 Hardening & Modular Refactoring — `[COMPLETED & VERIFIED]`
* Decomposed `SimulationWorld.ts` and `HUD.ts`, fixed GPU/Audio/Rapier WASM leaks, optimized `VisibilitySystem`/`HUD`/`NavGrid`/`RewindHistory`, hardened HTTP/WS payload & deploy ticket handling, and added `robustness.test.ts`.

---

### Phase 4: Procedural World Generator, Parcel/Fixture Schema & 12-Player Territory Pools — `[IN PROGRESS]`
**Goal:** Implement the shared deterministic `540m × 540m` Outer Ring procedural generator, parcel/POI/fixture schemas, Territory Pool instance cap, and automated QA before building full 3D art kits.
* **Shared Deterministic `WorldGenerator.ts` (`packages/shared/src/`):** Implement the 7-step canonical `540m × 540m` macro-bone generator (sheer-straight / convex-outward Bulkhead, diagonal freight rail with chirality flip, meandering `y < 0` canal, dynamic bridges, exact 2D half-plane polygon carving into 14–18 organic blocks, Objective POI injection, Territory-locked Civic/Street/Corp zoning with Open-Curb default + occasional Walled Compounds, and `0°/90°/180°/270°` ring rotation).
* **Schema & Editor Adaptation (`mapSchema.ts`, `?editor=1`):** Support authoring reusable **Parcel / Objective POI Templates** (`WALLED_VAULT`, `SPIRE_YARD`, `BOSS_ARENA`, `SUBSTATION`, plus Civic/Street/Corp interior templates) and `MapFixture` links (`SECURITY_CONSOLE`, `POWER_BREAKER`, `LOCKED_VAULT_DOOR`, `AUDIO_TRAP`, `DEAD_DROP`), plus seed inspection in `?editor=1`.
* **Territory Pools & Triangle Routing Math (`InstanceManager.ts`, `SimulationWorld.ts`):** Wire `MAX_PLAYERS_PER_INSTANCE = 12` per Territory Pool (`KUROGANE`, `VANGUARD`, `AEGIS`) and enforce `MIN_SPAWN_TO_OBJ_M = 180`, `MIN_OBJ_TO_EXTRACT_M = 160`, `MIN_SPAWN_TO_EXTRACT_M = 220`, and `MIN_SPAWN_DIST_FROM_PROXY_M = 75`.
* **Upgraded `npm run map:preview` QA (`scripts/renderMapPreview.ts`, `validateMap.ts`):** Batch-validate generated seeds across all 3 territories and 4 ring orientations for polygon clearance, bridge connectivity, zero soft-locked navmesh islands, and coverless corridor checks.
* **Exit Gate:** `npm run build`, `npm test` (seeded generator determinism, Territory lock, triangle distance enforcement, OBB/wall-gate raycasts), multi-seed `map:preview` QA pass, and live `?editor=1` seed/template check verified; commit Git checkpoint.

### Phase 5: `540m × 540m` Outer Layer 3D Art Kit & Visual Verticality *(Art & Level Design Only)* — `[NEXT STAGE]`
**Goal:** Bring the relaxed cyberpunk art direction (*Golem City* + *The Ascent* + *RUINER* at Northside scale) and `y < 0` / `y > 4m` verticality into Three.js without changing simulation mechanics.
* **5-Zone Modular 3D Architectural Kits (`MapRenderer.ts`, `ProceduralTextures.ts`):** Author distinct calibrated PBR materials and non-rectangular silhouettes for **Civic/Public** (weathered concrete decks, tenements, warehouses), **Street/Golem** (stacked corrugated containers, scaffolding, dirty sodium-amber stalls), **Kurogane** (chamfered basalt/crimson Kanji spines), **Vanguard** (olive-gunmetal bunkers/amber floodlights), and **Aegis** (grimy teal-slate pump/grid machinery).
* **Negative-Space (`y < 0`) & Overhead (`y > 4m`) Verticality:** Render the sunken Abyssal Security Moat and meandering Cooling Canal with spinning sub-surface turbines, steam vents, and hazard rails, plus overhead pipe/cable gantries and severed monorail bridges stitched across street seams (integrated into whole-building ghost fade).
* **Outer-to-Inner Landmarks & Horizon:** Render the Exterior Quarantine Border (tollgates, freight docks, sea-wall), the sheer-straight / convex-outward **Sealed Inner-City Bulkhead Wall** with brutalist buttresses and **Locked Inner-City Transit Elevators**, and towering `InstancedMesh` Inner-City arcology silhouettes (`fog: false` distance-haze).
* **Exit Gate:** `validateMap` passes (`< 2s` startup), `npm run build` + `npm test` pass (`< 5ms` server tick on `540m × 540m`), `60+ FPS`, and live visual inspection across Kurogane, Vanguard, and Aegis territories verified; commit Git checkpoint.

### Phase 6: Contract-Driven Gameplay, Interactive Fixtures & Conflict Resolution *(Map & Objective Mechanics Only)*
**Goal:** Wire pre-drop contract selection, in-raid objective mechanics, conflict-safe fallbacks, interactive fixtures, and timed mid-raid events—without changing art assets.
* **Pre-Drop Contract Routing & In-Raid Objective Execution (`ContractSystem.ts`):** Implement Retrieve/Infiltration, Sabotage/Destroy (loud blast alert + redundant nodes + crater-scan fallback), Repair/Reboot hold (with `75s` Rogue-AI re-corruption cooldown), Heavy Payload Carry, and Multi-Point Recon, plus carrier tracker pings and backup vault unlocks for contested physical prototypes.
* **Interactive `MapFixture` & Dynamic Bridge Mechanics (`SimulationWorld.ts`):** Wire `SECURITY_CONSOLE` (`2s` channel, `6s` district ping, `90s` CD), `POWER_BREAKER` (unlocks linked vault doors and conditional Bulkhead/Core extract), `AUDIO_TRAP`, `DEAD_DROP`, and cycle-toggled open/sealed canal bridges and rail gates.
* **7:30 Grid Fluctuation & Dynamic Mid-Raid Hotspot Event:** Implement the 45s Grid Fluctuation (`450s`, flickering lights, EM sweep, Surge-Only Caches, Vault restock) and 1 dynamic mid-raid hotspot event per cycle.
* **Exit Gate:** `npm run build`, `npm test` (contract routing, POI injection, conflict fallbacks, fixture interactions, triangle extraction bias, 45s Grid Fluctuation), and live browser raid test verified; commit Git checkpoint.

### Phase 7: Character, Enemy & Weapon Silhouettes + Combat Juice *(Art & Combat Juice Only)*
**Goal:** Elevate Proxy, weapon, and drone silhouettes plus combat feedback from 55.7° top-down without altering combat rules.
* Articulated Proxy & weapon rigs, procedural stride lean & recoil kickback, utilitarian security drone chassis with crimson optics, directional muzzle flash + dry gunsmoke + brass casings, material-aware hit sparks (`#ff9633` cover vs. `#38bdf8` shield crack), hit-flash frames, and layered Web Audio combat cues.
* **Exit Gate:** `npm run build`, `npm test`, live combat visual & `60+ FPS` check verified; commit Git checkpoint.

### Phase 8: Multi-Faction AI & Roaming Mini-Bosses *(AI Gameplay Only)*
**Goal:** Populate each territory with distinct PvPvE threat profiles and HVT contract targets.
* Implement **Automated Turrets**, **Street Gang Raiders** (flanking CQB units in Street/Golem & Civic blocks), **Corporate Security Units** (themed to the active territory), and **Rogue-AI-Hijacked Mini-Bosses** (Riot-Walker / Cyber-Assassin / Canal Warden-Mech) with multi-core wreckage drops and reinforcement drop-pod fallback.
* Scale to `24–32` active threats across `540m × 540m` with `65m` sleep culling and dynamic throttling up to `MAX_PLAYERS_PER_INSTANCE = 12`.
* **Exit Gate:** `npm run build`, `npm test` (AI archetypes, HVT multi-core drops, sleep culling, `< 5ms` server tick), and live combat verification; commit Git checkpoint.

### Phase 9: Weapon-Specific Magazines, Loose-Ammo Auto-Fill & Tiered Backpacks *(Inventory Systems)*
**Goal:** Replace infinite reserve ammo with tactical magazine scavenging and introduce 8th-slot tiered backpacks.
* Physical weapon-specific magazines (`{ ammo, maxAmmo, ammoType }`), swap-in-place reload (`R`), non-grid loose enemy ammo auto-filling spare mags → loaded mag, Mag-to-Mag drag refill, **8th Body Rig slot (`backpack`: T1 `6×5` → T4 `8×6`)**, Black Market mag stock, and Hub **"Top Up All Mags"**.
* **Exit Gate:** `npm run build`, full unit + integration tests (`npm test`), and live browser verification; commit Git checkpoint.

### Phase 10: Diegetic Cyberpunk-Tactical UI & 2D Tarkov Item Artwork *(UI & 2D Art Only)*
**Goal:** Polish Lobby, Pre-Drop Contract Board, 8-slot Body Rig, dynamic Backpack grid, and In-Raid HUD with crisp 2D item artwork without changing simulation logic.
* **Exit Gate:** `npm run build`, `npm test`, and full contract -> stash -> body rig -> backpack -> raid -> extract UI flow verified; commit Git checkpoint.

### Phase 11: Corp Reputation, Faction Weapon Unlocks & Safe-House Upgrades *(Meta-Progression & SQLite)*
**Goal:** Turn pre-drop contracts into long-term progression across Kurogane, Vanguard, Aegis, and Street Brokers.
* **Corporation Reputation & Black Market Unlocks (SQLite + Lobby UI):** Completing contracts builds standing with the hiring faction, unlocking exclusive corporate weapons, cyberware, and discounted market tiers.
* **Safe-House Upgrades & `DEAD_DROP` Persistence:** Permanent non-losable Stash expansion (`32 → 48 → 64` slots) funded by Credits and extracted district materials.
* **Exit Gate:** `npm run build`, `npm test` (atomic SQLite Rep/Contract/Safe-House mutations), and live Hub/Raid verification; commit Git checkpoint.

### Phase 12: Multi-Level Enterable Mega-Buildings *(Engine & Multi-Level Interiors)*
**Goal:** Upgrade designated large corporate/civic lots into *Project Zomboid*-style multi-level enterable interiors (`floor: 0, 1, 2`, `STAIR_LINK` portals, per-floor `Rapier2D` + `NavGrid`, smooth camera elevation lerp, automatic roof/upper-floor hiding, muffled cross-floor spatial audio).
* **Exit Gate:** `npm run build`, `npm test`, verified multi-floor traversal, cross-floor AI pursuit, cutaway rendering, and `60+ FPS`; commit Git checkpoint.

### Phase 13: Complete Cyberware / OS Matrix, Expanded Arsenal & Special Ammo *(Content Depth)*
**Goal:** Implement the remaining 5 Neural (OS) Chips (`Breach Cyberdeck`, `Swarm-Link OS`, `Ghost-Protocol OS`, `Oracle Recon OS`, `Nano-Sustain OS` *Aegis Mist*), remaining Optics/Subdermal/Legs/Arms implants, expanded arsenal + raid-only UT/Exotics, and special ammo effects (`AP`, `EXPLOSIVE`, `EMP`).
* **Exit Gate:** `npm run build`, full integration test suite (`npm test`), `< 10MB` gzipped payload check, and live raid walkthrough; commit Git checkpoint.

### Phase 14: Endgame Buildcraft & Map 2: Inner Layer / Sub-Level 04 Server Vaults
**Goal:** Deliver 3-slot Weapon Modding (Muzzle / Magazine Variant / Core Chip), RotMG-style ST Corporate Prototype Sets, and unlock **Map 2 (Inner Layer / Sub-Level 04 Server Vaults)**—a tight `200m × 200m`, `6–8` player keycard-entry endgame zone accessed via the Inner-City Transit Elevators teased in Map 1.
* **Exit Gate:** `npm run build`, `npm test`, and live browser playthrough; commit Git checkpoint.

### Phase 15: Accounts, Economy & Live Ops Scale *(Post-MVP)*
* Optional OAuth / Email binding to Guest UUIDs, global leaderboards, seasonal wipes, player-driven Black Market auction house, and multi-region server instances.
