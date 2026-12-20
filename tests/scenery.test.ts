import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Mesh, Raycaster, RepeatWrapping, Vector3 } from '@iwsdk/core';
import { makeCoastDetail } from '../src/scene-assets/hollow-coast-detail.ts';
import { outerIsland } from '../src/scene-assets/outer-island.scene-asset.ts';
import { outerLandmasses } from '../src/shared/terrain/islands.ts';
import { maps } from '../src/shared/maps.ts';
import { outerTargets } from '../src/shared/missions/outer-island.ts';
import { gorgeLandingBench, hollowCoastRunways, longValley, PathDistance, riverHalfWidth } from '../src/shared/terrain/hollow-coast.ts';
import {
  airfieldBeacons, airfieldWindsocks, hollowCoastAprons, hollowCoastObstacles, hollowCoastRoads,
} from '../src/shared/terrain/hollow-coast-sites.ts';
import { northFieldRaid } from '../src/shared/missions/theater/theater-strike.ts';
import { targetHitVolume } from '../src/shared/target-hit-volume.ts';

test('Outer Island terrain, water, and runway cover each site with one surface', () => {
  const scene = outerIsland.clone();
  scene.updateMatrixWorld(true);
  function mesh(name: string) {
    const object = scene.getObjectByName(name);
    assert.ok(object instanceof Mesh, `Missing scenery mesh ${name}`);
    return object;
  }
  const land = outerLandmasses.map(({ name }) => mesh(name));
  const ocean = mesh('Open water with swell and surface ripples');
  const runwayMesh = mesh('Outer Island runway');
  const surfaces = [...land, ocean, runwayMesh];
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  function surfaceAt(x: number, z: number) {
    ray.ray.origin.set(x, 200, z);
    // A sample on an edge can hit both triangles within the same surface.
    const hits = ray.intersectObjects(surfaces);
    const meshes = new Set(hits.map(({ object }) => object));
    assert.equal(meshes.size, 1, `Expected one surface at (${x}, ${z})`);
    return hits[0];
  }

  const { runway } = maps['outer-island'];
  for (const offset of [-runway.width / 2 + 0.01, 0, runway.width / 2 - 0.01]) {
    for (const distance of [-runway.length / 2 + 0.01, 35, runway.length / 2 - 0.01]) {
      const hit = surfaceAt(runway.x + offset, runway.z + distance);
      assert.equal(hit.object, runwayMesh);
      assert.ok(Math.abs(hit.point.y - runway.surface) < 1e-6);
    }
  }

  for (const { position: [x, , z] } of outerTargets) {
    const hit = surfaceAt(x, z);
    assert.equal(hit.object, land[0]);
    assert.equal(hit.point.y, 0);
  }

  // Sample all three islands and their straits, including shallow coastal terrain.
  for (let z = -1694.7; z < 1200; z += 71.1) {
    for (let x = -1632.3; x < 1891; x += 53.1) surfaceAt(x, z);
  }
});

test('Hollow Coast detail tiles without sharp seams and averages back to the ground palette', () => {
  const texture = makeCoastDetail();
  assert.equal(texture.wrapS, RepeatWrapping);
  assert.equal(texture.wrapT, RepeatWrapping);
  assert.ok(texture.generateMipmaps);
  const { data, width, height } = texture.image;
  assert.ok(data instanceof Uint8Array);
  for (let channel = 0; channel < 4; channel++) {
    const at = (x: number, z: number) => data[(z * width + x) * 4 + channel];
    let sum = 0, across = 0, down = 0, seamX = 0, seamZ = 0;
    for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) {
      const value = at(x, z);
      sum += value;
      if (x) across += Math.abs(value - at(x - 1, z));
      else seamX += Math.abs(value - at(width - 1, z));
      if (z) down += Math.abs(value - at(x, z - 1));
      else seamZ += Math.abs(value - at(x, height - 1));
    }
    assert.ok(Math.abs(sum / (width * height) - 128) < 8, 'neutral final mip level');
    assert.ok(across + down > width * height, 'visible variation');
    assert.ok(seamX * (width - 1) < 2 * across && seamZ * (height - 1) < 2 * down, 'edges blend like the interior');
  }
});

