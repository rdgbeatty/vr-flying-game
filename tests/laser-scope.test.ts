import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Quaternion, Vector3 } from '@iwsdk/core';
import { flyingRoom } from './rooms.ts';
import { laserScopePlace } from '../src/client/cockpit-layout.ts';
import { flownForGunner, pilotPresent } from '../src/client/seat-context.ts';
import { ScopeAim, scopeRim, steerRate } from '../src/client/scope-aim.ts';
import { launchState, ScopeZoom, zoomStops } from '../src/client/scope-launch.ts';
import { Haul } from '../src/client/haul.ts';
import { roofHaul as haulLength } from '../src/client/laser-scope.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { POSITION_RANGE, POSITION_SCALE } from '../src/shared/crew-pose.ts';
import { neutralFlight, SIM_HZ, STEP } from '../src/shared/flight.ts';
import { orientationFromEuler, radians, type Orientation, type Vec3 } from '../src/shared/flight-math.ts';
import { quantizeLaser } from '../src/shared/laser.ts';
import { maps } from '../src/shared/maps.ts';
import { standardReach } from '../src/shared/weapons.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';

// The Bulwark nose's laser scope ([ADR 85](../docs/adr/85-gunner-stations.md)).

const frame = 1 / 72;
const still = { yaw: 0, pitch: 0 };
const view = radians(5);
const place = laserScopePlace('bulwark', 'observer', false)!, beamLens = place.lens!;
const angle = (a: Vector3, b: Vector3) => a.angleTo(b) / radians(1);
const attitude = (pitch: number, yaw: number, roll: number) => new Quaternion(...orientationFromEuler(pitch, yaw, roll));

/** Runs the haul until it settles, and returns what it reported. */
function settle(haul: Haul, seconds = 1) {
  const changes: string[] = [];
  for (let t = 0; t < seconds; t += frame) {
    const change = haul.update(frame);
    if (change) changes.push(change);
  }
  return changes;
}

/** Moves a hand on the handle from one height to another over half a second. */
function drag(haul: Haul, from: number, to: number) {
  const changes: string[] = [];
  haul.grab(from);
  for (let i = 1; i <= 36; i++) {
    haul.pull(from + (to - from) * i / 36);
    const change = haul.update(frame);
    if (change) changes.push(change);
  }
  return changes;
}

test('a full haul locks the scope down, and a push folds it away', () => {
  const haul = new Haul(haulLength);
  const down = [...drag(haul, 0.27, 0.27 - haulLength), ...settle(haul)];
  assert.deepEqual(down, ['out'], 'it locks once');
  assert.deepEqual([haul.open, haul.travel, haul.hauling], [true, 1, false]);
  const up = [...drag(haul, -0.25, -0.25 + haulLength), ...settle(haul)];
  assert.deepEqual(up, ['away']);
  assert.deepEqual([haul.open, haul.travel], [false, 0]);
});

test('letting go past halfway finishes the haul, and short of it the scope goes back', () => {
  const short = new Haul(haulLength);
  drag(short, 0.27, 0.27 - haulLength * 0.3);
  short.release();
  assert.deepEqual(settle(short), ['away']);
  assert.equal(short.open, false);
  const past = new Haul(haulLength);
  drag(past, 0.27, 0.27 - haulLength * 0.7);
  past.release();
  assert.deepEqual(settle(past), ['out']);
});

test('a hand brushing the handle does not cut the beam', () => {
  const haul = new Haul(haulLength);
  haul.send(true);
  settle(haul);
  drag(haul, -0.25, -0.25 + haulLength * 0.08);
  assert.ok(haul.open, 'the beam stays on through a small push');
  haul.release();
  assert.deepEqual(settle(haul), []);
  assert.ok(haul.open && haul.travel === 1);
});

test('each gunner\'s scope changes sides with the stick, and has a lens the ray can carry', () => {
  assert.deepEqual([place.side, laserScopePlace('bulwark', 'observer', true)!.side], [1, -1]);
  assert.equal(laserScopePlace('bulwark', 'pilot', false), undefined);
  assert.equal(laserScopePlace('bomber', 'observer', false), undefined, 'the Lantern has none');
  assert.equal(laserScopePlace('fortress', 'observer', false)!.lens, undefined, 'the Portside\'s beam leaves its camera ball');
  for (const archetype of ['bulwark', 'helicopter'] as const) {
    const { eye } = aircraftDefinitions[archetype].stations[1], { lens } = laserScopePlace(archetype, 'observer', false)!;
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(Math.abs(lens![axis] - eye[axis]) <= POSITION_RANGE / POSITION_SCALE + 1e-9, `the wire format reaches the ${archetype}'s lens`);
    }
  }
});

