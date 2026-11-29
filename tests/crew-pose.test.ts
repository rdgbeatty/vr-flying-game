import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Quaternion, Vector3 } from '@iwsdk/core';
import { flyingRoom, type Preset } from './rooms.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import {
  POSE_TIMEOUT_MS, POSITION_SCALE, quantizePose, ROTATION_SCALE, showsCrewmate, type CrewPose, type QuantizedPose,
} from '../src/shared/crew-pose.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type AircraftSnapshot } from '../src/shared/protocol.ts';
import type { Activity } from '../src/shared/strike.ts';
import { crewFigure, crewForearm, crewUpperArm } from '../src/scene-assets/crew-figure.scene-asset.ts';
import { CrewFigure } from '../src/client/crew-figure.ts';

const turned = new Quaternion().setFromAxisAngle(new Vector3(0.3, 1, 0.2).normalize(), 0.9);
const head = quantizePose(0.03, -0.02, 0.05, turned.x, turned.y, turned.z, turned.w);
const pose: CrewPose = { head, right: quantizePose(0.22, -0.38, -0.39, 0, 0, 0, 1) };

test('quantized crew poses round-trip through flight and aim messages', () => {
  const rotation = new Quaternion(-turned.x, -turned.y, -turned.z, -turned.w);
  // q and -q encode the same way, so the encoding is unique.
  assert.deepEqual(quantizePose(0.03, -0.02, 0.05, rotation.x, rotation.y, rotation.z, rotation.w), head);
  const aim = readClientMessage(JSON.stringify({ v, type: 'aim', seq: 1, generation: 0, command: { yaw: 0, pitch: 0 }, pose }));
  assert.ok(aim?.type === 'aim');
  assert.deepEqual(aim.pose, pose);
  const flight = readClientMessage(JSON.stringify({ v, type: 'flight', seq: 2, generation: 0, command: neutralFlight(0.5), pose }));
  assert.ok(flight?.type === 'flight');
  assert.deepEqual(flight.pose, pose);
  const [x, y, z, qx, qy, qz, qw] = aim.pose!.head;
  assert.deepEqual([x, y, z].map((value) => value / POSITION_SCALE), [0.03, -0.02, 0.05]);
  const decoded = new Quaternion(qx, qy, qz, qw).normalize();
  assert.ok(decoded.angleTo(turned) < 0.02, `rotation error ${decoded.angleTo(turned)} rad`);
  // Far positions clamp to the reach limit rather than failing.
  assert.equal(quantizePose(4, -4, 0, 0, 0, 0, 1)[0], 150);

  const read = (value: unknown) => readClientMessage(JSON.stringify({ v, type: 'aim', seq: 3, generation: 0,
    command: { yaw: 0, pitch: 0 }, pose: value }));
  const bad: QuantizedPose = [0, 0, 0, 0, 0, 0, ROTATION_SCALE];
  for (const value of [
    null, [], { left: head }, { head: head.slice(0, 6) }, { head: [151, 0, 0, 0, 0, 0, 100] },
    { head: [0.5, 0, 0, 0, 0, 0, 100] }, { head: [0, 0, 0, 0, 0, 0, 50] }, { head: bad, right: [0, 0, 0, 0, 0, 0, 0] },
  ]) assert.equal(read(value), null, JSON.stringify(value));
  assert.ok(read({ head: bad }));
});

function crew(preset: Preset, activity: Activity, seats: Record<string, string>) {
  const room = flyingRoom('ABCDE12345', preset, activity, 'standard');
  let now = 0;
  let seq = 0;
  for (const [player, seat] of Object.entries(seats)) {
    room.join(player);
    assert.equal(room.handle(player, { v, type: 'claim', seat }, now), undefined);
  }
  const role = (player: string) => seats[player].split('/')[1];
  const send = (player: string, value = pose) => {
    const generation = room.snapshot().aircraft.find((craft) => craft.id === seats[player].split('/')[0])!.generation;
    room.handle(player, role(player) === 'pilot' ?
      { v, type: 'flight', seq: ++seq, generation, command: neutralFlight(0.5), pose: value } :
      { v, type: 'aim', seq: ++seq, generation, command: { yaw: 0, pitch: 0 }, pose: value }, now);
  };
  const step = (ms: number) => {
    for (const end = now + ms; now < end;) room.step(now += STEP * 1000);
  };
  const poses = () => room.snapshot().aircraft.map((craft) => craft.poses);
  return { room, send, step, poses, idle: (player: string) => room.handle(player, { v, type: 'idle', seq: ++seq }, now) };
}

