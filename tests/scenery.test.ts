import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Mesh, Raycaster, RepeatWrapping, Vector3 } from '@iwsdk/core';
import { treeCell, unpackTrees } from '../src/look/coast-trees.ts';
import { noiseTexture, reliefTexture } from '../src/look/noise.ts';
import { island } from '../src/scene-assets/island.scene-asset.ts';
import { outerIsland } from '../src/scene-assets/outer-island.scene-asset.ts';
import { outerLandmasses } from '../src/shared/terrain/islands.ts';
import { maps } from '../src/shared/maps.ts';
import { missions, type MissionDefinition } from '../src/shared/missions/catalog.ts';
import { outerTargets } from '../src/shared/missions/outer-island.ts';
import { gorgeLandingBench, hollowCoastRunways, longValley, PathDistance, riverHalfWidth } from '../src/shared/terrain/hollow-coast.ts';
import {
  airfieldBeacons, airfieldWindsocks, hollowCoastAprons, hollowCoastObstacles, hollowCoastRoads,
} from '../src/shared/terrain/hollow-coast-sites.ts';
import { northFieldRaid } from '../src/shared/missions/theater/theater-strike.ts';
import { targetHitVolume } from '../src/shared/target-hit-volume.ts';

test('on Starter Island nothing lies under the grass, where it would show through from high up', () => {
  const scene = island.clone();
  scene.updateMatrixWorld(true);
  const under = ['Grass with mown airfield verges', 'Beach', 'Open water with swell and surface ripples'].map((name) => scene.getObjectByName(name)!);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  const names = (x: number, z: number) => {
    ray.ray.origin.set(x, 200, z);
    return [...new Set(ray.intersectObjects(under).map(({ object }) => object.name.split(' ')[0]))].join();
  };
  for (let i = 0; i < 200; i++) {
    const angle = i * 2.4, at = (r: number) => names(Math.cos(angle) * r, -130 + Math.sin(angle) * r * 1.12);
    assert.equal(at(3.05 * i), 'Grass');
    assert.equal(at(635), 'Beach');
    assert.equal(at(700), 'Open');
  }
});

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

test('the surface noise tiles without sharp seams and averages to no change', () => {
  for (const [texture, neutral] of [[noiseTexture(), [0, 1]], [reliefTexture(), []]] as const) {
    assert.equal(texture.wrapS, RepeatWrapping);
    assert.equal(texture.wrapT, RepeatWrapping);
    assert.ok(texture.generateMipmaps);
    const { data, width, height } = texture.image as { data: Uint8Array; width: number; height: number };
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
      if ((neutral as readonly number[]).includes(channel)) assert.ok(Math.abs(sum / (width * height) - 128) < 8, `channel ${channel} averages ${sum / (width * height)}`);
      assert.ok(seamX * (width - 1) <= 2 * across && seamZ * (height - 1) <= 2 * down, `channel ${channel}: edges blend like the interior`);
    }
  }
});

test('every Hollow Coast solid is drawn once, inside its obstacle volume and touching every side of it', async () => {
  const { hollowCoast } = await import('../src/scene-assets/hollow-coast.scene-asset.ts');
  const volumes = new Map(maps['hollow-coast'].obstacles.map((o) => [o.id, o]));
  const drawn = new Set<string>();
  // Positions are 32-bit floats, so allow a millimetre at four kilometres. A hangar's wall stands 12 cm behind its doors.
  const slack = 1e-3;
  hollowCoast.traverse((object) => {
    if (!(object instanceof Mesh) || !object.userData.solids) return;
    const corners = object.geometry.getAttribute('position');
    for (const { id, from, to } of object.userData.solids as { id: string; from: number; to: number }[]) {
      const o = volumes.get(id);
      assert.ok(o, `${id} is drawn but is not an obstacle`);
      assert.ok(!drawn.has(id), `${id} is drawn twice`);
      drawn.add(id);
      let bottom = Infinity, top = -Infinity;
      const reach = [0, 0, 0, 0, 0];
      for (let i = from; i < to; i++) {
        const x = corners.getX(i) - o.x, y = corners.getY(i), z = corners.getZ(i) - o.z;
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
        [-x, x, -z, z, Math.hypot(x, z)].forEach((value, k) => { reach[k] = Math.max(reach[k], value); });
      }
      const near = (actual: number, expected: number, side: string) =>
        assert.ok(actual < expected + slack && actual > expected - 0.15, `${id}: ${side} drawn at ${actual}, volume ends at ${expected}`);
      near(-bottom, -o.bottom, 'foot');
      near(top, o.top, 'top');
      if (o.kind === 'cylinder') near(reach[4], o.radius, 'edge');
      else {
        for (const k of [0, 1]) near(reach[k], o.width / 2, 'width');
        for (const k of [2, 3]) near(reach[k], o.length / 2, 'length');
      }
    }
  });
  assert.deepEqual([...volumes.keys()].filter((id) => !drawn.has(id)), [], 'every obstacle is drawn');
});

