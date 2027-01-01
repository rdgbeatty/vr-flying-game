import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, Group, Quaternion, Vector3, type InstancedMesh, type Mesh, type Object3D } from '@iwsdk/core';
import { training } from './rooms.ts';
import { laserScopePlace, noseGrip, bombStationSide, stationHeading } from '../src/client/cockpit-layout.ts';
import type { StationHands } from '../src/client/bomb-station.ts';
import type { BombRange } from '../src/client/aim-glass.ts';
import { lampOff, lampReady, lampWaiting } from '../src/client/fitting-parts.ts';
import { glideState } from '../src/client/scope-launch.ts';
import { flownForGunner, pilotPresent } from '../src/client/seat-context.ts';
import { stickPush, stickSteering, stickTilt } from '../src/client/stick-tilt.ts';
import { pullOff, putOn, Visor } from '../src/client/visor.ts';
import { noseBall } from '../src/scene-assets/bulwark-shape.ts';
import { trackCentre, visorAngle, visorReach, visorTrack } from '../src/scene-assets/bomb-station.scene-asset.ts';
import { aircraftDefinitions, wrapAngle } from '../src/shared/aircraft.ts';
import { clamp } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, type AimCommand } from '../src/shared/protocol.ts';
import { rangeTargets } from '../src/shared/missions/range.ts';

// The Bulwark nose's glide bomb station ([ADR 85](../docs/adr/85-gunner-stations.md)): pulled down it is armed, FIRE or the
// trigger on its stick launches, the stick steers, and the visor pulled to the gunner's face puts them in the bomb.

const frame = 1 / 72;
// The station's class needs a canvas for its letters.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { BombStation } = await import('../src/client/bomb-station.ts');
const { BombCockpit } = await import('../src/client/bomb-cockpit.ts');
const { bombStation } = await import('../src/scene-assets/bomb-station.scene-asset.ts');
const { bombCockpit } = await import('../src/scene-assets/bomb-cockpit.scene-asset.ts');

const still: AimCommand = { yaw: 0, pitch: 0 };
const idle: StationHands = { handles: ['idle', 'idle', 'idle'], stick: 'idle', seat: 'idle', fire: false, finger: false };
const loaded = { pilot: true, rounds: 3, guiding: false, cooling: false };
const range: BombRange = { point: 700, left: 1200, total: 1200 };
const eyes = new Vector3();

/** The station in a seat, put away. */
function fitted(mirror = false) {
  const cockpit = new Group(), side = bombStationSide('bulwark', 'observer', mirror)!;
  const bomb = new BombCockpit(undefined, bombCockpit.clone());
  const station = new BombStation(bombStation.clone(), new Group(), bomb);
  const move = (count = 1, steering = still, eye = eyes) => {
    const changes: string[] = [];
    for (let i = 0; i < count; i++) {
      const change = station.move(frame, cockpit, side, steering, eye);
      if (change) changes.push(change);
      station.show(frame, side, loaded, range, steering, idle);
    }
    cockpit.updateMatrixWorld(true);
    return changes;
  };
  move();
  const down = () => {
    station.haul.send(true);
    return move(60);
  };
  return { cockpit, side, station, bomb, move, down };
}
/** Each corner of what is drawn under `root`, in the world. */
function* corners(root: Object3D) {
  const at = new Vector3(), drawn: Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverseVisible((node) => { if ('isMesh' in node && !('isInstancedMesh' in node)) drawn.push(node as Mesh); });
  for (const mesh of drawn) {
    const { index, attributes: { position } } = mesh.geometry, { start, count } = mesh.geometry.drawRange;
    const total = Math.min(index?.count ?? position.count, start + count);
    for (let i = start; i < total; i++) yield [mesh, at.fromBufferAttribute(position as never, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld)] as const;
  }
}
const degrees = 180 / Math.PI;

