# Master Game Design & Technical Specification: NEON EXTRACT (Locked v1.6 — Post-Phase 2 Sync)

**Genre:** 3D Top-Down Cyberpunk Extraction Shooter (`.io` Accessibility)  
**Mode:** Solo-Only PvPvE (v1.0 — no squads, parties, or friendly-fire logic)  
**Platform:** Desktop Web Browser  
**Tech Stack:** Three.js (TypeScript / Vite), Rapier2D (2D Authoritative Physics + 3D Visuals), Web Audio API, Authoritative Node.js Server (`ws` + MessagePack) + Worker-Isolated SQLite (WAL)  
**Intended Use:** Master Specification & Technical Contract for Solo Developer + Antigravity AI Coding Agents  

---

### Revision Summary (v1.5 → v1.6 Post-Phase 2 Sync)
This specification synchronizes the original Locked v1.5 contract with the verified Phases 1–2 implementation and post-Phase 2 gameplay/UI feel updates:
* **Expanded Tactical Vision & Culling:** Client cursor FOV updated to **`115°` arc / `30m` range** (`SERVER_CULL_FOV_DEG = 155`, `SERVER_CULL_RANGE_M = 36`, `EXTRACT_PROXIMITY_WARN_M = 30`). Added multi-point entity-footprint LOS (`hasEntityLOS`) + client `0.14s` visibility hysteresis to eliminate wall-edge drone blinking.
* **Unified Chest/Weapon Firing Plane (`AIM_PLANE_Y = 0.9`):** Client cursor raycasting (`screenToAimPlane`), aim laser/reticle (`AimIndicator`), Proxy barrel height, and bullet tracers (`VfxManager`) all operate on `y = 0.9` with `frustumCulled = false` on dynamic aim lines and post-camera cursor re-projection, eliminating camera-angle disappearance and left/right height parallax.
* **Calm Cutaway Dither & Smooth Movement Netcode:** Per-building instanced Bayer 4×4 dither cutaway (`1 - exp(-6.5 * dtSec)`) above `y > 1.1` only on occluding `FULL_WALL` buildings (no side-wall pixel punch holes or bright height-slice scanlines). Replaced server single-slot `latestInput` with a bounded FIFO `inputQueue` + continuous `PredictionEngine` `visualOffset` exponential smoothing to remove local movement jiggle.
* **Tarkov-Style `6×5` Spatial Grid Backpack & Anatomical Body Rig:** Replaced the flat 8-slot uniform inventory with a **`6×5` (`30`-cell) rotatable (`R`) spatial grid** (no weight or movement speed penalties), **drag-only** Stash/Container/Cache/Loadout transfers (removing `Take`, `Take All`, `Pack`, `Equip`, `To Stash` buttons), individual item selling (`POST /api/stash/sell` for all non-`starterBound` gear), a reusable 7-slot SVG **`EquipmentDollWidget`**, and **`DEATH_BOX` drops from destroyed AI Drones** (`dronebox_*`).
* **Phase 1 & Phase 2 Sector Scale:** Sector 09 v1 runs as a `100m × 100m` playable block-out with tuned AI drone density (`max(2, 4 - max(0, humans - 1))`); `160m × 160m` full sector + remaining weapons/implants/AI factions remain scheduled for **Phase 3**.

---

## 1. Executive Summary & Core Pillars

*NEON EXTRACT* merges the zero-friction, instant-play loop of `.io` browser games with the tactical tension of an extraction shooter. Players drop solo into a quarantined 3D cyberpunk ward, scavenge prototype cyberware and data shards, and fight AI patrols and rival players to extract before the zone resets.

1. **Zero-Friction `.io` Entry:** Open URL -> click **DEPLOY** -> drop into the live map in under 3 seconds with a free Starter Kit. No mandatory accounts, no matchmaking queues, solo-only for v1.0.
2. **Tactical Vision & Camera Mastery:** Combines *Project Zomboid*'s cursor-driven Field of View (FOV) cone (`115° / 30m`) with *Realm of the Mad God*'s `Q`/`E` 3D camera rotation (plus optional Middle-Mouse drag). Static geometry stays visible in shadow; threats outside your vision cone are hidden.
3. **Classless Cyberpunk Builds:** No separate body armor and no rigid character classes. Players visually drag and drop gear onto a 7-slot anatomical **Body Rig** combining **2 Weapons** and **5 Cyberware Slots**—with their **Neural (OS)** chip defining their active signature ability.
4. **High-Mobility PvPvE Combat:** Longer Time-to-Kill (2.5–5s) driven by Subdermal Shields, high mobility, and OS abilities, rewarding corner-peeking, spatial audio awareness, and positioning over twitch-only reflexes.

---

## 2. Setting, Lore & Art Direction

