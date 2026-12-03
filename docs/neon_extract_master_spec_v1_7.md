# Master Game Design & Technical Specification: NEON EXTRACT (Locked v1.7 — Noir Heavy Metal Lo-Fi & Phases 3–8)

**Genre:** 3D Top-Down Cyberpunk Extraction Shooter (`.io` Accessibility)  
**Mode:** Solo-Only PvPvE (v1.0 — no squads, parties, or friendly-fire logic)  
**Platform:** Desktop Web Browser  
**Tech Stack:** Three.js (TypeScript / Vite), Rapier2D (2D Authoritative Physics + 3D Visuals), Web Audio API, Authoritative Node.js Server (`ws` + MessagePack) + Worker-Isolated SQLite (WAL)  
**Intended Use:** Master Specification & Technical Contract for Solo Developer + Antigravity AI Coding Agents  

---

### Revision Summary (v1.6 → v1.7 Art Bible & Roadmap Split)
This revision preserves every verified Phase 1–2 mechanic, netcode guarantee, and contract from `v1.6` while fixing two major root causes behind generic visual polish:
1. **Locked Art Bible — "Noir Heavy Metal Lo-Fi" (90/10 Dry Monochrome):** Locks a cohesive **D + C** fusion (*Armored Core VI* brutalist architecture & heavy rigs + *Ghost in the Shell / Sin City* monochrome restraint + *Signalis* crisp lo-fi pixel-texel 3D rendering), **with explicit bans on dot/checkerboard overlays, rain/puddles, smooth plastic boxes, and cyan/magenta neon spam**.
2. **Granular Phases 3–8 Execution Plan:** Breaks the overly broad monolithic Phase 3 into five tightly-scoped, visually-gated milestones (**Phase 3: Art Bible, Lo-Fi Rendering & Lighting** -> **Phase 4: Hybrid Environment Kit** -> **Phase 5: Character/Enemy/Weapon Silhouettes & Combat Juice** -> **Phase 6: Diegetic UI & 2D Tarkov Icons** -> **Phase 7: Full `160m × 160m` Sector 09 & Complete Build Matrix**, followed by **Phase 8: Accounts & Scale**), each gated by visual review and a clean Git checkpoint.

*(Prior Post-Phase 2 mechanics locked in v1.6 and retained in full: `115° / 30m` client FOV, `155° / 36m` server culling, `AIM_PLANE_Y = 0.9` unified cursor/tracer plane, FIFO server `inputQueue` + smooth `PredictionEngine`, `6×5` Tarkov grid backpack with zero weight penalty, 7-slot anatomical Body Rig, drag-only looting/equipping, individual item selling, and `DEATH_BOX` drops from destroyed AI Drones.)*

---

## 1. Executive Summary & Core Pillars

*NEON EXTRACT* merges the zero-friction, instant-play loop of `.io` browser games with the tactical tension of an extraction shooter. Players drop solo into a quarantined dry brutalist cyberpunk sector, scavenge prototype cyberware and data shards, and fight AI patrols and rival players to extract before the zone resets.

1. **Zero-Friction `.io` Entry:** Open URL -> click **DEPLOY** -> drop into the live map in under 3 seconds with a free Starter Kit. No mandatory accounts, no matchmaking queues, solo-only for v1.0.
2. **Tactical Vision & Camera Mastery:** Combines *Project Zomboid*'s cursor-driven Field of View (FOV) cone (`115° / 30m`) with *Realm of the Mad God*'s `Q`/`E` 3D camera rotation (plus optional Middle-Mouse drag). Static geometry stays visible in shadow; threats outside your vision cone are hidden.
3. **Classless Cyberpunk Builds:** No separate body armor and no rigid character classes. Players visually drag and drop gear onto a 7-slot anatomical **Body Rig** combining **2 Weapons** and **5 Cyberware Slots**—with their **Neural (OS)** chip defining their active signature ability.
4. **High-Mobility PvPvE Combat:** Longer Time-to-Kill (2.5–5s) driven by Subdermal Shields, high mobility, and OS abilities, rewarding corner-peeking, spatial audio awareness, and positioning over twitch-only reflexes.

---

## 2. Setting, Lore & Art Bible: "Noir Heavy Metal Lo-Fi" (Locked v1.7)

