import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { RoomServer } from '../src/server/room-server.ts';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { FrameTiming } from '../src/client/frame-timing.ts';
import { FrameWorkTiming } from '../src/client/frame-work-timing.ts';
import { HeadsetDiagnostics } from '../src/server/headset-diagnostics.ts';
import { attachFlightServer } from '../src/server/socket.ts';
import { bankAngle } from '../src/shared/flight-math.ts';
import { neutralFlight } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, readClientMessage, SOCKET_PATH } from '../src/shared/protocol.ts';
import type { HeadsetReport, ServerMessage, Snapshot } from '../src/shared/protocol.ts';
import { firstStrike } from '../src/shared/missions/lessons.ts';
import { trainerAim } from './trainer-aim.ts';
import { plan } from './rooms.ts';
import type { FlightPlan } from '../src/shared/missions/plan.ts';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { RUN_EXPORT_PATH, type RunStore } from '../src/server/run-archive.ts';
import { profileId } from '../src/server/profiles.ts';

type ServerMessageType = ServerMessage["type"];
async function connect(url: string, origin?: string) {
  const socket = new WebSocket(url, { origin });
  const messages: ServerMessage[] = [];
  let latestSnapshot: Snapshot | undefined;
  /** Health of each unit the server has reported damaged on a scripted mission. */
  const unitHealth = new Map<number, number>();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString()) as ServerMessage;
    messages.push(message);
    if (message.type !== 'snapshot') return;
    latestSnapshot = message;
    for (const [unit, health] of message.strike?.theater?.health ?? []) unitHealth.set(unit, health);
  });
  await once(socket, 'open');
  return {
    socket,
    latestSnapshot: () => latestSnapshot,
    unitHealth,
    received: () => messages.length,
    send: (type: string, data: object = {}) => socket.send(JSON.stringify({ v, type, ...data })),
    async wait<T extends ServerMessageType>(type: T, check = (_entry: Extract<ServerMessage, { type: T }>) => true, since = 0) {
      const until = performance.now() + 3000;
      do {
        const message = messages.find((entry, index) => index >= since && entry.type === type &&
          check(entry as Extract<ServerMessage, { type: T }>));
        if (message) return message as Extract<ServerMessage, { type: T }>;
        await delay(15);
      } while (performance.now() < until);
      assert.fail(`Missing ${type} message`);
    },
  };
}

type Client = Awaited<ReturnType<typeof connect>>;

/**
 * Creates a room, sets its plan, seats the host as the first pilot and launches, as the briefing does.
 * Players who join afterwards board their seats directly.
 */
async function launchRoom(host: Client, { mode = 'sandbox', plan: chosen, listed = false }:
  { mode?: 'arcade' | 'sandbox'; plan?: FlightPlan; listed?: boolean } = {}) {
  const since = host.received();
  host.send('create', { mode, ...(listed ? { listed: true } : {}) });
  const welcome = await host.wait('welcome', () => true, since);
  if (chosen) host.send('plan', { plan: chosen });
  host.send('claim', { seat: 'blue/pilot' });
  host.send('ready', { ready: true });
  host.send('launch');
  await host.wait('snapshot', (snapshot) => snapshot.code === welcome.code && snapshot.phase === 'flying', since);
  return welcome;
}

