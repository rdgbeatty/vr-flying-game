import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { aircraftDefinitions, type Station } from '../src/shared/aircraft.ts';
import { neutralFlight, SIM_HZ, STEP } from '../src/shared/flight.ts';
import { radians, rotateVector, type Orientation, type Vec3 } from '../src/shared/flight-math.ts';
import { DIRECTION_SCALE, laserWorld, quantizeLaser, readLaserRay, type LaserRay } from '../src/shared/laser.ts';
import { maps } from '../src/shared/maps.ts';
import { rangeTargets } from '../src/shared/missions/range.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { laserFlight, standardReach, weapons } from '../src/shared/weapons.ts';
import { loadCrew, steerToward, StrikeRange } from '../src/server/strike.ts';

const bulwark = aircraftDefinitions.bulwark;
const crewMounts = bulwark.crewMounts;
const station = bulwark.stations.find((entry) => entry.role === 'observer')!;
const level: Orientation = [0, 0, 0, 1];
const terrain = maps.island.terrain;
/** A target's aim point: the server aims 2 m above a ground robot's base. */
const aimPoint = (id: string): Vec3 => {
  const [x, , z] = rangeTargets.find((target) => target.id === id)!.position;
  return [x, terrain.heightAt(x, z) + 2, z];
};

/** A seat-local designator ray from a lens just ahead of the gunner's eye toward a world point. */
function rayAt(position: Vec3, point: Vec3, seat: Station = station): LaserRay {
  const lens: Vec3 = [0.05, -0.2, -0.3];
  const from = [position[0] + seat.eye[0] + lens[0], position[1] + seat.eye[1] + lens[1], position[2] + seat.eye[2] + lens[2]];
  return quantizeLaser(...lens, point[0] - from[0], point[1] - from[1], point[2] - from[2]);
}

const pose = (position: Vec3) => ({ position, velocity: [0, 0, -40] as Vec3, orientation: level, throttle: 0.5, assist: true });

function range(position: Vec3 = [-63, 60, -40]) {
  const strike = new StrikeRange('crew');
  const crew = loadCrew(crewMounts);
  const at = pose(position);
  const designate = (id: string | undefined) =>
    strike.designate('blue', at, station, id === undefined ? undefined : rayAt(position, aimPoint(id)));
  const health = (id: string) => strike.snapshot(null).targets.find((target) => target.id === id)!.health;
  let tick = 0;
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) strike.step(++tick);
  };
  return { strike, crew, at, designate, health, step, tick: () => tick };
}

test('designator rays round-trip seat-local and reject malformed beams', () => {
  const ray = quantizeLaser(0.12, -0.25, -0.31, 0, -0.5, -0.5);
  assert.deepEqual(ray, [12, -25, -31, 0, -707, -707]);
  assert.deepEqual(readLaserRay(ray), ray);
  assert.equal(readLaserRay([0, 0, 0, 0, 0, 0]), null, 'a beam needs a direction');
  assert.equal(readLaserRay([151, 0, 0, 0, 0, -1000]), null, 'the lens stays within arm reach');
  assert.equal(readLaserRay([0, 0, 0, 0, 0, -1000.5]), null);
  assert.equal(readLaserRay([0, 0, 0, 0, -1000]), null);

  // A port-facing station turns the seat's -Z to the aircraft's -X.
  const from: Vec3 = [0, 0, 0], direction: Vec3 = [0, 0, 0];
  laserWorld([10, 20, 30], level, { eye: [-0.72, 0.55, 2.65], heading: Math.PI / 2 }, [0, 0, -100, 0, 0, -DIRECTION_SCALE], from, direction);
  assert.ok(Math.abs(from[0] - (10 - 0.72 - 1)) < 1e-9 && Math.abs(from[2] - (30 + 2.65)) < 1e-9);
  assert.ok(Math.abs(direction[0] + 1) < 1e-9 && Math.abs(direction[2]) < 1e-9);
});

test('aim messages carry a valid designator beam and refuse a malformed one', () => {
  const message = (laser: unknown) => readClientMessage(JSON.stringify({ v, type: 'aim', seq: 1, generation: 0,
    command: { yaw: 0, pitch: 0 }, laser }));
  const accepted = message([5, -20, -30, 0, -600, -800]);
  assert.ok(accepted?.type === 'aim');
  assert.deepEqual(accepted.laser, [5, -20, -30, 0, -600, -800]);
  assert.equal(message([5, -20, -30, 0, 0, 0]), null);
  assert.equal(message('beam'), null);
});

