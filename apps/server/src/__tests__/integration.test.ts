import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, encode } from '@msgpack/msgpack';
import {
  decodeDoorBits,
  generateOuterLayerMap,
  type ClientActionPacket,
  type ClientInputPacket,
  type PlayerProfileDTO,
  type RaidLifecyclePacket,
  type ServerJoinAckPacket,
  type ServerPacket,
  type ServerSnapshotPacket,
} from '@neon-extract/shared';
import { WebSocket } from 'ws';
import { GameServer } from '../net/GameServer.js';

interface TestClient {
  id: string;
  guestToken: string;
  guestId: string;
  ws: WebSocket;
  latestSnap: ServerSnapshotPacket | null;
  combatEvents: ServerSnapshotPacket['combatEvents'];
  raidEvents: RaidLifecyclePacket[];
  pingsReceived: number;
  seq: number;
}

async function deployTestClient(
  server: GameServer,
  baseUrl: string,
  osId: 'stock_os' | 'sandevistan_os',
  callsign: string
): Promise<TestClient> {
  const authRes = await fetch(`${baseUrl}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(authRes.status, 200);
  const auth = (await authRes.json()) as { guestToken: string; profile: PlayerProfileDTO };

  if (osId === 'sandevistan_os') {
    // Give credits via extract commit, buy Kestrel AR + Sandevistan OS + Subdermal T2, equip all
    await server.db.commitExtract(
      auth.profile.guestId,
      4000,
      auth.profile.loadout,
      [],
      null
    );
    for (const offerId of ['mkt_kestrel_t1', 'mkt_sandevistan_t1', 'mkt_subdermal_t2']) {
      const buyRes = await fetch(`${baseUrl}/api/market/buy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.guestToken}`,
        },
        body: JSON.stringify({ offerId, quantity: 1 }),
      });
      assert.equal(buyRes.status, 200);
    }
    const profRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${auth.guestToken}` },
    });
    const updatedProfile = (await profRes.json()) as PlayerProfileDTO;
    const gun = updatedProfile.stash.find((x) => x?.itemId === 'kestrel_ar')!;
    const sande = updatedProfile.stash.find((x) => x?.itemId === 'sandevistan_os')!;
    const sub = updatedProfile.stash.find((x) => x?.itemId === 'subdermal_plating')!;

    for (const [instanceId, targetSlot] of [
      [gun.instanceId, 'weapon0'],
      [sande.instanceId, 'neural'],
      [sub.instanceId, 'subdermal'],
    ] as const) {
      const eqRes = await fetch(`${baseUrl}/api/stash/equip`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.guestToken}`,
        },
        body: JSON.stringify({ instanceId, targetSlot }),
      });
      assert.equal(eqRes.status, 200);
    }
  }

  const res = await fetch(`${baseUrl}/api/deploy`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${auth.guestToken}`,
    },
    body: JSON.stringify({ callsign }),
  });
  assert.equal(res.status, 200);
  const { wsUrl, raidTicket } = (await res.json()) as { wsUrl: string; raidTicket: string };

  const ws = new WebSocket(wsUrl);
  ws.binaryType = 'arraybuffer';

  const client: TestClient = {
    id: '',
    guestToken: auth.guestToken,
    guestId: auth.profile.guestId,
    ws,
    latestSnap: null,
    combatEvents: [],
    raidEvents: [],
    pingsReceived: 0,
    seq: 0,
  };

  await new Promise<void>((resolve, reject) => {
    ws.on('error', reject);
    ws.on('open', () => {
      ws.send(encode({ type: 'JOIN', raidTicket }));
    });
    ws.on('message', (data: Buffer | ArrayBuffer) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const pkt = decode(buf) as ServerPacket;
      if (pkt.type === 'JOIN_ACK') {
        const ack = pkt as ServerJoinAckPacket;
        client.id = ack.selfEntityId;
        resolve();
      } else if (pkt.type === 'PING') {
        client.pingsReceived++;
        ws.send(encode({ type: 'PONG', pingId: pkt.pingId }));
      } else if (pkt.type === 'SNAPSHOT') {
        client.latestSnap = pkt;
        if (pkt.combatEvents.length > 0) {
          client.combatEvents.push(...pkt.combatEvents);
        }
      } else if (pkt.type === 'RAID_EVENT') {
        client.raidEvents.push(pkt);
      }
    });
  });

  return client;
}