### Story Background: The Dead-Grid (Sector 09)
Ten years ago, a rogue AI cascade fried the central server arcology of **Sector 09**, a dense megacity commercial ward. Rather than rebuild, the Megacorps walled off the district and left its automated security grid running on backup fusion reactors under dry industrial haze. Inside sit untouched R&D vaults, prototype cyberware, and encrypted data shards worth a fortune on the black market.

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
Agents executing Phases 3–7 **must obey all of the following visual rules**:
1. **Lo-Fi Pixel-Texel Rendering (YES), Dot / Checkerboard Filters (NO):**
   * Use crisp `THREE.NearestFilter` (no blurry trilinear mush, `generateMipmaps = false` where texel crispness is desired) on procedural or painted environment/entity textures, plus an optional crisp lo-fi 3D WebGL render target (`0.55×–0.70×` viewport resolution upscaled with `NearestFilter`) while keeping all DOM/SVG HUD text razor-sharp at native `devicePixelRatio`.
   * **DO NOT apply full-screen Bayer dot matrices, halftone dot patterns, or dotted checkerboard overlays over FOV shadows or camera views.** FOV shadow regions and transitions must render as clean, solid, deep noir slate darkness (`#0c0f14` / `#131820`) so vision reads effortlessly without visual static.
2. **Dry Quarantined Atmosphere (NO Rain / NO Wet Puddles):**
   * Sector 09 is **dry industrial concrete under smog and dust**, **not rainy**. Do **not** add falling rain streak particles, puddle reflections, or water ripple shaders. Use dry concrete grain + `NearestFilter` bump/roughness maps, dark recessed expansion seams, linear `THREE.Fog(0x141a22, 34, 90)` (keeping the 25m camera-to-player view crisp while fading distant edges), `2048×2048` texel-snapped `PCFSoftShadowMap` directional shadows (`±28m`), `NoirGradeShader` cold-gunmetal split-tone/vignette grading, and subtle drifting dry ash motes + low-hugging dust wisps.
3. **Zero Cyan/Magenta Neon Bloom Spam:**
   * Keep `UnrealBloomPass` strictly restrained (`threshold >= 0.88`, `strength <= 0.35`, `radius <= 0.25`) so **only** muzzle flashes, thin lasers, and small amber/crimson optics glow slightly. Walls, floor grids, and cover must never neon-bloom.
4. **No Untextured Smooth Plastic Primitives:**
   * Buildings and props must never ship as bare single-color Three.js `BoxGeometry` cubes. Use modular architectural detail (parapets, buttresses, roof HVAC units, pipe conduits, surface panel seams/grime textures) via curated low-poly `.glb` packs (`GLTFLoader` + `MeshoptDecoder`/`DRACOLoader`) instanced through `InstancedMesh`, keeping gzipped initial client payload **under 10MB** and maintaining **60+ FPS**.
5. **Locked Cover Height Classes (v1.7):**
   * **Full Wall (`height >= 3.0m`):** Blocks movement, hitscan/projectiles, and FOV sightlines.
   * **Low Cover (`height 1.4m–1.6m`):** Armored steel/concrete barriers, server racks, and cargo crates. Blocks movement and bullets from **both sides** (no shooting over cover in v1.0; forces side-peeking), but **does not** block FOV sightlines. Client renders a crisp `#ff2e4c` laser sightline + red `×` obstruction indicator whenever blocked by `LOW_COVER` or `FULL_WALL`.

---

## 3. Session Structure, Core Loop & Anti-Cheese Rules

### Persistent Drop-In / Drop-Out Server (Solo-Only v1.0)
Designed to thrive even with low initial concurrent players (CCU), avoiding dead matchmaking lobbies:

* **Instant Spawning:** Clicking **DEPLOY** drops the player immediately through a safe one-way perimeter airlock hatch.
* **Dynamic PvPvE Population (Locked v1.7):**
  * **Phases 1–6 (`100m × 100m` Sector 09 v1):** Targets a calm, tactical drone density of `max(2, 4 - max(0, humans - 1))` **Corp Security Drones** patrolling walkable lanes so solo players can fight, loot Death Boxes, and extract reliably.
  * **Phase 7 Target (`160m × 160m` Full Sector 09):** Scales up to **`TARGET_ACTIVE_THREATS = 16`** across all 4 AI factions (**Corp Security Drones**, **Automated Turrets**, **Street Gang Raiders**, **Rogue Cyborgs**), dynamically scaling AI down as more human Proxies join.
