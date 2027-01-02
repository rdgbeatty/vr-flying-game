import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, type Mesh, type MeshBasicMaterial, Quaternion, Raycaster, Vector3, type World } from '@iwsdk/core';
import { laserScopePlace } from '../src/client/cockpit-layout.ts';
import { ScopeAim, scopeAhead } from '../src/client/scope-aim.ts';
import { orientationFromEuler, radians } from '../src/shared/flight-math.ts';

// The RECENTER key of the laser scope ([ADR 85](../docs/adr/85-gunner-stations.md)): the beam goes ahead of the aircraft and
// stays there until a hand takes a grip.

// Its letters need a canvas.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { RoofScope } = await import('../src/client/laser-scope.ts');
const { DashScope } = await import('../src/client/dash-scope.ts');
const { GunshipEye } = await import('../src/client/gunship-eye.ts');
const { laserScope } = await import('../src/scene-assets/laser-scope.scene-asset.ts');
const { dashScope, gunnerDash } = await import('../src/scene-assets/dash-scope.scene-asset.ts');
const { gunshipEye } = await import('../src/scene-assets/gunship-eye.scene-asset.ts');
const { dialReach } = await import('../src/scene-assets/recenter-key.ts');

const frame = 1 / 72, view = radians(5), still = { yaw: 0, pitch: 0 }, height = 80, speed = 45;
const attitude = (pitch: number, yaw: number, roll: number) => new Quaternion(...orientationFromEuler(pitch, yaw, roll));
const ahead = (facing: Quaternion) => new Vector3(0, -Math.sin(scopeAhead), -Math.cos(scopeAhead)).applyQuaternion(facing);
const off = (aim: ScopeAim, wanted: Vector3) => aim.direction.angleTo(wanted) / radians(1);

/** An aircraft over flat ground with the scope out. */
function flight(facing = new Quaternion()) {
  const aim = new ScopeAim(), lens = new Vector3(0, height, 0);
  let fastest = 0;
  const last = new Vector3();
  const fly = (seconds: number, { held = false, steer = still, turn = facing } = {}) => {
    for (let i = 0; i < Math.round(seconds / frame); i++) {
      lens.add(new Vector3(0, 0, -speed * frame).applyQuaternion(turn).setY(0));
      last.copy(aim.direction);
      aim.update(frame, lens, turn, steer, view, 1, held);
      fastest = Math.max(fastest, last.angleTo(aim.direction));
      const down = -aim.direction.y, struck = down > 0.04;
      aim.track(lens, struck ? lens.y / down : 2000, struck);
    }
  };
  aim.recenter(true);
  return { aim, lens, fly, fastest: () => fastest };
}

test('as the scope locks out the beam is ahead of the aircraft, and it turns with the aircraft', () => {
  const { aim, fly } = flight();
  fly(frame);
  assert.ok(off(aim, ahead(new Quaternion())) < 1e-4, 'ahead at once');
  for (const [pitch, yaw, roll] of [[0, 0, 0], [0.1, 1.2, 0], [-0.3, -2, 0.5], [0, 3, -0.9]] as const) {
    const turn = attitude(pitch, yaw, roll);
    fly(1, { turn });
    assert.ok(off(aim, ahead(turn)) < 1e-4, `${off(aim, ahead(turn)).toFixed(3)} degrees off at ${pitch}, ${yaw}, ${roll}`);
    assert.ok(aim.up.y > 0.8, 'with a level picture');
  }
  fly(5);
  assert.ok(off(aim, ahead(new Quaternion())) < 1e-4, 'it takes no spot on the ground by itself');
  assert.equal(aim.lost, false);
});

test('a hand on a grip holds the spot the beam is on, and steers from there', () => {
  const { aim, lens, fly } = flight();
  fly(1);
  fly(frame, { held: true });
  const spot = lens.clone().addScaledVector(aim.direction, lens.y / -aim.direction.y);
  fly(2, { held: true });
  assert.ok(off(aim, spot.clone().sub(lens)) < 0.1, 'held');
  fly(2);
  assert.ok(off(aim, spot.clone().sub(lens)) < 0.1, 'and after the hand lets go');
  const x = aim.direction.x;
  fly(0.5, { held: true, steer: { yaw: 0.6, pitch: 0 } });
  assert.ok(aim.direction.x > x + 0.02, 'a push steers it');
});