async function verifyGameDirectory(url: string, origin: string | undefined, after: (cleanup: () => void) => void) {
  const [host, guest, watcher] = await Promise.all([connect(url, origin), connect(url, origin), connect(url, origin)]);
  after(() => { for (const client of [host, guest, watcher]) client.socket.terminate(); });
  const hidden = (await launchRoom(host, { plan: plan('shared') })).code;
  guest.send('watch-games', { watching: true });
  assert.ok(!(await guest.wait('games')).games.some((game) => game.code === hidden));
  guest.send('join-game', { code: hidden });
  await guest.wait('error', (reply) => /no longer listed/.test(reply.message));
  guest.send('join', { code: hidden });
  await guest.wait('welcome', (reply) => reply.code === hidden);
  guest.send('leave');
  await guest.wait('left');
  host.send('leave');
  await host.wait('left');
  guest.send('watch-games', { watching: true });
  watcher.send('watch-games', { watching: true });

  const { code } = await launchRoom(host, { plan: plan('shared', 'crew'), listed: true });
  const listing = await guest.wait('games', (reply) => reply.games.some((game) => game.code === code && game.phase === 'flying'));
  const { channel, ...game } = listing.games.find((game) => game.code === code)!;
  assert.match(channel, /^\d{5}$/);
  assert.deepEqual(game,
    { code, mode: 'sandbox', phase: 'flying', plan: plan('shared', 'crew'), players: 1 });
  guest.send('join-game', { code });
  await guest.wait('welcome', (reply) => reply.code === code);
  host.send('claim', { seat: 'blue/pilot' });
  guest.send('claim', { seat: 'blue/observer' });
  await guest.wait('snapshot', (snapshot) => snapshot.code === code && snapshot.seats.every((seat) => seat.occupant));
  await watcher.wait('games', (reply) => reply.games.some((game) => game.code === code && game.players === 2));
  watcher.send('join-game', { code });
  await watcher.wait('error', (reply) => /already has two/.test(reply.message));

  const firstRun = await host.wait('snapshot', (state) => state.code === code && state.strike?.activity === 'crew');
  host.send('end-mission', { run: firstRun.strike!.run });
  await watcher.wait('games', (reply) => reply.games.some((game) => game.code === code && game.phase === 'debrief'));
  host.send('briefing');
  const nextPlan: FlightPlan = { mission: 'strike', aircraft: ['trainer'] };
  host.send('plan', { plan: nextPlan });
  await watcher.wait('games', (reply) => reply.games.some((game) => game.code === code &&
    game.phase === 'briefing' && game.plan.mission === nextPlan.mission));
  const briefing = await guest.wait('snapshot', (state) => state.code === code && state.phase === 'briefing' &&
    state.plan.mission === nextPlan.mission);
  assert.equal(briefing.aircraft.length, 0);
  assert.deepEqual(briefing.seats.map((seat) => seat.id), ['blue/pilot', 'orange/pilot'], 'a single-seater brings a wingman');
  assert.ok(briefing.seats.every((seat) => seat.occupant), 'wingmen sit in their own aircraft');
  host.send('launch');
  await host.wait('error', (reply) => /ready/.test(reply.message));
  guest.send('aircraft', { archetype: 'swift' });
  await guest.wait('snapshot', (state) => state.code === code && state.plan.aircraft[1] === 'swift');
  guest.send('ready', { ready: true });
  await host.wait('snapshot', (state) => state.code === code && state.seats.filter((seat) => seat.ready).length === 1);
  host.send('launch');
  const secondRun = await guest.wait('snapshot', (state) => state.code === code && state.phase === 'flying' &&
    state.strike?.activity === nextPlan.mission);
  assert.ok(secondRun.tick > firstRun.tick);
  assert.equal(secondRun.strike!.run, firstRun.strike!.run + 1);
  assert.equal(secondRun.strike!.score, 0);
  assert.ok(secondRun.strike!.targets.every((target) => target.health > 0));
  assert.deepEqual(secondRun.aircraft.map((aircraft) => aircraft.archetype), ['trainer', 'swift']);
  assert.equal(secondRun.aircraft[0].generation, firstRun.aircraft[0].generation + 1);
  const beforeStaleInput = guest.received();
  host.send('flight', { seq: 0, generation: firstRun.aircraft[0].generation, command: neutralFlight(0) });
  const afterStaleInput = await guest.wait('snapshot', (state) => state.tick > secondRun.tick + 3, beforeStaleInput);
  assert.equal(afterStaleInput.aircraft[0].throttle, secondRun.aircraft[0].throttle);

  const beforeClose = watcher.received();
  guest.socket.close();
  await watcher.wait('games', (reply) => reply.games.some((game) => game.code === code && game.players === 1), beforeClose);
  const beforeEmpty = watcher.received();
  host.send('leave');
  await watcher.wait('games', (reply) => !reply.games.some((game) => game.code === code), beforeEmpty);
  watcher.send('join-game', { code });
  await watcher.wait('error', (reply) => /no longer listed/.test(reply.message), beforeEmpty);
}

