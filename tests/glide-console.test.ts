import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Quaternion, Vector3, type CanvasTexture, type Mesh, type MeshBasicMaterial, type Object3D } from '@iwsdk/core';
import { training } from './rooms.ts';
import { glideConsolePlace, laserScopePlace, noseGrip } from '../src/client/cockpit-layout.ts';
import type { ConsoleHands } from '../src/client/glide-console.ts';
import { lampOff, lampReady, lampWaiting } from '../src/client/hand-tool.ts';
import { OpticalLink, pullOff, putOn } from '../src/client/optical-link.ts';
import { glideState } from '../src/client/scope-launch.ts';
import { flownForGunner, pilotPresent } from '../src/client/seat-context.ts';
import { stickPush, stickSteering, stickTilt, wristTwist } from '../src/client/stick-tilt.ts';
import { noseBall } from '../src/scene-assets/bulwark-shape.ts';
import { glideApron, glideFrame, glideLedge, glideLink, glideStrip } from '../src/scene-assets/glide-console.scene-asset.ts';
import { aircraftDefinitions, wrapAngle } from '../src/shared/aircraft.ts';
import { clamp } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, type AimCommand } from '../src/shared/protocol.ts';
import { rangeTargets } from '../src/shared/missions/range.ts';

// The Bulwark nose's glide bomb console ([ADR 85](../docs/adr/85-gunner-stations.md)): its key arms the bomb, FIRE or the
// trigger on its stick launches, the stick steers, and the goggles on top put the gunner in the bomb.

const frame = 1 / 72;
// The console's class needs a canvas for its letters.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { GlideConsole, keyTwist } = await import('../src/client/glide-console.ts');
const { BombCockpit } = await import('../src/client/bomb-cockpit.ts');
const { glideConsole } = await import('../src/scene-assets/glide-console.scene-asset.ts');
const { bombCockpit } = await import('../src/scene-assets/bomb-cockpit.scene-asset.ts');

const still: AimCommand = { yaw: 0, pitch: 0 };
const idle: ConsoleHands = { key: 'idle', stick: 'idle', link: 'idle', fire: false, finger: false };
const loaded = { pilot: true, rounds: 3, guiding: false, cooling: false };

/** The console in a seat, with its key at OFF. */
function fitted(mirror = false) {
  const cockpit = new Group(), place = glideConsolePlace('bulwark', 'observer', mirror)!;
  const bomb = new BombCockpit(undefined, bombCockpit.clone(), null as unknown as CanvasTexture);
  const station = new GlideConsole(glideConsole.clone(), new Group(), bomb);
  const move = (count = 1, steering = still) => {
    const changes: string[] = [];
    for (let i = 0; i < count; i++) {
      const change = station.move(frame, cockpit, place, steering);
      if (change) changes.push(change);
      station.show(frame, place.side, loaded, steering, idle);
    }
    cockpit.updateMatrixWorld(true);
    return changes;
  };
  move();
  return { cockpit, place, station, bomb, move };
}
const named = (root: Object3D, name: string) => root.getObjectByName(name) as Mesh<any, MeshBasicMaterial>;
const degrees = 180 / Math.PI;

