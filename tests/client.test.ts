import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Room } from '../src/server/room.ts';
import type { Layout } from '../src/shared/layouts.ts';
import { PROTOCOL_VERSION as v, type ServerMessage, type Snapshot } from '../src/shared/protocol.ts';
import type { Activity } from '../src/shared/strike.ts';
import { switchVisible } from '../src/client/cockpit-actions.ts';
import { controlGuide, holdLabel, telemetry, weaponStatus } from '../src/client/flight-text.ts';
import { earningsSummary, gameLabel, roomTitle, seatChoices, sortieChoices, unlockChoices } from '../src/client/lobby/lobby-text.ts';
import { deriveSeat, noSeatSwitch, seatSwitchOffer, unseated } from '../src/client/seat-context.ts';
import { ClientSession, type OutgoingMessage, type SessionEvents } from '../src/client/session.ts';
import { defaultLobbyOptions, nextOf, stepSlider, Store, withLayout, activityOrder } from '../src/client/settings.ts';
import { supportsActivity } from '../src/shared/layouts.ts';

const code = '0123456789';

/** A real server room with players seated by id, for client-side fixtures. */
function seated(layout: Layout, activity: Activity, seats: Record<string, string>, assistedCrew = false): Snapshot {
  const room = new Room(code, layout, activity, 'standard', assistedCrew);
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
    rotaryPilot: false, gunner: false, poweredNose: false, scopeAvailable: false, host: true,
  });
  assert.equal(deriveSeat(strike, 'stranger', undefined).seat, undefined);

  const tandem = deriveSeat(seated('shared', 'crew', { a: 'tandem/pilot', b: 'tandem/observer' }), 'b', undefined).capabilities;
  assert.equal(tandem.gunner, true);
  assert.equal(tandem.poweredNose, true);
  assert.equal(tandem.flies, false);
  assert.equal(tandem.host, false);

  const gunship = deriveSeat(seated('fortress', 'escort', { a: 'fortress/observer' }), 'a', undefined).capabilities;
  assert.equal(gunship.scopeAvailable, true);
  assert.equal(gunship.poweredNose, false);

  const bomber = deriveSeat(seated('bomber', 'defense', { a: 'lantern/pilot' }), 'a', undefined).capabilities;
  assert.equal(bomber.payloadPilot, true);
  assert.equal(bomber.crewPilot, true);
  const endless = deriveSeat(seated('bomber', 'endless', { a: 'lantern/pilot' }), 'a', undefined).capabilities;
  assert.equal(endless.armedAircraft, false);

  const helicopter = deriveSeat(seated('rotary', 'flight', { a: 'hover/pilot' }), 'a', undefined).capabilities;
  assert.equal(helicopter.rotaryPilot, true);
});

test('a scored sortie locks bombs until the profile owns Arcade payload', () => {
  const snapshot = { ...seated('separate', 'strike', { a: 'blue/pilot' }), sortie: { id: 'starter' as const, ended: false } };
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
  const crew = seated('shared', 'crew', { a: 'tandem/pilot', b: 'tandem/observer' });
  assert.equal(switchVisible(controls(crew, 'a'), 'hold'), true);
  assert.equal(switchVisible(controls(crew, 'a'), 'mark'), false);
  assert.equal(switchVisible(controls(crew, 'b'), 'mark'), true);
  assert.equal(switchVisible(controls(crew, 'b'), 'reach'), true);
  assert.equal(switchVisible(controls(crew, 'b'), 'assist'), false);
  assert.equal(switchVisible(controls(crew, 'b'), 'switch-seat'), false, 'no seat change without Assisted Crew');
});

