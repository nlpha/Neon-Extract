import crypto from 'node:crypto';
import {
  BACKPACK_GRID_COLS,
  BACKPACK_GRID_ROWS,
  MED_STIM_CHANNEL_SEC,
  MED_STIM_HEAL_HP,
  NEURAL_CACHE_CHANNEL_SEC,
  SHIELD_CELL_CHANNEL_SEC,
  SHIELD_CELL_RESTORE,
  SUBDERMALS,
  getLoadoutSlot,
  getScaledWeaponStats,
  insertIntoGridBackpack,
  isItemValidForSlot,
  isWeaponItem,
  moveItemInGrid,
  setLoadoutSlot,
  stripGridPlacement,
  type ClientActionPacket,
  type EquippedLoadout,
  type InventoryItemInstance,
  type LoadoutSlotKey,
} from '@neon-extract/shared';
import type { PlayerSession, SimState, WeaponRuntime } from './SimTypes.js';

export function buildWeaponRuntime(item: InventoryItemInstance | null): WeaponRuntime {
  if (!item) {
    return { itemId: '', tier: 1, ammo: 0, maxAmmo: 0 };
  }
  const stats = getScaledWeaponStats(item.itemId, item.tier);
  return {
    itemId: item.itemId,
    tier: item.tier,
    ammo: stats.magSize,
    maxAmmo: stats.magSize,
  };
}

export function getSubdermalMaxShield(loadout: EquippedLoadout): number {
  const sub = loadout.implants.subdermal;
  if (!sub) return 0;
  const def = SUBDERMALS[sub.itemId] ?? SUBDERMALS.subdermal_plating;
  return def.shieldByTier[sub.tier - 1] ?? 50;
}

export function rollVaultLoot(): { credits: number; items: Array<InventoryItemInstance | null> } {
  const valuablePool: Array<{ itemId: string; tier: 1 | 2 | 3 | 4 }> = [
    { itemId: 'corp_ledger_shard', tier: 2 },
    { itemId: 'prototype_core_shard', tier: 3 },
    { itemId: 'blacktech_cipher', tier: 4 },
  ];
  const gearPool: Array<{ itemId: string; tier: 1 | 2 | 3 | 4 }> = [
    { itemId: 'kestrel_ar', tier: 2 },
    { itemId: 'helios_rail', tier: 3 },
    { itemId: 'subdermal_plating', tier: 3 },
    { itemId: 'sandevistan_os', tier: 2 },
    { itemId: 'kerenzikov_thrusters', tier: 2 },
    { itemId: 'smart_link_grip', tier: 2 },
    { itemId: 'wide_angle_lens', tier: 2 },
    { itemId: 'vx9_smg', tier: 4 },
  ];

  const vPick = valuablePool[Math.floor(Math.random() * valuablePool.length)];
  const gPick = gearPool[Math.floor(Math.random() * gearPool.length)];

  return {
    credits: 350 + Math.floor(Math.random() * 250),
    items: [
      {
        instanceId: crypto.randomUUID(),
        itemId: vPick.itemId,
        tier: vPick.tier,
        quantity: 1,
        starterBound: false,
      },
      {
        instanceId: crypto.randomUUID(),
        itemId: gPick.itemId,
        tier: gPick.tier,
        quantity: 1,
        starterBound: false,
      },
      {
        instanceId: crypto.randomUUID(),
        itemId: Math.random() < 0.5 ? 'med_stim' : 'shield_cell',
        tier: 1,
        quantity: 1,
        starterBound: false,
      },
      null,
      null,
      null,
    ],
  };
}

export function spawnInitialVaultContainers(sim: SimState): void {
  for (const vz of sim.vaultZones) {
    const id = `vault_${vz.id}`;
    const rolled = rollVaultLoot();
    sim.containers.set(id, {
      id,
      kind: 'VAULT',
      x: vz.x,
      z: vz.z,
      floor: 0,
      credits: rolled.credits,
      items: rolled.items,
      dirtyForViewers: false,
    });
  }
}

export function restockVaultContainers(sim: SimState): void {
  for (const vz of sim.vaultZones) {
    const id = `vault_${vz.id}`;
    const rolled = rollVaultLoot();
    sim.containers.set(id, {
      id,
      kind: 'VAULT',
      x: vz.x,
      z: vz.z,
      floor: 0,
      credits: rolled.credits,
      items: rolled.items,
      dirtyForViewers: true,
    });
  }
}