test('the console stands inside the nose, off to the side and clear of the yoke, either way round', () => {
  const eye = new Vector3(...aircraftDefinitions.bulwark.stations[1].eye), ball = new Vector3(...noseBall.center).sub(eye);
  for (const mirror of [false, true]) {
    const { cockpit, station, move } = fitted(mirror);
    const label = mirror ? 'Stick on left' : 'Stick on right', side = mirror ? 'left' : 'right';
    const screen = cockpit.getObjectByName('Glide screen unit')!, shelf = cockpit.getObjectByName('Glide shelf')!;
    // The panel under the screen, the strip above it, and the goggles on top.
    const corners = [[glideFrame, -glideApron.down - glideApron.high / 2, 0], [glideFrame, glideStrip.up + glideStrip.high / 2, 0],
      [0.10, glideLink.goggles + 0.05, 0.04]].flatMap(([x, y, z]) => [-x, x].map((x) => screen.localToWorld(new Vector3(x, y, z))));
    const ledge = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) =>
      shelf.localToWorld(new Vector3(x * glideLedge[0] / 2, 0, z * glideLedge[1] / 2)));
    for (const corner of [...corners, ...ledge]) {
      assert.ok(corner.distanceTo(ball) < noseBall.radius - 0.03, `${label}: ${corner.toArray().map((n) => n.toFixed(2))} is outside`);
    }
    for (const corner of corners) {
      const bearing = Math.atan2(Math.abs(corner.x), -corner.z) * degrees;
      assert.ok(bearing > 50, `${label}: ${bearing.toFixed(1)} degrees round is in the view ahead`);
    }
    assert.ok(new Vector3(0, 0, 1).transformDirection(screen.matrixWorld).angleTo(screen.position.clone().negate()) < 1e-3, 'the screen faces the eye');
    const parts = [station.grip, station.handle, station.fire, station.linkHandle];
    for (const reach of [-0.065, 0, 0.065]) {
      const yoke = noseGrip(side, reach, new Vector3());
      // A hand takes the yoke within 13.5 cm and a fitting within 10 cm, and the nearer one wins.
      for (const part of parts) assert.ok(part.distanceTo(yoke) > 0.235, `${label}: ${part.distanceTo(yoke).toFixed(3)} m from the yoke`);
    }
    for (const armed of [false, true]) {
      station.haul.send(armed);
      move(60);
      // A press reaches 8.5 cm and a grab 10 cm, so the parts must be far enough apart for a hand to pick one.
      for (const [i, a] of parts.entries()) for (const b of parts.slice(i + 1)) {
        assert.ok(a.distanceTo(b) > 0.11, `${label}: two parts are ${a.distanceTo(b).toFixed(3)} m apart`);
      }
    }
    const scope = laserScopePlace('bulwark', 'observer', mirror)!;
    assert.ok(Math.sign(scope.x) !== Math.sign(station.grip.x), 'the scope hangs on the other side');
  }
});

test('Stick on left is the mirror image, with its words still readable', () => {
  const right = fitted(), left = fitted(true);
  for (const point of ['grip', 'handle', 'fire', 'linkHandle'] as const) {
    const { x, y, z } = right.station[point];
    assert.ok(left.station[point].distanceTo(new Vector3(-x, y, z)) < 0.005, point);
  }
  for (const { cockpit } of [right, left]) {
    cockpit.traverse((node) => assert.ok(node.matrixWorld.determinant() > 0, `${node.name} is not mirrored`));
  }
});

test('a hand turns the key clockwise to arm the bomb, and a small turn springs back', () => {
  const { station, move } = fitted();
  const neutral = new Quaternion().setFromAxisAngle(new Vector3(0.3, 0.8, -0.5).normalize(), 1.1);
  const turnKey = (angle: number) => {
    const changes: string[] = [];
    station.haul.grab(station.along(station.handle, 0));
    for (let i = 1; i <= 30; i++) {
      const wrist = neutral.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, -1), angle * i / 30));
      station.haul.pull(station.along(station.handle, wristTwist(neutral, wrist)));
      changes.push(...move());
    }
    station.haul.release();
    changes.push(...move(40));
    return changes;
  };
  assert.deepEqual(turnKey(0.3), ['away'], 'a small turn springs back to OFF');
  assert.deepEqual(turnKey(-keyTwist), [], 'and so does one the wrong way');
  assert.equal(station.haul.open, false);
  assert.ok(!station.ready && !station.live);
  assert.deepEqual(turnKey(keyTwist), ['out']);
  assert.ok(station.haul.open && station.ready && station.live);
  station.show(frame, 1, { ...loaded, rounds: 0 }, still, idle);
  assert.equal(station.live, false, 'without bombs the goggles are dark');
  station.show(frame, 1, { ...loaded, rounds: 0, guiding: true }, still, idle);
  assert.equal(station.live, true, 'but not while the last one flies');
  station.leave();
  move();
  assert.equal(station.haul.open, false, 'a new aircraft starts with the key at OFF');
});

