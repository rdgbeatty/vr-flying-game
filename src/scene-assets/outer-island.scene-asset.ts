import {
  BoxGeometry, Color, CylinderGeometry, DataTexture, ExtrudeGeometry, Group, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, Object3D, RGBAFormat, Shape, SRGBColorSpace,
} from '@iwsdk/core';
import { maps, outerHelipad } from '../shared/maps.ts';
import { outerTargets } from '../shared/missions/outer-island.ts';
import { box } from './geometry.ts';
import { terrainNoise, terrainSeed } from '../shared/terrain/shapes.ts';
import { makeOcean } from './island.scene-asset.ts';
import { outerLandmasses } from '../shared/terrain/islands.ts';
import { makeOuterLand } from './outer-island-ground.ts';
import { makeHelipad } from './helipad.ts';
import { PaintMaterial } from '../look/paint-material.ts';

const { runway } = maps['outer-island'];
const concrete = new PaintMaterial({ color: 0x8d9082 });
const steel = new PaintMaterial({ color: 0x465d60 });
const roof = new PaintMaterial({ color: 0x9a5540 });
const cream = new PaintMaterial({ color: 0xe2dbc5 });
const glass = new MeshBasicMaterial({ color: 0xffd48b });

function makeRunway() {
  const width = 128;
  const height = 1024;
  const pixels = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const x = Math.abs((col + 0.5) / width - 0.5) * runway.width;
    const z = Math.abs((row + 0.5) / height - 0.5) * runway.length;
    const end = runway.length / 2 - z;
    const centerline = x < 0.9 && z < 253 && (z + 9) % 48 < 18;
    const edge = x > runway.width / 2 - 2.2 && x < runway.width / 2 - 1.2 && end > 5;
    const threshold = end > 10 && end < 24 && x > 1.8 && x < 13 && (x - 1.8) % 3.1 < 1.7;
    const paint = centerline || edge || threshold;
    const grain = terrainSeed(col, row);
    const stain = terrainNoise(col / 18, row / 24);
    const rubber = (x < 3 || (x > 4 && x < 6)) && end > 26 && end < 103;
    const worn = paint ? grain * 12 : grain * 11 + stain * 14 - (rubber ? 6 * stain : 0);
    const offset = (row * width + col) * 4;
    pixels[offset] = (paint ? 215 : 55) + worn;
    pixels[offset + 1] = (paint ? 210 : 61) + worn;
    pixels[offset + 2] = (paint ? 189 : 63) + worn;
    pixels[offset + 3] = 255;
  }
  const map = new DataTexture(pixels, width, height, RGBAFormat);
  map.colorSpace = SRGBColorSpace;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;

  // The terrain has a matching cutout. The skirt closes the step down to the grass.
  const asphalt = new MeshBasicMaterial({ map });
  const skirt = new MeshBasicMaterial({ color: 0x515550 });
  const mesh = new Mesh(new BoxGeometry(runway.width, runway.surface, runway.length),
    [skirt, skirt, asphalt, skirt, skirt, skirt]);
  mesh.name = 'Outer Island runway';
  mesh.position.set(runway.x, runway.surface / 2, runway.z);
  return mesh;
}

function makeAirfield() {
  const airfield = new Group();
  airfield.name = 'Outer Island airfield';
  airfield.add(makeRunway(), makeHelipad(outerHelipad, maps['outer-island'].terrain));

  const gable = new Shape().moveTo(-12, 0).lineTo(12, 0).lineTo(0, 4).closePath();
  const gableGeometry = new ExtrudeGeometry(gable, { depth: 25.4, bevelEnabled: false }).translate(0, 0, -12.7);
  for (const z of [90, 129, 168]) {
    box(airfield, [23, 9, 24], concrete, [389, 4.5, z], 'Airfield hangar');
    const cap = new Mesh(gableGeometry, roof);
    cap.position.set(389, 8.9, z);
    airfield.add(cap);
    box(airfield, [0.3, 6.6, 17], steel, [400.55, 3.3, z], 'Hangar door');
    box(airfield, [0.12, 5.8, 0.28], concrete, [400.74, 3.3, z]);
    box(airfield, [0.8, 0.8, 18], cream, [400.65, 6.8, z]);
  }

  const lightGeometry = new CylinderGeometry(0.21, 0.29, 0.47, 6);
  const lights = new InstancedMesh(lightGeometry, glass, 32);
  lights.name = 'Runway edge lights';
  const placement = new Object3D();
  for (let i = 0; i < lights.count; i++) {
    const x = runway.x + (i % 2 ? -1 : 1) * (runway.width / 2 + 1.5);
    placement.position.set(x, 0.19, runway.z - 300 + Math.floor(i / 2) * 40);
    placement.updateMatrix();
    lights.setMatrixAt(i, placement.matrix);
  }
  airfield.add(lights);
  return airfield;
}

