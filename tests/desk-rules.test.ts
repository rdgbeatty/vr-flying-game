import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Rules } from '../src/client/lobby/desk/rules.ts';
import { ClientSession, type OutgoingMessage } from '../src/client/session.ts';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { profileId } from '../src/server/profiles.ts';
import { RoomServer } from '../src/server/room-server.ts';
import { SIM_HZ } from '../src/shared/flight.ts';
import { mission, type Activity } from '../src/shared/missions/catalog.ts';
import { missionPlace } from '../src/shared/missions/places.ts';
import { arcadeMissions, defaultPlan } from '../src/shared/missions/plan.ts';
import type { Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v, type GameListing, type ServerMessage } from '../src/shared/protocol.ts';

const profile = (overrides: Partial<Profile> = {}): Profile => ({ balance: 0, owned: [], cleared: {}, ...overrides });
const idle = () => {};

// Keep transport and snapshot delivery separate so we can turn a lever twice before the first reply.
function desk(practice: boolean, server?: RoomServer, mine?: Profile) {
  const sent: OutgoingMessage[] = [];
  const transport = { online: true, send(message: OutgoingMessage) { sent.push(message); } };
  const session = new ClientSession(transport, { load: () => null, save: idle, forget: idle },
    { changed: idle, snapshot: idle, joined: idle, left: idle, cleared: idle, rejected: idle });
  session.notice = '';
  session.profile = mine;
  const rules = new Rules(session, practice);
  const state = () => rules.state();
  function receive(message: ServerMessage) {
    session.receive(message);
    rules.sync();
    rules.sync();
  }
  const connection = server?.connect(text => receive(JSON.parse(text)));
  let delivered = 0;
  async function send() {
    while (delivered < sent.length) await connection!.receive(JSON.stringify({ v, ...sent[delivered++] }));
  }
  function see() {
    const room = server?.playing().find(r => r.code === session.code);
    if (room) receive(room.snapshot());
    return state();
  }
  const site = (id: Activity) => state().map.sites.find(s => s.id === id)!;
  return { rules, session, transport, sent, state, receive, connection, send, see, site };
}

function pair(t: TestContext, practice = true) {
  const store = openLocalProfiles(':memory:');
  const server = new RoomServer(undefined, 8, store.profiles);
  t.after(() => { server.close(); store.close(); });
  const host = desk(practice, server), guest = desk(practice, server);
  async function sync() {
    await host.send();
    await guest.send();
    host.see();
    guest.see();
  }
  async function join() {
    guest.session.watchGames(guest.rules.browsing);
    await sync();
    guest.rules.tune(host.state().radio.at + 100);
    assert.equal(guest.state().radio.join.on, true);
    assert.equal(guest.rules.pressJoin(), undefined);
    await sync();
  }
  function launch() {
    const [room] = server.playing();
    const start = performance.now();
    for (let i = 1; i <= 2 * SIM_HZ; i++) room.step(start + i * 1000 / SIM_HZ);
    assert.equal(room.phase, 'flying');
    assert.ok(![...host.sent, ...guest.sent].some(m => m.type === 'launch'));
  }
  return { host, guest, sync, join, launch, server, store };
}