* **Rotating Extraction Pads:** Extraction zones activate on a rotating schedule (2 active pads in Phase 7 full sector; configured in `sector09_v1.json`). Triggering extraction initiates a loud, visible **15-second beacon** broadcast to all clients (even outside FOV), drawing nearby AI and rival players to contest the pad.
  * Extraction pads include chest-high cover, must have `FULL_WALL` sightline breaks from **at least 3 directions**, and grant the extracting player a passive **30m proximity warning** (`EXTRACT_PROXIMITY_WARN_M = 30`, matching `DEFAULT_FOV_RANGE_M`). **Camo Rule:** Players under active *Ghost-Protocol OS* invisibility do **not** trigger the 30m proximity warning until camo expires or breaks.
  * **Per-Player Progress & Off-Pad Decay:** Extraction progress is **strictly per-player** (killing an extracting rival never transfers their progress). Stepping off an active pad decays that player's progress smoothly at **`-2s` per second** instead of resetting immediately to 0%. The loud 15-second beacon stays active as long as any Proxy on or near the pad has `> 0` progress.
  * **Contested Pad Rule:** If **2 or more hostile Proxies** stand on the same active pad simultaneously, extraction progress **pauses (contested)** for all players on the pad without decaying until only 1 Proxy remains.
* **15-Minute Blackout Surge & Mid-Cycle Restock:** A server-wide EM storm resets the sector every **15 minutes (`900s`)** so `.io` sessions stay brisk and high-stakes. At the **7:30 midpoint (`450s` remaining)**, sealed **R&D Vault crates restock** with an audible sector-wide alert.
  * **Locked Late-Join Rule:** New deploys are locked during the final **2 minutes (`120s`)** of a sector cycle; incoming players route automatically to a fresh Sector 09 instance.

### Anti-Cheese & Fair-Play Rules
* **One-Way Airlocks & Spawn Protection:** Perimeter airlocks are **one-way drop-in hatches**. Dropping in grants **3 seconds of spawn invulnerability** (breaks immediately on firing). Automated anti-camp checks target players who did not just spawn (`AIRLOCK_SPAWN_GRACE_SEC = 10`) and linger within `12m` of an airlock for `> 4s`.
* **Combat Logging:** If a player disconnects or closes their tab mid-raid, their Proxy remains in-world for **10 seconds** before despawning. If killed during that window, their gear drops into a Death Box normally.
* **Starter Kit Anti-Farming:** Free Starter Kit items carry `starterBound: true` (**0 Cr sell value**, cannot be moved into the 32-slot Stash), and new Guest profiles start with **0 Cr**.
* **Single-Session Lock:** Enforces **1 active WebSocket/raid session per Guest UUID** and wraps all Stash, Black Market, and Extract SQLite mutations in atomic transactions inside the DB Worker Thread.

### Core Loop
1. **Prep & Deploy:** Visually drag weapons and cyberware onto your 7-slot anatomical **Body Rig**, drag consumables or backup gear from Stash into your **`6×5` Tarkov-style Backpack grid** (`R` while dragging rotates), sell unwanted loot individually or via **Sell All Valuables**, and click **DEPLOY** (auto-equips the Free Starter Kit if loadout is empty).
2. **Scavenge & Rotate:** Move through dry brutalist sector lanes rotating the camera (`Q`/`E` or Middle-Mouse drag) to peek corners. Open R&D Vaults, Proxy Death Boxes, and **destroyed AI Drone Death Boxes** (`F` to inspect, `F`/`Esc` to close) and **drag** items & Cred-Sticks into your `6×5` Backpack grid.
3. **Engage (PvPvE):** Fight AI guarding high-tier R&D vaults or ambush rival Proxies using OS abilities and cover.
4. **Extract:** Hold an active extraction pad uncontested for 15 seconds to bank all loot to your server-side Stash (or overflow buffer). Death drops all equipped gear, backpack items, and unbanked Credits into a single **Death Box** (except the 1-slot Neural Cache).

---

## 4. Signature Mechanics: 3D Camera, FOV, Occlusion & Firing Plane

### Locked Dimensionality & Unified Firing Plane (`AIM_PLANE_Y = 0.9`)
* **2D Gameplay Physics (`Rapier2D` XZ Plane):** All movement, cover colliders, hitboxes, and bullet raycasts run deterministically on the flat XZ physics plane. Three.js renders full 3D brutalist buildings, pipe bridges, and cover volumes above ground.
* **Unified Chest/Weapon Aim & VFX Plane (`y = 0.9`):** Client cursor raycasting (`CameraController.screenToAimPlane`), the Proxy's rendered weapon barrel, `AimIndicator` (`clearLine`, `blockedLine`, `cursorRing`, `obstructX`), and `VfxManager` tracers and hit bursts are **all placed on `y = AIM_PLANE_Y` (`0.9`)**. Cursor coordinates re-project after `camCtrl.update()` each frame to eliminate camera-pitch parallax.

