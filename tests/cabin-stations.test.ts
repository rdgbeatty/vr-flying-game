import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Box3, Group, type Mesh, type Object3D, Quaternion, Raycaster, Vector3, type World } from '@iwsdk/core';
import { controlLocations, laserScopePlace } from '../src/client/cockpit-layout.ts';
import type { ScopeAim } from '../src/client/scope-aim.ts';
import { cockingHandle } from '../src/scene-assets/window-gun.scene-asset.ts';
import { dashSeeker, wingTurn } from '../src/scene-assets/dash-scope.scene-asset.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { POSITION_RANGE, POSITION_SCALE } from '../src/shared/crew-pose.ts';
import { radians } from '../src/shared/flight-math.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { flyingRoom } from './rooms.ts';
import { STEP } from '../src/shared/flight.ts';

// The fittings of the Kestrel's and the Portside's gunners ([ADR 85](../docs/adr/85-gunner-stations.md)): the scope and Seeker
// in the dash, the window gun with its cannon, and the gunship's eye.

const frame = 1 / 72;
// Their letters need a canvas.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { DashScope, dashHaul } = await import('../src/client/dash-scope.ts');
const { GunshipEye, eyeHaul } = await import('../src/client/gunship-eye.ts');
const { WindowGun, gunPivot } = await import('../src/client/window-gun.ts');
const { SeekerEye } = await import('../src/client/seeker-eye.ts');
const { dashScope } = await import('../src/scene-assets/dash-scope.scene-asset.ts');
const { gunshipEye } = await import('../src/scene-assets/gunship-eye.scene-asset.ts');
const { windowGun } = await import('../src/scene-assets/window-gun.scene-asset.ts');
const { seekerEye } = await import('../src/scene-assets/seeker-eye.scene-asset.ts');
const { fortress, portGun } = await import('../src/scene-assets/fortress.scene-asset.ts');
const { helicopter } = await import('../src/scene-assets/helicopter.scene-asset.ts');
const { trims } = await import('../src/look/trims.ts');

const world = undefined as unknown as World, ahead = new Vector3(0, 0, -1);
const stations = { helicopter: aircraftDefinitions.helicopter.stations[1], fortress: aircraftDefinitions.fortress.stations[1] };
type Kind = keyof typeof stations;

/** A gunner's scope in its aircraft at the world's origin, `travel` of the way out. */
function fitted(kind: Kind, mirror = false) {
  const aircraft = new Group(), cockpit = new Group(), station = stations[kind];
  cockpit.position.set(...station.eye);
  cockpit.rotation.y = station.heading;
  aircraft.add(cockpit);
  const scope = kind === 'helicopter' ? new DashScope(world, dashScope.clone()) : new GunshipEye(world, gunshipEye.clone());
  const place = laserScopePlace(kind, 'observer', mirror)!;
  const at = (travel: number) => {
    scope.haul.travel = scope.haul['goal'] = travel;
    scope.move(frame, cockpit, aircraft, place, undefined, ahead);
    cockpit.updateMatrixWorld(true);
    return scope.handle.clone();
  };
  at(0);
  return { scope, cockpit, aircraft, at, place };
}
const shoulder = (side: 1 | -1) => new Vector3(0.18 * side, -0.20, 0);
/** The free hand's side: left of the Kestrel's stick, and right of the Portside's gun, where the box is. */
const hand = (kind: Kind, mirror: boolean): 1 | -1 => (kind === 'helicopter') === mirror ? 1 : -1;
const inner = (shell: Object3D) => {
  const meshes: Mesh[] = [];
  shell.traverse((node) => { if ((node as Mesh).isMesh) meshes.push(node as Mesh); });
  return meshes;
};

test('a seated hand reaches every handle and grip of both scopes, away, half way and out', () => {
  for (const kind of ['helicopter', 'fortress'] as const) for (const mirror of [false, true]) {
    const { scope, at } = fitted(kind, mirror), from = shoulder(hand(kind, mirror));
    for (const travel of [0, 0.25, 0.5, 0.75, 1]) {
      const far = at(travel).distanceTo(from);
      assert.ok(far < 0.65, `${kind}: the handle is ${far.toFixed(3)} m from the shoulder at ${travel}`);
    }
    const near = Math.min(scope.grips.left.distanceTo(from), scope.grips.right.distanceTo(from));
    assert.ok(near < 0.62, `${kind}: the near grip is ${near.toFixed(3)} m from the shoulder`);
    const { side } = laserScopePlace(kind, 'observer', mirror)!;
    assert.equal(side, mirror ? -1 : 1);
    assert.equal(Math.sign(scope.handle.x), hand(kind, mirror), `${kind}: on the free hand's side`);
  }
});