### Story Background: The Dead-Grid (Sector 09)
Ten years ago, a rogue AI cascade fried the central server arcology of **Sector 09**, a dense megacity commercial ward. Rather than rebuild, the Megacorps walled off the district and left its automated security grid running on backup fusion reactors. Inside sit untouched R&D vaults, prototype cyberware, and encrypted data shards worth a fortune on the black market.

Players are **Proxies**—independent runners cycling through perimeter airlocks to scavenge Sector 09 before the failing power grid triggers a **Blackout Surge**, a lethal electromagnetic purge that resets the sector every 15 minutes.

### Visual Direction: Brutalist Concrete + Glitching Neon
* **Geometry & Asset Budget:** Stylized low-poly modular city blocks (flat-shaded or minimal-texture Draco/Meshopt-compressed GLB assets in Phase 3) rendered via Three.js `InstancedMesh` for repeated structures and barriers, paired with synthesized Web Audio or compressed OGG/WebM clips (no uncompressed WAVs). Keeps initial gzip/brotli browser payloads under **10MB** (with non-critical audio/Phase-3 meshes lazy-loaded post-lobby) and maintains **60+ FPS**. Heavy, dark geometric buildings provide crisp 3D silhouettes when rotating the camera.
* **Lighting & Contrast:** Dark slate asphalt and concrete structures contrasted against emissive cyan/magenta holographic signage, glowing server monoliths, bloom post-processing, and high-visibility orange hazard lighting around extraction pads.
* **Gameplay Readability:** High-contrast character silhouettes, bright muzzle flashes/tracers aligned on the unified `y = 0.9` firing plane, and color-coded rarity beams on loot drops/containers (`Common` White, `Rare` Cyan, `Prototype` Magenta, `Black-Tech` Amber).
* **Locked Cover Height Classes (v1.6):**
  * **Full Wall (`height >= 3.0m`):** Blocks movement, hitscan/projectiles, and FOV sightlines.
  * **Low Cover (`height 1.4m–1.6m`):** Chest-high armored barricades, server racks, and utility crates. Blocks movement and bullets from **both sides** (no shooting over cover in v1.0; forces side-peeking around corners), but **does not** block FOV sightlines (prevents blinding shadows in alleys). The client renders a **laser aim-line / cursor obstruction indicator** (red `×` + dimmed red blocked segment rendered on top via `renderOrder`) whenever a shot from the player's muzzle to cursor is blocked by `LOW_COVER` or `FULL_WALL`.

---

## 3. Session Structure, Core Loop & Anti-Cheese Rules

### Persistent Drop-In / Drop-Out Server (Solo-Only v1.0)
Designed to thrive even with low initial concurrent players (CCU), avoiding dead matchmaking lobbies:

* **Instant Spawning:** Clicking **DEPLOY** drops the player immediately through a safe one-way perimeter airlock hatch.
* **Dynamic PvPvE Population (Locked v1.6):**
  * **Phases 1–2 (`100m × 100m` Sector 09 v1):** Targets a calm, tactical drone density of `max(2, 4 - max(0, humans - 1))` **Corp Security Drones** patrolling walkable lanes so solo players can fight, loot Death Boxes, and extract reliably.
  * **Phase 3 Target (`160m × 160m` Full Sector 09):** Scales up to **`TARGET_ACTIVE_THREATS = 16`** across all 4 AI factions (**Corp Security Drones**, **Automated Turrets**, **Street Gang Raiders**, **Rogue Cyborgs**), dynamically scaling AI down as more human Proxies join.
* **Rotating Extraction Pads (Locked v1.6):** Extraction zones activate on a rotating schedule (2 active pads in full sector; configured in `sector09_v1.json`). Triggering extraction initiates a loud, visible **15-second beacon** broadcast to all clients (even outside FOV), drawing nearby AI and rival players to contest the pad.
  * Extraction pads include chest-high cover, must have `FULL_WALL` sightline breaks from **at least 3 directions**, and grant the extracting player a passive **30m proximity warning** (`EXTRACT_PROXIMITY_WARN_M = 30`, matching `DEFAULT_FOV_RANGE_M`) on the pad perimeter. **Camo Rule:** Players under active *Ghost-Protocol OS* invisibility do **not** trigger the 30m proximity warning until camo expires or breaks.
  * **Per-Player Progress & Off-Pad Decay:** Extraction progress is **strictly per-player** (killing an extracting rival never transfers their progress). Stepping off an active pad decays that player's progress smoothly at **`-2s` per second** instead of resetting immediately to 0%. The loud 15-second beacon stays active as long as any Proxy on or near the pad has `> 0` progress.
  * **Contested Pad Rule:** If **2 or more hostile Proxies** stand on the same active pad simultaneously, extraction progress **pauses (contested)** for all players on the pad without decaying until only 1 Proxy remains.