### Systems Specification

| System | Design Specification | Locked Technical Implementation (v1.7) |
| :--- | :--- | :--- |
| **3D Camera (`Q`/`E` + Mouse Drag)** | Angled top-down 3D perspective (~55.7° pitch; height `20.5m`, dist `14.0m`). `Q`/`E` or **Middle-Mouse drag** rotates yaw around the player. `WASD` movement is always camera-relative. | Follow camera anchored to `(x, 0, z)` + `0.14×` cursor look-ahead clamped to `1.8m`, damped spring follow (`1 - exp(-12 * dt)`). Cursor raycasts onto `aimPlane` (`Plane(Y, -0.9)`). |
| **Whole-Building Matte Ghost Fade & Silhouette** | Tall buildings between camera and player never block gameplay, keeping nearby side walls clean and calm without awkward box slicing. | Strict `cameraPos -> playerPos` true-occlusion in `MapRenderer.updateCutaway` (`0.6m` lateral pad + `0.35m` hysteresis, `tmin < 0.95`, `0.25s` hold timer, **no** cursor look-point trigger). Non-occluding buildings stay 100% opaque `FrontSide` `InstancedMesh`; actively occluding buildings/perimeter walls seamlessly swap to dedicated matte ghost meshes (`opacity 1.0 → 0.18`, `depthWrite: false`, `renderOrder: 5`), paired with a bone-steel (`#d2dae2`, `renderOrder: 10`) occluded Proxy silhouette. |
| **Aim Indicator (`AimIndicator.ts`)** | Crisp crimson laser sightline from muzzle to cursor with red `×` obstruction marker when blocked by cover. | `clearLine`, `blockedLine`, `obstructX`, and `VfxManager` tracers use flat horizontal `PlaneGeometry` ribbon quads on `y = 0.9` with `frustumCulled = false` so lines stay unbroken under `LOFI_RENDER_SCALE = 0.65` `NearestFilter` upscaling; `#ff2e4c` crimson laser + `#d2dae2` clear cursor ring (`#ff2e4c` when obstructed). Second cover cast aligns strictly along `(dx, dz)` at `y = 0.9`; `blockedLine`, `obstructX`, and `cursorRing` use `depthTest: false` (`renderOrder` 19/20). |
| **Client Cursor FOV Cone** | Character faces cursor yaw. Default vision cone: **`115°` arc, `30m` range** (`Optics` expands). | Static world geometry stays visible in **clean, readable cool dark-slate shadow** (`#141a22` `uShadowTint`, `fovDimFactor 0.34–0.38` — **no dot/checkerboard overlays**) outside cone. Exact CPU 2D visibility polygon (`VisibilitySystem.ts`, `384×384` mask, `blur(1.5px)`) rasterized into an offscreen texture sampled in world space (`worldPos.xz`). Dynamic entities toggle visibility via `isPointInVisualFov` with **`0.14s` exit hysteresis**. |
| **Server Visibility Culling** | Prevents map-wide wallhacks without corner pop-in or wall-edge blinking. | **Padded Volume + Footprint LOS:** Broadcasts entities inside **`155°` arc, `36m` range** (+ Optics bonus) plus **`8m` 360° proximity bubble**, checked via multi-point `NavLOSGrid.hasEntityLOS` and `Aegis Mist` smoke segments. |
| **Spatial Audio** | Players hear footsteps, reloads, gunfire, and drones directionally outside their FOV. | Web Audio API / Three.js `AudioListener` bound to player position & `cameraYaw` (`SpatialAudio.updateListener`) so L/R panning matches current camera view. |
| **Out-of-FOV Intel** | Disabled by default. Visual cues outside cone require **Optics** or **Neural (OS)** implants. | Server emits `SoundEventPacket` pulses `(x, z, soundType)` and implant-gated `IntelPingPacket` entries (`ORACLE_OUTLINE`, `ACOUSTIC_RIPPLE`, `VAULT_HIGHLIGHT`). |

### Locked Controls & Keybinds