function sendClientInput(
  c: TestClient,
  overrides: Partial<Omit<ClientInputPacket, 'type' | 'seq'>> = {}
): void {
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('Phase 1 Vertical Slice: 2-client combat, Sandevistan, cover, extraction & tick budget', async () => {
  const map = generateOuterLayerMap({
    seed: 'integration-test',
    corpTheme: 'KUROGANE',
    orientationDeg: 0,
  });
  const server = await GameServer.create(map, ':memory:');
  let clientA: TestClient | null = null;
  let clientB: TestClient | null = null;

  try {
    const port = await server.listen(0);
    const baseUrl = `http://127.0.0.1:${port}`;

    clientA = await deployTestClient(server, baseUrl, 'sandevistan_os', 'Alpha');
    clientB = await deployTestClient(server, baseUrl, 'stock_os', 'Bravo');

    await sleep(250);
    assert.ok(clientA.latestSnap, 'Client A should receive snapshots');
    assert.ok(clientB.latestSnap, 'Client B should receive snapshots');
    const sim = server.instances.getInstances()[0];
    assert.ok(sim.getDroneCount() >= 3, 'AI Drones should be active');

    // 1. Movement
    const startX = clientA.latestSnap.self.x;
    for (let i = 0; i < 6; i++) {
      sendClientInput(clientA, { moveX: 1, moveZ: 0 });
      await sleep(50);
    }
    await sleep(100);
    assert.notEqual(clientA.latestSnap.self.x, startX, 'Client A should move on input');

    // 2. Sandevistan OS activation
    sendClientInput(clientA, { useOS: true });
    await sleep(450);
    assert.ok(
      clientA.latestSnap.self.statusEffects.includes('SANDEVISTAN'),
      'Sandevistan status should activate after windup'
    );
    assert.ok(
      clientA.latestSnap.self.moveSpeedMultiplier >= 1.28,
      `Expected >=1.28 speed multiplier (0.95 Kestrel * 1.35 Sandevistan), got ${clientA.latestSnap.self.moveSpeedMultiplier}`
    );

    // 3. LOW_COVER blocks bullets while open lane hitscan hits
    const pA = sim.getPlayer(clientA.id)!;
    const pB = sim.getPlayer(clientB.id)!;
    pA.spawnProtectMs = 0;
    pB.spawnProtectMs = 0;

    const lowCover = map.blocks.find((b) => b.coverType === 'LOW_COVER')!;
    const offset = Math.max(lowCover.width, lowCover.depth) * 0.5 + 2.0;
    const nx = Math.sin(lowCover.rotationY);
    const nz = Math.cos(lowCover.rotationY);
    const ax = lowCover.x - nx * offset;
    const az = lowCover.z - nz * offset;
    const bx = lowCover.x + nx * offset;
    const bz = lowCover.z + nz * offset;

    pA.body.setTranslation({ x: ax, y: az }, true);
    pA.x = ax;
    pA.z = az;
    pB.body.setTranslation({ x: bx, y: bz }, true);
    pB.x = bx;
    pB.z = bz;
    await sleep(120);

    const hpBeforeCover = pB.hp;
    const shieldBeforeCover = pB.shield;
    sendClientInput(clientA, { aimYaw: Math.atan2(bz - az, bx - ax), firing: true });
    await sleep(200);
    assert.equal(pB.hp, hpBeforeCover, 'LOW_COVER should block bullets');
    assert.equal(pB.shield, shieldBeforeCover, 'LOW_COVER should block shield damage');

    // Open lane on an Extraction Pad clearing
    const extractPad = map.zones.find((z) => z.type === 'EXTRACTION_PAD')!;
    pA.body.setTranslation({ x: extractPad.x - 2.5, y: extractPad.z }, true);
    pA.x = extractPad.x - 2.5;
    pA.z = extractPad.z;
    pB.body.setTranslation({ x: extractPad.x + 2.5, y: extractPad.z }, true);
    pB.x = extractPad.x + 2.5;
    pB.z = extractPad.z;
    clientA.combatEvents.length = 0;
    clientB.combatEvents.length = 0;
    await sleep(160);

    for (let i = 0; i < 8; i++) {
      sendClientInput(clientA, { aimYaw: 0, firing: true });
      await sleep(55);
    }
    await sleep(120);

    assert.ok(
      clientA.combatEvents.some((e) => e.kind === 'HIT_CONFIRM'),
      'Client A should receive HIT_CONFIRM events'
    );
    assert.ok(
      clientB.combatEvents.some((e) => e.kind === 'DAMAGE_TAKEN'),
      'Client B should receive DAMAGE_TAKEN events'
    );
    assert.ok(pB.shield < 50 || pB.hp < 100, 'Client B should take shield/HP damage');

    // 4. Extraction Pad
    pA.body.setTranslation({ x: extractPad.x, y: extractPad.z }, true);
    pA.x = extractPad.x;
    pA.z = extractPad.z;
    pB.body.setTranslation({ x: extractPad.x + 1, y: extractPad.z }, true);
    pB.x = extractPad.x + 1;
    pB.z = extractPad.z;
    await sleep(250);

    assert.equal(clientA.latestSnap.self.extractContested, true);
    assert.ok(clientA.latestSnap.self.extractThreatAngles.length >= 1);

    pB.extractProgress = 0.5;
    pB.body.setTranslation({ x: extractPad.x, y: extractPad.z + extractPad.radius + 4.5 }, true);
    pB.x = extractPad.x;
    pB.z = extractPad.z + extractPad.radius + 4.5;
    await sleep(1100);

    assert.ok(pB.extractProgress > 0.25 && pB.extractProgress < 0.5);
    assert.equal(clientA.latestSnap.self.extractContested, false);
    assert.ok(clientB.latestSnap.extractionZones.some((z) => z.beaconActive));

    pA.extractProgress = 0.96;
    await sleep(900);

    assert.ok(
      clientA.raidEvents.some((e) => e.event === 'EXTRACT_SUCCESS'),
      'Client A should receive EXTRACT_SUCCESS raid event'
    );

    const healthRes = await fetch(`${baseUrl}/health`);
    const health = (await healthRes.json()) as {
      ok: boolean;
      avgTickMs: number;
      maxTickMs: number;
    };
    assert.equal(health.ok, true);
    assert.ok(health.avgTickMs < 5, `avgTickMs=${health.avgTickMs} exceeded 5ms Phase 4 budget`);
    assert.ok(health.maxTickMs < 20, `maxTickMs=${health.maxTickMs} exceeded 20ms`);
    assert.ok(clientB.pingsReceived >= 1);
  } finally {
    clientA?.ws.terminate();
    clientB?.ws.terminate();
    await server.close();
  }
});

test('Enterable 0F interactive sliding doors: TOGGLE_DOOR blocks/unblocks LOS & movement, syncs doorBits, and guards doorway obstruction', async () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const map = generateOuterLayerMap({
    seed: 'door-sim-test',
    corpTheme: 'KUROGANE',
    orientationDeg: 0,
  });
  const doors = map.doors ?? [];
  assert.ok(doors.length > 0, 'Expected generated map to include interactive doors');

  // Pick a closed 0F exterior door (guaranteed clear outside threshold + walkable interior hall)
  const doorIdx = doors.findIndex((d) => d.floor === 0 && d.isExterior && !d.initiallyOpen);
  assert.ok(doorIdx >= 0, 'Expected at least one initially-closed exterior door');
  const door = doors[doorIdx];

  const server = await GameServer.create(map, ':memory:');
  let clientA: TestClient | null = null;

  try {
    const port = await server.listen(0);
    const baseUrl = `http://127.0.0.1:${port}`;
    clientA = await deployTestClient(server, baseUrl, 'stock_os', 'Breacher');
    await sleep(160);

    const sim = server.instances.getInstances()[0];
    const pA = sim.getPlayer(clientA.id)!;
    pA.spawnProtectMs = 0;

    // Normal perpendicular to door plane: Three.js local +Z -> (sin(rot), cos(rot))
    const nx = Math.sin(door.rotationY);
    const nz = Math.cos(door.rotationY);
    const sideAx = door.x - nx * 1.45;
    const sideAz = door.z - nz * 1.45;
    const sideBx = door.x + nx * 1.45;
    const sideBz = door.z + nz * 1.45;

    // 1. Initially closed: blocks NavGrid LOS & hitscan ray across doorway
    assert.equal(sim.navGrid.hasWallLOS(sideAx, sideAz, sideBx, sideBz), false);
    const closedSnapStates = decodeDoorBits(clientA.latestSnap!.doorBits, doors);
    assert.equal(closedSnapStates[doorIdx], false);

    // Position Player A 1.45m from closed door and verify TOGGLE_DOOR opens it
    pA.body.setTranslation({ x: sideAx, y: sideAz }, true);
    pA.x = sideAx;
    pA.z = sideAz;
    await sleep(100);

    const openAct: ClientActionPacket = {
      type: 'ACTION',
      action: 'TOGGLE_DOOR',
      targetEntityId: door.id,
    };
    clientA.ws.send(encode(openAct));
    await sleep(140);

    const openSnapStates = decodeDoorBits(clientA.latestSnap!.doorBits, doors);
    assert.equal(openSnapStates[doorIdx], true, 'Door should be marked open in snapshot doorBits');
    assert.equal(
      sim.navGrid.hasWallLOS(sideAx, sideAz, sideBx, sideBz),
      true,
      'Open door should allow LOS across threshold'
    );

    // 2. Obstruction guard: place Player A directly inside the doorway and verify closing is rejected
    pA.body.setTranslation({ x: door.x, y: door.z }, true);
    pA.x = door.x;
    pA.z = door.z;
    await sleep(80);

    clientA.ws.send(encode(openAct));
    await sleep(140);
    assert.equal(
      decodeDoorBits(clientA.latestSnap!.doorBits, doors)[doorIdx],
      true,
      'Door must refuse to close while an entity stands in the doorway'
    );

    // 3. Step clear of threshold and close door cleanly
    pA.body.setTranslation({ x: sideAx, y: sideAz }, true);
    pA.x = sideAx;
    pA.z = sideAz;
    await sleep(80);

    clientA.ws.send(encode(openAct));
    await sleep(140);
    assert.equal(
      decodeDoorBits(clientA.latestSnap!.doorBits, doors)[doorIdx],
      false,
      'Door should close once threshold is clear'
    );
    assert.equal(sim.navGrid.hasWallLOS(sideAx, sideAz, sideBx, sideBz), false);
  } finally {
    clientA?.ws.terminate();
    await server.close();
  }
});

