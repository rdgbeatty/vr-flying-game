import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DispatchModel } from '../src/client/lobby/dispatch/model.ts';
import { deskHeight, pegs, plate, runwayOn, toDesk } from '../src/client/lobby/dispatch/relief-model.ts';
import { ClientSession, type OutgoingMessage } from '../src/client/session.ts';
import { defaultLobbyOptions, Store } from '../src/client/settings.ts';
import { Room } from '../src/server/room.ts';
import { maps, type MapId } from '../src/shared/maps.ts';
import { activities, mission, type Activity } from '../src/shared/missions/catalog.ts';
import { arcadeMissions, type RoomMode } from '../src/shared/missions/plan.ts';
import type { Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v, type GameListing } from '../src/shared/protocol.ts';

const code = '0123456789';
const profile = (change: Partial<Profile> = {}): Profile => ({ balance: 0, owned: [], cleared: {}, ...change });

/** A desk whose player sees `room`, when there is one. Messages it sends are kept, not delivered. */
function desk(mode: RoomMode = 'sandbox', room?: Room, playerId = 'host', mine?: Profile) {
  const sent: OutgoingMessage[] = [];
  const client = new ClientSession({ online: true, send: (message) => { sent.push(message); } },
    { load: () => null, save: () => undefined, forget: () => undefined },
    { changed: () => undefined, snapshot: () => undefined, joined: () => undefined, left: () => undefined, cleared: () => undefined, rejected: () => undefined });
  client.notice = '';
  client.profile = mine;
  const options = new Store(defaultLobbyOptions);
  const model = new DispatchModel(client, options, mode === 'sandbox');
  const see = () => {
    if (room && !client.code) client.receive({ type: 'welcome', v, playerId, code });
    if (room) client.receive(room.snapshot());
    model.sync();
    return model.state();
  };
  see();
  return { client, model, options, sent, see };
}

function crew(mode: RoomMode = 'sandbox', host = profile(), guest = profile()) {
  const room = new Room(code, { mode, channel: '12345' });
  for (const [id, own] of [['host', host], ['guest', guest]] as const) {
    room.join(id);
    if (mode === 'arcade') room.setProfile(id, `profile-${id}`, own);
  }
  return room;
}
const bay = (model: DispatchModel, plane: string) => {
  model.rack = ['trainer', 'bulwark', 'helicopter'].includes(plane) ? 0 : 1;
  return `bay-${model.state().bays.findIndex((entry) => entry.plane === plane)}` as 'bay-0';
};
const turnTo = (model: DispatchModel, id: Activity) => {
  for (let i = 0; i < 20 && !model.signs.includes(id); i++) model.press('later');
  return model.signs.indexOf(id);
};

test('the desk keeps a draft of its own and sends it once, when the new room opens', () => {
  const { client, model, sent, options } = desk();
  model.press(bay(model, 'helicopter'), turnTo(model, 'crew'));
  assert.deepEqual(model.plan, { mission: 'crew', aircraft: ['helicopter'] });
  assert.equal(sent.length, 0);
  model.press('holder');
  assert.equal(options.value.listed, false, 'the plate switches listing before hosting');
  model.press('slip-0');
  assert.deepEqual(sent.pop(), { type: 'create', mode: 'sandbox' });
  client.receive({ type: 'welcome', v, playerId: 'host', code });
  model.sync();
  assert.equal(sent.length, 0);
  client.receive(crew().snapshot());
  model.sync();
  model.sync();
  assert.deepEqual(sent, [{ type: 'plan', plan: { mission: 'crew', aircraft: ['helicopter'] } }]);
  assert.equal(model.plan.mission, 'flight', 'waits for the server');
  assert.equal(model.state().launch, false, 'the guest is not ready');
});

test('every mission has a sign, and a sheet of signs stays in one place', () => {
  for (const [mode, all] of [['sandbox', activities], ['arcade', arcadeMissions]] as const) {
    const { model } = desk(mode);
    const seen: Activity[] = [];
    const first = model.signs;
    do {
      seen.push(...model.signs);
      assert.equal(new Set(model.signs.map((id) => mission(id).map === 'hollow-coast')).size, 1);
      model.press('later');
    } while (model.signs !== first);
    assert.deepEqual([...seen].sort(), [...all].sort());
  }
});