* **15-Minute Blackout Surge & Mid-Cycle Restock (Locked v1.6):** A server-wide EM storm resets the sector every **15 minutes (`900s`)** so `.io` sessions stay brisk and high-stakes. At the **7:30 midpoint (`450s` remaining)**, sealed **R&D Vault crates restock** with an audible sector-wide alert so mid-cycle joiners always have fresh high-tier objectives.
  * **Locked Late-Join Rule:** New deploys are locked during the final **2 minutes (`120s`)** of a sector cycle; incoming players are automatically routed to a freshly spun-up Sector 09 instance.

### Anti-Cheese & Fair-Play Rules (Locked v1.6)
* **One-Way Airlocks & Spawn Protection:** Perimeter airlocks are **one-way drop-in hatches** (players cannot re-enter them to abuse spawn safety). Dropping in grants **3 seconds of spawn invulnerability** (breaks immediately on firing). Automated anti-camp checks target players who did not just spawn (`AIRLOCK_SPAWN_GRACE_SEC = 10`) and linger within `12m` of an airlock for `> 4s`.
* **Combat Logging:** If a player disconnects or closes their tab mid-raid, their Proxy remains in-world for **10 seconds** before despawning. If killed during that window, their gear drops into a Death Box normally.
* **Starter Kit Anti-Farming:** Free Starter Kit items carry `starterBound: true` (**0 Cr sell value**, cannot be moved into the 32-slot Stash), and new Guest profiles start with **0 Cr**, preventing fresh-tab Credit or consumable farming.
* **Single-Session Lock:** The server enforces **1 active WebSocket/raid session per Guest UUID** (a duplicate tab kicks/replaces or rejects prior connections cleanly) and wraps all Stash, Black Market, and Extract database mutations in atomic SQLite transactions inside the DB Worker Thread to prevent multi-tab item duplication.

### Core Loop
1. **Prep & Deploy:** Visually drag weapons and cyberware onto your 7-slot anatomical **Body Rig**, drag consumables or backup gear from Stash into your **`6×5` Tarkov-style Backpack grid** (press `R` while dragging to rotate), sell unwanted loot individually or via **Sell All Valuables**, and click **DEPLOY** (auto-equips the Free Starter Kit if loadout is empty).
2. **Scavenge & Rotate:** Move through 3D neon alleys, rotating the camera (`Q`/`E` or Middle-Mouse drag) to peek corners. Open R&D Vaults, Proxy Death Boxes, and **destroyed AI Drone Death Boxes** (`F` to inspect, `F`/`Esc` to close) and **drag** items & Cred-Sticks into your `6×5` Backpack grid.
3. **Engage (PvPvE):** Fight AI guarding high-tier R&D vaults or ambush rival Proxies using OS abilities and cover.
4. **Extract:** Hold an active extraction pad uncontested for 15 seconds to bank all loot to your server-side Stash (with an overflow buffer if the Stash is full). Death drops all equipped gear, backpack items, and unbanked Credits into a single interactive **Death Box** (except the 1-slot Neural Cache).

---

## 4. Signature Mechanics: 3D Camera, FOV, Occlusion & Firing Plane

### Locked Dimensionality & Unified Firing Plane (`AIM_PLANE_Y = 0.9`)
* **2D Gameplay Physics (`Rapier2D` XZ Plane):** All character movement, cover colliders, hitboxes, and bullet raycasts run deterministically on the flat XZ physics plane (`y = 0` logic) to eliminate multi-floor navmesh ambiguity and elevation hitscan drift. Three.js renders full 3D brutalist buildings, neon skybridges, and cover volumes above ground.
* **Unified Chest/Weapon Aim & VFX Plane (`y = 0.9`):** Client mouse cursor raycasting (`CameraController.screenToAimPlane`), the Proxy's rendered weapon barrel, `AimIndicator` (`clearLine`, `blockedLine`, `cursorRing`, `obstructX`), and `VfxManager` tracers and hit bursts are **all placed on the same horizontal plane `y = AIM_PLANE_Y` (`0.9`)**. Cursor coordinates are re-projected after `camCtrl.update()` each frame. This eliminates camera-pitch left/right parallax between the aim laser and actual bullet tracers and lets players aim directly at enemy chests and hovering drones.

### Systems Specification