/** Holds a spot from a moving aircraft for `seconds`; `fly` gives its position and attitude at a time. */
function hold(spot: Vector3, seconds: number, fly: (t: number) => { at: Vector3; facing: Quaternion },
  each: (aim: ScopeAim, wanted: Vector3, t: number) => void) {
  const aim = new ScopeAim();
  const lens = new Vector3(), wanted = new Vector3();
  const place = (t: number) => {
    const { at, facing } = fly(t);
    lens.set(0, -0.7, -2.4).applyQuaternion(facing).add(at);
    return facing;
  };
  place(0);
  aim.begin(wanted.subVectors(spot, lens));
  for (let t = 0; t <= seconds; t += frame) {
    const facing = place(t);
    aim.update(frame, lens, facing, still, view);
    aim.track(lens, lens.distanceTo(spot), true);
    each(aim, wanted.subVectors(spot, lens).normalize(), t);
  }
  return aim;
}

test('the beam stays on its spot while the pilot weaves', () => {
  const spot = new Vector3(30, 2, -420);
  let worst = 0;
  hold(spot, 5, (t) => ({ at: new Vector3(20 * Math.sin(t), 90 + 8 * Math.sin(1.7 * t), -45 * t),
    facing: attitude(0.12 * Math.sin(1.7 * t), 0.3 * Math.sin(t), 0.55 * Math.sin(1.3 * t)) }),
  (aim, wanted) => { if (!aim.limited) worst = Math.max(worst, angle(aim.direction, wanted)); });
  assert.ok(worst < 0.001, `${worst.toFixed(4)}° off`);
});

test('the beam waits at the rim instead of pointing through the aircraft, then takes its spot up again', () => {
  const spot = new Vector3(260, 2, -200);
  let waited = 0, highest = -Infinity, end = Infinity;
  const inverse = new Quaternion(), local = new Vector3();
  // Banks away from the spot for three seconds, which puts it above the rim, and back again.
  hold(spot, 6, (t) => ({ at: new Vector3(0, 90, -30 * t),
    facing: attitude(0, 0, -0.9 * Math.max(0, Math.sin(Math.PI * Math.min(1, t / 4)))) }), (aim, wanted, t) => {
    inverse.copy(attitude(0, 0, -0.9 * Math.max(0, Math.sin(Math.PI * Math.min(1, t / 4))))).invert();
    highest = Math.max(highest, Math.asin(Math.min(1, local.copy(aim.direction).applyQuaternion(inverse).y)));
    if (aim.limited) waited++;
    end = angle(aim.direction, wanted);
  });
  assert.ok(waited > 20, 'it reached the rim');
  assert.ok(highest <= scopeRim + 1e-6, `never above the rim: ${(highest / radians(1)).toFixed(2)}°`);
  assert.ok(end < 0.001, 'back on its spot once the pilot rolls level');
});

test('a push steers in the picture\'s own directions, finely at first', () => {
  const aim = new ScopeAim();
  const lens = new Vector3(0, 100, 0);
  aim.begin(new Vector3(0, -0.2, -1));
  const before = aim.direction.clone();
  for (let i = 0; i < 36; i++) {
    aim.update(frame, lens, new Quaternion(), { yaw: 0.4, pitch: 0 }, view);
    aim.track(lens, 400, true);
  }
  assert.ok(aim.direction.x > before.x && Math.abs(aim.direction.y - before.y) < 1e-3, 'right is right');
  const across = aim.direction.clone();
  for (let i = 0; i < 36; i++) {
    aim.update(frame, lens, new Quaternion(), { yaw: 0, pitch: -0.4 }, view);
    aim.track(lens, 400, true);
  }
  assert.ok(aim.direction.y < across.y, 'and down is down');
  assert.ok(steerRate(0.2, view) < radians(0.8), 'a light push creeps');
  assert.ok(steerRate(1, view) > radians(25), 'a full push sweeps');
  assert.equal(steerRate(-0.5, view), -steerRate(0.5, view));
  for (const push of [0.2, 0.6, 1]) assert.equal(steerRate(push, view, 0.5), steerRate(push, view), 'zooming out steers as before');
  assert.ok(steerRate(1, view / 4, 4) < steerRate(1, view) / 3, 'a full push is slower up close');
});