| Action | Default Binding | Notes |
| :--- | :--- | :--- |
| **Move** | `W` `A` `S` `D` | Camera-relative vector transformed by `cameraYaw` |
| **Aim / Fire / Melee** | `Mouse Cursor` / `Left-Click` | Raycasts onto `y = 0.9` unified firing plane (red `×` obstruction if cover blocks shot) |
| **Rotate Camera** | `Q` / `E` or `Middle-Mouse Drag` | Eliminates left-hand strafe contention |
| **Neural (OS) Active** | `Space` or `Right-Click` | Triggers equipped Neural OS ability |
| **Legs Cyberware Active** | `Shift` | Triggers active Legs implant (e.g., Kerenzikov Dash) |
| **Reload** | `R` | Manual magazine reload (outside drag UI) |
| **Rotate Grid Item** | `R` *(while dragging)* | Toggles 90° item orientation while dragging over the `6×5` Backpack grid |
| **Interact / Inspect Container** | `F` | Quick-picks loose floor `LOOT`, or **opens / toggles** nearest `LOOT_CONTAINER` (`F` / `Esc` closes container) |
| **Weapon Swap** | `1` / `2` or `Mouse Wheel` | Switches between Primary (`0`) and Secondary (`1`) |
| **Quick-Use Consumables** | `3` (Med-Stim) / `4` (Shield Cell) | Uses first matching stack in Backpack |
| **Body Rig & Inventory** | `Tab` | Toggles in-raid overlay with **Body Rig (`EquipmentDollWidget`)**, **`6×5` Backpack**, and **1-slot Neural Cache** |
| **Close UI / Cancel Channel** | `Esc` | Closes open Loot Container / Inventory modal, or cancels active Med-Stim / Shield Cell / Neural Cache channel |

---

## 5. Combat, Loadout & Classless Cyberware System

### Combat Pacing, Health, Falloff & Hit Registration
* **TTK Target:** 2.5 to 5 seconds in standard duels (optimal 100%-accuracy raw TTK tuned to 1.8–2.7s at Tier 1).
* **Health Pool:** **100 Base HP** (+40 HP over 2s via Med-Stims) + **Subdermal Shield** (Tier 1–4 shield pool; regenerates at 15/sec after 5s out of combat, or +50 instantly via Shield Cells with a 1.5s channel).
* **Damage Falloff Rule:** Hitscan weapons deal `100%` damage up to `Eff. Range`, scale linearly down to `50%` damage at `1.5× Eff. Range`, and deal `0` damage beyond `1.5× Eff. Range`.
* **Hit Registration & Lag Compensation:** Server-authoritative hitscan with **`150ms` max hitbox rewind**, 100ms remote interpolation buffer, and server-initiated `PING`/`PONG` RTT measurement every `2000ms`.
* **Ammo Model:** **Infinite reserve ammo** with magazine capacities and reload timers. Ammo never occupies backpack space.

### 7-Slot Loadout Architecture (Body Rig)
Every Proxy equips **2 Weapons** + **5 Cyberware Implants** visually mapped to anatomical slots (`optics`, `neural`, `subdermal`, `arms`, `legs`, `weapon0`, `weapon1`):

#### Weapons Baseline (Tier 1 Reference Stats & Grid Sizes)

| Weapon | Slot | Grid Size | Base Sell | Damage / Shot | Fire Rate | Mag / Reload | Move Speed | Eff. Range | Raw TTK (T1 / T4 Shield) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VX-9 SMG** *(Starter)* | `weapon0` | `3×1` | 260 Cr | 8 | 8.0 RPS | 30 / 1.6s | 100% | 16m | 2.25s / 3.50s |
| **Kestrel AR** | `weapon0` | `4×2` | 420 Cr | 11 | 6.5 RPS | 28 / 1.9s | 95% | 24m | 2.00s / 3.08s |
| **Breacher Shotgun** | `weapon0` | `3×2` | 390 Cr | 10 × 6 pellets | 1.1 RPS | 6 / 2.2s | 98% | 9m | 1.82s / 2.73s |
| **Helios Rail-Carbine** | `weapon0` | `4×2` | 680 Cr | 33 | 1.5 RPS | 10 / 2.1s | 92% | 28m | 2.67s / 4.00s |
| **9mm Sidearm** *(Starter)* | `weapon1` | `2×1` | 150 Cr | 10 | 4.5 RPS | 14 / 1.2s | 105% | 18m | 4.31s* / 6.31s* |
| **Mono-Edge Tech-Blade** | `weapon1` | `2×1` | 360 Cr | 33 (cone slash) | 1.5/s | — | 108% | 2.2m | 2.67s / 4.00s |

*\*Includes 1 reload (14-round mag). Note: Starter Kit items carry `starterBound: true` (`0 Cr` sell value).*

