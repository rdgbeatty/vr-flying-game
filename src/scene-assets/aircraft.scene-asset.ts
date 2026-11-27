import { Group, Mesh, MeshBasicMaterial, SphereGeometry } from '@iwsdk/core';
import { box } from './geometry.ts';

const blue = new MeshBasicMaterial({ color: 0x1c91c2 });
const orange = new MeshBasicMaterial({ color: 0xda754e });
const canopy = new MeshBasicMaterial({ color: 0x8dd0d3 });
const tips = new MeshBasicMaterial({ color: 0xf8e1a3 });

function shell(parent: Group, paint: MeshBasicMaterial, scale: [number, number, number]) {
  const body = new Mesh(new SphereGeometry(1, 14, 9), paint);
  body.name = 'Fuselage';
  body.scale.set(...scale);
  parent.add(body);
}

function plane(paint: MeshBasicMaterial) {
  const model = new Group();
  shell(model, paint, [0.83, 0.69, 3.6]);
  box(model, [10, 0.18, 1.55], paint, [0, -0.19, 0.12], 'Wing');
  box(model, [0.55, 0.19, 1.55], tips, [-4.86, -0.19, 0.12]);
  box(model, [0.55, 0.19, 1.55], tips, [4.86, -0.19, 0.12]);
  box(model, [3.7, 0.15, 0.72], paint, [0, 0.07, 2.82], 'Tailplane');
  box(model, [0.15, 1.28, 0.74], paint, [0, 0.59, 2.82], 'Fin').rotation.x = -0.32;
  const glass = new Mesh(new SphereGeometry(1, 12, 8), canopy);
  glass.name = 'Canopy';
  glass.position.set(0, 0.55, -0.28);
  glass.scale.set(0.57, 0.4, 1.32);
  model.add(glass);
  return model;
}

export const bluePlane = plane(blue);
export const orangePlane = plane(orange);