test('host, tune, join, suggest, accept, trade seats and launch on two throttles', async t => {
  const { host, guest, sync, launch } = pair(t);
  const h = host.rules, g = guest.rules;
  h.place('bulwark', 'first-strike');
  assert.deepEqual(host.site('first-strike').solid, [{ plane: 'bulwark', crew: ['me', 'open'] }]);
  assert.equal(host.sent.length, 0);
  assert.equal(h.pressHost(), undefined);
  assert.equal(h.pressHost(), 'WAIT');
  await sync();
  assert.deepEqual(host.sent.map(m => m.type), ['create', 'plan']);
  assert.equal(h.browsing, false);
  assert.deepEqual(host.state().other, { light: 1, friend: 'none', cable: 'reach', sign: { word: 'OPEN', tone: 'amber' } });
  const channel = host.state().radio.at;
  guest.session.watchGames(g.browsing);
  await sync();
  g.tune(channel - 1600);
  assert.equal(guest.state().radio.at, channel - 1600);
  assert.equal(guest.state().radio.code, host.state().radio.code);
  assert.deepEqual(guest.state().radio.stand, [{ plane: 'bulwark', crew: ['friend', 'open'] }]);
  assert.deepEqual(guest.state().other, { light: .6, friend: 'ghost', cable: 'off', sign: { word: 'FIRST STRIKE', tone: 'orange' } });
  assert.equal(g.pressJoin(), undefined);
  assert.equal(g.browsing, false);
  await sync();
  for (const d of [host, guest]) {
    d.rules.tune(0);
    d.rules.wheel(2, 1);
    assert.equal(d.state().radio.at, channel);
  }
  assert.equal(host.state().radio.mode, 'full');
  assert.equal(guest.state().radio.mode, 'in');
  assert.equal(guest.state().radio.host.on, false);
  assert.equal(g.pressHost(), 'HOST ONLY');
  assert.equal(g.test('trainer', 'first-strike'), 'HOST ONLY');
  assert.equal(g.place('trainer', 'first-strike'), 'HOST ONLY');
  assert.equal(g.place('helicopter', 'line-up'), undefined);
  await sync();
  assert.deepEqual(host.site('line-up').ghost, { by: 'friend', toys: [{ plane: 'helicopter', crew: ['friend', 'open'] }] });
  assert.equal(guest.site('line-up').ghost?.by, 'me');
  g.withdraw();
  await sync();
  assert.equal(host.site('line-up').ghost, undefined);
  g.place('helicopter', 'line-up');
  await sync();
  g.move('time-on-target');
  await sync();
  assert.equal(h.move('time-on-target'), undefined);
  await sync();
  assert.equal(host.state().outside, 'helicopter');
  assert.equal(host.site('time-on-target').ghost, undefined);
  assert.equal(host.state().other.sign.word, 'GUNNER');
  assert.equal(g.sit('pilot'), undefined);
  await sync();
  assert.deepEqual(host.site('time-on-target').solid?.[0].crew, ['friend', 'me']);
  assert.equal(host.state().other.sign.word, 'PILOT');
  h.throttle(true);
  h.throttle(true);
  await sync();
  assert.deepEqual(guest.state().other.sign, { word: 'READY', tone: 'green' });
  assert.equal(host.sent.filter(m => m.type === 'ready').length, 1);
  g.throttle(true);
  await sync();
  assert.equal(host.state().starting, true);
  assert.equal(guest.state().other.cable, 'go');
  h.throttle(false);
  await sync();
  assert.equal(guest.state().starting, false);
  h.place('bulwark', 'line-up');
  await sync();
  assert.equal(guest.state().throttle, false);
  await sync();
  assert.equal(guest.state().throttle, false);
  h.throttle(true);
  g.throttle(true);
  await sync();
  launch();
});

test('confirm close, reuse the room, then leave voluntarily', async t => {
  const { host, guest, sync, join, server } = pair(t);
  const h = host.rules, g = guest.rules;
  h.tune(135);
  h.pressHost();
  await sync();
  await join();
  g.place('swift', 'first-strike');
  await sync();
  h.place('bulwark', 'first-strike');
  await sync();
  assert.equal(guest.state().outside, 'bulwark');
  h.pressHost();
  assert.equal(host.state().radio.host.word, 'SURE?');
  h.hold('trainer');
  assert.equal(host.state().radio.host.word, 'CLOSE');
  h.pressHost();
  h.pressHost();
  assert.equal(h.pressHost(), 'WAIT');
  await sync();
  assert.equal(host.state().role, 'alone');
  assert.equal(host.state().radio.at, 135);
  assert.equal(h.browsing, true);
  assert.equal(guest.state().other.sign.word, 'CLOSED');
  assert.equal(guest.state().notice, '');
  assert.equal(guest.state().outside, 'bulwark');
  g.pull();
  assert.equal(guest.state().other.sign.word, 'MULTIPLAYER');
  h.pressHost();
  await sync();
  assert.equal(server.playing().length, 1);
  await join();
  h.pressHost();
  assert.deepEqual(guest.state().radio.join, { word: 'LEAVE', on: true });
  g.pressJoin();
  await sync();
  assert.equal(host.state().radio.host.word, 'CLOSE');
  assert.equal(guest.state().role, 'alone');
  assert.equal(guest.state().outside, 'bulwark');
  assert.notEqual(guest.state().other.sign.word, 'CLOSED');
});