test('Assisted Crew offers the open seat and blocks it while a change is pending', () => {
  const alone = seated('shared', 'crew', { a: 'tandem/pilot' }, true);
  const context = deriveSeat(alone, 'a', undefined);
  assert.equal(context.alternateSeat?.id, 'tandem/observer');
  assert.deepEqual(seatSwitchOffer(context, false), { label: 'Switch to gunner', tabletLabel: 'SWITCH TO GUNNER', available: true });
  assert.equal(seatSwitchOffer(context, true).available, false);
  assert.equal(seatSwitchOffer(context, true).label, 'Switching…');
  const gunner = deriveSeat(seated('shared', 'crew', { a: 'tandem/observer' }, true), 'a', undefined);
  assert.equal(seatSwitchOffer(gunner, false).label, 'Take controls');
  const full = deriveSeat(seated('shared', 'crew', { a: 'tandem/pilot', b: 'tandem/observer' }, true), 'a', undefined);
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

test('the session builds create requests and watches games only while browsing', () => {
  const { client, sent, stored } = session();
  client.createSortie('starter', true);
  assert.equal(sent.length, 0, 'a sortie needs a profile');
  client.receive({ type: 'profile', profile: { balance: 0, owned: [] }, code: 'b'.repeat(64) });
  assert.deepEqual(stored, ['b'.repeat(64)]);
  assert.equal(client.recoveryCode, 'b'.repeat(64));
  client.createSortie('starter', true);
  assert.deepEqual(sent.at(-1), { type: 'create-sortie', sortie: 'starter', listed: true });
  client.requestPending = false;
  client.createSandbox({ layout: 'bomber', activity: 'defense', intensity: 'hard', assistedCrew: true, listed: false });
  assert.deepEqual(sent.at(-1), { type: 'create', layout: 'bomber', activity: 'defense', assistedCrew: true, intensity: 'hard' });
  client.requestPending = false;
  client.createSandbox({ ...defaultLobbyOptions, assistedCrew: true });
  assert.deepEqual(sent.at(-1), { type: 'create', layout: 'separate', activity: 'flight', listed: true });

  const before = sent.length;
  client.watchGames(true);
  client.watchGames(true);
  assert.deepEqual(sent.slice(before), [{ type: 'watch-games', watching: true }]);
  client.receive({ type: 'games', games: [{ code, activity: 'strike', layout: 'separate', players: 2 }] });
  assert.equal(client.games?.length, 1);
  client.watchGames(false);
  assert.equal(client.games, undefined);
});

test('lobby choices and labels match between desktop and VR', () => {
  const snapshot = seated('shared', 'crew', { a: 'tandem/pilot' });
  assert.deepEqual(seatChoices(snapshot), [
    { id: 'tandem/pilot', label: 'Pilot · Occupied', enabled: false },
    { id: 'tandem/observer', label: 'Gunner', enabled: true },
  ]);
  assert.equal(roomTitle(snapshot), `Crew training · ${code} · 1/2 players`);
  assert.equal(roomTitle({ ...snapshot, listed: true }), 'Crew training · Game 6789 · 1/2 players');
  assert.equal(gameLabel({ code, activity: 'flight', layout: 'separate', players: 2 }), 'Separate planes · Game 6789 · 2/2 · Full');
  assert.equal(gameLabel({ code, activity: 'strike', layout: 'separate', sortie: 'tandem', players: 1 }), 'Tandem crew sortie · Game 6789 · 1/2');

  const { client } = session();
  client.profile = { balance: 40, owned: ['tandem'] };
  assert.deepEqual(sortieChoices(client).map(({ id }) => id), ['starter', 'tandem']);
  assert.deepEqual(unlockChoices(client).map(({ label, enabled }) => [label, enabled]), [
    ['Weapons · Arcade payload · 40', true], ['Aircraft · Tandem trainer · Owned', false], ['Missions · Second Shift · 40', true],
  ]);

  const sortie = { ...seated('separate', 'strike', { a: 'blue/pilot' }), sortie: { id: 'starter' as const, ended: false } };
  assert.equal(earningsSummary(snapshot, undefined), undefined);
  assert.equal(earningsSummary(sortie, { type: 'earnings', room: code, run: 0, earnings: { targets: 20, objectives: 0, completion: 0 } }),
    'Saved rewards · Targets +20 · Objectives +0 · Completion +0');
});

test('lobby options keep supported activities and cycle like the desktop selects', () => {
  // Separate trainers have no gunner station, so they cannot fly Bombing sortie; the bomber keeps Strike.
  assert.deepEqual(withLayout({ ...defaultLobbyOptions, activity: 'defense' }, 'separate'), { layout: 'separate', activity: 'flight' });
  assert.deepEqual(withLayout({ ...defaultLobbyOptions, activity: 'strike' }, 'bomber'), { layout: 'bomber', activity: 'strike' });
  assert.equal(nextOf(activityOrder, 'range', (entry) => supportsActivity('separate', entry)), 'escort');
  assert.equal(nextOf(activityOrder, 'escort', (entry) => supportsActivity('separate', entry)), 'rotor-strike');
  assert.equal(nextOf(activityOrder, 'rotor-strike', (entry) => supportsActivity('separate', entry)), 'flight');
  assert.equal(stepSlider('sensitivity', 1.45), 0.55);
  assert.equal(stepSlider('seatHeight', 0), 0.05);

  const store = new Store(defaultLobbyOptions);
  const changes: string[][] = [];
  store.subscribe((changed) => changes.push([...changed] as string[]));
  store.update({ listed: true });
  store.update({ listed: false, layout: 'shared' });
  assert.deepEqual(changes, [['listed', 'layout']]);
});

test('flight text describes the seat', () => {
  const crew = seated('shared', 'crew', { a: 'tandem/pilot', b: 'tandem/observer' });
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
