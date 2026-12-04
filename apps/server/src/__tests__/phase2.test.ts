import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decode, encode } from '@msgpack/msgpack';
import {
  LATE_JOIN_LOCK_SEC,
  VAULT_RESTOCK_AT_SEC,
  type ClientActionPacket,
  type ClientInputPacket,
  type ContainerSyncPacket,
  type InventoryItemInstance,
  type InventorySyncPacket,
  type MapDefinition,
  type MarketOfferDTO,
  type PlayerProfileDTO,
  type RaidLifecyclePacket,
  type ServerJoinAckPacket,
  type ServerPacket,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { WebSocket } from 'ws';
import { GameServer } from '../net/GameServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mapPath = path.resolve(__dirname, '../../../../assets/maps/sector09_v1.json');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface P2Client {
  id: string;
  instanceId: string;
  guestToken: string;
  guestId: string;
  ws: WebSocket;
  closedCode: number | null;
  latestSnap: ServerSnapshotPacket | null;
  latestInv: InventorySyncPacket | null;
  latestCont: ContainerSyncPacket | null;
  raidEvents: RaidLifecyclePacket[];
  seq: number;
}

async function authGuest(baseUrl: string): Promise<{ guestToken: string; profile: PlayerProfileDTO }> {
  const res = await fetch(`${baseUrl}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as { guestToken: string; profile: PlayerProfileDTO };
}

async function connectClientWithToken(
  baseUrl: string,
  guestToken: string,
  guestId: string,
  callsign: string
): Promise<P2Client> {
  const depRes = await fetch(`${baseUrl}/api/deploy`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guestToken}`,
    },
    body: JSON.stringify({ callsign }),
  });
  assert.equal(depRes.status, 200);
  const { wsUrl, raidTicket } = (await depRes.json()) as { wsUrl: string; raidTicket: string };

  const ws = new WebSocket(wsUrl);
  ws.binaryType = 'arraybuffer';

  const c: P2Client = {
    id: '',
    instanceId: '',
    guestToken,
    guestId,
    ws,
    closedCode: null,
    latestSnap: null,
    latestInv: null,
    latestCont: null,
    raidEvents: [],
    seq: 0,
  };

  ws.on('close', (code) => {
    c.closedCode = code;
  });

  await new Promise<void>((resolve, reject) => {
    ws.on('error', reject);
    ws.on('open', () => ws.send(encode({ type: 'JOIN', raidTicket })));
    ws.on('message', (data: Buffer | ArrayBuffer) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const pkt = decode(buf) as ServerPacket;
      if (pkt.type === 'JOIN_ACK') {
        const ack = pkt as ServerJoinAckPacket;
        c.id = ack.selfEntityId;
        c.instanceId = ack.instanceId;
        resolve();
      } else if (pkt.type === 'PING') {
        ws.send(encode({ type: 'PONG', pingId: pkt.pingId }));
      } else if (pkt.type === 'SNAPSHOT') {
        c.latestSnap = pkt;
      } else if (pkt.type === 'INVENTORY_SYNC') {
        c.latestInv = pkt;
      } else if (pkt.type === 'CONTAINER_SYNC') {
        c.latestCont = pkt;
      } else if (pkt.type === 'RAID_EVENT') {
        c.raidEvents.push(pkt);
      }
    });
  });

  return c;
}

function sendInput(c: P2Client, overrides: Partial<Omit<ClientInputPacket, 'type' | 'seq'>> = {}): void {
  c.seq++;
  const pkt: ClientInputPacket = {
    type: 'INPUT',
    seq: c.seq,
    renderedSnapshotTick: c.latestSnap?.tick ?? 1,
    moveX: 0,
    moveZ: 0,
    aimYaw: 0,
    firing: false,
    reloading: false,
    useOS: false,
    useLegs: false,
    cancelChannel: false,
    activeWeaponSlot: 0,
    ...overrides,
  };
  c.ws.send(encode(pkt));
}

function sendAction(c: P2Client, pkt: ClientActionPacket): void {
  c.ws.send(encode(pkt));
}

