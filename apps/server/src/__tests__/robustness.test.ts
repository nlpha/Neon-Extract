import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { encode } from '@msgpack/msgpack';
import type {
  MapDefinition,
  PlayerProfileDTO,
} from '@neon-extract/shared';
import { WebSocket } from 'ws';
import { GameServer } from '../net/GameServer.js';
import { SimulationWorld } from '../sim/SimulationWorld.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mapPath = path.resolve(__dirname, '../../../../assets/maps/sector09_v1.json');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('Robustness: malformed HTTP JSON, NaN market quantity, double deploy ticket reuse, malformed MsgPack, extreme inputs & dispose', async () => {
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf-8')) as MapDefinition;
  const server = await GameServer.create(map, ':memory:');
  let ws: WebSocket | null = null;

  try {
    const port = await server.listen(0);
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Malformed HTTP JSON returns 400 (not 500)
    const badJsonRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badJsonRes.status, 400);

    // Auth valid guest & seed credits
    const authRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(authRes.status, 200);
    const auth = (await authRes.json()) as { guestToken: string; profile: PlayerProfileDTO };

    await server.db.commitExtract(auth.profile.guestId, 2000, auth.profile.loadout, [], null);

    // 2. POST /api/market/buy with invalid/NaN quantity returns 400 & preserves credits
    const badQtyRes = await fetch(`${baseUrl}/api/market/buy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.guestToken}`,
      },
      body: JSON.stringify({ offerId: 'mkt_med_stim', quantity: 'NaN' }),
    });
    assert.equal(badQtyRes.status, 400);

    const negQtyRes = await fetch(`${baseUrl}/api/market/buy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.guestToken}`,
      },
      body: JSON.stringify({ offerId: 'mkt_med_stim', quantity: -3 }),
    });
    assert.equal(negQtyRes.status, 400);

    // Buy & equip a Kestrel AR before testing double-deploy
    const buyRes = await fetch(`${baseUrl}/api/market/buy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.guestToken}`,
      },
      body: JSON.stringify({ offerId: 'mkt_kestrel_t1', quantity: 1 }),
    });
    assert.equal(buyRes.status, 200);
    const profAfterBuy = (await buyRes.json()) as PlayerProfileDTO;
    assert.equal(profAfterBuy.credits, 1200);

    const gun = profAfterBuy.stash.find((i) => i?.itemId === 'kestrel_ar')!;
    const eqRes = await fetch(`${baseUrl}/api/stash/equip`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.guestToken}`,
      },
      body: JSON.stringify({ instanceId: gun.instanceId, targetSlot: 'weapon0' }),
    });
    assert.equal(eqRes.status, 200);

    // 3. Double /api/deploy before connecting WS reuses pending ticket & keeps equipped gear
    const dep1 = await fetch(`${baseUrl}/api/deploy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.guestToken}`,
      },
      body: JSON.stringify({ callsign: 'Double1' }),
    });
    assert.equal(dep1.status, 200);
    const d1 = (await dep1.json()) as { raidTicket: string; wsUrl: string };

    const dep2 = await fetch(`${baseUrl}/api/deploy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.guestToken}`,
      },
      body: JSON.stringify({ callsign: 'Double2' }),
    });
    assert.equal(dep2.status, 200);
    const d2 = (await dep2.json()) as { raidTicket: string; wsUrl: string };
    assert.notEqual(d1.raidTicket, d2.raidTicket);

    ws = new WebSocket(d2.wsUrl);
    ws.binaryType = 'arraybuffer';
    let joinedPlayerId = '';
    let hasKestrel = false;

    await new Promise<void>((resolve, reject) => {
      ws!.on('error', reject);
      ws!.on('open', () => {
        // 4. Malformed MsgPack frames do not crash server
        ws!.send(encode(null));
        ws!.send(encode({ notType: 123 }));
        ws!.send(encode({ type: 'JOIN', raidTicket: d2.raidTicket }));
      });
      ws!.on('message', (data: Buffer | ArrayBuffer) => {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        // Quick check via decode
        void import('@msgpack/msgpack').then(({ decode }) => {
          const pkt = decode(buf) as { type: string; selfEntityId?: string; loadout?: PlayerProfileDTO['loadout'] };
          if (pkt.type === 'JOIN_ACK') {
            joinedPlayerId = pkt.selfEntityId ?? '';
          } else if (pkt.type === 'INVENTORY_SYNC') {
            hasKestrel = pkt.loadout?.weapons[0]?.itemId === 'kestrel_ar';
            if (joinedPlayerId) resolve();
          }
        });
      });
    });

    assert.ok(joinedPlayerId.length > 0);
    assert.equal(hasKestrel, true, 'Equipped Kestrel AR must survive double /api/deploy');

    // 5. Extreme aimYaw, invalid activeWeaponSlot, NaN renderedSnapshotTick do not hang/crash
    ws.send(
      encode({
        type: 'INPUT',
        seq: 1,
        renderedSnapshotTick: Number.NaN,
        moveX: Number.POSITIVE_INFINITY,
        moveZ: 0,
        aimYaw: 1e9,
        firing: true,
        reloading: false,
        useOS: false,
        useLegs: false,
        cancelChannel: false,
        activeWeaponSlot: 99,
      })
    );
    await sleep(150);

    const sim = server.instances.getInstances()[0];
    const player = sim.getPlayer(joinedPlayerId);
    assert.ok(player && player.alive);
    assert.ok(player.aimYaw > -Math.PI && player.aimYaw <= Math.PI);
    assert.equal(player.activeWeaponSlot, 0, 'Invalid activeWeaponSlot must be ignored');

    // 6. SimulationWorld.dispose() is idempotent and cleans up cleanly
    const standaloneSim = await SimulationWorld.create(map, 'dispose-test');
    standaloneSim.stepTick();
    standaloneSim.dispose();
    standaloneSim.dispose();

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
  } finally {
    ws?.terminate();
    await server.close();
  }
});