test('the Kestrel\'s scope opens on one hinge: it never turns to a side, and its handle rises straight', () => {
  for (const mirror of [false, true]) {
    const { cockpit, at } = fitted('helicopter', mirror), head = cockpit.getObjectByName('Scope head')!;
    const turn = wingTurn * (mirror ? -1 : 1), across = new Vector3(Math.cos(turn), 0, -Math.sin(turn)), right = new Vector3(), first = at(0);
    let last = -Infinity;
    for (let travel = 0; travel <= 1.0001; travel += 0.05) {
      const handle = at(travel);
      right.setFromMatrixColumn(head.matrixWorld, 0);
      assert.ok(right.angleTo(across) < 1e-6, `at ${travel.toFixed(2)} the head has turned ${(right.angleTo(across) / radians(1)).toFixed(2)} degrees`);
      assert.ok(Math.abs(handle.clone().sub(first).dot(across)) < 1e-6, 'nor does the handle move to a side');
      assert.ok(handle.y > last, 'and it only rises');
      last = handle.y;
    }
  }
});

test('up, each picture faces the gunner\'s eye', () => {
  for (const [kind, most] of [['helicopter', 8], ['fortress', 20]] as const) for (const mirror of [false, true]) {
    const { cockpit, at } = fitted(kind, mirror);
    at(1);
    const glass = cockpit.getObjectByName('Scope picture')!, eye = cockpit.getWorldPosition(new Vector3());
    const middle = glass.getWorldPosition(new Vector3()), facing = new Vector3(0, 0, 1).transformDirection(glass.matrixWorld);
    const off = facing.angleTo(eye.sub(middle)) / radians(1);
    assert.ok(off < most, `${kind}: ${off.toFixed(1)} degrees off`);
  }
});

/** Hauls a fitting along where its own handle goes, and returns how far the handle gets from the hand. */
function carry(kind: Kind, mirror: boolean, from: number, to: number) {
  const { scope, cockpit, aircraft, place, at } = fitted(kind, mirror), way = fitted(kind, mirror), changes: string[] = [];
  at(from);
  if (from) scope.haul.send(true);
  const step = () => { const change = scope.move(frame, cockpit, aircraft, place, undefined, ahead); if (change) changes.push(change); };
  for (let i = 0; i < 40; i++) step();
  changes.length = 0;
  scope.haul.grab(scope.along(scope.handle));
  let furthest = 0;
  for (let i = 1; i <= 36; i++) {
    const palm = way.at(from + (to - from) * i / 36);
    scope.haul.pull(scope.along(palm));
    step();
    if (scope.haul.hauling) furthest = Math.max(furthest, scope.handle.distanceTo(palm));
  }
  scope.haul.release();
  for (let i = 0; i < 60; i++) step();
  return { changes, furthest, open: scope.haul.open };
}

test('a hand carries each scope out and puts it away again', () => {
  assert.ok(dashHaul > 0.12 && dashHaul < 0.16, `a short lift in the dash: ${dashHaul}`);
  assert.ok(eyeHaul > 0.5 && eyeHaul < 0.6, `and a long haul out of the box: ${eyeHaul}`);
  for (const kind of ['helicopter', 'fortress'] as const) for (const mirror of [false, true]) {
    const out = carry(kind, mirror, 0, 1);
    assert.deepEqual([out.changes, out.open], [['out'], true], kind);
    assert.ok(out.furthest < 0.12, `${kind}: the handle gets ${out.furthest.toFixed(3)} m from the glove`);
    const away = carry(kind, mirror, 1, 0);
    assert.deepEqual([away.changes, away.open], [['away'], false], kind);
    assert.deepEqual(carry(kind, mirror, 0, 0.3).changes, ['away'], `${kind}: a small pull goes back`);
  }
});

