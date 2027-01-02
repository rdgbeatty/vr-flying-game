import type { DeskFigure } from '../src/shared/crew-pose.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom, type Preset } from './rooms.ts';
import { Room } from '../src/server/room.ts';
import { aircraftDefinitions, type Archetype } from '../src/shared/aircraft.ts';
import { activities, mission } from '../src/shared/missions/catalog.ts';
import { aircraftOptions, arcadeMissions, fromMission, withMission, type RoomMode } from '../src/shared/missions/plan.ts';
import { missionPlace, placeBranches } from '../src/shared/missions/places.ts';
import type { Profile, Item } from '../src/shared/progression.ts';
import { standardReach } from '../src/shared/weapons.ts';
import { PROTOCOL_VERSION as v, type AircraftSnapshot, type ServerMessage, type Snapshot } from '../src/shared/protocol.ts';
import type { Activity } from '../src/shared/strike.ts';
import type { LaserRay } from '../src/shared/laser.ts';
import { dropAvailable, panelSwitches, switchVisible, type CockpitAction } from '../src/client/cockpit-actions.ts';
import { CrewMenu, comfortRowsFor, CONFIRM_MS } from '../src/client/cockpit-menu.ts';
import { readyAfterMenu } from '../src/client/menu-input.ts';
import {
  airfieldWarning, controlGuide, healthAlarm, holdLabel, hudAlert, pilotHealth, strikeProgress, telemetry, waypointText,
  weaponStatus, crewHelp,
} from '../src/client/flight-text.ts';
import { interdictionTheater } from '../src/shared/missions/theater/interdiction.ts';
import {
  aaRange, bakeRelief, chartLayers, openSea, distanceLabel, MapModel, waypointBearing,
} from '../src/client/map-model.ts';
import { theaterTargets } from '../src/client/theater-targets.ts';
import { practiceScript } from '../src/server/mission-runtime/script.ts';
import type { ObjectiveHost, Target } from '../src/server/objectives/objective.ts';
import { ScriptedObjective, type HealthCursor } from '../src/server/objectives/scripted.ts';
import type { FlightPose } from '../src/shared/flight-state.ts';
import { maps, type MapDefinition } from '../src/shared/maps.ts';
import { hollowCoastRunways } from '../src/shared/terrain/hollow-coast.ts';
import { STEP } from '../src/shared/flight.ts';
import { orientationFromEuler } from '../src/shared/flight-math.ts';
import { practiceTheater } from '../src/shared/missions/theater/practice.ts';
import type { GlidePose, StrikeSnapshot } from '../src/shared/strike.ts';
import { LobbyMenu, type MenuView } from '../src/client/lobby/lobby-menu.ts';
import {
  crewReady, earningsSummary, gameLabel, missionBrief, missionRequest, planSummary, roomTitle, selectedMission, sharedSummary,
  shopItems, suggestionText,
} from '../src/client/lobby/lobby-text.ts';
import { deriveSeat, noSeatSwitch, seatSwitchOffer, unseated } from '../src/client/seat-context.ts';
import { ClientSession, type OutgoingMessage, type SessionEvents } from '../src/client/session.ts';
import { comfortRows, defaultCockpitSettings, defaultLobbyOptions, stepSlider, Store } from '../src/client/settings.ts';

const code = '0123456789';

