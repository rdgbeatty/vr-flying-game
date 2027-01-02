import { Color, Group, LatheGeometry, Mesh, Vector2 } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { pavingMaterial } from '../look/paving-material.ts';
import { structureMaterial, surface } from '../look/structure-material.ts';
import { airstrip } from '../shared/runway.ts';
import { maps, starterHelipad } from '../shared/maps.ts';
import { beachRadius, beachHeight, grassRadius, islandCenterZ, islandStretch, seaLevel } from '../shared/terrain/islands.ts';
import { box } from './geometry.ts';
import { makeHelipad } from './helipad.ts';
import { makeGrass } from './island-ground.ts';
import { makeAirfieldVegetation, makeRunwayLights } from './island-landmarks.ts';
import { makeOcean } from './island-scenery.ts';
import { archedHangar, StructureMesh } from './structure-mesh.ts';

export const island = new Group();
island.name = 'Island airfield';

// Render the beach and sea after the opaque ground so covered pixels can fail the depth test. The sand stops just inside the
// edge of the grass: all the way under it, 1.8 m down, it came through in patches when seen from a few hundred metres up. At
// the water it has a bank down to the sea, or the sky shows under it.
const sides = 96;
const sand = [[beachRadius + 1, seaLevel - beachHeight - 0.1], [beachRadius, 0], [beachRadius - 0.1, 0], [grassRadius * 0.999, 0]];
const beach = new Mesh(new LatheGeometry(sand.map(([r, y]) => new Vector2(r, y)), sides), new PaintMaterial({ color: 0xe6d4a4, gloss: 0 }));
beach.name = 'Beach';
beach.position.set(0, beachHeight, islandCenterZ);
beach.scale.z = islandStretch;
beach.renderOrder = 1;
// The sea's hole is a little smaller than the beach, so no gap shows at the water's edge.
const shoreline = Array.from({ length: sides }, (_, i) => {
  const angle = i / sides * Math.PI * 2, radius = beachRadius * 0.995;
  return new Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius * islandStretch);
});
island.add(makeOcean(5300, islandCenterZ, [shoreline]), beach, makeGrass());
island.add(makeHelipad(starterHelipad, maps.island.terrain), makeAirfieldVegetation(), makeRunwayLights());

const { width, length } = airstrip;
box(island, [width, airstrip.thickness, length], pavingMaterial({ width, length, friendly: true }),
  [airstrip.x, airstrip.surface - airstrip.thickness / 2, airstrip.z], 'Airstrip');
const tar = new PaintMaterial({ color: 0x6b6f70, gloss: 0.1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
box(island, [224, 0.12, 9], tar, [96, 0.10, 81], 'Service road');

const buildings = new StructureMesh(), color = (hex: number) => new Color(hex);
for (const z of [54, 22, -10]) {
  archedHangar(buildings, { x: 85, z, width: 24, length: 22, bottom: 0, top: 13 }, -1, color(0xdfe3dc), color(0x2f7f8c));
}
for (const [x, z] of [[-120, -188], [280, 122], [95, -452]]) {
  buildings.column(x, z, [-2, 26], [4.2, 3.2], 20, color(0xffffff), surface.bands);
  buildings.column(x, z, [26, 27], [4.6, 4.6], 20, color(0x33383c), surface.plain, color(0x33383c));
  buildings.column(x, z, [27, 31], [2.9, 2.9], 16, color(0xffe0a0), surface.glass);
  buildings.column(x, z, [31, 33.5], [3.8, 0.3], 16, color(0xa83a2a), surface.plain, color(0xa83a2a));
}
const drawn = new Mesh(buildings.build(), structureMaterial(false));
drawn.name = 'Hangars and beacons';
island.add(drawn);