| System | Design Specification | Locked Technical Implementation (v1.6) |
| :--- | :--- | :--- |
| **3D Camera (`Q`/`E` + Mouse Drag)** | Angled top-down 3D perspective (~55.7° pitch; height `20.5m`, dist `14.0m`). `Q`/`E` or **Middle-Mouse drag** rotates camera yaw around the player. `WASD` movement is always relative to the current camera angle. | Follow camera anchored to player `(x, 0, z)` + subtle `0.14×` cursor look-ahead clamped to `1.8m`, damped spring follow (`1 - exp(-12 * dt)`). Cursor raycasts onto `aimPlane` (`Plane(Y, -0.9)`). |
| **Camera Cutaway Shader & Silhouette** | Tall buildings between camera and player never block view, while keeping nearby side walls calm and artifact-free. | Per-building `aCutFactor` attribute (`1 - exp(-6.5 * dtSec)`) driven only by segment-AABB hits from camera to player/cursor (`MapRenderer.updateCutaway`). Fragment shader (`Shaders.ts`) applies a calm Bayer 4×4 ordered dither fade above `y > 1.1` (`smoothstep(1.1, 1.8, worldY)`); no bright height-slice scanline and no `5.5m` non-occluding wall pixel holes. Outer perimeter walls apply soft Bayer dither only when strictly between camera and player (`tProj ∈ (0.05, 0.78)`). Stencil/depth-always rim silhouette renders player behind geometry. |
| **Aim Indicator (`AimIndicator.ts`)** | Crisp laser sightline from weapon muzzle to cursor, showing an `×` where `LOW_COVER` or `FULL_WALL` blocks the bullet. | `clearLine`, `blockedLine`, and `obstructX` lines set `frustumCulled = false` so rotating the camera away from world origin never culls the line. Casts aligned along aim unit vector `(dx, dz)` at `y = 0.9`; hides `clearLine` when cursor is inside muzzle offset; `blockedLine`, `obstructX`, and `cursorRing` render with `depthTest: false` (`renderOrder` 19/20). |
| **Client Cursor FOV Cone** | Character faces cursor yaw. Default vision cone: **`115°` arc, `30m` range** (`Optics` extends FOV). | Static geometry remains visible (dimmed/desaturated) outside cone. **Exact CPU 2D visibility polygon** (`VisibilitySystem.ts`) from `FULL_WALL` segments + `Aegis Mist` circle tangents rasterized into an offscreen mask sampled in world space (`worldPos.xz`). Dynamic entities toggle visibility via `isPointInVisualFov` with **`0.14s` exit hysteresis** (`EntityRenderer.ts`) to avoid blinking on wall edges. |
| **Server Visibility Culling** | Prevents map-wide wallhacks without corner pop-in or wall-edge blinking. | **Padded Volume + Footprint LOS:** Server broadcasts entities inside **`155°` arc, `36m` range** (+ Optics expansion) plus an **`8m` 360° proximity bubble**, checked via multi-point `NavLOSGrid.hasEntityLOS` (testing entity center + orthogonal offsets) and `Aegis Mist` smoke segments. |
| **Spatial Audio** | Players hear footsteps, reloads, gunfire, and drones directionally outside their FOV. | Web Audio API / Three.js `AudioListener` bound to current player position & `cameraYaw` (`SpatialAudio.updateListener`) so L/R panning matches current camera orientation. |
| **Out-of-FOV Intel** | Disabled by default. Visual cues outside cone require **Optics** or **Neural (OS)** implants. | Server emits `SoundEventPacket` pulses `(x, z, soundType)` and implant-gated `IntelPingPacket` entries (`ORACLE_OUTLINE`, `ACOUSTIC_RIPPLE`, `VAULT_HIGHLIGHT`). |

### Locked Controls & Keybinds (v1.6)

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

### Combat Pacing, Health, Falloff & Hit Registration (Locked v1.6)
* **TTK Target:** 2.5 to 5 seconds in standard duels (optimal 100%-accuracy raw TTK tuned to 1.8–2.7s at Tier 1 so movement, spread, and cover push real fights into 2.5–5s).
* **Health Pool:** **100 Base HP** (healed via Med-Stims: +40 HP over 2s) + **Subdermal Shield** (all Subdermal implants carry a Tier 1–4 shield pool; regenerates at 15/sec after 5s out of combat, or +50 instantly via Shield Cells with a 1.5s channel).
* **Damage Falloff Rule:** Hitscan weapons deal `100%` damage up to `Eff. Range`, scale linearly down to `50%` damage at `1.5× Eff. Range`, and deal `0` damage beyond `1.5× Eff. Range`.
* **Hit Registration & Lag Compensation:** Server-authoritative hitscan with **`150ms` max hitbox rewind**, rendering tracers client-side via `CombatEventPacket`. Remote entities render behind a **100ms interpolation buffer**. Server measures client RTT via **server-initiated `PING`/`PONG` packets** (every `2000ms`), validating client `renderedSnapshotTick` against server-measured RTT + interpolation window.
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
Weapon tiers scale moderately so upgraded gear feels rewarding while Tier 1 Starter Kits can still outplay higher-tier Proxies via positioning and OS abilities:

| Weapon Tier | Rarity Color | Damage Multiplier | Reload Time | Magazine Size | Sell Value Scalar |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Common)** | White | `1.00×` | Base | Base | `1.00× baseSellCr` |
| **Tier 2 (Rare)** | Cyan | `1.08×` | `-10%` | Base | `1.45× baseSellCr` |
| **Tier 3 (Prototype)** | Magenta | `1.16×` | `-15%` | `+15%` (rounded up) | `1.90× baseSellCr` |
| **Tier 4 (Black-Tech)** | Amber | `1.24×` | `-20%` | `+25%` (rounded up) | `2.35× baseSellCr` |