test('a press brings a lost beam ahead in a quick swing, even with a hand on a grip', () => {
  for (const held of [false, true]) {
    const { aim, fly, fastest } = flight();
    fly(0.5, { held: true });
    assert.equal(aim.lost, false, 'not lost ahead');
    fly(14, { held });
    assert.ok(aim.local.z > 0.5 && aim.lost, 'left behind');
    aim.recenter();
    fly(0.15, { held });
    const part = off(aim, ahead(new Quaternion()));
    assert.ok(part > 5 && part < 150, `part of the way after 0.15 s: ${part.toFixed(0)} degrees to go`);
    assert.ok(fastest() < radians(25), 'it swings rather than jumps');
    fly(0.2, { held });
    assert.ok(off(aim, ahead(new Quaternion())) < 2, 'there in a third of a second');
    assert.equal(aim.lost, false);
    assert.equal(aim.centred, !held, held ? 'the hand on the grip has it again' : 'it stays ahead');
  }
});

test('a push does nothing while the beam swings ahead', () => {
  const { aim, fly } = flight();
  fly(10, { held: true });
  aim.recenter();
  fly(0.25, { held: true, steer: { yaw: 1, pitch: 1 } });
  assert.ok(aim.centred && Math.abs(aim.direction.x) < 0.05);
});

test('the Portside\'s beam reaches ahead too, and is not lost out to the side', () => {
  const lean = radians(25), aim = new ScopeAim([-Math.cos(lean), -Math.sin(lean), 0], 0), lens = new Vector3(0, height, 0), level = new Quaternion();
  aim.recenter(true);
  aim.update(frame, lens, level, still, view);
  assert.ok(off(aim, ahead(level)) < 1e-4 && !aim.limited);
  for (const [name, x, y, z, lost] of [['left', -1, -0.3, 0, false], ['a little behind', -1, -0.3, 0.1, false], ['well behind', -0.5, -0.2, 0.8, true]] as const) {
    aim.begin(new Vector3(x, y, z));
    aim.update(frame, lens, level, still, view);
    assert.equal(aim.lost, lost, name);
  }
});

const kinds = ['bulwark', 'helicopter', 'fortress'] as const, world = undefined as unknown as World;
function fitted(kind: typeof kinds[number], mirror = false) {
  const aircraft = new Group(), cockpit = new Group(), place = laserScopePlace(kind, 'observer', mirror)!;
  aircraft.add(cockpit);
  const scope = kind === 'bulwark' ? new RoofScope(world, laserScope.clone()) : kind === 'helicopter' ? new DashScope(world, dashScope.clone()) :
    new GunshipEye(world, gunshipEye.clone());
  const at = (travel: number) => {
    scope.haul.travel = scope.haul['goal'] = travel;
    const change = scope.move(frame, cockpit, aircraft, place);
    cockpit.updateMatrixWorld(true);
    return change;
  };
  const named = (name: string) => cockpit.getObjectByName(name)!;
  return { scope, cockpit, at, named };
}

test('the key goes in, brings back the usual zoom, and lights only for a lost beam or a hand', () => {
  for (const kind of kinds) {
    const { scope, at, named } = fitted(kind), fingers = (near: boolean) => {
      scope.showFingers(frame, false, false, false, false, near);
      return (named('Scope recenter key') as Mesh).material;
    };
    at(0);
    const resting = fingers(false);
    scope.pressRecenter();
    assert.equal(scope.aim.centred, false, 'put away, it does nothing');
    scope.haul.send(true);
    for (let i = 0; i < 60; i++) { scope.move(frame, scope['root'].parent!, new Group(), laserScopePlace(kind, 'observer', false)!); }
    assert.ok(scope.haul.open && scope.aim.centred, `${kind}: it starts ahead`);
    assert.equal(fingers(false), resting);
    assert.notEqual(fingers(true), resting, 'a hand at it lights it');
    scope.aim.begin(new Vector3(-0.3, -0.3, 0.9));
    scope.aim.update(frame, new Vector3(0, 80, 0), new Quaternion(), still, view);
    assert.notEqual(fingers(false), resting, 'so does a lost beam');
    scope.pressZoom('zoom-in');
    const out = named('Scope recenter').position.z;
    scope.pressRecenter();
    at(1);
    assert.ok(named('Scope recenter').position.z < out - 0.005, 'it goes in');
    assert.equal(scope['zoom'].times, 1);
    assert.equal(fingers(false), resting, 'and it is no longer lost');
  }
});