test('the Portside\'s beam leaves the ball outside the window, and sees all of the left side and none of the cabin', () => {
  const { cockpit, aircraft, scope, at } = fitted('fortress');
  at(1);
  const ball = cockpit.getObjectByName('Eye ball')!, lens = ball.getWorldPosition(new Vector3());
  const outside = inner(fortress.getObjectByName('Cabin shell')!);
  const ray = new Raycaster(lens, new Vector3(-1, 0, 0), 0, 30);
  assert.deepEqual(ray.intersectObjects(outside).map(({ object }) => object.name), [], 'nothing between it and the left horizon');
  const local = cockpit.worldToLocal(lens.clone());
  for (const axis of ['x', 'y', 'z'] as const) assert.ok(Math.abs(local[axis]) <= POSITION_RANGE / POSITION_SCALE, 'the wire format reaches it');
  const aim = scope['aim'] as ScopeAim, still = { yaw: 0, pitch: 0 }, facing = aircraft.quaternion;
  const reaches = (x: number, y: number, z: number) => {
    aim.begin(new Vector3(x, y, z));
    aim.update(frame, lens, facing, still, radians(5));
    return !aim.limited;
  };
  for (const [name, x, y, z] of [['left', -1, 0, 0], ['ahead and left', -0.5, -0.1, -0.9], ['behind and left', -0.5, -0.1, 0.9], ['below', -0.2, -1, 0]] as const) {
    assert.ok(reaches(x, y, z), name);
  }
  for (const [name, x, y, z] of [['through the cabin', 1, 0, 0], ['up over the wing', 0.1, 1, 0]] as const) assert.ok(!reaches(x, y, z), name);
});

test('nothing in the Portside\'s cabin touches the box, or the screen on its way up', () => {
  const cabin = fortress.getObjectByName('Cabin')!;
  fortress.updateMatrixWorld(true);
  const walls = inner(cabin), at = new Vector3(), next = new Vector3(), ray = new Raycaster();
  const touching: string[] = [];
  for (const mirror of [false, true]) {
    const { cockpit, at: move } = fitted('fortress', mirror);
    for (const travel of [0, 0.25, 0.5, 0.75, 1]) {
      move(travel);
      for (const name of ['Eye foot', 'Eye lid']) {
        const part = cockpit.getObjectByName(name)!;
        part.traverse((node) => {
          const mesh = node as Mesh;
          if (!mesh.isMesh || 'isInstancedMesh' in mesh || mesh.name === 'Scope picture') return;
          mesh.geometry.computeBoundingBox();
          const { min, max } = mesh.geometry.boundingBox as Box3;
          const corners = [[min.x, min.y, min.z], [max.x, min.y, min.z], [min.x, max.y, min.z], [min.x, min.y, max.z], [max.x, max.y, max.z]] as const;
          at.set(...corners[0]).applyMatrix4(mesh.matrixWorld);
          for (const corner of corners.slice(1)) {
            next.set(...corner).applyMatrix4(mesh.matrixWorld);
            const length = next.distanceTo(at);
            ray.set(at, next.clone().sub(at).normalize());
            ray.far = length;
            const [hit] = ray.intersectObjects(walls, false);
            // It stands on the deck.
            if (hit && hit.point.y > stations.fortress.eye[1] - 1.10) touching.push(`${mirror ? 'mirrored ' : ''}${mesh.name || name} touches ${hit.object.name || 'the cabin'} at ${hit.point.toArray().map((n) => n.toFixed(2))}, ${travel}`);
          }
        });
      }
    }
  }
  assert.deepEqual([...new Set(touching)], []);
});

test('the Kestrel\'s Seeker, scope and stick are far enough apart to pick, whatever is up', () => {
  const { helicopter: station } = stations;
  assert.equal(station.role, 'observer');
  for (const mirror of [false, true]) {
    const side = mirror ? -1 : 1, { scope, cockpit, at } = fitted('helicopter', mirror), foot = new Group();
    foot.position.set(dashSeeker[0] * side, dashSeeker[1], dashSeeker[2]);
    cockpit.add(foot);
    const eye = new SeekerEye(world, seekerEye.clone(), trims.helicopter);
    const stick = controlLocations.aim.clone();
    stick.x *= side;
    for (const [up, awake] of [[0, 0], [1, 0], [0, 1]] as const) {
      at(up);
      eye.haul.travel = eye.haul['goal'] = awake;
      eye.move(frame, foot, cockpit);
      assert.ok(eye.handle.distanceTo(scope.handle) > 0.12, `the handles are ${eye.handle.distanceTo(scope.handle).toFixed(3)} m apart`);
      assert.ok(eye.handle.distanceTo(stick) > 0.20 && scope.handle.distanceTo(stick) > 0.25, 'and clear of the stick');
      if (awake) assert.ok(eye.drop.distanceTo(scope.handle) > 0.12, `DROP LOCK is ${eye.drop.distanceTo(scope.handle).toFixed(3)} m from the scope's handle`);
      if (up) for (const grip of [scope.grips.left, scope.grips.right]) assert.ok(grip.distanceTo(eye.handle) > 0.14, `a grip is ${grip.distanceTo(eye.handle).toFixed(3)} m from the Seeker's handle`);
    }
  }
  assert.ok(helicopter.getObjectByName('Cabin'));
});