test('the desk says why a mission or an aircraft is locked, and opens the shop for an aircraft', () => {
  const { client, model, sent } = desk('arcade', undefined, 'host', profile());
  assert.equal(model.state().signs[0].open, true);
  assert.equal(model.state().signs[1].note, 'Locked');
  model.press('sign-1');
  assert.equal(client.notice, 'Line up and kick opens after First strike');
  assert.equal(model.state().brief.warning, true);
  assert.equal(model.press('brief'), undefined, 'a locked mission is not for sale');
  model.press(bay(model, 'bulwark'));
  assert.match(client.notice, /^Bulwark.* credits in the Hangar shop$/);
  assert.equal(model.state().brief.note, 'Press for the Hangar shop');
  assert.equal(model.press('brief'), 'hangar');
  assert.equal(model.plan.aircraft[0], 'trainer');
  assert.equal(sent.length, 0);
  // Held over a sign, a refused model explains itself before it is let go.
  assert.match(model.refusal('first-strike', 'bulwark')!, /credits/);
  assert.equal(model.refusal('first-strike', 'trainer'), undefined);
});

test('the holder lists flights, joins one, and always leads to the invite code', () => {
  const { client, model, sent } = desk();
  const listing = (n: number, players = 1): GameListing => ({ code: `ABCDEF000${n}`, channel: String(n).padStart(5, '0'), mode: 'arcade', phase: 'briefing', players,
    plan: { mission: 'first-strike', aircraft: ['bulwark'] } });
  model.press('slip-1');
  assert.equal(model.browsing, true);
  client.watchGames(model.browsing);
  assert.equal(sent.pop()?.type, 'watch-games');
  client.receive({ type: 'games', games: [] });
  assert.deepEqual(model.state().slips.map(({ kind }) => kind), ['blank', 'code']);
  assert.equal(model.press('slip-1'), 'code');
  client.receive({ type: 'games', games: [listing(1), listing(2, 2), listing(3)] });
  let state = model.state();
  assert.equal(state.more, true);
  assert.equal(state.holder.note, '3 listed flights');
  assert.deepEqual(state.slips.map(({ title, caption }) => [title, caption]), [['Game 0001', 'Join · 1 of 2'], ['Game 0002', 'Full']]);
  model.press('slip-1');
  assert.equal(client.notice, 'Game 0002 is full');
  model.press('slips-on');
  state = model.state();
  assert.deepEqual(state.slips.map(({ title }) => title), ['Game 0003', 'Invite code']);
  // The page shrinks with the list instead of showing an empty holder.
  client.receive({ type: 'games', games: [listing(1)] });
  assert.deepEqual(model.state().slips.map(({ title }) => title), ['Game 0001', 'Invite code']);
  model.press('slip-0');
  assert.deepEqual(sent.at(-1), { type: 'join-game', code: 'ABCDEF0001' });
  client.receive({ type: 'welcome', v, playerId: 'guest', code });
  model.sync();
  assert.equal(model.browsing, false);
});

test('a lamp is the way into its seat, and the guest\'s own lamp is Ready', () => {
  const room = crew();
  assert.equal(room.handle('host', { v, type: 'plan', plan: { mission: 'strike', aircraft: ['bulwark'] } }, 0), undefined);
  const guest = desk('sandbox', room, 'guest'), host = desk('sandbox', room);
  assert.deepEqual(guest.see().lamps.map(({ name, who }) => [name, who]), [['Pilot', 'Crew'], ['Gunner', 'You']]);
  guest.model.press('lamp-1');
  assert.deepEqual(guest.sent.pop(), { type: 'ready', ready: true });
  // Taking the crewmate's seat moves both players, so it asks twice, and anything pressed between starts again.
  guest.model.press('lamp-0');
  guest.model.press('later');
  guest.model.press('lamp-0');
  assert.equal(guest.client.notice, 'Press again to trade seats');
  assert.equal(guest.sent.length, 0);
  guest.model.press('lamp-0');
  assert.deepEqual(guest.sent.pop(), { type: 'claim', seat: 'blue/pilot' });
  guest.model.press('launch');
  assert.equal(guest.client.notice, 'The host turns the key');
  host.model.press('launch');
  assert.equal(host.client.notice, 'Waiting for your crewmate');
  assert.equal(host.sent.length, 0);
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  const ready = host.see();
  assert.equal(ready.lamps[1].lit, true);
  assert.equal(ready.placard.title, 'Turn the key');
  host.model.press('launch');
  assert.deepEqual(host.sent.pop(), { type: 'launch' });
});