#### 5 Cyberware Slots & Current Grid Footprints

| Cyberware Slot | Core Role | Implemented / Target Implants (Grid Footprint in Phase 2) |
| :--- | :--- | :--- |
| **1. Optics** | Vision cone & out-of-FOV intel | *Wide-Angle Lens* (`1×1`, +25° FOV — active); *Long-Range Optics* (+6m FOV range), *Acoustic Visualizer* (directional footstep ripples), *Vault Scanner* (container highlight within 18m) in Phase 3. |
| **2. Subdermal** | **Replaces Body Armor** (Tier 1–4 Shield pool) | *Subdermal Plating* (`2×2`, `+50/75/100/125` Shield — active); *Reactive Mesh* & *EMP Grounding* in Phase 3. **Mid-raid swap rule:** Updates `maxShield`, caps `shield` at `min(current, newMax)`, resets 5s regen delay. |
| **3. Neural (OS)** | **Active Signature Ability** (`Space` / `Right-Click`) | Defines playstyle without locked classes (see OS table below). |
| **4. Legs** | Mobility & stealth (`Shift`) | *Kerenzikov Thrusters* (`2×2`, 4m directional dash, 6s CD — active); *Silent Servos*, *Hydraulic Tendons* in Phase 3. |
| **5. Arms** | Weapon handling & melee enhancement (Passive) | *Smart-Link Grip* (`1×1`, -25% spread, -20% reload — active); *Recoil Stabilizers*, *Mantis Blades* in Phase 3. |

#### Neural (OS) Chips (Classless Build Archetypes)

| Neural (OS) Chip | Status | Active Ability | Cooldown | 3D FOV Synergy |
| :--- | :--- | :--- | :--- | :--- |
| **Stock OS** *(Starter, `1×1`)* | **Phase 1–2 Active** | **Short Pulse:** Brief 12m loot & threat ping inside FOV (2s). | 14s | Teaches active-ability usage from match one. |
| **Sandevistan OS** *(`2×1`)* | **Phase 1–2 Active** | **Reflex Overclock:** 0.25s wind-up, then 2.5s burst of **+35% move speed, +15% fire rate, +25% reload speed**, neon afterimages. | 20s | Lets players swing wide around 3D corners faster than enemies can track. |
| **Breach Cyberdeck** | Phase 3 | **Optic Reboot:** Shrinks enemy vision cones to 30% for 2.5s and disables AI turrets for 5s. | 18s | Weaponizes core FOV occlusion to blind and flank targets. |
| **Swarm-Link OS** | Phase 3 | **Watchdog Drone:** Deploys a floating 360° micro-turret (14m range) for 12s. | 24s | Covers blind spots outside player FOV while looting/extracting. |
| **Ghost-Protocol OS** | Phase 3 | **Optical Camo:** 90% invisibility for 4s (breaks on fire/damage; suppresses 30m extract warning). | 22s | Enables crossing open streets and sneaking through enemy cones. |
| **Oracle Recon OS** | Phase 3 | **360° EMP Ping:** Wall-penetrating 22m pulse outlining threats/loot outside FOV for 2.5s. | 20s | High risk/reward wall-hack pulse. |
| **Nano-Sustain OS** | Phase 3 | **Aegis Mist:** 5m nanite smoke blocking server LOS + client FOV polygon while regenning 20 Shield/sec for 6s. | 22s | Dynamic concealment cloud in open streets. |

**Free Starter Kit (Auto-equipped on 1-click Deploy if loadout is empty):** VX-9 SMG (Tier 1), 9mm Sidearm (Tier 1), Tier-1 *Subdermal Plating* (+50 Shield), *Stock OS*, 1× Med-Stim (`1×1`), 1× Shield Cell (`1×1`) auto-placed into the `6×5` Backpack grid. All Starter Kit items are flagged `starterBound: true` (`0 Cr` sell value, cannot move into Stash).

---

## 6. Inventory, Economy, Black Market & Persistence

### Tarkov-Style `6×5` Spatial Grid Backpack & Drag-Only UI (Locked v1.6)
To reward tactical packing and prepare for item artwork without bogging down `.io` combat pacing, the backpack uses a **spatial Tetris grid with zero weight or movement-speed penalties**:

* **`6×5` Grid Backpack (`BACKPACK_GRID_COLS = 6`, `BACKPACK_GRID_ROWS = 5`, 30 cells total):** Used both Pre-Raid (Pre-Deploy Hub) and In-Raid (`Tab` overlay / `F` container panel).
  * Every item has a `gridW × gridH` footprint (`packages/shared/src/items.ts`), optional `rotated: boolean` (`R` while dragging rotates non-square items), and stack limits (`med_stim` and `shield_cell` `1×1`, stack up to `3`; valuables `1×1` shards, `2×2` *Prototype AI Core*, `2×1` *Black-Tech Cipher*).
  * Valid/invalid multi-cell drop previews highlight green/red across the target footprint. Dropping an item over an existing non-full matching stack merges quantities automatically; dragging inside the grid moves/re-orients items via `POST /api/stash/move-backpack-item` (Lobby) or `MOVE_GRID_ITEM` (In-Raid).
