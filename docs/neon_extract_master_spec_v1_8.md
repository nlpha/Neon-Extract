# Master Game Design & Technical Specification: NEON EXTRACT (Locked v1.8.2 — Built-In Visual Map Editor, 400m×400m Districts, 8-Dir OBB Cover & Endgame Depth)

**Genre:** 3D Top-Down Cyberpunk Extraction Shooter (`.io` Accessibility)  
**Mode:** Solo-Only PvPvE (v1.0 — no squads, parties, or friendly-fire logic)  
**Platform:** Desktop Web Browser  
**Tech Stack:** Three.js (TypeScript / Vite), Rapier2D (2D Authoritative Physics + 3D Visuals), Web Audio API, Authoritative Node.js Server (`ws` + MessagePack) + Worker-Isolated SQLite (WAL)  
**Intended Use:** Master Specification & Technical Contract for Solo Developer + Antigravity AI Coding Agents  

---

### Revision Summary (v1.7 → v1.8.2 Architecture, Map Editor & 400m×400m Megacity Upgrade)
This revision preserves every verified Phase 1–3 mechanic, art bible constraint, and netcode guarantee while incorporating the completed **Pre-Phase 4 Hardening & Modular Refactoring** and locking five architecture & roadmap upgrades:
1. **Pre-Phase 4 Hardening & Modular Split (Completed):** Decomposed `SimulationWorld.ts` (`SimTypes`, `LootSystem`, `CombatSystem`, `SnapshotBuilder`, `PlayerTickSystem`, `ExtractionSystem`) and `HUD.ts` (`RaidModals`), fixed GPU/WebAudio/Rapier WASM leaks, eliminated per-frame `VisibilitySystem`/`NetClient`/`HUD` allocations, moved `NavGrid` A\* to version-stamped typed-array heaps and `RewindHistory` to a ring buffer, made `normalizeAngle` O(1) and `insertIntoGridBackpack` atomic, and hardened HTTP/WS parsing + deploy ticket reuse/refund.
2. **Phase 4A — Built-In Visual Map Editor (`?editor=1`), Visual Agent QA & 8-Dir OBB / District Schema:** Adds a dev-only Vite + Three.js browser Map Editor (3D Free-Cam + 2D Blueprint toggle, grid-snapped drag/resize/45°-90° rotate, undo/redo, Prefab stamps, District & Reserved Pad painters, Vite `/__dev/load-map` & `/__dev/save-map` endpoints, `Playtest Here`, and `window.__editor.lookAt` camera teleport), plus `npm run map:preview` headless blueprint output, 8-direction (`k * π/4`) OBB cover, `MapDistrict` (`dangerTier: 1 | 2 | 3 | 4`), and `ReservedBuildingPad` schemas.
3. **Phase 4B / Phase 4.5 Split (`400m × 400m` District-Tiered City + Multi-Level Enterable Mega-Buildings):** Crafts the **`400m × 400m`** Sector 09 (`[-200, +200]`) visually using the Phase 4A editor across **5 asymmetric risk/reward districts** with non-rectangular ground-floor silhouettes, Post-Rogue AI Cascade storytelling, overhead connective tissue, `fog: false` Megacity Horizon, and sealed **`reservedMegaBuildings`** pads that swap in **Phase 4.5** into *Project Zomboid*-style stacked floors (`floor: 0, 1, 2`) and `STAIR_LINK` portals.
4. **Phase 5.5 Weapon-Specific Magazines, Loose-Ammo Auto-Fill & Tiered Backpacks:** Replaces infinite reserve ammo with physical weapon-specific magazines (`{ ammo, maxAmmo, ammoType }`), swap-in-place reloads, instant auto-fill from loose enemy ammo drops, **mag-to-mag drag refill** across same-caliber mags, effect-based ammo (`STANDARD` + Phase 7 `AP`/`EXPLOSIVE`/`EMP` with zero ammo tiers), and an **8th Body Rig slot (`backpack`: T1 `6×5` → T4 `8×6`)**.
5. **Phase 7 & Phase 7.5 Endgame Depth:** Adds mag-fed `12G` shotguns, raid-only UT/Exotics, special ammo effects, cross-floor AI pathing, **3-slot Weapon Modding** (Muzzle / Mag Variants / Core Chip), and **RotMG-style ST Corporate Prototype Sets** (2/3/4-piece set bonuses).

*(Prior Phases 1–3 mechanics retained in full: `115° / 30m` client FOV, `155° / 36m` server culling, `AIM_PLANE_Y = 0.9` unified cursor/tracer plane, FIFO server `inputQueue` + smooth `PredictionEngine`, `6×5` Tarkov grid backpack with zero weight penalty, 7-slot anatomical Body Rig, drag-only looting/equipping, individual item selling, `DEATH_BOX` drops from destroyed AI Drones, and Noir Heavy Metal Lo-Fi `0.65×` `NearestFilter` rendering.)*

---

## 1. Executive Summary & Core Pillars

*NEON EXTRACT* merges the zero-friction, instant-play loop of `.io` browser games with the tactical tension of an extraction shooter. Players drop solo into a quarantined dry brutalist cyberpunk sector, scavenge prototype cyberware, magazines, and encrypted shards across city streets and multi-level corporate arcologies, and fight AI patrols and rival players to extract before the zone resets.

1. **Zero-Friction `.io` Entry:** Open URL -> click **DEPLOY** -> drop into the live map in under 3 seconds with a free Starter Kit. No mandatory accounts, no matchmaking queues, solo-only for v1.0.
2. **Tactical Vision & Camera Mastery:** Combines *Project Zomboid*'s cursor-driven Field of View (FOV) cone (`115° / 30m`) and stacked multi-level building cutaways with *Realm of the Mad God*'s `Q`/`E` 3D camera rotation (plus optional Middle-Mouse drag). Static geometry stays visible in shadow; threats outside your vision cone are hidden.
3. **Classless Cyberpunk Builds & Endgame Depth:** No separate body armor and no rigid character classes. Players visually drag and drop gear onto an anatomical **Body Rig** combining **2 Weapons**, **5 Cyberware Slots**, and (**Phase 5.5+**) **Tiered Backpacks**, paired with **ST Corporate Prototype Sets** and **3-slot Weapon Modding** (**Phase 7.5**).
4. **High-Mobility PvPvE Combat:** Longer Time-to-Kill (2.5–5s) driven by Subdermal Shields, high mobility, finite magazines, and OS abilities, rewarding corner-peeking, spatial audio awareness, ammo discipline, and positioning over twitch-only reflexes.

---

## 2. Setting, Lore & Art Bible: "Noir Heavy Metal Lo-Fi" (Locked v1.7+)

### Story Background: The Dead-Grid (Sector 09)
Ten years ago, a rogue AI cascade fried the central server arcology of **Sector 09**, a dense megacity commercial ward. Rather than rebuild, the Megacorps walled off the district and left its automated security grid running on backup fusion reactors under dry industrial haze. Inside sit untouched R&D vaults, multi-story corporate labs, prototype cyberware, and encrypted data shards worth a fortune on the black market.

Players are **Proxies**—independent runners cycling through perimeter airlocks to scavenge Sector 09 before the failing power grid triggers a **Blackout Surge**, a lethal electromagnetic purge that resets the sector every 15 minutes.

### Visual Direction & Color Discipline (Strict 90/10 Rule)
* **Reference Blend:** *Armored Core VI* (monumental brutalist industrial architecture, mechanical panel weight, articulated shoulder pauldrons) + *Ghost in the Shell (1995) / Sin City* (desaturated charcoal/concrete monochrome discipline) + *Signalis* (crisp lo-fi pixel-texel surface clarity).
* **90% Dry Monochrome Industrial Base:**
  * **Noir Shadow / Deep Shade:** `#0c0f14`
  * **Dry Cracked Asphalt / Ground Floor:** `#161b22` (subtle grid seams `#cdd7e2` at ~7% opacity)
  * **Poured Concrete Walls & Slabs:** `#2b323b` (top faces) / `#1a2027` (shaded vertical faces)
  * **Weathered Titanium / Alloy Trim:** `#636f7d` (pipes, I-beams, bollards, vents)
  * **Bone-Steel Armor & Markings:** `#d2dae2` (Proxy shoulder plate, stenciled road/building IDs)
  * **PBR Albedo Calibration (Phase 3 Locked):** Under `ACESFilmicToneMapping` (`toneMappingExposure = 1.3`) and lit monochrome PBR, mapped world surfaces set `material.color = 0xffffff` (never double-darkening) with calibrated sRGB albedos (`#3a4350` asphalt, `#5a6676` / `#424d5c` concrete, `#5c6a7a` cover, `#8c9baa` / `#9aa9b8` trims, `#4a5566` / `#e2e8f0` Proxy/Drone chassis) so rendered tones match the dark charcoal/concrete aesthetic without crushing shadows.