test('the drawn stick leans in the seat the way the bomb is steered: toward the screen to dive', () => {
  for (const mirror of [false, true]) {
    const { cockpit, station, place, move } = fitted(mirror);
    const toScreen = cockpit.getObjectByName('Glide screen unit')!.position.clone().setY(0).normalize();
    assert.ok(new Vector3(0, 0, -1).applyAxisAngle(new Vector3(0, 1, 0), place.yaw).angleTo(toScreen) < 0.12, 'the ledge faces the screen');
    const across = new Vector3(-toScreen.z, 0, toScreen.x), rest = station.grip.clone();
    const lean = (yaw: number, pitch: number) => {
      move(1, { yaw, pitch });
      return station.grip.clone().sub(rest);
    };
    assert.ok(lean(0, -1).dot(toScreen) > 0.03 && lean(0, 1).dot(toScreen) < -0.03, 'toward it to dive and back to climb');
    assert.ok(lean(1, 0).dot(across) > 0.03 && lean(-1, 0).dot(across) < -0.03, 'to the side');
    assert.ok(lean(0, 0).length() < 1e-6);
  }
});

test('the lamps count the bombs on the console and in the bomb, and amber is the one flying or the next one while it waits', () => {
  const { cockpit, station, bomb, move } = fitted();
  const show = (rounds: number, guiding: boolean, cooling: boolean) => {
    station.show(frame, 1, { pilot: true, rounds, guiding, cooling }, still, idle);
    const [root, name] = bomb.root.visible ? [bomb.root, 'Bomb lamp'] as const : [cockpit, 'Glide lamp'] as const;
    return [1, 2, 3].map((i) => named(root, `${name} ${i}`).material.color.getHex());
  };
  for (const linked of [false, true]) {
    // On desktop the goggles stay off, and the cockpit is shown all the same.
    if (linked) bomb.show(new Vector3(), new Quaternion(), false);
    move();
    assert.deepEqual(show(3, false, false), [lampReady, lampReady, lampReady]);
    assert.deepEqual(show(2, true, true), [lampReady, lampReady, lampWaiting]);
    const face = linked ? bomb.root : cockpit;
    assert.ok(named(face, 'Glide detonate word').visible && !named(face, 'Glide fire word').visible, 'FIRE becomes DETONATE');
    assert.deepEqual(show(2, false, true), [lampReady, lampWaiting, lampOff]);
    assert.ok(named(face, 'Glide fire word').visible);
    assert.deepEqual(show(0, false, false), [lampOff, lampOff, lampOff]);
  }
});

test('the goggles go on when a hand brings them to the eyes, and only while there is a picture', () => {
  const eye = new Vector3(0.02, 0.01, 0), cradle = new Vector3(0.5, 0.1, -0.2), rest = new Quaternion();
  const link = new OpticalLink();
  link.reset(cradle, rest);
  const bring = (live: boolean, to = eye) => {
    const seen: string[] = [];
    link.take(cradle.clone().add(new Vector3(0, 0, 0.03)), rest);
    for (let i = 0; i <= 20; i++) {
      const answer = link.carry(cradle.clone().add(new Vector3(0, 0, 0.03)).lerp(to, i / 20), rest, eye, live);
      if (answer) seen.push(answer);
      if (link.on) break;
    }
    return seen;
  };
  assert.deepEqual(bring(false), ['dark'], 'dark goggles say so once and stay in the hand');
  assert.ok(link.carried && !link.on);
  link.release();
  for (let i = 0; i < 90; i++) link.settle(frame, cradle, rest);
  assert.ok(link.position.equals(cradle), 'let go of, they go home');
  assert.deepEqual(bring(true, new Vector3(0.2, 0.05, -0.3)), [], 'near the face is not on it');
  link.release();
  link.reset(cradle, rest);
  assert.deepEqual(bring(true), ['on']);
  assert.ok(link.on && !link.carried);

  // The handle over the bomb's window: a touch leaves them on, and a pull takes them off into the hand.
  const handle = new Vector3(0, 0.12, -0.42);
  link.take(handle, rest);
  assert.equal(link.carry(handle.clone().add(new Vector3(0, 0, pullOff * 0.8)), rest, eye, true), undefined);
  assert.equal(link.carry(handle.clone().add(new Vector3(0, 0, pullOff * 1.1)), rest, eye, true), 'off');
  assert.ok(link.carried && !link.on);
  // Pulled right past the face, they do not go straight back on.
  assert.ok(handle.length() > putOn);
});

