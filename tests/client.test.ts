import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom, type Preset } from './rooms.ts';
import { Room } from '../src/server/room.ts';
import { fromSortie, withAircraft, withMission } from '../src/shared/missions/plan.ts';
import { PROTOCOL_VERSION as v, type ServerMessage, type Snapshot } from '../src/shared/protocol.ts';
import type { Activity } from '../src/shared/strike.ts';
import { switchVisible } from '../src/client/cockpit-actions.ts';
import { controlGuide, holdLabel, telemetry, weaponStatus } from '../src/client/flight-text.ts';
import {
  aircraftChoices, aircraftEditable, crewReady, earningsSummary, gameLabel, missionChoices, missionRequest, planSummary, roomTitle,
  seatChoices, selectedMission, sharedSummary, sortieChoices, suggestionText, unlockChoices,
} from '../src/client/lobby/lobby-text.ts';
import { deriveSeat, noSeatSwitch, seatSwitchOffer, unseated } from '../src/client/seat-context.ts';
import { ClientSession, type OutgoingMessage, type SessionEvents } from '../src/client/session.ts';
import { defaultLobbyOptions, stepSlider, Store } from '../src/client/settings.ts';

const code = '0123456789';

/** A real server room with players seated by id, for client-side fixtures. */
function seated(layout: Preset, activity: Activity, seats: Record<string, string>, assistedCrew = false): Snapshot {
  const room = flyingRoom(code, layout, activity, 'standard', assistedCrew);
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
    rotaryPilot: false, gunner: false, poweredTurret: false, scopeAvailable: false, host: true,
  });
  assert.equal(deriveSeat(strike, 'stranger', undefined).seat, undefined);

  const tandem = deriveSeat(seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' }), 'b', undefined).capabilities;
  assert.equal(tandem.gunner, true);
  assert.equal(tandem.poweredTurret, true);
  assert.equal(tandem.flies, false);
  assert.equal(tandem.host, false);

  const gunship = deriveSeat(seated('fortress', 'escort', { a: 'blue/observer' }), 'a', undefined).capabilities;
  assert.equal(gunship.scopeAvailable, true);
  assert.equal(gunship.poweredTurret, false);

  const bomber = deriveSeat(seated('bomber', 'defense', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  assert.equal(bomber.payloadPilot, true);
  assert.equal(bomber.crewPilot, true);
  assert.equal(bomber.poweredTurret, false, 'the pilot does not get the gunner yoke');
  const ball = deriveSeat(seated('bomber', 'defense', { a: 'blue/pilot', b: 'blue/observer' }), 'b', undefined).capabilities;
  assert.equal(ball.poweredTurret, true, 'the Lantern ball gunner uses the powered yoke');
  const endless = deriveSeat(seated('bomber', 'endless', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  assert.equal(endless.armedAircraft, false);

  const helicopter = deriveSeat(seated('rotary', 'flight', { a: 'blue/pilot' }), 'a', undefined).capabilities;
  assert.equal(helicopter.rotaryPilot, true);
});

test('a scored sortie locks bombs until the profile owns Arcade payload', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.begin();
  room.join('a');
  room.setProfile('a', 'profile-a', { balance: 0, owned: [] });
  room.handle('a', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const snapshot = room.snapshot();
  assert.equal(deriveSeat(snapshot, 'a', { balance: 0, owned: [] }).capabilities.payloadLocked, true);
  assert.equal(deriveSeat(snapshot, 'a', { balance: 0, owned: ['payload'] }).capabilities.payloadLocked, false);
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
  assert.equal(switchVisible(controls(crew, 'a'), 'mark'), false);
  assert.equal(switchVisible(controls(crew, 'b'), 'mark'), true);
  assert.equal(switchVisible(controls(crew, 'b'), 'reach'), true);
  assert.equal(switchVisible(controls(crew, 'b'), 'assist'), false);
  assert.equal(switchVisible(controls(crew, 'b'), 'switch-seat'), false, 'no seat change without Assisted Crew');
});

test('Assisted Crew offers the open seat and blocks it while a change is pending', () => {
  const alone = seated('shared', 'crew', { a: 'blue/pilot' }, true);
  const context = deriveSeat(alone, 'a', undefined);
  assert.equal(context.alternateSeat?.id, 'blue/observer');
  assert.deepEqual(seatSwitchOffer(context, false), { label: 'Switch to gunner', tabletLabel: 'SWITCH TO GUNNER', available: true });
  assert.equal(seatSwitchOffer(context, true).available, false);
  assert.equal(seatSwitchOffer(context, true).label, 'Switching…');
  const gunner = deriveSeat(seated('shared', 'crew', { a: 'blue/observer' }, true), 'a', undefined);
  assert.equal(seatSwitchOffer(gunner, false).label, 'Take controls');
  const full = deriveSeat(seated('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' }, true), 'a', undefined);
  assert.equal(seatSwitchOffer(full, false).label, 'Seat occupied');
  assert.equal(seatSwitchOffer(unseated, false), noSeatSwitch);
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
  const client = new ClientSession(transport, { load: () => saved, save: (value) => { stored.push(value); } }, handlers);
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
  assert.equal(sent.length, 0, 'arcade needs a profile');
  client.receive({ type: 'profile', profile: { balance: 0, owned: [] }, code: 'b'.repeat(64) });
  assert.deepEqual(stored, ['b'.repeat(64)]);
  assert.equal(client.recoveryCode, 'b'.repeat(64));
  client.create('arcade', true);
  assert.deepEqual(sent.at(-1), { type: 'create', mode: 'arcade', listed: true });
  client.requestPending = false;
  client.create('sandbox', false);
  assert.deepEqual(sent.at(-1), { type: 'create', mode: 'sandbox' });

  client.requestPending = false;
  const before = sent.length;
  client.watchGames(true);
  client.watchGames(true);
  assert.deepEqual(sent.slice(before), [{ type: 'watch-games', watching: true }]);
  client.receive({ type: 'games', games: [{ code, mode: 'arcade', phase: 'briefing', plan: { mission: 'strike', sortie: 'starter',
    aircraft: ['trainer', 'trainer'] }, players: 2 }] });
  assert.equal(client.games?.length, 1);
  client.watchGames(false);
  assert.equal(client.games, undefined);
});

/** A sandbox room in its briefing, as the host sees it. */
function briefing(seats: Record<string, string> = {}) {
  const room = new Room(code, { mode: 'sandbox' });
  room.join('host');
  room.join('guest');
  for (const [player, seat] of Object.entries(seats)) assert.equal(room.handle(player, { v, type: 'claim', seat }, 0), undefined);
  return room;
}

test('a briefing seats players, waits for everyone to be ready, and launches the host\'s plan', () => {
  const room = briefing({ host: 'blue/pilot' });
  assert.equal(room.phase, 'briefing');
  assert.equal(room.snapshot().aircraft.length, 0, 'no aircraft fly in the briefing');
  assert.match(room.handle('guest', { v, type: 'plan', plan: { mission: 'strike', aircraft: ['trainer'] } }, 0)!, /host/);
  assert.match(room.handle('host', { v, type: 'plan', plan: { mission: 'crew', aircraft: ['trainer'] } }, 0)!, /gunner station/);
  assert.equal(room.handle('host', { v, type: 'plan', plan: { mission: 'crew', aircraft: ['tandem'], assistedCrew: true } }, 0), undefined);
  assert.deepEqual(room.snapshot().seats.map(({ id, occupant }) => [id, occupant]), [['blue/pilot', 'host'], ['blue/observer', null]],
    'the host keeps a seat that still exists');
  room.handle('guest', { v, type: 'claim', seat: 'blue/observer' }, 0);
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  assert.equal(crewReady(room.snapshot()), false);
  assert.match(room.handle('host', { v, type: 'launch' }, 0)!, /ready/);
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(crewReady(room.snapshot()), true);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  const flying = room.snapshot();
  assert.equal(flying.phase, 'flying');
  assert.deepEqual(flying.aircraft.map(({ id, archetype }) => [id, archetype]), [['blue', 'tandem']]);
  assert.equal(deriveSeat(flying, 'guest', undefined).capabilities.gunner, true);
  assert.equal(flying.strike?.run, 0);

  room.handle('host', { v, type: 'end-sortie', run: 0 }, 0);
  room.step(33);
  assert.equal(room.snapshot().phase, 'debrief');
  room.handle('host', { v, type: 'restart', seq: 1, run: 0 }, 0);
  assert.equal(room.snapshot().phase, 'flying');
  assert.equal(room.snapshot().strike?.run, 1, 'each run has its own number');
  room.handle('host', { v, type: 'briefing' }, 0);
  const back = room.snapshot();
  assert.equal(back.phase, 'briefing');
  assert.equal(back.aircraft.length, 0);
  assert.equal(back.seats[0].occupant, 'host', 'players keep their seats in the briefing');
  assert.equal(back.seats[0].ready, undefined, 'readiness clears');
});

test('lobby choices and labels match between desktop and VR', () => {
  const snapshot = seated('shared', 'crew', { a: 'blue/pilot' });
  assert.deepEqual(seatChoices(snapshot, undefined, 'b'), [
    { id: 'blue/pilot', label: 'Pilot · Occupied', enabled: false },
    { id: 'blue/observer', label: 'Gunner', enabled: true },
  ]);
  assert.equal(seatChoices(snapshot, undefined, 'a')[0].label, 'Pilot · Your seat');
  assert.deepEqual(seatChoices(seated('separate', 'strike', {}), undefined, 'a').map(({ label }) => label), ['Blue · Pilot', 'Orange · Pilot']);
  assert.equal(roomTitle(snapshot), `Crew training · ${code} · 1/2 players`);
  assert.equal(roomTitle({ ...snapshot, listed: true }), 'Crew training · Game 6789 · 1/2 players');
  const plan = { mission: 'flight' as const, aircraft: ['trainer' as const, 'trainer' as const] };
  assert.equal(gameLabel({ code, mode: 'sandbox', phase: 'briefing', plan, players: 2 }), 'Flight practice · Game 6789 · 2/2 · Full');
  assert.equal(gameLabel({ code, mode: 'arcade', phase: 'flying', plan: { mission: 'crew', sortie: 'tandem', aircraft: ['tandem'] }, players: 1 }),
    'Tandem crew sortie · Game 6789 · 1/2 · In flight');
  assert.equal(planSummary({ mission: 'defense', aircraft: ['bomber'], intensity: 'hard', assistedCrew: true }),
    'Bombing sortie · Starter Island · Lantern Bomber · Hard · Assisted Crew');

  const { client } = session();
  client.profile = { balance: 40, owned: ['tandem'] };
  assert.deepEqual(sortieChoices(client).map(({ id }) => id), ['starter', 'tandem']);
  assert.deepEqual(unlockChoices(client).map(({ label, enabled }) => [label, enabled]), [
    ['Weapons · Arcade payload · 40', true], ['Aircraft · Tandem trainer · Owned', false], ['Missions · Second Shift · 40', true],
    ['Aircraft · Swift and Outer Island · 80', false], ['Aircraft · Kestrel helicopter · 80', false],
    ['Aircraft · Portside Gunship · 100', false], ['Aircraft · Lantern Bomber · 100', false],
  ]);

  const arcade = new Room(code, { mode: 'arcade' });
  arcade.begin();
  assert.equal(earningsSummary(snapshot, undefined), undefined);
  assert.equal(earningsSummary(arcade.snapshot(), { type: 'earnings', room: code, run: 0, earnings: { targets: 20, objectives: 0, completion: 0 } }),
    'Saved rewards · Targets +20 · Objectives +0 · Completion +0');
});

test('the host can only choose what the mode and unlocks allow', () => {
  const { client } = session();
  client.profile = { balance: 0, owned: ['tandem'] };
  client.playerId = 'host';
  client.snapshot = new Room(code, { mode: 'arcade' }).snapshot();
  assert.deepEqual(missionChoices(client).map(({ id }) => id), ['starter', 'tandem']);
  assert.deepEqual(aircraftChoices(client, 0).map(({ id }) => id), ['trainer', 'tandem'], 'arcade offers owned aircraft only');
  assert.deepEqual(aircraftChoices(client, 1).map(({ id }) => id), ['none', 'trainer', 'tandem']);
  const tandem = withMission(client.snapshot.plan, 'tandem', 'arcade', ['tandem']);
  assert.deepEqual(tandem, { mission: 'crew', sortie: 'tandem', aircraft: ['tandem'], assistedCrew: true });

  client.snapshot = new Room(code, { mode: 'sandbox' }).snapshot();
  assert.equal(missionChoices(client).length, 10);
  assert.equal(aircraftChoices(client, 0).length, 6, 'sandbox offers every aircraft');
  const defense = withMission(client.snapshot.plan, 'defense', 'sandbox', []);
  assert.deepEqual(defense, { mission: 'defense', aircraft: ['tandem'], intensity: 'standard' },
    'the first aircraft that can carry the payload and a gunner replaces the trainers');
  assert.deepEqual(withAircraft(client.snapshot.plan, 1, null, 'sandbox', []).aircraft, ['trainer']);
});

test('the briefing shows what a crewmate shares and lets a guest suggest and offer', () => {
  const room = new Room(code, { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  room.setProfile('host', 'new', { balance: 0, owned: [] });
  room.setProfile('guest', 'veteran', { balance: 0, owned: ['gunship', 'swift'] });
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const host = session().client;
  host.playerId = 'host';
  host.profile = { balance: 0, owned: [] };
  const guest = session();
  guest.client.playerId = 'guest';
  guest.client.profile = { balance: 0, owned: ['gunship', 'swift'] };

  host.snapshot = guest.client.snapshot = room.snapshot();
  assert.deepEqual(missionChoices(guest.client).map(({ id }) => id), ['starter', 'convoy', 'outer-strike', 'arc-practice']);
  assert.equal(missionRequest(guest.client, 'starter'), undefined, 'picking the current mission withdraws a suggestion');
  const convoy = missionRequest(guest.client, 'convoy')!;
  assert.deepEqual(convoy, fromSortie('convoy'));
  guest.client.suggest(convoy);
  assert.deepEqual(guest.sent.at(-1), { type: 'suggest', plan: convoy });
  assert.equal(aircraftEditable(guest.client, 0), false, 'the host is seated aboard Blue');
  assert.equal(aircraftEditable(guest.client, 1), true);
  assert.deepEqual(aircraftChoices(guest.client, 1).map(({ id }) => id), ['none', 'trainer', 'fortress', 'swift']);

  room.handle('guest', { v, type: 'suggest', plan: convoy }, 0);
  host.snapshot = guest.client.snapshot = room.snapshot();
  assert.equal(selectedMission(guest.client), 'convoy');
  assert.equal(suggestionText(guest.client), 'Suggested to the host · Convoy escort');
  assert.equal(suggestionText(host),
    'Your crewmate suggests Convoy escort · Starter Island · Portside Gunship · Assisted Crew · Shared by your crewmate');
  assert.deepEqual(missionChoices(host).map(({ id, label }) => [id, label]),
    [['starter', 'Training strike'], ['convoy', 'Convoy escort · Shared by your crewmate']]);

  room.handle('host', { v, type: 'plan', plan: convoy }, 0);
  host.snapshot = guest.client.snapshot = room.snapshot();
  assert.equal(sharedSummary(host), 'Shared by your crewmate · Convoy escort · Portside Gunship');
  assert.equal(sharedSummary(guest.client), undefined);
  assert.deepEqual(aircraftChoices(host, 0).map(({ label }) => label), ['Trainer', 'Portside Gunship · Shared by your crewmate']);
  assert.equal(suggestionText(host), undefined);

  room.leave('guest', 0);
  host.snapshot = room.snapshot();
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  host.snapshot = room.snapshot();
  assert.match(host.snapshot.issue!, /unlocked Convoy escort/);
  assert.equal(crewReady(host.snapshot), false, 'launch waits for a mission this crew can fly');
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
  assert.match(weaponStatus(crew.strike!, gunner.flight!, gunner.capabilities, crew.tick, true, true, false), /Turret \d+ · No mark · Hit confirmed/);
  const strike = seated('separate', 'strike', { a: 'blue/pilot' });
  const blue = deriveSeat(strike, 'a', undefined);
  assert.equal(weaponStatus(strike.strike!, blue.flight!, blue.capabilities, strike.tick, true, false, true), 'Gun 80 · Bomb 4 · Drop now');
});