* **Drag-Only Interactions (No Quick-Take/Equip/Pack Buttons):**
  * **Loot Containers (`#ne-container-modal`):** Have **no** `Take` or `Take All` buttons and do **not** quick-take on click. Players drag items (including draggable **Cred-Stick** tokens) directly into the **`6×5` Backpack grid**.
  * **Pre-Deploy Hub & `Tab` Inventory:** Have **no** `Pack`, `Equip`, or `To Stash` buttons. Players organize by **dragging**:
    * **Stash ↔ `6×5` Backpack** (rejects `starterBound: true` moves into Stash)
    * **Stash / `6×5` Backpack ↔ Anatomical Body Rig (`EquipmentDollWidget`)** — dragging a weapon or implant directly onto its matching Body Rig slot equips/swaps it; dragging off a Body Rig slot drops it back to Stash (`unequip`) or into a specific `(gridX, gridY, rotated)` cell of the `6×5` Backpack (`POST /api/stash/unequip` with `toBackpack`, or in-raid `UNEQUIP_TO_BACKPACK`).
    * **`6×5` Backpack ↔ 1-Slot Neural Cache** (triggers 2s channel in-raid; rejects weapons server-side).
* **Drone & Proxy Death Boxes (`LOOT_CONTAINER`):** Both slain Proxies **and destroyed AI Drones** spawn interactive **`DEATH_BOX`** containers (`dronebox_*` holds `120 Cr`, `1× Encrypted Data Shard`, plus `35%` chance bonus `Med-Stim` or `Shield Cell`) rather than scattering floating ground drops. `F` opens or closes the nearest container (`Esc` also closes).
* **Selling Gear & Valuables (`POST /api/stash/sell`):** Every non-`starterBound` item in Stash—**including Weapons, Cyberware Implants, Consumables, and Valuables**—displays a `Sell (X Cr)` button alongside the one-click **"Sell All Valuables"** action (`getItemSellValue` scales by item tier and stack quantity).

### Out-of-Raid Stash, Overflow & Black Market Vendor (Locked v1.6)
* **32-Slot Stash:** Persistent server-side stash organized across tabs (`All` / `Weapons` / `Implants` / `Consumables` / `Valuables` / Stash Dropzone `#ne-stash-dropzone`).
* **Extraction Overflow Buffer:** If a player extracts with more items than free Stash slots, excess items wait safely in `stashOverflow: InventoryItemInstance[]`. While `stashOverflow.length > 0`, `POST /api/deploy` returns `409 CONFLICT` until overflow items are resolved (`MOVE_TO_STASH`, `SELL`, `DISCARD`).
* **Black Market Terminal:** Available on the pre-deploy screen:
  * Unlimited Tier-1 Consumables (`Med-Stim`, `Shield Cell` at `150 Cr`), baseline Tier-1/2 Weapons & Implants, plus **15-minute rotating Tier-3 Prototype offers**.
  * Tier-4 Black-Tech gear remains **strictly raid-only**.

### Authoritative Guest-First Persistence
* **Silent Guest JWTs:** `POST /api/auth/guest` issues a signed Guest UUID JWT stored in `localStorage` with `0 Cr` starting balance. Profile, Stash, `6×5` Raid Backpack, Overflow, Credits, and Equipped Loadout live server-side in SQLite (`better-sqlite3`, `PRAGMA journal_mode = WAL`).
* **Worker-Isolated DB Thread (`dbWorker.ts` + `DbWorkerClient.ts`):** All HTTP/DB mutations execute inside a dedicated Node.js Worker Thread (compiled via `tsc` to `dist/db/dbWorker.js`) using synchronous SQLite transactions so DB writes/checkpoints never stall the 20Hz simulation loop.

---

## 7. Technical Architecture, Monorepo Layout & Shared Contracts

