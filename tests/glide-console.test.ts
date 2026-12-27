import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Quaternion, Vector3, type Mesh, type MeshBasicMaterial, type Object3D } from '@iwsdk/core';
import { training } from './rooms.ts';
import { glideConsolePlace, laserScopePlace, noseGrip } from '../src/client/cockpit-layout.ts';
import { lampOff, lampReady, lampWaiting } from '../src/client/hand-tool.ts';
import { glideState } from '../src/client/scope-launch.ts';
import { flownForGunner, pilotPresent } from '../src/client/seat-context.ts';
import { stickPush, stickSteering, stickTilt } from '../src/client/stick-tilt.ts';
import { noseBall } from '../src/scene-assets/bulwark-shape.ts';
import { glideFrame, glideShelf, glideStrip } from '../src/scene-assets/glide-console.scene-asset.ts';
import { aircraftDefinitions, wrapAngle } from '../src/shared/aircraft.ts';
import { clamp } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type AimCommand } from '../src/shared/protocol.ts';
import { rangeTargets } from '../src/shared/missions/range.ts';

// The Bulwark nose's glide bomb console ([ADR 85](../docs/adr/85-gunner-stations.md)): its lever selects the bomb, the
// trigger on its stick launches at the turret's lock, and the stick then steers the bomb.

const frame = 1 / 72;
// The console's class needs a canvas for its letters.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { GlideConsole, armThrow } = await import('../src/client/glide-console.ts');
const { glideConsole } = await import('../src/scene-assets/glide-console.scene-asset.ts');

const still: AimCommand = { yaw: 0, pitch: 0 };

/** The console in a seat, with its lever at SAFE unless the room already has the bomb selected. */
function fitted(mirror = false, chosen = false) {
  const cockpit = new Group(), place = glideConsolePlace('bulwark', 'observer', mirror)!;
  const station = new GlideConsole(glideConsole.clone(), new Group());
  const move = (count = 1, steering = still, riding = true) => {
    const changes: string[] = [];
    for (let i = 0; i < count; i++) {
      const change = station.move(frame, cockpit, place, chosen, steering, riding);
      if (change) changes.push(change);
    }
    cockpit.updateMatrixWorld(true);
    return changes;
  };
  move();
  return { cockpit, place, station, move };
}
const named = (root: Object3D, name: string) => root.getObjectByName(name) as Mesh<any, MeshBasicMaterial>;
/** A point on the shelf, from the stick's pivot, in the seat's frame. */
const onShelf = (cockpit: Object3D, x: number, z: number) => cockpit.getObjectByName('Glide shelf')!.localToWorld(new Vector3(x, 0, z));

test('the console stands inside the nose, out of the view ahead and clear of the yoke, either way round', () => {
  const eye = new Vector3(...aircraftDefinitions.bulwark.stations[1].eye), ball = new Vector3(...noseBall.center).sub(eye);
  for (const mirror of [false, true]) {
    const { cockpit, station, move } = fitted(mirror);
    const label = mirror ? 'Stick on left' : 'Stick on right', side = mirror ? 'left' : 'right';
    const screen = cockpit.getObjectByName('Glide screen unit')!;
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) =>
      screen.localToWorld(new Vector3(x * glideFrame, y < 0 ? -glideFrame : glideStrip.up + glideStrip.high / 2, 0)));
    const shelf = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => onShelf(cockpit, x * glideShelf[0] / 2, z * glideShelf[1] / 2));
    for (const corner of [...corners, ...shelf]) {
      assert.ok(corner.distanceTo(ball) < noseBall.radius - 0.03, `${label}: ${corner.toArray().map((n) => n.toFixed(2))} is outside`);
      const elevation = Math.atan2(corner.y, Math.hypot(corner.x, corner.z)) * 180 / Math.PI;
      assert.ok(elevation < -12, `${label}: ${elevation.toFixed(1)} degrees is in the view ahead`);
    }
    assert.ok(new Vector3(0, 0, 1).transformDirection(screen.matrixWorld).angleTo(screen.position.clone().negate()) < 1e-3, 'the screen faces the eye');
    for (const reach of [-0.065, 0, 0.065]) {
      const yoke = noseGrip(side, reach, new Vector3());
      // A hand takes the yoke within 13.5 cm and a fitting within 10 cm, and the nearer one wins.
      assert.ok(station.grip.distanceTo(yoke) > 0.19, `${label}: stick ${station.grip.distanceTo(yoke).toFixed(3)} m from the yoke`);
      assert.ok(station.handle.distanceTo(yoke) > 0.235, `${label}: lever`);
      for (const corner of corners) assert.ok(corner.distanceTo(yoke) > 0.10, `${label}: the screen's frame leaves room for the hand on the yoke`);
    }
    assert.ok(station.grip.distanceTo(station.handle) > 0.11, 'the stick and the lever are a hand apart');
    station.haul.send(true);
    move(60);
    assert.ok(station.grip.distanceTo(station.handle) > 0.11, 'thrown, too');
    const scope = laserScopePlace('bulwark', 'observer', mirror)!;
    assert.ok(Math.sign(scope.x) !== Math.sign(station.grip.x), 'the scope hangs on the other side');
  }
});

