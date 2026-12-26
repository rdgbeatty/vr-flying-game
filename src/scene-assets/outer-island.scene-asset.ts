import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Mesh, Object3D } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { pavingMaterial } from '../look/paving-material.ts';
import { structureMaterial, surface } from '../look/structure-material.ts';
import { maps, outerHelipad } from '../shared/maps.ts';
import { outerTargets } from '../shared/missions/outer-island.ts';
import { outerLandmasses } from '../shared/terrain/islands.ts';
import { terrainSeed } from '../shared/terrain/shapes.ts';
import { makeHelipad } from './helipad.ts';
import { makeOcean, makeTrees } from './island-scenery.ts';
import { makeOuterLand } from './outer-island-ground.ts';
import { archedHangar, StructureMesh } from './structure-mesh.ts';

const { runway, terrain } = maps['outer-island'];
const color = (hex: number) => new Color(hex);

function makeAirfield() {
  const airfield = new Group();
  airfield.name = 'Outer Island airfield';
  const { x, z, width, length, surface: top } = runway;
  // The terrain has a matching cutout, and the slab's sides close the step down to the grass.
  const strip = new Mesh(new BoxGeometry(width, top, length), pavingMaterial({ width, length, friendly: true }));
  strip.name = 'Outer Island runway';
  strip.position.set(x, top / 2, z);
  airfield.add(strip, makeHelipad(outerHelipad, terrain));

  const lights = new InstancedMesh(new CylinderGeometry(0.21, 0.29, 0.47, 6), new PaintMaterial({ color: 0xffd48b, emissive: 0xc89848 }), 32);
  lights.name = 'Runway edge lights';
  const placement = new Object3D();
  for (let i = 0; i < lights.count; i++) {
    placement.position.set(x + (i % 2 ? -1 : 1) * (width / 2 + 1.5), 0.19, z - 300 + Math.floor(i / 2) * 40);
    placement.updateMatrix();
    lights.setMatrixAt(i, placement.matrix);
  }
  airfield.add(lights);
  return airfield;
}

/** Hangars, the range's beacons and the lighthouse, in one draw. */
function makeBuildings() {
  const mesh = new StructureMesh(), dark = color(0x33383c), red = color(0xa83a2a), lamp = color(0xffe0a0), white = color(0xffffff);
  for (const z of [90, 129, 168]) {
    archedHangar(mesh, { x: 389, z, width: 23, length: 25, bottom: 0, top: 13 }, 1, color(0xdfe3dc), color(0x2f7f8c));
  }
  for (const { position: [x, , z] } of outerTargets) {
    const east = x + 70;
    mesh.column(east, z, [0, 2], [5, 4], 8, color(0xb9b2a0), surface.plain, color(0xb9b2a0));
    mesh.column(east, z, [1.8, 21.5], [2.6, 1.3], 10, white, surface.bands);
    mesh.column(east, z, [21.5, 24.5], [2.8, 2.8], 10, red, surface.plain, red);
    mesh.column(east, z, [24.5, 26.3], [1.6, 1.4], 10, lamp, surface.lamp, red);
  }
  const x = 1433, z = -937, foot = terrain.heightAt(x, z);
  mesh.column(x, z, [foot - 2, foot + 40.2], [8, 4.8], 24, white, surface.bands);
  mesh.column(x, z, [foot + 40.2, foot + 42.4], [6.8, 6.8], 24, dark, surface.plain, dark);
  mesh.column(x, z, [foot + 42.4, foot + 48], [5.3, 5.3], 16, lamp, surface.glass);
  mesh.column(x, z, [foot + 48, foot + 53], [7.1, 0.5], 16, red, surface.plain, red);
  const drawn = new Mesh(mesh.build(), structureMaterial(false));
  drawn.name = 'Hangars, range masts and lighthouse';
  return drawn;
}

function makePines() {
  const groves = [
    [-241, 344], [-348, 136], [-408, -214], [-222, -509], [-390, -709],
    [236, 361], [262, -38], [289, -479], [502, -652], [219, -949], [-222, -1027],
    [1281, -957], [1495, -1207], [-1216, -541],
  ] as const;
  const perGrove = 18, moss = color(0x4f7a37), pine = color(0x2c5a34);
  return makeTrees('Windbreaks and coastal pines', groves.flatMap(([east, south], grove) => Array.from({ length: perGrove }, (_, tree) => {
    const i = grove * perGrove + tree;
    const angle = terrainSeed(i, 21) * Math.PI * 2;
    const distance = Math.sqrt(terrainSeed(i, 24)) * 57;
    const x = east + Math.cos(angle) * distance;
    const z = south + Math.sin(angle) * distance;
    const height = 6 + terrainSeed(i, 29) * 7;
    return {
      x, y: terrain.heightAt(x, z) - 0.9, z, height, width: height * (0.36 + 0.14 * terrainSeed(i, 31)), turn: angle,
      color: new Color().lerpColors(pine, moss, terrainSeed(i, 34)),
    };
  })), false);
}

export const outerIsland = new Group();
outerIsland.name = 'Outer Island';
const land = outerLandmasses.map(makeOuterLand);
outerIsland.add(makeOcean(6800, 0, land.map(({ shoreline }) => shoreline)),
  ...land.map(({ mesh }) => mesh), makeAirfield(), makeBuildings(), makePines());