function towerSection(parent: Group, x: number, z: number, bottom: number, height: number,
  base: number, top: number, material: PaintMaterial | MeshBasicMaterial, sides = 10) {
  const mesh = new Mesh(new CylinderGeometry(top, base, height, sides), material);
  mesh.position.set(x, bottom + height / 2, z);
  parent.add(mesh);
}

function makeLandmarks() {
  const landmarks = new Group();
  landmarks.name = 'Range masts and lighthouse';
  for (const { position: [x, , z] } of outerTargets) {
    const mast = new Group();
    mast.name = 'Range beacon';
    const east = x + 70;
    towerSection(mast, east, z, 0, 2, 5, 4, concrete, 6);
    towerSection(mast, east, z, 1.8, 20, 2.6, 1.3, cream, 6);
    towerSection(mast, east, z, 21.5, 3.2, 2.8, 2.8, roof, 6);
    towerSection(mast, east, z, 24.5, 1.8, 1.6, 1.4, glass, 6);
    landmarks.add(mast);
  }

  const lighthouse = new Group();
  lighthouse.name = 'Lighthouse';
  towerSection(lighthouse, 0, 0, -2, 22, 8, 6.1, cream);
  towerSection(lighthouse, 0, 0, 19.8, 8, 6.15, 5.6, roof);
  towerSection(lighthouse, 0, 0, 27.6, 13, 5.68, 4.8, cream);
  towerSection(lighthouse, 0, 0, 40.2, 2.2, 6.8, 6.8, steel);
  towerSection(lighthouse, 0, 0, 42.2, 5.8, 5.3, 5.3, glass);
  towerSection(lighthouse, 0, 0, 47.8, 5.3, 7.1, 0.5, roof);
  lighthouse.position.set(1433, maps['outer-island'].terrain.heightAt(1433, -937), -937);
  landmarks.add(lighthouse);
  return landmarks;
}

function makePines() {
  const groves = [
    [-241, 344], [-348, 136], [-408, -214], [-222, -509], [-390, -709],
    [236, 361], [262, -38], [289, -479], [502, -652], [219, -949], [-222, -1027],
    [1281, -957], [1495, -1207], [-1216, -541],
  ] as const;
  const perGrove = 18;
  const pines = new InstancedMesh(new CylinderGeometry(0, 1, 1, 6),
    new PaintMaterial({ flatShading: true }), groves.length * perGrove * 2);
  pines.name = 'Windbreaks and coastal pines';
  const placement = new Object3D();
  const moss = new Color(0x4e673f);
  const pine = new Color(0x2f5443);
  const color = new Color();
  groves.forEach(([east, south], grove) => {
    for (let tree = 0; tree < perGrove; tree++) {
      const i = grove * perGrove + tree;
      const angle = terrainSeed(i, 21) * Math.PI * 2;
      const distance = Math.sqrt(terrainSeed(i, 24)) * 57;
      const x = east + Math.cos(angle) * distance;
      const z = south + Math.sin(angle) * distance;
      const y = maps['outer-island'].terrain.heightAt(x, z) - 0.9;
      const height = 6 + terrainSeed(i, 29) * 7;
      const width = height * (0.17 + 0.07 * terrainSeed(i, 31));
      placement.position.set(x, y + height * 0.31, z);
      placement.rotation.y = angle;
      placement.scale.set(width, height * 0.7, width);
      placement.updateMatrix();
      pines.setMatrixAt(i * 2, placement.matrix);
      pines.setColorAt(i * 2, color.lerpColors(pine, moss, terrainSeed(i, 34)));
      placement.position.y = y + height * 0.68;
      placement.scale.set(width * 0.72, height * 0.67, width * 0.72);
      placement.updateMatrix();
      pines.setMatrixAt(i * 2 + 1, placement.matrix);
      pines.setColorAt(i * 2 + 1, color.multiplyScalar(1.17));
    }
  });
  return pines;
}

export const outerIsland = new Group();
outerIsland.name = 'Outer Island';
const land = outerLandmasses.map(makeOuterLand);
outerIsland.add(makeOcean(6800, 0, land.map(({ shoreline }) => shoreline)),
  ...land.map(({ mesh }) => mesh), makeAirfield(), makeLandmarks(), makePines());