export function createDeathBox(
  sim: SimState,
  x: number,
  z: number,
  credits: number,
  items: Array<InventoryItemInstance | null>,
  prefix: string,
  floor = 0
): void {
  const id = sim.nextEntityId(prefix);
  sim.containers.set(id, {
    id,
    kind: 'DEATH_BOX',
    x,
    z,
    floor,
    credits,
    items,
    dirtyForViewers: false,
  });
}

export function pruneEmptyDeathBoxes(sim: SimState): void {
  for (const [id, cont] of sim.containers) {
    if (cont.kind !== 'DEATH_BOX') continue;
    if (cont.credits > 0 || cont.items.some((i) => i !== null)) continue;
    let hasViewer = false;
    for (const p of sim.players.values()) {
      if (p.alive && p.openContainerId === id) {
        hasViewer = true;
        break;
      }
    }
    if (!hasViewer) {
      sim.containers.delete(id);
    }
  }
}

export function cancelPlayerChannel(p: PlayerSession): void {
  p.channelType = 'NONE';
  p.channelRemainingMs = 0;
  p.channelTotalMs = 0;
  p.pendingConsumableId = null;
  p.pendingCacheItemId = null;
  p.pendingTransitId = null;
  p.pendingTransitFloor = null;
}

export function setPlayerLoadoutSlot(
  p: PlayerSession,
  slot: LoadoutSlotKey,
  item: InventoryItemInstance | null
): void {
  setLoadoutSlot(p.loadout, slot, item);
  if (slot === 'weapon0') {
    p.weaponRuntimes[0] = buildWeaponRuntime(item);
    if (p.activeWeaponSlot === 0) {
      p.reloading = false;
      p.reloadRemainingMs = 0;
    }
  } else if (slot === 'weapon1') {
    p.weaponRuntimes[1] = buildWeaponRuntime(item);
    if (p.activeWeaponSlot === 1) {
      p.reloading = false;
      p.reloadRemainingMs = 0;
    }
  } else if (slot === 'subdermal') {
    const newMax = getSubdermalMaxShield(p.loadout);
    p.maxShield = newMax;
    p.shield = Math.min(p.shield, newMax);
    p.timeSinceDamageMs = 0; // Reset 5s regen delay
  }
  p.inventoryDirty = true;
}

function insertItemIntoBackpack(
  backpack: InventoryItemInstance[],
  item: InventoryItemInstance,
  targetPos?: { gridX: number; gridY: number; rotated?: boolean }
): boolean {
  return insertIntoGridBackpack(
    backpack,
    BACKPACK_GRID_COLS,
    BACKPACK_GRID_ROWS,
    item,
    targetPos
  );
}

function findBackpackIndex(
  backpack: InventoryItemInstance[],
  packet: ClientActionPacket
): number {
  if (packet.instanceId) {
    return backpack.findIndex((i) => i.instanceId === packet.instanceId);
  }
  if (
    packet.fromSlot !== undefined &&
    Number.isInteger(packet.fromSlot) &&
    packet.fromSlot >= 0 &&
    packet.fromSlot < backpack.length
  ) {
    return packet.fromSlot;
  }
  return -1;
}