test('the station stands inside the nose, a quarter turn from the front and clear of the yoke, either way round', () => {
  const eye = new Vector3(...aircraftDefinitions.bulwark.stations[1].eye), ball = new Vector3(...noseBall.center).sub(eye);
  for (const mirror of [false, true]) {
    const { cockpit, station, move, down } = fitted(mirror);
    const label = mirror ? 'Stick on left' : 'Stick on right';
    const parts = [...station.handles, station.grip, station.fire];
    for (const armed of [false, true]) {
      if (armed) down();
      let furthest = 0, ahead = 180, name = '';
      for (const [mesh, corner] of corners(cockpit)) {
        const out = corner.distanceTo(ball);
        if (out > furthest) [furthest, name] = [out, mesh.name || mesh.parent!.name];
        // Put away, the headpiece hangs above the view.
        if (Math.abs(Math.asin(corner.y / corner.length())) * degrees < 20) ahead = Math.min(ahead, Math.atan2(Math.abs(corner.x), -corner.z) * degrees);
      }
      assert.ok(furthest < noseBall.radius + 0.025, `${label}: ${name} is ${furthest.toFixed(3)} m out`);
      assert.ok(ahead > 35, `${label}: ${ahead.toFixed(1)} degrees round is in the view ahead`);
      for (const side of ['left', 'right'] as const) for (const reach of [-0.065, 0, 0.065]) {
        const yoke = noseGrip(side, reach, new Vector3());
        // A hand takes the yoke within 13.5 cm and a fitting within 10 cm, and the nearer one wins.
        for (const [i, part] of parts.entries()) assert.ok(part.distanceTo(yoke) > 0.235, `${label}: ${i} is ${part.distanceTo(yoke).toFixed(3)} m from the yoke`);
      }
    }
    // A press reaches 8.5 cm and a grab 10 cm, so the parts must be far enough apart for a hand to pick one.
    for (const [i, a] of parts.entries()) for (const [j, b] of parts.entries()) if (j > i) {
      assert.ok(a.distanceTo(b) > 0.11, `${label}: ${i} and ${j} are ${a.distanceTo(b).toFixed(3)} m apart`);
    }
    for (const part of parts) assert.ok(part.length() < 0.72, `${label}: ${part.length().toFixed(2)} m is out of reach`);
    const screen = cockpit.getObjectByName('Station screen')!, at = screen.getWorldPosition(new Vector3());
    assert.ok(new Vector3(0, 0, 1).transformDirection(screen.matrixWorld).angleTo(at.negate()) < 0.02, 'the picture faces the eye');
    const scope = laserScopePlace('bulwark', 'observer', mirror)!;
    assert.ok(scope.side === Math.sign(station.grip.x), 'the scope hangs on the other side');
    move();
  }
});

test('Stick on left is the mirror image, with its words still readable', () => {
  const right = fitted(), left = fitted(true);
  right.down();
  left.down();
  const points = ({ station }: typeof right) => [station.handles[1], station.handles[0], station.handles[2], station.grip, station.fire];
  const other = points(left);
  for (const [i, { x, y, z }] of points(right).entries()) {
    // The visor's handles swap: its left one is always on the gunner's left.
    const [mx, my, mz] = i < 2 ? points(right)[1 - i].toArray() : [x, y, z];
    assert.ok(other[i].distanceTo(new Vector3(-mx, my, mz)) < 0.005, `${i}`);
  }
  for (const { cockpit } of [right, left]) {
    cockpit.traverse((node) => assert.ok(node.matrixWorld.determinant() > 0, `${node.name} is not mirrored`));
  }
});

