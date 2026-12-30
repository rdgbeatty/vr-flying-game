import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, type InstancedMesh, type Mesh, type Object3D, Quaternion, Vector3, type World } from '@iwsdk/core';
import { flyingRoom, seekerRay } from './rooms.ts';
import { bombStationSide, laserScopePlace, noseGrip } from '../src/client/cockpit-layout.ts';
import { lampReady, lampWaiting } from '../src/client/fitting-parts.ts';
import { trims } from '../src/look/trims.ts';
import { flownForGunner, pilotPresent } from '../src/client/seat-context.ts';
import { LockProgress, seekerState } from '../src/client/seeker-lock.ts';
import { eyeGlass, eyeLamps } from '../src/scene-assets/seeker-eye.scene-asset.ts';
import { yokeGripHeight } from '../src/scene-assets/powered-nose.scene-asset.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { StrikeRange } from '../src/server/strike.ts';
import { neutralFlight, SIM_HZ, STEP } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { rangeTargets } from '../src/shared/missions/range.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { seekerFlight } from '../src/shared/weapons.ts';

// The Bulwark nose's Seeker ([ADR 85](../docs/adr/85-gunner-stations.md)): its eye is the lid over FIRE, on the yoke.

const frame = 1 / 72;
// The eye's class needs a canvas for its letters.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { SeekerEye } = await import('../src/client/seeker-eye.ts');
const { seekerEye } = await import('../src/scene-assets/seeker-eye.scene-asset.ts');
const { RoofScope } = await import('../src/client/laser-scope.ts');
const { laserScope } = await import('../src/scene-assets/laser-scope.scene-asset.ts');
const { Group } = await import('@iwsdk/core');

const yokeAt = noseGrip('left', 0, new Vector3()).setX(0).add(new Vector3(0, -yokeGripHeight, 0));
const ray = [0, 0, 0, 0, 0, -1000] as [number, number, number, number, number, number];
const ahead = new Vector3(0, 0, -1), loaded = { pilot: true, rounds: 3, cooling: false };

function fitted(travel = 0) {
  const cockpit = new Group(), yoke = new Group();
  yoke.position.copy(yokeAt);
  cockpit.add(yoke);
  const eye = new SeekerEye(undefined as unknown as World, seekerEye.clone(), trims.bulwark);
  const move = (count = 1) => {
    const changes: string[] = [];
    for (let i = 0; i < count; i++) {
      const change = eye.move(frame, yoke, cockpit);
      if (change) changes.push(change);
    }
    return changes;
  };
  eye.haul.travel = eye.haul['goal'] = travel;
  move();
  const open = () => {
    eye.haul.send(true);
    return move(60);
  };
  return { eye, move, open, cockpit, yoke };
}
/** The laser scope's handle overhead, or hauled down. */
function roofHandle(travel: number) {
  const scope = new RoofScope(undefined as unknown as World, laserScope.clone()), cockpit = new Group();
  scope.haul.travel = scope.haul['goal'] = travel;
  scope.move(frame, cockpit, cockpit, laserScopePlace('bulwark', 'observer', false)!, undefined, ahead);
  return scope.handle;
}
/** Where the handle is as the eye turns, which is how a hand carries it. */
const onArc = (travel: number) => fitted(travel).eye.handle.clone();

test('the handle, FIRE and DROP LOCK sit between the gloves and clear of every other thing to grab', () => {
  const { eye, open } = fitted();
  for (const awake of [false, true]) {
    if (awake) open();
    for (const [name, point] of [['handle', eye.handle], ['fire', eye.fire], ['drop', eye.drop]] as const) {
      if (name !== 'handle' && !awake) continue;
      for (const side of ['left', 'right'] as const) {
        const grip = noseGrip(side, 0, new Vector3());
        assert.ok(point.distanceTo(grip) > 0.13, `${name} is ${point.distanceTo(grip).toFixed(3)} m from the ${side} grip`);
      }
      for (const travel of [0, 1]) assert.ok(point.distanceTo(roofHandle(travel)) > 0.25, 'the scope\'s handle');
    }
  }
  assert.ok(eye.handle.distanceTo(eye.fire) > 0.10 && eye.fire.distanceTo(eye.drop) > 0.05,
    `${eye.handle.distanceTo(eye.fire).toFixed(3)} m from the handle to FIRE, ${eye.fire.distanceTo(eye.drop).toFixed(3)} m to DROP LOCK`);
  assert.equal(bombStationSide('helicopter', 'observer', false), undefined);
});

