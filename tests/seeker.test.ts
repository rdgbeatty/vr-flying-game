import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom, seekerRay } from './rooms.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { neutralFlight, SIM_HZ, STEP } from '../src/shared/flight.ts';
import type { Orientation, Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import type { StrikeActivity } from '../src/shared/strike.ts';
import { seekerFlight, weapons } from '../src/shared/weapons.ts';
import { loadCrew, StrikeRange } from '../src/server/strike.ts';

// The Seeker ([ADR 63](../docs/adr/63-gunner-tools.md)): a handheld tube that locks a target it is held on for a
// second and launches a fire-and-forget missile at it. It replaces the Pulse.

const bulwark = aircraftDefinitions.bulwark;
const crewMounts = bulwark.crewMounts;
const station = bulwark.stations.find((entry) => entry.role === 'observer')!;
const level: Orientation = [0, 0, 0, 1];

/** A target's body: the server aims 2 m above a ground target's base, which sits on the terrain. */
function body(activity: StrikeActivity, id: string): Vec3 {
  const definition = mission(activity);
  const [x, , z] = definition.targets.find((target) => target.id === id)!.position;
  return [x, maps[definition.map].terrain.heightAt(x, z) + 2, z];
}

/** A Bulwark held level at `position`, its gunner pointing the Seeker at a target, or putting it down. */
function range(activity: StrikeActivity, position: Vec3, holds = false) {
  const strike = new StrikeRange(activity);
  const crew = loadCrew(crewMounts);
  const pose = { position, velocity: [0, 0, -40] as Vec3, orientation: level, throttle: 0.5, assist: true };
  let tick = 0;
  const hold = (id: string | undefined, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      tick++;
      strike.seek('blue', pose, station, id === undefined ? undefined : seekerRay(position, level, station, body(activity, id)), tick, holds);
      strike.step(tick);
    }
  };
  const fire = () => strike.fireSeeker('blue', pose, crewMounts, crew, tick);
  const drop = () => strike.dropLock('blue', tick);
  const health = (id: string) => strike.snapshot(null).targets.find((target) => target.id === id)!.health;
  /** Steps with the tube put down until no missile flies. */
  const fly = () => {
    for (let i = 0; i < seekerFlight.seconds * SIM_HZ + 2 && strike.snapshot(null).missiles; i++) hold(undefined);
  };
  return { strike, crew, pose, hold, fire, drop, health, fly, lock: () => strike.seekerLock('blue'), tick: () => tick };
}

test('the Seeker replaces the Pulse as a handheld tool in the Bulwark nose and the Kestrel', () => {
  assert.equal('pulse' in weapons, false);
  for (const archetype of ['bulwark', 'helicopter'] as const) {
    const mounts = aircraftDefinitions[archetype].crewMounts!;
    // Desktop G cycles these; in VR the glide stick selects the glide bomb, which only the Bulwark carries (ADR 63).
    assert.deepEqual(mounts.order, archetype === 'bulwark' ? ['turret', 'glide'] : ['turret'], archetype);
    assert.equal(mounts.seeker?.id, 'seeker');
    assert.equal(loadCrew(mounts).ammo.seeker, weapons.seeker.ammo);
  }
  for (const archetype of ['fortress', 'bomber'] as const) assert.equal(aircraftDefinitions[archetype].crewMounts?.seeker, undefined);
});

test('aim messages carry one held tool: a Seeker ray or a designator beam, not both', () => {
  const message = (tools: object) => readClientMessage(JSON.stringify({ v, type: 'aim', seq: 1, generation: 0,
    command: { yaw: 0, pitch: 0 }, ...tools }));
  const seeker = [5, -20, -30, 0, -600, -800];
  const accepted = message({ seeker });
  assert.ok(accepted?.type === 'aim');
  assert.deepEqual(accepted.seeker, seeker);
  assert.equal(message({ seeker: [5, -20, -30, 0, 0, 0] }), null);
  assert.equal(message({ seeker, laser: seeker }), null);
});

test('the Seeker locks after a second held on one target and starts again on another', () => {
  // From here the two near robots are about 20° apart, outside the lock's 12° release cone.
  const { hold, lock, fire } = range('crew', [-63, 20, -150]);
  hold('east-1', seekerFlight.lockTicks);
  assert.deepEqual(lock(), { target: 'east-1', locked: false }, 'it growls before it locks');
  assert.equal(fire(), false, 'it cannot launch before the lock');
  hold('east-1');
  assert.deepEqual(lock(), { target: 'east-1', locked: true });
  hold('west-1');
  assert.deepEqual(lock(), { target: 'west-1', locked: false }, 'a new target starts the lock again');
  hold('west-1', seekerFlight.lockTicks);
  assert.equal(lock()?.locked, true);
  hold(undefined);
  assert.equal(lock(), undefined, 'putting the tube down drops the lock');
});