const workerSocket = process.env.FLIGHT_API_TEST_URL;
if (workerSocket) {
  test('the Worker discovers live listed games and preserves invite-only joins', async (t) => {
    await verifyGameDirectory(workerSocket, 'https://flight.ryanbeatty.net', (cleanup) => t.after(cleanup));
  });
  test('the Worker accepts the Pages origin and keeps two clients in the same flight', async (t) => {
    const origin = 'https://flight.ryanbeatty.net';
    await assert.rejects(connect(workerSocket, 'https://example.com'), /403/);
    const pilot = await connect(workerSocket, origin);
    t.after(() => pilot.socket.terminate());
    const observer = await connect(workerSocket, origin);
    t.after(() => observer.socket.terminate());
    const welcome = await launchRoom(pilot, { plan: plan('shared') });
    assert.equal(welcome.headsetLogging, true);
    observer.send('join', { code: welcome.code });
    const second = await observer.wait('welcome');
    pilot.send('claim', { seat: 'blue/pilot' });
    observer.send('claim', { seat: 'blue/observer' });
    await observer.wait('snapshot', (snapshot) =>
      snapshot.seats[0].occupant === welcome.playerId && snapshot.seats[1].occupant === second.playerId);
    pilot.send('flight', { seq: 0, generation: 0, command: { ...neutralFlight(0.7), roll: -1 } });
    const banked = await observer.wait('snapshot', ({ aircraft: [bulwark] }) =>
      !!bulwark && Math.abs(bankAngle(bulwark.orientation)) > 0.04);
    assert.deepEqual(await pilot.wait('snapshot', (snapshot) => snapshot.tick === banked.tick), banked);

    const report: HeadsetReport = {
      runtime: 'emulated', windowMs: 10_000, frames: 720, p95Ms: 14, peakMs: 20, slowFrames: 0,
      refreshHz: 72, renderScale: 0.82, rttMs: 10,
    };
    pilot.send('headset-timing', { report });
    const observerClosed = once(observer.socket, 'close', { signal: AbortSignal.timeout(6000) });
    observer.socket.close(1000);
    await pilot.wait('snapshot', (snapshot) => snapshot.players === 1);
    assert.equal((await observerClosed)[0], 1000);
    const rejoin = await connect(workerSocket, origin);
    t.after(() => rejoin.socket.terminate());
    rejoin.send('join', { code: welcome.code });
    assert.equal((await rejoin.wait('welcome')).code, welcome.code);
    await rejoin.wait('snapshot', (snapshot) => snapshot.seats[1].occupant === null && snapshot.players === 2);
  });

  const runToken = process.env.FLIGHT_RUN_EXPORT_TOKEN;
  test('the Worker archives and exports one mission run from two clients', { skip: !runToken }, async (t) => {
    const origin = 'https://flight.ryanbeatty.net';
    const [host, guest] = await Promise.all([connect(workerSocket, origin), connect(workerSocket, origin)]);
    t.after(() => { host.socket.terminate(); guest.socket.terminate(); });
    const welcome = await launchRoom(host, { plan: plan('shared', 'theater-strike') });
    guest.send('join', { code: welcome.code });
    await guest.wait('welcome');
    guest.send('claim', { seat: 'blue/observer' });
    const flying = await guest.wait('snapshot', snapshot => !!snapshot.seats.find(seat => seat.role === 'observer')?.occupant);
    await guest.wait('snapshot', snapshot => snapshot.tick >= flying.tick + 32);
    host.send('end-mission', { run: flying.strike!.run });
    const first = await host.wait('run-summary');
    assert.deepEqual(await guest.wait('run-summary'), first);
    assert.equal(first.summary.outcome, 'ended-by-host');
    const url = new URL(workerSocket);
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
    url.pathname = RUN_EXPORT_PATH + '/' + first.summary.id;
    assert.equal((await fetch(url)).status, 401);
    let stored: Awaited<ReturnType<typeof fetch>> | undefined;
    for (let attempt = 0; attempt < 20; attempt++) {
      stored = await fetch(url, { headers: { Authorization: 'Bearer ' + runToken } });
      if (stored.ok) break;
      await delay(50);
    }
    assert.equal(stored?.status, 200);
    const exported = await stored!.json() as NonNullable<ReturnType<RunStore['read']>>;
    assert.deepEqual(exported.summary, first.summary);
    assert.equal(exported.status, 'finished');
    assert.ok(exported.batches.flatMap(batch => batch.samples).length >= 2);
    assert.ok(exported.batches.some(batch => batch.events.some(event => event.kind === 'stage')));
  });

  test('the Worker persists separate arcade wallets and accepts a guest\'s Bulwark for the second lesson', { timeout: 30_000 }, async (t) => {
    const joinWorker = async () => {
      const client = await connect(workerSocket, 'https://flight.ryanbeatty.net');
      t.after(() => client.socket.terminate());
      return client;
    };
    const pilot = await joinWorker();
    const wingman = await joinWorker();
    pilot.send('profile-open');
    wingman.send('profile-open');
    const identity = await pilot.wait('profile', (message) => !!message.code);
    assert.notEqual((await wingman.wait('profile')).code, identity.code);
    pilot.send('create', { mode: 'arcade' });
    await pilot.wait('welcome');
    pilot.send('plan', { plan: { mission: 'line-up', aircraft: ['trainer'] } });
    await pilot.wait('error', (message) => /completed First strike/.test(message.message));
    pilot.send('leave');
    await pilot.wait('left');
    const { code } = await launchRoom(pilot, { mode: 'arcade' });
    wingman.send('join', { code });
    await wingman.wait('welcome');
    pilot.send('claim', { seat: 'blue/pilot' });
    wingman.send('claim', { seat: 'orange/pilot' });
    await pilot.wait('snapshot', (message) => message.seats.every((seat) => seat.occupant));
    // The lead walks its fire along the line of trucks, and the wingman flies straight on.
    for (let seq = 0; seq < 260; seq++) {
      const aircraft = pilot.latestSnapshot()?.aircraft ?? [];
      const next = firstStrike.units.findIndex((_, unit) => pilot.unitHealth.get(unit) !== 0);
      for (const [index, client] of [pilot, wingman].entries()) {
        const craft = aircraft[index];
        if (!craft) continue;
        const { command, weapons } = trainerAim(craft, firstStrike.units[Math.max(0, next)].position);
        client.send('flight', { seq, generation: craft.generation,
          command: next < 0 || index ? neutralFlight(0.52) : command, weapons: { ...weapons, gun: weapons.gun && next >= 0 && !index } });
      }
      await delay(60);
    }
    for (const client of [pilot, wingman]) {
      // Six kills, both challenges and the first clear.
      await client.wait('profile', (message) => message.profile.balance === 100 && message.profile.challenges?.length === 2 &&
        message.profile.cleared['first-strike'] !== undefined);
      await client.wait('earnings', ({ earnings }) => earnings.kills === 30 && earnings.challenge === 40 && earnings.clear === 30);
      client.send('leave');
      await client.wait('left');
    }
    pilot.send('purchase', { item: 'bombs' });
    pilot.send('purchase', { item: 'bombs' });
    await pilot.wait('profile', ({ profile }) => profile.owned.includes('bombs'));
    const restored = await joinWorker();
    restored.send('profile-open', { code: identity.code });
    const saved = await restored.wait('profile');
    assert.equal(saved.profile.balance, 0);
    assert.deepEqual(saved.profile.owned, ['bombs']);
    assert.deepEqual(Object.keys(saved.profile.cleared), ['first-strike']);
    restored.send('create', { mode: 'arcade' });
    await restored.wait('welcome');
    restored.send('plan', { plan: { mission: 'line-up', aircraft: ['trainer'] } });
    wingman.send('profile-open');
    await wingman.wait('profile', (message) => !!message.code && message.profile.balance === 0);
    wingman.send('join', { code: (await restored.wait('welcome')).code });
    await wingman.wait('welcome', (message) => message.code !== code);
    await restored.wait('snapshot', (message) => message.plan.mission === 'line-up' && message.seats.length === 2 &&
      message.seats.every(({ occupant }) => occupant));

    // Reverse the roles: the new player hosts and accepts the veteran guest's second lesson.
    for (const client of [restored, wingman]) {
      client.send('leave');
      await client.wait('left');
    }
    const since = wingman.received();
    wingman.send('create', { mode: 'arcade' });
    const reversed = await wingman.wait('welcome', () => true, since);
    restored.send('join', { code: reversed.code });
    await restored.wait('welcome', (message) => message.code === reversed.code);
    restored.send('suggest', { plan: { mission: 'line-up', aircraft: ['trainer'] } });
    const suggested = await wingman.wait('snapshot', (message) => message.code === reversed.code &&
      message.suggestion?.plan.mission === 'line-up', since);
    wingman.send('plan', { plan: suggested.suggestion!.plan });
    await restored.wait('snapshot', (message) => message.code === reversed.code && message.plan.mission === 'line-up' && !message.issue);
  });
}