### Stack & Netcode Architecture (Locked v1.6)
* **Client:** TypeScript, Vite, **Three.js** (WebGL2, `InstancedMesh`, custom cutaway/FOV/silhouette shaders, `UnrealBloomPass`), Web Audio API (`SpatialAudio`), lightweight DOM/SVG HUD & Tarkov inventory overlays.
* **Authoritative Simulation & Anti-Jiggle Prediction:**
  * **Server (`SimulationWorld.ts`):** 20Hz fixed tick (`50ms`), Rapier2D physics (`@dimforge/rapier2d-compat`), nav/LOS grid, `150ms` max hitscan rewind, padded LOS culling. Each `PlayerSession` buffers incoming `ClientInputPacket`s in a **bounded FIFO `inputQueue` (cap 6)** with `lastQueuedInputSeq` deduplication (merging dropped action flags forward) and consumes **one input per 50ms tick**—eliminating phase-drift double-stepping/dropping.
  * **Client (`PredictionEngine`):** Steps `Rapier2D` on a fixed `50ms` accumulator matching the server. `reconcile(snapshot)` rewinds to authoritative `(snapshot.self.x, snapshot.self.z)` and replays unacked inputs via a side-effect-free `stepBodyOnce()`, shifts `prevPos`/`currPos` cleanly, and absorbs small prediction errors into `visualOffsetX/Z` decayed smoothly each frame (`Math.exp(-18 * dtSec)`), eliminating movement jiggle.
* **Networking:** MessagePack binary over `ws` (`@msgpack/msgpack`) + REST JSON HTTP API with `Authorization: Bearer <guestJwt>`. Server tick stays well under the **20ms budget** across overlapping instances.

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
│   └── neon_extract_master_spec_v1_6.md
├── apps/
│   ├── client/                   # Vite + Three.js + Web Audio + DOM/SVG UI (@neon-extract/client)
│   │   └── src/
│   │       ├── audio/            # SpatialAudio (camera-bound listener)
│   │       ├── engine/           # AimIndicator, CameraController (AIM_PLANE_Y), EntityRenderer,
│   │       │                     # MapRenderer, Shaders, VfxManager, VisibilitySystem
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
export const TARGET_ACTIVE_THREATS = 16; // Balanced for 160m x 160m Sector 09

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

```typescript
export type StatusEffect =
  | 'SPAWN_PROTECT'
  | 'OPTIC_REBOOT'
  | 'EMP_DISRUPTED'
  | 'SANDEVISTAN'
  | 'CAMO';

export type ChannelType = 'NONE' | 'MED_STIM' | 'SHIELD_CELL' | 'NEURAL_CACHE';
export type CyberwareSlotKey = 'optics' | 'subdermal' | 'neural' | 'legs' | 'arms';
export type LoadoutSlotKey = 'weapon0' | 'weapon1' | CyberwareSlotKey;

export interface InventoryItemInstance {
  instanceId: string;
  itemId: string;
  tier: 1 | 2 | 3 | 4;
  quantity: number;
  starterBound: boolean; // True => 0 Cr sell value, cannot move to Stash
  gridX?: number;        // 6x5 backpack column
  gridY?: number;        // 6x5 backpack row
  rotated?: boolean;     // 90-degree rotated footprint
}

export interface EquippedLoadout {
  weapons: [InventoryItemInstance | null, InventoryItemInstance | null];
  implants: Record<CyberwareSlotKey, InventoryItemInstance | null>;
}

/* -------------------------------------------------------------------------- */
/* 1. Out-of-Raid HTTP REST Contracts (Authorization: Bearer <guestJwt>)      */
/* -------------------------------------------------------------------------- */
// POST /api/auth/guest              -> { guestToken: string; profile: PlayerProfileDTO }
// GET  /api/profile                 -> PlayerProfileDTO
// POST /api/stash/equip             -> { instanceId: string; targetSlot: LoadoutSlotKey }
// POST /api/stash/unequip           -> { sourceSlot: LoadoutSlotKey; toBackpack?: { gridX: number; gridY: number; rotated: boolean } }
// POST /api/stash/move-to-backpack  -> { stashSlot: number; gridX?: number; gridY?: number; rotated?: boolean }
// POST /api/stash/move-backpack-item-> { instanceId: string; gridX: number; gridY: number; rotated: boolean }
// POST /api/stash/move-to-stash     -> { backpackSlot?: number; instanceId?: string; stashSlot?: number }
// POST /api/stash/sell              -> { instanceId: string } -> { creditsAdded, profile }
// POST /api/stash/sell-valuables    -> { creditsAdded: number; profile: PlayerProfileDTO }
// POST /api/stash/resolve-overflow  -> { instanceId: string; action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD' }
// GET  /api/market                  -> { stock: MarketOfferDTO[]; rotatesAtUnixMs: number }
// POST /api/market/buy              -> { offerId: string; quantity?: number }
// POST /api/deploy                  -> { callsign?: string } -> { wsUrl: string; raidTicket: string; instanceId: string }
//      (Returns 409 CONFLICT if profile.stashOverflow.length > 0 or instance cycle lock)

export interface ClientInputPacket {
  type: 'INPUT';
  seq: number;
  renderedSnapshotTick: number;
  moveX: number;
  moveZ: number;
  aimYaw: number;        // Radians facing cursor raycast on y = AIM_PLANE_Y (0.9)
  firing: boolean;
  reloading: boolean;
  useOS: boolean;
  useLegs: boolean;
  cancelChannel: boolean;
  activeWeaponSlot: 0 | 1;
}

export interface ClientActionPacket {
  type: 'ACTION';
  action:
    | 'INTERACT_LOOT'
    | 'OPEN_CONTAINER'
    | 'TAKE_FROM_CONTAINER'
    | 'CLOSE_CONTAINER'
    | 'USE_CONSUMABLE'
    | 'EQUIP_FROM_BACKPACK'
    | 'UNEQUIP_TO_BACKPACK'
    | 'MOVE_TO_CACHE'
    | 'REMOVE_FROM_CACHE'
    | 'DROP_ITEM'
    | 'SWAP_SLOTS'
    | 'MOVE_GRID_ITEM';
  targetEntityId?: string;
  fromSlot?: number;
  toSlot?: number;
  targetLoadoutSlot?: LoadoutSlotKey;
  consumableKind?: 'MED_STIM' | 'SHIELD_CELL';
  instanceId?: string;
  gridX?: number;
  gridY?: number;
  rotated?: boolean;
}
```