test('Multi-floor USE_TRANSIT rides physical walk-in elevator cab to high-altitude floor and enforces strict 2D cross-floor combat/culling isolation', async () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const map = generateOuterLayerMap({
    seed: 'multifloor-sim-test',
    corpTheme: 'KUROGANE',
    orientationDeg: 0,
  });
  const lift = (map.transits ?? []).find(
    (t) => t.kind === 'ELEVATOR' && t.floors.some((f) => f >= 14)
  );
  assert.ok(lift, 'Expected generated map to include a high-altitude Express Lift shaft');
  const highFloor = Math.max(...lift.floors);

  const server = await GameServer.create(map, ':memory:');
  let clientA: TestClient | null = null;
  let clientB: TestClient | null = null;

  try {
    const port = await server.listen(0);
    const baseUrl = `http://127.0.0.1:${port}`;
    clientA = await deployTestClient(server, baseUrl, 'stock_os', 'Ascender');
    clientB = await deployTestClient(server, baseUrl, 'stock_os', 'GroundWatcher');
    await sleep(160);

    const sim = server.instances.getInstances()[0];
    const pA = sim.getPlayer(clientA.id)!;
    const pB = sim.getPlayer(clientB.id)!;
    pA.spawnProtectMs = 0;
    pB.spawnProtectMs = 0;

    // Place Player A inside the 0F Express Lift Cab and Player B just outside in the 0F ring corridor
    pA.body.setTranslation({ x: lift.x, y: lift.z }, true);
    pA.x = lift.x;
    pA.z = lift.z;
    const doorSign = lift.doorSide === 'S' ? 1 : -1;
    const ringX = lift.x + Math.sin(lift.rotationY) * doorSign * (lift.depth * 0.5 + 1.6);
    const ringZ = lift.z + Math.cos(lift.rotationY) * doorSign * (lift.depth * 0.5 + 1.6);
    pB.body.setTranslation({ x: ringX, y: ringZ }, true);
    pB.x = ringX;
    pB.z = ringZ;
    await sleep(120);

    // Closed elevator doors on upper floors must block LOS/bullets while open 0F doors allow them
    assert.equal(
      sim.navGrid.hasWallLOS(lift.x, lift.z, ringX, ringZ, 0),
      true,
      'Open 0F elevator door should allow LOS between cab and landing'
    );
    assert.equal(
      sim.navGrid.hasWallLOS(lift.x, lift.z, ringX, ringZ, highFloor),
      false,
      'Closed upper-floor elevator door must block LOS/bullets'
    );

    // 1. Dispatch physical elevator from 0F to highFloor -> doors close, cab physically moves up, rider arrives at highFloor
    clientA.ws.send(
      encode({
        type: 'ACTION',
        action: 'USE_TRANSIT',
        targetEntityId: lift.id,
        toSlot: highFloor,
      } satisfies ClientActionPacket)
    );
    await sleep(160);
    assert.equal(clientA.latestSnap?.self.ridingElevatorId, lift.id, 'Player A should be bound as rider inside closing cab');
    assert.equal(clientA.latestSnap?.self.transitTargetFloor, highFloor);
    assert.equal(
      sim.navGrid.hasWallLOS(lift.x, lift.z, ringX, ringZ, 0),
      false,
      'Closing/closed 0F elevator door must immediately block LOS/bullets'
    );

    // Wait mid-ride and verify the cab is physically moving upward (y > 0)
    await sleep(900);
    const midLift = clientA.latestSnap?.elevators?.find((e) => e.id === lift.id);
    assert.ok(midLift, 'Snapshot should include live elevator states');
    assert.ok(
      midLift.phase === 'MOVING' || midLift.phase === 'OPENING' || midLift.phase === 'IDLE_OPEN',
      `Expected elevator in motion or arriving, got ${midLift.phase}`
    );
    assert.ok(midLift.y > 0.5, `Expected elevator cab to physically rise, got y=${midLift.y}`);

    // Wait for full trip + door opening to complete (up to 4.5s)
    const deadline = Date.now() + 4500;
    while (
      Date.now() < deadline &&
      (clientA.latestSnap?.self.floor !== highFloor || clientA.latestSnap?.self.ridingElevatorId)
    ) {
      await sleep(100);
    }

    assert.equal(clientA.latestSnap?.self.floor, highFloor, 'Player A should arrive on highFloor');
    assert.equal(clientA.latestSnap?.self.ridingElevatorId, undefined, 'Player A should be released once doors open');
    assert.equal(
      sim.navGrid.hasWallLOS(lift.x, lift.z, ringX, ringZ, highFloor),
      true,
      'Opened highFloor elevator door should restore LOS between cab and landing'
    );
    assert.equal(
      sim.navGrid.hasWallLOS(lift.x, lift.z, ringX, ringZ, 0),
      false,
      'Departed 0F elevator shaft door must remain closed to LOS/bullets'
    );

    // 2. Verify walkable physical staircase (walking up without any USE_TRANSIT teleport)
    const stairs = (map.transits ?? []).find((t) => t.kind === 'STAIRS' && t.stairSpec);
    if (stairs?.stairSpec) {
      const spec = stairs.stairSpec;
      const cos = Math.cos(stairs.rotationY);
      const sin = Math.sin(stairs.rotationY);
      const climbX = sin * spec.climbDirV;
      const climbZ = cos * spec.climbDirV;
      const startOffV = -spec.climbDirV * (spec.runLength * 0.42);
      const sx = stairs.x + sin * startOffV;
      const sz = stairs.z + cos * startOffV;
      pB.body.setTranslation({ x: sx, y: sz }, true);
      pB.x = sx;
      pB.z = sz;
      await sleep(80);

      for (let i = 0; i < 16; i++) {
        sendClientInput(clientB, { moveX: climbX, moveZ: climbZ });
        await sleep(50);
      }
      await sleep(100);
      assert.equal(
        clientB.latestSnap?.self.floor,
        1,
        'Walking up physical stairs should smoothly transition Player B from 0F to 1F without teleporting'
      );
      // Move Player B back to 0F for the cross-floor isolation test
      sim.setPlayerFloor(pB, 0);
    }

    // 3. Cross-floor culling & hitscan isolation: Player B on 0F directly underneath cannot see or hit Player A on highFloor
    pB.body.setTranslation({ x: lift.x + 0.8, y: lift.z }, true);
    pB.x = lift.x + 0.8;
    pB.z = lift.z;
    await sleep(120);

    assert.equal(
      clientB.latestSnap?.visibleEntities.some((e) => e.id === clientA!.id),
      false,
      '0F player must never see high-floor player in culled snapshots'
    );
    assert.equal(
      clientA.latestSnap?.visibleEntities.some((e) => e.id === clientB!.id),
      false,
      'High-floor player must never see 0F player in culled snapshots'
    );

    const hpBefore = pA.hp;
    clientB.seq++;
    clientB.ws.send(
      encode({
        type: 'INPUT',
        seq: clientB.seq,
        renderedSnapshotTick: clientB.latestSnap?.tick ?? 1,
        moveX: 0,
        moveZ: 0,
        aimYaw: Math.PI, // Aiming straight across (lift.x, lift.z) on 0F
        firing: true,
        reloading: false,
        useOS: false,
        useLegs: false,
        cancelChannel: false,
        activeWeaponSlot: 0,
      } satisfies ClientInputPacket)
    );
    await sleep(140);
    assert.equal(pA.hp, hpBefore, '0F gunfire must never hit a player on an upper floor');
  } finally {
    clientA?.ws.terminate();
    clientB?.ws.terminate();
    await server.close();
  }
});