test('two single seaters and the guest taking over on host disconnect', async t => {
  const { host, guest, sync, join } = pair(t);
  host.rules.place('trainer', 'first-strike');
  host.rules.pressHost();
  await sync();
  await join();
  assert.equal(guest.rules.place('bulwark', 'first-strike'), 'HOST ONLY');
  guest.rules.place('swift', 'first-strike');
  await sync();
  assert.deepEqual(guest.site('first-strike').solid, [
    { plane: 'trainer', crew: ['friend'] }, { plane: 'swift', crew: ['me'] },
  ]);
  assert.equal(host.state().other.sign.word, 'WINGMAN');
  assert.equal(guest.state().other.sign.word, 'LEADER');
  guest.rules.hold('bomber');
  assert.equal(guest.state().outside, 'bomber');
  guest.rules.hold(undefined);
  assert.equal(guest.state().outside, 'swift');
  guest.rules.throttle(true);
  await sync();
  host.connection!.leave();
  guest.see();
  assert.equal(guest.state().role, 'host');
  assert.equal(guest.state().throttle, false);
  assert.equal(guest.state().other.sign.word, 'OPEN');
  assert.equal(guest.state().outside, 'swift');
});

test('cold solo start waits for a profile, welcome and the matching plan', async t => {
  const { host, sync, launch } = pair(t, false);
  host.rules.throttle(true);
  assert.deepEqual(host.sent, [{ type: 'profile-open' }]);
  assert.equal(host.state().throttle, true);
  await sync();
  assert.deepEqual(host.sent.slice(1), [{ type: 'create', mode: 'arcade' }, { type: 'ready', ready: true }]);
  assert.equal(host.state().starting, true);
  launch();
});

test('pulling back immediately cancels readiness and keeps a usable unlisted room', async t => {
  const { host, sync, launch } = pair(t);
  const h = host.rules;
  h.place('bulwark', 'first-strike');
  h.sit('gunner');
  assert.deepEqual(host.site('first-strike').solid?.[0].crew, ['open', 'me']);
  h.throttle(true);
  assert.equal(h.throttle(false), undefined);
  assert.equal(host.state().throttle, false);
  await sync();
  await sync();
  assert.deepEqual(host.sent.map(m => m.type), ['create', 'plan', 'claim']);
  assert.equal(host.state().starting, false);
  assert.equal(h.browsing, true);
  h.sit('pilot');
  await sync();
  h.throttle(true);
  await sync();
  launch();
});

test('failed creation forgets the launch intent', () => {
  const d = desk(true);
  d.rules.throttle(true);
  d.receive({ type: 'error', message: 'At capacity' });
  assert.equal(d.state().notice, 'At capacity');
  assert.equal(d.state().throttle, false);
  d.rules.pressHost();
  assert.equal(d.state().throttle, false);
});

test('buy the lesson weapon, clear the crew hold and launch', async t => {
  const { host, guest, sync, join, launch, store } = pair(t, false);
  const code = 'd'.repeat(64), id = await profileId(code);
  store.profiles.create(id);
  store.profiles.award([{ id: 'lesson', profile: id, kind: 'clear', credits: 100,
    cleared: { mission: 'time-on-target', seconds: 60 } }]);
  host.session.openProfile(code);
  await sync();
  const h = host.rules, g = guest.rules;
  assert.equal(h.place('trainer', 'first-bombs'), undefined);
  h.pressHost();
  await sync();
  await join();
  assert.equal(h.throttle(true), 'BUY FIRST');
  assert.equal(g.throttle(true), 'WAIT');
  assert.equal(host.state().drawers.find(x => x.holds === 'weapons')?.trinkets.find(x => x.item === 'bombs')?.needed, true);
  assert.equal(guest.state().drawers.some(d => d.trinkets.some(x => x.needed)), false);
  h.lay('bombs');
  assert.deepEqual(host.state().till, { credits: 100, tray: 'bombs', price: 100, ready: true });
  assert.equal(h.crank(), undefined);
  h.sync();
  assert.equal(h.crank(), 'WAIT');
  assert.equal(host.state().till.ready, false);
  await sync();
  assert.equal(host.sent.filter(m => m.type === 'purchase').length, 1);
  assert.equal(host.state().till.tray, undefined);
  assert.equal(h.lay('bombs'), 'OWNED');
  assert.equal(h.throttle(true), undefined);
  assert.equal(g.throttle(true), undefined);
  await sync();
  launch();
});

