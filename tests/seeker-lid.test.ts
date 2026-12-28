import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from '@iwsdk/core';
import { flyingRoom, seekerRay } from './rooms.ts';
import { laserScopePlace, noseGrip, toolClip } from '../src/client/cockpit-layout.ts';
import { Haul } from '../src/client/haul.ts';
import { flownForGunner, pilotPresent } from '../src/client/seat-context.ts';
import { LockProgress, seekerState } from '../src/client/seeker-lock.ts';
import { lidHandle, lidHinge } from '../src/scene-assets/seeker-lid.scene-asset.ts';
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

// The Bulwark nose's Seeker lid ([ADR 85](../docs/adr/85-gunner-stations.md)).

const frame = 1 / 72;
// The lid's class needs a canvas for its letters.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { SeekerLid, lidLift } = await import('../src/client/seeker-lid.ts');
const { seekerLid } = await import('../src/scene-assets/seeker-lid.scene-asset.ts');
const { Group } = await import('@iwsdk/core');

/** The handle's place in the seat with the yoke at rest, and the way a hand carries it as the lid turns. */
const yokeAt = noseGrip('left', 0, new Vector3()).setX(0).add(new Vector3(0, -yokeGripHeight, 0));
const hinge = yokeAt.clone().add(new Vector3(...lidHinge));
const reach = Math.hypot(lidHandle[1], lidHandle[2]), start = Math.atan2(lidHandle[1], lidHandle[2]);
const onArc = (angle: number) => hinge.clone().add(new Vector3(0, reach * Math.sin(start + angle), reach * Math.cos(start + angle)));

function fitted() {
  const cockpit = new Group(), yoke = new Group();
  yoke.position.copy(yokeAt);
  cockpit.add(yoke);
  const lid = new SeekerLid(seekerLid.clone());
  const move = (count = 1) => {
    const changes: string[] = [];
    for (let i = 0; i < count; i++) {
      const change = lid.move(frame, yoke, cockpit);
      if (change) changes.push(change);
    }
    return changes;
  };
  move();
  return { lid, move };
}

test('the handle sits between the gloves and clear of every other thing to grab', () => {
  const { lid } = fitted();
  assert.ok(lid.handle.distanceTo(onArc(0)) < 1e-6);
  for (const side of ['left', 'right'] as const) {
    assert.ok(lid.handle.distanceTo(noseGrip(side, 0, new Vector3())) > 0.17, `${side} grip`);
  }
  const { x, z, folded, down } = laserScopePlace('bulwark', 'observer', false)!;
  for (const y of [folded, down - 0.32]) assert.ok(lid.handle.distanceTo(new Vector3(x, y, z)) > 0.25, 'the scope\'s handle');
  assert.equal(toolClip('seeker', 'bulwark', 'observer', false, new Vector3()), undefined, 'the handheld one is gone');
  assert.ok(toolClip('seeker', 'helicopter', 'observer', false, new Vector3()), 'the Kestrel keeps its own');
});

test('a hand that carries the handle round opens the lid under it, and the same way back shuts it', () => {
  const { lid, move } = fitted();
  const changes: string[] = [];
  let furthest = 0;
  lid.haul.grab(lid.along(onArc(0)));
  for (let i = 1; i <= 36; i++) {
    const hand = onArc(2.03 * i / 36);
    lid.haul.pull(lid.along(hand));
    changes.push(...move());
    if (lid.haul.hauling) furthest = Math.max(furthest, lid.handle.distanceTo(hand));
  }
  changes.push(...move(40));
  assert.deepEqual(changes, ['out']);
  assert.ok(lid.haul.open);
  assert.ok(furthest < 0.06, `the handle stays with the glove: ${furthest.toFixed(3)} m`);
  const back: string[] = [];
  lid.haul.grab(lid.along(onArc(2.03)));
  for (let i = 35; i >= 0; i--) {
    lid.haul.pull(lid.along(onArc(2.03 * i / 36)));
    back.push(...move());
  }
  back.push(...move(40));
  assert.deepEqual(back, ['away']);
  assert.equal(lid.haul.open, false);
});

test('a straight lift opens it too, and a nudge does not', () => {
  const lift = (height: number) => {
    const { lid, move } = fitted();
    lid.haul.grab(lid.along(onArc(0)));
    for (let i = 1; i <= 24; i++) {
      lid.haul.pull(lid.along(onArc(0).add(new Vector3(0, height * i / 24, 0))));
      move();
    }
    lid.haul.release();
    move(60);
    return lid.haul.open;
  };
  assert.equal(lift(0.18), true);
  assert.equal(lift(0.06), false);
});

test('the open screen faces the gunner\'s eye, below the view ahead', () => {
  const { lid, move } = fitted();
  lid.haul.send(true);
  move(60);
  const screen = lid['sign'].mesh, at = screen.getWorldPosition(new Vector3());
  const facing = new Vector3(0, 0, 1).transformDirection(screen.matrixWorld);
  assert.ok(facing.angleTo(at.clone().negate()) < 0.05, 'within 3 degrees');
  const top = Math.atan2(-lid.handle.y, -lid.handle.z) * 180 / Math.PI;
  assert.ok(top > 17, `its top edge is ${top.toFixed(1)} degrees below the horizon`);
});

test('the bar fills over the time a lock takes, and is full only when the room says so', () => {
  const progress = new LockProgress(), ray = [0, 0, 0, 0, 0, -1000] as [number, number, number, number, number, number];
  assert.equal(progress.at(undefined, 0), 0);
  progress.at({ ray, target: 'a' }, 100);
  const half = progress.at({ ray, target: 'a' }, 100 + seekerFlight.lockTicks / 2);
  assert.equal(half, 0.5);
  assert.equal(progress.at({ ray, target: 'a' }, 100 + SIM_HZ * 9), 0.92);
  assert.equal(progress.at({ ray, target: 'a', locked: true }, 1000), 1);
  assert.ok(progress.at({ ray, target: 'b' }, 1001) < 0.1, 'a new target starts again');
});

test('the lid says a Seeker will go exactly when the room launches one', () => {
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

test('one haul for both: a lid is a short lift', () => {
  assert.ok(lidLift < 0.25);
  const haul = new Haul(lidLift);
  haul.grab(0);
  haul.pull(-lidLift);
  assert.equal(haul.hauling, false, 'it catches at the end of the lift');
});