function gunIn() {
  const cockpit = new Group(), gun = new WindowGun(windowGun.clone());
  const move = (yaw = 0, pitch = 0, count = 1) => {
    const changes: string[] = [];
    for (let i = 0; i < count; i++) {
      const change = gun.move(frame, cockpit, yaw, pitch);
      if (change) changes.push(change);
    }
    return changes;
  };
  move();
  return { gun, move, cockpit };
}

test('the window gun turns about the aircraft\'s own pivot, and its grips say where they hold it', () => {
  const { position } = aircraftDefinitions.fortress.aimMount, { eye, heading } = stations.fortress;
  const pivot = gunPivot.clone().applyAxisAngle(new Vector3(0, 1, 0), heading).add(new Vector3(...eye));
  assert.ok(pivot.distanceTo(new Vector3(...position)) < 1e-9);
  const { gun, move } = gunIn(), rest = { yaw: 0, pitch: 0 }, now = { yaw: 0, pitch: 0 };
  for (const side of ['left', 'right'] as const) {
    move(0, 0);
    gun.bearing(side, gun.grips[side], rest);
    for (const [yaw, pitch] of [[0.4, 0], [-0.7, 0], [0, 0.3], [0, -0.35], [0.4, -0.25]] as const) {
      move(yaw, pitch);
      gun.bearing(side, gun.grips[side], now);
      assert.ok(Math.abs(now.yaw - rest.yaw - yaw) < 1e-3 && Math.abs(now.pitch - rest.pitch - pitch) < 1e-3,
        `${side} grip at ${yaw}, ${pitch} says ${(now.yaw - rest.yaw).toFixed(3)}, ${(now.pitch - rest.pitch).toFixed(3)}`);
    }
  }
});

test('a hand reaches both grips wherever the gun points, and the cocking handle unless it is swung far to the left', () => {
  const { gun, move } = gunIn(), { yawLimit, pitchLimit } = aircraftDefinitions.fortress.aimMount;
  for (const yaw of [-0.8, -0.2, 0, 0.8]) for (const pitch of [-0.6, 0, 0.3]) for (const loaded of [0, 1]) {
    gun.haul.travel = gun.haul['goal'] = loaded;
    move(yaw * yawLimit, pitch * pitchLimit);
    for (const [name, point, side] of [['left grip', gun.grips.left, -1], ['right grip', gun.grips.right, 1], ['handle', gun.handle, 1]] as const) {
      const far = point.distanceTo(shoulder(side));
      if (name === 'handle' && yaw < -0.5) continue;
      assert.ok(far < (name === 'handle' && yaw < 0 ? 0.70 : 0.65), `${name} is ${far.toFixed(3)} m away at ${yaw}, ${pitch}`);
    }
  }
});

test('the plate faces the gunner, and hides nothing the guns themselves do not', () => {
  const { move, cockpit } = gunIn(), { pitchLimit } = aircraftDefinitions.fortress.aimMount;
  const guns = portGun.clone(), swivel = guns.getObjectByName('Turret swivel')!, plate = cockpit.getObjectByName('Gun plate')!, corner = new Vector3();
  const height = (part: Object3D, inside: (at: Vector3) => boolean) => {
    let highest = -Infinity;
    part.updateWorldMatrix(true, true);
    for (const { geometry, matrixWorld } of inner(part)) for (let i = 0; i < geometry.attributes.position.count; i++) {
      corner.fromBufferAttribute(geometry.attributes.position as never, i).applyMatrix4(matrixWorld);
      if (inside(corner)) highest = Math.max(highest, Math.asin(corner.y / corner.length()));
    }
    return highest / radians(1);
  };
  guns.position.copy(gunPivot);
  for (const pitch of [-1, -0.5, 0, 0.5]) {
    move(0, pitch * pitchLimit);
    swivel.rotation.x = pitch * pitchLimit;
    const top = height(plate, () => true), gunTop = height(guns, ({ x }) => Math.abs(x) < 0.12);
    assert.ok(top < gunTop + (pitch < -0.8 ? 3 : 0.5), `at ${pitch} the plate reaches ${top.toFixed(1)} degrees and the guns ${gunTop.toFixed(1)}`);
  }
  move();
  cockpit.updateMatrixWorld(true);
  const facing = new Vector3(0, 0, 1).transformDirection(plate.matrixWorld);
  assert.ok(facing.angleTo(plate.getWorldPosition(new Vector3()).negate()) < radians(4));
});