export function completePlayerChannel(sim: SimState, p: PlayerSession): void {
  const type = p.channelType;
  if (type === 'MED_STIM' && p.pendingConsumableId !== null) {
    const idx = p.backpack.findIndex((i) => i.instanceId === p.pendingConsumableId);
    const item = idx !== -1 ? p.backpack[idx] : undefined;
    if (item && item.itemId === 'med_stim') {
      p.hp = Math.min(p.maxHp, p.hp + MED_STIM_HEAL_HP);
      item.quantity--;
      if (item.quantity <= 0) p.backpack.splice(idx, 1);
      p.inventoryDirty = true;
    }
  } else if (type === 'SHIELD_CELL' && p.pendingConsumableId !== null) {
    const idx = p.backpack.findIndex((i) => i.instanceId === p.pendingConsumableId);
    const item = idx !== -1 ? p.backpack[idx] : undefined;
    if (item && item.itemId === 'shield_cell') {
      p.shield = Math.min(p.maxShield, p.shield + SHIELD_CELL_RESTORE);
      item.quantity--;
      if (item.quantity <= 0) p.backpack.splice(idx, 1);
      p.inventoryDirty = true;
    }
  } else if (type === 'NEURAL_CACHE' && p.pendingCacheItemId !== null) {
    const idx = p.backpack.findIndex((i) => i.instanceId === p.pendingCacheItemId);
    const item = idx !== -1 ? p.backpack[idx] : undefined;
    if (item && !isWeaponItem(item.itemId)) {
      const prev = p.neuralCache;
      p.backpack.splice(idx, 1);
      p.neuralCache = stripGridPlacement(item);
      if (prev) {
        if (!insertItemIntoBackpack(p.backpack, { ...prev })) {
          // Put swapped-out cache item on floor if grid full
          const lootId = sim.nextEntityId('loot');
          sim.loots.set(lootId, {
            id: lootId,
            item: { ...prev },
            credits: 0,
            x: p.x,
            z: p.z,
            floor: p.floor,
          });
        }
      }
      p.inventoryDirty = true;
    }
  } else if (type === 'FLOOR_TRANSIT') {
    sim.completeTransit(p);
  }
  cancelPlayerChannel(p);
}

