import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom, type Preset } from './rooms.ts';
import { Room } from '../src/server/room.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { fromMission, withMission } from '../src/shared/missions/plan.ts';
import type { Profile, Unlock } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v, type ServerMessage, type Snapshot } from '../src/shared/protocol.ts';
import type { Activity } from '../src/shared/strike.ts';
import { panelSwitches, switchVisible, type CockpitAction } from '../src/client/cockpit-actions.ts';
import { CrewMenu, comfortRowsFor, CONFIRM_MS } from '../src/client/cockpit-menu.ts';
import { controlGuide, holdLabel, telemetry, weaponStatus } from '../src/client/flight-text.ts';
import { LobbyMenu, type MenuView } from '../src/client/lobby/lobby-menu.ts';
import {
  crewReady, earningsSummary, gameLabel, missionRequest, planSummary, roomTitle, selectedMission, sharedSummary,
  suggestionText, unlockChoices,
} from '../src/client/lobby/lobby-text.ts';
import { deriveSeat, noSeatSwitch, seatSwitchOffer, unseated } from '../src/client/seat-context.ts';
import { ClientSession, type OutgoingMessage, type SessionEvents } from '../src/client/session.ts';
import { comfortRows, defaultCockpitSettings, defaultLobbyOptions, stepSlider, Store } from '../src/client/settings.ts';

const code = '0123456789';

/** A real server room with players seated by id, for client-side fixtures. */
function seated(layout: Preset, activity: Activity, seats: Record<string, string>): Snapshot {
  const room = flyingRoom(code, layout, activity, 'standard');
  for (const [player, seat] of Object.entries(seats)) {
    room.join(player);
    assert.equal(room.handle(player, { v, type: 'claim', seat }, 0), undefined);
  }
  return room.snapshot();
}

const controls = (snapshot: Snapshot, player: string, pending = false) => {
  const context = deriveSeat(snapshot, player, undefined);
  return { capabilities: context.capabilities, seatSwitch: seatSwitchOffer(context, pending) };
};

