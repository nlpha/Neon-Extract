import {
  CONSUMABLE_MAX_STACK,
  FALLOFF_MAX_MULTIPLIER,
  FALLOFF_MIN_DAMAGE_RATIO,
} from './constants.js';
import type {
  CyberwareSlotKey,
  EquippedLoadout,
  InventoryItemInstance,
  LoadoutSlotKey,
} from './protocol.js';

export type ItemTier = 1 | 2 | 3 | 4;

export type ItemCategory = 'WEAPON' | 'IMPLANT' | 'CONSUMABLE' | 'VALUABLE';

export interface ItemCatalogEntry {
  id: string;
  name: string;
  category: ItemCategory;
  slot?: LoadoutSlotKey;
  maxStack: number;
  baseSellCr: number;
  gridW: number;
  gridH: number;
  description: string;
}

export const ITEM_CATALOG: Record<string, ItemCatalogEntry> = {
  // Weapons
  vx9_smg: {
    id: 'vx9_smg',
    name: 'VX-9 SMG',
    category: 'WEAPON',
    slot: 'weapon0',
    maxStack: 1,
    baseSellCr: 260,
    gridW: 3,
    gridH: 1,
    description: 'High-ROF close-quarters submachine gun.',
  },
  kestrel_ar: {
    id: 'kestrel_ar',
    name: 'Kestrel AR',
    category: 'WEAPON',
    slot: 'weapon0',
    maxStack: 1,
    baseSellCr: 420,
    gridW: 4,
    gridH: 2,
    description: 'Versatile mid-range tactical assault rifle.',
  },
  breacher_shotgun: {
    id: 'breacher_shotgun',
    name: 'Breacher Shotgun',
    category: 'WEAPON',
    slot: 'weapon0',
    maxStack: 1,
    baseSellCr: 390,
    gridW: 3,
    gridH: 2,
    description: '6-pellet CQC scattergun for corner ambushes.',
  },
  helios_rail: {
    id: 'helios_rail',
    name: 'Helios Rail-Carbine',
    category: 'WEAPON',
    slot: 'weapon0',
    maxStack: 1,
    baseSellCr: 680,
    gridW: 4,
    gridH: 2,
    description: 'High-velocity precision carbine.',
  },
  sidearm_9mm: {
    id: 'sidearm_9mm',
    name: '9mm Sidearm',
    category: 'WEAPON',
    slot: 'weapon1',
    maxStack: 1,
    baseSellCr: 150,
    gridW: 2,
    gridH: 1,
    description: 'Lightweight backup pistol with fast handling.',
  },
  mono_blade: {
    id: 'mono_blade',
    name: 'Mono-Edge Tech-Blade',
    category: 'WEAPON',
    slot: 'weapon1',
    maxStack: 1,
    baseSellCr: 360,
    gridW: 2,
    gridH: 1,
    description: 'High-mobility monomolecular melee blade.',
  },

  // Cyberware Implants
  subdermal_plating: {
    id: 'subdermal_plating',
    name: 'Subdermal Plating',
    category: 'IMPLANT',
    slot: 'subdermal',
    maxStack: 1,
    baseSellCr: 350,
    gridW: 2,
    gridH: 2,
    description: 'Regenerating subdermal energy shield (+50/75/100/125).',
  },
  stock_os: {
    id: 'stock_os',
    name: 'Stock OS',
    category: 'IMPLANT',
    slot: 'neural',
    maxStack: 1,
    baseSellCr: 200,
    gridW: 1,
    gridH: 1,
    description: '12m FOV sonar pulse highlighting nearby threats (14s CD).',
  },
  sandevistan_os: {
    id: 'sandevistan_os',
    name: 'Sandevistan OS',
    category: 'IMPLANT',
    slot: 'neural',
    maxStack: 1,
    baseSellCr: 520,
    gridW: 2,
    gridH: 1,
    description: 'Reflex overclock: +35% speed, +15% ROF, +25% reload (20s CD).',
  },
  wide_angle_lens: {
    id: 'wide_angle_lens',
    name: 'Wide-Angle Lens',
    category: 'IMPLANT',
    slot: 'optics',
    maxStack: 1,
    baseSellCr: 450,
    gridW: 1,
    gridH: 1,
    description: 'Expands vision cone by +25 deg.',
  },
  kerenzikov_thrusters: {
    id: 'kerenzikov_thrusters',
    name: 'Kerenzikov Thrusters',
    category: 'IMPLANT',
    slot: 'legs',
    maxStack: 1,
    baseSellCr: 600,
    gridW: 2,
    gridH: 2,
    description: 'Directional 4m micro-dash on [SHIFT] (6s CD).',
  },
  smart_link_grip: {
    id: 'smart_link_grip',
    name: 'Smart-Link Grip',
    category: 'IMPLANT',
    slot: 'arms',
    maxStack: 1,
    baseSellCr: 480,
    gridW: 1,
    gridH: 1,
    description: 'Reduces weapon spread by 25% and reload time by 20%.',
  },

  // Consumables
  med_stim: {
    id: 'med_stim',
    name: 'Med-Stim',
    category: 'CONSUMABLE',
    maxStack: CONSUMABLE_MAX_STACK,
    baseSellCr: 50,
    gridW: 1,
    gridH: 1,
    description: 'Restores +40 HP after a 2.0s channel [3].',
  },
  shield_cell: {
    id: 'shield_cell',
    name: 'Shield Cell',
    category: 'CONSUMABLE',
    maxStack: CONSUMABLE_MAX_STACK,
    baseSellCr: 50,
    gridW: 1,
    gridH: 1,
    description: 'Instantly recharges +50 Shield after a 1.5s channel [4].',
  },

  // Valuables
  data_shard_encrypted: {
    id: 'data_shard_encrypted',
    name: 'Encrypted Data Shard',
    category: 'VALUABLE',
    maxStack: 1,
    baseSellCr: 180,
    gridW: 1,
    gridH: 1,
    description: 'Recovered Sector 09 telemetry shard.',
  },
  corp_ledger_shard: {
    id: 'corp_ledger_shard',
    name: 'Corp Ledger Shard',
    category: 'VALUABLE',
    maxStack: 1,
    baseSellCr: 420,
    gridW: 1,
    gridH: 1,
    description: 'High-value Megacorp financial archive.',
  },
  prototype_core_shard: {
    id: 'prototype_core_shard',
    name: 'Prototype AI Core',
    category: 'VALUABLE',
    maxStack: 1,
    baseSellCr: 950,
    gridW: 2,
    gridH: 2,
    description: 'Intact neural core salvaged from an R&D vault.',
  },
  blacktech_cipher: {
    id: 'blacktech_cipher',
    name: 'Black-Tech Cipher',
    category: 'VALUABLE',
    maxStack: 1,
    baseSellCr: 2200,
    gridW: 2,
    gridH: 1,
    description: 'Ultra-rare military decryption key.',
  },
};

