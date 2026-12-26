import { BoxGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, type BufferGeometry } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { lathe, loft, mirrored, roundedRibs } from './airframe.ts';

// The raiders in the interceptor missions: a twin-engined bomber in the enemy's charcoal and red, as their parked
// aircraft are (ADR 67). It fills the bomber's hit volume (`target-hit-volume.ts`). TheaterView bakes the parts into one
// vertex-coloured draw, so their colours come from each part's material and the model stays light.

const paint = new PaintMaterial({ color: 0x45413e });
const belly = new PaintMaterial({ color: 0x5b5650 });
const red = new PaintMaterial({ color: 0xb3291f });
const black = new PaintMaterial({ color: 0x151313 });
const glass = new PaintMaterial({ color: 0x4f7078 });

export const enemyBomber = new Group();
enemyBomber.name = 'Enemy bomber';

function part(name: string, geometry: BufferGeometry, material: PaintMaterial, position: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) {
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  enemyBomber.add(mesh);
}

const ball = new SphereGeometry(1, 16, 10);
part('Fuselage', lathe([[0, -7.7], [0.85, -7.1], [1.35, -5.6], [1.5, -2.5], [1.4, 1], [1.0, 4.4], [0.45, 7.2], [0, 7.75]], 18, 18), paint);
part('Belly', ball, belly, [0, -0.35, -1.4], [1.32, 1.25, 5.2]);
part('Glazed nose', ball, glass, [0, 0.12, -6.35], [1.02, 0.98, 1.3]);
part('Canopy', ball, glass, [0, 1.35, -3.9], [0.62, 0.62, 1.55]);
part('Dorsal turret', ball, black, [0, 1.42, 0.7], [0.56, 0.5, 0.56]);
part('Dorsal gun', new CylinderGeometry(0.05, 0.05, 1.6, 6).rotateX(Math.PI / 2), black, [0, 1.6, 1.7]);

const wing = roundedRibs([0, 0.3, 0.62, 0.78], 12, 7, (f) => ({ edge: -2.0 + 0.9 * f, chord: 3.8 - 1.5 * f, thick: 0.14 }));
const tip = roundedRibs([0.78, 0.9, 0.97, 1], 12, 7, (f) => ({ edge: -2.0 + 0.9 * f, chord: 3.8 - 1.5 * f, thick: 0.13 }));
const tail = roundedRibs([0, 0.5, 0.85, 1], 3.6, 4, (f) => ({ edge: 5.3 + 0.3 * f, chord: 1.8 - 0.5 * f, thick: 0.1 }));
const fin = roundedRibs([0, 0.4, 0.8, 1], 2.3, 3, (f) => ({ edge: 5.1 + 0.6 * f, chord: 2.0 - 0.7 * f, thick: 0.1 }));
for (const side of [-1, 1]) {
  const spread = (ribs: typeof wing, y: number) => {
    const shape = loft(ribs, (out, up, z) => [side * out, y + up + out * 0.02, z], 6);
    return side > 0 ? shape : mirrored(shape);
  };
  part('Wing', spread(wing, -0.35), paint);
  part('Red wingtip', spread(tip, -0.35), red);
  part('Tailplane', spread(tail, 0.45), paint);
  part('Red fin', mirrored(loft(fin, (out, up, z) => [side * 3.1 + up, 0.05 + out, z], 6)), red);
  part('Fin root', ball, paint, [side * 3.1, 0.2, 6.1], [0.2, 0.4, 1.0]);
  const engine = side * 4.4;
  part('Engine nacelle', lathe([[0.5, -3.3], [0.72, -3.1], [0.78, -2.2], [0.62, 0.2], [0.2, 1.9], [0, 2.1]], 14, 12), paint, [engine, -0.35, 0]);
  part('Engine front', new CylinderGeometry(0.6, 0.6, 0.06, 14).rotateX(Math.PI / 2), black, [engine, -0.35, -3.24]);
  part('Red spinner', ball, red, [engine, -0.35, -3.45], [0.24, 0.24, 0.42]);
  for (const angle of [0.4, 0.4 + Math.PI / 3, 0.4 + Math.PI * 2 / 3]) {
    part('Propeller', new BoxGeometry(3.0, 0.16, 0.05).rotateZ(angle), black, [engine, -0.35, -3.42]);
  }
  part('Roundel', new CylinderGeometry(1.0, 1.0, 0.03, 20), red, [side * 7.6, 0.03, -0.35]);
  part('Roundel centre', new CylinderGeometry(0.45, 0.45, 0.03, 16), black, [side * 7.6, 0.05, -0.35]);
}