test('Phase 2: Worker SQLite Stash, Overflow, Market, Vaults, Neural Cache, Death Box, Combat-Log & Overlapping Instances', async () => {
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf-8')) as MapDefinition;
  const server = await GameServer.create(map, ':memory:');
  const activeWs: WebSocket[] = [];

  try {
    const port = await server.listen(0);
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Guest Auth starts with 0 Cr, 32 Stash slots, empty 6x5 grid Backpack
    const g1 = await authGuest(baseUrl);
    assert.equal(g1.profile.credits, 0);
    assert.equal(g1.profile.stash.length, 32);
    assert.equal(g1.profile.raidBackpack.length, 0);

    // Market returns permanent + 2 rotating Tier-3 offers (never Tier-4)
    const mktRes = await fetch(`${baseUrl}/api/market`);
    const mkt = (await mktRes.json()) as { stock: MarketOfferDTO[]; rotatesAtUnixMs: number };
    assert.ok(mkt.stock.some((o) => o.isRotatingStock && o.tier === 3));
    assert.ok(mkt.stock.every((o) => o.tier <= 3));

    // Seed 2000 Cr, buy Kestrel AR (4x2), test 6x5 grid packing/rotation, and test selling guns
    await server.db.commitExtract(
      g1.profile.guestId,
      2000,
      g1.profile.loadout,
      [
        {
          instanceId: 'val_1',
          itemId: 'corp_ledger_shard',
          tier: 2,
          quantity: 1,
          starterBound: false,
        },
      ],
      null
    );

    const buyRes = await fetch(`${baseUrl}/api/market/buy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${g1.guestToken}`,
      },
      body: JSON.stringify({ offerId: 'mkt_kestrel_t1', quantity: 1 }),
    });
    assert.equal(buyRes.status, 200);
    let prof = (await buyRes.json()) as PlayerProfileDTO;
    assert.equal(prof.credits, 1200);

    // Pack Kestrel AR (4x2) into 6x5 backpack at (0, 0), rotate to (4, 0) 2x4, move back to Stash, then SELL the gun
    const kestrelSlot = prof.stash.findIndex((i) => i?.itemId === 'kestrel_ar');
    assert.ok(kestrelSlot !== -1);
    const kestrelId = prof.stash[kestrelSlot]!.instanceId;

    const packRes = await fetch(`${baseUrl}/api/stash/move-to-backpack`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${g1.guestToken}`,
      },
      body: JSON.stringify({ stashSlot: kestrelSlot, gridX: 0, gridY: 0, rotated: false }),
    });
    assert.equal(packRes.status, 200);

    const rotRes = await fetch(`${baseUrl}/api/stash/move-backpack-item`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${g1.guestToken}`,
      },
      body: JSON.stringify({ instanceId: kestrelId, gridX: 4, gridY: 0, rotated: true }),
    });
    assert.equal(rotRes.status, 200);
    prof = (await rotRes.json()) as PlayerProfileDTO;
    assert.equal(prof.raidBackpack[0]?.rotated, true);
    assert.equal(prof.raidBackpack[0]?.gridX, 4);

    // Sell gun directly from stash/backpack
    const sellGunRes = await fetch(`${baseUrl}/api/stash/sell`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${g1.guestToken}`,
      },
      body: JSON.stringify({ instanceId: kestrelId }),
    });
    assert.equal(sellGunRes.status, 200);
    const sellGunJson = (await sellGunRes.json()) as {
      creditsAdded: number;
      newCredits: number;
      profile: PlayerProfileDTO;
    };
    assert.equal(sellGunJson.creditsAdded, 420);
    assert.equal(sellGunJson.newCredits, 1620);

    // Sell All Valuables
    const sellRes = await fetch(`${baseUrl}/api/stash/sell-valuables`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${g1.guestToken}` },
      body: JSON.stringify({}),
    });
    const sellJson = (await sellRes.json()) as { creditsAdded: number; newCredits: number; profile: PlayerProfileDTO };
    assert.ok(sellJson.creditsAdded > 0);
    prof = sellJson.profile;

    // 2. Test Extraction Overflow blocks /api/deploy with 409 until resolved
    const fullLoadout = prof.loadout;
    const fillerItems: InventoryItemInstance[] = Array.from({ length: 33 }, (_, i) => ({
      instanceId: `ov_item_${i}`,
      itemId: 'data_shard_encrypted',
      tier: 1,
      quantity: 1,
      starterBound: false,
    }));
    // Fill stash and overflow
    await server.db.commitExtract(
      g1.profile.guestId,
      0,
      fullLoadout,
      fillerItems.slice(0, 8),
      null
    );
    // Add 26 more to exceed 32 slots
    for (let k = 8; k < 33; k += 8) {
      await server.db.commitExtract(
        g1.profile.guestId,
        0,
        fullLoadout,
        fillerItems.slice(k, k + 8),
        null
      );
    }

    const blockedDep = await fetch(`${baseUrl}/api/deploy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${g1.guestToken}`,
      },
      body: JSON.stringify({ callsign: 'Blocked' }),
    });
    assert.equal(blockedDep.status, 409, 'Deploy must be blocked with 409 when stashOverflow > 0');

    // Clear overflow via SELL & sell-valuables
    const profRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${g1.guestToken}` },
    });
    prof = (await profRes.json()) as PlayerProfileDTO;
    assert.ok(prof.stashOverflow.length > 0);
    for (const ov of prof.stashOverflow) {
      const r = await fetch(`${baseUrl}/api/stash/resolve-overflow`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${g1.guestToken}`,
        },
        body: JSON.stringify({ instanceId: ov.instanceId, action: 'SELL' }),
      });
      assert.equal(r.status, 200);
    }
    await fetch(`${baseUrl}/api/stash/sell-valuables`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${g1.guestToken}` },
      body: JSON.stringify({}),
    });

    // 3. Deploy guest g1 (empty loadout -> auto Starter Kit) & guest g2
    const g2 = await authGuest(baseUrl);
    const c1 = await connectClientWithToken(baseUrl, g1.guestToken, g1.profile.guestId, 'Runner1');
    const c2 = await connectClientWithToken(baseUrl, g2.guestToken, g2.profile.guestId, 'Runner2');
    activeWs.push(c1.ws, c2.ws);

    await sleep(250);
    assert.ok(c1.latestInv, 'Client 1 receives INVENTORY_SYNC on join');
    assert.equal(c1.latestInv.loadout.weapons[0]?.starterBound, true);
    assert.equal(c1.latestInv.backpack.filter(Boolean).length, 2, 'Starter Kit packs 2 consumables');

    const sim = server.instances.getInstances()[0];
    const p1 = sim.getPlayer(c1.id)!;
    const p2 = sim.getPlayer(c2.id)!;
    p1.spawnProtectMs = 0;
    p2.spawnProtectMs = 0;

    // 4. Test R&D Vault container open + take item + Neural Cache (reject weapon, cancel on move, complete in 2s)
    const vaultZone = map.zones.find((z) => z.type === 'RD_VAULT')!;
    p1.body.setTranslation({ x: vaultZone.x, y: vaultZone.z }, true);
    p1.x = vaultZone.x;
    p1.z = vaultZone.z;
    await sleep(100);

    sendAction(c1, { type: 'ACTION', action: 'OPEN_CONTAINER', targetEntityId: `vault_${vaultZone.id}` });
    await sleep(150);
    assert.ok(c1.latestCont, 'Should receive CONTAINER_SYNC for R&D Vault');
    assert.ok(c1.latestCont.items.some(Boolean), 'Vault should contain loot items');

    // Take slot 0 (valuable) into explicit grid position (0, 2)
    sendAction(c1, {
      type: 'ACTION',
      action: 'TAKE_FROM_CONTAINER',
      fromSlot: 0,
      gridX: 0,
      gridY: 2,
      rotated: false,
    });
    await sleep(150);

    const valItem = c1.latestInv!.backpack.find(
      (i) => i && (i.itemId.includes('shard') || i.itemId === 'blacktech_cipher')
    );
    assert.ok(valItem, 'Valuable from vault should be in backpack');
    assert.equal(valItem.gridX, 0);
    assert.equal(valItem.gridY, 2);

    // Test MOVE_GRID_ITEM in-raid (columns 2..5 are guaranteed free before taking slot 1)
    sendAction(c1, {
      type: 'ACTION',
      action: 'MOVE_GRID_ITEM',
      instanceId: valItem.instanceId,
      gridX: 2,
      gridY: 0,
      rotated: false,
    });
    await sleep(120);
    const movedVal = c1.latestInv!.backpack.find((i) => i?.instanceId === valItem.instanceId);
    assert.equal(movedVal?.gridX, 2);

    // Now take slot 1 (gear) auto-fit
    sendAction(c1, { type: 'ACTION', action: 'TAKE_FROM_CONTAINER', fromSlot: 1 });
    await sleep(150);

    // Move p1 to safe alcove behind b_n_1 so patrolling drones don't interrupt channel
    p1.body.setTranslation({ x: -16, y: -57 }, true);
    p1.x = -16;
    p1.z = -57;
    p1.hp = 60;
    await sleep(120);

    // Weapon slot cannot go into Neural Cache
    const bpWeapon = c1.latestInv!.backpack.find(
      (i) => i && ['kestrel_ar', 'helios_rail', 'vx9_smg'].includes(i.itemId)
    );
    if (bpWeapon) {
      sendAction(c1, {
        type: 'ACTION',
        action: 'MOVE_TO_CACHE',
        instanceId: bpWeapon.instanceId,
      });
      await sleep(120);
      assert.equal(c1.latestSnap!.self.channelType, 'NONE', 'Weapons must be rejected from Neural Cache');
    }

    // Move cancels NEURAL_CACHE channel
    sendAction(c1, {
      type: 'ACTION',
      action: 'MOVE_TO_CACHE',
      instanceId: valItem.instanceId,
    });
    await sleep(150);
    assert.equal(c1.latestSnap!.self.channelType, 'NEURAL_CACHE');
    sendInput(c1, { moveX: 1, moveZ: 0 });
    await sleep(150);
    assert.equal(c1.latestSnap!.self.channelType, 'NONE', 'Movement must cancel Neural Cache channel');

    // Complete 2s NEURAL_CACHE channel standing still
    sendInput(c1, { moveX: 0, moveZ: 0 });
    await sleep(80);
    sendAction(c1, {
      type: 'ACTION',
      action: 'MOVE_TO_CACHE',
      instanceId: valItem.instanceId,
    });
    await sleep(2250);
    assert.ok(c1.latestInv!.neuralCache, 'Neural Cache should hold secured valuable after 2s channel');

    // Test Med-Stim consumable channel heals +40 HP
    sendAction(c1, { type: 'ACTION', action: 'USE_CONSUMABLE', consumableKind: 'MED_STIM' });
    await sleep(150);
    assert.equal(c1.latestSnap!.self.channelType, 'MED_STIM');
    await sleep(2100);
    assert.equal(p1.hp, 100, 'Med-Stim should heal 60 -> 100 HP');

    // 5. Test 7:30 Vault Restock event
    sim.forceSectorTimeRemaining(VAULT_RESTOCK_AT_SEC + 0.1);
    await sleep(200);
    assert.ok(
      c1.raidEvents.some((e) => e.event === 'VAULT_RESTOCKED'),
      'Players receive VAULT_RESTOCKED at 7:30 midpoint'
    );

    // 6. Test 1-session-per-UUID duplicate tab kick & reconnect
    const c1Dup = await connectClientWithToken(baseUrl, g1.guestToken, g1.profile.guestId, 'Runner1Dup');
    activeWs.push(c1Dup.ws);
    await sleep(150);
    assert.equal(c1.closedCode, 4002, 'Old WebSocket must be kicked when same Guest UUID connects');
    assert.equal(c1Dup.id, c1.id, 'Duplicate tab reattaches to same live Proxy entity');

    // 7. Test 10s Combat-Log Linger + Death Box + Neural Cache survival through death
    c1Dup.ws.close();
    await sleep(200);
    const lingeringP1 = sim.getPlayer(c1.id);
    assert.ok(lingeringP1 && lingeringP1.alive && lingeringP1.combatLogLingerMs !== null, 'Disconnected Proxy lingers for 10s');

    // Place p2 next to lingering p1 and kill p1
    p2.body.setTranslation({ x: lingeringP1.x - 4, y: lingeringP1.z }, true);
    p2.x = lingeringP1.x - 4;
    p2.z = lingeringP1.z;
    lingeringP1.hp = 10;
    lingeringP1.shield = 0;
    await sleep(120);

    for (let i = 0; i < 6; i++) {
      sendInput(c2, { aimYaw: 0, firing: true });
      await sleep(60);
    }
    await sleep(250);
    assert.equal(sim.getPlayer(c1.id), undefined, 'Killed lingering Proxy is removed');

    // Verify g1 kept Neural Cache item in Stash after death!
    const g1AfterDeathRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${g1.guestToken}` },
    });
    const g1AfterDeath = (await g1AfterDeathRes.json()) as PlayerProfileDTO;
    assert.ok(
      g1AfterDeath.stash.some((x) => x?.itemId === c1.latestInv!.neuralCache!.itemId),
      'Neural Cache item must survive death into Stash'
    );

    // 8. Test 2-minute late-join lock spins up 2nd overlapping instance & tick budget < 20ms
    sim.forceSectorTimeRemaining(LATE_JOIN_LOCK_SEC - 10);
    const g3 = await authGuest(baseUrl);
    const c3 = await connectClientWithToken(baseUrl, g3.guestToken, g3.profile.guestId, 'Runner3');
    activeWs.push(c3.ws);
    await sleep(250);
    assert.notEqual(c3.instanceId, c2.instanceId, 'Late-joiner must route to freshly spun-up Sector 09 instance');
    assert.equal(server.instances.getInstances().length, 2, '2 overlapping instances active');

    const healthRes = await fetch(`${baseUrl}/health`);
    const health = (await healthRes.json()) as {
      ok: boolean;
      instances: number;
      avgTickMs: number;
      maxTickMs: number;
    };
    assert.equal(health.ok, true);
    assert.equal(health.instances, 2);
    assert.ok(health.avgTickMs < 20, `2-instance avgTickMs=${health.avgTickMs} exceeded 20ms`);
    assert.ok(health.maxTickMs < 20, `2-instance maxTickMs=${health.maxTickMs} exceeded 20ms`);
  } finally {
    for (const ws of activeWs) ws.terminate();
    await server.close();
  }
});