test('hauling the cocking handle back loads the cannon, and pushing it forward unloads it, wherever the gun points', () => {
  for (const [yaw, pitch] of [[0, 0], [0.5, -0.3], [-0.5, 0.2]] as const) {
    const { gun, move } = gunIn(), length = cockingHandle.loaded - cockingHandle.guns;
    const back = new Vector3(0, 0, 1).applyQuaternion(new Quaternion()).applyAxisAngle(new Vector3(1, 0, 0), pitch).applyAxisAngle(new Vector3(0, 1, 0), -yaw);
    move(yaw, pitch);
    const pull = (metres: number) => {
      const changes: string[] = [], from = gun.handle.clone();
      gun.haul.grab(gun.along(from));
      for (let i = 1; i <= 20; i++) {
        gun.haul.pull(gun.along(from.clone().addScaledVector(back, metres * i / 20)));
        changes.push(...move(yaw, pitch));
      }
      gun.haul.release();
      return [...changes, ...move(yaw, pitch, 60)];
    };
    assert.deepEqual(pull(0.03), ['away'], 'a short pull springs back');
    assert.deepEqual(pull(length), ['out']);
    assert.deepEqual(pull(-length), ['away']);
  }
});

test('the plate and triggers say what fires, and the triggers are ready only while it will go', () => {
  const { gun, move, cockpit } = gunIn(), named = (name: string) => cockpit.getObjectByName(name)!.visible;
  const crew = { weapon: 'turret', ammo: { turret: 90, glide: 0, burst: 7, laser: 2, seeker: 0 }, readyAt: { turret: 0, glide: 0, burst: 0, laser: 0, seeker: 0 } } as
    unknown as Parameters<typeof gun.show>[0];
  const word = () => {
    gun.showHands(frame, 'idle', 'idle', 'idle', false, false);
    return [named('Trigger word guns'), named('Trigger word cannon')];
  };
  gun.show(crew, 100, true);
  assert.deepEqual([named('guns on'), named('cannon on'), gun.ready], [true, false, true]);
  assert.deepEqual(word(), [true, false]);
  gun.show({ ...crew, readyAt: { ...crew.readyAt, burst: 130 } }, 100, true);
  assert.equal(gun.ready, true, 'the guns do not wait for the cannon');
  gun.show({ ...crew, ammo: { ...crew.ammo, turret: 0 } }, 100, true);
  assert.equal(gun.ready, false, 'the guns are empty');
  gun.show(crew, 100, true, true);
  assert.equal(gun.ready, false, 'the airframe is in the way');
  gun.haul.send(true);
  move(0, 0, 60);
  gun.show(crew, 100, true);
  assert.deepEqual([named('guns on'), named('cannon on'), named('guns off'), gun.ready], [false, true, true, true]);
  assert.deepEqual(word(), [false, true]);
  gun.show({ ...crew, readyAt: { ...crew.readyAt, burst: 130 } }, 100, true);
  assert.equal(gun.ready, false, 'not while it cools');
  gun.show({ ...crew, ammo: { ...crew.ammo, burst: 0 } }, 100, true);
  assert.equal(gun.ready, false, 'nor when it is empty');
  gun.show(crew, 100, false);
  assert.equal(gun.ready, false, 'nor without a pilot');
});

test('the room loads the cannon and the guns by name, as often as it is asked', () => {
  const room = flyingRoom('ABCDE12345', 'fortress', 'crew'), time = () => room.tick * STEP * 1000;
  const send = (id: string, message: Parameters<typeof room.handle>[1]) => room.handle(id, message, time());
  for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
    room.join(id);
    send(id, { v, type: 'claim', seat: 'blue/' + role });
  }
  const craft = () => room.snapshot().aircraft[0];
  let seq = 0;
  const act = (action: 'cannon' | 'guns') => send('gunner', { v, type: 'crew', seq: ++seq, generation: craft().generation, action });
  assert.equal(craft().crew!.weapon, 'turret');
  for (const [action, weapon] of [['cannon', 'burst'], ['cannon', 'burst'], ['guns', 'turret'], ['guns', 'turret'], ['cannon', 'burst']] as const) {
    act(action);
    assert.equal(craft().crew!.weapon, weapon);
  }
});