test('crew poses reach only the crewmate in the same cabin', (t) => {
  assert.deepEqual(Object.keys(aircraftDefinitions).filter((archetype) => showsCrewmate(archetype as never)),
    ['bulwark', 'fortress', 'helicopter']);

  const bulwark = crew('shared', 'crew', { a: 'blue/pilot', b: 'blue/observer' });
  const before = JSON.stringify(bulwark.room.snapshot()).length;
  bulwark.send('b');
  assert.deepEqual(bulwark.poses(), [{ observer: pose }]);
  bulwark.send('a', { head });
  assert.deepEqual(bulwark.poses(), [{ pilot: { head }, observer: pose }]);
  const full: CrewPose = { head, left: head, right: head };
  bulwark.send('a', full);
  bulwark.send('b', full);
  const grown = JSON.stringify(bulwark.room.snapshot()).length - before;
  t.diagnostic(`a snapshot grows by ${grown} bytes with both crew poses, head and hands (from ${before})`);
  assert.ok(grown < 300, `${grown} bytes`);

  // A pose is dropped when it goes stale, when the player idles and when they leave the seat.
  bulwark.step(POSE_TIMEOUT_MS + 100);
  assert.deepEqual(bulwark.poses(), [undefined]);
  bulwark.send('a');
  bulwark.idle('a');
  assert.deepEqual(bulwark.poses(), [undefined]);
  bulwark.send('b');
  bulwark.room.handle('b', { v, type: 'release' }, 0);
  bulwark.room.handle('b', { v, type: 'claim', seat: 'blue/observer' }, 0);
  assert.deepEqual(bulwark.poses(), [undefined]);

  // Wingmen in single-seaters, a gunner alone with the autopilot, and the sealed Lantern ball relay nothing.
  const wingmen = crew('separate', 'flight', { a: 'blue/pilot', b: 'orange/pilot' });
  wingmen.send('a');
  wingmen.send('b');
  assert.deepEqual(wingmen.poses(), [undefined, undefined]);
  const alone = crew('shared', 'crew', { b: 'blue/observer' });
  alone.send('b');
  assert.deepEqual(alone.poses(), [undefined]);
  const ball = crew('bomber', 'defense', { a: 'blue/pilot', b: 'blue/observer' });
  ball.send('a');
  ball.send('b');
  assert.deepEqual(ball.poses(), [undefined]);
  const gunship = crew('fortress', 'escort', { a: 'blue/pilot', b: 'blue/observer' });
  gunship.send('b');
  assert.deepEqual(gunship.poses(), [{ observer: pose }]);
});

function figure() {
  const model = crewFigure.clone(true) as Group;
  return { model, view: new CrewFigure(model), part: (name: string) => model.getObjectByName(name)! };
}

function frame(poses?: AircraftSnapshot['poses'], aim = { yaw: 0, pitch: 0 }) {
  return { aim, ...(poses ? { poses } : {}) } as AircraftSnapshot;
}

test('a tracked crewmate figure follows the head and reaches each tracked hand', () => {
  const { model, view, part } = figure();
  const aircraft = new Group();
  const definition = aircraftDefinitions.helicopter;
  const station = definition.stations[0];
  const grip = new Vector3(0.20, -0.30, -0.40);
  const tracked: CrewPose = { head, right: quantizePose(grip.x, grip.y, grip.z, 0, 0, 0, 1) };
  view.render(aircraft, definition, station, frame({ pilot: tracked }), frame({ pilot: tracked }), 0.5);
  assert.equal(model.parent, aircraft);
  assert.deepEqual(model.position.toArray(), station.eye);
  const helmet = part('Crew helmet');
  assert.ok(helmet.position.distanceTo(new Vector3(0.03, -0.02, 0.05)) < 1e-6);
  assert.ok(helmet.quaternion.angleTo(turned) < 0.02);
  assert.ok(part('Crew glove R').visible);
  assert.ok(part('Crew glove R').position.distanceTo(grip) < 1e-6);
  // The left hand is not tracked, so it is not drawn.
  assert.equal(part('Crew glove L').visible, false);
  assert.equal(part('Crew upper arm L').visible, false);

  // The arm runs from the shoulder through an elbow of the right lengths to the wrist behind the grip.
  const upper = part('Crew upper arm R');
  const lower = part('Crew forearm R');
  assert.ok(Math.abs(upper.scale.z - crewUpperArm) < 1e-6);
  assert.ok(Math.abs(lower.scale.z - crewForearm) < 1e-6);
  const elbow = new Vector3(0, 0, 1).applyQuaternion(upper.quaternion).multiplyScalar(upper.scale.z).add(upper.position);
  assert.ok(elbow.distanceTo(lower.position) < 1e-6);
  const wrist = new Vector3(0, 0, 1).applyQuaternion(lower.quaternion).multiplyScalar(lower.scale.z).add(lower.position);
  assert.ok(wrist.distanceTo(new Vector3(grip.x, grip.y, grip.z + 0.075)) < 0.01);
  assert.ok(elbow.y < upper.position.y, 'the elbow hangs below the shoulder');

  // Draw calls: one per mesh after merging by material. A figure with both hands costs 13; none while hidden.
  let meshes = 0;
  model.traverse((node) => { if ((node as { isMesh?: boolean }).isMesh) meshes++; });
  assert.equal(meshes, 13);

  view.hide();
  assert.equal(model.visible, false);
});

test('a crewmate without tracked poses is posed at the controls, a gunner looking along the aim', () => {
  const { model, view, part } = figure();
  const aircraft = new Group();
  const definition = aircraftDefinitions.fortress;
  const [pilot, gunner] = definition.stations;
  view.render(aircraft, definition, pilot, frame(), frame(), 0);
  assert.equal(part('Crew helmet').quaternion.angleTo(new Quaternion()), 0);
  assert.ok(part('Crew glove L').visible && part('Crew glove R').visible);

  // A gunner aiming 0.5 rad right of the window turns their head right.
  view.render(aircraft, definition, gunner, frame(undefined, { yaw: 0.4, pitch: 0 }), frame(undefined, { yaw: 0.6, pitch: 0 }), 0.5);
  const look = new Vector3(0, 0, -1).applyQuaternion(part('Crew helmet').quaternion);
  assert.ok(Math.abs(Math.atan2(look.x, -look.z) - 0.5) < 1e-6);
});