test('the picture stays level and turns smoothly as a spot passes below', () => {
  const spot = new Vector3(4, 0, -200);
  const last = new Vector3();
  let fastest = 0, started = false;
  const aim = hold(spot, 9, (t) => ({ at: new Vector3(0, 60, -45 * t), facing: new Quaternion() }), (current, _wanted, t) => {
    assert.ok(Math.abs(current.up.dot(current.direction)) < 1e-6 && Math.abs(current.up.length() - 1) < 1e-6);
    if (t < 1) assert.ok(current.up.y > 0.9 && Math.abs(current.up.x) < 0.02, 'level ahead');
    if (started) fastest = Math.max(fastest, last.angleTo(current.up) / frame);
    started = true;
    last.copy(current.up);
  });
  assert.ok(fastest < 4, `the picture turned at ${fastest.toFixed(1)} rad/s at most`);
  assert.ok(aim.direction.z > 0 && aim.up.y > 0.9, 'level again behind');
});

test('the zoom starts at the usual picture and stops at each end', () => {
  const zoom = new ScopeZoom();
  assert.equal(zoom.times, 1);
  assert.deepEqual([zoom.turn(1), zoom.times, zoom.turn(1), zoom.times, zoom.turn(1), zoom.times], [true, 2, true, 4, false, 4]);
  zoom.reset();
  assert.deepEqual([zoom.turn(-1), zoom.times, zoom.turn(-1)], [true, 0.5, false]);
  const seen = new Set<number>();
  for (const _ of zoomStops) { seen.add(zoom.times); zoom.cycle(); }
  assert.equal(seen.size, zoomStops.length, 'one key passes every stop');
  assert.equal(zoom.times, 0.5);
});

test('the scope says a launch will go exactly when the room launches one', () => {
  const { bulwark } = aircraftDefinitions;
  const terrain = maps.island.terrain;
  const reach = standardReach.laser;
  const cases = [
    { name: 'ready', pilot: true, distance: 300, rounds: 2 },
    { name: 'ready', pilot: false, distance: 300, rounds: 2 },
    { name: 'no-pilot', pilot: false, distance: 300, rounds: 2, grounded: true },
    { name: 'far', pilot: true, distance: 900, rounds: 2 },
    { name: 'sky', pilot: true, distance: 0, rounds: 2 },
    { name: 'empty', pilot: true, distance: 300, rounds: 0 },
    { name: 'guiding', pilot: true, distance: 300, rounds: 2, again: 8 },
  ];
  for (const { name, pilot, distance, rounds, again, grounded } of cases) {
    const room = flyingRoom('ABCDE12345', 'shared', 'crew');
    const time = () => room.tick * STEP * 1000;
    const send = (id: string, message: Parameters<typeof room.handle>[1]) => room.handle(id, message, time());
    for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
      if (id === 'pilot' && !pilot) continue;
      room.join(id);
      send(id, { v, type: 'claim', seat: 'blue/' + role });
    }
    const craft = () => room.snapshot().aircraft[0];
    const inside = (room as unknown as { aircraft: Map<string, { crew: { ammo: { laser: number } }; state: { aero: { onRunway: boolean } } }> }).aircraft.get('blue')!;
    inside.crew.ammo.laser = rounds;
    let seq = 0;
    const { eye } = bulwark.stations[1];
    const aim = () => {
      const { position, orientation, generation } = craft();
      if (pilot) send('pilot', { v, type: 'flight', seq: ++seq, generation, command: neutralFlight(0.5) });
      const lens = new Vector3(...beamLens).applyQuaternion(new Quaternion(...orientation)).add(new Vector3(...position));
      // Down to the ground `distance` away, or up at the sky.
      const drop = lens.y - terrain.heightAt(lens.x, lens.z - distance);
      const direction = (distance ? new Vector3(0, -drop, -Math.sqrt(distance ** 2 - drop ** 2)) : new Vector3(0, 0.08, -1))
        .applyQuaternion(new Quaternion(...orientation).invert());
      send('gunner', { v, type: 'aim', seq: ++seq, generation, command: { yaw: 0, pitch: 0 },
        laser: quantizeLaser(beamLens[0] - eye[0], beamLens[1] - eye[1], beamLens[2] - eye[2], direction.x, direction.y, direction.z) });
      room.step(time() + STEP * 1000);
    };
    const pull = () => {
      const { crew, laser, position, orientation, generation } = craft();
      const missiles = room.snapshot().strike!.missiles ?? [];
      const lens = new Vector3(...beamLens).applyQuaternion(new Quaternion(...orientation)).add(new Vector3(...position));
      const state = launchState({ pilot: flownForGunner(pilotPresent(room.snapshot(), craft()), craft()), rounds: crew!.ammo.laser, guiding: missiles.length > 0,
        cooling: crew!.readyAt.laser > room.tick }, Boolean(laser?.spot), laser?.spot ? lens.distanceTo(new Vector3(...laser.spot)) : 0, reach);
      send('gunner', { v, type: 'crew', seq: ++seq, generation, action: 'laser' });
      return { state, launched: craft().crew!.ammo.laser < crew!.ammo.laser };
    };
    for (let i = 0; i < 3; i++) aim();
    if (grounded) inside.state.aero.onRunway = true;
    let result = pull();
    if (again) {
      for (let i = 0; i < again; i++) aim();
      result = pull();
    }
    assert.deepEqual(result, { state: name, launched: name === 'ready' }, name);
  }
});