test('seat capabilities follow the aircraft, role and mission', () => {
  assert.equal(deriveSeat(undefined, 'a', undefined), unseated);
  const strike = seated('separate', 'strike', { a: 'blue/pilot' });
  const pilot = deriveSeat(strike, 'a', undefined);
  assert.equal(pilot.flight?.id, 'blue');
  assert.equal(pilot.station?.input, 'flight');
  assert.deepEqual({ ...pilot.capabilities }, {
    role: 'pilot', flies: true, armedAircraft: true, payloadLocked: false, crewPilot: false, payloadPilot: false,
    rotaryPilot: false, gunner: false, glideAvailable: false, poweredTurret: false, windowGun: false, scopeAvailable: false, host: true,
  });
  assert.equal(deriveSeat(strike, 'stranger', undefined).seat, undefined);

  const bulwark = deriveSeat(seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' }), 'b', undefined).capabilities;
  assert.equal(bulwark.gunner, true);
  assert.equal(bulwark.glideAvailable, true);
  assert.equal(bulwark.poweredTurret, true);
  assert.equal(bulwark.flies, false);
  assert.equal(bulwark.host, false);

  const gunship = deriveSeat(seated('fortress', 'escort', { a: 'blue/observer' }), 'a', undefined).capabilities;
  assert.equal(gunship.scopeAvailable, true);
  assert.equal(gunship.windowGun, true);
  assert.equal(gunship.poweredTurret, false);

  const bomber = deriveSeat(seated('bomber', 'defense', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  assert.equal(bomber.payloadPilot, true);
  assert.equal(bomber.crewPilot, true);
  assert.equal(bomber.poweredTurret, false, 'the pilot does not get the gunner yoke');
  const ball = deriveSeat(seated('bomber', 'defense', { a: 'blue/pilot', b: 'blue/observer' }), 'b', undefined).capabilities;
  assert.equal(ball.poweredTurret, true, 'the Lantern ball gunner uses the powered yoke');
  const endless = deriveSeat(seated('bomber', 'endless', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  assert.equal(endless.armedAircraft, true, 'a pilot keeps forward guns so single-seaters can defend themselves');

  const helicopter = deriveSeat(seated('rotary', 'flight', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  assert.equal(helicopter.rotaryPilot, true);
});

test('a scored mission locks bombs until the profile owns Arcade payload', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.begin();
  room.join('a');
  room.setProfile('a', 'profile-a', { balance: 0, owned: [], cleared: {} });
  room.handle('a', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const snapshot = room.snapshot();
  assert.equal(deriveSeat(snapshot, 'a', { balance: 0, owned: [], cleared: {} }).capabilities.payloadLocked, true);
  assert.equal(deriveSeat(snapshot, 'a', { balance: 0, owned: ['payload'], cleared: {} }).capabilities.payloadLocked, false);
  const locked = controls(snapshot, 'a');
  assert.equal(switchVisible(locked, 'drop'), false);
  assert.equal(switchVisible(controls(seated('separate', 'strike', { a: 'blue/pilot' }), 'a'), 'drop'), true);
});

test('cockpit switches match the seat', () => {
  const strike = seated('separate', 'strike', { a: 'blue/pilot', b: 'orange/pilot' });
  assert.equal(switchVisible(controls(strike, 'a'), 'restart'), true, 'host restarts');
  assert.equal(switchVisible(controls(strike, 'b'), 'restart'), false, 'guest cannot restart');
  assert.equal(switchVisible(controls(strike, 'a'), 'hold'), false);
  const crew = seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' });
  assert.equal(switchVisible(controls(crew, 'a'), 'hold'), true);
  assert.deepEqual([...panelSwitches], ['assist', 'hold', 'drop', 'zoom'], 'only frequent actions are console switches');
  assert.equal(switchVisible(controls(crew, 'b'), 'assist'), false);
  assert.equal(switchVisible(controls(crew, 'b'), 'switch-seat'), false, 'no seat change without Assisted Crew');
});

test('Assisted Crew offers the open seat and blocks it while a change is pending', () => {
  const alone = seated('shared', 'crew', { a: 'blue/pilot' });
  const context = deriveSeat(alone, 'a', undefined);
  assert.equal(context.alternateSeat?.id, 'blue/observer');
  assert.deepEqual(seatSwitchOffer(context, false), { label: 'Switch to gunner', available: true });
  assert.equal(seatSwitchOffer(context, true).available, false);
  assert.equal(seatSwitchOffer(context, true).label, 'Switching…');
  const gunner = deriveSeat(seated('shared', 'crew', { a: 'blue/observer' }), 'a', undefined);
  assert.equal(seatSwitchOffer(gunner, false).label, 'Take controls');
  const full = deriveSeat(seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' }), 'a', undefined);
  assert.equal(seatSwitchOffer(full, false).label, 'Seat occupied');
  assert.equal(seatSwitchOffer(unseated, false), noSeatSwitch);
});

test('the crewmate figure is the other seat in a shared cabin, a player or the autopilot', () => {
  const full = seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' });
  assert.deepEqual(deriveSeat(full, 'a', undefined).crewmate, { station: aircraftDefinitions.bulwark.stations[1], tracked: true });
  assert.equal(deriveSeat(full, 'b', undefined).crewmate?.station.role, 'pilot');
  // Alone in the gunner seat, the autopilot flies and is drawn posed; alone as pilot, the gunner seat is empty.
  const gunner = deriveSeat(seated('shared', 'crew', { a: 'blue/observer' }), 'a', undefined).crewmate;
  assert.deepEqual(gunner, { station: aircraftDefinitions.bulwark.stations[0], tracked: false });
  assert.equal(deriveSeat(seated('shared', 'crew', { a: 'blue/pilot' }), 'a', undefined).crewmate, undefined);
  assert.equal(deriveSeat(seated('rotary', 'flight', { a: 'blue/pilot', b: 'blue/observer' }), 'a', undefined).crewmate?.tracked, true);
  assert.equal(deriveSeat(seated('fortress', 'escort', { a: 'blue/pilot', b: 'blue/observer' }), 'b', undefined).crewmate?.tracked, true);
  // The Lantern ball is sealed off, and wingmen fly separate aircraft.
  assert.equal(deriveSeat(seated('bomber', 'defense', { a: 'blue/pilot', b: 'blue/observer' }), 'a', undefined).crewmate, undefined);
  assert.equal(deriveSeat(seated('separate', 'flight', { a: 'blue/pilot', b: 'orange/pilot' }), 'a', undefined).crewmate, undefined);
});

function session(online = true, saved: string | null = null) {
  const sent: OutgoingMessage[] = [];
  const events: string[] = [];
  const handlers: SessionEvents = {
    changed: () => events.push('changed'), snapshot: () => events.push('snapshot'), joined: (room) => events.push(`joined ${room}`),
    left: () => events.push('left'), cleared: () => events.push('cleared'), rejected: () => events.push('rejected'),
  };
  const transport = { online, send: (message: OutgoingMessage) => { sent.push(message); } };
  const stored: string[] = [];
  const client = new ClientSession(transport,
    { load: () => saved, save: (value) => { stored.push(value); }, forget: () => { stored.push('forgotten'); } }, handlers);
  return { client, sent, events, transport, stored };
}

test('the session reopens the saved profile and rejoins the invited room on connect', () => {
  const { client, sent } = session(true, 'a'.repeat(64));
  client.inviteCode = code.toLowerCase();
  client.connectionChanged(true);
  assert.deepEqual(sent, [{ type: 'profile-open', code: 'a'.repeat(64) }, { type: 'join', code }]);
  assert.equal(client.requestPending, true);
  client.join(code);
  assert.equal(sent.length, 2, 'a pending request blocks another');
});

test('a saved code the server no longer knows is forgotten and replaced while joining', () => {
  const { client, sent, stored } = session(true, 'a'.repeat(64));
  client.connectionChanged(true);
  client.receive({ type: 'profile-missing', code: 'a'.repeat(64) });
  assert.deepEqual(stored, ['forgotten']);
  assert.equal(sent.length, 1, 'browsing without a game creates no profile');
  client.receive({ type: 'profile-missing', code: 'b'.repeat(64) });
  assert.equal(client.progressMessage, 'Flight profile code was not found.', 'a typed code that is wrong is reported');

  const joining = session(true, 'a'.repeat(64));
  joining.client.join(code);
  joining.client.receive({ type: 'profile-missing', code: 'a'.repeat(64) });
  assert.deepEqual(joining.sent.at(-1), { type: 'profile-open' }, 'a player joining a game gets a fresh profile');
});

test('the session tracks room membership, snapshots and disconnects', () => {
  const { client, events, transport } = session();
  client.receive({ type: 'welcome', v, playerId: 'a', code });
  assert.equal(client.code, code);
  assert.ok(events.includes(`joined ${code}`));
  const first = seated('separate', 'strike', { a: 'blue/pilot' });
  client.receive(first);
  assert.equal(client.seat.seat?.id, 'blue/pilot');
  client.receive({ ...first, tick: first.tick - 1, seats: [] });
  assert.equal(client.snapshot, first, 'older snapshots are ignored');
  client.receive({ ...first, code: 'FFFFFFFFFF' });
  assert.equal(client.snapshot, first, 'snapshots for another room are ignored');

  transport.online = false;
  client.connectionChanged(false);
  assert.equal(client.code, undefined);
  assert.equal(client.seat, unseated);
  assert.equal(client.inviteCode, code, 'the room is rejoined after reconnecting');
  assert.match(client.notice, /Reconnecting/);
  assert.ok(events.includes('cleared'));
});

test('server errors release a pending request and notify the shell', () => {
  const { client, events } = session();
  client.join(code);
  client.receive({ type: 'error', message: 'Room not found.' });
  assert.equal(client.requestPending, false);
  assert.equal(client.notice, 'Room not found.');
  assert.ok(events.includes('rejected'));
  client.receive({ type: 'welcome', v, playerId: 'a', code });
  client.receive({ type: 'left' } satisfies ServerMessage);
  assert.equal(client.code, undefined);
  assert.equal(client.inviteCode, '');
  assert.ok(events.includes('left'));
});

test('the session creates arcade and sandbox rooms and watches games only while browsing', () => {
  const { client, sent, stored } = session();
  client.create('arcade', true);
  assert.deepEqual(sent, [{ type: 'profile-open' }], 'arcade opens a new profile first');
  client.create('arcade', true);
  assert.equal(sent.length, 1, 'one start at a time');
  client.receive({ type: 'profile', profile: { balance: 0, owned: [], cleared: {} }, code: 'b'.repeat(64) });
  assert.deepEqual(stored, ['b'.repeat(64)]);
  assert.equal(client.recoveryCode, 'b'.repeat(64));
  assert.deepEqual(sent.at(-1), { type: 'create', mode: 'arcade', listed: true }, 'and starts the game once it opens');
  client.requestPending = false;
  client.create('sandbox', false);
  assert.deepEqual(sent.at(-1), { type: 'create', mode: 'sandbox' });

  client.requestPending = false;
  const before = sent.length;
  client.watchGames(true);
  client.watchGames(true);
  assert.deepEqual(sent.slice(before), [{ type: 'watch-games', watching: true }]);
  client.receive({ type: 'games', games: [{ code, mode: 'arcade', phase: 'briefing', plan: { mission: 'strike',
    aircraft: ['trainer', 'trainer'] }, players: 2 }] });
  assert.equal(client.games?.length, 1);
  client.watchGames(false);
  assert.equal(client.games, undefined);
});

/** A sandbox room in its briefing with two players, who take seats themselves. */
function briefing() {
  const room = new Room(code, { mode: 'sandbox' });
  room.join('host');
  room.join('guest');
  return room;
}

const occupants = (room: Room) => room.snapshot().seats.map(({ id, occupant }) => [id, occupant]);

/** A lobby menu for a client that sees the room's latest snapshot. */
function lobby(room: Room, playerId: string, owned: Unlock[] = [], platform: 'desktop' | 'vr' = 'vr', cleared: Profile['cleared'] = {}) {
  const fixture = session();
  const { client } = fixture;
  client.playerId = playerId;
  client.code = code;
  if (room.mode === 'arcade') client.profile = { balance: 0, owned, cleared };
  const menu = new LobbyMenu(client, new Store(defaultLobbyOptions), new Store(defaultCockpitSettings),
    { copyInvite: () => undefined, changed: () => undefined }, { platform, practice: false });
  const view = () => {
    client.snapshot = room.snapshot();
    return menu.view();
  };
  return { ...fixture, menu, view };
}

const tiles = (view: MenuView) => view.sections.flatMap((section) => section.tiles);
const tile = (view: MenuView, id: string) => tiles(view).find((entry) => entry.id === id);

test('a briefing seats the crew itself, trades seats aboard a two-seater, and launches on the host\'s word', () => {
  const room = briefing();
  assert.deepEqual(occupants(room), [['blue/pilot', 'host'], ['orange/pilot', 'guest']], 'wingmen each fly their own aircraft');
  assert.deepEqual(room.snapshot().plan.aircraft, ['trainer', 'trainer']);
  assert.equal(room.snapshot().aircraft.length, 0, 'no aircraft fly in the briefing');
  assert.match(room.handle('guest', { v, type: 'claim', seat: 'blue/pilot' }, 0)!, /own aircraft/);
  assert.match(room.handle('guest', { v, type: 'plan', plan: { mission: 'strike', aircraft: ['trainer'] } }, 0)!, /host/);
  assert.match(room.handle('host', { v, type: 'plan', plan: { mission: 'defense', aircraft: ['fortress'] } }, 0)!, /bomb mount/);
  assert.equal(room.handle('host', { v, type: 'plan', plan: { mission: 'crew', aircraft: ['bulwark'] } }, 0), undefined);
  assert.deepEqual(occupants(room), [['blue/pilot', 'host'], ['blue/observer', 'guest']], 'a two-seater carries both players');
  assert.equal(room.handle('guest', { v, type: 'claim', seat: 'blue/pilot' }, 0), undefined);
  assert.deepEqual(occupants(room), [['blue/pilot', 'guest'], ['blue/observer', 'host']], 'crewmates trade seats');
  assert.equal(crewReady(room.snapshot()), false);
  assert.match(room.handle('host', { v, type: 'launch' }, 0)!, /ready/);
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(crewReady(room.snapshot()), true, 'launching is the host\'s own ready');
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  const flying = room.snapshot();
  assert.equal(flying.phase, 'flying');
  assert.deepEqual(flying.aircraft.map(({ id, archetype }) => [id, archetype]), [['blue', 'bulwark']]);
  assert.equal(deriveSeat(flying, 'host', undefined).capabilities.gunner, true);
  assert.equal(flying.strike?.run, 0);

  room.handle('host', { v, type: 'end-mission', run: 0 }, 0);
  room.step(33);
  assert.equal(room.snapshot().phase, 'debrief');
  room.handle('host', { v, type: 'restart', seq: 1, run: 0 }, 0);
  assert.equal(room.snapshot().phase, 'flying');
  assert.equal(room.snapshot().strike?.run, 1, 'each run has its own number');
  room.handle('host', { v, type: 'briefing' }, 0);
  const back = room.snapshot();
  assert.equal(back.phase, 'briefing');
  assert.equal(back.aircraft.length, 0);
  assert.equal(back.seats[0].occupant, 'guest', 'players keep their seats in the briefing');
  assert.equal(back.seats[0].ready, undefined, 'readiness clears');

  room.handle('host', { v, type: 'plan', plan: { mission: 'strike', aircraft: ['swift'] } }, 0);
  assert.deepEqual(room.snapshot().plan.aircraft, ['swift', 'trainer'], 'a single-seater lets the guest bring their own');
  assert.deepEqual(occupants(room), [['blue/pilot', 'host'], ['orange/pilot', 'guest']]);
  assert.equal(room.handle('guest', { v, type: 'aircraft', archetype: 'swift' }, 0), undefined);
  assert.deepEqual(room.snapshot().plan.aircraft, ['swift', 'swift']);
  assert.match(room.handle('guest', { v, type: 'aircraft', archetype: 'bomber' }, 0)!, /Only the host chooses a two-seater/);
  room.leave('guest', 0);
  room.handle('host', { v, type: 'launch' }, 0);
  room.join('late');
  assert.deepEqual(room.snapshot().aircraft.map(({ id, archetype }) => [id, archetype]), [['blue', 'swift'], ['orange', 'trainer']],
    'a wingman who joins in flight gets their own aircraft');
  assert.equal(room.handle('late', { v, type: 'claim', seat: 'orange/pilot' }, 0), undefined);
  room.handle('host', { v, type: 'briefing' }, 0);
  room.handle('late', { v, type: 'aircraft', archetype: 'swift' }, 0);
  room.leave('host', 0);
  assert.deepEqual(room.snapshot().plan.aircraft, ['swift'], 'the remaining player leads in their own aircraft');
  assert.deepEqual(occupants(room), [['blue/pilot', 'late']]);
});

test('lobby labels match between desktop and VR', () => {
  const snapshot = seated('shared', 'crew', { a: 'blue/pilot' });
  assert.equal(roomTitle(snapshot), `Crew training · ${code} · 1/2 players`);
  assert.equal(roomTitle({ ...snapshot, listed: true }), 'Crew training · Game 6789 · 1/2 players');
  const plan = { mission: 'flight' as const, aircraft: ['trainer' as const, 'trainer' as const] };
  assert.equal(gameLabel({ code, mode: 'sandbox', phase: 'briefing', plan, players: 2 }), 'Flight practice · Game 6789 · 2/2 · Full');
  assert.equal(gameLabel({ code, mode: 'arcade', phase: 'flying', plan: { mission: 'crew', aircraft: ['bulwark'] }, players: 1 }),
    'Crew training · Game 6789 · 1/2 · In flight');
  assert.equal(planSummary({ mission: 'defense', aircraft: ['bomber'], intensity: 'hard' }),
    'Bombing sortie · Starter Island · Lantern Bomber · Hard');

  const { client } = session();
  client.profile = { balance: 40, owned: ['bulwark'], cleared: {} };
  assert.deepEqual(unlockChoices(client).map(({ label, enabled }) => [label, enabled]), [
    ['Weapons · Arcade payload · 40', true], ['Aircraft · Bulwark · Owned', false],
    ['Aircraft · Swift · 80', false], ['Aircraft · Kestrel helicopter · 80', false],
    ['Aircraft · Portside Gunship · 100', false], ['Aircraft · Lantern Bomber · 100', false],
  ]);

  const arcade = new Room(code, { mode: 'arcade' });
  arcade.begin();
  assert.equal(earningsSummary(snapshot, undefined), undefined);
  assert.equal(earningsSummary(arcade.snapshot(), { type: 'earnings', room: code, run: 0, earnings: { kills: 20, time: 0, clear: 0, objective: 0 } }),
    'Saved rewards · Kills +20 · Time +0 · First clear +0');
  const escort = new Room(code, { mode: 'arcade', plan: fromMission('escort') });
  escort.begin();
  assert.equal(earningsSummary(escort.snapshot(), undefined), 'Saved rewards · Kills +0 · First clear +0', 'only the mission\'s buckets');
});

test('home offers start and join as large tiles and hangar and settings as small ones', () => {
  const room = new Room(code, { mode: 'arcade' });
  const { client, menu, sent } = lobby(room, 'host');
  client.code = undefined;
  client.profile = undefined;
  const home = menu.view();
  assert.deepEqual(tiles(home).map(({ id, size }) => [id, size]),
    [['start', 'hero'], ['join', 'hero'], ['hangar', 'small'], ['settings', 'small']]);
  tile(home, 'start')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'profile-open' }, 'starting without a profile makes one first');
  assert.equal(client.requestPending, true);
  client.receive({ type: 'profile', profile: { balance: 0, owned: [], cleared: {} }, code: 'f'.repeat(64) });
  assert.deepEqual(sent.at(-1), { type: 'create', mode: 'arcade', listed: true }, 'then the game starts');

  menu.open('settings');
  assert.equal(menu.view().entry, undefined, 'the VR panel shows no recovery code');
  menu.open('restore');
  assert.equal(tiles(menu.view()).filter(({ id }) => id.startsWith('key-')).length, 16, 'VR types codes on a keypad');
});

/** A crew menu for one seated player, with a clock the test moves and the actions it took. */
function crew(snapshot: Snapshot, player: string, timing?: { fps: number; longestMs: number; slowFrames: number; targetHz: number }) {
  const { client } = session();
  client.playerId = player;
  client.code = code;
  client.snapshot = snapshot;
  client.seat = deriveSeat(snapshot, player, undefined);
  const settings = new Store(defaultCockpitSettings);
  const taken: string[] = [];
  let clock = 1000;
  const seat = controls(snapshot, player);
  const menu = new CrewMenu(client, seat, settings, {
    action: (action: CockpitAction) => taken.push(action), returnToLobby: () => taken.push('lobby'),
    switchSeat: () => taken.push('switch-seat'), changed: () => undefined, exiting: () => false,
  }, { platform: 'vr', timing, now: () => clock });
  const page = (name: Parameters<CrewMenu['open']>[0]) => {
    menu.open(name);
    return menu.view();
  };
  return { menu, settings, taken, page, client, tick: (ms: number) => { clock += ms; } };
}

test('the crew screen gives a host pilot the aircraft and mission choices, and confirms destructive ones', () => {
  const strike = seated('separate', 'strike', { a: 'blue/pilot', b: 'orange/pilot' });
  const host = crew(strike, 'a');
  const view = host.menu.view();
  assert.deepEqual(view.tabs?.map(({ id, selected }) => [id, Boolean(selected)]),
    [['tab-mission', true], ['tab-comfort', false], ['tab-help', false], ['tab-performance', false]]);
  assert.deepEqual(tiles(view).map(({ id }) => id), ['assist', 'reset', 'retry', 'lobby']);
  assert.equal(tile(view, 'assist')!.detail, strike.aircraft[0].assist ? 'On · Assist' : 'Off · Direct');
  tile(view, 'assist')!.run!();
  assert.deepEqual(host.taken, ['assist'], 'assist toggles at once');

  tile(host.menu.view(), 'retry')!.run!();
  assert.deepEqual(host.taken, ['assist'], 'the first press only asks');
  const asking = tile(host.menu.view(), 'retry')!;
  assert.equal(asking.label, 'Confirm retry');
  assert.equal(asking.primary, true);
  host.tick(CONFIRM_MS - 1);
  asking.run!();
  assert.deepEqual(host.taken, ['assist', 'restart'], 'the second press within the window retries');
  assert.equal(tile(host.menu.view(), 'retry')!.label, 'Retry mission');

  tile(host.menu.view(), 'reset')!.run!();
  host.tick(CONFIRM_MS);
  assert.equal(host.menu.expire(), true, 'an unanswered confirmation lapses');
  assert.equal(tile(host.menu.view(), 'reset')!.label, 'Reset aircraft');
  tile(host.menu.view(), 'reset')!.run!();
  assert.deepEqual(host.taken, ['assist', 'restart'], 'a press after the lapse asks again');

  const comfort = host.page('comfort');
  assert.deepEqual(tiles(comfort).map(({ id }) => id), ['recenter', 'mirror', 'sensitivity', 'seatHeight', 'large-hud']);
  tile(comfort, 'mirror')!.run!();
  assert.equal(host.settings.value.mirror, true);
  assert.equal(tile(host.menu.view(), 'mirror')!.detail, 'On');
  assert.ok(host.page('help').notes.some((line) => /drops a bomb/.test(line)));
  assert.deepEqual(tiles(host.page('help')), []);

  const guest = crew(strike, 'b');
  assert.deepEqual(tiles(guest.menu.view()).map(({ id }) => id), ['assist', 'reset', 'lobby'], 'a guest pilot cannot retry');
});

test('the crew screen gives gunners their turret comfort, the lesson and the seat offer', () => {
  const bulwark = seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' });
  const guest = crew(bulwark, 'b');
  assert.deepEqual(tiles(guest.menu.view()).map(({ id }) => id), ['lobby', 'switch-seat'], 'a guest gunner only leaves');
  assert.equal(tile(guest.menu.view(), 'switch-seat')!.label, 'Seat occupied');
  assert.equal(tile(guest.menu.view(), 'switch-seat')!.run, undefined);
  const comfort = guest.page('comfort');
  assert.deepEqual(tiles(comfort).map(({ id }) => id),
    ['recenter', 'mirror', 'sensitivity', 'seatHeight', 'ride-turret', 'level-horizon', 'yoke-reach', 'glide-view']);
  assert.equal(tile(comfort, 'glide-view')!.detail, 'Ride the bomb');
  tile(comfort, 'glide-view')!.run!();
  assert.equal(guest.settings.value.glideView, 'monitor');
  assert.equal(tile(comfort, 'yoke-reach')!.detail, 'Standard');
  tile(comfort, 'yoke-reach')!.run!();
  assert.equal(guest.settings.value.yokeReach, 0.065);
  assert.equal(tile(guest.menu.view(), 'yoke-reach')!.detail, 'Near');
  tile(guest.menu.view(), 'recenter')!.run!();
  const help = guest.page('help');
  assert.ok(help.notes.some((line) => /yoke/.test(line)));
  tile(help, 'lesson')!.run!();
  assert.deepEqual(guest.taken, ['recenter', 'gunner-help']);

  const host = crew(seated('shared', 'crew', { a: 'blue/observer', b: 'blue/pilot' }), 'a');
  assert.deepEqual(tiles(host.menu.view()).map(({ id }) => id), ['retry', 'lobby', 'switch-seat'], 'a host gunner can retry');

  const alone = crew(seated('shared', 'crew', { a: 'blue/pilot' }), 'a');
  const offer = tile(alone.menu.view(), 'switch-seat')!;
  assert.equal(offer.label, 'Switch to gunner');
  offer.run!();
  assert.deepEqual(alone.taken, ['switch-seat']);

  const port = crew(seated('fortress', 'escort', { a: 'blue/observer' }), 'a');
  assert.ok(port.page('help').notes.some((line) => /ZOOM/.test(line)));
  assert.deepEqual(tiles(port.page('comfort')).map(({ id }) => id), ['recenter', 'mirror', 'sensitivity', 'seatHeight'],
    'the turret rows stay off a window gunner\'s screen');
  assert.deepEqual(tiles(port.page('help')), [], 'the lesson is for powered turrets');
});

test('the crew screen shows frame timing on its Performance page', () => {
  const snapshot = seated('separate', 'flight', { a: 'blue/pilot' });
  assert.deepEqual(crew(snapshot, 'a').page('performance').notes, ['Measuring frame time…']);
  const timed = crew(snapshot, 'a', { fps: 71.6, longestMs: 18.25, slowFrames: 2, targetHz: 72 });
  assert.deepEqual(timed.page('performance').notes.slice(0, 2), ['72 FPS  ·  18.3 ms peak', '72 Hz target  ·  2 slow frames']);
  timed.menu.reset();
  assert.equal(timed.menu.page, 'mission');
});

test('a solo Portside pilot can switch to gunner from the first row of the Mission screen', () => {
  const snapshot = { ...seated('fortress', 'escort', { a: 'blue/pilot' }), mode: 'arcade' as const };
  const pilot = crew(snapshot, 'a');
  const { sections } = pilot.menu.view();
  assert.ok(tiles(pilot.menu.view()).some((entry) => entry.id === 'end'), 'include the scored host actions');
  assert.deepEqual(sections[0].tiles.map(({ id }) => id), ['assist', 'reset', 'switch-seat']);
  assert.equal(sections[0].tiles[2].label, 'Switch to gunner');
  sections[0].tiles[2].run!();
  assert.deepEqual(pilot.taken, ['switch-seat']);
});

test('one comfort row reaches the lobby, the crew screen and its scoped seats', () => {
  const room = new Room(code, { mode: 'arcade' });
  const { menu } = lobby(room, 'host');
  menu.open('settings');
  const settings = tiles(menu.view()).map(({ id }) => id);
  for (const row of comfortRows) assert.ok(settings.includes(row.id), `${row.id} is in the VR lobby settings`);
  const pilot = deriveSeat(seated('separate', 'flight', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  const turret = deriveSeat(seated('shared', 'crew', { a: 'blue/observer' }), 'a', undefined).capabilities;
  for (const row of comfortRows) {
    const shown = [comfortRowsFor(pilot), comfortRowsFor(turret)].map((rows) => rows.includes(row));
    const expected = { any: [true, true], pilot: [true, false], turret: [false, true], glide: [false, true],
      entry: [false, false] }[row.scope];
    assert.deepEqual(shown, expected, row.id);
  }
});

test('VR settings toggle riding the turret and levelling the horizon separately', () => {
  const room = new Room(code, { mode: 'arcade' });
  const settings = new Store(defaultCockpitSettings);
  const { client } = session();
  const menu = new LobbyMenu(client, new Store(defaultLobbyOptions), settings,
    { copyInvite: () => undefined, changed: () => undefined }, { platform: 'vr', practice: false });
  client.snapshot = room.snapshot();
  menu.open('settings');
  assert.equal(tile(menu.view(), 'ride-turret')!.detail, 'On · rides the turret');
  tile(menu.view(), 'ride-turret')!.run!();
  assert.deepEqual([settings.value.rideTurret, settings.value.levelHorizon], [false, true]);
  tile(menu.view(), 'level-horizon')!.run!();
  assert.equal(tile(menu.view(), 'level-horizon')!.detail, 'Off · rolls with the aircraft');
});

test('the host picks a mission, then any compatible aircraft, then a seat', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  room.setProfile('host', 'p', { balance: 0, owned: ['bulwark'], cleared: { starter: 50.4 } });
  const { menu, view, sent } = lobby(room, 'host', ['bulwark'], 'vr', { starter: 50.4 });
  const hub = view();
  assert.deepEqual(tiles(hub).map(({ id }) => id), ['mission', 'aircraft', 'launch', 'hangar', 'settings', 'invite', 'leave']);
  assert.ok(tile(hub, 'launch')!.run, 'a solo host just launches');

  menu.open('mission');
  let page = view();
  assert.equal(tile(page, 'starter')!.selected, true);
  assert.equal(tile(page, 'starter')!.badge, 'Completed · best 0:50');
  assert.equal(tile(page, 'crew')!.badge, 'New');
  assert.equal(tile(page, 'crew')!.detail, 'Starter Island · Clear the range\'s tougher targets');
  assert.equal(tile(page, 'escort')!.run, undefined);
  assert.equal(tile(page, 'escort')!.detail, 'Complete Crew training to open', 'locked missions say what opens them');
  assert.equal(tile(page, 'arc-practice')!.run, undefined);
  assert.equal(tile(page, 'arc-practice')!.detail, 'Needs the Swift · Hangar', 'a weapon lesson needs its aircraft');
  assert.equal(tile(page, 'flight'), undefined, 'practice missions stay out of Arcade');
  tile(page, 'crew')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'plan', plan: fromMission('crew') }, 'a mission preselects its suggested aircraft');
  assert.deepEqual(fromMission('crew').aircraft, ['bulwark']);
  assert.equal(menu.page, 'home');

  menu.open('aircraft');
  page = view();
  assert.deepEqual(page.sections.map(({ heading }) => heading),
    ['Two-seaters · fly together', 'Single-seaters · each player flies their own']);
  assert.equal(tile(page, 'trainer')!.selected, true);
  assert.equal(tile(page, 'trainer')!.badge, 'Suited');
  assert.equal(tile(page, 'bulwark')!.badge, undefined, 'only aircraft that suit Training strike get the badge');
  assert.equal(tile(page, 'bulwark')!.detail, 'Pilot and gunner');
  assert.equal(tile(page, 'bomber')!.detail, 'Hangar · 100 credits');
  assert.equal(tile(page, 'bomber')!.run, undefined);
  assert.equal(tile(page, 'bulwark')!.image, 'bulwark', 'aircraft tiles carry a picture');
  tile(page, 'bulwark')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'aircraft', archetype: 'bulwark' });
  room.handle('host', { v, type: 'aircraft', archetype: 'bulwark' }, 0);

  assert.equal(tile(view(), 'seat')!.label, 'Pilot');
  menu.open('seat');
  page = view();
  assert.deepEqual(tiles(page).map(({ label, detail }) => [label, detail]),
    [['Pilot', 'Your seat'], ['Gunner', 'Open']]);
  tile(page, 'blue/observer')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'claim', seat: 'blue/observer' });
  room.handle('host', { v, type: 'claim', seat: 'blue/observer' }, 0);
  assert.equal(tile(view(), 'seat')!.detail, 'The autopilot flies an empty pilot seat');

  assert.deepEqual(withMission({ mission: 'starter', aircraft: ['bulwark'] }, 'strike', 'arcade', ['bulwark']).aircraft,
    ['trainer'], 'the suggested aircraft is preselected');
  assert.deepEqual(withMission({ mission: 'starter', aircraft: ['bulwark'] }, 'outer-strike', 'arcade', ['bulwark']).aircraft,
    ['bulwark'], 'the current aircraft stays when the suggestion is locked');
  assert.deepEqual(withMission({ mission: 'flight', aircraft: ['fortress'] }, 'defense', 'arcade', ['gunship']),
    { mission: 'defense', aircraft: ['trainer'], intensity: 'standard' }, 'a compatible aircraft replaces one the mission cannot use');
});

test('a guest suggests a mission, brings their own single-seater, and shares a two-seater', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  room.setProfile('host', 'new', { balance: 0, owned: [], cleared: {} });
  room.setProfile('guest', 'veteran', { balance: 0, owned: ['gunship', 'swift'], cleared: { starter: 40, crew: 70 } });
  const host = lobby(room, 'host');
  const guest = lobby(room, 'guest', ['gunship', 'swift'], 'vr', { starter: 40, crew: 70 });

  let hub = guest.view();
  assert.equal(tile(hub, 'mission')!.badge, 'Suggest mission');
  assert.equal(tile(hub, 'aircraft')!.label, 'Trainer');
  assert.ok(tile(hub, 'aircraft')!.run, 'wingmen choose their own aircraft');
  assert.equal(tile(hub, 'launch'), undefined);
  assert.ok(tile(hub, 'ready')!.run);
  guest.menu.open('aircraft');
  const own = guest.view();
  assert.deepEqual(own.sections.map(({ heading }) => heading), ['Your single-seater']);
  tile(own, 'swift')!.run!();
  assert.deepEqual(guest.sent.at(-1), { type: 'aircraft', archetype: 'swift' });

  guest.menu.open('mission');
  const missions = guest.view();
  assert.deepEqual(tiles(missions).filter(({ run }) => run).map(({ id }) => id), ['starter', 'strike', 'crew', 'escort', 'defense', 'arc-practice', 'done']);
  guest.client.snapshot = room.snapshot();
  assert.equal(missionRequest(guest.client, 'starter'), undefined, 'picking the current mission withdraws a suggestion');
  const convoy = missionRequest(guest.client, 'escort')!;
  assert.deepEqual(convoy, fromMission('escort'));
  room.handle('guest', { v, type: 'suggest', plan: convoy }, 0);
  guest.client.snapshot = host.client.snapshot = room.snapshot();
  assert.equal(selectedMission(guest.client), 'escort');
  assert.equal(suggestionText(guest.client), 'Suggested to the host · Convoy escort');
  assert.equal(suggestionText(host.client),
    'Your crewmate suggests Convoy escort · Starter Island · Portside Gunship · Shared by your crewmate');
  assert.equal(tile(host.view(), 'accept')!.detail, 'Convoy escort');

  room.handle('host', { v, type: 'plan', plan: convoy }, 0);
  assert.deepEqual(occupants(room), [['blue/pilot', 'host'], ['blue/observer', 'guest']]);
  host.client.snapshot = guest.client.snapshot = room.snapshot();
  assert.equal(sharedSummary(host.client), 'Shared by your crewmate · Convoy escort · Portside Gunship');
  assert.equal(sharedSummary(guest.client), undefined);
  guest.menu.open('home');
  hub = guest.view();
  assert.equal(tile(hub, 'aircraft')!.run, undefined, 'the host chose the two-seater');
  assert.equal(tile(hub, 'seat')!.label, 'Gunner');
  host.menu.open('aircraft');
  const hangar = host.view();
  assert.equal(tile(hangar, 'fortress')!.detail, 'Shared by your crewmate', 'the host can choose a crewmate\'s two-seater');
  assert.equal(tile(hangar, 'swift')!.detail, 'Shared by your crewmate');
  assert.equal(tile(hangar, 'bulwark')!.run, undefined);

  room.leave('guest', 0);
  const alone = room.snapshot();
  assert.match(alone.issue!, /completed Crew training/);
  assert.equal(crewReady(alone), false, 'launch waits for a mission this crew can fly');
});

