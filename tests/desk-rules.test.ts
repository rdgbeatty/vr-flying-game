import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Rules, runUp } from '../src/client/lobby/desk/rules.ts';
import { ClientSession, type OutgoingMessage } from '../src/client/session.ts';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { openLocalRunArchive } from '../src/server/local-run-archive.ts';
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
  const transport = { online: true, send(message: OutgoingMessage) { sent.push(message); }, connect: idle, disconnect: idle };
  const session = new ClientSession(transport, { load: () => null, save: idle },
    { changed: idle, snapshot: idle, joined: idle, left: idle, cleared: idle, rejected: idle }, practice ? 'sandbox' : 'arcade');
  session.notice = '';
  session.profile = mine;
  const rules = new Rules(session);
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
  const store = openLocalProfiles(':memory:'), runs = openLocalRunArchive(':memory:', idle);
  const server = new RoomServer(undefined, 8, store.profiles, runs.archive);
  t.after(() => { server.close(); store.close(); runs.close(); });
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
  assert.deepEqual(host.sent, [{ type: 'create', mode: 'sandbox', listed: true, plan: { mission: 'first-strike', aircraft: ['bulwark'] } }]);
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

test('confirm close, open another room, then leave voluntarily', async t => {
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
  h.hold(undefined);
  h.pressHost();
  h.pressHost();
  assert.equal(h.pressHost(), 'WAIT');
  await sync();
  assert.equal(host.state().role, 'alone');
  assert.equal(server.playing().length, 0, 'alone again, the host has no room');
  assert.equal(host.state().outside, 'bulwark', 'but still the plan');
  assert.equal(host.state().radio.at, 135);
  assert.equal(h.browsing, true);
  assert.equal(guest.state().other.sign.word, 'CLOSED');
  assert.equal(guest.state().notice, '');
  assert.equal(guest.state().outside, 'bulwark');
  g.spread('hollow-coast');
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

test('a flight alone: nothing is sent until the engines have run up, and a new player gets a profile first', async t => {
  const { host, sync, server } = pair(t, false);
  const h = host.rules;
  assert.equal(h.throttle(true), undefined);
  h.step(runUp / 2);
  assert.deepEqual([host.state().throttle, host.state().starting, host.sent.length], [true, true, 0]);
  h.step(runUp);
  h.step(runUp);
  assert.deepEqual(host.sent.map(m => m.type), ['profile-open']);
  assert.equal(host.state().throttle, true, 'the throttle stays forward while the server is asked');
  assert.equal(h.throttle(true), 'WAIT');
  await sync();
  assert.deepEqual(host.sent.slice(1), [{ type: 'fly', mode: 'arcade', plan: { mission: 'first-strike', aircraft: ['trainer'] } }]);
  const [room] = server.playing();
  assert.equal(room.phase, 'flying');
  assert.equal(host.session.seat.seat?.role, 'pilot');
  assert.equal(host.session.solo, true);
  assert.equal(host.state().role, 'alone');
});

test('pulling back or changing the plan stops the engines, and the plan and seat go along', async t => {
  const { host, sync, server } = pair(t);
  const h = host.rules;
  h.place('bulwark', 'first-strike');
  assert.equal(h.sit('gunner'), undefined);
  assert.deepEqual(host.site('first-strike').solid?.[0].crew, ['open', 'me']);
  for (const stop of [() => h.throttle(false), () => h.place('bulwark', 'line-up'), () => h.sit('pilot')]) {
    h.throttle(true);
    h.step(1);
    stop();
    assert.deepEqual([host.state().throttle, host.state().starting], [false, false]);
    h.step(runUp);
  }
  assert.equal(host.sent.length, 0);
  h.sit('gunner');
  h.throttle(true);
  h.step(runUp);
  await sync();
  assert.deepEqual(host.sent, [{ type: 'fly', mode: 'sandbox', plan: { mission: 'line-up', aircraft: ['bulwark'] }, seat: 'observer' }]);
  assert.equal(host.session.seat.seat?.role, 'observer');
  assert.equal(h.pressHost(), 'IN FLIGHT');

  // Home again, the desk has the same plan and seat, and the server has nothing.
  host.session.openBriefing();
  assert.equal(host.session.code, undefined, 'without waiting for an answer');
  await sync();
  assert.equal(server.playing().length, 0);
  assert.equal(host.state().map.title, mission('line-up').label);
  assert.deepEqual(host.site('line-up').solid?.[0].crew, ['open', 'me']);
  assert.equal(h.browsing, true);
});

test('stepping out of a flight alone leaves it in the air, and a new plan calls it off', async t => {
  const { host, sync, server } = pair(t);
  const h = host.rules;
  h.throttle(true);
  h.step(runUp);
  await sync();
  host.session.release();
  await sync();
  assert.deepEqual([host.state().aloft, host.state().throttle], [true, false]);
  h.throttle(true);
  await sync();
  assert.ok(host.session.seat.seat, 'the throttle takes them back');
  host.session.release();
  await sync();
  assert.equal(h.place('swift', 'first-strike'), undefined);
  assert.equal(host.state().map.title, mission('first-strike').label, 'at once');
  await sync();
  assert.equal(server.playing().length, 0);
  assert.equal(h.pressHost(), undefined);
  await sync();
  assert.deepEqual(server.playing().map(room => room.plan), [{ mission: 'first-strike', aircraft: ['swift'] }]);
  assert.equal(host.state().role, 'host');
});

test('the throttle brings the game back from another window', () => {
  const d = desk(false, undefined, profile());
  d.receive({ type: 'replaced' });
  d.transport.online = false;
  assert.equal(d.state().notice, 'Playing in another window.');
  assert.equal(d.rules.throttle(true), 'WAIT');
  assert.equal(d.session.replaced, false);
  d.transport.online = true;
  d.session.connectionChanged(true);
  assert.equal(d.state().throttle, false, 'and nothing starts by itself');
});

test('a flight or room that is refused gives the throttle and the radio back', () => {
  const d = desk(true);
  d.rules.throttle(true);
  d.rules.step(runUp);
  assert.equal(d.state().throttle, true);
  d.receive({ type: 'error', message: 'At capacity' });
  assert.equal(d.state().notice, 'At capacity');
  assert.equal(d.state().throttle, false);
  d.rules.pressHost();
  assert.equal(d.state().throttle, false);
  assert.equal(d.rules.pressHost(), 'WAIT');
});

test('alone, the lesson weapon is bought before the flight', () => {
  const d = desk(false, undefined, profile({ balance: 100, cleared: { 'time-on-target': 60 } }));
  d.rules.place('trainer', 'first-bombs');
  assert.equal(d.rules.throttle(true), 'BUY FIRST');
  assert.equal(d.state().drawers.find(x => x.holds === 'weapons')?.trinkets.find(x => x.item === 'bombs')?.needed, true);
  d.receive({ type: 'profile', profile: profile({ owned: ['bombs'], cleared: { 'time-on-target': 60 } }) });
  assert.equal(d.rules.throttle(true), undefined);
});

test('buy the lesson weapon, clear the crew hold and launch', async t => {
  const { host, guest, sync, join, launch, store } = pair(t, false);
  const code = 'd'.repeat(64), id = await profileId(code);
  store.profiles.create(id);
  store.profiles.award([{ id: 'lesson', profile: id, kind: 'clear', credits: 100,
    cleared: { mission: 'time-on-target', seconds: 60 } }]);
  host.session.restoreProfile(code);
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
  guest.session.restoreProfile(code);
  await sync();
  host.rules.pressHost();
  await sync();
  await join();
  assert.deepEqual(host.state().shelf[2], { plane: 'bulwark', price: 250, from: 'friend', chosen: false });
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
  h.spread('hollow-coast');
  const charts = () => d.state().map.charts.map(c => c.id);
  assert.deepEqual(charts(), ['islands', 'hollow-coast'], 'no Veteran map before there is something to fly on it');
  assert.deepEqual(d.state().map.charts.filter(c => c.next).map(c => c.id), ['islands'], 'the map with the next mission glows');
  h.spread('veteran');
  assert.equal(d.state().map.chart, 'hollow-coast');
  d.receive({ type: 'profile', profile: profile({ cleared: { 'theater-strike': 30, 'veteran-theater-strike': 45 } }) });
  assert.deepEqual(charts(), ['islands', 'hollow-coast', 'veteran']);
  assert.equal(d.state().map.chart, 'hollow-coast');
  h.spread('veteran');
  assert.equal(d.site('veteran-theater-strike').done, true);
  assert.equal(d.site('veteran-north-field-raid').open, false);
  h.spread('islands');
  assert.equal(d.state().map.chart, 'islands');
  assert.equal(h.place('trainer', 'veteran-theater-strike'), undefined);
  assert.equal(d.state().map.place, 'hollow-coast');
  assert.equal(d.state().map.chart, 'veteran');
  assert.ok(d.site('veteran-theater-strike').solid);
  h.spread('islands');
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
  for (const place of ['islands', 'hollow-coast'] as const) {
    d.rules.spread(place);
    const { map } = d.state();
    assert.equal(map.place, place);
    assert.equal(map.charts.length, 3);
    assert.deepEqual(map.sites.map(s => s.id), arcadeMissions.filter(id => missionPlace(id) === place && !mission(id).veteran));
    assert.ok(map.sites.every(s => s.open));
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
  assert.equal(pilot.sent.length, 0, 'looking round makes no profile');
  assert.equal(pilot.rules.lay('trainer-armor'), undefined);
  pilot.rules.lay(undefined);
  pilot.rules.lay('trainer-armor');
  assert.deepEqual(pilot.sent.map(m => m.type), ['profile-open']);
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

test('the Veteran map takes the plan with it where the harder version is open', () => {
  const cleared = Object.fromEntries(arcadeMissions.filter(id => !mission(id).veteran && id !== 'search').map(id => [id, 1]));
  const { rules, state } = desk(false, undefined, profile({ cleared: { ...cleared }, owned: ['bulwark'] }));
  assert.equal(rules.place('bulwark', 'close-support'), undefined);
  rules.spread('veteran');
  assert.equal(state().map.sites.find(site => site.solid)?.id, 'veteran-close-support');
  rules.spread('hollow-coast');
  assert.equal(state().map.sites.find(site => site.solid)?.id, 'close-support');
  // Search has not been flown, so its Veteran version is locked, and the plan stays as it was.
  assert.equal(rules.place('bulwark', 'search'), undefined);
  rules.spread('veteran');
  assert.equal(state().map.title, mission('search').label);
});

const chosen = (d: ReturnType<typeof desk>) => d.state().shelf.filter(s => s.chosen).map(s => s.plane);

test('an aircraft that is picked up is the one to fly, and its stand says so at once', async t => {
  const alone = desk(false, undefined, profile({ owned: ['bulwark'], cleared: { 'first-strike': 20, 'line-up': 20, 'time-on-target': 20 } }));
  assert.deepEqual(chosen(alone), ['trainer']);
  assert.equal(alone.rules.pick('bulwark'), undefined);
  assert.deepEqual(chosen(alone), ['bulwark']);
  assert.equal(alone.state().outside, 'bulwark');
  assert.equal(alone.site('first-strike').solid?.[0].plane, 'bulwark', 'on the mission that was already planned');
  assert.equal(alone.rules.pick('swift'), 'NOT YOURS');
  assert.deepEqual(chosen(alone), ['bulwark']);

  const { host, guest, sync } = pair(t);
  const h = host.rules;
  h.place('bulwark', 'first-strike');
  h.pressHost();
  await sync();
  await sync();
  assert.equal(h.pick('fortress'), undefined);
  assert.deepEqual(chosen(host), ['fortress'], 'before the server has answered');
  host.see();
  assert.deepEqual(chosen(host), ['fortress'], 'and while an older snapshot still shows the last one');
  // Straight back to the one before, while the first change is still on its way.
  assert.equal(h.pick('bulwark'), undefined);
  await sync();
  assert.deepEqual(host.sent.filter(m => m.type === 'aircraft').map(m => m.archetype), ['fortress', 'bulwark']);
  assert.deepEqual(chosen(host), ['bulwark']);
  assert.equal(h.pick('bulwark'), undefined);
  assert.equal(host.sent.filter(m => m.type === 'aircraft').length, 2, 'the chosen one again asks for nothing');
  guest.session.watchGames(guest.rules.browsing);
  await sync();
  guest.rules.tune(host.state().radio.at);
  guest.rules.pressJoin();
  await sync();
  assert.equal(guest.rules.pick('trainer'), 'HOST ONLY', 'the crew of a two-seater fly what the host chose');
  assert.deepEqual(chosen(guest), ['bulwark']);
});

test('a player who steps out of a flight finds the desk, and the throttle takes them back', async t => {
  const { host, guest, sync, join, launch, server } = pair(t);
  const h = host.rules, g = guest.rules, [pilot] = ['blue/pilot'];
  h.place('bulwark', 'first-strike');
  h.pressHost();
  await sync();
  await sync();
  await join();
  h.throttle(true);
  g.throttle(true);
  await sync();
  launch();
  host.session.release();
  await sync();
  assert.equal(host.state().aloft, true);
  assert.equal(host.state().throttle, false);
  assert.deepEqual(host.state().other.sign, { word: 'IN FLIGHT', tone: 'orange' });
  assert.equal(h.place('bulwark', 'line-up'), 'IN FLIGHT', 'a friend is still flying it');
  assert.equal(h.pick('trainer'), 'IN FLIGHT');
  assert.equal(h.pressHost(), 'IN FLIGHT');
  assert.equal(g.browsing, false);
  assert.equal(h.throttle(true), undefined);
  assert.equal(host.state().throttle, true);
  await sync();
  assert.equal(host.session.seat.seat?.id, pilot);

  // After a win a friend may fly on, and the desk does not call them down.
  host.session.release();
  const [room] = server.playing();
  room['strike']!['complete'] = true;
  room.step(performance.now() + 3000);
  await sync();
  assert.equal(room.phase, 'debrief');
  assert.equal(host.state().aloft, true);
  assert.equal(h.place('bulwark', 'line-up'), 'IN FLIGHT', 'nor by a new plan');
  assert.equal(h.throttle(true), undefined);
  await sync();
  assert.equal(host.session.seat.seat?.id, pilot, 'and there is still a seat beside them');

  // With nobody left aboard, the host's next plan calls the flight off first.
  host.session.release();
  guest.session.release();
  await sync();
  const before = host.sent.length;
  assert.equal(h.place('bulwark', 'line-up'), undefined);
  assert.deepEqual(host.sent.slice(before).map(m => m.type), ['briefing', 'plan']);
  await sync();
  assert.equal(server.playing()[0].phase, 'briefing');
  assert.equal(host.state().aloft, false);
  assert.equal(host.state().map.title, mission('line-up').label);
  assert.ok(guest.session.reservation, 'both have their seats for the next one');
});

test('the card on the desk tells how the last flight went, until the next one', async t => {
  const { host, sync, server } = pair(t);
  const h = host.rules;
  const fly = async () => {
    h.throttle(true);
    h.step(runUp);
    await sync();
    server.playing()[0].step(performance.now() + 50);
  };
  h.place('bulwark', 'first-strike');
  assert.equal(host.state().report, undefined);
  await fly();
  assert.equal(host.state().report, undefined, 'not in the air');
  host.session.openBriefing();
  await sync();
  const { report } = host.state();
  assert.ok(report, 'there is a card after the flight');
  assert.equal(report.mission, mission('first-strike').label);
  assert.equal(report.result, 'ENDED');
  assert.equal(report.credits, undefined, 'practice pays nothing');
  assert.deepEqual(report.facts.slice(0, 4).map(([name]) => name), ['Time', 'Targets', 'Losses', 'Rearms']);
  await fly();
  assert.equal(host.state().report, undefined, 'and it goes with the next one');
  assert.equal(host.session.debriefStats, undefined);
});