test('nothing of it touches the gloves on the grips, shut, open or on the way', () => {
  for (const travel of [0, 0.25, 0.5, 0.75, 1]) {
    const { cockpit } = fitted(travel), at = new Vector3(), grips = (['left', 'right'] as const).map((side) => noseGrip(side, 0, new Vector3()));
    cockpit.updateMatrixWorld(true);
    let nearest = Infinity;
    cockpit.traverse((node: Object3D) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh || 'isInstancedMesh' in mesh) return;
      const { position } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position as never, i).applyMatrix4(mesh.matrixWorld);
        // A glove is an upright fist about 11 cm high and 9 cm across.
        for (const grip of grips) if (Math.abs(at.y - grip.y) < 0.055) nearest = Math.min(nearest, Math.hypot(at.x - grip.x, at.z - grip.z));
      }
    });
    assert.ok(nearest > 0.050, `${nearest.toFixed(3)} m from a grip at ${travel}`);
  }
});

test('a hand that carries the handle round wakes the eye, and the same way back shuts it', () => {
  const { eye, move } = fitted();
  const carry = (from: number, to: number, share = 1) => {
    const changes: string[] = [];
    let furthest = 0;
    eye.haul.grab(eye.along(eye.handle));
    for (let i = 1; i <= 36; i++) {
      const hand = onArc(from + (to - from) * share * i / 36);
      eye.haul.pull(eye.along(hand));
      changes.push(...move());
      if (eye.haul.hauling) furthest = Math.max(furthest, eye.handle.distanceTo(hand));
    }
    eye.haul.release();
    changes.push(...move(60));
    return { changes, furthest };
  };
  assert.deepEqual(carry(0, 1, 0.25).changes, ['away'], 'a nudge springs back');
  const lifted = carry(0, 1);
  assert.deepEqual(lifted.changes, ['out']);
  assert.ok(eye.haul.open);
  assert.ok(lifted.furthest < 0.09, `the handle stays with the glove: ${lifted.furthest.toFixed(3)} m`);
  assert.deepEqual(carry(1, 0).changes, ['away']);
  assert.equal(eye.haul.open, false);
});

test('a straight lift wakes it too', () => {
  const { eye, move } = fitted(), from = eye.handle.clone();
  eye.haul.grab(eye.along(from));
  for (let i = 1; i <= 24; i++) {
    eye.haul.pull(eye.along(from.clone().add(new Vector3(0, 0.20 * i / 24, 0))));
    move();
  }
  eye.haul.release();
  move(60);
  assert.equal(eye.haul.open, true);
});

