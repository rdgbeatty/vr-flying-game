import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { ClientSession, type OutgoingMessage } from '../src/client/session.ts';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { openLocalRunArchive } from '../src/server/local-run-archive.ts';
import { profileId } from '../src/server/profiles.ts';
import { RoomServer } from '../src/server/room-server.ts';
import type { FlightPlan } from '../src/shared/missions/plan.ts';
import { PROTOCOL_VERSION as v, type ServerMessage } from '../src/shared/protocol.ts';

// A player's place belongs to their flight profile and not to a window (ADR 104). These are real sessions against the real
// server. Like the Worker, nothing waits for one message before it hands over the next.

const idle = () => {};
const pending = new Set<Promise<void>>();
/** Until the server has dealt with everything it was sent. */
const settle = async () => { while (pending.size) await Promise.all(pending); };
const first: FlightPlan = { mission: 'first-strike', aircraft: ['trainer'] };

function world(t: TestContext, credits = 0) {
  const store = openLocalProfiles(':memory:', credits), runs = openLocalRunArchive(':memory:', idle);
  const server = new RoomServer(undefined, 8, store.profiles, runs.archive);
  t.after(() => { server.close(); store.close(); runs.close(); });
  /** One browser: every window of it shares the saved code. */
  const browser = () => {
    const disk: { code: string | null } = { code: null };
    return (invite = '') => {
      const heard: ServerMessage[] = [];
      let connection: ReturnType<RoomServer['connect']> | undefined;
      const transport = {
        get online() { return Boolean(connection); },
        send(message: OutgoingMessage) {
          const work = Promise.resolve(connection?.receive(JSON.stringify({ v, ...message }))).finally(() => pending.delete(work));
          pending.add(work);
        },
        connect() {
          connection = server.connect((text) => {
            const message = JSON.parse(text) as ServerMessage;
            heard.push(message);
            session.receive(message);
          });
          session.connectionChanged(true);
        },
        disconnect() {
          connection?.leave();
          connection = undefined;
          session.connectionChanged(false);
        },
      };
      const session: ClientSession = new ClientSession(transport, { load: () => disk.code, save: (code) => { disk.code = code; } },
        { changed: idle, snapshot: idle, joined: idle, left: idle, cleared: idle, rejected: idle });
      session.inviteCode = invite;
      transport.connect();
      const errors = () => heard.flatMap((message) => message.type === 'error' || message.type === 'progress-error' ? [message.message] : []);
      return { session, heard, errors, drop: transport.disconnect, connect: transport.connect };
    };
  };
  return { store, server, browser };
}

test('alone at the desk there is no room, and the flight is gone once it is over', async (t) => {
  const { server, browser } = world(t, 500);
  const { session, errors } = browser()();
  session.ensureProfile();
  await settle();
  session.purchase('bombs');
  await settle();
  assert.deepEqual(session.profile?.owned, ['bombs'], 'the shop needs no room');
  assert.equal(server.playing().length, 0);
  session.fly();
  await settle();
  assert.equal(server.playing()[0].solo, true);
  assert.equal(session.snapshot?.phase, 'flying');
  assert.ok(session.seat.seat);
  server.playing()[0].step(performance.now() + 50);
  session.openBriefing();
  await settle();
  assert.equal(server.playing().length, 0);
  assert.equal(session.lastRun?.outcome, 'back-to-briefing');
  assert.deepEqual(errors(), []);
});

test('nobody else gets into a flight alone, until its pilot asks a friend along', async (t) => {
  const { server, browser } = world(t);
  const pilot = browser()(), friend = browser()();
  pilot.session.fly();
  await settle();
  const [room] = server.playing(), { playerId } = pilot.session;
  friend.session.join(room.code);
  await settle();
  assert.match(friend.errors().at(-1)!, /not found/);
  pilot.session.host(true);
  await settle();
  assert.equal(pilot.session.solo, false);
  assert.equal(pilot.session.playerId, playerId);
  assert.ok(pilot.session.seat.seat, 'the pilot keeps flying');
  friend.session.join(room.code, true);
  await settle();
  assert.equal(room.players.size, 2);
  assert.deepEqual(room.plan.aircraft, ['trainer', 'trainer'], 'and the friend has an aircraft beside them');
  assert.deepEqual(server.playing(), [room]);
});

test('the server checks a flight alone as it would a room\'s', async (t) => {
  const { server, browser } = world(t, 100);
  const { session, errors } = browser()();
  for (const [plan, why] of [
    [{ mission: 'line-up', aircraft: ['trainer'] }, /completed First strike/],
    [{ mission: 'first-strike', aircraft: ['swift'] }, /unlocked the/],
  ] as const) {
    session.draft = { mission: plan.mission, aircraft: [...plan.aircraft] };
    session.profile ??= { balance: 0, owned: [], cleared: {} };
    session.ensureProfile();
    session['openProfile']();
    await settle();
    session.draft = { mission: plan.mission, aircraft: [...plan.aircraft] };
    session.fly();
    await settle();
    assert.match(errors().at(-1)!, why);
    assert.equal(session.requestPending, false);
  }
  assert.equal(server.playing().length, 0, 'a refused flight leaves nothing behind');
});