test('a new host flies a veteran guest\'s convoy mission and needs its owner for the next attempt', { timeout: 15_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'flight-guest-unlocks-'));
  const store = openLocalProfiles(join(dir, 'save.sqlite'));
  const veteranCode = 'c'.repeat(64);
  const veteranId = await profileId(veteranCode);
  store.profiles.create(veteranId);
  store.profiles.award([{ id: 'seed', profile: veteranId, kind: 'clear', credits: 600, cleared: { mission: 'bomb-or-rearm', seconds: 60 } }]);
  store.profiles.purchase(veteranId, 'gunship');
  const server = createServer();
  const flight = attachFlightServer(server, undefined, undefined, store.profiles);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `ws://127.0.0.1:${address.port}${SOCKET_PATH}`;
  const [host, guest] = await Promise.all([connect(url), connect(url)]);
  t.after(async () => {
    for (const client of [host, guest]) client.socket.terminate();
    flight.close();
    server.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  host.send('profile-open');
  guest.send('profile-open', { code: veteranCode });
  await host.wait('profile');
  assert.deepEqual((await guest.wait('profile')).profile.owned, ['gunship']);
  host.send('create', { mode: 'arcade' });
  const { code } = await host.wait('welcome');
  const convoy: FlightPlan = { mission: 'escort', aircraft: ['fortress'] };
  host.send('plan', { plan: convoy });
  await host.wait('error', (reply) => /No one in this crew has completed Bomb, gun or rearm/.test(reply.message));
  guest.send('join', { code });
  await guest.wait('welcome');
  guest.send('suggest', { plan: convoy });
  await host.wait('snapshot', (snapshot) => snapshot.suggestion?.plan.mission === 'escort');
  host.send('plan', { plan: convoy });
  host.send('claim', { seat: 'blue/pilot' });
  guest.send('claim', { seat: 'blue/observer' });
  host.send('ready', { ready: true });
  guest.send('ready', { ready: true });
  await host.wait('snapshot', (snapshot) => snapshot.plan.mission === 'escort' && snapshot.seats.every((seat) => seat.ready));
  host.send('launch');
  const flying = await guest.wait('snapshot', (snapshot) => snapshot.phase === 'flying');
  assert.deepEqual(flying.aircraft.map(({ archetype }) => archetype), ['fortress']);

  const beforeLeave = host.received();
  guest.send('leave');
  await host.wait('snapshot', (snapshot) => snapshot.players === 1 && snapshot.phase === 'flying', beforeLeave);
  host.send('end-mission', { run: flying.strike!.run });
  await host.wait('snapshot', (snapshot) => snapshot.phase === 'debrief' && /Bomb, gun or rearm/.test(snapshot.issue ?? ''));
  host.send('restart', { seq: 1, run: flying.strike!.run });
  await host.wait('error', (reply) => /Choose another mission/.test(reply.message), beforeLeave);
});