test('the eye looks along the guns, then at its target while the guns point elsewhere, and its picture stays in sight', () => {
  const { eye, open, cockpit } = fitted();
  open();
  const drum = cockpit.getObjectByName('Seeker drum')!, screen = cockpit.getObjectByName('Seeker screen')!;
  const settled = (guns: Vector3, sight?: { at: Vector3; distance: number; name: string }, locked = false) => {
    for (let i = 0; i < 120; i++) eye.show(frame, loaded, { ray, ...(sight ? { target: 'a' } : {}), ...(locked ? { locked: true as const } : {}) }, 100 + i, guns, sight);
    cockpit.updateMatrixWorld(true);
    const at = screen.getWorldPosition(new Vector3()), facing = new Vector3(0, 0, 1).transformDirection(screen.matrixWorld);
    const off = facing.angleTo(at.clone().negate()) * 180 / Math.PI;
    assert.ok(off < 48, `the picture is ${off.toFixed(0)} degrees off the gunner's eye`);
    return new Vector3(0, 0, -1).applyQuaternion(drum.getWorldQuaternion(new Quaternion()));
  };
  const rest = settled(ahead), left = settled(new Vector3(-0.5, 0, -0.87)), right = settled(new Vector3(0.5, 0, -0.87));
  assert.ok(left.x < rest.x - 0.2 && right.x > rest.x + 0.2, 'it follows the guns');
  const at = new Vector3(-300, 0, -400), sight = { at, distance: 500, name: 'TRUCK' };
  const held = settled(new Vector3(0.7, 0, -0.7), sight, true);
  assert.ok(held.x < rest.x - 0.2, 'and stays with its target');
  assert.ok(eye['look'].angleTo(at.clone().normalize()) < 0.02, 'its picture looks right at it');
});

test('the lamps fill round the eye as a lock builds and turn green once it is set', () => {
  const { eye, open, cockpit } = fitted();
  open();
  const row = cockpit.getObjectByName('Seeker lock lamps') as InstancedMesh, color = new Color();
  const count = (hex: number) => Array.from({ length: eyeLamps }, (_, i) => {
    row.getColorAt(i, color);
    return color.getHex() === hex;
  }).filter(Boolean).length;
  const sight = { at: new Vector3(0, 0, -400), distance: 400, name: 'TRUCK' };
  const show = (tick: number, locked = false) => eye.show(frame, loaded, { ray, target: 'a', ...(locked ? { locked: true as const } : {}) }, tick, ahead, sight);
  show(0);
  let last = count(lampWaiting);
  for (let tick = 1; tick < seekerFlight.lockTicks; tick++) {
    show(tick);
    assert.ok(count(lampWaiting) >= last);
    last = count(lampWaiting);
  }
  assert.ok(last > eyeLamps * 0.8 && last < eyeLamps, `${last} lamps before the lock is set`);
  assert.equal(eye.ready, false);
  show(seekerFlight.lockTicks, true);
  assert.equal(count(lampReady), eyeLamps);
  assert.equal(eye.ready, true, 'and FIRE will launch');
  eye.show(frame, loaded, { ray }, 100, ahead, undefined);
  assert.equal(count(lampReady) + count(lampWaiting), 0, 'dropped, they go dark');
  assert.ok(eyeGlass > 0.05, 'the picture is wide enough to read');
});

test('the lamps fill over the time a lock takes, and is full only when the room says so', () => {
  const progress = new LockProgress(), ray = [0, 0, 0, 0, 0, -1000] as [number, number, number, number, number, number];
  assert.equal(progress.at(undefined, 0), 0);
  progress.at({ ray, target: 'a' }, 100);
  const half = progress.at({ ray, target: 'a' }, 100 + seekerFlight.lockTicks / 2);
  assert.equal(half, 0.5);
  assert.equal(progress.at({ ray, target: 'a' }, 100 + SIM_HZ * 9), 0.92);
  assert.equal(progress.at({ ray, target: 'a', locked: true }, 1000), 1);
  assert.ok(progress.at({ ray, target: 'b' }, 1001) < 0.1, 'a new target starts again');
});