test('Hollow Coast\'s trees stand on the ground, clear of the river, roads, paving, solids and mission sites', () => {
  const roads = hollowCoastRoads.map(road => ({ ...road, path: new PathDistance(road.points, 24) }));
  const { servicePoints, terrain, obstacles } = maps['hollow-coast'];
  const cells = unpackTrees(readFileSync(new URL('../public/coast/trees.bin', import.meta.url)));
  assert.ok(cells.reduce((sum, { trees }) => sum + trees.length, 0) > 100_000);
  // Every unit that stands on land, and every zone someone must land in or watch from the ground.
  const sites = (Object.values(missions) as readonly MissionDefinition[]).flatMap(({ map, theater }) => theater && map === 'hollow-coast' ?
    theater.units.filter(({ kind }) => kind !== 'air').map(({ id, position: [x, , z] }) => ({ id, x, z })) : []);
  for (const { x: cellX, z: cellZ, trees } of cells) {
    const half = treeCell / 2, by = <T extends { x: number; z: number }>(list: readonly T[], reach: number) =>
      list.filter(({ x, z }) => Math.abs(x - cellX) < half + reach && Math.abs(z - cellZ) < half + reach);
    const solids = by(obstacles, 100), aprons = by(hollowCoastAprons, 300), targets = by(sites, 30);
    for (const { x, y, z, width, height } of trees) {
      const where = `tree at (${x}, ${z})`, crown = width / 2;
      assert.ok(Math.abs(x - cellX) <= half + 0.2 && Math.abs(z - cellZ) <= half + 0.2, `${where} is outside its cell`);
      assert.ok(height > 2 && height < 19 && width < 11, `${where} has an odd size`);
      // The bake's 8 m height map and the drawn mesh differ a little on steep ground.
      const ground = terrain.heightAt(x, z);
      assert.ok(Math.abs(y - ground) < 1.5, `${where} stands at ${y}, ground ${ground}`);
      assert.ok(longValley.distance(x, z) > riverHalfWidth(z) + crown, `${where} is in the river`);
      assert.ok(Math.hypot(x - gorgeLandingBench.x, z - gorgeLandingBench.z) > gorgeLandingBench.radius + crown, `${where} is on the gorge landing bench`);
      const offBox = (box: { x: number; z: number; width: number; length: number }) =>
        Math.abs(x - box.x) > box.width / 2 + crown || Math.abs(z - box.z) > box.length / 2 + crown;
      for (const o of solids) {
        assert.ok(o.kind === 'box' ? offBox(o) : Math.hypot(x - o.x, z - o.z) > o.radius + crown, `${where} is in ${o.id}`);
      }
      assert.ok(aprons.every(offBox), `${where} is on an apron`);
      for (const point of servicePoints) {
        assert.ok(point.kind === 'runway' ? offBox(point.runway) : Math.hypot(x - point.x, z - point.z) > point.size / 2 + crown,
          `${where} is on ${point.label}`);
      }
      for (const { path, width: road } of roads) assert.ok(path.distance(x, z) > road / 2 + crown * 0.5, `${where} is on a road`);
      for (const { id, x: tx, z: tz } of targets) assert.ok(Math.hypot(x - tx, z - tz) > 8 + crown, `${where} hides ${id}`);
    }
  }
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