test('a second window takes over a flight alone, and the first can take it back', async (t) => {
  const { server, browser } = world(t);
  const open = browser();
  const old = open();
  old.session.fly();
  await settle();
  const [room] = server.playing(), { playerId } = old.session;
  const next = open();
  await settle();
  assert.deepEqual(server.playing(), [room]);
  assert.deepEqual([next.session.code, next.session.playerId, next.session.solo], [room.code, playerId, true]);
  assert.equal(next.session.seat.seat, undefined, 'nobody is dropped straight into the controls');
  next.session.claim('blue/pilot');
  await settle();
  assert.equal(room.snapshot().seats[0].occupant, playerId);
  assert.deepEqual([old.session.replaced, old.session.online, old.session.code], [true, false, undefined]);
  assert.equal(old.session.notice, 'Playing in another window.');
  old.session.resume();
  await settle();
  assert.equal(old.session.code, room.code);
  assert.deepEqual([old.session.replaced, next.session.replaced], [false, true]);
  assert.deepEqual([...old.errors(), ...next.errors()], []);
});

test('a second window on a shared game keeps the player\'s place and the host\'s role', async (t) => {
  const { server, browser } = world(t);
  const open = browser(), friend = browser()();
  const old = open();
  old.session.host(true);
  await settle();
  const [room] = server.playing();
  friend.session.join(room.code);
  await settle();
  friend.session.setReady(true);
  old.session.setReady(true);
  // Opened from the same link, and opened from a bookmark.
  for (const invite of [room.code, '']) {
    const next = open(invite);
    await settle();
    assert.equal(room.players.size, 2);
    assert.equal(next.session.code, room.code);
    assert.equal(next.session.hosting, true);
    assert.ok(next.session.reservation, 'the seat is kept in the briefing');
    assert.equal(next.session.reservation.ready, undefined, 'but not the throttle');
    assert.deepEqual(next.errors(), []);
    next.session.setPlan(first);
    await settle();
    assert.deepEqual(next.errors(), []);
  }
  assert.equal(friend.session.code, room.code);
});

test('an invitation opened in a second window goes to the friend, and the old game is over', async (t) => {
  const { server, browser } = world(t);
  const open = browser(), friend = browser()();
  const old = open();
  old.session.fly();
  friend.session.host(false);
  await settle();
  const theirs = server.playing().find(({ solo }) => !solo)!;
  const next = open(theirs.code);
  await settle();
  assert.equal(next.session.code, theirs.code);
  assert.deepEqual(server.playing(), [theirs]);
  assert.equal(theirs.players.size, 2);
});

test('after a dropped connection the host is still the host, and a friend does not wait for ever', async (t) => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const { server, browser } = world(t);
  const host = browser()(), friend = browser()();
  host.session.host(true);
  await settle();
  const [room] = server.playing();
  friend.session.join(room.code);
  await settle();
  const { playerId } = host.session;
  const pass = (ms: number) => {
    now += ms;
    friend.session.send({ type: 'ping', sent: now });
    server.advance();
  };
  host.drop();
  pass(20_000);
  assert.equal(room.players.size, 2, 'a reload takes a while');
  host.connect();
  await settle();
  assert.deepEqual([host.session.playerId, host.session.hosting], [playerId, true]);
  host.drop();
  pass(31_000);
  assert.equal(room.players.size, 1);
  assert.equal(room.owner(), friend.session.playerId);
  host.connect();
  await settle();
  assert.equal(host.session.code, room.code, 'there is still room for them as a guest');
  assert.equal(host.session.hosting, false);

  // The window is open but says nothing, as when a headset sleeps.
  pass(80_000);
  assert.equal(room.players.size, 2);
  pass(11_000);
  assert.equal(room.players.size, 1);
  assert.equal(host.session.code, undefined);
  assert.match(host.session.notice, /away/);
});

test('a place nobody else waits for is kept for five minutes, and then the server is empty', async (t) => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const { server, browser } = world(t);
  const open = browser(), watcher = browser()();
  const old = open();
  old.session.fly();
  await settle();
  old.drop();
  now += 290_000;
  server.advance();
  const next = open();
  await settle();
  assert.equal(next.session.solo, true);
  next.session.leave();
  next.session.host(true);
  await settle();
  watcher.session.watchGames(true);
  assert.equal(watcher.session.games?.length, 1);
  next.drop();
  assert.deepEqual(watcher.session.games, [], 'nobody is there to play with');
  now += 301_000;
  server.advance();
  assert.equal(server.playing().length, 0);
  assert.equal(server.hasRooms, false, 'so the Worker can sleep');
});

test('a purchase reaches the room the player is in, and nothing is paid for twice', async (t) => {
  const { server, store, browser } = world(t, 300);
  const open = browser();
  const old = open();
  old.session.host(false);
  await settle();
  const id = await profileId(old.session.recoveryCode);
  old.session.purchase('bombs');
  old.session.purchase('bombs');
  await settle();
  const [room] = server.playing(), [player] = room.players.values();
  assert.deepEqual(player.owned, ['bombs']);
  const next = open();
  next.session.purchase('bombs');
  await settle();
  next.session.purchase('trainer-armor');
  await settle();
  assert.deepEqual(player.owned, next.session.profile?.owned);
  assert.equal(player.balance, store.profiles.get(id)?.balance);
  assert.deepEqual(store.profiles.get(id)?.owned, ['bombs', 'trainer-armor']);
});

test('two windows of a new player share one profile', async (t) => {
  const { browser } = world(t);
  const open = browser();
  const a = open(), b = open();
  a.session.fly();
  b.session.ensureProfile();
  await settle();
  assert.equal(a.session.recoveryCode || b.session.recoveryCode, b.session.recoveryCode);
  assert.equal(a.session.replaced, true);
  assert.deepEqual([...a.errors(), ...b.errors()], []);
});