test('wingmen keep their own seats and choose their own aircraft', () => {
  const room = crew();
  const guest = desk('sandbox', room, 'guest');
  assert.equal(guest.see().lamps[1].name, 'Wingman');
  guest.model.press('lamp-0');
  assert.equal(guest.client.notice, 'Each pilot flies their own aircraft');
  guest.model.press(bay(guest.model, 'swift'));
  assert.deepEqual(guest.sent, [{ type: 'aircraft', archetype: 'swift' }]);
});

test('a guest\'s drop is a suggestion, and the host accepts the aircraft with it', () => {
  const room = crew();
  room.handle('host', { v, type: 'plan', plan: { mission: 'strike', aircraft: ['bulwark'] } }, 0);
  const guest = desk('sandbox', room, 'guest'), host = desk('sandbox', room);
  guest.model.press(bay(guest.model, 'trainer'));
  assert.equal(guest.client.notice, 'The host chooses the shared aircraft');
  guest.model.press(bay(guest.model, 'helicopter'), turnTo(guest.model, 'crew'));
  const message = guest.sent.pop()!;
  assert.deepEqual(message, { type: 'suggest', plan: { mission: 'crew', aircraft: ['helicopter'] } });
  assert.equal(room.handle('guest', { v, type: 'suggest', plan: { mission: 'crew', aircraft: ['helicopter'] } }, 0), undefined);
  assert.match(guest.see().card!.note, /withdraw/);
  assert.match(host.see().card!.title, /^Crew training · Kestrel/);
  host.model.press('card');
  assert.deepEqual(host.sent.pop(), { type: 'plan', plan: { mission: 'crew', aircraft: ['helicopter'] } });
  guest.model.press('card');
  assert.deepEqual(guest.sent.pop(), { type: 'suggest', plan: null });
});

test('the key leads a pilot who must buy the lesson\'s weapon to the shop', () => {
  const cleared = Object.fromEntries((['first-strike', 'line-up', 'time-on-target'] as const).map((id) => [id, 60]));
  const room = crew('arcade', profile({ balance: 900, cleared }), profile());
  assert.equal(room.handle('host', { v, type: 'plan', plan: { mission: 'first-bombs', aircraft: ['trainer'] } }, 0), undefined);
  const host = desk('arcade', room, 'host', profile({ balance: 900, cleared })), guest = desk('arcade', room, 'guest', profile());
  const state = host.see();
  assert.equal(state.launch, false);
  assert.equal(state.placard.title, 'Hangar shop first');
  assert.equal(host.model.press('launch'), 'hangar');
  assert.equal(host.model.press('placard'), 'hangar');
  assert.equal(host.sent.length, 0);
  // The crewmate's screens hear about the purchase, although nothing else in the briefing changes.
  let changes = 0;
  Reflect.get(guest.client, 'events').changed = () => { changes++; };
  room.setProfile('host', 'profile-host', profile({ balance: 0, owned: ['bombs'], cleared }));
  const tick = room.snapshot();
  assert.equal(tick.buyers, undefined);
  guest.client.receive(tick);
  assert.equal(changes, 1);
});

test('the relief shows each mission\'s own targets, on land and off the runway model', () => {
  for (const id of Object.keys(maps) as MapId[]) {
    const [x, z] = runwayOn(id);
    assert.ok(Math.hypot(x / plate.x, z / plate.z) < .9, `${id}: home runway`);
    assert.ok(deskHeight(id, x, z) > 0, `${id}: runway on land`);
    // Water all around the islands, so the carved sheet has a shore.
    if (id !== 'hollow-coast') assert.equal(deskHeight(id, plate.x * .99, 0), 0);
  }
  const shown = new Set<string>();
  for (const id of arcadeMissions) {
    const list = pegs(id);
    assert.ok(list.length > 0, `${id} has pegs`);
    for (const [x, z] of list) assert.ok(Math.hypot(x / plate.x, z / plate.z) <= 1 && z < .19, `${id} clears the mission plate`);
    shown.add(JSON.stringify(list));
    const { map, targets } = mission(id);
    const [x, z] = toDesk(map, targets[0].position[0], targets[0].position[2]);
    assert.ok(list.length === 14 || list.some(([u, w]) => Math.hypot(u - x, w - z) < .05), `${id}: a peg by its first target`);
  }
  assert.ok(shown.size > arcadeMissions.length * .8);
});