test('Stick on left is the mirror image, with its words still readable', () => {
  const right = fitted(), left = fitted(true);
  for (const point of ['grip', 'handle', 'rideSwitch'] as const) {
    const { x, y, z } = right.station[point];
    assert.ok(left.station[point].distanceTo(new Vector3(-x, y, z)) < 1e-6, point);
  }
  for (const { cockpit } of [right, left]) {
    cockpit.traverse((node) => assert.ok(node.matrixWorld.determinant() > 0, `${node.name} is not mirrored`));
  }
});

test('a hand that throws the lever arms the bomb under it, the way back makes it safe, and a nudge does neither', () => {
  const { cockpit, station, move } = fitted();
  const way = new Vector3(0, 0, 1).transformDirection(cockpit.getObjectByName('Glide shelf')!.matrixWorld);
  const throwLever = (distance: number) => {
    const from = station.handle.clone(), changes: string[] = [];
    let furthest = 0;
    station.haul.grab(station.along(from));
    for (let i = 1; i <= 36; i++) {
      const hand = from.clone().addScaledVector(way, distance * i / 36);
      station.haul.pull(station.along(hand));
      changes.push(...move());
      if (station.haul.hauling) furthest = Math.max(furthest, station.handle.distanceTo(hand));
    }
    station.haul.release();
    changes.push(...move(40));
    return { changes, furthest };
  };
  assert.ok(way.z > 0.6, 'toward the gunner');
  assert.deepEqual(throwLever(0.03).changes, ['away'], 'a nudge falls back to SAFE');
  assert.equal(station.haul.open, false);
  const out = throwLever(armThrow);
  assert.deepEqual(out.changes, ['out']);
  assert.ok(station.haul.open);
  assert.ok(out.furthest < 0.05, `the handle stays with the glove: ${out.furthest.toFixed(3)} m`);
  assert.deepEqual(throwLever(-armThrow).changes, ['away']);
  assert.equal(station.haul.open, false);
});

test('the lever starts where the room says, for a gunner who takes over with the bomb selected', () => {
  assert.equal(fitted(false, true).station.haul.open, true);
  const { station, move } = fitted();
  assert.equal(station.haul.open, false);
  station.haul.send(true);
  move(60);
  station.leave();
  move();
  assert.equal(station.haul.open, false, 'a new aircraft starts with the guns');
});

test('the drawn stick leans in the seat the way the bomb is steered', () => {
  for (const mirror of [false, true]) {
    const { station, move } = fitted(mirror);
    const rest = station.grip.clone();
    const lean = (yaw: number, pitch: number) => {
      move(1, { yaw, pitch });
      return station.grip.clone().sub(rest);
    };
    assert.ok(lean(1, 0).x > 0.03 && lean(-1, 0).x < -0.03, 'to the side');
    assert.ok(lean(0, -1).z < -0.03 && lean(0, 1).z > 0.03, 'forward to dive and back to climb');
    assert.ok(lean(0, 0).length() < 1e-6);
  }
});

test('the lamps count the bombs, and amber is the one flying or the next one while it waits', () => {
  const { cockpit, station } = fitted();
  const lamps = () => [1, 2, 3].map((i) => named(cockpit, `Glide lamp ${i}`).material.color.getHex());
  const show = (rounds: number, guiding: boolean, cooling: boolean) => station.show(frame, { pilot: true, rounds, guiding, cooling }, false);
  show(3, false, false);
  assert.deepEqual(lamps(), [lampReady, lampReady, lampReady]);
  show(2, true, true);
  assert.deepEqual(lamps(), [lampReady, lampReady, lampWaiting]);
  show(2, false, true);
  assert.deepEqual(lamps(), [lampReady, lampWaiting, lampOff]);
  show(0, false, false);
  assert.deepEqual(lamps(), [lampOff, lampOff, lampOff]);
});