test('a loan vanishes on departure, and a guest cannot take a borrowed plan home', async t => {
  const { host, guest, sync, join, store, server } = pair(t, false);
  const code = 'b'.repeat(64), id = await profileId(code);
  store.profiles.create(id);
  store.profiles.award([{ id: 'seed', profile: id, kind: 'clear', credits: 250, cleared: { mission: 'line-up', seconds: 20 } }]);
  store.profiles.purchase(id, 'bulwark');
  guest.session.openProfile(code);
  await sync();
  host.rules.pressHost();
  await sync();
  await join();
  assert.deepEqual(host.state().shelf[2], { plane: 'bulwark', price: 250, from: 'friend' });
  assert.equal(host.state().drawers.some(d => d.holds === 'bulwark'), false);
  assert.equal(host.rules.place('bulwark', 'line-up'), undefined);
  await sync();
  guest.rules.pressJoin();
  await sync();
  assert.equal(host.state().shelf[2].from, 'shop');
  assert.equal(host.rules.throttle(true), 'WAIT');
  assert.equal(guest.state().outside, 'bulwark');
  const other = desk(false, server);
  other.session.watchGames(other.rules.browsing);
  await other.send();
  other.rules.tune(host.state().radio.at);
  other.rules.pressJoin();
  await other.send();
  host.see();
  assert.equal(other.state().outside, 'bulwark');
  host.rules.pressHost();
  host.rules.pressHost();
  await sync();
  assert.equal(other.state().other.sign.word, 'CLOSED');
  assert.equal(other.state().outside, 'trainer');
  assert.equal(other.state().map.title, 'First strike');
});

test('the map follows a changed mission, respects progression and stays put on repeated sync', () => {
  const d = desk(false, undefined, profile({ cleared: { 'first-strike': 20 } }));
  const h = d.rules;
  assert.equal(d.site('line-up').next, true);
  assert.equal(d.site('first-strike').done, true);
  assert.equal(d.site('first-bombs').open, false);
  h.pull();
  assert.equal(d.state().map.veteran, undefined);
  d.receive({ type: 'profile', profile: profile({ cleared: { 'theater-strike': 30, 'veteran-theater-strike': 45 } }) });
  assert.equal(d.state().map.veteran, false);
  h.veteran(true);
  assert.equal(d.site('veteran-theater-strike').done, true);
  assert.equal(d.site('veteran-north-field-raid').open, false);
  h.pull();
  assert.equal(d.state().map.veteran, undefined);
  assert.equal(h.place('trainer', 'veteran-theater-strike'), undefined);
  assert.equal(d.state().map.place, 'hollow-coast');
  assert.equal(d.state().map.veteran, true);
  assert.ok(d.site('veteran-theater-strike').solid);
  h.pull();
  h.sync();
  assert.equal(d.state().map.place, 'islands');
  assert.ok(!d.state().map.sites.some(s => s.next));
});

test('practice has all standard sites in order, all toys, and a title even off the map', () => {
  const d = desk(true);
  assert.equal(d.state().map.title, 'Flight practice');
  assert.ok(d.state().map.sites.every(s => !s.solid));
  assert.equal(d.state().till.credits, undefined);
  assert.deepEqual(d.state().drawers, []);
  assert.ok(d.state().shelf.every(s => s.from === 'mine'));
  for (const place of ['islands', 'hollow-coast']) {
    const { map } = d.state();
    assert.equal(map.place, place);
    assert.equal(map.more, true);
    assert.deepEqual(map.sites.map(s => s.id), arcadeMissions.filter(id => missionPlace(id) === place && !mission(id).veteran));
    assert.ok(map.sites.every(s => s.open));
    d.rules.pull();
  }
  const before = JSON.stringify(d.state());
  assert.equal(JSON.stringify(d.state()), before);
  assert.equal(d.sent.length, 0);
});