export function getItemDef(itemId: string): ItemCatalogEntry | undefined {
  return ITEM_CATALOG[itemId];
}

export function isWeaponItem(itemId: string): boolean {
  return ITEM_CATALOG[itemId]?.category === 'WEAPON';
}

export function isItemValidForSlot(itemId: string, targetSlot: LoadoutSlotKey): boolean {
  const def = ITEM_CATALOG[itemId];
  if (!def || !def.slot) return false;
  if (targetSlot === 'weapon0' || targetSlot === 'weapon1') {
    return def.slot === targetSlot;
  }
  return def.slot === (targetSlot as CyberwareSlotKey);
}

export function createEmptyLoadout(): EquippedLoadout {
  return {
    weapons: [null, null],
    implants: {
      optics: null,
      subdermal: null,
      neural: null,
      legs: null,
      arms: null,
    },
  };
}

export function isLoadoutEmpty(loadout: EquippedLoadout): boolean {
  if (loadout.weapons[0] || loadout.weapons[1]) return false;
  return Object.values(loadout.implants).every((imp) => imp === null);
}

export function getLoadoutSlot(
  loadout: EquippedLoadout,
  slot: LoadoutSlotKey
): InventoryItemInstance | null {
  if (slot === 'weapon0') return loadout.weapons[0];
  if (slot === 'weapon1') return loadout.weapons[1];
  return loadout.implants[slot as CyberwareSlotKey];
}

