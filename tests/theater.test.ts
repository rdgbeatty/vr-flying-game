import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Mesh, Vector3 } from '@iwsdk/core';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { gunRange } from '../src/shared/weapons.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import {
  catmull, gorgeLandingBench, gorgeSpan, hollowCoastArea, hollowCoastGround, hollowCoastPads, hollowCoastRunways,
  longValley, longValleyPoints, needles, table,
} from '../src/shared/terrain/hollow-coast.ts';
import { hollowCoastBridges, hollowCoastRoads } from '../src/shared/terrain/hollow-coast-sites.ts';
import { createHollowCoastTerrain } from '../src/client/terrain-view.ts';
import { hollowCoastFar } from '../src/client/map-scenery.ts';

const coast = maps['hollow-coast'];
const { terrain } = coast;
type Path = Vec3[];
const line = (a: Vec3, b: Vec3, n = 600): Path =>
  Array.from({ length: n + 1 }, (_, i) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * i / n) as Vec3);
const orbit = (c: Vec3, radius: number, y: number): Path =>
  Array.from({ length: 721 }, (_, i) => [c[0] + radius * Math.cos(i * Math.PI / 360), y, c[2] + radius * Math.sin(i * Math.PI / 360)]);
const ground = (x: number, z: number, above = 2): Vec3 => [x, terrain.heightAt(x, z) + above, z];

/** Seconds a gunner sees the target within 480 m, and the longest unbroken stretch, flying the path. */
function firingWindow(target: Vec3, path: Path, speed: number) {
  let seconds = 0, run = 0, longest = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const dt = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / speed;
    if (Math.hypot(a[0] - target[0], a[1] - target[1], a[2] - target[2]) <= 480 && !terrain.segmentBlocked(a, target)) {
      seconds += dt;
      run += dt;
      longest = Math.max(longest, run);
    } else run = 0;
  }
  return { seconds, longest };
}

test('Hollow Coast keeps the approved layout\'s area, ceiling, heights and airfields', () => {
  assert.deepEqual(hollowCoastArea, { west: -7000, east: 7000, north: -5000, south: 5000 });
  assert.equal(coast.bounds.ceiling, 1500);
  let highest = 0;
  for (let z = -5000; z <= 5000; z += 32) for (let x = -7000; x <= 7000; x += 32) highest = Math.max(highest, terrain.heightAt(x, z));
  assert.ok(highest > 950 && highest < 1100, `highest peak ${highest}`);
  const depot = terrain.heightAt(387, -1807), shoulder = terrain.heightAt(687, -1807);
  assert.ok(shoulder - depot > 280 && shoulder - depot < 320, `the Gorge is ${shoulder - depot} m deep at the depot`);
  assert.ok(Math.abs(terrain.heightAt(table.x, table.z) - 360) < 10);
  assert.ok(terrain.heightAt(3600, -2400) - terrain.heightAt(3350, -2400) > 200, 'the Slot is a deep canyon');
  for (const runway of Object.values(hollowCoastRunways)) {
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
      assert.equal(terrain.heightAt(runway.x + dx * runway.width / 2, runway.z + dz * runway.length / 2), runway.height);
    }
  }
  for (const pad of [...Object.values(hollowCoastPads), gorgeLandingBench]) {
    for (const dx of [-16, 0, 16]) for (const dz of [-16, 0, 16]) {
      assert.equal(terrain.heightAt(pad.x + dx, pad.z + dz), pad.height);
    }
  }
  assert.deepEqual(coast.servicePoints.map(({ kind, label, friendly }) => [kind, label, friendly]), [
    ['runway', 'Gull Field', true], ['runway', 'Ridge Strip', true], ['runway', 'North Field', false],
    ['helipad', 'Gull Field helipad', true], ['helipad', 'Ridge Strip helipad', true],
    ['helipad', 'Pad Seven', true], ['helipad', 'Watch Hill', true],
  ]);
  assert.equal(coast.servicePoints.find(point => point.kind === 'runway')?.runway, coast.runway);
  // The free flight starts clear of the ground and over the sea, south of Gull Field.
  const { position } = mission('coast-flight').spawn;
  assert.ok(position[1] > terrain.heightAt(position[0], position[2]) + 100);
});

