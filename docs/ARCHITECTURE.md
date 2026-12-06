# NEON EXTRACT — Architecture & Core Pillars

3D top-down cyberpunk extraction shooter for desktop web browsers (`.io` instant-drop loop). Solo-only PvPvE.

## Tech Stack & Source of Truth
- **Client (`apps/client`):** TypeScript, Vite, Three.js, Web Audio API.
- **Server (`apps/server`):** Node.js authoritative 20Hz sim (`ws` + MessagePack), Rapier2D physics, Worker-isolated SQLite (WAL).
- **Shared (`packages/shared`):** Single source of truth for constants, geometry, inventory, map schema, and protocol. **Read `constants.ts` and `protocol.ts` directly—do not duplicate them in docs.**

## Locked Gameplay Pillars (Built in Phases 1–3)
- **Zero-Friction Solo PvPvE:** Instant drop-in with a free starter kit, 15-minute raid timer, extract to keep loot.
- **Vision & Camera:** Cursor-driven FOV cone (`115° / 30m` client, server-culled), `Q`/`E` + Middle-Mouse 360° camera rotation, whole-building ghost cutaway.
- **2D Authoritative Physics (`y = 0`):** Movement, OBB cover, and hitscan (`AIM_PLANE_Y = 0.9`) run on a flat 2D plane. Verticality is visual (`y < 0` recessed utility shafts/pits, `y > 4m` overhead industrial pipes/gantries).
- **Tarkov Grid & Body Rig:** Spatial grid backpack (`R` to rotate), anatomical Body Rig slots, drag-only looting/equipping, 1-slot Neural Cache, Death Boxes from slain Proxies and AI.

## World & Lore
- **Setting:** A quarantined mega-industrial city sealed after a Rogue AI cascade hit mid-evacuation—leaving collapsed blockades, jackknifed convoys, and rubble everywhere.
- **Disposable Proxies & 15-Min Sweep:** Megacorps hire off-the-books Proxies to drop into the dead zone during brief sensor-blind windows. At 15 minutes, the Rogue AI pins down unauthorized activity and dispatches overwhelming Hunter-Killer sweep units (locals, scavs, and stranded corp personnel survive by ducking into shielded tunnels).
- **The Big 3 (Own Map Territories):** All three touch almost every industry and manufacture weapons, gear, and tech—differentiated by design philosophy, never spawning rival bases side-by-side:
  - **Kurogane (Global Megacorp):** Precision, sleek engineering, high-tech polish.
  - **Vanguard (Global Megacorp):** Ruggedness, raw stopping power, military-industrial brutality.
  - **Aegis (Local Giant):** Built and runs the city's grids and infrastructure; utilitarian, heavy-duty civic/industrial gear.
- **External Arms Exporters (Zero Territory — Loot & Flavor Only):** Outside manufacturers that didn't build the city still flood it with weapons and gear: **Tianhe Arms** (high-end smart-weapons), **Helios Dynamics** (rail & energy hardware), and **Kombinat** (cheap, brutal mass-market street arms).
- **Territory Cohesion & Layer Scope:** Each `540m × 540m` raid locks to **1 dominant corp** (`KUROGANE`, `VANGUARD`, or `AEGIS`) embedded in the shared decaying city. Map 1 is the Outer Industrial Layer (T1–T4 gear); Inner-City regions (T5+ tech) are future content teased beyond the Bulkhead Wall (which appears on Inner-adjacent sectors, while deep Outer sectors are bounded on all four edges by chaotic evacuation collapse/convoy blockades).

## Art Direction
- **Theme:** Post-apocalyptic, dark brutalist cyberpunk mega-industrial city.
- **Rendering:** `0.65×` `NearestFilter` lo-fi crispness, dark desaturated industrial base (weathered concrete, rusted steel, dry smog) with sparse high-contrast lighting so silhouettes, shields, and gunfire read cleanly from top-down (`~55°` pitch).
- **Workflow:** Keep existing working assets through Phase 4 and upgrade incrementally in Phase 5. Bring creative proposals during visual review rather than over-constraining upfront.

## Engineering Rules
- **Future Hooks (Light Touch Only):** Keep in mind that future phases will add **contract-driven territory routing + Corp Reputation** and **random roguelike map events** (from both decaying corp/city infrastructure and the Rogue AI). Accept `corpTheme` and reserve clean objective anchor slots in map gen, but do not pre-build those systems yet.
- **Exit Gate:** Every phase/slice must pass `npm run build`, `npm test`, and a live browser or `map:preview` visual check before committing.