const xAxis = new Vector3(1, 0, 0), yAxis = new Vector3(0, 1, 0), zAxis = new Vector3(0, 0, -1);
/** A hand that held the stick at `neutral` and has since turned by `angle` about the seat's `axis`. */
const turned = (neutral: Quaternion, axis: Vector3, angle: number) => neutral.clone().premultiply(new Quaternion().setFromAxisAngle(axis, angle));
const unmoved = new Vector3();
const held = new Quaternion().setFromAxisAngle(new Vector3(0.3, 0.8, -0.5).normalize(), 1.1);

test('the stick steers by the turn of the wrist, however the hand holds it, with a dead zone and full deflection', () => {
  const steer = (rotation: Quaternion, sensitivity = 1) => stickSteering(held, rotation, unmoved, 0, sensitivity, { yaw: 0, pitch: 0 });
  assert.deepEqual(steer(held), still);
  assert.deepEqual(steer(turned(held, xAxis, 0.03)), still, 'a steady hand flies straight');
  const dive = steer(turned(held, xAxis, -0.25));
  assert.ok(dive.pitch < -0.4 && dive.pitch > -0.7 && Math.abs(dive.yaw) < 1e-6, 'tipping it forward dives');
  assert.equal(steer(turned(held, xAxis, stickTilt + 0.2)).pitch, 1, 'tipping it back past full climbs');
  assert.ok(steer(turned(held, zAxis, 0.3)).yaw > 0.4, 'leaning it right turns right');
  assert.ok(steer(turned(held, yAxis, -0.3)).yaw > 0.4, 'pointing it right turns right');
  assert.ok(steer(turned(held, yAxis, 0.3)).yaw < -0.4, 'pointing it left turns left');
  assert.ok(steer(turned(held, xAxis, -0.15), 2).pitch < steer(turned(held, xAxis, -0.15)).pitch, 'sensitivity scales it');
});

test('it steers by where the hand moves too, and the two add up as they do on a real stick', () => {
  const steer = (x: number, y: number, z: number, rotation = held) => stickSteering(held, rotation, new Vector3(x, y, z), 0, 1, { yaw: 0, pitch: 0 });
  assert.deepEqual(steer(0.008, 0.05, -0.008), still, 'a hand that drifts a little flies straight');
  assert.ok(steer(0, 0, -0.05).pitch < -0.4 && steer(0, 0, 0.05).pitch > 0.4, 'pushed forward it dives, pulled back it climbs');
  assert.ok(steer(0.05, 0, 0).yaw > 0.4 && steer(-0.05, 0, 0).yaw < -0.4);
  assert.equal(steer(0, 0, stickPush).pitch, 1);
  const both = steer(0, 0, -0.03, turned(held, xAxis, -0.15)).pitch;
  assert.ok(both < steer(0, 0, -0.03).pitch && both < steer(0, 0, 0, turned(held, xAxis, -0.15)).pitch);
});

test('at the console, forward is toward its screen, not toward the nose', () => {
  for (const mirror of [false, true]) {
    const { yaw: heading, side } = glideConsolePlace('bulwark', 'observer', mirror)!;
    const steer = (hand: Vector3, rotation = held) => stickSteering(held, rotation, hand, heading, 1, { yaw: 0, pitch: 0 });
    const round = (v: Vector3) => v.applyAxisAngle(yAxis, heading);
    const push = steer(round(new Vector3(0, 0, -0.06)));
    assert.ok(push.pitch < -0.4 && Math.abs(push.yaw) < 1e-6, 'pushed toward the screen it dives');
    const across = steer(round(new Vector3(0.06, 0, 0)));
    assert.ok(across.yaw > 0.4 && Math.abs(across.pitch) < 1e-6, 'and to its right turns right');
    const tip = steer(unmoved, turned(held, round(new Vector3(1, 0, 0)), -0.25));
    assert.ok(tip.pitch < -0.4 && Math.abs(tip.yaw) < 1e-6, 'tipped toward it, too');
    assert.ok(steer(new Vector3(side * 0.06, 0, 0)).pitch < -0.3, 'which is mostly a push to the side of the seat');
  }
});