* **10% Functional Signal Accents ONLY:**
  * **Threat / Laser Crimson (`#ff2e4c`):** Aim laser sight, cover-obstruction `×`, Proxy visor slit, hostile AI optics, hostile tracers.
  * **Sparse Sodium-Amber (`#ff9633`):** Isolated industrial streetlamp cones, R&D Vault & Extraction beacon pulses, kinetic bullet sparks on cover/concrete.
  * **Shield Ice-Teal (`#38bdf8`):** Strictly reserved for Subdermal shield bars, shield hit bursts, Vault console displays, and tactical OS tech bursts.

### Anti-AI-Slop Rendering Rules (Explicit Constraints)
Agents executing Phases 4–7.5 **must obey all of the following visual rules**:
1. **Lo-Fi Pixel-Texel Rendering (YES), Dot / Checkerboard Filters (NO):**
   * Use crisp `THREE.NearestFilter` (no blurry trilinear mush, `generateMipmaps = false` where texel crispness is desired) on procedural or painted environment/entity textures, plus the `LOFI_RENDER_SCALE = 0.65` `NearestFilter` `EffectComposer` target while keeping all DOM/SVG HUD text razor-sharp at native `devicePixelRatio`.
   * **DO NOT apply full-screen Bayer dot matrices, halftone dot patterns, or dotted checkerboard overlays over FOV shadows or camera views.** FOV shadow regions and transitions must render as clean, solid, deep noir slate darkness (`#0c0f14` / `#131820`) so vision reads effortlessly without visual static.
2. **Dry Quarantined Atmosphere (NO Rain / NO Wet Puddles):**
   * Sector 09 is **dry industrial concrete under smog and dust**, **not rainy**. Do **not** add falling rain streak particles, puddle reflections, or water ripple shaders. Use dry concrete grain + `NearestFilter` bump/roughness maps, dark recessed expansion seams, linear `THREE.Fog(0x141a22, 34, 90)`, `2048×2048` texel-snapped `PCFSoftShadowMap` directional shadows (`±28m`), `NoirGradeShader`, and subtle drifting dry ash motes + low-hugging dust wisps.
3. **Zero Cyan/Magenta Neon Bloom Spam:**
   * Keep `UnrealBloomPass` strictly restrained (`threshold >= 0.88`, `strength <= 0.35`, `radius <= 0.25`) so **only** muzzle flashes, thin lasers, and small amber/crimson optics glow slightly. Walls, floor grids, and cover must never neon-bloom.
4. **No Untextured Smooth Plastic Primitives & Non-Rectangular Ground-Floor Silhouettes:**
   * Buildings and props must never ship as bare single-color Three.js `BoxGeometry` cubes or uniform rectangular ground-floor blocks. Use recessed ground-floor colonnades/loading bays/blast doors (`0.5–0.8m` inset between corner pillars), true octagonal/cylindrical silo/bunker bases down to `y = 0`, compound multi-wing (`L`/`U`/`T`) footprints, overhead pipe conduits/skywalks casting street shadows, and curated low-poly `.glb` packs (`GLTFLoader` + `MeshoptDecoder`/`DRACOLoader`) with uniform `~20px/m` texel density, keeping gzipped initial client payload **under 10MB** and maintaining **60+ FPS**.
5. **Locked Cover Height Classes & 8-Direction OBB Cover (v1.8.1):**
   * **Full Wall (`height >= 3.0m`, axis-aligned `0 | π/2`):** Blocks movement, hitscan/projectiles, and FOV sightlines; triggers matte ghost cutaway. Keep `FULL_WALL` strictly axis-aligned for clean Phase 4.5 interiors and AABB layout.
   * **Mid Cover (`height 1.5m–2.8m`, 8 octant directions `k * π/4`):** Tall crates, armored vehicles, generators, blast shields. Blocks movement, bullets, and FOV sightlines via exact 2D OBB ray/segment math.
   * **Low Cover (`height 0.85m–1.35m`, 8 octant directions `k * π/4`):** Waist-high Jersey barriers, sandbags, pipe racks. Blocks movement and bullets from **both sides** (no shooting over cover; forces side-peeking), but **does not** block FOV sightlines. Client renders a crisp `#ff2e4c` laser sightline + red `×` obstruction indicator whenever blocked by cover or walls.

---

## 3. Session Structure, Core Loop & Anti-Cheese Rules

### Persistent Drop-In / Drop-Out Server (Solo-Only v1.0)
Designed to thrive even with low initial concurrent players (CCU), avoiding dead matchmaking lobbies:

* **Instant Spawning:** Clicking **DEPLOY** drops the player immediately through a safe one-way perimeter airlock hatch.
* **Dynamic PvPvE Population & District Risk/Reward Scaling:**
  * **District-Tiered `400m × 400m` Sector 09 (Phase 4+):** Organizes the sector into **5 distinct districts** (`tier 1`: Outer Quarantine Ring / Checkpoints, `tier 1–2`: SW Freight Rail Yard, `tier 2`: NE Helipad Corporate Plaza, `tier 2–3`: NW & SE R&D Annexes, `tier 3–4`: Central Dead-Grid Arcology Core). Phase 4 targets **`12–16` active AI Drones** weighted toward Tier 2/3/4 districts; Phases 4.5–7 scale up across outdoor streets and enterable floors to **`24–32` active threats** across all 4 AI factions (**Corp Security Drones**, **Automated Turrets**, **Street Gang Raiders**, **Rogue Cyborgs**), dynamically sleeping/throttling distant AI beyond `65m` from human Proxies to keep server ticks `< 5ms` and scaling AI down as humans join.
* **Rotating Extraction Pads:** **`400m × 400m` Sector 09 places 4 Extraction Pads** across distinct quadrants (**2 active at a time** on opposing halves of the sector so every Proxy stays within `~100–160m` of an open extract, with visible rotation timers). Triggering extraction initiates a loud, visible **15-second beacon** broadcast to all clients (even outside FOV), drawing nearby AI and rival players to contest the pad.
  * Extraction pads include chest-high cover, must have `FULL_WALL` sightline breaks from **at least 3 directions**, and grant the extracting player a passive **30m proximity warning** (`EXTRACT_PROXIMITY_WARN_M = 30`, matching `DEFAULT_FOV_RANGE_M`). **Camo Rule:** Players under active *Ghost-Protocol OS* invisibility do **not** trigger the 30m proximity warning until camo expires or breaks.
  * **Per-Player Progress & Off-Pad Decay:** Extraction progress is **strictly per-player**. Stepping off an active pad decays that player's progress smoothly at **`-2s` per second** instead of resetting immediately to 0%. The loud 15-second beacon stays active on each pad with `> 0` progress.
  * **Contested Pad Rule:** If **2 or more hostile Proxies** stand on the same active pad simultaneously, extraction progress **pauses (contested)** for all players on the pad without decaying until only 1 Proxy remains.
* **15-Minute Blackout Surge & Mid-Cycle Restock:** A server-wide EM storm resets the sector every **15 minutes (`900s`)**. At the **7:30 midpoint (`450s` remaining)**, sealed **R&D Vault crates restock** with an audible sector-wide alert.
  * **Locked Late-Join Rule:** New deploys are locked during the final **2 minutes (`120s`)** of a sector cycle; incoming players route automatically to a fresh Sector 09 instance.