test('the dot on the key points where the beam does, seen from above', () => {
  const { scope, at, named } = fitted('bulwark');
  at(1);
  const dot = named('Scope beam dot'), line = named('Scope beam line'), tip = new Vector3();
  for (const [x, y, z] of [[0, 0, -1], [1, 0, 0], [-0.6, -0.5, 0.62], [0, -1, 0]] as const) {
    scope['dial'].point(new Vector3(x, y, z));
    assert.ok(Math.hypot(dot.position.x - x * dialReach, dot.position.y + z * dialReach) < 1e-6);
    line.updateMatrix();
    tip.set(0, 1, 0).applyMatrix4(line.matrix).setZ(0);
    assert.ok(tip.distanceTo(new Vector3(dot.position.x, dot.position.y, 0)) < 2e-4, 'and the line runs to it');
  }
  scope['dial'].point(undefined);
  assert.ok(!dot.visible && !line.visible);
});

test('Stick on left puts the key at the other end of the plate, with its words the right way round', () => {
  for (const kind of ['bulwark', 'helicopter'] as const) {
    const one = fitted(kind), other = fitted(kind, true);
    for (const { at } of [one, other]) at(1);
    for (const name of ['Scope recenter', 'Scope name', 'Scope lamp 1', 'Scope lamp 2']) {
      assert.ok(Math.abs(one.named(name).position.x + other.named(name).position.x) < 1e-9, `${kind}: ${name}`);
      assert.ok(other.named(name).matrixWorld.determinant() > 0, 'not mirrored');
    }
    assert.ok(one.scope.keyPoints['beam-ahead'].x < one.scope.handle.x && other.scope.keyPoints['beam-ahead'].x > other.scope.handle.x);
  }
});

test('the key lies in the Kestrel\'s dash without touching it, and nothing stands before LASER or the missiles', () => {
  const { cockpit, at, named } = fitted('helicopter'), dash = new Group();
  gunnerDash(dash);
  dash.updateMatrixWorld(true);
  at(0);
  const key = named('Scope recenter'), ray = new Raycaster(), middle = key.getWorldPosition(new Vector3()), rim = new Vector3();
  for (let i = 0; i < 24; i++) {
    // Out from the middle of the collar to its edge, at the height of the dash's top.
    const turn = i / 24 * Math.PI * 2;
    rim.set(Math.cos(turn), 0, Math.sin(turn));
    for (const y of [-0.474, -0.486]) {
      ray.set(middle.clone().setY(y), rim);
      ray.far = 0.0465;
      const hits = ray.intersectObject(dash, true).filter(({ object }) => object.name !== 'Scope well cover' && !object.parent?.name.includes('cover'));
      assert.deepEqual(hits.map(({ distance }) => distance.toFixed(4)), [], `at ${(turn * 57.3).toFixed(0)} degrees, ${y}`);
    }
  }
  for (const travel of [0, 1]) {
    at(travel);
    for (const name of ['Scope name', 'Scope lamp 1', 'Scope lamp 2']) {
      const word = cockpit.worldToLocal(named(name).getWorldPosition(new Vector3()));
      for (const across of [-0.015, 0, 0.015]) {
        const to = named(name).localToWorld(new Vector3(across, 0, 0.0006));
        ray.set(new Vector3(), to.clone().normalize());
        ray.far = to.length() - 0.002;
        const seen = ray.intersectObject(cockpit, true).filter(({ object }) => (object as Mesh<never, MeshBasicMaterial>).visible);
        assert.deepEqual(seen.map(({ object }) => object.name || object.parent?.name), [], `${name} at ${travel}, ${word.toArray().map((v) => v.toFixed(3))}`);
      }
    }
  }
});

test('folded under the Bulwark\'s roof, the plate\'s lower edge still says LASER and shows the missiles', () => {
  for (const mirror of [false, true]) {
    const { scope, cockpit, at, named } = fitted('bulwark', mirror), ray = new Raycaster(), seen = (to: Vector3) => {
      ray.set(new Vector3(), to.clone().normalize());
      ray.far = to.length() + 0.01;
      return ray.intersectObject(cockpit, true).find(({ object }) => object.visible)?.object;
    };
    scope.showRounds(true, 2, false, false);
    at(0);
    for (const i of [1, 2]) {
      const lamp = named(`Scope lamp ${i} folded`);
      assert.equal(seen(lamp.getWorldPosition(new Vector3()))?.name, lamp.name, `missile ${i}${mirror ? ', mirrored' : ''}`);
    }
    const name = named('Scope name'), word = name.localToWorld(new Vector3(0, -0.0184, -0.0135));
    assert.equal(seen(word)?.parent?.name, name.name, 'LASER');
  }
});
