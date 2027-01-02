import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, type Mesh, type Object3D, Vector3, type World } from '@iwsdk/core';
import { laserScopePlace } from '../src/client/cockpit-layout.ts';
import { noseBall } from '../src/scene-assets/bulwark-shape.ts';
import { gloveGeometry } from '../src/scene-assets/gloves.ts';
import { bowHalf, fullBend, fullTilt } from '../src/scene-assets/scope-handles.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';

// The laser scope's handles show their own push against a crossbar ([ADR 101](../docs/adr/101-handles-show-their-push.md)).

const frame = 1 / 72;
// Their letters need a canvas.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? () => ({ width: 20 }) : key in target ? target[key] : () => ({}),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { RoofScope } = await import('../src/client/laser-scope.ts');
const { DashScope } = await import('../src/client/dash-scope.ts');
const { GunshipEye } = await import('../src/client/gunship-eye.ts');
const { laserScope } = await import('../src/scene-assets/laser-scope.scene-asset.ts');
const { dashScope, wellFloor } = await import('../src/scene-assets/dash-scope.scene-asset.ts');
const { gunshipEye } = await import('../src/scene-assets/gunship-eye.scene-asset.ts');

const world = undefined as unknown as World, kinds = ['bulwark', 'helicopter', 'fortress'] as const;
type Kind = typeof kinds[number];
const sides = ['left', 'right'] as const;

function fitted(kind: Kind, mirror = false) {
  const aircraft = new Group(), cockpit = new Group(), station = aircraftDefinitions[kind].stations[1];
  cockpit.position.set(...station.eye);
  cockpit.rotation.y = station.heading;
  aircraft.add(cockpit);
  const scope = kind === 'bulwark' ? new RoofScope(world, laserScope.clone()) : kind === 'helicopter' ? new DashScope(world, dashScope.clone()) : new GunshipEye(world, gunshipEye.clone());
  const place = laserScopePlace(kind, 'observer', mirror)!;
  const step = (travel: number, count = 1) => {
    scope.haul.travel = scope.haul['goal'] = travel;
    for (let i = 0; i < count; i++) scope.move(frame, cockpit, aircraft, place, undefined, new Vector3(0, 0, -1));
    cockpit.updateMatrixWorld(true);
  };
  /** Steers for long enough that the handles have caught up. */
  const push = (yaw: number, pitch: number) => { scope.steer.yaw = yaw; scope.steer.pitch = pitch; step(1, 40); };
  const named = (name: string) => cockpit.getObjectByName(name)!;
  step(1, 2);
  /** A point of a named part, on the face of the scope: right, up and toward the gunner. */
  const face = named('Scope left arm').parent!;
  const on = (name: string, x = 0, y = 0, z = 0) => face.worldToLocal(named(name).localToWorld(new Vector3(x, y, z)));
  return { scope, cockpit, step, push, named, on, face };
}
function corners(root: Object3D, each: (at: Vector3, name: string) => void) {
  const at = new Vector3();
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const place = mesh.geometry.getAttribute('position');
    for (let i = 0; i < place.count; i++) each(at.fromBufferAttribute(place as never, i).applyMatrix4(mesh.matrixWorld), mesh.name);
  });
}

test('at rest both handles lie along the crossbar, and a push down or up tilts them away from it', () => {
  for (const kind of kinds) {
    const { push, on } = fitted(kind), bar = on('Scope right bar').y;
    for (const side of sides) assert.ok(Math.abs(on(`Scope ${side} grip`).y - bar) < 1e-6, `${kind}: level with the bar`);
    for (const [pitch, way] of [[-1, -1], [1, 1], [-0.5, -1]] as const) {
      push(0, pitch);
      for (const side of sides) {
        const moved = (on(`Scope ${side} grip`).y - bar) * way;
        assert.ok(moved > 0.03 * Math.abs(pitch), `${kind}: the ${side} handle moves ${moved.toFixed(3)} m`);
        assert.ok(Math.abs(on(`Scope ${side} bar`).y - bar) < 1e-6, 'and the bar stays');
      }
    }
  }
});

test('a push to a side bends both handles that way between ends that stay', () => {
  for (const kind of kinds) for (const yaw of [1, -1]) {
    const { push, on, named } = fitted(kind), rest = sides.map((side) => on(`Scope ${side} grip`).x);
    const ends = () => sides.map((side) => {
      const mesh = named(`Scope ${side} grip`) as Mesh, place = mesh.geometry.getAttribute('position');
      let sum = 0, count = 0, highest = -Infinity;
      for (let i = 0; i < place.count; i++) highest = Math.max(highest, place.getY(i));
      for (let i = 0; i < place.count; i++) if (place.getY(i) > highest - 1e-6) { sum += on(mesh.name, place.getX(i), place.getY(i), place.getZ(i)).x; count++; }
      return sum / count;
    });
    const before = ends();
    push(yaw, 0);
    sides.forEach((side, i) => {
      assert.ok(Math.abs(on(`Scope ${side} grip`).x - rest[i] - yaw * fullBend) < 1e-4, `${kind}: the middle of the ${side} handle, where the hand is, goes along`);
      assert.ok(Math.abs(ends()[i] - before[i]) < 0.0025, 'its end stays in its clamp');
    });
  }
});