test('Hollow Coast roads stay on gentle grades across the full pavement, with bridges over the river', () => {
  for (const bridge of hollowCoastBridges) {
    assert.ok(longValley.distance(bridge.x, bridge.z) < 1, bridge.name);
  }
  for (const { name, width, points } of hollowCoastRoads) {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az;
      const length = Math.hypot(dx, dz), steps = Math.ceil(length / 2);
      // The nominal 6% bed can be steeper on individual triangles at junctions and riverbanks.
      for (const offset of [-width / 2, 0, width / 2]) {
        const x = ax - offset * dz / length, z = az + offset * dx / length;
        let previous = terrain.heightAt(x, z);
        for (let k = 1; k <= steps; k++) {
          const y = terrain.heightAt(x + dx * k / steps, z + dz * k / steps);
          const grade = Math.abs(y - previous) * steps / length;
          if (y <= 0 || grade > 0.15) assert.fail(`${name} segment ${i} at ${k}/${steps}, height ${y}, grade ${grade}`);
          previous = y;
        }
      }
    }
  }
});

test('every Hollow Coast flight boundary has at least a kilometre of open water inside it', () => {
  const { west, east, north, south } = coast.bounds.area;
  for (let z = north; z <= south; z += 25) {
    assert.ok(hollowCoastGround(west + 1000, z) < 0, `west at ${z}`);
    assert.ok(hollowCoastGround(east - 1000, z) < 0, `east at ${z}`);
  }
  for (let x = west; x <= east; x += 25) {
    assert.ok(hollowCoastGround(x, north + 1000) < 0, `north at ${x}`);
    assert.ok(hollowCoastGround(x, south - 1000) < 0, `south at ${x}`);
  }
});

test('terrain and obstacles give the cover the layout measured', () => {
  const depot = ground(387, -1807);
  const shoulder = depot[1] - 2 + 300;
  const crossing = firingWindow(depot, line([depot[0] - 1500, shoulder + 60, depot[2]], [depot[0] + 1500, shoulder + 60, depot[2]]), 44);
  const course = catmull(longValleyPoints).filter(([, z]) => z < gorgeSpan[0] && z > gorgeSpan[1]);
  const dense = (points: Path) => points.slice(1).flatMap((p, i) => line(points[i], p, 20));
  const along = firingWindow(depot, dense(course.map(([x, z]) => [x, shoulder + 60, z])), 44);
  const inside = firingWindow(depot, dense(course.map(([x, z]) => [x, terrain.heightAt(x, z) + 120, z])), 44);
  assert.ok(crossing.seconds > 5 && along.seconds > 1.5 * crossing.seconds && inside.seconds > along.seconds,
    `Gorge: crossing ${crossing.seconds}, along ${along.seconds}, inside ${inside.seconds}`);
  assert.equal(firingWindow(depot, orbit(depot, 350, shoulder + 60), 36).seconds, 0, 'an orbit outside the Gorge never sees the depot');

  const bunker = ground(table.x + 300, table.z);
  assert.equal(firingWindow(bunker, line([-1500, 300, table.z], [4500, 300, table.z]), 44).seconds, 0);
  assert.ok(firingWindow(bunker, line([-1500, 460, table.z], [4500, 460, table.z]), 44).seconds > 15);

  // Pillars sweep across a low orbit of the Needles battery; above them the battery stays in view.
  const battery = ground(needles.x + 40, needles.z + 30, 1.5);
  const low = firingWindow(battery, orbit(battery, 400, battery[1] + 80), 36);
  const high = firingWindow(battery, orbit(battery, 250, battery[1] + 200), 36);
  assert.ok(low.longest < low.seconds * 0.5, `Needles low orbit ${low.seconds} s, longest ${low.longest} s`);
  assert.ok(high.longest > 0.95 * 2 * Math.PI * 250 / 36);
  // In Millbridge a slow orbit sees the yards far longer than a fast pass down the town.
  const yards = ground(64, 1336, 1.5);
  const town = firingWindow(yards, orbit(yards, 300, yards[1] + 150), 36);
  const pass = firingWindow(yards, line([yards[0] - 1500, yards[1] + 40, yards[2] + 120], [yards[0] + 1500, yards[1] + 40, yards[2] + 120]), 67);
  assert.ok(town.seconds > 5 * pass.seconds, `Millbridge orbit ${town.seconds} s, pass ${pass.seconds} s`);
});