test('in a hard roll the room keeps the dot on the spot, and the guns fire meanwhile', () => {
  const room = flyingRoom('ABCDE12345', 'shared', 'crew');
  const time = () => room.tick * STEP * 1000;
  const send = (id: string, message: Parameters<typeof room.handle>[1]) => room.handle(id, message, time());
  for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
    room.join(id);
    send(id, { v, type: 'claim', seat: 'blue/' + role });
  }
  const craft = () => room.snapshot().aircraft[0];
  const { eye } = aircraftDefinitions.bulwark.stations[1];
  const lens = new Vector3(), direction = new Vector3(), at = new Vector3(), facing = new Quaternion();
  const first = craft();
  const spot = new Vector3(first.position[0] + 40, 0, first.position[2] - 330);
  spot.y = maps.island.terrain.heightAt(spot.x, spot.z);
  /** What the gunner sees: snapshots a few ticks old, as playback shows them. */
  const shown: { tick: number; position: Vec3; orientation: Orientation }[] = [];
  const lag = 6;
  let seq = 0, seen = 0, worst = 0, steepest = 0;
  const loaded = first.crew!.ammo.turret;
  for (let tick = 0; tick < 3 * SIM_HZ; tick++) {
    const { position, orientation, generation } = craft();
    shown.push({ tick: room.tick, position: [...position], orientation: [...orientation] });
    if (tick % 2 === 0) send('pilot', { v, type: 'flight', seq: ++seq, generation,
      command: { ...neutralFlight(0.6), roll: Math.sin(tick * STEP * 3.4) >= 0 ? 1 : -1 } });
    const pose = shown[shown.length - 1 - lag];
    if (pose && tick % 2 === 0) {
      at.set(...pose.position);
      facing.set(...pose.orientation);
      lens.set(...beamLens).applyQuaternion(facing).add(at);
      direction.subVectors(spot, lens).applyQuaternion(facing.invert());
      send('gunner', { v, type: 'aim', seq: ++seq, generation, command: { yaw: 0, pitch: 0 }, fire: tick > 10, view: pose.tick,
        laser: quantizeLaser(beamLens[0] - eye[0], beamLens[1] - eye[1], beamLens[2] - eye[2], direction.x, direction.y, direction.z) });
    }
    room.step(time() + STEP * 1000);
    steepest = Math.max(steepest, Math.abs(Math.atan2(2 * (orientation[0] * orientation[1] + orientation[2] * orientation[3]),
      1 - 2 * (orientation[0] ** 2 + orientation[2] ** 2))));
    const dot = craft().laser?.spot;
    if (!dot || tick < 12) continue;
    seen++;
    // Off the line of sight, which a grazing beam does not exaggerate.
    lens.set(...craft().position);
    worst = Math.max(worst, new Vector3(...dot).sub(lens).angleTo(direction.subVectors(spot, lens)) * lens.distanceTo(spot));
  }
  assert.ok(steepest > radians(20), `the pilot banks ${(steepest / radians(1)).toFixed(0)}°`);
  assert.ok(seen > 2.5 * SIM_HZ, 'the pilot sees the dot throughout');
  assert.ok(craft().crew!.ammo.turret < loaded, 'the turret fires while the beam is on');
  if (process.env.SCOPE_LOG) console.log(`dot off by ${worst.toFixed(2)} m at worst, banked ${(steepest / radians(1)).toFixed(0)}°`);
  assert.ok(worst < 4, `the dot wandered ${worst.toFixed(1)} m, half the missile's blast`);
});