test('the bomb leaves without a lock, and the stick flies it onto the target', () => {
  const { state, strike, send, gunner, aim, step, next } = training();
  aim(1, false, 0.05);
  step();
  gunner('glide');
  const launched = strike().glides?.[0];
  assert.ok(launched, 'FIRE launches with the turret selected');
  assert.equal(state().crew?.ammo.glide, 2);
  assert.equal(state().crew?.weapon, 'turret');
  const fly = (steering: AimCommand) => {
    send('gunner', { v, type: 'aim', seq: next(), generation: state().generation, command: still, glide: { id: launched.id, ...steering } });
    step();
  };
  // Letting go of the stick sends no steering, so the bomb flies straight on.
  for (let i = 0; i < 5; i++) fly(still);
  assert.equal(strike().glides?.[0].yaw, launched.yaw);
  // The gunner leans the stick toward the target, from wherever the hand took it, half by moving it.
  const { yaw: heading } = glideConsolePlace('bulwark', 'observer', false)!;
  const [x, , z] = rangeTargets[1].position;
  for (let i = 0; i < 400 && strike().glides; i++) {
    const glide = strike().glides![0];
    const dx = x - glide.position[0], dz = z - glide.position[2];
    const yaw = clamp(wrapAngle(Math.atan2(dx, -dz) - glide.yaw) * 6);
    const pitch = clamp((Math.atan2(1 - glide.position[1], Math.hypot(dx, dz)) - glide.pitch) * 6);
    const wrist = turned(turned(held, xAxis.clone().applyAxisAngle(yAxis, heading), pitch * stickTilt / 2), yAxis, -yaw * stickTilt / 2);
    const moved = new Vector3(yaw * stickPush / 2, 0, pitch * stickPush / 2).applyAxisAngle(yAxis, heading);
    fly(stickSteering(held, wrist, moved, heading, 1, { yaw: 0, pitch: 0 }));
  }
  assert.equal(strike().targets[1].health, 0, 'the steered bomb hits east-1');
});

test('the console says a bomb will go exactly when the room launches one', () => {
  const cases = [
    { name: 'ready', rounds: 3 },
    { name: 'empty', rounds: 0 },
    { name: 'flying', rounds: 3, again: true },
    { name: 'cooling', rounds: 3, waiting: true },
    { name: 'no-pilot', rounds: 3, grounded: true },
  ];
  for (const { name, rounds, again, waiting, grounded } of cases) {
    const { room, gunner, aim, step, state, strike } = training(grounded);
    const inside = (room as unknown as { aircraft: Map<string, { crew: { ammo: { glide: number }; readyAt: { glide: number } };
      state: { aero: { onRunway: boolean } } }> }).aircraft.get('blue')!;
    inside.crew.ammo.glide = rounds;
    if (waiting) inside.crew.readyAt.glide = room.tick + 400;
    aim(1);
    step(3);
    if (grounded) inside.state.aero.onRunway = true;
    const press = () => {
      const craft = state(), { crew } = craft;
      const says = glideState({ pilot: flownForGunner(pilotPresent(room.snapshot(), craft), craft), rounds: crew!.ammo.glide,
        guiding: Boolean(strike().glides), cooling: crew!.readyAt.glide > room.tick }, true);
      gunner('glide');
      return { says, launched: state().crew!.ammo.glide < crew!.ammo.glide };
    };
    let result = press();
    if (again) result = press();
    assert.deepEqual(result, { says: name, launched: name === 'ready' }, name);
  }
  assert.equal(glideState(loaded, false), 'off', 'the key comes first');
});
