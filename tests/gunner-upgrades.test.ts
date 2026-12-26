import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seekerRay } from './rooms.ts';
import { GunAim, type GunTarget } from '../src/client/gun-aim.ts';
import { laserCue } from '../src/client/laser-view.ts';
import { deriveSeat } from '../src/client/seat-context.ts';
import { TurretHold } from '../src/client/turret-hold.ts';
import { Room } from '../src/server/room.ts';
import { loadCrew, StrikeRange } from '../src/server/strike.ts';
import { aimPitch, aimYaw, aircraftDefinitions, pitchCommand, yawCommand, type AimMount } from '../src/shared/aircraft.ts';
import { SIM_HZ, STEP } from '../src/shared/flight.ts';
import { orientationFromEuler, radians, rotateVector, type Orientation, type Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { rangeMarkerHeight, rangeTargets } from '../src/shared/missions/range.ts';
import type { Activity } from '../src/shared/missions/catalog.ts';
import { aaRangeMetres } from '../src/shared/missions/theater/damage.ts';
import type { Item, Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v, type AimCommand, type ClientMessage } from '../src/shared/protocol.ts';
import { targetHitVolume } from '../src/shared/target-hit-volume.ts';
import { Terrain } from '../src/shared/terrain/index.ts';
import { aimForFlight, extendedReach, glideReach, gunnerReach, gunRange, leadPoint, shotFlight, standardReach } from '../src/shared/weapons.ts';

// The upgrades a gunner buys ([ADR 64](../docs/adr/64-progression-and-economy.md)).

const quaternion = ([x, y, z, w]: Orientation) => ({ x, y, z, w });
const pose = (position: Vec3, orientation: Orientation) => ({
  position: { x: position[0], y: position[1], z: position[2] }, quaternion: quaternion(orientation),
});

/** How far, in degrees, the rounds pass from `point` when fired with this aim. */
function miss(position: Vec3, orientation: Orientation, velocity: Vec3, mount: AimMount, aim: Readonly<AimCommand>, point: Vec3) {
  const bearing = (mount.heading ?? 0) - aimYaw(mount, aim.yaw), pitch = aimPitch(mount, aim.pitch);
  const world = rotateVector(orientation, -Math.sin(bearing) * Math.cos(pitch), Math.sin(pitch), -Math.cos(bearing) * Math.cos(pitch));
  const flight: Vec3 = [0, 0, 0];
  shotFlight(...world, velocity, flight);
  const pivot = rotateVector(orientation, ...mount.position);
  const to = point.map((value, axis) => value - position[axis] - pivot[axis]);
  const length = Math.hypot(...to);
  return Math.acos(Math.min(1, (to[0] * flight[0] + to[1] * flight[1] + to[2] * flight[2]) / length)) / radians(1);
}

for (const archetype of ['bulwark', 'helicopter', 'fortress', 'bomber'] as const) {
  test(`the ${archetype} turret stays on its point while the pilot evades`, () => {
    const mount: AimMount = aircraftDefinitions[archetype].aimMount;
    const hold = new TurretHold();
    const start: AimCommand = { yaw: 0.1, pitch: -0.2 };
    const speed = 45;
    let position: Vec3 = [0, 150, 0];
    let velocity: Vec3 = [0, 0, -speed];
    let orientation = orientationFromEuler(0, 0, 0);
    hold.steady(pose(position, orientation), velocity, mount, start);
    hold.track(pose(position, orientation), velocity, mount, start, 300);
    // The point the guns' line passes through, 300 m out.
    const point = (() => {
      const bearing = (mount.heading ?? 0) - aimYaw(mount, start.yaw), pitch = aimPitch(mount, start.pitch);
      const flight: Vec3 = [0, 0, 0];
      shotFlight(-Math.sin(bearing) * Math.cos(pitch), Math.sin(pitch), -Math.cos(bearing) * Math.cos(pitch), velocity, flight);
      return flight.map((value, axis) => position[axis] + mount.position[axis] + value * 300) as Vec3;
    })();
    assert.deepEqual({ ...hold.steady(pose(position, orientation), velocity, mount, start) }.yaw.toFixed(9), start.yaw.toFixed(9),
      'an aircraft that has not moved keeps the aim');
    let aim: Readonly<AimCommand> = start;
    let loose = 0;
    for (let frame = 1; frame <= 72 * 2; frame++) {
      // A weave with 20° of bank and 8° of pitch and heading, at 72 frames a second.
      const t = frame / 72;
      orientation = orientationFromEuler(radians(8) * Math.sin(t * 3), radians(8) * Math.sin(t * 2), radians(20) * Math.sin(t * 4));
      velocity = rotateVector(orientation, 0, 0, -speed);
      position = position.map((value, axis) => value + velocity[axis] / 72) as Vec3;
      const drawn = pose(position, orientation);
      aim = { ...hold.steady(drawn, velocity, mount, aim) };
      hold.track(drawn, velocity, mount, aim, 120);
      assert.ok(miss(position, orientation, velocity, mount, aim, point) < 0.05, `on the point at ${t.toFixed(2)} s`);
      loose = Math.max(loose, miss(position, orientation, velocity, mount, start, point));
    }
    assert.ok(loose > 8, `without the stabiliser the same weave throws the guns ${loose.toFixed(0)}° off`);
  });
}

test('the gunner moves a stabilised turret as before, and it holds the new point', () => {
  const mount = aircraftDefinitions.bulwark.aimMount;
  const hold = new TurretHold();
  const level = orientationFromEuler(0, 0, 0);
  const at = pose([0, 100, 0], level);
  const still: Vec3 = [0, 0, 0];
  hold.steady(at, still, mount, { yaw: 0, pitch: 0 });
  hold.track(at, still, mount, { yaw: 0, pitch: 0 }, 300);
  hold.steady(at, still, mount, { yaw: 0, pitch: 0 });
  hold.track(at, still, mount, { yaw: 0.25, pitch: 0.1 }, 200);
  const held = { ...hold.steady(at, still, mount, { yaw: 0.25, pitch: 0.1 }) };
  assert.ok(Math.abs(held.yaw - 0.25) < 1e-9 && Math.abs(held.pitch - 0.1) < 1e-9, 'the new aim stands');
  // A hard turn takes the point outside the turret's travel. It waits at the stop, then picks the point up again.
  const away = { ...hold.steady(pose([0, 100, 0], orientationFromEuler(0, radians(90), 0)), still, mount, held) };
  assert.equal(away.yaw, 1);
  hold.track(pose([0, 100, 0], orientationFromEuler(0, radians(90), 0)), still, mount, away, 50);
  const back = hold.steady(at, still, mount, away);
  assert.ok(Math.abs(back.yaw - 0.25) < 1e-9 && Math.abs(back.pitch - 0.1) < 1e-9);
  hold.release();
  assert.deepEqual({ ...hold.steady(pose([0, 100, 0], orientationFromEuler(0, 1, 0)), still, mount, { yaw: 0.3, pitch: 0 }) }, { yaw: 0.3, pitch: 0 });
});

test('a round aimed at the lead pip hits a crossing target that a round aimed at the target misses', () => {
  const ground = new Terrain({ extent: 1024, seaLevel: 0, elevation: () => 0 });
  const from: Vec3 = [0, 60, 0];
  for (const [target, drift, velocity] of [
    [[-60, 0, -300], [22, 0, 0], [0, 0, -45]], [[40, 0, -260], [-24, 0, 8], [30, 0, -30]], [[-250, 0, -100], [0, 0, -20], [0, 5, -40]],
  ] as [Vec3, Vec3, Vec3][]) {
    const enemy: GunTarget = { volume: targetHitVolume({}, false),
      position: { x: target[0], y: target[1], z: target[2] }, velocity: drift, live: true };
    const center: Vec3 = [target[0], target[1] + 1.8, target[2]];
    const cast = (point: Vec3) => {
      const line = point.map((value, axis) => value - from[axis]);
      const length = Math.hypot(...line);
      const aim = aimForFlight(line[0] / length, line[1] / length, line[2] / length, velocity, [0, 0, 0]);
      return new GunAim().cast(from, aim, velocity, gunRange.observer, ground, [enemy], [0, 0, 0]);
    };
    const pip: Vec3 = [0, 0, 0];
    const range = leadPoint(from, center, drift, velocity, pip);
    assert.ok(Math.abs(range - Math.hypot(pip[0] - from[0], pip[1] - from[1], pip[2] - from[2])) < 1);
    assert.equal(cast(pip), 'target');
    assert.notEqual(cast(center), 'target');
  }
  const pip: Vec3 = [0, 0, 0];
  leadPoint(from, [0, 2, -200], [0, 0, 0], [20, 0, -40], pip);
  assert.deepEqual(pip, [0, 2, -200], 'a parked target needs no lead: the ring already allows for the aircraft\'s own motion');
});

const bulwark = aircraftDefinitions.bulwark;
const level: Orientation = [0, 0, 0, 1];
const profile = (...owned: Item[]): Profile => ({ balance: 0, owned, cleared: { 'bomb-or-rearm': 90 } });
const targetPoint = (index: number): Vec3 => {
  const [x, , z] = rangeTargets[index].position;
  return [x, maps.island.terrain.heightAt(x, z) + 2, z];
};

/** An Arcade Bulwark crew holding still `distance` metres south of a target on the island, with the gunner's items. */
function standoff(distance: number, gunnerOwns: Item[], pilotOwns: Item[] = []) {
  // Crew training is archived (ADR 90), so the room begins it without the briefing's checks.
  const room = new Room('ABCDE12345', { mode: 'arcade', plan: { mission: 'crew', aircraft: ['bulwark'] } });
  room.join('pilot');
  room.join('gunner');
  room.setProfile('pilot', 'p', profile('bulwark', ...pilotOwns));
  room.setProfile('gunner', 'g', profile(...gunnerOwns));
  room.begin();
  for (const [id, seat] of [['pilot', 'blue/pilot'], ['gunner', 'blue/observer']]) {
    if (!room.snapshot().seats.some(({ occupant }) => occupant === id)) assert.equal(room.handle(id, { v, type: 'claim', seat }, 0), undefined);
  }
  const now = () => room.tick * STEP * 1000;
  const craft = (room as unknown as { aircraft: Map<string, { state: { position: Vec3; velocity: Vec3; orientation: Orientation } }> })
    .aircraft.get('blue')!;
  const target = targetPoint(1);
  const position: Vec3 = [target[0], target[1] + 150, target[2] + Math.sqrt(distance ** 2 - 150 ** 2)];
  const hold = () => {
    craft.state.position = [...position];
    craft.state.velocity = [0, 0, 0];
    craft.state.orientation = [...level];
  };
  hold();
  let seq = 0;
  const generation = () => room.snapshot().aircraft[0].generation;
  const send = (id: string, message: ClientMessage) => room.handle(id, message as Parameters<Room['handle']>[1], now());
  const mount = bulwark.aimMount;
  const ray = seekerRay(position, level, bulwark.stations[1], target);
  /** The turret laid on the target's marker, which the sight locks, with the designator held on its body. */
  const aim = (id = 'gunner', laser = false) => {
    const down = target[1] - 2 + rangeMarkerHeight - position[1] - mount.position[1], across = position[2] + mount.position[2] - target[2];
    send(id, { v, type: 'aim', seq: ++seq, generation: generation(), fire: false, ...(laser ? { laser: ray } : {}),
      command: { yaw: yawCommand(mount, 0), pitch: pitchCommand(mount, Math.atan2(down, across)) } });
  };
  const act = (action: 'cycle' | 'laser' | 'launch', id = 'gunner') => send(id, { v, type: 'crew', seq: ++seq, generation: generation(), action });
  const step = () => { hold(); room.step(now()); };
  return { room, aim, act, step, send, next: () => ++seq, state: () => room.snapshot().aircraft[0], strike: () => room.snapshot().strike! };
}

test('Laser range launches from outside AA range, and the missile gets there', () => {
  const distance = 900;
  assert.ok(distance > aaRangeMetres);
  const stock = standoff(distance, ['designator'], ['laser-range']);
  stock.aim('gunner', true);
  stock.step();
  assert.ok(stock.state().laser?.spot, 'the designator reads the range either way');
  stock.act('laser');
  assert.equal(stock.strike().missiles, undefined, 'the pilot\'s upgrade does not serve the gunner');

  const { aim, act, step, strike } = standoff(distance, ['designator', 'laser-range']);
  aim('gunner', true);
  step();
  act('laser');
  assert.equal(strike().missiles?.length, 1);
  for (let i = 0; i < 10 * SIM_HZ && strike().missiles; i++) {
    aim('gunner', true);
    step();
  }
  assert.equal(strike().targets[1].health, 0);
  assert.equal(laserCue({ distance, struck: true, onTarget: true }) === laserCue({ distance, struck: true, onTarget: true }, extendedReach.laser),
    false, 'the dot goes from amber to green');
});

test('the long-range Glide locks and launches from outside AA range, and glides to the target', () => {
  const distance = 850;
  const stock = standoff(distance, ['glide']);
  stock.act('cycle');
  stock.aim();
  stock.step();
  assert.equal(stock.state().crew!.weapon, 'glide');
  assert.equal(stock.state().crew!.designation, null, 'too far to lock');

  const { aim, act, step, state, strike } = standoff(distance, ['glide', 'glide-range']);
  act('cycle');
  aim();
  step();
  assert.equal(state().crew!.designation, rangeTargets[1].id);
  act('launch');
  assert.equal(strike().glides?.length, 1);
  assert.equal(state().crew!.ammo.glide, bulwark.crewMounts.glide!.ammo - 1);

  // An unsteered bomb from 1,400 m, past the standard glide's 1,200 m.
  const fly = (reach = standardReach) => {
    const range = new StrikeRange('crew', 0, undefined, new Terrain({ extent: 4096, seaLevel: 0, elevation: () => 0 }));
    const crew = loadCrew(bulwark.crewMounts);
    crew.weapon = 'glide';
    const target = range.snapshot(null).targets[1];
    const [x, , z] = rangeTargets[1].position;
    const from: Vec3 = [x, 302, z + 1400];
    const aimed = { position: [x, 302, z + 400] as Vec3, velocity: [0, 0, 0] as Vec3, orientation: level, throttle: 0.5, assist: true };
    const mount = { ...bulwark.aimMount, position: [0, 0, 0] as Vec3 };
    range.updateLock('blue', aimed, mount, { yaw: 0, pitch: Math.atan2(-300, 400) }, bulwark.crewMounts, crew, extendedReach);
    assert.equal(crew.designation, target.id);
    range.fireCrew('blue', aimed, mount, { yaw: 0, pitch: Math.atan2(-300, 400) }, bulwark.crewMounts, crew, 0, false, reach);
    const glide = (range as unknown as { glides: Map<string, { pose: { position: Vec3; pitch: number }; expires: number }> }).glides.get('blue')!;
    // Move the launch back along the approach; only the flight's length is under test.
    glide.pose.position.splice(0, 3, ...from);
    glide.pose.pitch = Math.atan2(-300, 1400);
    for (let tick = 1; tick <= 40 * SIM_HZ && range.snapshot(null).glides; tick++) range.step(tick);
    return range.snapshot(null).targets[1].health === 0;
  };
  assert.ok(!fly(), 'the standard bomb is lost short');
  assert.ok(fly(extendedReach));
  assert.ok(!glideReach(300, 1400) && glideReach(300, 1400, extendedReach.glide), 'the sight\'s cue agrees');
  assert.ok(extendedReach.lock > aaRangeMetres && extendedReach.laser > aaRangeMetres);
});

test('gunner upgrades serve the seat their owner sits in, and practice flies without them', () => {
  const all: Item[] = ['stabiliser', 'pipper', 'laser-range', 'glide-range'];
  const { room, send, next } = standoff(400, all);
  const shown = (id: string, owned: Item[], mode: 'arcade' | 'sandbox' = 'arcade') => {
    const { stabiliser, pipper, reach } = deriveSeat({ ...room.snapshot(), mode }, id, profile(...owned)).capabilities;
    return [stabiliser, pipper, reach === extendedReach];
  };
  assert.deepEqual(shown('gunner', all), [true, true, true]);
  assert.deepEqual(shown('gunner', []), [false, false, false]);
  assert.deepEqual(shown('pilot', all), [false, false, false], 'a pilot who owns them has no turret');
  assert.deepEqual(shown('gunner', [], 'sandbox'), [false, false, false]);
  assert.equal(gunnerReach(true, false).glide, standardReach.glide);
  assert.equal(gunnerReach(false, true).laser, standardReach.laser);

  // The new gunner after a seat swap brings their own.
  send('gunner', { v, type: 'request-seat-swap', seq: next(), from: 'blue/observer', seat: 'blue/pilot', peer: 'pilot' });
  send('pilot', { v, type: 'accept-seat-swap', seq: next(), request: room.snapshot().seatSwap!.id });
  assert.deepEqual(shown('gunner', all), [false, false, false]);
  assert.deepEqual(shown('pilot', all), [true, true, true]);
});
