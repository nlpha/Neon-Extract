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

// Phase 2 inventory, consumables, market & anti-camp constants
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

// Gameplay physics & entity baseline constants
export const BASE_PLAYER_SPEED_MPS = 5.6;
export const PLAYER_RADIUS_M = 0.45;
export const DRONE_RADIUS_M = 0.42;
export const BASE_PLAYER_HP = 100;
export const SHIELD_REGEN_DELAY_SEC = 5;
export const SHIELD_REGEN_PER_SEC = 15;
export const WEAPON_MUZZLE_OFFSET_M = 0.55;