test('any of the yellow handles hauls the headpiece and the sill together, and pushes both away again', () => {
  for (const mirror of [false, true]) for (const part of [0, 1, 2]) {
    const { station, move } = fitted(mirror);
    // The way that handle goes, measured on a station that moves by itself.
    const guide = fitted(mirror);
    const path = (from: number, to: number, share: number) => {
      guide.station.haul.travel = from + (to - from) * share;
      guide.station.haul['goal'] = guide.station.haul.travel;
      guide.move();
      return guide.station.handles[part].clone();
    };
    const carry = (from: number, to: number, share = 1) => {
      const changes: string[] = [];
      let furthest = 0;
      station.part = part;
      station.haul.grab(station.along(station.handles[part]));
      for (let i = 1; i <= 24; i++) {
        const hand = path(from, to, share * i / 24);
        station.haul.pull(station.along(hand));
        changes.push(...move());
        if (station.haul.hauling) furthest = Math.max(furthest, station.handles[part].distanceTo(hand));
      }
      station.haul.release();
      changes.push(...move(60));
      return { changes, furthest };
    };
    const label = `handle ${part}`;
    assert.deepEqual(carry(0, 1, 0.25).changes, ['away'], `${label}: a small pull springs back`);
    assert.ok(!station.ready && !station.live);
    const pulled = carry(0, 1);
    assert.deepEqual(pulled.changes, ['out'], label);
    assert.ok(pulled.furthest < 0.16, `${label} stays with the glove: ${pulled.furthest.toFixed(3)} m`);
    assert.ok(station.haul.open && station.ready && station.live, `${label}: down is armed`);
    assert.deepEqual(carry(1, 0).changes, ['away'], label);
    assert.equal(station.haul.open, false);
  }
});

test('without bombs the picture is dark, but not while the last one flies, and a new aircraft starts put away', () => {
  const { station, move, down } = fitted();
  down();
  station.show(frame, 1, { ...loaded, rounds: 0 }, range, still, idle);
  assert.equal(station.live, false);
  station.show(frame, 1, { ...loaded, rounds: 0, guiding: true }, range, still, idle);
  assert.equal(station.live, true);
  station.leave();
  move();
  assert.equal(station.haul.open, false);
});

test('the drawn stick leans in the seat the way the bomb is steered: toward the picture to dive', () => {
  for (const mirror of [false, true]) {
    const { station, move, down } = fitted(mirror);
    down();
    const ahead = new Vector3(0, 0, -1).applyAxisAngle(new Vector3(0, 1, 0), station.heading);
    const across = new Vector3(-ahead.z, 0, ahead.x), rest = station.grip.clone();
    const lean = (yaw: number, pitch: number) => {
      move(1, { yaw, pitch });
      return station.grip.clone().sub(rest);
    };
    assert.ok(lean(0, -1).dot(ahead) > 0.025 && lean(0, 1).dot(ahead) < -0.025, 'toward it to dive and back to climb');
    assert.ok(lean(1, 0).dot(across) > 0.025 && lean(-1, 0).dot(across) < -0.025, 'to the side');
    assert.ok(lean(0, 0).length() < 1e-6);
  }
});

test('the lamps count the bombs on the station and in the bomb, and amber is the one flying or the next one while it waits', () => {
  const { cockpit, station, bomb, move, down } = fitted();
  const color = new Color();
  const show = (rounds: number, guiding: boolean, cooling: boolean) => {
    station.show(frame, 1, { pilot: true, rounds, guiding, cooling }, range, still, idle);
    const [root, name] = bomb.root.visible ? [bomb.root, 'Bomb lamps'] as const : [cockpit, 'Station lid lamps'] as const;
    const row = root.getObjectByName(name) as InstancedMesh;
    return [0, 1, 2].map((i) => {
      row.getColorAt(i, color);
      return color.getHex();
    });
  };
  down();
  for (const linked of [false, true]) {
    // On desktop the visor stays where it is, and the bomb's cockpit is shown all the same.
    if (linked) bomb.show(new Vector3(), new Quaternion(), eyes, 0, false);
    move();
    assert.deepEqual(show(3, false, false), [lampReady, lampReady, lampReady]);
    assert.deepEqual(show(2, true, true), [lampReady, lampReady, lampWaiting]);
    const face = linked ? bomb.root : cockpit, word = (name: string) => face.getObjectByName(name)!.visible;
    assert.ok(word('Away word') && !word('Fire word'), 'FIRE reads AWAY');
    assert.deepEqual(show(2, false, true), [lampReady, lampWaiting, lampOff]);
    assert.ok(word('Fire word') && !word('Away word'));
    assert.deepEqual(show(0, false, false), [lampOff, lampOff, lampOff]);
  }
});