const xAxis = new Vector3(1, 0, 0);
const yAxis = new Vector3(0, 1, 0);
const zAxis = new Vector3(0, 0, -1);
/** A stick that started at `neutral` and has since turned by `angle` about its own `axis`. */
const turned = (neutral: Quaternion, axis: Vector3, angle: number) =>
  neutral.clone().multiply(new Quaternion().setFromAxisAngle(axis, angle));

const unmoved = new Vector3();

test('the stick steers by the turn of the wrist from launch, in the hand\'s own frame, with a dead zone and full deflection', () => {
  // However the hand held it at launch: here pointing down, left and rolled.
  const neutral = new Quaternion().setFromAxisAngle(new Vector3(0.3, 0.8, -0.5).normalize(), 1.1);
  const out: AimCommand = { yaw: 0, pitch: 0 };
  assert.deepEqual(stickSteering(neutral, neutral, unmoved, 1, out), { yaw: 0, pitch: 0 });
  assert.deepEqual(stickSteering(neutral, turned(neutral, xAxis, 0.03), unmoved, 1, out), { yaw: 0, pitch: 0 }, 'a steady hand flies straight');
  stickSteering(neutral, turned(neutral, xAxis, -0.25), unmoved, 1, out);
  assert.ok(out.pitch < -0.4 && out.pitch > -0.7 && Math.abs(out.yaw) < 1e-9, 'tipping it down dives');
  assert.equal(stickSteering(neutral, turned(neutral, xAxis, stickTilt + 0.2), unmoved, 1, out).pitch, 1, 'tipping it up past full climbs');
  assert.ok(stickSteering(neutral, turned(neutral, zAxis, 0.3), unmoved, 1, out).yaw > 0.4, 'leaning it right turns right');
  assert.ok(stickSteering(neutral, turned(neutral, yAxis, -0.3), unmoved, 1, out).yaw > 0.4, 'pointing it right turns right');
  assert.ok(stickSteering(neutral, turned(neutral, yAxis, 0.3), unmoved, 1, out).yaw < -0.4, 'pointing it left turns left');
  assert.ok(stickSteering(neutral, turned(neutral, xAxis, -0.15), unmoved, 2, out).pitch <
    stickSteering(neutral, turned(neutral, xAxis, -0.15), unmoved, 1, { yaw: 0, pitch: 0 }).pitch, 'sensitivity scales it');
});

test('it steers by where the hand moves too, and the two add up as they do on a real stick', () => {
  const neutral = new Quaternion().setFromAxisAngle(new Vector3(0.3, 0.8, -0.5).normalize(), 1.1);
  const steer = (x: number, y: number, z: number, rotation = neutral) => stickSteering(neutral, rotation, new Vector3(x, y, z), 1, { yaw: 0, pitch: 0 });
  assert.deepEqual(steer(0.008, 0.05, -0.008), { yaw: 0, pitch: 0 }, 'a hand that drifts a little flies straight');
  assert.ok(steer(0, 0, -0.05).pitch < -0.4 && steer(0, 0, 0.05).pitch > 0.4, 'pushed forward it dives, pulled back it climbs');
  assert.ok(steer(0.05, 0, 0).yaw > 0.4 && steer(-0.05, 0, 0).yaw < -0.4);
  assert.equal(steer(0, 0, stickPush).pitch, 1);
  const both = steer(0, 0, -0.03, turned(neutral, xAxis, -0.15)).pitch;
  assert.ok(both < steer(0, 0, -0.03).pitch && both < steer(0, 0, 0, turned(neutral, xAxis, -0.15)).pitch);
});

test('aim messages say the bomb is armed only as true, and never with a pointed tool', () => {
  const message = (tools: object) => readClientMessage(JSON.stringify({ v, type: 'aim', seq: 1, generation: 0,
    command: { yaw: 0, pitch: 0 }, ...tools }));
  const accepted = message({ stick: true });
  assert.ok(accepted?.type === 'aim' && accepted.stick === true);
  assert.equal(message({ stick: false }), null);
  assert.equal(message({ stick: true, seeker: [5, -20, -30, 0, -600, -800] }), null);
  assert.equal(message({ stick: true, laser: [5, -20, -30, 0, -600, -800] }), null);
});