export function setLoadoutSlot(
  loadout: EquippedLoadout,
  slot: LoadoutSlotKey,
  item: InventoryItemInstance | null
): void {
  if (slot === 'weapon0') loadout.weapons[0] = item;
  else if (slot === 'weapon1') loadout.weapons[1] = item;
  else loadout.implants[slot as CyberwareSlotKey] = item;
}

export function stripGridPlacement(item: InventoryItemInstance): InventoryItemInstance {
  const { gridX: _gx, gridY: _gy, rotated: _rot, ...rest } = item;
  return rest;
}

export function getItemSellValue(item: InventoryItemInstance): number {
  if (item.starterBound) return 0;
  const def = ITEM_CATALOG[item.itemId];
  if (!def) return 0;
  const unitVal = Math.round(def.baseSellCr * (1 + (item.tier - 1) * 0.45));
  return unitVal * Math.max(1, item.quantity);
}

export function createStarterKit(idGen: () => string): {
  loadout: EquippedLoadout;
  consumables: InventoryItemInstance[];
} {
  return {
    loadout: {
      weapons: [
        { instanceId: idGen(), itemId: 'vx9_smg', tier: 1, quantity: 1, starterBound: true },
        { instanceId: idGen(), itemId: 'sidearm_9mm', tier: 1, quantity: 1, starterBound: true },
      ],
      implants: {
        optics: null,
        subdermal: {
          instanceId: idGen(),
          itemId: 'subdermal_plating',
          tier: 1,
          quantity: 1,
          starterBound: true,
        },
        neural: {
          instanceId: idGen(),
          itemId: 'stock_os',
          tier: 1,
          quantity: 1,
          starterBound: true,
        },
        legs: null,
        arms: null,
      },
    },
    consumables: [
      { instanceId: idGen(), itemId: 'med_stim', tier: 1, quantity: 1, starterBound: true },
      { instanceId: idGen(), itemId: 'shield_cell', tier: 1, quantity: 1, starterBound: true },
    ],
  };
}

export interface WeaponTierScaling {
  damageMult: number;
  reloadMult: number;
  magMult: number;
}

export const WEAPON_TIER_SCALING: Record<ItemTier, WeaponTierScaling> = {
  1: { damageMult: 1.0, reloadMult: 1.0, magMult: 1.0 },
  2: { damageMult: 1.08, reloadMult: 0.9, magMult: 1.0 },
  3: { damageMult: 1.16, reloadMult: 0.85, magMult: 1.15 },
  4: { damageMult: 1.24, reloadMult: 0.8, magMult: 1.25 },
};

export interface WeaponDef {
  id: string;
  name: string;
  slot: 'PRIMARY' | 'SECONDARY';
  isMelee: boolean;
  damage: number;
  pellets: number;
  fireRateRps: number;
  magSize: number;
  reloadSec: number;
  moveSpeedMult: number;
  effRangeM: number;
  spreadRad: number;
}