test('game discovery only lists opted-in active rooms and updates available seats', async (t) => {
  const server = createServer();
  const flight = attachFlightServer(server);
  t.after(() => { flight.close(); server.close(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  await verifyGameDirectory(`ws://127.0.0.1:${address.port}${SOCKET_PATH}`, undefined, (cleanup) => t.after(cleanup));
});

test('Pages and same-host clients can share a room through the configured socket server', async (t) => {
  const origin = 'https://flight.ryanbeatty.net';
  const server = createServer();
  const flight = attachFlightServer(server, undefined, origin);
  server.listen(0, '127.0.0.1');
  t.after(() => { flight.close(); server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const host = `127.0.0.1:${address.port}`;
  const url = `ws://${host}${SOCKET_PATH}`;
  await assert.rejects(connect(url, 'https://example.com'), /403/);
  await assert.rejects(connect(url, 'http://flight.ryanbeatty.net'), /403/);

  const hostPlayer = await connect(url, origin);
  const guest = await connect(url, `http://${host}`);
  const welcome = await launchRoom(hostPlayer, { plan: plan('shared') });
  guest.send('join', { code: welcome.code });
  const joined = await guest.wait('welcome');
  assert.equal(joined.code, welcome.code);
  assert.notEqual(joined.playerId, welcome.playerId);
  await hostPlayer.wait('snapshot', (snapshot) => snapshot.players === 2);
});

test('headset timing reports a ten-second window and discards a pause', () => {
  const timing = new FrameTiming();
  timing.reset(72);
  timing.sample(1000, true);
  timing.work.cpuUpdate.add(20);
  timing.work.cpuRender.add(20);
  for (let frame = 1; frame <= 180; frame++) assert.equal(timing.sample(1000 + frame * 14, true), undefined);
  timing.pause();
  timing.sample(100_000, true);
  let report;
  for (let frame = 1; frame <= 723; frame++) {
    timing.work.cpuUpdate.add(frame % 2 ? 1.25 : 2.5);
    timing.work.cpuRender.add(3);
    report = timing.sample(100_000 + frame * 14, true);
    if (report) break;
  }
  assert.ok(report);
  assert.equal(report.windowMs, 10_010);
  assert.equal(report.frames, 715);
  assert.equal(report.p95Ms, 14);
  assert.equal(report.peakMs, 14);
  assert.equal(report.slowFrames, 0);
  assert.deepEqual(report.work, {
    cpuUpdate: { samples: 715, p50Ms: 1.25, p95Ms: 2.5, peakMs: 2.5 },
    cpuRender: { samples: 715, p50Ms: 3, p95Ms: 3, peakMs: 3 },
    gpuRender: null,
  });
});

test('headset timing counts draws, uploads and program links, and says why GPU times are missing', () => {
  const work = new FrameWorkTiming();
  const calls: string[] = [];
  class Context {
    texImage2D() { calls.push('texImage2D'); return 'uploaded'; }
    texSubImage2D() { calls.push('texSubImage2D'); }
    linkProgram() { calls.push('linkProgram'); }
    // WebGL 1 has no queries, so the timer is unsupported.
    getExtension() { return null; }
  }
  const context = new Context();
  work.attach(context as unknown as WebGLRenderingContext);
  assert.equal((context as unknown as { texImage2D(): string }).texImage2D(), 'uploaded');
  context.texSubImage2D();
  context.linkProgram();
  for (let frame = 0; frame < 20; frame++) {
    work.cpuUpdate.add(1);
    work.cpuRender.add(2);
    work.beginGpu(context as unknown as WebGLRenderingContext);
    if (frame % 2) work.addPass({ calls: 6, triangles: 1000 });
    work.addPass({ calls: frame < 19 ? 120 : 400, triangles: 90_000 });
    work.endFrame();
  }
  assert.deepEqual(calls, ['texImage2D', 'texSubImage2D', 'linkProgram']);
  const summary = work.summary();
  assert.equal(summary?.gpuTimer, 'unsupported');
  assert.deepEqual(summary?.scene, {
    drawCalls: { p50: 120, p95: 126, peak: 406 },
    triangles: { p50: 90_000, p95: 91_000, peak: 91_000 },
    textureUploads: 2,
    programLinks: 1,
  });
  const read = (scene: object, gpuTimer: unknown = 'unsupported') => readClientMessage(JSON.stringify({ v, type: 'headset-timing',
    report: { runtime: 'quest', windowMs: 10_000, frames: 720, p95Ms: 14, peakMs: 32, slowFrames: 2, refreshHz: 72,
      renderScale: 0.82, rttMs: 10, work: { ...summary, gpuTimer, scene } } }));
  const accepted = read(summary!.scene!);
  assert.ok(accepted?.type === 'headset-timing');
  assert.deepEqual(accepted.report.work?.scene, summary?.scene);
  assert.equal(accepted.report.work?.gpuTimer, 'unsupported');
  assert.equal(read(summary!.scene!, 'broken'), null);
  assert.equal(read({ ...summary!.scene!, textureUploads: -1 }), null);
  assert.equal(read({ ...summary!.scene!, drawCalls: { p50: 130, p95: 126, peak: 400 } }), null);
  assert.equal(read({ ...summary!.scene!, triangles: { p50: 1.5, p95: 2, peak: 3 } }), null);
  work.clear();
  work.detach();
  assert.equal(Object.prototype.hasOwnProperty.call(context, 'texImage2D'), false);
  context.texImage2D();
  assert.equal(work.summary(), undefined);
});

test('a flight command drops the fly-by-wire field an older page still sends', () => {
  const read = readClientMessage(JSON.stringify({ v, type: 'flight', seq: 1, generation: 0,
    command: { pitch: 0, roll: 0, yaw: 0, throttle: 0.5, flyByWire: true } }));
  assert.ok(read?.type === 'flight');
  assert.deepEqual(read.command, { pitch: 0, roll: 0, yaw: 0, throttle: 0.5 });
});

test('headset reports are local, rate limited, and attributed to independent seated clients', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'flight-headset-test-'));
  const path = join(directory, 'headsets.jsonl');
  const server = createServer();
  const flight = attachFlightServer(server, new HeadsetDiagnostics(path));
  server.listen(0, '127.0.0.1');
  t.after(async () => {
    flight.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `ws://127.0.0.1:${address.port}${SOCKET_PATH}`;
  const pilot = await connect(url);
  const gunner = await connect(url);
  const welcome = await launchRoom(pilot, { plan: plan('fortress', 'escort') });
  assert.equal(welcome.headsetLogging, true);
  gunner.send('join', { code: welcome.code });
  const guest = await gunner.wait('welcome');
  const report: HeadsetReport = {
    runtime: 'quest', windowMs: 10_000, frames: 720, p95Ms: 14, peakMs: 32, slowFrames: 2,
    refreshHz: 72, renderScale: 0.82, rttMs: 10,
  };
  const work = {
    cpuUpdate: { samples: 720, p50Ms: 1, p95Ms: 2, peakMs: 3 },
    cpuRender: { samples: 719, p50Ms: 2, p95Ms: 3, peakMs: 4 },
    gpuRender: { samples: 89, p50Ms: 4, p95Ms: 5, peakMs: 6 },
  };
  pilot.send('headset-timing', { report: { ...report, fixedFoveation: false, model: 'Quest 2', playerId: welcome.playerId } });
  pilot.send('claim', { seat: 'blue/pilot' });
  gunner.send('claim', { seat: 'blue/observer' });
  await gunner.wait('snapshot', (entry) => entry.seats[0].occupant === welcome.playerId && entry.seats[1].occupant === guest.playerId);
  gunner.send('headset-timing', { report: { ...report, slowFrames: 800 } });
  await gunner.wait('error');
  const sinceBadFoveation = gunner.received();
  gunner.send('headset-timing', { report: { ...report, fixedFoveation: 'off' } });
  await gunner.wait('error', () => true, sinceBadFoveation);
  const sinceBadWork = gunner.received();
  gunner.send('headset-timing', { report: { ...report, work: { ...work, gpuRender: { ...work.gpuRender, samples: 721 } } } });
  await gunner.wait('error', () => true, sinceBadWork);
  pilot.send('headset-timing', { report: { ...report, frames: 500, fixedFoveation: true } });
  gunner.send('headset-timing', { report: { ...report, refreshHz: null, renderScale: 0.72, fixedFoveation: true, work } });
  gunner.send('ping', { sent: 123 });
  await gunner.wait('pong');
  let lines: string[] = [];
  for (let attempt = 0; attempt < 100; attempt++) {
    lines = (await readFile(path, 'utf8')).trim().split('\n').filter(Boolean);
    if (lines.length >= 2) break;
    await delay(10);
  }
  assert.equal(lines.length, 2);
  const records = lines.map((line) => JSON.parse(line));
  const first = records.find((sample) => sample.seat === 'pilot');
  const second = records.find((sample) => sample.seat === 'observer');
  assert.equal(first.fps, 72);
  assert.equal(first.mission, 'escort');
  assert.equal(first.fixedFoveation, false);
  assert.equal(first.work, undefined);
  assert.equal(first.model, 'Quest 2');
  assert.equal(second.model, undefined);
  assert.equal(second.renderScale, 0.72);
  assert.equal(second.refreshHz, null);
  assert.equal(second.fixedFoveation, true);
  assert.deepEqual(second.work, work);
  assert.notEqual(first.headset, second.headset);
  assert.ok(records.every((sample) => !sample.playerId && !sample.code && Number.isFinite(sample.server.peakTimerGapMs)));
});

test('two WebSocket clients share authoritative aircraft state through reset and rejoin', { timeout: 12_000 }, async (t) => {
  const server = createServer();
  const flight = attachFlightServer(server);
  server.listen(0, '127.0.0.1');
  t.after(() => { flight.close(); server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `ws://127.0.0.1:${address.port}${SOCKET_PATH}`;
  const pilot = await connect(url);
  const observer = await connect(url);
  const third = await connect(url);
  const welcome = await launchRoom(pilot, { plan: plan('shared') });
  observer.send('join', { code: welcome.code });
  const second = await observer.wait('welcome');
  third.send('join', { code: welcome.code });
  assert.match((await third.wait('error')).message, /two players/);
  pilot.send('claim', { seat: 'blue/pilot' });
  await pilot.wait('snapshot', (entry) => entry.seats[0].occupant === welcome.playerId);
  observer.send('claim', { seat: 'blue/pilot' });
  assert.match((await observer.wait('error')).message, /occupied/);
  observer.send('claim', { seat: 'blue/observer' });
  await observer.wait('snapshot', (entry) => entry.seats[1].occupant === second.playerId);

  pilot.send('flight', { seq: 0, generation: 0, command: { ...neutralFlight(0.7), roll: -1 } });
  observer.send('aim', { seq: 0, generation: 0, command: { yaw: 0.6, pitch: -0.5 } });
  const moved = ({ aircraft: [bulwark] }: Snapshot) => !!bulwark && bankAngle(bulwark.orientation) > 0.08 && bulwark.aim.yaw > 0.5;
  const pilotView = await pilot.wait('snapshot', moved);
  assert.deepEqual(await observer.wait('snapshot', (entry) => entry.tick === pilotView.tick), pilotView);

  pilot.send('reset');
  await observer.wait('snapshot', (entry) => entry.aircraft[0].generation === 1);
  pilot.socket.close();
  await observer.wait('snapshot', (entry) => entry.players === 1 && entry.seats[0].occupant === null);
  third.send('join', { code: welcome.code });
  const rejoined = await third.wait('welcome');
  third.send('claim', { seat: 'blue/pilot' });
  const final = await observer.wait('snapshot', (entry) => entry.seats[0].occupant === rejoined.playerId);
  assert.deepEqual(final.aircraft.map((aircraft) => aircraft.id), ['blue']);
  assert.equal(final.aircraft[0].generation, 1);
  assert.ok(Math.abs(bankAngle(final.aircraft[0].orientation)) < 1e-9);
});

test('crew WebSocket routes weapon actions to the owning seat only', { timeout: 10_000 }, async (t) => {
  const server = createServer();
  const flight = attachFlightServer(server);
  server.listen(0, '127.0.0.1');
  t.after(() => { flight.close(); server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `ws://127.0.0.1:${address.port}${SOCKET_PATH}`;
  const pilot = await connect(url);
  const gunner = await connect(url);
  await launchRoom(pilot, { plan: plan('shared', 'crew') });
  const leader = await pilot.wait('welcome');
  gunner.send('join', { code: leader.code });
  const follower = await gunner.wait('welcome');
  pilot.send('claim', { seat: 'blue/pilot' });
  gunner.send('claim', { seat: 'blue/observer' });
  await gunner.wait('snapshot', (state) =>
    state.seats[0].occupant === leader.playerId && state.seats[1].occupant === follower.playerId);
  pilot.send('crew', { seq: 1, generation: 0, action: 'cycle' });
  pilot.send('aim', { seq: 2, generation: 0, fire: true, command: { yaw: 0.9, pitch: 0 } });
  pilot.send('crew', { seq: 3, generation: 0, action: 'hold' });
  const held = await gunner.wait('snapshot', (state) => Boolean(state.aircraft[0]?.headingHold));
  assert.equal(held.aircraft[0].crew?.weapon, 'turret');
  assert.equal(held.aircraft[0].aim.yaw, 0);
  gunner.send('reset');
  gunner.send('flight', { seq: 1, generation: 0, command: neutralFlight(1), weapons: { gun: true, assist: true } });
  gunner.send('crew', { seq: 2, generation: 0, action: 'cycle' });
  const selected = await pilot.wait('snapshot', (state) => state.aircraft[0]?.crew?.weapon === 'glide');
  assert.equal(selected.aircraft[0].generation, 0);
  assert.equal(selected.aircraft[0].weapons?.gun, 80);
  assert.ok(selected.aircraft[0].throttle < 0.5);
  assert.deepEqual(await gunner.wait('snapshot', (state) => state.tick === selected.tick), selected);
});

function peer(server: RoomServer) {
  const messages: ServerMessage[] = [];
  const connection = server.connect((text) => messages.push(JSON.parse(text)));
  return {
    connection, messages,
    send: (type: string, fields: object = {}) => connection.receive(JSON.stringify({ v, type, ...fields })),
    last<T extends ServerMessageType>(type: T) {
      const reply = messages.at(-1);
      assert.equal(reply?.type, type);
      return reply as Extract<ServerMessage, { type: T }>;
    },
  };
}

test('a connection restored to a new server instance still has its flight profile', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flight-restored-'));
  const store = openLocalProfiles(join(dir, 'save.sqlite'));
  try {
    const first = peer(new RoomServer(undefined, 8, store.profiles));
    await first.send('profile-open');
    const { profile } = first.connection;
    assert.equal(profile, await profileId(first.last('profile').code!));

    const server = new RoomServer(undefined, 8, store.profiles);
    const messages: ServerMessage[] = [];
    const restored = server.connect((text) => messages.push(JSON.parse(text)), false, undefined, profile);
    restored.receive(JSON.stringify({ v, type: 'create', mode: 'arcade' }));
    assert.ok(restored.joined, JSON.stringify(messages));
    restored.receive(JSON.stringify({ v, type: 'aircraft', archetype: 'trainer' }));
    assert.deepEqual(messages.filter(({ type }) => type === 'error'), []);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('hosts reuse one room across radio cycles, eject guests and can only open in briefing', () => {
  const server = new RoomServer(undefined, 8);
  const host = peer(server), guest = peer(server), watcher = peer(server);
  watcher.send('watch-games', { watching: true });
  host.send('create', { mode: 'sandbox' });
  host.send('plan', { plan: plan('shared') });
  const [room] = server.playing();
  const { code } = room;
  host.send('open-game', { open: 1 });
  host.last('error');
  for (let i = 0; i < 10; i++) {
    host.send('open-game', { open: true });
    const [game] = watcher.last('games').games;
    assert.match(game.channel, /^\d{5}$/);
    assert.equal(room.snapshot().channel, game.channel);
    const count = watcher.messages.length;
    host.send('open-game', { open: true });
    assert.equal(watcher.messages.length, count);
    assert.equal(room.channel, game.channel);
    host.send('open-game', { open: false });
    assert.deepEqual(watcher.last('games').games, []);
    assert.equal(room.snapshot().channel, undefined);
  }
  assert.deepEqual(server.playing(), [room]);
  guest.send('join', { code });
  guest.send('open-game', { open: true });
  assert.match(guest.last('error').message, /host/);
  host.send('open-game', { open: true });
  guest.send('open-game', { open: false });
  guest.last('error');
  host.send('open-game', { open: false });
  assert.deepEqual(guest.last('left'), { type: 'left', closed: true });
  assert.equal(guest.connection.joined, false);
  assert.equal(room.players.size, 1);
  assert.equal(room.code, code);
  assert.deepEqual(room.plan, plan('shared'));
  host.send('launch');
  host.send('open-game', { open: true });
  assert.match(host.last('error').message, /briefing/);
  assert.equal(room.listed, false);
  server.close();
});

test('browse from a private briefing validates before moving and immediately frees the old room', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const server = new RoomServer(undefined, 8);
  const host = peer(server), visitor = peer(server), other = peer(server);
  host.send('create', { mode: 'sandbox', listed: true });
  visitor.send('create', { mode: 'sandbox' });
  const [target, old] = server.playing();
  visitor.send('watch-games', { watching: true });
  assert.equal(visitor.last('games').games[0].channel, target.channel);
  assert.equal(target.channel, '04000');
  for (const code of [target.channel, old.code, 'FFFFFFFFFF']) {
    visitor.send('join-game', { code });
    visitor.last('error');
    assert.equal(old.players.size, 1);
  }
  other.send('join', { code: target.channel });
  other.last('error');
  other.send('join', { code: target.code });
  visitor.send('join-game', { code: target.code });
  assert.match(visitor.last('error').message, /two players/);
  assert.equal(old.players.size, 1);
  other.send('leave');
  visitor.send('join-game', { code: target.code });
  assert.equal(visitor.last('snapshot').code, target.code);
  assert.equal(old.players.size, 0);
  assert.deepEqual(server.playing(), [target]);
  other.send('join', { code: old.code });
  assert.match(other.last('error').message, /not found/);
  visitor.send('join-game', { code: target.code });
  assert.match(visitor.last('error').message, /Leave the current room first/);
  // Asking for the directory from inside a listed game is ignored rather than refused.
  const heard = visitor.messages.length;
  visitor.send('watch-games', { watching: true });
  assert.equal(visitor.messages.length, heard);
  for (let i = 1; i < 8; i++) peer(server).send('create', { mode: 'sandbox', listed: true });
  const dial = [0, ...server.playing().map((room) => Number(room.channel)), 100_000].sort((a, b) => a - b);
  assert.equal(dial.length, 10);
  for (let i = 1; i < dial.length; i++) assert.ok(dial[i] - dial[i - 1] >= 4000, 'games keep apart on the dial');
  server.close();
});

test('duplicate profile leaves both rooms unchanged and closing removes guest-only access', async (t) => {
  const store = openLocalProfiles(':memory:');
  const server = new RoomServer(undefined, 8, store.profiles);
  t.after(() => { server.close(); store.close(); });
  const host = peer(server), duplicate = peer(server), guest = peer(server);
  await host.send('profile-open');
  const code = host.last('profile').code!;
  await duplicate.send('profile-open', { code });
  host.send('create', { mode: 'arcade', listed: true });
  duplicate.send('create', { mode: 'arcade' });
  const [room, old] = server.playing();
  const before = room.snapshot();
  duplicate.send('join-game', { code: room.code });
  assert.match(duplicate.last('error').message, /profile is already/);
  assert.deepEqual(room.snapshot(), before);
  assert.equal(old.players.size, 1);
  const opening = peer(server);
  opening.send('create', { mode: 'sandbox' });
  opening.send('profile-open', { code });
  await opening.send('join-game', { code: room.code });
  assert.match(opening.last('error').message, /profile is already/);
  assert.equal(server.playing()[2].players.size, 1);
  const veteran = 'c'.repeat(64);
  const id = await profileId(veteran);
  store.profiles.create(id);
  store.profiles.award([{ id: 'seed', profile: id, kind: 'clear', credits: 600, cleared: { mission: 'bomb-or-rearm', seconds: 60 } }]);
  store.profiles.purchase(id, 'gunship');
  await guest.send('profile-open', { code: veteran });
  guest.send('join-game', { code: room.code });
  host.send('plan', { plan: plan('fortress') });
  assert.equal(room.snapshot().issue, undefined);
  host.send('open-game', { open: false });
  assert.deepEqual(room.plan, plan('fortress'));
  assert.match(room.snapshot().issue!, /Bomb, gun or rearm/);
});

test('advance publishes the listed phase at automatic launch', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const server = new RoomServer();
  const host = peer(server), watcher = peer(server);
  watcher.send('watch-games', { watching: true });
  host.send('create', { mode: 'sandbox', listed: true });
  const [listing] = watcher.last('games').games;
  assert.equal(listing.phase, 'briefing');
  host.send('ready', { ready: true });
  for (now = 100; now <= 2100; now += 100) server.advance();
  assert.deepEqual(watcher.last('games').games, [{ ...listing, phase: 'flying' }]);
  host.send('open-game', { open: false });
  assert.match(host.last('error').message, /briefing/);
  server.close();
});