### Anti-Cheese & Fair-Play Rules
* **One-Way Airlocks & Spawn Protection:** Perimeter airlocks are **one-way drop-in hatches**. Dropping in grants **3 seconds of spawn invulnerability** (breaks immediately on firing). Automated anti-camp checks target players who did not just spawn (`AIRLOCK_SPAWN_GRACE_SEC = 10`) and linger within `12m` of an airlock for `> 4s`.
* **Combat Logging:** If a player disconnects or closes their tab mid-raid, their Proxy remains in-world for **10 seconds** before despawning. If killed during that window, their gear drops into a Death Box normally.
* **Starter Kit Anti-Farming:** Free Starter Kit items carry `starterBound: true` (**0 Cr sell value**, cannot be moved into the 32-slot Stash), and new Guest profiles start with **0 Cr**.
* **Single-Session Lock & Ticket Safety:** Enforces **1 active WebSocket/raid session per Guest UUID**, wraps all Stash/Black Market/Extract/Deploy/Refund SQLite mutations in atomic transactions inside the DB Worker Thread, reuses unclaimed `NEW_SPAWN` tickets on double `/api/deploy`, and refunds committed gear if an unclaimed ticket expires (`60s` TTL).

### Core Loop
1. **Prep & Deploy:** Visually drag weapons, cyberware, and (Phase 5.5+) **Backpack Tier** onto your anatomical **Body Rig**, drag consumables, spare **Magazines**, or backup gear from Stash into your grid Backpack (`R` while dragging rotates; **Top Up All Mags** refills spent mags in Hub), sell unwanted loot individually or via **Sell All Valuables**, and click **DEPLOY** (auto-equips the Free Starter Kit if loadout is empty).
2. **Scavenge & Rotate:** Move through dry brutalist sector streets and **multi-level enterable megabuildings/R&D labs** (Phase 4.5+) rotating the camera (`Q`/`E` or Middle-Mouse drag) to peek corners and clear stairwells. Open R&D Vaults, Proxy Death Boxes, and **destroyed AI Drone Death Boxes** (`F` to inspect, `F`/`Esc` to close) and drag items, magazines, loose ammo, and Cred-Sticks into your Backpack grid.
3. **Engage (PvPvE):** Fight AI guarding vaults/labs or ambush rival Proxies using OS abilities, cover, and ammo/magazine management.
4. **Extract:** Hold an active extraction pad uncontested for 15 seconds to bank all loot to your server-side Stash (or overflow buffer). Death drops all equipped gear, backpack items, and unbanked Credits into a single **Death Box** (except the 1-slot Neural Cache).

---

## 4. Signature Mechanics: 3D Camera, Multi-Level Interiors, FOV, Occlusion & Firing Plane

### Locked Dimensionality & Unified Firing Plane (`AIM_PLANE_Y = floor * 4.0 + 0.9`)
* **Stacked 2D Gameplay Physics (`Rapier2D` XZ Planes):** All movement, cover colliders, hitboxes, and bullet raycasts run deterministically on flat 2D XZ physics planes. In Phases 1–4, all gameplay runs on ground floor `0` (`y = 0`). Starting in **Phase 4.5**, enterable multi-level buildings add **discrete stacked 2D floor planes** (`floor: 0, 1, 2` spaced `4.0m` vertically), each with its own lightweight `RAPIER.World`, `NavGrid`, and `fullWallAABBs`.
* **Stairwell Portals (`STAIR_LINK`, Phase 4.5):** Explicit stairwell/ramp transition zones connect `(floor A ↔ floor B)`. Moving onto a stairwell transfers the player's `floor` index and Rapier body cleanly to the target floor while smoothly interpolating camera elevation and `AIM_PLANE_Y = floor * 4.0 + 0.9`. Combat remains strictly **same-floor** (no cross-floor bullet firing in v1.0), while spatial audio carries muffled footsteps/gunfire across adjacent floors.
* **Unified Chest/Weapon Aim & VFX Plane (`y = floor * 4.0 + 0.9`):** Client cursor raycasting (`CameraController.screenToAimPlane`), the Proxy's rendered weapon barrel, `AimIndicator` (`clearLine`, `blockedLine`, `cursorRing`, `obstructX`), and `VfxManager` tracers/hit bursts are all placed on the active `AIM_PLANE_Y`.

### Systems Specification

| System | Design Specification | Locked Technical Implementation (v1.8.1) |
| :--- | :--- | :--- |
| **3D Camera (`Q`/`E` + Mouse Drag)** | Angled top-down 3D perspective (~55.7° pitch; height `20.5m`, dist `14.0m` above active floor). `Q`/`E` or **Middle-Mouse drag** rotates yaw around the player. `WASD` movement is always camera-relative. | Follow camera anchored to `(x, floorY, z)` + `0.14×` cursor look-ahead clamped to `1.8m`, damped spring follow (`1 - exp(-12 * dt)`). Cursor raycasts onto `aimPlane` (`Plane(Y, -AIM_PLANE_Y)`). |
| **Megacity Horizon Skyline (Outside `[-200, +200]`)** | Looming distant brutalist silhouette towers surround the quarantine wall so camera rotation feels embedded inside a colossal city instead of a floating island. | Zero-collider `InstancedMesh` silhouette megastructures (`45m–120m` tall) spanning `220m–340m` radius with subtle `#ff2e4c` aviation warning beacons. Uses a custom `fog: false` material with gentle exponential distance-haze (`#0c0f14`) so towers remain atmospheric beyond gameplay `THREE.Fog(34, 90)`. |
| **Whole-Building & Multi-Level Cutaway** | Tall exterior towers never block street visibility; entering a multi-level megabuilding cleanly hides roofs and upper stories (Zomboid style) so interior rooms read effortlessly. | **Phases 1–4:** Strict `cameraPos -> playerPos` true-occlusion (`0.6m` pad + `0.35m` hysteresis, `0.25s` hold timer) swaps occluding buildings (including overhead pipe bridges and facades) to matte ghost meshes (`opacity 1.0 → 0.18`, `depthWrite: false`), paired with bone-steel (`#d2dae2`) Proxy silhouette. **Phase 4.5:** Adds `buildingId` / `interiorBounds` grouping so when inside a building on `floor = F`, all meshes on `floor > F` (upper stories + roof) hide cleanly while front/south exterior walls on `floor === F` ghost-fade or drop to cutaway height. |
| **Aim Indicator (`AimIndicator.ts`)** | Crisp crimson laser sightline from muzzle to cursor with red `×` obstruction marker when blocked by cover. | Flat horizontal `PlaneGeometry` ribbon quads on `AIM_PLANE_Y` with `frustumCulled = false` so lines stay unbroken under `LOFI_RENDER_SCALE = 0.65` `NearestFilter` upscaling; `#ff2e4c` crimson laser + `#d2dae2` clear cursor ring (`#ff2e4c` when obstructed). |
| **Client Cursor FOV Cone** | Character faces cursor yaw. Default vision cone: **`115°` arc, `30m` range** (`Optics` expands). | Static world geometry stays visible in **clean, readable cool dark-slate shadow** (`#141a22`, `fovDimFactor 0.34–0.38`) outside cone. Dirty-checked zero-alloc CPU 2D visibility polygon (`VisibilitySystem.ts`, `384×384` mask, `blur(1.5px)`, **spatially-filtered active-floor wall & rotated `MID_COVER` OBB segments within `~45m` of player** so `400m × 400m` stays fast) sampled in world space. Dynamic entities toggle visibility via `isPointInVisualFov` with **`0.14s` exit hysteresis**. |
| **8-Dir OBB Cover & Server Visibility Culling** | Supports diagonal `45°` cover/vehicles while preventing map-wide wallhacks and keeping server ticks `< 5ms` on `400m × 400m`. | `rayIntersectOBB` (world ray transformed by `-rotationY` for `LOW_COVER`/`MID_COVER`), Rapier2D `setRotation(-block.rotationY)`, point-in-OBB `NavGrid` rasterization, and conservative outer-AABB spatial-grid broadphase (`2D` grid lookup). Server broadcasts same-floor entities inside **`155°` arc, `36m` range** (+ Optics bonus) plus **`8m` 360° proximity bubble**, checked via distance → FOV → `hasEntityLOS` (+ `Aegis Mist` smoke segments in Phase 7). |
| **Spatial Audio** | Players hear footsteps, reloads, gunfire, and drones directionally outside FOV (and muffled across adjacent building floors in Phase 4.5+). | Web Audio API (`SpatialAudio`) bound to player position & `cameraYaw`, disconnecting completed nodes cleanly via `osc.onended`. |
| **Out-of-FOV Intel** | Disabled by default. Visual cues outside cone require **Optics** or **Neural (OS)** implants. | Server emits `SoundEventPacket` pulses `(x, z, soundType)` and implant-gated `IntelPingPacket` entries (`ORACLE_OUTLINE`, `ACOUSTIC_RIPPLE`, `VAULT_HIGHLIGHT`), deduplicated client-side in `VfxManager`. |