test('the handles follow a push at once and spring back when it ends', () => {
  const { scope, step, on } = fitted('bulwark'), rest = on('Scope right grip');
  scope.steer.yaw = 1;
  scope.steer.pitch = -1;
  step(1, 8);
  assert.ok(scope['handles'].lean.x > 0.9 && scope['handles'].lean.y < -0.9, 'within a ninth of a second');
  scope.steer.yaw = scope.steer.pitch = 0;
  step(1, 40);
  assert.ok(on('Scope right grip').distanceTo(rest) < 1e-9, 'exactly to neutral');
  scope.steer.pitch = 1;
  step(1, 8);
  scope.hide();
  assert.deepEqual(scope['handles'].lean, { x: 0, y: 0 });
});

test('a bent handle stays inside the end of the crossbar', () => {
  const hinge = 0.126;
  const { push, face, named } = fitted('bulwark');
  push(1, 0);
  let furthest = 0;
  corners(named('Scope right grip'), (at) => { furthest = Math.max(furthest, face.worldToLocal(at).x); });
  assert.ok(furthest < hinge + 0.158 - 0.012, `the bar's end shows past the handle, at ${furthest.toFixed(3)} m`);
  assert.ok(fullTilt * 0.084 > 0.04 && bowHalf > 0.07);
});

test('a finger on the trigger, and the trigger itself, clear the crossbar whichever way the handles are pushed', () => {
  for (const kind of kinds) {
    const { scope, push, named, face, on } = fitted(kind);
    scope.ready = true;
    for (const [yaw, pitch] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      push(yaw, pitch);
      for (let i = 0; i < 60; i++) scope.showFingers(frame, false, false, false, false);
      face.updateMatrixWorld(true);
      for (const side of sides) {
        let bar = -Infinity, lever = Infinity;
        corners(named(`Scope ${side} bar`), (at) => { bar = Math.max(bar, face.worldToLocal(at).z); });
        corners(named(`Scope ${side} trigger`), (at) => { lever = Math.min(lever, face.worldToLocal(at).z); });
        assert.ok(lever > bar + 0.005, `${kind}: the standing lever is ${(lever - bar).toFixed(3)} m before the bar`);
        // The glove stays level on the grip, with its finger this far ahead.
        const finger = gloveGeometry(1, 'trigger').getAttribute('position');
        let ahead = 0;
        for (let i = 0; i < finger.count; i++) ahead = Math.min(ahead, finger.getZ(i));
        assert.ok(on(`Scope ${side} grip`).z + ahead > bar, `${kind}: and the finger`);
      }
    }
  }
});

test('put away, the crossbar and handles fit in the Kestrel\'s well, and behind the Portside\'s screen', () => {
  for (const mirror of [false, true]) {
    const { step, named, face, cockpit } = fitted('helicopter', mirror);
    step(0);
    let widest = 0, lowest = Infinity;
    for (const side of sides) {
      for (const part of ['bar', 'arm']) corners(named(`Scope ${side} ${part}`), (at) => { lowest = Math.min(lowest, cockpit.worldToLocal(at).y); });
      for (const part of ['bar', 'grip']) corners(named(`Scope ${side} ${part}`), (at) => { widest = Math.max(widest, Math.abs(face.worldToLocal(at).x)); });
    }
    assert.ok(widest < 0.142, `${widest.toFixed(3)} m from the middle of a well 0.142 m wide each way`);
    assert.ok(lowest > wellFloor + 0.004, `${lowest.toFixed(3)} m, above the floor of the well`);
  }
  const { step, named, face } = fitted('fortress');
  step(0);
  for (const side of sides) corners(named(`Scope ${side} bar`), (at) => assert.ok(Math.abs(face.worldToLocal(at).x) < 0.20));
});

test('the Bulwark\'s scope stays inside the glass of the nose, whichever way it is pushed and hauled', () => {
  const ball = new Vector3(...noseBall.center), away = new Vector3();
  for (const mirror of [false, true]) {
    const { push, step, named, scope } = fitted('bulwark', mirror);
    const check = (when: string) => {
      let furthest = 0, what = '';
      for (const side of sides) for (const part of ['bar', 'arm']) corners(named(`Scope ${side} ${part}`), (at) => {
        const far = away.subVectors(at, ball).length();
        if (far > furthest) { furthest = far; what = `${side} ${part}`; }
      });
      assert.ok(furthest < noseBall.radius * 0.985 - 0.02, `${when}${mirror ? ', mirrored' : ''}: the ${what} is ${furthest.toFixed(3)} m out`);
    };
    for (const [yaw, pitch] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) { push(yaw, pitch); check(`pushed ${yaw}, ${pitch}`); }
    scope.steer.yaw = scope.steer.pitch = 0;
    for (let travel = 1; travel >= 0; travel -= 0.1) { step(travel, 20); check(`hauled ${travel.toFixed(1)}`); }
  }
});