test('the laser is never the selected weapon, so A or X never reaches it', () => {
  assert.equal(aircraftDefinitions.bomber.crewMounts.laser, undefined);
  for (const [definition, order] of [
    [bulwark, ['turret', 'glide']],
    [aircraftDefinitions.helicopter, ['turret']],
    [aircraftDefinitions.fortress, ['turret', 'burst']],
  ] as const) {
    const mounts = definition.crewMounts;
    assert.deepEqual(mounts.order, order);
    assert.equal(mounts.laser?.id, 'laser-missile');
    assert.equal(loadCrew(mounts).ammo.laser, weapons['laser-missile'].ammo);
  }
});

test('the beam stops on the first target or terrain, and a laser missile follows it to a one-hit kill', () => {
  const { strike, crew, at, designate, health, step, tick } = range();
  designate('east-1');
  const spot = strike.designatorSpot('blue')!;
  assert.ok(spot, 'the beam strikes the target');
  const point = aimPoint('east-1');
  assert.ok(Math.hypot(spot[0] - point[0], spot[2] - point[2]) < 6, 'the dot is on the target, not the ground behind it');

  assert.ok(strike.fireLaser('blue', at, crewMounts, crew, tick(), bulwark.laserLaunch));
  assert.equal(crew.ammo.laser, 1);
  assert.equal(strike.snapshot(null).missiles?.length, 1);
  assert.ok(!strike.fireLaser('blue', at, crewMounts, crew, tick() + 60, bulwark.laserLaunch), 'one missile in flight at a time');
  const distance = Math.hypot(point[0] + 63, point[1] - 60, point[2] + 40);
  let impact = 0;
  for (; !impact && tick() < 4 * SIM_HZ;) {
    step();
    designate('east-1');
    if (health('east-1') === 0) impact = tick();
  }
  assert.ok(impact, 'the missile destroys an armored-strength target with one hit');
  assert.ok(impact * STEP < distance / laserFlight.speed + 0.8, `about ${(distance / laserFlight.speed).toFixed(1)} s of flight`);
  assert.equal(health('west-1'), 48, 'the small blast leaves a target 36 m away untouched');
  assert.equal(strike.snapshot(null).missiles, undefined);
});

test('a laser missile goes where the dot goes', () => {
  const { strike, crew, at, designate, health, step } = range();
  designate('east-1');
  assert.ok(strike.fireLaser('blue', at, crewMounts, crew, 0, bulwark.laserLaunch));
  step(8);
  for (let i = 0; i < 4 * SIM_HZ && health('west-1'); i++) {
    designate('west-1');
    step();
  }
  assert.equal(health('west-1'), 0);
  assert.equal(health('east-1'), 48);
});

test('letting go of the designator sends the missile straight on and it is lost', () => {
  const { strike, crew, at, designate, health, step } = range();
  designate('east-1');
  assert.ok(strike.fireLaser('blue', at, crewMounts, crew, 0, bulwark.laserLaunch));
  designate(undefined);
  assert.equal(strike.designatorSpot('blue'), undefined);
  step((standardReach.laser / laserFlight.speed + laserFlight.margin) * SIM_HZ + 1);
  assert.equal(health('east-1'), 48);
  assert.equal(strike.snapshot(null).missiles, undefined, 'the missile expires');
  assert.equal(crew.ammo.laser, 1, 'the round is spent');
});

test('launches need a dot within reach, ammunition and a finished cooldown', () => {
  // Beyond reach: the designator still reads range, but the missile cannot get there.
  const far = range([-63, 60, 600]);
  far.designate('east-1');
  assert.ok(far.strike.designatorSpot('blue'));
  assert.ok(!far.strike.fireLaser('blue', far.at, crewMounts, far.crew, 0, bulwark.laserLaunch));
  assert.equal(far.crew.ammo.laser, 2);

  // Into open sky there is no dot.
  const sky = range();
  sky.strike.designate('blue', sky.at, station, quantizeLaser(0, 0, -0.3, 0, 1, -1));
  assert.equal(sky.strike.designatorSpot('blue'), undefined);
  assert.ok(!sky.strike.fireLaser('blue', sky.at, crewMounts, sky.crew, 0, bulwark.laserLaunch));

  // Nobody holds the designator.
  assert.ok(!sky.strike.fireLaser('blue', sky.at, crewMounts, sky.crew, 0, bulwark.laserLaunch));

  const empty = range();
  empty.crew.ammo.laser = 0;
  empty.designate('east-1');
  assert.ok(!empty.strike.fireLaser('blue', empty.at, crewMounts, empty.crew, 0, bulwark.laserLaunch));

  const cooling = range();
  cooling.designate('east-1');
  assert.ok(cooling.strike.fireLaser('blue', cooling.at, crewMounts, cooling.crew, 0, bulwark.laserLaunch));
  cooling.step(60);
  assert.equal(cooling.health('east-1'), 0);
  cooling.crew.readyAt.laser = 200;
  cooling.designate('west-1');
  assert.ok(!cooling.strike.fireLaser('blue', cooling.at, crewMounts, cooling.crew, 61, bulwark.laserLaunch));
  assert.ok(cooling.strike.fireLaser('blue', cooling.at, crewMounts, cooling.crew, 200, bulwark.laserLaunch));
  assert.equal(cooling.crew.ammo.laser, 0);
});