### Locked Controls & Keybinds

| Action | Default Binding | Notes |
| :--- | :--- | :--- |
| **Move** | `W` `A` `S` `D` | Camera-relative vector transformed by `cameraYaw` |
| **Aim / Fire / Melee** | `Mouse Cursor` / `Left-Click` | Raycasts onto active `AIM_PLANE_Y` (red `×` obstruction if cover blocks shot) |
| **Rotate Camera** | `Q` / `E` or `Middle-Mouse Drag` | Eliminates left-hand strafe contention |
| **Neural (OS) Active** | `Space` or `Right-Click` | Triggers equipped Neural OS ability |
| **Legs Cyberware Active** | `Shift` | Triggers active Legs implant (e.g., Kerenzikov Dash) |
| **Reload** | `R` | Phases 1–5: magazine refill; Phase 5.5+: swaps gun's mag into fullest compatible spare mag in Backpack |
| **Rotate Grid Item** | `R` *(while dragging)* | Toggles 90° item orientation while dragging over the Backpack grid |
| **Interact / Inspect Container** | `F` | Quick-picks loose floor `LOOT`, or **opens / toggles** nearest `LOOT_CONTAINER` (`F` / `Esc` closes container) |
| **Weapon Swap** | `1` / `2` or `Mouse Wheel` | Switches between Primary (`0`) and Secondary (`1`) |
| **Quick-Use Consumables** | `3` (Med-Stim) / `4` (Shield Cell) | Uses first matching stack in Backpack |
| **Body Rig & Inventory** | `Tab` | Toggles in-raid overlay with **Body Rig (`EquipmentDollWidget`)**, **Backpack Grid**, and **1-slot Neural Cache** |
| **Close UI / Cancel Channel** | `Esc` | Closes open Loot Container / Inventory modal, or cancels active Med-Stim / Shield Cell / Neural Cache channel |

---

## 5. Combat, Loadout, Magazine/Ammo System & Classless Cyberware

### Combat Pacing, Health, Falloff & Hit Registration
* **TTK Target:** 2.5 to 5 seconds in standard duels (optimal 100%-accuracy raw TTK tuned to 1.8–2.7s at Tier 1).
* **Health Pool:** **100 Base HP** (+40 HP over 2s via Med-Stims) + **Subdermal Shield** (Tier 1–4 shield pool; regenerates at 15/sec after 5s out of combat, or +50 instantly via Shield Cells with a 1.5s channel).
* **Damage Falloff Rule:** Hitscan weapons deal `100%` damage up to `Eff. Range`, scale linearly down to `50%` damage at `1.5× Eff. Range`, and deal `0` damage beyond `1.5× Eff. Range`.
* **Hit Registration & Lag Compensation:** Server-authoritative hitscan with **`150ms` max hitbox rewind**, 100ms remote interpolation buffer, and server-initiated `PING`/`PONG` RTT measurement every `2000ms`.

### Magazine & Ammo Model (Phases 1–5 Baseline → Phase 5.5+ Mags & Auto-Fill)
* **Phases 1–5 Baseline:** Infinite reserve ammo with magazine capacities and reload timers.
* **Phase 5.5+ Weapon-Specific Mags & Loose-Ammo Auto-Fill (No Manual Bullet Packing):**
  * **4 Caliber Groups:** `9mm` (`VX-9 SMG`, `9mm Sidearm`), `5.56mm` (`Kestrel AR` + Phase 7 rifles), `12G` (`Breacher Shotgun` + future mag-fed `12G` shotguns), and `Rail Cell` (`Helios Rail-Carbine`). *(Melee weapons require no ammo.)*
  * **Physical Magazines (`1×1` / `1×2` Grid Items):** Magazines are **weapon-specific** (e.g., `VX-9 Mag`, `Kestrel Mag`, `12G Shell Caddy`, `Helios Cell Mag`) and store `{ ammo, maxAmmo, ammoType }` per instance. Weapons spawned in Vaults/Containers come loaded alongside 1–2 matching spare mags; Free Starter Kit includes loaded mags + spare `starterBound` mags.
  * **Swap-in-Place Reload (`R`):** Swaps the gun's currently inserted mag directly into the **exact grid cell** of the fullest compatible spare mag in your Backpack (same footprint → works even when Backpack is 100% full). Empty `0/maxAmmo` mags remain in your Backpack so enemy ammo can refill them.
  * **Loose Enemy Ammo Drops (Non-Grid Resource):** AI enemies drop **loose caliber ammo** (e.g., `9mm ×20`, `12G ×6`), never occupying grid slots (like Cred-Sticks). Picking up or dragging loose ammo of caliber `C` and `ammoType` `T` automatically fills compatible mags matching `C` that either **already hold `T`** or are **completely empty (`0/maxAmmo`)** (converting the empty mag to `T`).
    * **Fill Priority:** **Spare mags in Backpack first → then the gun's currently loaded mag** (preserving reload tension while avoiding soft-locks with 0 spare mags). Partial fills leave remaining rounds in the container/floor; if all matching mags are full, excess ammo cannot be picked up.
  * **Mag-to-Mag Drag Refill:** Dragging a Magazine directly onto another Magazine of the **same caliber** and **matching `ammoType`** (or an empty target mag) transfers `min(targetSpace, source.ammo)` rounds into the target mag while leaving the source mag intact at its original spot (your Backpack, Stash, or a Loot Container) with its remaining count down to `0/maxAmmo`.
  * **Effect-Based Ammo Types (No Ammo Tiers):** `STANDARD` in Phase 5.5; **Phase 7** introduces special ammo effects (`AP` armor/shield piercing extra damage, `EXPLOSIVE` small AoE splash damage, `EMP` bonus shield/turret disruption).

### 8-Slot Loadout Architecture (Body Rig)
Currently **7 active slots** (`optics`, `neural`, `subdermal`, `arms`, `legs`, `weapon0`, `weapon1`); **Phase 5.5** adds the **8th Body Rig slot (`backpack`)** for Tier 1–4 backpacks:

| Backpack Tier | Grid Size | Cells | Source |
| :--- | :--- | :--- | :--- |
| **T1 Starter Rig-Pack** *(Starter)* | `6×5` | 30 | Free Starter Kit (`starterBound`) / Black Market |
| **T2 Tactical Pack** | `7×5` | 35 | Black Market / Raid Containers |
| **T3 Recon Frame** | `7×6` | 42 | Rotating Black Market / R&D Vaults |
| **T4 Heavy Cargo Rig** | `8×6` | 48 | Raid-Only (R&D Vaults / Boss Drops) |

*(Note: Backpack is lootable/droppable on death into Death Boxes; unequipping or downsizing in Hub/Raid is allowed only when current backpack items fit into the target grid.)*

#### Weapons Baseline (Tier 1 Reference Stats & Grid Sizes)

| Weapon | Slot | Caliber | Grid Size | Base Sell | Damage / Shot | Fire Rate | Mag / Reload | Move Speed | Eff. Range | Raw TTK (T1 / T4 Shield) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VX-9 SMG** *(Starter)* | `weapon0` | `9mm` | `3×1` | 260 Cr | 8 | 8.0 RPS | 30 / 1.6s | 100% | 16m | 2.25s / 3.50s |
| **Kestrel AR** | `weapon0` | `5.56mm` | `4×2` | 420 Cr | 11 | 6.5 RPS | 28 / 1.9s | 95% | 24m | 2.00s / 3.08s |
| **Breacher Shotgun** | `weapon0` | `12G` | `3×2` | 390 Cr | 10 × 6 pellets | 1.1 RPS | 6 / 2.2s | 98% | 9m | 1.82s / 2.73s |
| **Helios Rail-Carbine** | `weapon0` | `Rail Cell` | `4×2` | 680 Cr | 33 | 1.5 RPS | 10 / 2.1s | 92% | 28m | 2.67s / 4.00s |
| **9mm Sidearm** *(Starter)* | `weapon1` | `9mm` | `2×1` | 150 Cr | 10 | 4.5 RPS | 14 / 1.2s | 105% | 18m | 4.31s* / 6.31s* |
| **Mono-Edge Tech-Blade** | `weapon1` | — | `2×1` | 360 Cr | 33 (cone slash) | 1.5/s | — | 108% | 2.2m | 2.67s / 4.00s |

