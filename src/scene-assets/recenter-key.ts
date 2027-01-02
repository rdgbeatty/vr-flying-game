import { CircleGeometry, CylinderGeometry, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, TorusGeometry } from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { add, part, role } from './fittings.ts';
import { placard } from './placards.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The round RECENTER key of a laser scope ([ADR 85](../../docs/adr/85-gunner-stations.md)). The whole key goes in and sends the
// beam ahead of the aircraft. The aircraft on it is seen from above, nose up, and a red dot shows which way the beam points:
// on the edge is level, and in the middle is straight down. `client/beam-dial.ts` moves the dot and lights the key.

/** The key and the collar it stands in, in metres. */
export const recenterRadius = 0.040, recenterCollar = 0.046;
/** How far from the middle the dot of a level beam is. */
export const dialReach = 0.0210;

const quarter = Math.PI / 2;
const cream = new PaintMaterial({ color: 0xd8cfae, shadowed: true });
const beamRed = new MeshBasicMaterial({ color: 0xff4630, toneMapped: false });
const disc = (radius: number, depth: number) => new CylinderGeometry(radius, radius, depth, 48).rotateX(quarter);

/** The collar that the key stands in, whose face is at `at`. */
export function recenterBed(parent: Object3D, [x, y, z]: Vec3, collar = role.brass) {
  add(parent, disc(recenterCollar, 0.026), role.dark, [x, y, z - 0.014]);
  add(parent, new TorusGeometry(recenterRadius + 0.0035, 0.0030, 8, 48), collar, [x, y, z + 0.0005]);
}

export function recenterKey(parent: Object3D, at: Vec3) {
  const key = part(parent, 'Scope recenter', true, at);
  const cap = add(key, disc(recenterRadius, 0.020), cream, [0, 0, 0.003]);
  cap.name = 'Scope recenter key';
  cap.userData.lamp = true;
  placard(key, 'recenter', recenterRadius * 2, [0, 0, 0.0136]);
  const mark = (name: string, geometry: PlaneGeometry | CircleGeometry, z: number) => {
    const mesh = new Mesh(geometry, beamRed);
    mesh.name = name;
    mesh.userData.lamp = true;
    mesh.position.z = z;
    key.add(mesh);
    return mesh;
  };
  // One unit long from the middle, and stretched to the dot.
  mark('Scope beam line', new PlaneGeometry(0.0024, 1).translate(0, 0.5, 0), 0.0142).scale.y = dialReach;
  mark('Scope beam dot', new CircleGeometry(0.0042, 20), 0.0146);
  return key;
}