#### Locked Weapon Tier Scaling

| Weapon Tier | Rarity Accent | Damage Multiplier | Reload Time | Magazine Size | Sell Value Scalar |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Common)** | Bone (`#d2dae2`) | `1.00×` | Base | Base | `1.00× baseSellCr` |
| **Tier 2 (Rare)** | Ice-Teal (`#38bdf8`) | `1.08×` | `-10%` | Base | `1.45× baseSellCr` |
| **Tier 3 (Prototype)** | Crimson (`#ff2e4c`) | `1.16×` | `-15%` | `+15%` (rounded up) | `1.90× baseSellCr` |
| **Tier 4 (Black-Tech)** | Sodium-Amber (`#ff9633`) | `1.24×` | `-20%` | `+25%` (rounded up) | `2.35× baseSellCr` |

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

**Free Starter Kit:** VX-9 SMG (T1), 9mm Sidearm (T1), T1 *Subdermal Plating* (+50 Shield), *Stock OS*, 1× Med-Stim (`1×1`), 1× Shield Cell (`1×1`) in `6×5` Backpack (`starterBound: true`, `0 Cr` sell, non-stashable).

---

## 6. Inventory, Economy, Black Market & Persistence

### Tarkov-Style `6×5` Spatial Grid Backpack & Drag-Only UI
* **`6×5` Grid Backpack (`BACKPACK_GRID_COLS = 6`, `BACKPACK_GRID_ROWS = 5`, 30 cells, zero weight/movement penalties):** Used both Pre-Raid and In-Raid (`Tab` / `F`). Items use exact `gridW × gridH` footprints (`packages/shared/src/items.ts`), rotate via `R` while dragging, and stack up to `3` (`med_stim`, `shield_cell`).
* **Drag-Only Transfers:** No `Take` / `Take All` buttons in Loot Containers and no `Pack` / `Equip` / `To Stash` buttons in Lobby or HUD. Players drag items and Cred-Sticks directly between Containers, Stash, `6×5` Backpack, Neural Cache, and the 7-slot anatomical **Body Rig** (`EquipmentDollWidget`).
* **Drone & Proxy Death Boxes (`LOOT_CONTAINER`):** Both slain Proxies **and destroyed AI Drones** (`dronebox_*`: `120 Cr`, `1× Encrypted Data Shard`, 35% chance bonus consumable) drop interactive `DEATH_BOX` containers (`F` to inspect, `F`/`Esc` to close).
* **Individual Item Selling & Valuables:** Every non-`starterBound` Stash item (Weapons, Cyberware, Consumables, Valuables) supports `POST /api/stash/sell`, alongside one-click **Sell All Valuables**.
* **1-Slot Neural Cache (Safe Pocket):** Survives death; weapons rejected server-side; 2s channel in-raid.
* **32-Slot Stash, Overflow & Black Market:** Persistent SQLite WAL server-side storage in dedicated Worker Thread (`dbWorker.ts`), `stashOverflow` gate before Deploy (`409 CONFLICT`), unlimited T1 consumables, T1/T2 gear, and 15-minute rotating T3 stock (T4 strictly raid-only).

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
│           ├── geometry.ts       # Segment-AABB raycasts, bullet rays, FOV checks
│           ├── gridInventory.ts  # 6x5 spatial grid overlap, rotation, auto-fit & stacking
│           ├── items.ts          # Weapons, Cyberware, Consumables, Valuables & footprints
│           ├── mapSchema.ts      # Declarative map block/collider/spawn schema
│           ├── protocol.ts       # WS binary packets + REST DTOs
│           └── validateMap.ts    # Startup bounds, AABB overlap & nav-grid BFS validator
├── assets/
│   └── maps/
│       └── sector09_v1.json      # Shared map loaded by Three.js client AND Rapier2D server
├── docs/
│   └── neon_extract_master_spec_v1_7.md
├── apps/
│   ├── client/                   # Vite + Three.js + Web Audio + DOM/SVG UI (@neon-extract/client)
│   │   ├── public/assets/        # Phase 4-6 curated GLB packs & 2D Tarkov PNG/SVG icons
│   │   └── src/
│   │       ├── audio/            # SpatialAudio (camera-bound listener)
│   │       ├── engine/           # AimIndicator, AssetLoader, CameraController (AIM_PLANE_Y), EntityRenderer,
│   │       │                     # MapRenderer, ProceduralTextures, Shaders, VfxManager, VisibilitySystem
│   │       ├── net/              # ApiClient, NetClient (MessagePack + latching), PredictionEngine
│   │       └── ui/               # EquipmentDollWidget, GridBackpackWidget, HUD, LobbyUI
│   └── server/                   # Node.js authoritative simulation & DB (@neon-extract/server)
│       └── src/
│           ├── db/               # Worker-isolated SQLite WAL worker (dbWorker.ts, DbWorkerClient.ts)
│           ├── net/              # GameServer.ts (HTTP REST + WS room router + JWT auth)
│           └── sim/              # SimulationWorld, InstanceManager, NavLOSGrid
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
export const TARGET_ACTIVE_THREATS = 16; // Balanced for 160m x 160m Sector 09 (Phase 7)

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