test('the Bulwark\'s eye keeps its lock while the guns point elsewhere, until the gunner drops it', () => {
  assert.equal(bulwark.seekerEye, true);
  assert.equal('seekerEye' in aircraftDefinitions.helicopter, false, 'the Kestrel\'s tube loses it when it points away');
  const { hold, drop, lock } = range('crew', [-63, 20, -150], true);
  hold('east-1', seekerFlight.lockTicks);
  hold('west-1');
  assert.deepEqual(lock(), { target: 'west-1', locked: false }, 'before it locks, it goes where the guns do');
  hold('east-1', seekerFlight.lockTicks + 1);
  assert.deepEqual(lock(), { target: 'east-1', locked: true });
  hold('west-1', 5 * seekerFlight.lockTicks);
  assert.deepEqual(lock(), { target: 'east-1', locked: true });
  drop();
  assert.deepEqual(lock(), { locked: false });
  hold('west-1', seekerFlight.lockTicks + 1);
  assert.deepEqual(lock(), { target: 'west-1', locked: true }, 'the next one locks in its turn');
  hold(undefined);
  assert.equal(lock(), undefined, 'shutting the lid drops it');
});

test('a dropped target is passed over for two seconds, so the gunner has time to point at the next', () => {
  const { strike, hold, drop, lock } = range('crew', [-63, 60, -40], true);
  // One stands behind it, which the Seeker would find instead.
  for (const target of strike['targets']) target.active = target.definition.id === 'east-1';
  hold('east-1', seekerFlight.lockTicks + 1);
  assert.equal(lock()?.target, 'east-1');
  drop();
  for (let i = 1; i < seekerFlight.passTicks; i++) {
    hold('east-1');
    assert.equal(lock()?.target, undefined);
  }
  hold('east-1', 2);
  assert.equal(lock()?.target, 'east-1', 'then it can be locked again');
  drop();
  assert.equal(lock()?.target, 'east-1', 'dropping does nothing before a lock');
});

test('an eye loses a lock that goes too far or behind the wings after a second, and a destroyed target at once', () => {
  const { pose, strike, hold, lock, fire, health } = range('crew', [-63, 60, -40], true);
  const start = pose.position, [x, , z] = body('crew', 'east-1');
  hold('east-1', seekerFlight.lockTicks + 1);
  pose.position = [x, 60, z + seekerFlight.keep + 20];
  hold('east-1', seekerFlight.lockTicks - 1);
  assert.equal(lock()?.locked, true, 'for a moment it waits');
  pose.position = start;
  hold('east-1');
  pose.position = [x, 60, z - 200];
  hold('west-1', seekerFlight.lockTicks - 1);
  assert.equal(lock()?.locked, true);
  hold('west-1');
  assert.equal(lock()?.locked, false, 'behind the wings');
  pose.position = start;
  hold('east-1', seekerFlight.lockTicks + 1);
  strike['damage'](strike['targets'].find((target) => target.definition.id === 'east-1')!, 100, 'blue', 0);
  assert.equal(health('east-1'), 0);
  hold('east-1');
  assert.notEqual(lock()?.target, 'east-1');
  assert.equal(fire(), false);
});

test('an eye launches toward its target and lets it go, so the next can be locked while the first missile flies', () => {
  const { strike, hold, fire, fly, health, lock } = range('crew', [-63, 20, -150], true);
  hold('east-1', seekerFlight.lockTicks + 1);
  hold('west-1', 3);
  assert.equal(fire(), true, 'with the guns on another target');
  const [{ position, heading }] = strike.snapshot(null).missiles!, target = body('crew', 'east-1');
  const to = target.map((value, axis) => value - position[axis]), distance = Math.hypot(...to);
  assert.ok(to.reduce((sum, value, axis) => sum + value * heading[axis], 0) / distance > 0.9999);
  assert.deepEqual(lock(), { locked: false });
  hold('west-1', seekerFlight.lockTicks + 1);
  assert.deepEqual(lock(), { target: 'west-1', locked: true });
  fly();
  assert.equal(health('east-1'), 0);
});

test('a Seeker flies to its locked target on its own and destroys a soft target with one hit', () => {
  const { strike, crew, hold, fire, health, fly } = range('crew', [-63, 60, -40]);
  hold('east-1', seekerFlight.lockTicks + 1);
  assert.equal(fire(), true);
  assert.equal(crew.ammo.seeker, weapons.seeker.ammo - 1);
  const [missile] = strike.snapshot(null).missiles!;
  assert.equal(missile.kind, 'seeker');
  // Fire and forget: the gunner puts the tube down at once.
  fly();
  assert.equal(health('east-1'), 0);
  assert.equal(health('west-1'), 48, 'the small blast leaves a neighbour 36 m away');
  assert.equal(strike.snapshot(null).score, 100);
  assert.equal(strike.snapshot(null).missiles, undefined);
});