test('every Hollow Coast solid is drawn once, exactly as its obstacle volume', async () => {
  const { InstancedMesh, Box3, Matrix4 } = await import('@iwsdk/core');
  const { hollowCoast } = await import('../src/scene-assets/hollow-coast.scene-asset.ts');
  const scene = hollowCoast.clone();
  scene.updateMatrixWorld(true);
  const volumes = new Map(maps['hollow-coast'].obstacles.map((o) => [o.id, o]));
  const drawn = new Set<string>();
  const matrix = new Matrix4(), bounds = new Box3();
  // Instance matrices are 32-bit floats, so allow a millimetre at four kilometres.
  const near = (actual: number, expected: number, id: string) =>
    assert.ok(Math.abs(actual - expected) < 1e-3, `${id}: drawn ${actual}, volume ${expected}`);
  scene.traverse((object) => {
    if (!(object instanceof InstancedMesh) || !object.userData.obstacles) return;
    object.geometry.computeBoundingBox();
    (object.userData.obstacles as string[]).forEach((id, i) => {
      const o = volumes.get(id);
      assert.ok(o, `${id} is drawn but is not an obstacle`);
      assert.ok(!drawn.has(id), `${id} is drawn twice`);
      drawn.add(id);
      object.getMatrixAt(i, matrix);
      bounds.copy(object.geometry.boundingBox!).applyMatrix4(matrix.premultiply(object.matrixWorld));
      const [halfX, halfZ] = o.kind === 'box' ? [o.width / 2, o.length / 2] : [o.radius, o.radius];
      near(bounds.min.x, o.x - halfX, id);
      near(bounds.max.x, o.x + halfX, id);
      near(bounds.min.z, o.z - halfZ, id);
      near(bounds.max.z, o.z + halfZ, id);
      near(bounds.min.y, o.bottom, id);
      near(bounds.max.y, o.top, id);
      // A cylinder volume is drawn as a cylinder: its sides touch the volume's radius.
      if (o.kind === 'cylinder') assert.equal(object.geometry.type, 'CylinderGeometry', id);
      else assert.equal(object.geometry.type, 'BoxGeometry', id);
    });
  });
  assert.deepEqual([...volumes.keys()].filter((id) => !drawn.has(id)), [], 'every obstacle is drawn');

  const roads = hollowCoastRoads.map(road => ({ ...road, path: new PathDistance(road.points, 24) }));
  const { servicePoints, terrain } = maps['hollow-coast'];
  let trees = 0;
  for (const mesh of scene.getObjectByName('Woods')!.children) {
    assert.ok(mesh instanceof InstancedMesh);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      matrix.premultiply(mesh.matrixWorld);
      const [x, y, z] = matrix.elements.slice(12, 15);
      near(y + 1, terrain.heightAt(x, z), 'tree planted in the terrain mesh');
      // The crown radius is the horizontal instance scale. Check the crown plus a few metres around it.
      const clearance = Math.hypot(...matrix.elements.slice(0, 3)) + 3;
      assert.ok(longValley.distance(x, z) > riverHalfWidth(z) + clearance, `tree in the river at (${x}, ${z})`);
      assert.ok(Math.hypot(x - gorgeLandingBench.x, z - gorgeLandingBench.z) > gorgeLandingBench.radius + clearance);
      const offBox = (box: { x: number; z: number; width: number; length: number }) =>
        Math.abs(x - box.x) > box.width / 2 + clearance || Math.abs(z - box.z) > box.length / 2 + clearance;
      for (const obstacle of volumes.values()) {
        const off = obstacle.kind === 'box' ? offBox(obstacle) :
          Math.hypot(x - obstacle.x, z - obstacle.z) > obstacle.radius + clearance;
        assert.ok(off, `tree near ${obstacle.id} at (${x}, ${z})`);
      }
      assert.ok(hollowCoastAprons.every(offBox), `tree on an apron at (${x}, ${z})`);
      for (const point of servicePoints) {
        const off = point.kind === 'runway' ? offBox(point.runway) :
          Math.hypot(x - point.x, z - point.z) > point.size / 2 + clearance;
        assert.ok(off, `tree on ${point.label} at (${x}, ${z})`);
      }
      assert.ok(roads.every(({ path, width }) => path.distance(x, z) > width / 2 + clearance),
        `tree on a road at (${x}, ${z})`);
      trees++;
    }
  }
  assert.ok(trees > 0);
});

test('only the friendly fields have a beacon and a windsock, each on its apron (ADR 67)', () => {
  const friendly = Object.entries(hollowCoastRunways).filter(([, runway]) => runway.friendly).map(([name]) => name);
  assert.deepEqual(Object.keys(airfieldBeacons), friendly);
  assert.deepEqual(Object.keys(airfieldWindsocks), friendly);
  for (const name of friendly) {
    const { apron, x: runwayX, width } = hollowCoastRunways[name as keyof typeof hollowCoastRunways];
    for (const spot of [airfieldBeacons, airfieldWindsocks].map((points) => points[name as keyof typeof points])) {
      assert.ok(Math.abs(spot.x - apron.x) < apron.width / 2 && Math.abs(spot.z - apron.z) < apron.length / 2, `${name} apron`);
      assert.ok(Math.abs(spot.x - runwayX) > width / 2 + 15, `${name}: clear of the runway`);
    }
    const mast = hollowCoastObstacles.find(({ id }) => id === `${name.toLowerCase().replace(' ', '-')}-beacon`);
    assert.ok(mast?.kind === 'cylinder', `${name} has a beacon mast`);
  }
  assert.equal(hollowCoastObstacles.some(({ id }) => id.startsWith('north-field') && id.endsWith('beacon')), false);
});

test('North Field\'s parked aircraft fit the ground target\'s hit volume (ADR 67)', async () => {
  const { Box3 } = await import('@iwsdk/core');
  const { parkedAircraft } = await import('../src/scene-assets/parked-aircraft.scene-asset.ts');
  const parked = northFieldRaid.units.filter(({ model }) => model === 'parked');
  assert.equal(parked.length, 6);
  assert.ok(parked.every(({ group, kind }) => group === 'airfield' && kind === 'unarmored'));
  // The whole model sits inside the hull box, so every shot that hits the hull hits the aircraft as drawn.
  const [[low, high]] = targetHitVolume(parked[0], false);
  const bounds = new Box3().setFromObject(parkedAircraft);
  for (let axis = 0; axis < 3; axis++) {
    assert.ok(bounds.min.getComponent(axis) >= low[axis] - 1e-6, `min ${axis}`);
    assert.ok(bounds.max.getComponent(axis) <= high[axis] + 1e-6, `max ${axis}`);
  }
  assert.ok(bounds.max.x - bounds.min.x > 7, 'about as wide as the hit box');
});