*\*Includes 1 reload (14-round mag). Note: Starter Kit items carry `starterBound: true` (`0 Cr` sell value).*

#### Locked Weapon Tier Scaling

| Weapon Tier | Rarity Accent | Damage Multiplier | Reload Time | Magazine Size | Sell Value Scalar |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Common)** | Bone (`#d2dae2`) | `1.00×` | Base | Base | `1.00× baseSellCr` |
| **Tier 2 (Rare)** | Ice-Teal (`#38bdf8`) | `1.08×` | `-10%` | Base | `1.45× baseSellCr` |
| **Tier 3 (Prototype)** | Crimson (`#ff2e4c`) | `1.16×` | `-15%` | `+15%` (rounded up) | `1.90× baseSellCr` |
| **Tier 4 (Black-Tech)** | Sodium-Amber (`#ff9633`) | `1.24×` | `-20%` | `+25%` (rounded up) | `2.35× baseSellCr` |

#### Endgame Build Depth (Phases 7–7.5): UT/Exotics, ST Sets & 3-Slot Weapon Modding
* **Expanded Arsenal & UT/Exotic Gear (Phase 7):** Adds new weapons (including a **mag-fed `12G` Auto-Shotgun**, burst SMG/pistols, and raid-only **UT/Exotic** boss/vault drops with unique mechanics rather than pure stat bumps).
* **3-Slot Weapon Modding (Phase 7.5):** High-impact modular attachments on weapons:
  1. **Muzzle:** Suppressor (cuts gunshot audio & AI alert radius) / Compensator (tightens spread).
  2. **Magazine Variant:** Extended / Fast-Swap / Drum mags (plugs directly into the Phase 5.5 weapon-specific magazine system).
  3. **Core / Chip:** Smart-Link tracker, Recoil dampener, Charge capacitor.
* **RotMG-Style ST Corporate Prototype Sets (Phase 7.5):** Equipping 2, 3, or 4 matching pieces across Weapon + Neural OS + Cyberware unlocks themed set bonuses and altered visual accents (e.g., *Black-Ops Recon Set*, *Heavy Breacher Set*, *Overclock Assassin Set*).

#### 5 Cyberware Slots & Current Grid Footprints

| Cyberware Slot | Core Role | Implemented vs. Phase 7 Implants |
| :--- | :--- | :--- |
| **1. Optics** | Vision cone & out-of-FOV intel | *Wide-Angle Lens* (`1×1`, +25° FOV — **Active**); *Long-Range Optics* (+6m range), *Acoustic Visualizer*, *Vault Scanner* (**Phase 7**). |
| **2. Subdermal** | **Replaces Body Armor** (Tier 1–4 Shield) | *Subdermal Plating* (`2×2`, `+50/75/100/125` Shield — **Active**); *Reactive Mesh*, *EMP Grounding* (**Phase 7**). Mid-raid swap caps `shield` at `min(current, newMax)` and resets 5s regen delay. |
| **3. Neural (OS)** | **Active Signature Ability** | Defines playstyle without classes (see OS table below). |
| **4. Legs** | Mobility & stealth (`Shift`) | *Kerenzikov Thrusters* (`2×2`, 4m dash, 6s CD — **Active**); *Silent Servos*, *Hydraulic Tendons* (**Phase 7**). |
| **5. Arms** | Handling & melee upgrade (Passive) | *Smart-Link Grip* (`1×1`, -25% spread, -20% reload — **Active**); *Recoil Stabilizers*, *Mantis Blades* (**Phase 7**). |

#### Neural (OS) Chips (Classless Build Archetypes)

| Neural (OS) Chip | Target Phase | Active Ability | Cooldown | FOV / Tactical Role |
| :--- | :--- | :--- | :--- | :--- |
| **Stock OS** *(Starter, `1×1`)* | **Phase 1–2 Active** | **Short Pulse:** Brief 12m loot & threat ping inside FOV (2s). | 14s | Teaches active-ability usage from match one. |
| **Sandevistan OS** *(`2×1`)* | **Phase 1–2 Active** | **Reflex Overclock:** 0.25s wind-up, 2.5s burst of **+35% speed, +15% ROF, +25% reload**, afterimages. | 20s | Fast corner-peeking and aggressive flanks. |
| **Breach Cyberdeck** | **Phase 7** | **Optic Reboot:** Shrinks enemy vision cones to 30% for 2.5s and disables AI turrets for 5s. | 18s | Blind targets directly via FOV compression. |
| **Swarm-Link OS** | **Phase 7** | **Watchdog Drone:** Deploys a 360° micro-turret (14m range) for 12s. | 24s | Covers rear blind spots while looting/extracting. |
| **Ghost-Protocol OS** | **Phase 7** | **Optical Camo:** 90% invisibility for 4s (breaks on fire/damage; suppresses 30m extract warning). | 22s | Slip undetected past enemy vision cones. |
| **Oracle Recon OS** | **Phase 7** | **360° EMP Ping:** Wall-penetrating 22m pulse outlining threats/loot outside FOV for 2.5s. | 20s | High risk/reward wall-hack intel pulse. |
| **Nano-Sustain OS** | **Phase 7** | **Aegis Mist:** 5m nanite smoke blocking server LOS + client FOV polygon while regenning 20 Shield/sec for 6s. | 22s | Dynamic street concealment & reset tool. |

**Free Starter Kit:** VX-9 SMG (T1), 9mm Sidearm (T1), T1 *Subdermal Plating* (+50 Shield), *Stock OS*, (Phase 5.5+: T1 `6×5` Backpack + loaded mags + 2 spare VX-9 mags + 1 spare 9mm mag), 1× Med-Stim (`1×1`), 1× Shield Cell (`1×1`) in Backpack (`starterBound: true`, `0 Cr` sell, non-stashable).

---

## 6. Inventory, Economy, Black Market & Persistence

### Tarkov-Style Spatial Grid Backpack & Drag-Only UI
* **Grid Backpack (`6×5` default; `6×5` → `8×6` via Phase 5.5 Backpack Tiers, zero weight/movement penalties):** Used both Pre-Raid and In-Raid (`Tab` / `F`). Items use exact `gridW × gridH` footprints (`packages/shared/src/items.ts`), rotate via `R` while dragging, and stack up to `3` (`med_stim`, `shield_cell`).
* **Drag-Only Transfers & Mag Consolidation:** No `Take` / `Take All` buttons in Loot Containers and no `Pack` / `Equip` / `To Stash` buttons in Lobby or HUD. Players drag items, Magazines, Loose Ammo, and Cred-Sticks directly between Containers, Stash, Backpack, Neural Cache, and the anatomical **Body Rig** (`EquipmentDollWidget`). Dragging a compatible Mag onto another Mag transfers rounds without deleting the source mag (Phase 5.5+).
* **Drone & Proxy Death Boxes (`LOOT_CONTAINER`):** Both slain Proxies **and destroyed AI Drones** (`dronebox_*`: `120 Cr`, `1× Encrypted Data Shard`, 35% chance bonus consumable; Phase 5.5+ adds loose caliber ammo drops) drop interactive `DEATH_BOX` containers (`F` to inspect, `F`/`Esc` to close). Empty Death Boxes with no active viewer are pruned automatically.
* **Individual Item Selling & Valuables:** Every non-`starterBound` Stash item (Weapons, Cyberware, Consumables, Magazines, Valuables) supports `POST /api/stash/sell`, alongside one-click **Sell All Valuables** and (Phase 5.5+) **Top Up All Mags** in the Stash Hub.
* **1-Slot Neural Cache (Safe Pocket):** Survives death; weapons rejected server-side; 2s channel in-raid.
* **32-Slot Stash, Overflow & Black Market:** Persistent SQLite WAL server-side storage in dedicated Worker Thread (`dbWorker.ts`), `stashOverflow` gate before Deploy (`409 CONFLICT`), unlimited T1 consumables & magazines (Phase 5.5+), T1/T2 gear, and 15-minute rotating T3 stock (T4 strictly raid-only).