## 8. Granular Phased Implementation Roadmap (v1.7)

> **Phase Exit Gate & Git Checkpoint Rule:** Every phase from Phase 3 onward MUST pass `npm run build`, `npm test`, **and** live browser visual inspection before merging/committing a clean Git checkpoint on `main`. Never bundle major art overhauls and new gameplay mechanics into the same phase.

### Phase 1: Playable Vertical Slice — `[COMPLETED & VERIFIED]`
* `100m × 100m` `sector09_v1.json`, Rapier2D 20Hz authoritative combat + rewind, `Q`/`E` & Middle-Mouse camera, CPU 2D FOV polygon (`115° / 30m`), `y = 0.9` unified aim/tracer plane, FIFO `inputQueue` + jiggle-free prediction.

### Phase 2: Extraction Loop, Tarkov `6×5` Grid & Worker SQLite — `[COMPLETED & VERIFIED]`
* `6×5` Spatial Grid Backpack, 7-slot anatomical Body Rig (`EquipmentDollWidget`), drag-only looting & equipping, Drone & Proxy Death Boxes (`F`/`Esc`), individual item selling, 1-slot Neural Cache, Worker-isolated SQLite WAL Stash/Overflow/Market, Blackout Surge & restock cycle.

---

### Phase 3: Art Bible, Lo-Fi Rendering & Lighting Overhaul — `[COMPLETED & VERIFIED]`
**Goal:** Establish the unmistakable **"Noir Heavy Metal Lo-Fi"** mood on the existing map and entities *without* changing gameplay or adding new items.
* **Palette & Lighting Reset:** Removed generic cyan/magenta glow and Bayer dither overlays; set calibrated PBR dry asphalt/concrete albedos (`material.color = 0xffffff`), `HemisphereLight` + `2048×2048` texel-snapped `PCFSoftShadowMap` key light (`±28m`) + fill light + linear `THREE.Fog(0x141a22, 34, 90)` (**NO rain, NO puddles**).
* **Isolated Sodium & Restrained Post-Processing:** Placed localized steady `#ff9633` sodium `PointLight` pools (Extraction Pad + 4 intersections) and `#38bdf8` R&D Vault pools; retuned `UnrealBloomPass` strictly (`strength = 0.28`, `radius = 0.22`, `threshold = 0.90`) and added `NoirGradeShader` (cold-gunmetal split-tone & soft vignette) before `OutputPass`.
* **Clean Lo-Fi Pipeline & Tactile Surfaces (NO Dot Filters):** Implemented `LOFI_RENDER_SCALE = 0.65` `NearestFilter` `EffectComposer` scaling (`main.ts`) with crisp flat-ribbon `AimIndicator` lasers & `VfxManager` tracers; generated `THREE.NearestFilter` albedo, bump, and roughness maps (`ProceduralTextures.ts`), world-space 4m slab + 20m macro grime ground variation, vertical contact AO, bolted industrial pad decks, `SEC-09` street decals, drifting ash motes, and subtle low-hugging dry dust wisps.
* **Strict True-Occlusion Matte Ghost Fade:** Replaced box slicing with whole-building matte ghost fade (`opacity 1.0 → 0.18`, `0.25s` hold timer, `cameraPos -> playerPos` raycast only) + bone-steel (`#d2dae2`) Proxy silhouette.
* **Asset Loader Infrastructure:** Wired `AssetLoader.ts` (`GLTFLoader` + `MeshoptDecoder` + `DRACOLoader`, `NearestFilter` enforcement, and `10MB` startup budget check).