test('steering turns at most the limit along the great circle', () => {
  const heading: Vec3 = [0, 0, -1];
  steerToward(heading, 1, 0, 0, radians(10));
  assert.ok(Math.abs(Math.atan2(heading[0], -heading[2]) - radians(10)) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...heading) - 1) < 1e-12);
  steerToward(heading, 1, 0, 0, radians(90));
  assert.deepEqual(heading, [1, 0, 0]);
});

for (const [preset, archetype] of [['shared', 'bulwark'], ['rotary', 'helicopter'], ['fortress', 'fortress']] as const) {
  test(`${archetype} relays the gunner's designator and fires from its launcher`, () => {
    const room = flyingRoom('ABCDE12345', preset, 'crew');
    const launcher = aircraftDefinitions[archetype].laserLaunch;
    const time = () => room.tick * STEP * 1000;
    const send = (id: string, message: Parameters<typeof room.handle>[1]) => room.handle(id, message, time());
    for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
      room.join(id);
      send(id, { v, type: 'claim', seat: 'blue/' + role });
    }
    const craft = () => room.snapshot().aircraft[0];
    const step = (count = 1) => {
      for (let i = 0; i < count; i++) room.step(time() + STEP * 1000);
    };
    let seq = 0;
    const pilot = () => send('pilot', { v, type: 'flight', seq: ++seq, generation: craft().generation, command: neutralFlight(0.5) });
    const ground: LaserRay = quantizeLaser(0, -0.2, -0.3, 0, -0.5, -0.87);
    const aim = (laser?: LaserRay) => send('gunner', { v, type: 'aim', seq: ++seq, generation: craft().generation,
      command: { yaw: 0, pitch: 0 }, ...(laser ? { laser } : {}) });

    pilot();
    aim(ground);
    step();
    const held = craft().laser;
    assert.deepEqual(held?.ray, ground);
    assert.ok(held?.spot, 'the beam strikes the ground about 100 m ahead');
    assert.ok(held.spot[1] < craft().position[1] - 40);

    const { position, orientation, generation } = craft();
    send('gunner', { v, type: 'crew', seq: ++seq, generation, action: 'laser' });
    const [missile] = room.snapshot().strike?.missiles ?? [];
    assert.ok(missile);
    assert.equal(missile.kind, 'laser');
    const offset = rotateVector(orientation, ...launcher.position);
    missile.position.forEach((value, axis) => assert.ok(Math.abs(value - position[axis] - offset[axis]) < 1e-6));
    const heading = archetype === 'fortress' ? rotateVector(orientation, -1, 0, 0) : rotateVector(orientation, 0, 0, -1);
    missile.heading.forEach((value, axis) => assert.ok(Math.abs(value - heading[axis]) < 1e-6));
    assert.equal(craft().crew?.ammo.laser, 1);
    send('pilot', { v, type: 'crew', seq: ++seq, generation: craft().generation, action: 'laser' });
    assert.equal(craft().crew?.ammo.laser, 1, 'only the gunner launches');

    aim();
    step();
    assert.equal(craft().laser, undefined, 'letting go switches the beam off');
    aim(ground);
    step();
    assert.ok(craft().laser);
    send('gunner', { v, type: 'idle', seq: ++seq });
    step();
    assert.equal(craft().laser, undefined);
    aim(ground);
    step(Math.ceil(0.4 * SIM_HZ));
    assert.equal(craft().laser, undefined, 'a beam not refreshed within the input timeout goes out');
  });
}