---

## 7. Technical Architecture, Monorepo Layout & Shared Contracts

### Stack & Netcode Architecture
* **Client:** TypeScript, Vite, **Three.js** (WebGL2, `InstancedMesh`, custom shader passes, restrained `UnrealBloomPass`), Web Audio API (`SpatialAudio`), crisp DOM/SVG HUD & Tarkov overlays.
* **Authoritative Simulation & Anti-Jiggle Prediction:** 20Hz (`50ms`) Rapier2D server with bounded FIFO `inputQueue` (cap 6, coalesced action flags, 1 popped/tick) paired with client `PredictionEngine` side-effect-free `stepBodyOnce()` replay and exponential `visualOffsetX/Z` smoothing (`Math.exp(-18 * dtSec)`).
* **Networking:** MessagePack binary over `ws` (`@msgpack/msgpack`) + REST JSON HTTP API with `Authorization: Bearer <guestJwt>`. Server tick stays under **20ms** across overlapping instances.

### Monorepo Layout
```text
neon-extract/
├── packages/
│   └── shared/                   # Single source of truth (@neon-extract/shared)
│       └── src/
│           ├── constants.ts      # Tick rate, FOV/cull, 6x5 grid, extract & physics constants
│           ├── geometry.ts       # O(1) angle norm, segment-AABB raycasts, bullet rays, FOV checks
│           ├── gridInventory.ts  # Atomic spatial grid overlap, rotation, auto-fit & stacking
│           ├── items.ts          # Weapons, Cyberware, Consumables, Valuables & loadout helpers
│           ├── mapSchema.ts      # Declarative map block/collider/spawn schema (floors/buildings in 4.5)
│           ├── protocol.ts       # WS binary packets + REST DTOs
│           └── validateMap.ts    # Startup bounds, AABB overlap & nav-grid BFS validator
├── assets/
│   └── maps/
│       └── sector09_v1.json      # Shared map loaded by Three.js client AND Rapier2D server
├── docs/
│   └── neon_extract_master_spec_v1_8.md
├── scripts/
│   └── renderMapPreview.ts       # `npm run map:preview` headless 2D blueprint + validateMap reporter
├── apps/
│   ├── client/                   # Vite + Three.js + Web Audio + DOM/SVG UI (@neon-extract/client)
│   │   ├── public/assets/        # Phase 4-6 curated GLB packs & 2D Tarkov PNG/SVG icons
│   │   ├── vite.config.ts        # Includes dev-only `/__dev/load-map` & `/__dev/save-map` middleware
│   │   └── src/
│   │       ├── audio/            # SpatialAudio (camera-bound listener, auto-disconnected nodes)
│   │       ├── editor/           # Dev-only `?editor=1` MapEditor, EditorUI, EditorPrefabs
│   │       ├── engine/           # AimIndicator, AssetLoader, CameraController, EntityRenderer,
│   │       │                     # MapRenderer, ProceduralTextures, Shaders, VfxManager, VisibilitySystem
│   │       ├── net/              # ApiClient, NetClient (MessagePack + latching), PredictionEngine
│   │       └── ui/               # EquipmentDollWidget, GridBackpackWidget, HUD, RaidModals, LobbyUI
│   └── server/                   # Node.js authoritative simulation & DB (@neon-extract/server)
│       └── src/
│           ├── __tests__/        # integration.test.ts, phase2.test.ts, robustness.test.ts
│           ├── api/              # AuthToken.ts
│           ├── db/               # Worker-isolated SQLite WAL worker (dbWorker.ts, DbWorkerClient.ts)
│           ├── net/              # GameServer.ts (HTTP REST + WS room router + ticket/body guards)
│           └── sim/              # SimulationWorld, InstanceManager, PlayerTickSystem, ExtractionSystem,
│                                 # CombatSystem, LootSystem, SnapshotBuilder, SimTypes, AIDrone, NavGrid, RewindHistory
└── package.json                  # npm workspaces
```

### Core Simulation Constants (`packages/shared/src/constants.ts`)