test('testing a drop is silent and agrees with placement, even while offline or busy', () => {
  const d = desk(false, undefined, profile({ owned: ['kestrel'], cleared: { 'time-on-target': 30 } }));
  function refused(plane: 'trainer' | 'helicopter' | 'swift', on: Activity, why: string) {
    const count = d.sent.length;
    assert.equal(d.rules.test(plane, on), why);
    assert.equal(d.rules.place(plane, on), why);
    assert.equal(d.sent.length, count);
    assert.equal(d.state().notice, '');
  }
  refused('trainer', 'line-up', 'LOCKED');
  refused('swift', 'first-strike', 'NOT YOURS');
  refused('helicopter', 'first-bombs', 'WRONG AIRCRAFT');
  d.transport.online = false;
  refused('trainer', 'first-strike', 'OFFLINE');
  assert.equal(d.rules.crank(), 'OFFLINE');
  assert.equal(d.rules.throttle(true), 'OFFLINE');
  assert.equal(d.rules.pressHost(), 'OFFLINE');
  assert.equal(d.rules.pressJoin(), 'OFFLINE');
  d.transport.online = true;
  d.rules.pressHost();
  refused('trainer', 'first-strike', 'WAIT');
  assert.equal(d.rules.throttle(true), 'WAIT');
});

test('drawer contents, prerequisites, replacing and clearing the tray and retrying a failed purchase', () => {
  const d = desk(false), h = d.rules;
  h.lay('swift');
  assert.equal(h.crank(), 'WAIT');
  d.receive({ type: 'profile', profile: profile({ balance: 300, owned: ['kestrel', 'bulwark', 'trainer-armor'] }) });
  assert.deepEqual(d.state().shelf.map(s => s.plane), ['trainer', 'swift', 'bulwark', 'helicopter', 'fortress', 'bomber']);
  assert.deepEqual(d.state().drawers.map(x => x.holds), ['trainer', 'bulwark', 'helicopter', 'weapons', 'upgrades']);
  assert.equal(d.state().drawers[0].trinkets[0].owned, true);
  assert.ok(d.state().drawers[2].trinkets.some(x => x.item === 'rockets'));
  assert.ok(d.state().drawers[3].trinkets.some(x => x.item === 'designator'));
  assert.equal(h.crank(), 'TOO FEW CREDITS');
  assert.equal(h.lay('bulwark'), 'OWNED');
  for (const item of ['laser-range', 'glide-range', 'swift-armor'] as const) {
    h.lay(item);
    assert.equal(d.state().till.ready, false);
    assert.equal(h.crank(), 'BUY FIRST');
  }
  h.lay(undefined);
  assert.equal(d.state().till.price, undefined);
  h.lay('rockets');
  assert.equal(h.crank(), undefined);
  d.receive({ type: 'progress-error', message: 'Try later' });
  assert.equal(d.state().notice, 'Try later');
  assert.equal(d.state().till.tray, 'rockets');
  assert.equal(h.crank(), undefined);
  h.sync();
  assert.equal(h.crank(), 'WAIT');
  assert.deepEqual(d.sent.map(m => m.type), ['profile-open', 'purchase', 'purchase']);
});

test('a new pilot gets a profile with the first thing they lay on the tray, and once', async t => {
  const store = openLocalProfiles(':memory:', 150), server = new RoomServer(undefined, 8, store.profiles);
  t.after(() => { server.close(); store.close(); });
  const pilot = desk(false, server);
  assert.equal(pilot.state().till.credits, 0, 'the till shows an empty purse and not a blank');
  pilot.rules.lay(undefined);
  assert.deepEqual(pilot.sent, [], 'looking round makes no profile');
  assert.equal(pilot.rules.lay('trainer-armor'), undefined);
  pilot.rules.lay(undefined);
  pilot.rules.lay('trainer-armor');
  assert.deepEqual(pilot.sent, [{ type: 'profile-open' }]);
  await pilot.send();
  assert.equal(pilot.state().till.credits, 150);
  assert.equal(pilot.rules.crank(), undefined);
  await pilot.send();
  assert.deepEqual(pilot.session.profile?.owned, ['trainer-armor']);
  assert.equal(pilot.state().till.tray, undefined);
});