export function handlePlayerAction(
  sim: SimState,
  playerId: string,
  packet: ClientActionPacket
): void {
  const p = sim.players.get(playerId);
  if (!p || !p.alive) return;

  switch (packet.action) {
    case 'INTERACT_LOOT': {
      let targetLoot = null;
      let bestDist = 2.8;
      for (const loot of sim.loots.values()) {
        if (loot.floor !== p.floor) continue;
        const d = Math.hypot(loot.x - p.x, loot.z - p.z);
        if (d <= bestDist && (!packet.targetEntityId || packet.targetEntityId === loot.id)) {
          bestDist = d;
          targetLoot = loot;
        }
      }
      if (targetLoot) {
        if (targetLoot.item) {
          if (!insertItemIntoBackpack(p.backpack, { ...targetLoot.item })) {
            return; // Backpack full
          }
          p.inventoryDirty = true;
        }
        p.credits += targetLoot.credits;
        sim.loots.delete(targetLoot.id);
      }
      break;
    }

    case 'OPEN_CONTAINER': {
      let target = null;
      let bestDist = 3.5;
      for (const c of sim.containers.values()) {
        if (c.floor !== p.floor) continue;
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d <= bestDist && (!packet.targetEntityId || packet.targetEntityId === c.id)) {
          bestDist = d;
          target = c;
        }
      }
      if (target) {
        p.openContainerId = target.id;
        target.dirtyForViewers = true;
      }
      break;
    }

    case 'CLOSE_CONTAINER': {
      p.openContainerId = null;
      break;
    }

    case 'TAKE_FROM_CONTAINER': {
      const cid = packet.targetEntityId ?? p.openContainerId;
      if (!cid) return;
      const c = sim.containers.get(cid);
      if (!c || c.floor !== p.floor || Math.hypot(c.x - p.x, c.z - p.z) > 3.5) return;

      if (packet.fromSlot === -1) {
        if (c.credits > 0) {
          p.credits += c.credits;
          c.credits = 0;
          c.dirtyForViewers = true;
        }
        return;
      }

      const idx = packet.fromSlot ?? -1;
      if (!Number.isInteger(idx) || idx < 0 || idx >= c.items.length) return;
      const item = c.items[idx];
      if (!item) return;
      const targetPos =
        packet.gridX !== undefined && packet.gridY !== undefined
          ? { gridX: packet.gridX, gridY: packet.gridY, rotated: Boolean(packet.rotated) }
          : undefined;
      if (insertItemIntoBackpack(p.backpack, { ...item }, targetPos)) {
        c.items[idx] = null;
        c.dirtyForViewers = true;
        p.inventoryDirty = true;
      }
      break;
    }

    case 'MOVE_GRID_ITEM': {
      if (
        !packet.instanceId ||
        packet.gridX === undefined ||
        packet.gridY === undefined
      ) {
        return;
      }
      if (
        moveItemInGrid(
          p.backpack,
          BACKPACK_GRID_COLS,
          BACKPACK_GRID_ROWS,
          packet.instanceId,
          packet.gridX,
          packet.gridY,
          Boolean(packet.rotated)
        )
      ) {
        p.inventoryDirty = true;
      }
      break;
    }

    case 'USE_CONSUMABLE': {
      if (p.channelType !== 'NONE') return;
      let idx = findBackpackIndex(p.backpack, packet);
      if (idx === -1 && packet.consumableKind) {
        const wantedId = packet.consumableKind === 'MED_STIM' ? 'med_stim' : 'shield_cell';
        idx = p.backpack.findIndex((i) => i.itemId === wantedId);
      }
      if (idx === -1) return;
      const item = p.backpack[idx];
      if (item.itemId === 'med_stim') {
        p.channelType = 'MED_STIM';
        p.channelTotalMs = MED_STIM_CHANNEL_SEC * 1000;
        p.channelRemainingMs = p.channelTotalMs;
        p.pendingConsumableId = item.instanceId;
      } else if (item.itemId === 'shield_cell') {
        p.channelType = 'SHIELD_CELL';
        p.channelTotalMs = SHIELD_CELL_CHANNEL_SEC * 1000;
        p.channelRemainingMs = p.channelTotalMs;
        p.pendingConsumableId = item.instanceId;
      }
      break;
    }

    case 'EQUIP_FROM_BACKPACK': {
      const idx = findBackpackIndex(p.backpack, packet);
      const target = packet.targetLoadoutSlot;
      if (idx === -1 || !target) return;
      const item = p.backpack[idx];
      if (!isItemValidForSlot(item.itemId, target)) return;

      const prior = getLoadoutSlot(p.loadout, target);
      p.backpack.splice(idx, 1);
      if (prior) {
        if (!insertItemIntoBackpack(p.backpack, stripGridPlacement(prior))) {
          // Revert if swapped item cannot fit in remaining grid space
          p.backpack.push(item);
          return;
        }
      }
      setPlayerLoadoutSlot(p, target, stripGridPlacement(item));
      break;
    }

    case 'UNEQUIP_TO_BACKPACK': {
      const target = packet.targetLoadoutSlot;
      if (!target) return;
      const current = getLoadoutSlot(p.loadout, target);
      if (!current) return;
      const targetPos =
        packet.gridX !== undefined && packet.gridY !== undefined
          ? { gridX: packet.gridX, gridY: packet.gridY, rotated: Boolean(packet.rotated) }
          : undefined;
      if (!insertItemIntoBackpack(p.backpack, { ...current }, targetPos)) return;
      setPlayerLoadoutSlot(p, target, null);
      break;
    }

    case 'MOVE_TO_CACHE': {
      const idx = findBackpackIndex(p.backpack, packet);
      if (idx === -1) return;
      const item = p.backpack[idx];
      // Locked anti-cheese rule: weapons cannot be placed in Neural Cache
      if (isWeaponItem(item.itemId)) return;
      if (p.channelType !== 'NONE') return;

      p.channelType = 'NEURAL_CACHE';
      p.channelTotalMs = NEURAL_CACHE_CHANNEL_SEC * 1000;
      p.channelRemainingMs = p.channelTotalMs;
      p.pendingCacheItemId = item.instanceId;
      break;
    }

    case 'REMOVE_FROM_CACHE': {
      if (!p.neuralCache) return;
      const targetPos =
        packet.gridX !== undefined && packet.gridY !== undefined
          ? { gridX: packet.gridX, gridY: packet.gridY, rotated: Boolean(packet.rotated) }
          : undefined;
      if (!insertItemIntoBackpack(p.backpack, { ...p.neuralCache }, targetPos)) return;
      p.neuralCache = null;
      p.inventoryDirty = true;
      break;
    }

    case 'DROP_ITEM': {
      const idx = findBackpackIndex(p.backpack, packet);
      if (idx === -1) return;
      const [item] = p.backpack.splice(idx, 1);
      p.inventoryDirty = true;
      const lootId = sim.nextEntityId('loot');
      sim.loots.set(lootId, {
        id: lootId,
        item: stripGridPlacement(item),
        credits: 0,
        x: p.x + Math.cos(p.aimYaw) * 0.8,
        z: p.z + Math.sin(p.aimYaw) * 0.8,
        floor: p.floor,
      });
      break;
    }

    case 'TOGGLE_DOOR': {
      sim.toggleDoor(p, packet.targetEntityId);
      break;
    }

    case 'USE_TRANSIT': {
      sim.startTransit(p, packet.targetEntityId, packet.toSlot);
      break;
    }
  }
}