/** The glass of the visor once it is down, in the station's frame, and the way it slides to the face and rides up its track. */
const glass = new Vector3(0, trackCentre + Math.sin(visorAngle.down) * visorTrack, -Math.cos(visorAngle.down) * visorTrack);
const toFace = glass.clone().normalize().negate(), upTrack = new Vector3(0, toFace.z, -toFace.y);
const side = new Vector3(0.24, 0, 0).add(glass);

function worn() {
  const visor = new Visor();
  let hand = side.clone();
  const step = (eye = eyes, live = true, down = true) => visor.update(frame, eye, down, live);
  /** A hand carries the handle `way`, over a third of a second. */
  const carry = (way: Vector3, eye = eyes, live = true) => {
    const seen: string[] = [], from = hand;
    for (let i = 1; i <= 24; i++) {
      hand = from.clone().addScaledVector(way, i / 24);
      const answer = visor.carry(hand) ?? step(eye, live);
      if (answer) seen.push(answer);
      if (answer === 'stow' || answer === 'shut') break;
    }
    return seen;
  };
  const take = () => visor.take(hand = side.clone());
  step();
  return { visor, step, carry, take };
}
const settle = ({ step }: ReturnType<typeof worn>, eye = eyes, live = true) => Array.from({ length: 90 }, () => step(eye, live)).filter(Boolean);

test('a hand pulls the visor to the face to look out of the bomb, and a push takes it off again', () => {
  const use = worn(), { visor, carry, take } = use;
  take();
  assert.deepEqual(carry(toFace.clone().multiplyScalar(0.15)), [], 'halfway is not at the face');
  assert.equal(visor.on, false);
  visor.release();
  settle(use);
  assert.equal(visor.reach, 0, 'let go of, it goes back');
  take();
  assert.deepEqual([...carry(toFace.clone().multiplyScalar(visorReach)), ...settle(use)], ['on']);
  visor.release();
  assert.deepEqual(settle(use), [], 'it stays on without a hand');
  take();
  assert.deepEqual(carry(toFace.clone().multiplyScalar(-pullOff * 0.7)), []);
  assert.deepEqual(carry(toFace.clone().multiplyScalar(-pullOff * 0.7)), ['off']);
  assert.ok(!visor.on);
  assert.deepEqual(settle(use), [], 'and it does not go straight back on');
});

test('the handle in the bomb takes the visor off, and then it can come straight back on', () => {
  const use = worn(), { visor, step, carry, take } = use;
  take();
  carry(toFace.clone().multiplyScalar(visorReach));
  settle(use);
  visor.release();
  assert.ok(visor.on);
  visor.leave();
  assert.equal(step(), 'off');
  assert.deepEqual(settle(use), []);
  assert.equal(visor.reach, 0, 'the front went home');
  take();
  assert.deepEqual([...carry(toFace.clone().multiplyScalar(visorReach)), ...settle(use)], ['on']);
});

test('leaning in does the same as pulling, and leaning back comes out', () => {
  const use = worn(), near = glass.clone().addScaledVector(toFace, putOn - 0.02), back = glass.clone().addScaledVector(toFace, 0.34);
  assert.equal(use.step(near), 'on');
  assert.ok(use.visor.eye.equals(near));
  assert.deepEqual(settle(use, near.clone().addScaledVector(toFace, 0.06)), [], 'a small move of the head stays in');
  assert.equal(use.step(back), 'off');
  assert.deepEqual(settle(use, back), []);
});

