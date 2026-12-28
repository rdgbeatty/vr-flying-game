import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seekerRay } from './rooms.ts';
import { Room } from '../src/server/room.ts';
import { deriveSeat } from '../src/client/seat-context.ts';
import { controlGuide, crewHelp, gunnerLesson, weaponStatus } from '../src/client/flight-text.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { STEP } from '../src/shared/flight.ts';
import type { FlightPlan } from '../src/shared/missions/plan.ts';
import type { Item, Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v, type ClientMessage } from '../src/shared/protocol.ts';

// Who owns what aboard ([ADR 64](../docs/adr/64-progression-and-economy.md)): the crew shares aircraft, and each seat
// brings its own bombs and tools.

const profile = (...owned: Item[]): Profile => ({ balance: 0, owned, cleared: { 'bomb-or-rearm': 90 } });
type AimFields = Partial<Omit<Extract<ClientMessage, { type: 'aim' }>, 'v' | 'type' | 'seq' | 'generation'>>;

/** An Arcade Bulwark crew flying Theater strike, with each player's items. */
function crew(pilotOwns: Item[], gunnerOwns: Item[]) {
  const room = new Room('ABCDE12345', { mode: 'arcade' });
  const plan: FlightPlan = { mission: 'theater-strike', aircraft: ['bulwark'] };
  room.join('pilot');
  room.join('gunner');
  room.setProfile('pilot', 'p', profile(...pilotOwns));
  room.setProfile('gunner', 'g', profile(...gunnerOwns));
  assert.equal(room.handle('pilot', { v, type: 'plan', plan }, 0), undefined);
  room.handle('gunner', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('pilot', { v, type: 'launch' }, 0), undefined);
  const now = () => room.tick * STEP * 1000;
  let seq = 0;
  const craft = () => room.snapshot().aircraft[0];
  const { position, orientation } = craft();
  const ray = seekerRay(position, orientation, aircraftDefinitions.bulwark.stations[1], [position[0], position[1] - 60, position[2] - 300]);
  return {
    room, craft, ray,
    step: () => room.step(now()),
    aim: (id: string, fields: AimFields) => room.handle(id, { v, type: 'aim', seq: ++seq, generation: craft().generation,
      command: { yaw: 0, pitch: 0 }, fire: false, ...fields }, now()),
    act: (id: string, action: 'cycle' | 'laser' | 'seeker' | 'glide') => room.handle(id, { v, type: 'crew', seq: ++seq, generation: craft().generation, action }, now()),
    drop: () => room.handle('pilot', { v, type: 'drop', seq: ++seq, generation: craft().generation }, now()),
  };
}

test('a new gunner has only the turret, whatever their pilot owns', () => {
  const { craft, ray, aim, act, step, room } = crew(['bulwark', 'designator', 'seeker', 'glide'], []);
  act('gunner', 'cycle');
  assert.equal(craft().crew!.weapon, 'turret', 'G has nothing to cycle to');
  const before = craft().aim;
  for (const tool of [{ laser: ray }, { seeker: ray }]) {
    aim('gunner', { ...tool, command: { yaw: 0.4, pitch: 0.1 } });
    step();
    assert.equal(craft().laser, undefined);
    assert.equal(craft().seeker, undefined);
    assert.equal(craft().crew!.weapon, 'turret');
    assert.deepEqual(craft().aim, before, 'the whole message is refused');
  }
  act('gunner', 'laser');
  act('gunner', 'seeker');
  act('gunner', 'glide');
  step();
  assert.equal(room.snapshot().strike!.missiles?.length ?? 0, 0);
  assert.equal(room.snapshot().strike!.glides, undefined);
  aim('gunner', { command: { yaw: 0.4, pitch: 0.1 } });
  assert.notDeepEqual(craft().aim, before, 'the turret still aims');
});

test('a gunner brings their own tools to an aircraft their pilot supplies', () => {
  const { craft, ray, aim, act, step } = crew(['bulwark'], ['designator', 'glide']);
  aim('gunner', { laser: ray });
  step();
  assert.ok(craft().laser?.ray, 'the pilot sees the beam');
  aim('gunner', { seeker: ray });
  step();
  assert.equal(craft().seeker, undefined, 'the Seeker is still for sale');
  act('gunner', 'cycle');
  assert.equal(craft().crew!.weapon, 'glide');
});

test('trading seats takes the glide bomb away from a gunner without the stick', () => {
  const { room, craft, act } = crew(['bulwark'], ['glide']);
  act('gunner', 'cycle');
  assert.equal(craft().crew!.weapon, 'glide');
  assert.equal(room.handle('gunner', { v, type: 'request-seat-swap', seq: 90, from: 'blue/observer', seat: 'blue/pilot', peer: 'pilot' }, 0), undefined);
  const { id } = room.snapshot().seatSwap!;
  assert.equal(room.handle('pilot', { v, type: 'accept-seat-swap', seq: 91, request: id }, 0), undefined);
  assert.equal(room.snapshot().seats.find(({ role }) => role === 'observer')!.occupant, 'pilot');
  assert.equal(craft().crew!.weapon, 'turret');
});

test('bombs follow the pilot, not the crew', () => {
  const locked = crew(['bulwark'], ['bombs']);
  assert.equal(locked.craft().weapons!.bomb, 0);
  locked.drop();
  assert.equal(locked.room.snapshot().strike!.drops.length, 0);
  const armed = crew(['bulwark', 'bombs'], []);
  assert.equal(armed.craft().weapons!.bomb, aircraftDefinitions.bulwark.weaponMounts!.bomb.ammo);
  armed.drop();
  assert.equal(armed.room.snapshot().strike!.drops.length, 1);
});

test('the gunner\'s seat, help and weapons line offer only the tools they own', () => {
  const { room } = crew(['bulwark'], []);
  const snapshot = room.snapshot();
  const seat = (...owned: Item[]) => deriveSeat(snapshot, 'gunner', profile(...owned));
  const shown = ({ capabilities: { designator, seeker, glideAvailable } }: ReturnType<typeof seat>) => [designator, seeker, glideAvailable];
  assert.deepEqual(shown(seat()), [false, false, false], 'every clip is empty');
  assert.deepEqual(shown(seat('designator')), [true, false, false]);
  assert.deepEqual(shown(seat('designator', 'seeker', 'glide')), [true, true, true]);

  const status = (context: ReturnType<typeof seat>) =>
    weaponStatus(snapshot.strike!, context.flight!, context.capabilities, snapshot.tick, true, false, false);
  assert.match(status(seat()), /^Turret \d+ · Ready$/);
  assert.match(status(seat('designator')), /^Turret \d+ · Ready · Laser \d+$/);
  const bare = seat();
  assert.doesNotMatch(controlGuide(bare.capabilities, bare.flight, snapshot.strike), /designator|Seeker|Glide|G cycles/);
  assert.ok(!crewHelp(bare.capabilities, bare.flight).some((line) => /clip/.test(line)));
  assert.doesNotMatch(gunnerLesson(1, bare.capabilities).desktop, /Glide/);
  assert.match(gunnerLesson(1, seat('glide').capabilities).desktop, /G selects the Glide bomb/);
});