export const WEAPONS: Record<string, WeaponDef> = {
  vx9_smg: {
    id: 'vx9_smg',
    name: 'VX-9 SMG',
    slot: 'PRIMARY',
    isMelee: false,
    damage: 8,
    pellets: 1,
    fireRateRps: 8.0,
    magSize: 30,
    reloadSec: 1.6,
    moveSpeedMult: 1.0,
    effRangeM: 16,
    spreadRad: 0.045,
  },
  kestrel_ar: {
    id: 'kestrel_ar',
    name: 'Kestrel AR',
    slot: 'PRIMARY',
    isMelee: false,
    damage: 11,
    pellets: 1,
    fireRateRps: 6.5,
    magSize: 28,
    reloadSec: 1.9,
    moveSpeedMult: 0.95,
    effRangeM: 24,
    spreadRad: 0.025,
  },
  breacher_shotgun: {
    id: 'breacher_shotgun',
    name: 'Breacher Shotgun',
    slot: 'PRIMARY',
    isMelee: false,
    damage: 10,
    pellets: 6,
    fireRateRps: 1.1,
    magSize: 6,
    reloadSec: 2.2,
    moveSpeedMult: 0.98,
    effRangeM: 9,
    spreadRad: 0.14,
  },
  helios_rail: {
    id: 'helios_rail',
    name: 'Helios Rail-Carbine',
    slot: 'PRIMARY',
    isMelee: false,
    damage: 33,
    pellets: 1,
    fireRateRps: 1.5,
    magSize: 10,
    reloadSec: 2.1,
    moveSpeedMult: 0.92,
    effRangeM: 28,
    spreadRad: 0.008,
  },
  sidearm_9mm: {
    id: 'sidearm_9mm',
    name: '9mm Sidearm',
    slot: 'SECONDARY',
    isMelee: false,
    damage: 10,
    pellets: 1,
    fireRateRps: 4.5,
    magSize: 14,
    reloadSec: 1.2,
    moveSpeedMult: 1.05,
    effRangeM: 18,
    spreadRad: 0.025,
  },
  mono_blade: {
    id: 'mono_blade',
    name: 'Mono-Edge Tech-Blade',
    slot: 'SECONDARY',
    isMelee: true,
    damage: 33,
    pellets: 1,
    fireRateRps: 1.5,
    magSize: 0,
    reloadSec: 0,
    moveSpeedMult: 1.08,
    effRangeM: 2.2,
    spreadRad: 0,
  },
};

export interface ScaledWeaponStats {
  def: WeaponDef;
  tier: ItemTier;
  damage: number;
  reloadSec: number;
  magSize: number;
}

export function getScaledWeaponStats(weaponId: string, tier: ItemTier = 1): ScaledWeaponStats {
  const def = WEAPONS[weaponId] ?? WEAPONS.vx9_smg;
  const scale = WEAPON_TIER_SCALING[tier];
  return {
    def,
    tier,
    damage: def.damage * scale.damageMult,
    reloadSec: def.reloadSec * scale.reloadMult,
    magSize: def.isMelee ? 0 : Math.ceil(def.magSize * scale.magMult),
  };
}

/**
 * Locked v1.5 Damage Falloff Rule:
 * 100% damage up to effRange, linear drop to 50% at 1.5x effRange, 0 beyond 1.5x effRange.
 */
export function computeFalloffDamage(baseDamage: number, distance: number, effRange: number): number {
  if (distance <= effRange) {
    return baseDamage;
  }
  const maxRange = effRange * FALLOFF_MAX_MULTIPLIER;
  if (distance > maxRange) {
    return 0;
  }
  const t = (distance - effRange) / (maxRange - effRange);
  const ratio = 1.0 - t * (1.0 - FALLOFF_MIN_DAMAGE_RATIO);
  return baseDamage * ratio;
}

export interface SubdermalDef {
  id: string;
  name: string;
  shieldByTier: [number, number, number, number];
}

export const SUBDERMALS: Record<string, SubdermalDef> = {
  subdermal_plating: {
    id: 'subdermal_plating',
    name: 'Subdermal Plating',
    shieldByTier: [50, 75, 100, 125],
  },
};

export interface NeuralOSDef {
  id: string;
  name: string;
  archetype: string;
  cooldownSec: number;
  windupSec: number;
  durationSec: number;
  moveSpeedMult: number;
  fireRateMult: number;
  reloadSpeedMult: number;
  pulseRangeM: number;
}

export const NEURAL_OS_CHIPS: Record<string, NeuralOSDef> = {
  stock_os: {
    id: 'stock_os',
    name: 'Stock OS',
    archetype: 'Baseline',
    cooldownSec: 14,
    windupSec: 0,
    durationSec: 2.0,
    moveSpeedMult: 1.0,
    fireRateMult: 1.0,
    reloadSpeedMult: 1.0,
    pulseRangeM: 12,
  },
  sandevistan_os: {
    id: 'sandevistan_os',
    name: 'Sandevistan OS',
    archetype: 'Gunslinger',
    cooldownSec: 20,
    windupSec: 0.25,
    durationSec: 2.5,
    moveSpeedMult: 1.35,
    fireRateMult: 1.15,
    reloadSpeedMult: 1.25,
    pulseRangeM: 0,
  },
};