test('Seeker launches need a lock on a live target, ammunition and a finished cooldown', () => {
  const { crew, hold, fire, fly, tick, lock } = range('crew', [-63, 60, -40]);
  assert.equal(fire(), false, 'nothing held');
  hold('east-1', seekerFlight.lockTicks + 1);
  assert.equal(fire(), true);
  assert.equal(fire(), false, 'cooling');
  assert.equal(crew.readyAt.seeker, tick() + weapons.seeker.cooldown);
  fly();
  hold('east-1', seekerFlight.lockTicks + 1);
  assert.equal(lock()?.target, 'east-2', 'with the first robot destroyed, the tube finds the one behind it');
  crew.ammo.seeker = 0;
  assert.equal(fire(), false, 'no missiles left');
  crew.ammo.seeker = 1;
  assert.equal(fire(), true);
});

test('armor and bunkers take a quarter of a Seeker, and soft targets all of it', () => {
  const strike = (id: string) => {
    const [x, , z] = body('outer-strike', id);
    const fixture = range('outer-strike', [x, 60, z + 200]);
    fixture.hold(id, seekerFlight.lockTicks + 1);
    assert.equal(fixture.fire(), true, `${id} locks`);
    fixture.fly();
    return fixture.health(id);
  };
  const soft = weapons.seeker.damage * seekerFlight.soft;
  assert.equal(strike('shield'), 76 - soft, 'armored');
  assert.equal(strike('vault'), 120 - soft, 'bunker');
  assert.equal(strike('scout'), 0, 'unarmored');
});

test('the room relays the held Seeker, locks it on the target, and launches on the gunner\'s request', () => {
  const room = flyingRoom('ABCDE12345', 'shared', 'crew');
  const time = () => room.tick * STEP * 1000;
  const send = (id: string, message: Parameters<typeof room.handle>[1]) => room.handle(id, message, time());
  for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
    room.join(id);
    send(id, { v, type: 'claim', seat: 'blue/' + role });
  }
  const craft = () => room.snapshot().aircraft[0];
  let seq = 0;
  const target = body('crew', 'east-1');
  const aim = (held: boolean) => send('gunner', { v, type: 'aim', seq: ++seq, generation: craft().generation,
    command: { yaw: 0, pitch: 0 }, ...(held ? { seeker: seekerRay(craft().position, craft().orientation, station, target) } : {}) });
  const step = (count = 1, held = true) => {
    for (let i = 0; i < count; i++) {
      send('pilot', { v, type: 'flight', seq: ++seq, generation: craft().generation, command: neutralFlight(0.5) });
      aim(held);
      room.step(time() + STEP * 1000);
    }
  };

  step();
  assert.deepEqual(craft().seeker?.target, 'east-1');
  assert.equal(craft().seeker?.locked, undefined);
  step(seekerFlight.lockTicks);
  assert.equal(craft().seeker?.locked, true);
  send('pilot', { v, type: 'crew', seq: ++seq, generation: craft().generation, action: 'seeker' });
  assert.equal(room.snapshot().strike?.missiles, undefined, 'only the gunner launches');
  send('gunner', { v, type: 'crew', seq: ++seq, generation: craft().generation, action: 'seeker' });
  assert.equal(room.snapshot().strike?.missiles?.[0].kind, 'seeker');
  assert.equal(craft().crew?.ammo.seeker, weapons.seeker.ammo - 1);

  step(1, false);
  assert.equal(craft().seeker, undefined, 'putting the tube down');
  for (let i = 0; i < 3 * SIM_HZ && room.snapshot().strike?.missiles; i++) step(1, false);
  assert.equal(room.snapshot().strike?.targets[1].health, 0, 'the missile flies on to its target');
  step();
  send('gunner', { v, type: 'idle', seq: ++seq });
  room.step(time() + STEP * 1000);
  assert.equal(craft().seeker, undefined);

  step(seekerFlight.lockTicks + 1);
  const locked = craft().seeker?.target;
  assert.ok(locked && craft().seeker?.locked);
  send('pilot', { v, type: 'crew', seq: ++seq, generation: craft().generation, action: 'drop-lock' });
  assert.equal(craft().seeker?.locked, true, 'only the gunner drops the lock');
  send('gunner', { v, type: 'crew', seq: ++seq, generation: craft().generation, action: 'drop-lock' });
  step();
  assert.notEqual(craft().seeker?.target, locked);
});