### Phase 4: Hybrid Environment Kit & Sector 09 Architectural Dressing — `[NEXT STAGE]`
**Goal:** Replace bare `BoxGeometry` buildings/covers with believable brutalist industrial architecture keeping 1:1 collider parity.
* Curated low-poly **Building Kit (4–5 archetypes):** Brutalist poured-concrete towers with roof parapets, HVAC units, wall buttresses, steel I-beam columns, overhead pipe conduits, and `"09"` industrial stencils (`InstancedMesh`).
* **Cover & Street Kit:** 3 distinct `LOW_COVER` barricades (armored blast barrier, industrial server rack, cargo container), streetlamp poles aligned with Phase 3 sodium pools, perimeter bollards, detailed R&D Vault & Extraction Pad geometry.
* **Visibility Check:** Extend Phase 3's strict true-occlusion whole-building matte ghost fade cleanly to modular Phase 4 building assemblies without visual popping or z-fighting.
* **Exit Gate:** 100% collider match verified in-game + `validateMap`; `60+ FPS`; commit Git checkpoint.

### Phase 5: Character, Enemy & Weapon Silhouettes + Combat Juice
**Goal:** Make Proxies, weapons, drones, and gunfights feel weighty, kinetic, and readable from 55° top-down.
* **Articulated Proxy & Weapon Rigs:** Armored-Core-inspired silhouette (matte charcoal rig, bone-steel left shoulder pauldron `#d2dae2`, crimson optic slit `#ff2e4c`, distinct visible primary/secondary weapon models held in hands), procedural stride lean & recoil kickback.
* **Security Drone Overhaul:** Utilitarian gunmetal rotor/thruster chassis with single piercing crimson sensor eye and hover banking.
* **Combat VFX & Audio Polish:** Directional muzzle flash point-light + dry gunsmoke puff, spinning brass shell casings on concrete, material-aware hit sparks (`#ff9633` cover/concrete vs. `#38bdf8` Subdermal shield crack), brief enemy hit-flash frame, and punchy layered Web Audio gunfire/impact/reload cues.
* **Exit Gate:** Side-by-side combat clip & FPS check verified; commit Git checkpoint.

### Phase 6: Diegetic Noir-Tactical UI & 2D Tarkov Item Artwork
**Goal:** Elevate the Lobby, Body Rig, `6×5` Backpack, and In-Raid HUD to match the hardware-tactical world aesthetic.
* **Noir Mechanical HUD & Menus:** Replace placeholder neon-glass CSS borders with crisp `1px` bone/slate frames, restrained `#ff2e4c` / `#ff9633` / `#38bdf8` signal accents, crisp monospace typography, and clean animated health/shield/channel/extract gauges.
* **2D Tarkov Item Icon Suite:** Curate/generate crisp transparent PNG/SVG artwork for every weapon, cyberware implant, consumable, and valuable shard sized accurately for its `1×1`, `2×1`, `2×2`, `3×1`, `3×2`, `4×2` cell footprint, with rarity accent tags and clean drag-ghost visuals.
* **Exit Gate:** Full stash -> body rig -> backpack -> container -> extract flow verified visually; commit Git checkpoint.

### Phase 7: Full `160m × 160m` Sector 09 & Complete Cyberware / AI Matrix
**Goal:** Expand gameplay depth onto the proven Phase 3–6 visual foundation.
* **Full Sector 09 (`160m × 160m`):** Built using the Phase 4 modular kit (`TARGET_ACTIVE_THREATS = 16`, 2 rotating extraction pads, multiple district landmarks, verified `< 20ms` server tick across 2 overlapping instances).
* **Complete AI Factions:** Add **Automated Turrets**, **Street Gang Raiders**, and **Rogue Cyborgs** with distinct curated low-poly silhouettes and tactical behaviors.
* **Complete Build Matrix:** Implement the remaining **5 Neural (OS) Chips** (`Breach Cyberdeck`, `Swarm-Link OS`, `Ghost-Protocol OS`, `Oracle Recon OS`, `Nano-Sustain OS` *Aegis Mist* with dynamic circle-tangent LOS occlusion on server + client), remaining **Optics/Subdermal/Legs/Arms** implants (including *Mantis Blades* lunge and *Long-Range Optics*), and all 6 weapons + Tier 1–4 scaling.
* **Exit Gate:** Full Phase 7 integration test suite + `< 10MB` gzipped payload budget check + live raid walkthrough; commit Git checkpoint.

### Phase 8: Accounts, Economy & Scale *(Post-MVP)*
* Optional OAuth / Email account binding to existing Guest UUIDs.
* Global leaderboards, seasonal sector wipes, player-driven Black Market auction house, and multi-region server instances.