*(Other WebSocket packet interfaces `EntitySnapshot`, `ExtractionZoneState`, `CombatEventPacket`, `SoundEventPacket`, `IntelPingPacket`, `ServerSnapshotPacket`, `InventorySyncPacket`, `ContainerSyncPacket`, and `RaidLifecyclePacket` match `packages/shared/src/protocol.ts` verbatim.)*

---

## 8. Phased Implementation Roadmap (Agent Execution Plan)

### Phase 1: Playable Vertical Slice — `[COMPLETED & VERIFIED]`
* `sector09_v1.json` (`100m × 100m`) + `validateMap.ts` startup check + server `NavLOSGrid`.
* `Q`/`E` & Middle-Mouse rotating 3D camera, per-building calm Bayer 4×4 cutaway + silhouette, CPU 2D visibility polygon FOV mask (`115° / 30m` default), `y = 0.9` unified aim/tracer plane, `frustumCulled = false` aim indicator + cover obstruction `×`.
* 20Hz Node.js + Rapier2D server over MessagePack `ws`, `PING`/`PONG` RTT, `150ms` max rewind hitscan, FIFO `inputQueue` + smooth `PredictionEngine` reconciliation (zero movement jiggle), `hasEntityLOS` + `0.14s` visibility hysteresis.
* Integration verified (`integration.test.ts`).

### Phase 2: Extraction Loop, Tarkov Grid Inventory & Worker-Isolated Persistence — `[COMPLETED & VERIFIED]`
* Tarkov-style **`6×5` spatial grid Backpack** (`gridInventory.ts` + `GridBackpackWidget.ts`), **anatomical Body Rig** (`EquipmentDollWidget.ts`), **drag-only looting & equipping**, individual item/weapon selling (`POST /api/stash/sell`) + "Sell All Valuables", **1-slot Neural Cache** (weapons blocked, 2s channel).
* Interactive `LOOT_CONTAINER` R&D Vaults, Proxy Death Boxes, and **destroyed Drone Death Boxes** (`F` to inspect, `F`/`Esc` to close).
* **Worker-Isolated SQLite (WAL) persistence** (`dbWorker.ts` + `DbWorkerClient.ts`), 32-slot Stash, Extraction Overflow buffer, Black Market Terminal (with 15-minute rotating Tier-3 stock), 15-minute Blackout Surge + 7:30 Vault Restock, 2-minute late-join instance handoff, 10s combat-log linger, and airlock spawn protection.
* Integration verified (`phase2.test.ts` + `shared.test.ts`).

### Phase 3: Full Cyberpunk Build Matrix & Visual/Asset Polish — `[NEXT STAGE]`
* Expand map to full **`160m × 160m`** Sector 09 layout with `TARGET_ACTIVE_THREATS = 16` across all 4 AI factions (**Corp Security Drones**, **Automated Turrets**, **Street Gang Raiders**, **Rogue Cyborgs**).
* Implement remaining 5 **Neural (OS) Chips** (including `Aegis Mist` dynamic `ZONE_EFFECT` circle-segment LOS occlusion in server culling and client FOV polygon), remaining Cyberware implants (reactive Subdermal variants, passive *Mantis Blades* lunge, *Long-Range Optics*, *Acoustic Visualizer*, *Vault Scanner*), and all 6 weapons + Tier 1–4 progression.
* Replace primitive placeholder meshes/textures with stylized low-poly Draco/Meshopt-compressed GLB assets (`InstancedMesh`) for buildings, cover, Proxy rigs, weapons, drones, containers, and grid item icons while keeping cutaway dither clean, selective bloom sharp, synthesized/OGG spatial audio rich, and initial gzipped client load **under 10MB**.

### Phase 4: Accounts, Economy & Scale (Post-MVP)
* Optional OAuth / Email account binding to existing Guest UUIDs.
* Global leaderboards, seasonal sector wipes, player-driven Black Market auction house, and multi-region server instances.