test('radio wraps each wheel independently and finds the closest game in the right mode', () => {
  const d = desk(true), h = d.rules;
  assert.deepEqual(d.state().other, { light: 0, friend: 'none', cable: 'off', sign: { word: 'MULTIPLAYER', tone: 'dark' } });
  h.wheel(2, -1);
  assert.equal(d.state().radio.code, '00900');
  h.wheel(2, 1);
  assert.equal(d.state().radio.at, 0);
  h.tune(1999);
  assert.equal(d.state().radio.mode, 'quiet');
  h.tune(2000);
  assert.equal(d.state().radio.mode, 'search');
  const game: GameListing = { channel: '10000', code: 'ABCDEFGHIJ', plan: defaultPlan('sandbox'),
    mode: 'sandbox', phase: 'briefing', players: 1 };
  d.session.games = [{ ...game, channel: '12000', players: 2 }, { ...game, channel: '11200', mode: 'arcade' }, game];
  h.tune(11200);
  assert.deepEqual(d.state().radio.stations.map(s => s.at), [10000, 12000]);
  assert.equal(d.state().radio.code, '12000');
  assert.equal(d.state().radio.join.on, false);
  assert.equal(h.pressJoin(), 'FULL');
  h.tune(8399);
  assert.equal(d.state().radio.mode, 'search');
  h.tune(8400);
  assert.equal(d.state().radio.join.on, true);
  d.session.games = [];
  assert.equal(d.state().radio.mode, 'search');
  assert.equal(h.pressJoin(), 'WAIT');
  assert.equal(d.sent.length, 0);
});

test('solo ready follows confirmation of both a different plan and the chosen seat', async t => {
  const { host, sync, launch } = pair(t);
  host.rules.place('bulwark', 'first-strike');
  host.rules.sit('gunner');
  host.rules.throttle(true);
  await host.send();
  assert.deepEqual(host.sent.map(m => m.type), ['create', 'plan']);
  host.see();
  assert.deepEqual(host.sent.map(m => m.type), ['create', 'plan', 'claim']);
  await sync();
  assert.deepEqual(host.sent.at(-1), { type: 'ready', ready: true });
  assert.equal(host.session.reservation?.role, 'observer');
  await sync();
  launch();
});

test('a lone player can browse and join from an unlisted room', async t => {
  const { host, guest, sync, join, server } = pair(t);
  guest.rules.throttle(true);
  guest.rules.throttle(false);
  host.rules.pressHost();
  await sync();
  assert.equal(server.playing().length, 2);
  await join();
  assert.equal(guest.state().role, 'guest');
  assert.equal(server.playing().length, 1);
});

test('a pushed throttle stays where it is until the server has had time to answer', async t => {
  const { host, guest, sync, join } = pair(t);
  assert.equal(host.rules.pressHost(), undefined);
  await sync();
  await sync();
  await join();
  assert.equal(host.rules.throttle(true), undefined);
  // Snapshots already on their way still say that the host is not ready.
  for (let i = 0; i < 3; i++) assert.equal(host.see().throttle, true);
  await sync();
  assert.equal(host.state().throttle, true);
  // A guest's choice can clear it, and then it does come back.
  guest.rules.throttle(true);
  await sync();
  assert.equal(host.rules.throttle(false), undefined);
  assert.equal(host.see().throttle, false);
  await sync();
  assert.equal(host.state().throttle, false);
  // A push that never arrives is given up after a second and a half.
  assert.equal(host.rules.throttle(true), undefined);
  assert.equal(host.see().throttle, true);
  const late = structuredClone(host.session.snapshot!);
  host.receive({ ...late, tick: late.tick + 60 });
  assert.equal(host.state().throttle, false);
});

test('the Veteran switch takes the plan with it where the harder version is open', () => {
  const cleared = Object.fromEntries(arcadeMissions.filter(id => !mission(id).veteran && id !== 'search').map(id => [id, 1]));
  const { rules, state } = desk(false, undefined, profile({ cleared: { ...cleared }, owned: ['bulwark'] }));
  assert.equal(rules.place('bulwark', 'close-support'), undefined);
  rules.veteran(true);
  assert.equal(state().map.sites.find(site => site.solid)?.id, 'veteran-close-support');
  rules.veteran(false);
  assert.equal(state().map.sites.find(site => site.solid)?.id, 'close-support');
  // Search has not been flown, so its Veteran version is locked, and the plan stays as it was.
  assert.equal(rules.place('bulwark', 'search'), undefined);
  rules.veteran(true);
  assert.equal(state().map.title, mission('search').label);
});
