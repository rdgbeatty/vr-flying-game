import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Mesh, Raycaster, Vector3 } from '@iwsdk/core';
import { outerIsland } from '../src/scene-assets/outer-island.scene-asset.ts';
import { outerLandmasses } from '../src/scene-assets/outer-island-ground.ts';
import { maps } from '../src/shared/maps.ts';
import { arcPracticeTargets, outerTargets } from '../src/shared/missions/outer-island.ts';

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

  for (const { position: [x, , z] } of [...outerTargets, ...arcPracticeTargets]) {
    const hit = surfaceAt(x, z);
    assert.equal(hit.object, land[0]);
    assert.equal(hit.point.y, 0);
  }

  // Sample all three islands and their straits, including shallow coastal terrain.
  for (let z = -1694.7; z < 1200; z += 71.1) {
    for (let x = -1632.3; x < 1891; x += 53.1) surfaceAt(x, z);
  }
});