```typescript
export const SIM_TICK_HZ = 20;
export const SIM_TICK_MS = 1000 / SIM_TICK_HZ; // 50ms
export const CLIENT_INTERP_BUFFER_MS = 100;
export const MAX_HITSCAN_REWIND_MS = 150;
export const PING_INTERVAL_MS = 2000;

export const SECTOR_CYCLE_SEC = 900; // 15 minutes
export const VAULT_RESTOCK_AT_SEC = 450; // 7:30 midpoint restock
export const LATE_JOIN_LOCK_SEC = 120; // Final 2 minutes route to fresh instance
export const TARGET_ACTIVE_THREATS = 16; // Scales per-district (Phase 7 full sector targets 24-32 across 400m x 400m with sleep culling)

export const DEFAULT_FOV_DEG = 115;
export const DEFAULT_FOV_RANGE_M = 30;
export const SERVER_CULL_FOV_DEG = 155;
export const SERVER_CULL_RANGE_M = 36;
export const SERVER_PROXIMITY_BUBBLE_M = 8;

export const FALLOFF_MAX_MULTIPLIER = 1.5; // Linear drop from 1.0x -> 1.5x Eff. Range
export const FALLOFF_MIN_DAMAGE_RATIO = 0.5; // 50% damage at 1.5x Eff. Range; 0 beyond

export const EXTRACT_DURATION_SEC = 15;
export const EXTRACT_OFF_PAD_DECAY_PER_SEC = 2;
export const EXTRACT_PROXIMITY_WARN_M = 30;
export const COMBAT_LOG_LINGER_SEC = 10;
export const SPAWN_PROTECT_SEC = 3;
export const NEURAL_CACHE_CHANNEL_SEC = 2;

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
* **REST Endpoints:** `POST /api/auth/guest`, `GET /api/profile`, `POST /api/stash/equip`, `POST /api/stash/unequip` (supports `toBackpack`), `POST /api/stash/move-to-backpack` (supports `gridX/gridY/rotated`), `POST /api/stash/move-backpack-item`, `POST /api/stash/move-to-stash` (supports `instanceId?`), `POST /api/stash/sell`, `POST /api/stash/sell-valuables`, `POST /api/stash/resolve-overflow`, `GET /api/market`, `POST /api/market/buy`, `POST /api/deploy`.
* **WS Packets:** `JOIN`, `JOIN_ACK`, `PING`/`PONG`, `INPUT` (`seq`, `renderedSnapshotTick`, `moveX/Z`, `aimYaw`, `firing`, `reloading`, `useOS`, `useLegs`, `cancelChannel`, `activeWeaponSlot`), `ACTION` (including `MOVE_GRID_ITEM`), `SNAPSHOT`, `INVENTORY_SYNC`, `CONTAINER_SYNC`, `RAID_EVENT`.

---

## 8. Granular Phased Implementation Roadmap (v1.8)

> **Phase Exit Gate & Git Checkpoint Rule:** Every phase from Phase 3 onward MUST pass `npm run build`, `npm test`, **and** live browser visual inspection before merging/committing a clean Git checkpoint on `main`. Never bundle major art overhauls and new gameplay mechanics into the same phase.

### Phase 1: Playable Vertical Slice — `[COMPLETED & VERIFIED]`
* `100m × 100m` `sector09_v1.json`, Rapier2D 20Hz authoritative combat + rewind, `Q`/`E` & Middle-Mouse camera, CPU 2D FOV polygon (`115° / 30m`), `y = 0.9` unified aim/tracer plane, FIFO `inputQueue` + jiggle-free prediction.

### Phase 2: Extraction Loop, Tarkov `6×5` Grid & Worker SQLite — `[COMPLETED & VERIFIED]`
* `6×5` Spatial Grid Backpack, 7-slot anatomical Body Rig (`EquipmentDollWidget`), drag-only looting & equipping, Drone & Proxy Death Boxes (`F`/`Esc`), individual item selling, 1-slot Neural Cache, Worker-isolated SQLite WAL Stash/Overflow/Market, Blackout Surge & restock cycle.

### Phase 3: Art Bible, Lo-Fi Rendering & Lighting Overhaul — `[COMPLETED & VERIFIED]`
* Noir Heavy Metal Lo-Fi (`90/10` palette, calibrated PBR albedos, `0.65×` `NearestFilter` composer, `NoirGradeShader`, restrained `UnrealBloomPass`, `2048×2048` texel-snapped shadows, procedural `NearestFilter` albedo/bump/roughness maps, dry dust wisps/motes, strict true-occlusion matte ghost fade, `AssetLoader`).

### Pre-Phase 4 Hardening & Modular Refactoring — `[COMPLETED & VERIFIED]`
* Decomposed `SimulationWorld.ts` (`SimTypes`, `LootSystem`, `CombatSystem`, `SnapshotBuilder`, `PlayerTickSystem`, `ExtractionSystem`) and `HUD.ts` (`RaidModals`).
* Fixed GPU geometry/material leaks (`EntityRenderer`, `VfxManager`, `MapRenderer`), Web Audio node leaks (`SpatialAudio`), Rapier WASM disposal (`SimulationWorld.dispose`, `InstanceManager`, `Prediction.dispose`), `VisibilitySystem` dirty-checking/scratch buffers, `HUD` DOM dirty-checking & pooled threat pips, `NavGrid` version-stamped typed-array A\*, `RewindHistory` ring buffer, O(1) `normalizeAngle`, atomic `insertIntoGridBackpack`, HTTP/WS payload & JSON/MsgPack validation, deploy ticket reuse/refund, and added `robustness.test.ts`.

---

### Phase 4A: Built-In Visual Map Editor (`?editor=1`), Visual Agent QA & 8-Dir OBB / District Schema — `[NEXT STAGE]`
**Goal:** Eliminate blind raw-JSON map editing by giving both the developer and AI agents fast visual authoring, live Three.js inspection, instant validation, and 8-direction OBB + District schemas before building the `400m × 400m` city.
* **1. Schema & Math Upgrades (`mapSchema.ts`, `geometry.ts`, `validateMap.ts`, `NavGrid.ts`, `SimulationWorld.ts`, `Prediction.ts`, `VisibilitySystem.ts`):**
  * Unlock **8 octant directions (`k * π/4`)** for `LOW_COVER` and `MID_COVER` while keeping `FULL_WALL` strictly axis-aligned (`0 | π/2`): implement 2D `rayIntersectOBB`, spatial-grid conservative-AABB broadphase → OBB narrowphase, Rapier2D `setRotation(-block.rotationY)` on fixed cover bodies, point-in-OBB `NavGrid` rasterization, and rotated `MID_COVER` segments + `~45m` spatial filtering in `VisibilitySystem.ts`.
  * Add **`districts?: MapDistrict[]`** (`id`, `name`, `dangerTier: 1 | 2 | 3 | 4`, `bounds`, `lootTierWeights`) and **`reservedMegaBuildings?: ReservedBuildingPad[]`** (`buildingId`, `districtId`, `x`, `z`, `width`, `depth`, `entrySides`) to `MapDefinition`, with server/HUD district tracking and single-BFS-per-airlock startup validation + A\* node cap for `400m × 400m`.
* **2. Built-In Visual Map Editor (`?editor=1`, `apps/client/src/editor/`, `vite.config.ts`):**
  * Standalone dev-only Vite middleware (`GET /__dev/load-map` and `POST /__dev/save-map` writing cleanly to `assets/maps/sector09_v1.json`) — avoids `/api` proxy collisions and works without the Node game server running.
  * **Dual View & Fast Free-Cam:** Smooth 3D Free-Cam (`WASD` + `Shift` fast fly + Scroll zoom + `Q`/`E` rotate + `V` Full-Bright/Noir toggle) + `Tab` toggle to a crisp **2D Top-Down Blueprint View** showing districts, rotated cover footprints, reserved pads, zones, and live `validateMap` markers.
  * **Direct Manipulation & Tooling:** Click/drag move with `1m` / `0.5m` grid snap, resize handles, `R` rotate (`45°` cover/vehicles, `90°` walls), `Ctrl+D` duplicate, `Del` delete, `Ctrl+Z` / `Ctrl+Y` undo/redo, asset & compound Prefab stamp palette (*L-Block*, *45° Evacuation Pileup*, *Extraction Checkpoint*, *Sealed Phase 4.5 Lab/Arcology Pad*), District & Reserved Pad rectangle painters, live `Validate`, `Save JSON`, and `Playtest Here` drop-in.
* **3. Visual QA Hooks for Agents (`scripts/renderMapPreview.ts`, `window.__editor`):**
  * Expose `window.__editor.lookAt(x, z, yaw, zoom)` in `?editor=1` for rapid automated 3D camera inspection across districts.
  * Add `npm run map:preview` headless Node script generating a crisp labeled top-down blueprint file (`.svg` / `.png`) + `validateMap` report so AI agents can visually verify layouts via `read_file`.
* **Exit Gate:** `npm run build`, `npm test` (including OBB & `dangerTier` tests), `npm run map:preview`, and live interactive editing/saving in `http://localhost:5173/?editor=1` verified cleanly; commit Git checkpoint.

### Phase 4B: `400m × 400m` 5-District Sector 09, Ground Silhouettes, Post-Cascade Storytelling & Horizon — `[NEXT AFTER 4A]`
**Goal:** Using the Phase 4A Visual Map Editor & `map:preview` pipeline, craft the grounded `400m × 400m` Sector 09 map with 5 asymmetric risk/reward districts, non-rectangular ground-floor silhouettes, Post-Rogue AI Cascade storytelling, overhead urban connective tissue, and looming Megacity Horizon.
* **1. `400m × 400m` Asymmetric 5-District Layout & Rotation Pools (`sector09_v1.json`):**
  * Break symmetry into **5 distinct districts**: **(1) Quarantine Ring / Outer Highway (`dangerTier: 1`)** with perimeter airlocks; **(2) SW Freight Rail Yard (`dangerTier: 2`)** with angled cargo mazes & Extraction Pad; **(3) NE Helipad Corporate Plaza (`dangerTier: 2`)** with stepped terraces & Extraction Pad; **(4) NW & SE R&D Annexes (`dangerTier: 3`)** housing vaults & reserved `32m × 24m` 2-story lab pads; **(5) Central Dead-Grid Arcology Core (`dangerTier: 4`)** housing high-tier loot, converged power trunks, & a reserved `40m × 40m` 3-story Arcology centerpiece pad. Include **4 Extraction Pads** across quadrants (2 active per rotation) and district-weighted AI/loot spawns.
* **2. Non-Rectangular Ground-Floor Architecture & Reserved Phase 4.5 Pads (`MapRenderer.ts`):**
  * Eliminate flush flat-box ground floors: recess ground-floor walls (`0.5–0.8m`) inside corner concrete columns, roller-shutter blast doors, loading docks, and conduit cabinets; extend `octa_bunker` and `cooling_silo` non-rectangular geometry all the way to `y = 0` with angled buttress legs; use asymmetric `L`/`U`/`T` multi-wing `MergedBuildingEntry` assemblies. Render `reservedMegaBuildings` as clearly articulated sealed quarantine shells with marked ground-floor entry gates ready to become enterable interiors in Phase 4.5.
* **3. Post-Rogue AI Cascade Storytelling & Urban Connective Tissue:**
  * Replace tidy props with `45°` crashed evacuation vehicle pileups + skid/scorch decals, thick black ground power cable bundles converging toward the central Arcology core, `~25%` dead streetlamps + sparse flickering `#ff9633` emergency lamps, weathered `QUARANTINE // CASCADE BREACH` stencils, and busted rack debris (`DECOR_ONLY`).
  * Add **overhead pipe bridges, skywalk trusses, sagging overhead cables, and a severed elevated monorail viaduct** casting long directional shadows across asphalt avenues vs. narrow service alleys (cleanly participating in whole-building ghost fade when occluding the player).
* **4. Distant Megacity Horizon Skyline (`MapRenderer.ts`, `Shaders.ts`):**
  * Surround `[-200, +200]` (`220m–340m` radius) with an `InstancedMesh` ring of `40–60` towering brutalist silhouette megastructures (`45m–120m` tall) + subtle `#ff2e4c` aviation warning beacons using `fog: false` custom distance-haze so the skyline looms atmospherically behind gameplay fog.