test('a dark visor says so once, and shutting the station takes the gunner out of the bomb', () => {
  const use = worn(), { visor, step, carry, take } = use;
  take();
  assert.deepEqual([...carry(toFace.clone().multiplyScalar(visorReach), eyes, false), ...settle(use, eyes, false)], ['dark']);
  assert.equal(visor.on, false);
  visor.release();
  settle(use);
  take();
  carry(toFace.clone().multiplyScalar(visorReach));
  settle(use);
  assert.ok(visor.on);
  assert.equal(step(eyes, true, false), 'off');
});

test('pushed up instead, the visor goes back up its track, and pushed straight away it goes by itself', () => {
  for (const [way, answer] of [[upTrack.clone(), 'stow'], [upTrack.clone().add(toFace).normalize(), 'stow'], [toFace.clone().negate(), 'shut']] as const) {
    const { visor, carry, take } = worn();
    take();
    assert.deepEqual(carry(way.multiplyScalar(0.12)).slice(0, 1), [answer]);
    assert.ok(visor.reach < 0.02);
  }
});

const xAxis = new Vector3(1, 0, 0), yAxis = new Vector3(0, 1, 0), zAxis = new Vector3(0, 0, -1);
/** A hand that held the stick at `neutral` and has since turned by `angle` about the seat's `axis`. */
const turned = (neutral: Quaternion, axis: Vector3, angle: number) => neutral.clone().premultiply(new Quaternion().setFromAxisAngle(axis, angle));
const unmoved = new Vector3();
const held = new Quaternion().setFromAxisAngle(new Vector3(0.3, 0.8, -0.5).normalize(), 1.1);

test('the stick steers by the turn of the wrist, however the hand holds it, from the smallest turn to full deflection', () => {
  const steer = (rotation: Quaternion, sensitivity = 1) => stickSteering(held, rotation, unmoved, 0, sensitivity, { yaw: 0, pitch: 0 });
  assert.deepEqual(steer(held), still);
  for (const angle of [0.002, 0.01, 0.03]) {
    const { pitch, yaw } = steer(turned(held, xAxis, angle));
    assert.ok(Math.abs(pitch - Math.sin(angle) / Math.sin(stickTilt)) < 1e-6 && Math.abs(yaw) < 1e-6, `${angle} rad steers by ${pitch}`);
  }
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
  assert.deepEqual(steer(0, 0.05, 0), still, 'only its height does not count');
  const small = steer(0.001, 0, -0.001);
  assert.ok(Math.abs(small.yaw - 0.01) < 1e-9 && Math.abs(small.pitch + 0.01) < 1e-9, 'a millimetre is a hundredth of the stick');
  assert.ok(steer(0, 0, -0.05).pitch < -0.4 && steer(0, 0, 0.05).pitch > 0.4, 'pushed forward it dives, pulled back it climbs');
  assert.ok(steer(0.05, 0, 0).yaw > 0.4 && steer(-0.05, 0, 0).yaw < -0.4);
  assert.equal(steer(0, 0, stickPush).pitch, 1);
  const both = steer(0, 0, -0.03, turned(held, xAxis, -0.15)).pitch;
  assert.ok(both < steer(0, 0, -0.03).pitch && both < steer(0, 0, 0, turned(held, xAxis, -0.15)).pitch);
});

test('at the station, forward is toward its picture, not toward the nose', () => {
  for (const mirror of [false, true]) {
    const side = bombStationSide('bulwark', 'observer', mirror)!, heading = stationHeading * side;
    const steer = (hand: Vector3, rotation = held) => stickSteering(held, rotation, hand, heading, 1, { yaw: 0, pitch: 0 });
    const round = (v: Vector3) => v.applyAxisAngle(yAxis, heading);
    const push = steer(round(new Vector3(0, 0, -0.06)));
    assert.ok(push.pitch < -0.4 && Math.abs(push.yaw) < 1e-6, 'pushed toward the picture it dives');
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
  const heading = stationHeading;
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

test('the station says a bomb will go exactly when the room launches one', () => {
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
  assert.equal(glideState(loaded, false), 'stowed', 'pulling it down comes first');
});