test('arming selects the glide bomb and SAFE returns to the turret; desktop G is untouched', () => {
  const { state, strike, gunner, aim, step } = training();
  aim(1, false, 0, { stick: true });
  step(3);
  assert.equal(state().crew?.weapon, 'glide');
  assert.equal(state().crew?.designation, 'east-1', 'the yoke\'s aim locks for the bomb');
  aim(1, true, 0, { stick: true });
  step();
  assert.ok(!strike().events.some((event) => event.kind === 'gun' && event.station === 'observer'), 'the guns are quiet');
  aim(1);
  step();
  assert.equal(state().crew?.weapon, 'turret');
  assert.equal(state().crew?.designation, null);
  // A desktop gunner never says it, so G's choice holds.
  gunner('cycle');
  aim(1);
  step(3);
  assert.equal(state().crew?.weapon, 'glide');
  assert.equal(state().crew?.designation, 'east-1');
});

test('the stick launches at the lock, and flies the bomb onto the target', () => {
  const { state, strike, send, gunner, aim, step, next } = training();
  aim(1, false, 0, { stick: true });
  step(3);
  gunner('launch');
  const launched = strike().glides?.[0];
  assert.ok(launched, 'the stick\'s trigger launches');
  assert.equal(state().crew?.ammo.glide, 2);
  // Letting go of the stick sends no steering, so the bomb flies straight on.
  for (let i = 0; i < 5; i++) {
    send('gunner', { v, type: 'aim', seq: next(), generation: state().generation, glide: launched.id, command: { yaw: 0, pitch: 0 } });
    step();
  }
  assert.equal(strike().glides?.[0].yaw, launched.yaw);
  // The gunner leans the stick toward the target, from wherever the hand held it at launch, half by moving it.
  const neutral = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
  const command: AimCommand = { yaw: 0, pitch: 0 }, moved = new Vector3();
  const [x, , z] = rangeTargets[1].position;
  for (let i = 0; i < 400 && strike().glides; i++) {
    const glide = strike().glides![0];
    const dx = x - glide.position[0], dz = z - glide.position[2];
    const yaw = clamp(wrapAngle(Math.atan2(dx, -dz) - glide.yaw) * 6);
    const pitch = clamp((Math.atan2(1 - glide.position[1], Math.hypot(dx, dz)) - glide.pitch) * 6);
    const stick = turned(turned(neutral, xAxis, pitch * stickTilt / 2), yAxis, -yaw * stickTilt / 2);
    stickSteering(neutral, stick, moved.set(yaw * stickPush / 2, 0, pitch * stickPush / 2), 1, command);
    send('gunner', { v, type: 'aim', seq: next(), generation: state().generation, glide: glide.id, command: { ...command } });
    step();
  }
  assert.equal(strike().targets[1].health, 0, 'the steered bomb hits east-1');
});

test('the console says a bomb will go exactly when the room launches one', () => {
  const cases = [
    { name: 'ready', armed: true, rounds: 3 },
    { name: 'searching', armed: true, rounds: 3, away: true },
    { name: 'empty', armed: true, rounds: 0 },
    { name: 'flying', armed: true, rounds: 3, again: true },
    { name: 'cooling', armed: true, rounds: 3, waiting: true },
    { name: 'no-pilot', armed: true, rounds: 3, grounded: true },
  ];
  for (const { name, armed, rounds, away, again, waiting, grounded } of cases) {
    const { room, gunner, aim, step, state, strike } = training(grounded);
    const inside = (room as unknown as { aircraft: Map<string, { crew: { ammo: { glide: number }; readyAt: { glide: number } };
      state: { aero: { onRunway: boolean } } }> }).aircraft.get('blue')!;
    inside.crew.ammo.glide = rounds;
    if (waiting) inside.crew.readyAt.glide = room.tick + 400;
    aim(away ? 0 : 1, false, away ? 1 : 0, { stick: true });
    step(3);
    if (grounded) inside.state.aero.onRunway = true;
    const pull = () => {
      const craft = state(), { crew } = craft;
      const says = glideState({ pilot: flownForGunner(pilotPresent(room.snapshot(), craft), craft), rounds: crew!.ammo.glide,
        guiding: Boolean(strike().glides), cooling: crew!.readyAt.glide > room.tick }, armed, crew!.designation !== null);
      gunner('launch');
      return { says, launched: state().crew!.ammo.glide < crew!.ammo.glide };
    };
    let result = pull();
    if (again) result = pull();
    assert.deepEqual(result, { says: name, launched: name === 'ready' }, name);
  }
  assert.equal(glideState({ pilot: true, rounds: 3, guiding: false, cooling: false }, false, true), 'safe', 'the lever comes first');
});