* **Exit Gate:** `validateMap` passes (`< 2s` startup), `npm run build` + `npm test` pass (`< 5ms` server tick even on `400m × 400m`), `60+ FPS`, visual review across all 5 districts + `map:preview` blueprint check, merge to `main` & commit Git checkpoint.

### Phase 4.5: Multi-Level Enterable Mega-Buildings (`floor: 0, 1, 2`)
**Goal:** Populate the reserved `reservedMegaBuildings` pads in `400m × 400m` Sector 09 (R&D Annexes & Central Arcology Core) with *Project Zomboid*-style multi-level enterable interiors.
* **Schema & Validator (`mapSchema.ts`, `validateMap.ts`):** Add `floor` index, `buildingId`, `BuildingVolume` (`interiorBounds`, `floors`), and `STAIR_LINK` transition portals plugging directly into the Phase 4 `reservedMegaBuildings` coordinates and `entrySides`.
* **Editor Multi-Floor Upgrade (`?editor=1`):** Add a `Floor [0 | 1 | 2]` layer toggle and `STAIR_LINK` placement tool to the built-in Map Editor so upper stories, interior rooms, and stairwells are authored visually.
* **Stacked 2D Server Physics & Netcode:** Per-floor `Rapier2D` worlds, `NavGrid` instances, and floor-scoped `SnapshotBuilder` visibility culling (with muffled cross-floor spatial audio cues and smooth `AIM_PLANE_Y = floor * 4.0 + 0.9` transitions).
* **Client Multi-Level Rendering & Zomboid Cutaway:** Smooth camera elevation lerp across floors, per-floor `VisibilitySystem` polygon, automatic roof & upper-floor hiding (`floor > playerFloor`) when inside a building, front-wall ghost/cutaway fade on active floor, distinct interior floor tiles, and localized interior lighting.
* **Map Integration:** Replace the sealed Phase 4 `reservedMegaBuildings` shells seamlessly with 2- and 3-story enterable R&D Labs & the Central Dead-Grid Arcology without altering any Phase 4 outdoor streets.
* **Exit Gate:** Verified multi-floor stairwell traversal, Zomboid roof/wall cutaway, interior lighting, server tests + `60+ FPS` + Git checkpoint.

### Phase 5: Character, Enemy & Weapon Silhouettes + Combat Juice
**Goal:** Make Proxies, weapons, drones, and gunfights feel weighty, kinetic, and readable from 55° top-down.
* **Articulated Proxy & Weapon Rigs:** Armored-Core-inspired silhouette (matte charcoal rig, bone-steel left shoulder pauldron `#d2dae2`, crimson optic slit `#ff2e4c`, distinct visible primary/secondary weapon models held in hands), procedural stride lean & recoil kickback.
* **Security Drone Overhaul:** Utilitarian gunmetal rotor/thruster chassis with single piercing crimson sensor eye and hover banking.
* **Combat VFX & Audio Polish:** Directional muzzle flash point-light + dry gunsmoke puff, spinning brass shell casings on concrete, material-aware hit sparks (`#ff9633` cover/concrete vs. `#38bdf8` Subdermal shield crack), brief enemy hit-flash frame, and punchy layered Web Audio gunfire/impact/reload cues.
* **Exit Gate:** Side-by-side combat clip & FPS check verified; commit Git checkpoint.

### Phase 5.5: Weapon-Specific Magazines, Loose-Ammo Auto-Fill & Tiered Backpacks
**Goal:** Replace infinite reserve ammo with tactical magazine & ammo scavenging without menu tedium, and introduce tiered backpack capacities.
* **Weapon-Specific Magazines & Effect Schema:** Physical `1×1` / `1×2` magazines (`VX-9 Mag`, `Kestrel Mag`, `12G Shell Caddy`, `Helios Cell Mag`, `9mm Sidearm Mag`) storing `{ ammo, maxAmmo, ammoType }`, swap-in-place reload (`R`) into fullest compatible spare mag, and `STANDARD` ammo baseline (with schema hooks for Phase 7 `AP`/`EXPLOSIVE`/`EMP`).
* **Loose Enemy Ammo Auto-Fill & Mag-to-Mag Drag Refill:** Enemies/containers drop non-grid loose caliber ammo (`9mm`, `5.56mm`, `12G`, `Rail Cell`) that instantly auto-loads into compatible mags matching `ammoType` (or empty `0/maxAmmo` mags), filling **spare backpack mags first → gun's loaded mag**; dragging a compatible Mag onto another Mag transfers rounds while leaving the source mag intact.
* **8th Body Rig Slot (`backpack`):** Tiered Backpacks (`T1 6×5` → `T2 7×5` → `T3 7×6` → `T4 8×6`), lootable/droppable on death, plus Black Market magazine stock and Stash Hub **"Top Up All Mags"** button.
* **Exit Gate:** Full unit + integration tests for mag swap-in-place, loose-ammo auto-fill, mag-to-mag drag refill, and backpack tier resizing; commit Git checkpoint.

### Phase 6: Diegetic Noir-Tactical UI & 2D Tarkov Item Artwork
**Goal:** Elevate the Lobby, 8-slot Body Rig, dynamic Backpack grid, and In-Raid HUD to match the hardware-tactical world aesthetic.
* **Noir Mechanical HUD & Menus:** Crisp `1px` bone/slate frames, restrained `#ff2e4c` / `#ff9633` / `#38bdf8` signal accents, monospace typography, clean animated health/shield/channel/extract gauges, and clear magazine fill + `ammoType` readouts.
* **2D Tarkov Item Icon Suite:** Curate/generate crisp transparent PNG/SVG artwork for every weapon, magazine, loose ammo drop, cyberware implant, tiered backpack, consumable, and valuable shard sized accurately for its cell footprint, with rarity accent tags and drag-ghost visuals.
* **Exit Gate:** Full stash -> body rig -> backpack -> mag/ammo -> container -> extract flow verified visually; commit Git checkpoint.

### Phase 7: Complete Cyberware / AI Matrix, Expanded Guns & Special Ammo Effects
**Goal:** Expand gameplay depth onto the proven Phase 3–6 visual, `400m × 400m` district, and multi-level foundation.
* **Complete AI Factions & Cross-Floor Pathing:** Add **Automated Turrets**, **Street Gang Raiders**, and **Rogue Cyborgs** with distinct curated low-poly silhouettes, district-weighted danger tiers, cross-floor `STAIR_LINK` AI pathfinding, and distance sleep-culling beyond `65m` (`24–32` active threats across `400m × 400m`).
* **Complete Cyberware & OS Matrix:** Implement the remaining **5 Neural (OS) Chips** (`Breach Cyberdeck`, `Swarm-Link OS`, `Ghost-Protocol OS`, `Oracle Recon OS`, `Nano-Sustain OS` *Aegis Mist* with dynamic circle-tangent LOS occlusion on server + client) and remaining **Optics/Subdermal/Legs/Arms** implants (including *Mantis Blades* lunge and *Long-Range Optics*).
* **Expanded Arsenal & Special Ammo Effects:** Add new weapons (including a **mag-fed `12G` Auto-Shotgun** and raid-only **UT/Exotic** boss/vault drops) plus effect-based ammo (`AP` shield/armor piercing, `EXPLOSIVE` AoE splash, `EMP` shield/turret disruption).
* **Exit Gate:** Full Phase 7 integration test suite + `< 10MB` gzipped payload budget check + live raid walkthrough; commit Git checkpoint.

### Phase 7.5: 3-Slot Weapon Modding & RotMG-Style ST Prototype Sets
**Goal:** Add endgame buildcraft and chase sets beyond Tier 1–4 weapon scaling.
* **3-Slot Weapon Modding:** Muzzle (Suppressor / Compensator), Magazine Variant (Extended / Fast-Swap / Drum), and Core Chip (Smart-Link / Recoil Dampener / Capacitor).
* **ST Corporate Prototype Sets:** Multi-piece Weapon + Neural OS + Cyberware sets unlocking themed 2/3/4-piece gameplay passives and subtle visual accents.
* **Exit Gate:** Modding & set-bonus server/client tests verified in-raid; commit Git checkpoint.

### Phase 8: Accounts, Economy & Scale *(Post-MVP)*
* Optional OAuth / Email account binding to existing Guest UUIDs.
* Global leaderboards, seasonal sector wipes, player-driven Black Market auction house, and multi-region server instances.