test('the eye says a Seeker will go exactly when the room launches one', () => {
  const cases = [
    { name: 'ready', pilot: true, rounds: 3, held: seekerFlight.lockTicks + 1 },
    { name: 'ready', pilot: false, rounds: 3, held: seekerFlight.lockTicks + 1 },
    { name: 'tracking', pilot: true, rounds: 3, held: 5 },
    { name: 'searching', pilot: true, rounds: 3, held: 5, away: true },
    { name: 'far', pilot: true, rounds: 3, held: seekerFlight.lockTicks + 1, farther: 500 },
    { name: 'empty', pilot: true, rounds: 0, held: seekerFlight.lockTicks + 1 },
    { name: 'cooling', pilot: true, rounds: 3, held: seekerFlight.lockTicks + 1, again: true },
    { name: 'no-pilot', pilot: false, rounds: 3, held: seekerFlight.lockTicks + 1, grounded: true },
  ];
  const [tx, , tz] = rangeTargets[1].position;
  const robot: Vec3 = [tx, maps[mission('crew').map].terrain.heightAt(tx, tz) + 2, tz];
  for (const { name, pilot, rounds, held, away, again, grounded, farther = 0 } of cases) {
    const room = flyingRoom('ABCDE12345', 'shared', 'crew');
    const time = () => room.tick * STEP * 1000;
    const send = (id: string, message: Parameters<typeof room.handle>[1]) => room.handle(id, message, time());
    for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
      if (id === 'pilot' && !pilot) continue;
      room.join(id);
      send(id, { v, type: 'claim', seat: 'blue/' + role });
    }
    const craft = () => room.snapshot().aircraft[0];
    const inside = (room as unknown as { aircraft: Map<string, { crew: { ammo: { seeker: number } }; state: { position: Vec3; aero: { onRunway: boolean } } }> }).aircraft.get('blue')!;
    inside.crew.ammo.seeker = rounds;
    inside.state.position[2] += farther;
    let seq = 0;
    for (let i = 0; i < held; i++) {
      const { position, orientation, generation } = craft();
      if (pilot) send('pilot', { v, type: 'flight', seq: ++seq, generation, command: neutralFlight(0.5) });
      send('gunner', { v, type: 'aim', seq: ++seq, generation, command: { yaw: 0, pitch: 0 },
        seeker: seekerRay(position, orientation, aircraftDefinitions.bulwark.stations[1], away ? [position[0], 900, position[2] - 50] : robot) });
      room.step(time() + STEP * 1000);
    }
    if (grounded) inside.state.aero.onRunway = true;
    const pull = () => {
      const { crew, seeker, generation } = craft();
      const state = seekerState({ pilot: flownForGunner(pilotPresent(room.snapshot(), craft()), craft()), rounds: crew!.ammo.seeker,
        cooling: crew!.readyAt.seeker > room.tick }, seeker);
      send('gunner', { v, type: 'crew', seq: ++seq, generation, action: 'seeker' });
      return { state, launched: craft().crew!.ammo.seeker < crew!.ammo.seeker };
    };
    let result = pull();
    if (again) result = pull();
    assert.deepEqual(result, { state: name, launched: name === 'ready' }, name);
  }
});

test('a Seeker locks on a target or the marker over it, from close by to 650 m, and says when it is too far', () => {
  const station = aircraftDefinitions.bulwark.stations[1];
  for (const activity of ['crew', 'rotor-strike', 'outer-strike'] as const) {
    const range = new StrikeRange(activity, 0), marker = mission(activity).markerHeight!;
    const [x, y, z] = range['targets'].find(({ active, definition }) => active !== false && definition.kind !== 'air')!.position;
    const seek = (distance: number, aimed: number) => {
      const from: Vec3 = [x, y + 90, z + Math.sqrt(distance ** 2 - 90 ** 2)];
      const pose = { position: from, orientation: [0, 0, 0, 1] as [number, number, number, number], velocity: [0, 0, 0] as Vec3, throttle: 0.5, assist: true };
      range.seek('blue', pose, station, undefined, 0);
      range.seek('blue', pose, station, seekerRay(from, pose.orientation, station, [x, y + aimed, z]), 0);
      return range.seekerLock('blue')!;
    };
    for (const aimed of [2, marker]) {
      for (const distance of [140, 300, 450, 640]) {
        assert.ok(seek(distance, aimed).target, `${activity}: nothing at ${distance} m, aimed ${aimed} m up`);
      }
      assert.deepEqual(seek(900, aimed), { locked: false, far: true }, `${activity}: 900 m`);
    }
    assert.deepEqual(seek(300, 400), { locked: false }, 'the sky');
  }
});