test('terrain tiles cover every point once at any eye, and skirts close every crack between levels', () => {
  const view = createHollowCoastTerrain();
  assert.ok(view.build());
  view.root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  view.root.traverse((object) => { if (object instanceof Mesh && object.userData.cells) meshes.push(object); });

  // Compare the actual indexed faces to the collision surface, including both diagonal orientations.
  let maxError = 0, faces = 0;
  for (const mesh of meshes) {
    if (mesh.userData.level !== 1) continue;
    const pos = mesh.geometry.getAttribute('position'), indices = mesh.geometry.getIndex()!;
    const cells = mesh.userData.cells as number;
    for (let i = 0; i < cells*cells*6; i += 3) {
      const a = indices.getX(i), b = indices.getX(i+1), c = indices.getX(i+2);
      const x = mesh.position.x + (pos.getX(a)+pos.getX(b)+pos.getX(c))/3;
      const z = mesh.position.z + (pos.getZ(a)+pos.getZ(b)+pos.getZ(c))/3;
      const y = (pos.getY(a)+pos.getY(b)+pos.getY(c))/3;
      maxError = Math.max(maxError, Math.abs(y - terrain.heightAt(x, z)));
      faces++;
    }
  }
  assert.ok(faces > 1_000_000 && maxError < 1e-6, `${faces} terrain faces, worst error ${maxError} m`);

  // Along each grid line, every mesh edge that lies on it: its height and skirt bottom between two vertices.
  type Edge = { from: number; to: number; heights: number[]; bottoms: number[]; spacing: number };
  const lines = new Map<string, Edge[]>();
  for (const mesh of meshes) {
    const m = mesh.userData.cells as number, row = m + 1;
    const positions = mesh.geometry.getAttribute('position');
    const size = positions.getX(m), [x0, z0] = [mesh.position.x, mesh.position.z];
    const edges: [string, number, (k: number) => number][] = [
      [`z${z0}`, x0, (k) => k], [`z${z0 + size}`, x0, (k) => m * row + k], [`x${x0}`, z0, (k) => k * row], [`x${x0 + size}`, z0, (k) => k * row + m]];
    edges.forEach(([key, start, vertex], e) => {
      const heights = Array.from({ length: row }, (_, k) => positions.getY(vertex(k)));
      const bottoms = Array.from({ length: row }, (_, k) => positions.getY(row * row + e * row + k));
      lines.set(key, [...(lines.get(key) ?? []), { from: start, to: start + size, heights, bottoms, spacing: size / m }]);
    });
  }
  const at = (edge: Edge, values: number[], s: number) => {
    const u = (s - edge.from) / edge.spacing, k = Math.min(values.length - 2, Math.floor(u));
    return values[k] + (values[k + 1] - values[k]) * (u - k);
  };
  let checked = 0;
  for (const edges of lines.values()) {
    for (const a of edges) for (const b of edges) {
      if (a === b || a.spacing === b.spacing) continue;
      for (let s = Math.max(a.from, b.from); s <= Math.min(a.to, b.to); s += 16) {
        const [ha, hb] = [at(a, a.heights, s), at(b, b.heights, s)];
        if (ha > hb) assert.ok(at(a, a.bottoms, s) <= hb + 1e-3, `a crack at ${s}: ${ha} over ${hb}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 10000);

  const covering = (x: number, z: number) => meshes.filter((mesh) => {
    if (!mesh.visible) return false;
    const size = mesh.geometry.getAttribute('position').getX(mesh.userData.cells as number);
    return x > mesh.position.x && x < mesh.position.x + size && z > mesh.position.z && z < mesh.position.z + size;
  });
  // This ridge used to be 31.38 m above collision. The eye is across a tile boundary.
  const ridge = ground(1672, -3688, 0);
  const impact: Vec3 = [1672, 0, -3688];
  assert.ok(terrain.segmentBlocked([1672, 300, -3688], impact, impact));
  assert.ok(Math.abs(impact[1] - 191.69655) < 1e-4);
  view.update(new Vector3(ridge[0] + gunRange.observer, ridge[1], ridge[2]));
  assert.equal(covering(ridge[0], ridge[2])[0].userData.level, 1);
  for (const eye of [new Vector3(-114, 140, -290), new Vector3(4500, 1450, -600), new Vector3(-6900, 120, 4900)]) {
    view.update(eye);
    const here = covering(eye.x + 1, eye.z + 1);
    assert.equal(here.length, 1);
    if (eye.y < 500) assert.equal(here[0].userData.level, 1, 'the ground under a low eye is drawn on the simulation grid');
    for (let z = -4900; z < 5000; z += 371) for (let x = -6900; x < 7000; x += 433) {
      if (terrain.heightAt(x, z) > 0.5) assert.equal(covering(x, z).length, 1, `one surface at ${x}, ${z}`);
    }
  }
  // Without fog, the far plane reaches across the whole play area from its highest corner.
  const { area, ceiling } = coast.bounds;
  assert.ok(hollowCoastFar > Math.hypot(area.east - area.west, area.south - area.north, ceiling));
});