/** A real server room with players seated by id, for client-side fixtures. */
function seated(layout: Preset, activity: Activity, seats: Record<string, string>): Snapshot {
  const room = flyingRoom(code, layout, activity);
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
    rotaryPilot: false, gunner: false, glideAvailable: false, gunChoice: false, designator: false, seeker: false, poweredTurret: false, windowGun: false,
    stabiliser: false, pipper: false, reach: standardReach, rockets: false, host: true,
  });
  assert.equal(deriveSeat(strike, 'stranger', undefined).seat, undefined);

  const bulwark = deriveSeat(seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' }), 'b', undefined).capabilities;
  assert.equal(bulwark.gunner, true);
  assert.equal(bulwark.glideAvailable, true);
  assert.equal(bulwark.designator, true, 'the Bulwark nose carries the laser designator');
  assert.equal(bulwark.seeker, true, 'and the Seeker');
  const kestrel = deriveSeat(seated('rotary', 'crew', { a: 'blue/pilot', b: 'blue/observer' }), 'b', undefined).capabilities;
  assert.deepEqual([kestrel.seeker, kestrel.designator], [true, true]);
  assert.equal(bulwark.poweredTurret, true);
  assert.equal(bulwark.flies, false);
  assert.equal(bulwark.host, false);

  const gunship = deriveSeat(seated('fortress', 'escort', { a: 'blue/observer' }), 'a', undefined).capabilities;
  assert.equal(gunship.windowGun, true);
  assert.equal(gunship.designator, true);
  assert.equal(gunship.gunChoice, true);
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

test('a scored mission locks bombs until the profile owns Bombs', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.begin();
  room.join('a');
  room.setProfile('a', 'profile-a', { balance: 0, owned: [], cleared: {} });
  room.handle('a', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const snapshot = room.snapshot();
  assert.equal(deriveSeat(snapshot, 'a', { balance: 0, owned: [], cleared: {} }).capabilities.payloadLocked, true);
  assert.equal(deriveSeat(snapshot, 'a', { balance: 0, owned: ['bombs'], cleared: {} }).capabilities.payloadLocked, false);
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
  assert.deepEqual([...panelSwitches], ['assist', 'hold', 'drop', 'map-mode', 'map-range'],
    'only frequent actions are console switches');
  assert.equal(switchVisible(controls(crew, 'b'), 'map-mode'), true, 'every seat reads the map');
  assert.equal(switchVisible(controls(crew, 'b'), 'assist'), false);
  assert.equal(switchVisible(controls(crew, 'b'), 'switch-seat'), true, 'either crewmate can request a swap');
  assert.equal(switchVisible(controls(strike, 'b'), 'switch-seat'), false, 'wingmen fly separate aircraft');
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
  assert.equal(seatSwitchOffer(unseated, false), noSeatSwitch);
});

test('the crew tablet distinguishes an offer to request, waiting and acceptance', () => {
  const snapshot = seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' });
  const swap = (state: Snapshot, player: string) => tile(crew(state, player).menu.view(), 'switch-seat')!;
  for (const player of ['a', 'b']) {
    const offer = swap(snapshot, player);
    assert.equal(offer.label, 'Ask to swap seats');
    assert.ok(offer.run);
  }
  const requested: Snapshot = { ...snapshot, seatSwap: { id: 0, by: 'b', to: 'a' } };
  assert.equal(swap(requested, 'b').label, 'Waiting for crewmate');
  assert.equal(swap(requested, 'b').run, undefined);
  const acceptance = swap(requested, 'a');
  assert.equal(acceptance.label, 'Accept seat swap');
  assert.ok(acceptance.run);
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

function session(online = true, saved: string | null = null, mode: RoomMode = 'arcade') {
  const sent: OutgoingMessage[] = [];
  const events: string[] = [];
  const handlers: SessionEvents = {
    changed: () => events.push('changed'), snapshot: () => events.push('snapshot'), joined: (room) => events.push(`joined ${room}`),
    left: () => events.push('left'), cleared: () => events.push('cleared'), rejected: () => events.push('rejected'),
  };
  const transport = { online, send: (message: OutgoingMessage) => { sent.push(message); },
    connect: () => { events.push('connect'); }, disconnect: () => { events.push('disconnect'); } };
  const stored: string[] = [];
  const client = new ClientSession(transport,
    { load: () => stored.at(-1) ?? saved, save: (value) => { stored.push(value); } }, handlers, mode);
  return { client, sent, events, transport, stored };
}

test('the session reopens the saved profile and rejoins the invited room on connect', () => {
  const { client, sent } = session(true, 'a'.repeat(64));
  client.inviteCode = code.toLowerCase();
  client.connectionChanged(true);
  assert.deepEqual(sent, [{ type: 'profile-open', code: 'a'.repeat(64), create: true }], 'who is asking comes first');
  assert.equal(client.requestPending, true);
  client.join(code);
  client.receive({ type: 'profile', profile: wallet(), code: 'a'.repeat(64) });
  assert.deepEqual(sent.slice(1), [{ type: 'join', code }], 'and a pending request blocks another');
});

const wallet = (): Profile => ({ balance: 0, owned: [], cleared: {} });

test('the browser has a new player\'s code before the server does, and a mistyped one is reported', () => {
  const { client, sent, stored } = session();
  client.connectionChanged(true);
  assert.equal(sent.length, 0, 'looking round makes no profile');
  client.ensureProfile();
  assert.match(stored[0], /^[0-9a-f]{64}$/);
  assert.deepEqual(sent, [{ type: 'profile-open', code: stored[0], create: true }]);
  client.receive({ type: 'profile', profile: wallet(), code: stored[0] });
  client.restoreProfile('b'.repeat(64));
  assert.deepEqual(sent.at(-1), { type: 'profile-open', code: 'b'.repeat(64) }, 'a typed code never makes a profile');
  client.receive({ type: 'profile-missing', code: 'b'.repeat(64) });
  assert.equal(client.progressMessage, 'Flight profile code was not found.');
  assert.equal(stored.at(-1), stored[0]);
});

test('a window that another one replaced goes quiet until the player asks for it back', () => {
  const { client, events, transport, sent } = session(true, 'a'.repeat(64));
  client.receive({ type: 'welcome', v, playerId: 'a', code });
  client.receive(seated('separate', 'strike', { a: 'blue/pilot' }));
  client.receive({ type: 'replaced' });
  assert.deepEqual([client.code, client.seat, client.inviteCode], [undefined, unseated, '']);
  assert.ok(events.includes('disconnect'));
  transport.online = false;
  client.connectionChanged(false);
  assert.equal(client.notice, 'Playing in another window.');
  client.resume();
  assert.equal(events.filter((event) => event === 'connect').length, 1);
  transport.online = true;
  client.connectionChanged(true);
  assert.deepEqual(sent, [{ type: 'profile-open', code: 'a'.repeat(64), create: true }]);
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
  client.receive({ type: 'left', room: 'FFFFFFFFFF' } satisfies ServerMessage);
  assert.equal(client.code, code, 'another room\'s news is not for this one');
  client.receive({ type: 'left', room: code } satisfies ServerMessage);
  assert.equal(client.code, undefined);
  assert.equal(client.inviteCode, '');
  assert.ok(events.includes('left'));
});

test('the session starts flights and rooms from the player\'s own plan, and watches games only while browsing', () => {
  const { client, sent } = session();
  client.fly();
  assert.deepEqual(sent.map(({ type }) => type), ['profile-open'], 'arcade opens a new profile first');
  client.fly();
  client.host(true);
  assert.equal(sent.length, 1, 'one start at a time');
  client.receive({ type: 'profile', profile: wallet(), code: 'b'.repeat(64) });
  assert.equal(client.recoveryCode, 'b'.repeat(64));
  const plan = { mission: 'first-strike', aircraft: ['trainer'] };
  assert.deepEqual(sent.at(-1), { type: 'fly', mode: 'arcade', plan }, 'and starts the flight once it opens');
  client.requestPending = false;
  client.host(true);
  assert.deepEqual(sent.at(-1), { type: 'create', mode: 'arcade', listed: true, plan });
  const practice = session(true, null, 'sandbox');
  practice.client.host(false);
  assert.deepEqual(practice.sent, [{ type: 'create', mode: 'sandbox', plan: { mission: 'flight', aircraft: ['trainer'] } }]);

  client.requestPending = false;
  const before = sent.length;
  client.watchGames(true);
  client.watchGames(true);
  assert.deepEqual(sent.slice(before), [{ type: 'watch-games', watching: true }]);
  client.receive({ type: 'games', games: [{ code, channel: '12345', mode: 'arcade', phase: 'briefing', plan: { mission: 'strike',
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
function lobby(room: Room, playerId: string, owned: Item[] = [], platform: 'desktop' | 'vr' = 'vr', cleared: Profile['cleared'] = {}) {
  const fixture = session();
  const { client } = fixture;
  client.playerId = playerId;
  client.code = code;
  if (room.mode === 'arcade') client.profile = { balance: 0, owned, cleared };
  const menu = new LobbyMenu(client, new Store(defaultLobbyOptions), new Store(defaultCockpitSettings),
    { copyInvite: () => undefined, changed: () => undefined }, platform);
  const view = () => {
    client.snapshot = room.snapshot();
    return menu.view();
  };
  return { ...fixture, menu, view };
}

const tiles = (view: MenuView) => view.sections.flatMap((section) => section.tiles);
const tile = (view: MenuView, id: string) => tiles(view).find((entry) => entry.id === id);

test('after a completed mission the host\'s debrief offers Fly next first and sends it for this run', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  room.setProfile('host', 'host', { balance: 0, owned: ['bulwark'], cleared: { 'bomb-or-rearm': 90 } });
  room.setProfile('guest', 'guest', { balance: 0, owned: [], cleared: {} });
  room.handle('host', { v, type: 'plan', plan: { mission: 'theater-strike', aircraft: ['bulwark'] } }, 0);
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  room.handle('guest', { v, type: 'claim', seat: 'blue/observer' }, 0);
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  room.step(33);
  room['strike']!['complete'] = true;
  room.step(66);
  const host = lobby(room, 'host', ['bulwark']);
  const offer = tiles(host.view())[0];
  assert.deepEqual([offer.id, offer.label, offer.detail, offer.primary], ['fly-next', 'Fly next', 'North Field raid', true]);
  offer.run!();
  const run = room.snapshot().strike!.run;
  assert.deepEqual(host.sent.at(-1), { type: 'fly-next', seq: 1, run });
  assert.equal(tile(lobby(room, 'guest').view(), 'fly-next'), undefined, 'the host chooses the next mission');
});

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
  assert.equal(roomTitle(snapshot, false), `Crew training · ${code} · 1/2 players`);
  assert.equal(roomTitle({ ...snapshot, listed: true }, false), 'Crew training · Game 6789 · 1/2 players');
  assert.equal(roomTitle(snapshot, true), 'Crew training', 'a flight alone has no code');
  const plan = { mission: 'flight' as const, aircraft: ['trainer' as const, 'trainer' as const] };
  assert.equal(gameLabel({ code, channel: '12345', mode: 'sandbox', phase: 'briefing', plan, players: 2 }), 'Flight practice · Game 6789 · 2/2 · Full');
  assert.equal(gameLabel({ code, channel: '12345', mode: 'arcade', phase: 'flying', plan: { mission: 'crew', aircraft: ['bulwark'] }, players: 1 }),
    'Crew training · Game 6789 · 1/2 · In flight');
  assert.equal(planSummary({ mission: 'defense', aircraft: ['bomber'] }),
    'Bombing sortie · Starter Island · Lantern Bomber');

  const { client } = session();
  client.profile = { balance: 180, owned: ['bulwark'], cleared: {} };
  assert.deepEqual([...shopItems(client, 'crew', ['aircraft']), ...shopItems(client, 'gunner', ['tool'])].map(({ name, tag, affordable }) => [name, tag, affordable]), [
    ['Bulwark', 'Owned', false], ['Swift', '400 credits', false], ['Kestrel helicopter', '500 credits', false],
    ['Portside Gunship', '600 credits', false], ['Lantern Bomber', '650 credits', false],
    ['Laser scope', '150 credits', true], ['Seeker', '200 credits', false], ['Glide bomb', '250 credits', false],
  ]);

  const arcade = new Room(code, { mode: 'arcade' });
  arcade.begin();
  assert.equal(earningsSummary(snapshot, undefined), undefined);
  assert.equal(earningsSummary(arcade.snapshot(), { type: 'earnings', room: code, run: 0, earnings: { kills: 20, challenge: 0, clear: 0, objective: 0 }, challenges: [] }),
    'Saved rewards · Kills +20 · Challenges +0 · First clear +0');
  const escort = new Room(code, { mode: 'arcade', plan: fromMission('escort') });
  escort.begin();
  assert.equal(earningsSummary(escort.snapshot(), undefined), 'Saved rewards · Kills +0 · Challenges +0 · First clear +0', 'only the mission\'s buckets');
});

test('a player alone picks any seat and aircraft they own, and can ask a friend along', () => {
  const { client, sent } = session();
  client.receive({ type: 'profile', profile: { ...wallet(), balance: 30, owned: ['bulwark'], cleared: { 'first-strike': 40, 'line-up': 30 } } });
  const menu = new LobbyMenu(client, new Store(defaultLobbyOptions), new Store(defaultCockpitSettings),
    { copyInvite: () => undefined, changed: () => undefined }, 'desktop');
  menu.open('aircraft');
  assert.equal(tile(menu.view(), 'swift')!.run, undefined);
  tile(menu.view(), 'bulwark')!.run!();
  menu.open('seat');
  tile(menu.view(), 'blue/observer')!.run!();
  assert.equal(tile(menu.view(), 'seat')!.label, 'Gunner');
  const order = { plan: { mission: 'first-strike', aircraft: ['bulwark'] }, seat: 'observer' };
  tile(menu.view(), 'host')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'create', mode: 'arcade', listed: true, ...order });
  client.receive({ type: 'error', message: 'At capacity' });
  menu.open('plan');
  tile(menu.view(), 'launch')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'fly', mode: 'arcade', ...order });
});

test('a replaced window offers only to play there again', () => {
  const { client, events } = session();
  const menu = new LobbyMenu(client, new Store(defaultLobbyOptions), new Store(defaultCockpitSettings),
    { copyInvite: () => undefined, changed: () => undefined }, 'vr');
  menu.open('mission');
  client.receive({ type: 'replaced' });
  const view = menu.view();
  assert.equal(view.detail, 'Playing in another window.');
  assert.deepEqual(tiles(view).map(({ id }) => id), ['resume']);
  tile(view, 'resume')!.run!();
  assert.equal(events.filter((event) => event === 'connect').length, 1);
});

test('home offers start and join as large tiles and hangar and settings as small ones', () => {
  const room = new Room(code, { mode: 'arcade' });
  const { client, menu, sent } = lobby(room, 'host');
  client.code = undefined;
  client.profile = undefined;
  const home = menu.view();
  assert.deepEqual(tiles(home).map(({ id, size }) => [id, size]),
    [['start', 'hero'], ['join', 'hero'], ['hangar', 'small'], ['settings', 'small']]);
  assert.equal(tile(home, 'start')!.label, 'Fly');
  tile(home, 'start')!.run!();
  assert.equal(sent.length, 0, 'the briefing of a player alone is their own');
  const hub = menu.view();
  assert.deepEqual(tiles(hub).map(({ id }) => id), ['mission', 'aircraft', 'launch', 'hangar', 'settings', 'host']);
  assert.equal(hub.title, 'First strike');
  tile(hub, 'mission')!.run!();
  tile(menu.view(), 'place-islands')!.run!();
  assert.equal(tile(menu.view(), 'line-up')!.run, undefined, 'locked until First strike is done');
  menu.view().back!();
  menu.view().back!();
  assert.equal(menu.page, 'plan', 'and its pages lead back to it');
  for (const from of ['home', 'plan'] as const) for (const page of ['hangar', 'settings'] as const) {
    menu.open(from);
    menu.open(page);
    menu.view().back!();
    assert.equal(menu.page, from, `${page} leads back to ${from}`);
  }
  tile(menu.view(), 'launch')!.run!();
  assert.deepEqual(sent.map(({ type }) => type), ['profile-open'], 'starting without a profile makes one first');
  assert.equal(client.requestPending, true);
  assert.equal(tile(menu.view(), 'launch')!.run, undefined);
  client.receive({ type: 'profile', profile: wallet(), code: 'f'.repeat(64) });
  assert.deepEqual(sent.at(-1), { type: 'fly', mode: 'arcade', plan: { mission: 'first-strike', aircraft: ['trainer'] } }, 'then the flight starts');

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

test('enemy airfield approach cues require low, slow flight within 2 km of the runway', () => {
  const map = maps['hollow-coast'];
  const north = hollowCoastRunways['North Field'];
  const approachZ = north.z + north.length / 2 + 2000;
  const { aircraft: [flight] } = seated('shared', 'theater-strike', { a: 'blue/pilot' });
  const approach: AircraftSnapshot = { ...flight, position: [north.x, north.height + 290, approachZ], velocity: [0, -2, -30] };
  assert.equal(airfieldWarning(approach, map), 'ENEMY FIELD · NO REARM');
  assert.match(telemetry(approach, true, 0.2, airfieldWarning(approach, map)), /ENEMY FIELD · NO REARM/);
  const stalling: AircraftSnapshot = { ...approach, aero: { ...approach.aero!, stall: 'approaching' } };
  assert.match(telemetry(stalling, true, 0.2, airfieldWarning(stalling, map)), /Approaching stall$/, 'a stall outranks the field');
  assert.equal(hudAlert(approach, airfieldWarning(approach, map)), '', 'approach goes to the annunciator');
  assert.equal(airfieldWarning({ ...approach, position: [north.x, north.height + 310, approachZ] }, map), '');
  assert.equal(airfieldWarning({ ...approach, position: [north.x, north.height + 290, approachZ + 1] }, map), '');
  assert.equal(airfieldWarning({ ...approach, velocity: [0, 0, -60] }, map), '');
  assert.equal(airfieldWarning({ ...approach, health: 0 }, map), '');
  assert.equal(airfieldWarning(approach, maps.island), '');
  const ridge = hollowCoastRunways['Ridge Strip'];
  assert.equal(airfieldWarning({ ...approach, position: [ridge.x, ridge.height + 100, ridge.z + 1000] }, map), '');
});

test('enemy runway touchdown warns on the HUD and on both crew screens', () => {
  const snapshot = seated('shared', 'theater-strike', { a: 'blue/pilot', b: 'blue/observer' });
  const flight = snapshot.aircraft[0];
  const north = hollowCoastRunways['North Field'];
  flight.position = [north.x, north.height + 2, north.z];
  flight.velocity = [0, 0, -28];
  flight.aero = { ...flight.aero!, onRunway: true };
  const expected = 'NO REARM HERE · ENEMY FIELD';
  assert.equal(hudAlert(flight, airfieldWarning(flight, maps['hollow-coast'])), expected, 'warning appears during rollout');
  for (const player of ['a', 'b']) {
    const screen = crew(snapshot, player);
    assert.equal(screen.menu.view().detail, expected);
    assert.equal(screen.page('comfort').detail, expected);
  }
  const ridge = hollowCoastRunways['Ridge Strip'];
  flight.position = [ridge.x, ridge.height + 2, ridge.z];
  flight.service = { point: 'Ridge Strip', percent: 50 };
  const friendly = crew(snapshot, 'b').menu.view();
  assert.notEqual(friendly.detail, expected);
  assert.equal(tile(friendly, 'service')?.label, 'Servicing 50%');

  const { client } = session();
  client.receive({ type: 'welcome', v, code, playerId: 'b' });
  client.receive(snapshot);
  client.receive({ ...snapshot, tick: snapshot.tick + 1,
    aircraft: [{ ...flight, position: [north.x, north.height + 2, north.z], service: undefined }] });
  assert.equal(client.seat.airfieldWarning, expected);
  assert.match(telemetry(client.seat.flight!, false, 0, client.seat.airfieldWarning), /NO REARM HERE · ENEMY FIELD/);
});

test('helicopters approaching and landing on an enemy pad receive the same warnings', () => {
  const map: MapDefinition = { ...maps.island, servicePoints: [
    { kind: 'helipad', friendly: false, label: 'Enemy pad', size: 20, x: 0, z: 0 },
  ] };
  const { aircraft: [flight] } = seated('rotary', 'rotor-strike', { a: 'blue/pilot' });
  const air: AircraftSnapshot = { ...flight, position: [0, 100, 250], velocity: [0, -2, -20], landed: undefined };
  assert.equal(airfieldWarning(air, map), 'ENEMY FIELD · NO REARM');
  const landed: AircraftSnapshot = { ...air, position: [0, 2, 10], velocity: [0, 0, 0], landed: true };
  assert.equal(airfieldWarning(landed, map), 'NO REARM HERE · ENEMY FIELD');
  assert.equal(airfieldWarning({ ...landed, position: [0, 2, 11] }, map), '');
});

test('every Hollow Coast briefing names the friendly runways and forward helicopter pads', () => {
  for (const id of activities) {
    const notes = missionBrief(fromMission(id));
    if (mission(id).map === 'hollow-coast') {
      assert.ok(notes.includes('Rearm at Gull Field or Ridge Strip. Helicopters can also use Pad Seven or Watch Hill.'), id);
    } else assert.ok(!notes.some((line) => line.includes('Gull Field')), id);
  }
});

test('cockpit controls re-arm only after returning to neutral away from the crew screen', () => {
  let ready = readyAfterMenu(true, true, false);
  assert.equal(ready, false, 'menu focus disarms a held control');
  ready = readyAfterMenu(ready, true, true);
  assert.equal(ready, false, 'neutral at the screen does not count');
  ready = readyAfterMenu(ready, false, false);
  assert.equal(ready, false, 'leaving the screen while held does not arm');
  ready = readyAfterMenu(ready, false, true);
  assert.equal(ready, true, 'neutral away from the screen arms the control');
  assert.equal(readyAfterMenu(ready, false, false), true, 'an armed control can be used away from the screen');
  assert.equal(readyAfterMenu(true, true, true), false, 'menu focus also disarms a neutral control');
});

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
  assert.deepEqual(tiles(comfort).map(({ id }) => id), ['recenter', 'volume', 'ambience', 'mirror', 'sensitivity', 'seatHeight', 'large-hud', 'expo']);
  tile(comfort, 'mirror')!.run!();
  assert.equal(host.settings.value.mirror, true);
  assert.equal(tile(host.menu.view(), 'mirror')!.detail, 'On');
  assert.ok(host.page('help').notes.some((line) => /drops a bomb/.test(line)));
  assert.deepEqual(tiles(host.page('help')), []);

  const guest = crew(strike, 'b');
  assert.deepEqual(tiles(guest.menu.view()).map(({ id }) => id), ['assist', 'reset', 'lobby'], 'a guest pilot cannot retry');
});

test('the crew screen offers the pilot a line-up once service is complete on a friendly runway', () => {
  const room = flyingRoom(code, 'shared', 'coast-flight');
  for (const [player, seat] of [['a', 'blue/pilot'], ['b', 'blue/observer']]) {
    room.join(player);
    assert.equal(room.handle(player, { v, type: 'claim', seat }, 0), undefined);
  }
  const { state, config } = room['aircraft'].get('blue')!;
  const gull = maps['hollow-coast'].servicePoints.find((point) => point.label === 'Gull Field');
  assert.ok(gull?.kind === 'runway' && state.model === 'fixed-wing' && config.model === 'fixed-wing');
  state.position = [gull.runway.x, gull.runway.surface + config.aerodynamics.gearHeight, gull.runway.z - 200];
  state.velocity = [0, 0, 0];
  state.orientation = orientationFromEuler(0, 0, 0);
  state.power = state.throttle = 0;
  state.aero.onRunway = true;
  const steps = (count: number) => { for (let i = 0; i < count; i++) room.step(room.tick * STEP * 1000); };
  steps(150);
  assert.equal(deriveSeat(room.snapshot(), 'a', undefined).lineUp, undefined, 'not while servicing');
  steps(152);
  const snapshot = room.snapshot();
  assert.equal(deriveSeat(snapshot, 'a', undefined).lineUp, 'Gull Field');
  assert.equal(deriveSeat(snapshot, 'b', undefined).lineUp, undefined, 'the gunner does not fly');

  const pilot = crew(snapshot, 'a');
  assert.deepEqual(tiles(pilot.menu.view()).map(({ id }) => id).slice(0, 2), ['service', 'line-up']);
  const lineUp = tile(pilot.menu.view(), 'line-up')!;
  assert.equal(lineUp.primary, true);
  lineUp.run!();
  assert.deepEqual(pilot.taken, ['line-up'], 'one press, without a confirmation');
  assert.ok(!tiles(crew(snapshot, 'b').menu.view()).some(({ id }) => id === 'line-up'));

  const pending = { ...snapshot, aircraft: [{ ...snapshot.aircraft[0], liningUp: true as const }] };
  assert.equal(deriveSeat(pending, 'a', undefined).lineUp, undefined, 'no second offer while the views fade');
  assert.equal(tile(crew(pending, 'a').menu.view(), 'line-up'), undefined);
});

test('the crew screen gives gunners their turret comfort, the lesson and the seat offer', () => {
  const bulwark = seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' });
  const guest = crew(bulwark, 'b');
  assert.deepEqual(tiles(guest.menu.view()).map(({ id }) => id), ['lobby', 'switch-seat']);
  const comfort = guest.page('comfort');
  assert.deepEqual(tiles(comfort).map(({ id }) => id),
    ['recenter', 'volume', 'ambience', 'mirror', 'sensitivity', 'seatHeight', 'ride-turret', 'level-horizon', 'yoke-reach'], 'the visor of its station shows the view from the glide bomb (ADR 85)');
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
  const portHelp = port.page('help').notes.join(' ');
  for (const word of ['either grip', 'load the cannon', 'laser scope']) assert.ok(portHelp.includes(word), `the Portside's help says ${word}`);
  assert.deepEqual(tiles(port.page('comfort')).map(({ id }) => id), ['recenter', 'volume', 'ambience', 'mirror', 'sensitivity', 'seatHeight'],
    'the turret rows stay off a window gunner\'s screen');
  assert.deepEqual(tiles(port.page('help')), [], 'the lesson is for powered turrets');
});

test('the crew screen shows frame timing and toggles fixed foveation on its Performance page', () => {
  const snapshot = seated('separate', 'flight', { a: 'blue/pilot' });
  assert.deepEqual(crew(snapshot, 'a').page('performance').notes, ['Measuring frame time…']);
  const timed = crew(snapshot, 'a', { fps: 71.6, longestMs: 18.25, slowFrames: 2, targetHz: 72 });
  assert.deepEqual(timed.page('performance').notes.slice(0, 2), ['72 FPS  ·  18.3 ms peak', '72 Hz target  ·  2 slow frames']);
  const foveation = () => tile(timed.menu.view(), 'fixed-foveation')!;
  assert.equal(timed.settings.value.fixedFoveation, false);
  assert.equal(foveation().detail, 'Off · Uniform resolution');
  foveation().run!();
  assert.equal(timed.settings.value.fixedFoveation, true);
  assert.equal(foveation().detail, 'On · Lower detail at edges');
  foveation().run!();
  assert.equal(timed.settings.value.fixedFoveation, false);
  const shadows = () => tile(timed.menu.view(), 'cockpit-shadows')!;
  const seen = [0, 1, 2, 3].map(() => {
    const { detail } = shadows();
    shadows().run!();
    return detail;
  });
  assert.deepEqual(seen, ['Soft · Smooth shadow edges', 'Hard · Crisp edges · faster', 'Off · No moving shadow · fastest', 'Soft · Smooth shadow edges']);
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
  const rotor = deriveSeat(seated('rotary', 'flight', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  assert.ok(rotor.rotaryPilot, 'the rotor pilot flies a helicopter');
  for (const row of comfortRows) {
    const shown = [comfortRowsFor(pilot), comfortRowsFor(turret), comfortRowsFor(rotor)].map((rows) => rows.includes(row));
    const expected = { any: [true, true, true], pilot: [true, false, true], wing: [true, false, false],
      turret: [false, true, false], entry: [false, false, false] }[row.scope];
    assert.deepEqual(shown, expected, row.id);
  }
});

test('VR settings toggle riding the turret and levelling the horizon separately', () => {
  const room = new Room(code, { mode: 'arcade' });
  const settings = new Store(defaultCockpitSettings);
  const { client } = session();
  const menu = new LobbyMenu(client, new Store(defaultLobbyOptions), settings,
    { copyInvite: () => undefined, changed: () => undefined }, 'vr');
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
  room.setProfile('host', 'p', { balance: 0, owned: ['bulwark'], cleared: { 'first-strike': 50.4 } });
  const { menu, view, sent } = lobby(room, 'host', ['bulwark'], 'vr', { 'first-strike': 50.4 });
  const hub = view();
  assert.deepEqual(tiles(hub).map(({ id }) => id), ['mission', 'aircraft', 'launch', 'hangar', 'settings', 'invite', 'leave']);
  assert.ok(tile(hub, 'launch')!.run, 'a solo host just launches');

  menu.open('mission');
  let page = view();
  assert.deepEqual(tiles(page).map(({ id }) => id), ['place-islands', 'place-hollow-coast', 'done'], 'one card per place');
  assert.equal(tile(page, 'place-islands')!.selected, true, 'the place that holds the selected mission');
  assert.equal(tile(page, 'place-islands')!.badge, 'Selected · First strike');
  assert.equal(tile(page, 'place-islands')!.detail, 'Starter Island and Outer Island · 1 of 9 completed');
  assert.equal(tile(page, 'place-hollow-coast')!.run, undefined);
  assert.equal(tile(page, 'place-hollow-coast')!.detail, 'Complete Bomb, gun or rearm to open', 'a locked place says what opens it');
  tile(page, 'place-islands')!.run!();
  page = view();
  assert.equal(page.title, 'Islands');
  assert.deepEqual(page.sections.map(({ heading, tiles: row }) => [heading, row.map(({ id }) => id)]), [
    ['Training · fly these in order', ['first-strike', 'line-up', 'time-on-target', 'first-bombs', 'first-flak', 'bomb-or-rearm']],
    ['More on the Islands', ['escort', 'outer-strike', 'rotor-strike']],
  ], 'the lessons in order, then the rest');
  assert.equal(tile(page, 'first-strike')!.selected, true);
  assert.equal(tile(page, 'first-strike')!.badge, '0:50 · 0/2 challenges');
  assert.equal(tile(page, 'line-up')!.badge, 'New · 0/2 challenges');
  assert.equal(tile(page, 'line-up')!.size, 'quarter');
  assert.equal(tile(page, 'line-up')!.detail, 'Line up on a cluster and use the rudder');
  assert.equal(tile(page, 'escort')!.run, undefined);
  assert.equal(tile(page, 'escort')!.size, 'small', 'locked missions are compact previews');
  assert.equal(tile(page, 'escort')!.detail, 'Complete Bomb, gun or rearm to open', 'locked missions say what opens them');
  assert.equal(tile(page, 'flight'), undefined, 'practice missions stay out of Arcade');
  page.back!();
  assert.equal(menu.place, undefined, 'Back returns to the places');
  assert.equal(menu.page, 'mission');
  tile(view(), 'place-islands')!.run!();
  tile(view(), 'line-up')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'plan', plan: { mission: 'line-up', aircraft: ['trainer'] } }, 'a mission keeps the crew\'s aircraft');
  assert.equal(menu.page, 'home');

  menu.open('aircraft');
  page = view();
  assert.deepEqual(page.sections.map(({ heading }) => heading),
    ['Two-seaters · fly together', 'Single-seaters · each player flies their own']);
  assert.equal(tile(page, 'trainer')!.selected, true);
  assert.ok(tiles(page).every(({ badge }) => badge === undefined), 'no aircraft is singled out for the mission (ADR 64)');
  assert.equal(tile(page, 'bulwark')!.detail, 'Pilot and gunner');
  assert.equal(tile(page, 'bomber')!.detail, 'Hangar · 650 credits');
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

});

test('the Hangar shop groups items by who owns them, with prices and what the player has', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  const { client, menu, view, sent } = lobby(room, 'host', ['bulwark', 'designator']);
  client.profile = { ...client.profile!, balance: 210 };
  assert.equal(tile(view(), 'hangar')!.label, 'Hangar shop');
  assert.equal(tile(view(), 'hangar')!.detail, '210 credits to spend');
  menu.open('hangar');
  const page = view();
  assert.equal(page.title, 'Hangar shop');
  const rows = () => view().sections.map(({ heading, tiles: row }) => [heading, row.map(({ id }) => id)]);
  const pages = [undefined, ['shop-aircraft', 'shop-pilot', 'shop-gunner']];
  assert.deepEqual(rows(), [pages, ['Aircraft · either player can bring one', ['bulwark', 'swift', 'kestrel', 'gunship', 'bomber']]]);
  tile(page, 'shop-pilot')!.run!();
  assert.deepEqual(rows(), [pages,
    ['Weapons · for the aircraft you fly', ['bombs', 'rockets']],
    ['Upgrades · each for one aircraft, whenever you fly it', ['trainer-armor', 'bulwark-armor', 'swift-drum', 'swift-explosive', 'swift-armor',
      'kestrel-drum', 'kestrel-armor', 'gunship-engines', 'gunship-armor', 'bomber-rack', 'bomber-heavy', 'bomber-armor']],
  ]);
  assert.equal(tile(view(), 'kestrel-armor')!.detail, 'Kestrel · 25% more health', 'an upgrade names its aircraft');
  tile(view(), 'shop-gunner')!.run!();
  assert.deepEqual(rows(), [pages,
    ['Weapons · at every station built for them', ['designator', 'seeker', 'glide']],
    ['Upgrades · at every station', ['pipper', 'stabiliser', 'laser-range', 'glide-range']],
  ]);
  const gunner = view();
  assert.ok(gunner.sections.slice(1).every((section) => section.tiles.every(({ detail, badge }) => detail && badge)), 'every item has a line and a price');
  assert.deepEqual([tile(page, 'bulwark')!.badge, tile(page, 'bulwark')!.selected, tile(page, 'bulwark')!.run], ['Owned', true, undefined]);
  assert.equal(tile(gunner, 'glide')!.run, undefined, 'out of reach at 210 credits');
  tile(gunner, 'seeker')!.run!();
  assert.deepEqual(sent.at(-1), { type: 'purchase', item: 'seeker' });
});

test('a new mission keeps the crew\'s aircraft, or takes the first owned one that can fly it', () => {
  const picked = (aircraft: Archetype, choice: Activity, own: Item[], crew = own) =>
    withMission({ mission: 'first-strike', aircraft: [aircraft] }, choice, 'arcade', own, crew).aircraft;
  assert.deepEqual(picked('bulwark', 'line-up', ['bulwark']), ['bulwark']);
  assert.deepEqual(picked('bulwark', 'line-up', [], ['bulwark']), ['bulwark'], 'a crewmate\'s aircraft stays too');
  assert.deepEqual(picked('fortress', 'first-bombs', ['gunship', 'bomber']), ['trainer'], 'the free Trainer comes first');
  assert.deepEqual(picked('bulwark', 'supply-run', ['bulwark', 'kestrel']), ['helicopter']);
  assert.deepEqual(picked('trainer', 'supply-run', [], ['kestrel']), ['helicopter'], 'borrowed when the player owns none');
  assert.deepEqual(picked('bulwark', 'supply-run', ['bulwark']), ['bulwark'], 'kept when nothing can fly it');
  assert.deepEqual(aircraftOptions({ mission: 'strike', aircraft: [] }, 'sandbox', []),
    ['trainer', 'bulwark', 'swift', 'helicopter', 'fortress', 'bomber'], 'the order of the Hangar');
});

test('a mission no owned aircraft can fly says what it needs', () => {
  const cleared = { 'first-strike': 40, 'bomb-or-rearm': 90, 'rotor-strike': 100 };
  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  room.setProfile('host', 'p', { balance: 0, owned: [], cleared });
  const { client, menu, view, sent } = lobby(room, 'host', [], 'vr', cleared);
  const supply = () => {
    menu.open('mission');
    menu.openPlace('hollow-coast');
    return tile(view(), 'supply-run')!;
  };
  assert.equal(supply().detail, 'Needs a helicopter · Hangar');
  assert.equal(supply().run, undefined);

  room.join('guest');
  room.setProfile('guest', 'g', { balance: 0, owned: ['kestrel'], cleared: {} });
  client.snapshot = room.snapshot();
  supply().run!();
  assert.deepEqual(sent.at(-1), { type: 'plan', plan: { mission: 'supply-run', aircraft: ['helicopter'] } },
    'a crewmate\'s Kestrel can fly it');
  room.handle('host', { v, type: 'plan', plan: { mission: 'supply-run', aircraft: ['helicopter'] } }, 0);
  room.leave('guest', 0);
  client.snapshot = room.snapshot();
  assert.deepEqual(missionRequest(client, 'line-up'), { mission: 'line-up', aircraft: ['trainer'] },
    'the Kestrel leaves with its owner');
});

test('a guest suggests a mission, brings their own single-seater, and shares a two-seater', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  room.setProfile('host', 'new', { balance: 0, owned: [], cleared: {} });
  room.setProfile('guest', 'veteran', { balance: 0, owned: ['gunship', 'swift'], cleared: { 'first-strike': 40, 'bomb-or-rearm': 70 } });
  const host = lobby(room, 'host');
  const guest = lobby(room, 'guest', ['gunship', 'swift'], 'vr', { 'first-strike': 40, 'bomb-or-rearm': 70 });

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
  assert.deepEqual(tiles(guest.view()).filter(({ run }) => run).map(({ id }) => id), ['place-islands', 'place-hollow-coast', 'done']);
  guest.menu.openPlace('islands');
  const missions = guest.view();
  assert.deepEqual(tiles(missions).filter(({ run }) => run).map(({ id }) => id), ['first-strike', 'line-up', 'bomb-or-rearm', 'escort']);
  guest.client.snapshot = room.snapshot();
  assert.equal(missionRequest(guest.client, 'first-strike'), undefined, 'picking the current mission withdraws a suggestion');
  const convoy = missionRequest(guest.client, 'escort')!;
  assert.deepEqual(convoy, { mission: 'escort', aircraft: ['trainer'] }, 'a suggestion keeps the crew\'s aircraft too');
  room.handle('guest', { v, type: 'suggest', plan: convoy }, 0);
  assert.equal(room.handle('host', { v, type: 'aircraft', archetype: 'fortress' }, 0), undefined);
  guest.client.snapshot = host.client.snapshot = room.snapshot();
  assert.equal(selectedMission(guest.client), 'escort');
  assert.equal(suggestionText(guest.client), 'Suggested to the host · Convoy escort');
  assert.equal(suggestionText(host.client),
    'Your crewmate suggests Convoy escort · Starter Island · Portside Gunship · Shared by your crewmate');
  assert.equal(tile(host.view(), 'accept')!.detail, 'Convoy escort');

  tile(host.view(), 'accept')!.run!();
  const accepted = host.sent.at(-1)!;
  assert.deepEqual(accepted, { type: 'plan', plan: { mission: 'escort', aircraft: ['fortress'] } },
    'accepting keeps the aircraft the host chose since');
  room.handle('host', { v, type: 'plan', plan: { mission: 'escort', aircraft: ['fortress'] } }, 0);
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
  assert.match(alone.issue!, /completed Bomb, gun or rearm/);
  assert.equal(crewReady(alone), false, 'launch waits for a mission this crew can fly');
});

test('places group every mission, and Hollow Coast opens after the last lesson', () => {
  assert.deepEqual(activities.filter((id) => !placeBranches(missionPlace(id), activities).some(({ missions }) =>
    missions.includes(id))), [], 'every mission is on its place\'s page');
  assert.deepEqual(placeBranches('hollow-coast', arcadeMissions).map((branch) => [branch.kind, branch.missions]), [
    ['after', ['theater-strike', 'north-field-raid', 'valley-run', 'close-support', 'search', 'coast-escort', 'interdiction', 'intercept']
      .flatMap((id) => [id, `veteran-${id}`])],
    ['after', ['supply-run', 'veteran-supply-run']],
  ]);
  assert.deepEqual(placeBranches('islands', activities).at(-1), { kind: 'practice', 
    missions: ['flight', 'range', 'strike', 'crew', 'defense', 'endless', 'runtime-practice'] });

  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  const cleared = { 'bomb-or-rearm': 90, 'theater-strike': 800 };
  room.setProfile('host', 'p', { balance: 0, owned: [], cleared });
  const { menu, view, sent } = lobby(room, 'host', [], 'desktop', cleared);
  menu.open('mission');
  assert.equal(tile(view(), 'place-hollow-coast')!.detail, '1 of 18 completed', 'a place named after its map says so once');
  tile(view(), 'place-hollow-coast')!.run!();
  const page = view();
  assert.deepEqual(page.sections.map(({ heading }) => heading),
    ['After Bomb, gun or rearm', 'After Low-level strike and Bomb, gun or rearm']);
  assert.equal(tile(page, 'valley-run')!.badge, 'New · 0/3 challenges');
  assert.equal(tile(page, 'veteran-theater-strike')!.badge, 'New · 0/3 challenges', 'a Veteran mission opens after its Standard one');
  assert.equal(tile(page, 'veteran-valley-run')!.detail, 'Complete Valley run to open');
  assert.equal(tile(page, 'supply-run')!.detail, 'Complete Low-level strike and Bomb, gun or rearm to open');
  tile(page, 'theater-strike')!.run!();
  const plan = sent.at(-1);
  assert.ok(plan?.type === 'plan' && plan.plan.mission === 'theater-strike');
  room.handle('host', { v, type: 'plan', plan: plan.plan }, 0);
  assert.equal(tile(view(), 'mission')!.label, 'Theater strike', 'choosing a mission returns to the briefing');
  menu.open('mission');
  const places = view();
  assert.deepEqual(places.sections.map(({ tiles }) => tiles.length), [2, 1], 'the places and Done, with no difficulty picker (ADR 64)');
  assert.ok(!places.sections.flatMap(({ tiles }) => tiles).some(({ id }) => id.startsWith('intensity-')));
  assert.equal(tile(places, 'place-hollow-coast')!.badge, 'Selected · Theater strike');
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
  // The Seeker is on J, since K is the map range (ADR 63), and the VR help card names it, not the retired Pulse.
  assert.match(controlGuide(gunner.capabilities, gunner.flight, crew.strike), / J opens the Seeker:/);
  const help = crewHelp(gunner.capabilities, gunner.flight);
  assert.ok(help.some((line) => /yellow handle between the yoke's grips for the Seeker/.test(line)) && help.some((line) => /yellow handle/.test(line)) && !help.some((line) => /designator's clip/.test(line)));
  assert.ok(!help.some((line) => /Pulse/.test(line)));
  const pilot = deriveSeat(crew, 'a', undefined);
  assert.match(controlGuide(pilot.capabilities, pilot.flight, crew.strike), /H toggles Heading Hold.* T restarts .*M opens the large map/);
  assert.equal(waypointText('Relay', '1.2 KM', -24.6), 'Waypoint: Relay · 1.2 km · 25° left');
  assert.equal(waypointText('Relay', '300 M', 2), 'Waypoint: Relay · 300 m · ahead');
  assert.equal(holdLabel(pilot.capabilities, pilot.flight), 'Heading Hold');
  assert.match(telemetry(pilot.flight!, true, 0.5), /^\d+ m {2}· {2}\d+ kt {2}· {2}50% {2}· {2}Direct/);
  assert.match(weaponStatus(crew.strike!, gunner.flight!, gunner.capabilities, crew.tick, true, true, false), /Turret \d+ · Ready · Laser 2 · Seeker 3 · Hit confirmed/);
  const glide = { ...gunner.flight!, crew: { ...gunner.flight!.crew!, weapon: 'glide' as const } };
  assert.match(weaponStatus(crew.strike!, glide, gunner.capabilities, crew.tick, true, false, false), /^Glide bomb 3 · Ready · Laser 2 · Seeker 3$/);
  const away = { ...crew.strike!, glides: [{ aircraftId: 'blue' } as GlidePose] };
  assert.match(weaponStatus(away, glide, gunner.capabilities, crew.tick, true, false, false), /^Glide bomb 3 · In flight/);
  assert.match(weaponStatus(away, gunner.flight!, gunner.capabilities, crew.tick, true, false, false), /^Turret \d+ · Ready/, 'the guns work meanwhile');
  const seeking = { ...gunner.flight!, seeker: { ray: [0, 0, 0, 0, 0, -1000] as LaserRay, target: 'west-1', locked: true as const } };
  assert.match(weaponStatus(crew.strike!, seeking, gunner.capabilities, crew.tick, true, false, false), /Seeker 3 locked$/);
  const strike = seated('separate', 'strike', { a: 'blue/pilot' });
  const blue = deriveSeat(strike, 'a', undefined);
  assert.equal(weaponStatus(strike.strike!, blue.flight!, blue.capabilities, strike.tick, true, false, true), 'Gun 80 · Bomb 4 · Drop now');
  // A crew pilot sees their own bombs and cooldown (ADR 62).
  assert.match(weaponStatus(crew.strike!, pilot.flight!, pilot.capabilities, crew.tick, true, false, false), /^Gun \d+ · Bomb \d+ · Ready$/);
  assert.match(weaponStatus(crew.strike!, pilot.flight!, pilot.capabilities, crew.tick, true, false, true), /^Gun \d+ · Bomb \d+ · Drop now$/);
  const cooling = { ...pilot.flight!, weapons: { ...pilot.flight!.weapons!, bombReadyAt: crew.tick + 10 } };
  assert.match(weaponStatus(crew.strike!, cooling, pilot.capabilities, crew.tick, true, false, false), /^Gun \d+ · Bomb \d+ · Bomb cooling$/);
  const crewed = seated('shared', 'theater-strike', { a: 'blue/pilot', b: 'blue/observer' });
  const theater = deriveSeat(crewed, 'a', undefined);
  assert.ok(theater.capabilities.crewPilot && theater.capabilities.armedAircraft);
  // A crew pilot has no BOMB switch on the console but can still drop (ADR 62).
  assert.equal(switchVisible(controls(crewed, 'a'), 'drop'), false);
  assert.equal(dropAvailable(controls(crewed, 'a')), true);
  assert.equal(dropAvailable(controls(crewed, 'b')), false);
  assert.match(controlGuide(theater.capabilities, theater.flight, crewed.strike), /B drops a bomb\./);
  assert.ok(crewHelp(theater.capabilities, theater.flight).some((line) => /Trigger on the held throttle drops a bomb\. So does A or X on the stick hand\.$/.test(line)));
});

test('the map shows a training mission: the island, its runway, its targets and both aircraft', () => {
  const strike = seated('separate', 'strike', { a: 'blue/pilot', b: 'orange/pilot' });
  const contents = new MapModel().update(strike, 'blue');
  assert.equal(contents.map, 'island');
  assert.equal(contents.objective, 'Targets 0/4');
  assert.equal(contents.units.length, 4);
  assert.ok(contents.units.every((unit) => unit.alive && unit.kind === 'unarmored'));
  assert.deepEqual(contents.aircraft.map(({ id, own }) => [id, own]), [['blue', true], ['orange', false]]);
  assert.equal(contents.waypoint, undefined, 'training missions have no stage waypoints');
  assert.deepEqual([contents.sites, contents.rings, contents.convoys], [[], [], []]);
  const island = chartLayers('island');
  assert.deepEqual(island.service.map(({ point }) => [point.kind, point.label]),
    [['runway', 'Starter Island runway'], ['helipad', 'Starter Island helipad']]);
  assert.deepEqual(chartLayers('outer-island').service.map(({ point }) => point), maps['outer-island'].servicePoints);
  assert.equal(island.obstacles.length, maps.island.obstacles.length);

  const escort = new MapModel().update(seated('fortress', 'escort', { a: 'blue/pilot' }), 'blue');
  assert.equal(escort.convoys.length, 1);
  assert.equal(escort.convoys[0].friendly, true);
  assert.equal(new MapModel().update(seated('separate', 'flight', { a: 'blue/pilot' }), 'blue').objective, 'Starter Island');
});

test('the map lists what each practice stage shows, and the waypoint advances with the stage', () => {
  const base = seated('separate', 'runtime-practice', { a: 'blue/pilot' });
  const data = practiceTheater;
  const targets: Target[] = data.units.map((definition) => ({ definition, health: definition.health,
    position: [...definition.position], renewAt: 0, nextShot: 0 }));
  const host: ObjectiveHost = { targets, complete() {}, achieve() {}, addScore() {}, clearDrops() {}, holdDrops() {}, fireAtLead() {} };
  const script = new ScriptedObjective(data, practiceScript, host, { heightAt: () => 0, segmentBlocked: () => false });
  const cursor: HealthCursor = { health: [] };
  const model = new MapModel();
  let previous: StrikeSnapshot | undefined;
  let tick = 0;
  const outside: FlightPose = { position: [0, 42, 400], orientation: [0, 0, 0, 1], velocity: [0, 0, 0], throttle: 0, assist: true };
  const fly = (lead: FlightPose, complete = false) => {
    script.step(host, { tick: tick++, lead, finished: false, pilotPresent: true });
    const strike: StrikeSnapshot = { ...base.strike!, ...script.snapshot(cursor, 0), complete };
    strike.targets = theaterTargets(strike, data, () => 0, previous);
    previous = strike;
    return model.update({ ...base, strike }, 'blue');
  };

  const ingress = fly(outside);
  assert.equal(ingress.objective, 'Fly through the range entrance');
  assert.deepEqual(ingress.waypoint, { label: 'Range entrance', x: -63, y: 43, z: 8 });
  assert.equal(ingress.units.length, data.units.filter(({ group }) => group !== 'proving').length, 'every spawned unit is listed');
  assert.equal(ingress.units.filter((unit) => unit.kind === 'air').length, 10);
  assert.deepEqual(ingress.sites.map(({ id, label, destroyed }) => [id, label, destroyed]), [['range', 'Relay', false]]);
  assert.deepEqual(ingress.convoys.map(({ friendly }) => friendly), [false], 'the column is an enemy convoy');
  assert.deepEqual(ingress.rings, [{ x: -122, z: -91, radius: 700 }]);

  const strike = fly({ ...outside, position: [...data.zones.entrance.center] });
  assert.equal(strike.objective, 'Destroy the relay');
  assert.deepEqual(strike.waypoint, { label: 'Relay', x: -60, y: 0, z: -150 }, 'entering the zone moves the waypoint on');
  assert.equal(fly(outside).waypoint?.label, 'Relay');

  for (const target of targets.slice(0, 2)) target.health = 0;
  fly(outside);
  const convoy = fly(outside);
  assert.equal(convoy.objective, 'Watch the column advance toward the bend');
  assert.deepEqual(convoy.waypoint, { label: 'Road bend', x: -155, y: 0, z: -220 });
  assert.equal(convoy.units.length, data.units.filter(({ group }) => group !== 'proving' && group !== 'patrol').length, 'the despawned patrol leaves the map');
  assert.equal(convoy.units.filter((unit) => !unit.alive).length, 2, 'the relay and the bonus target stay as wrecks');
  assert.equal(convoy.sites[0].destroyed, false, 'the depot still stands');

  assert.equal(fly(outside, true).waypoint, undefined, 'a finished mission has no waypoint');
  assert.equal(model.update({ ...base, strike: { ...previous!, run: 1 } }, 'blue').sites.length, 1);
});

test('the nearest open objective is selected per aircraft and the briefing names what each primary needs', () => {
  const base = seated('separate', 'theater-strike', { a: 'blue/pilot', b: 'orange/pilot' });
  const data = mission('theater-strike').theater!;
  const strike: StrikeSnapshot = { ...base.strike!, theater: {
    groups: Object.keys(data.groups), health: [], positions: [], stage: 'strike-depot-table',
    waypoints: data.stages['strike-depot-table'].waypoints, achieved: [], failed: false,
  } };
  strike.targets = theaterTargets(strike, data, () => 0);
  const [blue, orange] = base.aircraft;
  const snapshot: Snapshot = { ...base, strike, aircraft: [
    { ...blue, position: data.sites.depot.position },
    { ...orange, position: data.sites.table.position },
  ] };
  const model = new MapModel();
  assert.equal(model.update(snapshot, 'blue').waypoint?.label, 'Gorge depot');
  assert.equal(model.update(snapshot, 'orange').waypoint?.label, 'Table bunkers');
  assert.equal(model.update({ ...snapshot, phase: 'debrief' }, 'blue').waypoint, undefined);
  const notes = missionBrief(snapshot.plan);
  assert.ok(notes.includes('Gorge depot · depot stores'));
  assert.ok(notes.includes('Table bunkers · bunkers'));
  assert.ok(!notes.includes('Millbridge yards · trucks'), 'the bonus site is not a primary');
  assert.ok(missionBrief({ ...snapshot.plan, mission: 'north-field-raid' }).includes('North Field · aircraft and fuel'));
});

test('a tracked attack group keeps the protected asset health on the glare shield', () => {
  const base = seated('separate', 'close-support', { a: 'blue/pilot' });
  const data = mission('close-support').theater!;
  const strike: StrikeSnapshot = { ...base.strike!, theater: {
    groups: ['w1-valley'], health: [], positions: [], stage: 'wave-1',
    waypoints: data.stages['wave-1'].waypoints, achieved: [], failed: false,
    assets: [[150, ...data.assets!.fort.position]],
  } };
  strike.targets = theaterTargets(strike, data, () => 0);
  const contents = new MapModel().update({ ...base, strike }, 'blue');
  assert.equal(contents.waypoint?.objective, 'attack vehicles · 4 left');
  assert.equal(contents.pilotObjective, 'TARGETS LEFT 4 · VALLEY ROAD · FORT LOWEN 75%');
  assert.equal(contents.targetsLeft, 4);
  // The waypoint stays on the leading truck as the group drives on, and moves to the next when it is destroyed.
  const at = (positions: [number, number, number, number][], health: [number, number][] = []) => {
    strike.theater = { ...strike.theater!, positions, health };
    strike.targets = theaterTargets(strike, data, () => 0);
    const { waypoint } = new MapModel().update({ ...base, strike }, 'blue');
    return [waypoint!.x, waypoint!.z];
  };
  const driving: [number, number, number, number][] = [[0, -400, 60, 2300], [1, -390, 60, 2290], [2, -380, 60, 2280], [3, -370, 60, 2270]];
  assert.deepEqual(at(driving), [-400, 2300]);
  assert.deepEqual(at(driving, [[0, 0]]), [-390, 2290]);
});

test('search counts hidden objectives without marking them and marks real vehicles only after reveal', () => {
  const base = seated('separate', 'search', { a: 'blue/pilot' });
  const data = mission('search').theater!;
  const stage = data.stages.town;
  const strike: StrikeSnapshot = { ...base.strike!, theater: {
    groups: ['town-real', 'town-decoys', 'town-aa'], health: [], positions: [], stage: 'town',
    waypoints: stage.waypoints, achieved: [], failed: false,
  } };
  const model = new MapModel();
  const update = () => {
    strike.targets = theaterTargets(strike, data, () => 0);
    return model.update({ ...base, strike }, 'blue');
  };
  const hidden = update();
  assert.equal(hidden.waypoint?.objective,
    `real vehicles · ${data.units.filter(unit => unit.group === 'town-real').length} left`);
  assert.ok(hidden.units.length > 0 && hidden.units.every(unit => unit.optional), 'only AA is marked');
  strike.theater!.revealed = [data.units.findIndex(unit => unit.group === 'town-real')];
  const revealed = update();
  assert.equal(revealed.waypoint?.objective, hidden.waypoint?.objective);
  assert.equal(revealed.units.filter(unit => !unit.optional).length, 1);
});

test('map seams, bearings, distance labels and the shaded relief', () => {
  assert.equal(aaRange(practiceTheater.units.find(unit => unit.behavior.kind === 'aa')!), 700);
  assert.equal(aaRange(practiceTheater.units[0]), undefined);
  const layers = chartLayers('hollow-coast');
  assert.deepEqual(layers.service.map(({ point }) => point), maps['hollow-coast'].servicePoints);
  assert.ok(layers.service.some(({ label }) => label === 'North Field · ENEMY'));
  assert.ok(layers.service.some(({ label }) => label === 'Ridge Strip · REARM'));
  assert.ok(layers.service.some(({ label }) => label === 'Pad Seven · REARM'));
  assert.deepEqual(layers.bounds.area, { west: -9100, east: 9100, north: -7100, south: 7100 });
  assert.ok(layers.roads.length > 5);
  assert.equal(layers.towns[0].label, 'Millbridge');
  assert.equal(layers.water.length, 1);
  assert.ok(layers.water[0].every(([x, z]) => Number.isFinite(x) && Number.isFinite(z)));

  const east = waypointBearing([0, 0, 0], 0, { x: 100, z: 0 });
  assert.deepEqual([east.bearing, east.turn, east.distance], [Math.PI / 2, Math.PI / 2, 100]);
  const behind = waypointBearing({ x: 0, z: 0 }, 3 * Math.PI / 4, { x: 0, z: -50 });
  assert.ok(Math.abs(behind.turn + 3 * Math.PI / 4) < 1e-9, 'turns wrap to the shorter side');
  assert.equal(distanceLabel(47), '50 M');
  assert.equal(distanceLabel(1234), '1.2 KM');
  assert.equal(distanceLabel(12_400), '12 KM');
  assert.equal(distanceLabel(1180), distanceLabel(1234), 'one string per shown value');

  const relief = bakeRelief(chartLayers('island'));
  assert.equal(relief.size, 640);
  assert.deepEqual([...relief.pixels.slice(0, 3)], [...openSea], 'open sea at the corner');
  const centre = (relief.size / 2 * relief.size + relief.size / 2) * 4;
  assert.ok(relief.pixels[centre + 1] > relief.pixels[centre + 2], 'land at the island centre');
});

test('the glare shield shows a short objective with the column tally, and the full text stays elsewhere', () => {
  const units = interdictionTheater.units;
  const targets = units.map((unit) => ({ id: unit.id, health: unit.health, active: unit.group !== 'reserve' }));
  const strike = (stage: string, down: string[]): StrikeSnapshot => ({
    activity: 'interdiction', run: 1, score: 100, complete: false, owner: null, drops: [], events: [],
    targets: targets.map((target) => ({ ...target, health: down.includes(target.id) ? 0 : target.health })),
    theater: { stage, groups: ['column'], health: [], positions: [], waypoints: [], achieved: [], failed: false },
  });
  const start = strike('approach', []);
  assert.equal(strikeProgress(start), 'Stop the lead three vehicles or any eight before North Field');
  assert.equal(strikeProgress(start, false, true), 'Stop the column · Lead 0/3 · Any 0/8');
  // A lead vehicle counts toward both; a truck further back only toward any eight. The reserve does not count yet.
  assert.equal(strikeProgress(strike('bridge', ['column-2', 'column-9', 'reserve-1']), false, true),
    'Column past the bridge · Lead 1/3 · Any 2/8');
  assert.equal(strikeProgress(strike('reserve-approach', ['column-1', 'reserve-1', 'reserve-5']), false, true),
    'Stop the second column · Lead 1/3 · Any 2/8');
  for (const stage of Object.values(interdictionTheater.stages)) assert.ok((stage.hud ?? stage.text).length <= 32);
});

test('the pilot health plate leaves flak and the flight-area warning to the annunciator', () => {
  const flight = { archetype: 'trainer', health: 100 } as Parameters<typeof pilotHealth>[0];
  assert.equal(pilotHealth({ ...flight, boundary: 'warning' }), 'Health 100%');
  assert.equal(healthAlarm(flight), false);
  assert.equal(pilotHealth({ ...flight, health: 20 }), 'Health 20% · Critical');
  assert.equal(healthAlarm({ ...flight, health: 20 }), true);
  assert.equal(pilotHealth({ ...flight, health: 0, respawnAt: 900 }), 'Health 0% · Respawning');
  assert.equal(pilotHealth({ archetype: 'trainer' } as typeof flight), '');
});

test('only a player with no flight or room looks for games, and the last flight\'s card outlives the room', () => {
  const { client, sent, transport } = session(true, null, 'sandbox');
  const room = new Room(code);
  room.join('host');
  room.step(0);
  const snapshot = room.snapshot();
  client.profile = wallet();
  client.watchGames(true);
  client.receive({ v, type: 'welcome', code, playerId: 'host' });
  client.receive(snapshot);
  client.watchGames(true);
  assert.deepEqual(sent, [{ type: 'watch-games', watching: true }]);
  const target = 'ABCDEF1234';
  client.join(target, true);
  assert.equal(sent.length, 1, 'a room is left before another is joined');
  client.receive({ type: 'earnings', room: code, run: 1, challenges: [], earnings: { kills: 1, challenge: 0, clear: 0, objective: 0 } });
  const summary = { id: 'old', run: 1, mission: 'crew' as const, aircraft: ['bulwark' as const],
    players: 2, startedAt: 0, endedAt: 100, durationMs: 100, outcome: 'completed' as const, objectives: 1, weapons: [], craft: [] };
  client.receive({ type: 'run-summary', room: code, summary });
  client.receive({ type: 'left', room: code, closed: true });
  assert.equal(client.notice, 'The host closed the game.');
  assert.ok(client.lastRun && client.earnings);
  client.join(target, true);
  assert.deepEqual(sent.at(-1), { type: 'join-game', code: target });
  client.receive({ v, type: 'welcome', code: target, playerId: 'guest' });
  client.receive({ ...snapshot, code: target, players: 2, tick: 0 });
  assert.equal(client.snapshot?.tick, 0);
  client.receive({ type: 'run-summary', room: code, summary: { ...summary, id: 'late' } });
  assert.equal(client.lastRun?.id, 'old');
  client.receive({ type: 'left', room: target });
  const before = sent.length;
  client.watchGames(true);
  transport.online = false;
  client.connectionChanged(false);
  transport.online = true;
  client.connectionChanged(true);
  client.watchGames(true);
  assert.deepEqual(sent.slice(before), Array(2).fill({ type: 'watch-games', watching: true }));
});

test('listing, channel and countdown redraw the lobby, moving figures only update snapshots', () => {
  const { client, events, sent } = session();
  const snapshot = briefing().snapshot();
  client.receive({ type: 'welcome', v, code, playerId: 'host' });
  client.receive(snapshot);
  const listed = { ...snapshot, listed: true as const };
  const tuned = { ...listed, channel: '00001' };
  const starting = { ...tuned, starting: true as const };
  for (const state of [listed, tuned, starting]) {
    events.length = 0;
    client.receive(state);
    assert.deepEqual(events, ['snapshot', 'changed']);
  }
  const figure = { pose: { head: [0, 0, 0, 0, 0, 0, 100] }, turn: 0 } satisfies DeskFigure;
  events.length = 0;
  client.receive({ ...starting, desks: { host: figure } });
  assert.deepEqual(events, ['snapshot']);
  client.closeGame();
  client.sendDesk(figure);
  assert.deepEqual(sent, [{ type: 'close' }, { type: 'desk', figure }]);
});