test('settings stores notify only on change and sliders wrap', () => {
  assert.equal(stepSlider('sensitivity', 1.45), 0.55);
  assert.equal(stepSlider('seatHeight', 0), 0.05);
  const store = new Store(defaultLobbyOptions);
  const changes: string[][] = [];
  store.subscribe((changed) => changes.push([...changed] as string[]));
  store.update({ listed: true });
  store.update({ listed: false });
  assert.deepEqual(changes, [['listed']]);
});

test('flight text describes the seat', () => {
  const crew = seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' });
  const gunner = deriveSeat(crew, 'b', undefined);
  assert.match(controlGuide(gunner.capabilities, gunner.flight, crew.strike), /yoke handles/);
  const pilot = deriveSeat(crew, 'a', undefined);
  assert.match(controlGuide(pilot.capabilities, pilot.flight, crew.strike), /H toggles Heading Hold/);
  assert.equal(holdLabel(pilot.capabilities, pilot.flight), 'Heading Hold');
  assert.match(telemetry(pilot.flight!, true, 0.5), /^\d+ m {2}· {2}\d+ kt {2}· {2}50% {2}· {2}Assist/);
  assert.match(weaponStatus(crew.strike!, gunner.flight!, gunner.capabilities, crew.tick, true, true, false), /Turret \d+ · Ready · Hit confirmed/);
  const pulse = { ...gunner.flight!, crew: { ...gunner.flight!.crew!, weapon: 'pulse' as const } };
  assert.match(weaponStatus(crew.strike!, pulse, gunner.capabilities, crew.tick, true, false, false), /Pulse 3 · No lock/);
  pulse.crew.designation = 'west-1';
  assert.match(weaponStatus(crew.strike!, pulse, gunner.capabilities, crew.tick, true, false, false), /Pulse 3 · Lock WEST-1/);
  const strike = seated('separate', 'strike', { a: 'blue/pilot' });
  const blue = deriveSeat(strike, 'a', undefined);
  assert.equal(weaponStatus(strike.strike!, blue.flight!, blue.capabilities, strike.tick, true, false, true), 'Gun 80 · Bomb 4 · Drop now');
});
