import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, TorusGeometry } from '@iwsdk/core';
import { box } from './geometry.ts';
import { stencil } from './stencil.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The gunner's handheld Seeker ([ADR 63](../../docs/adr/63-gunner-tools.md)): a short launcher tube over a pistol grip,
// with a seeker dome at the front and a sighting ring standing above it. SEEKER is stencilled on a pale blue saddle on
// top so the tool names itself. Three lamps on the back cap show the missiles left, and the ring lights amber while
// the Seeker growls on a target and green once it has locked. The origin is the controller's grip point; the tube
// points along -Z. `client/seeker-view.ts` draws one in its clip or in the gunner's hand, and one for the crewmate.

const olive = new PaintMaterial({ color: 0x5a6449, shadowed: true });
const grip = new PaintMaterial({ color: 0x24261f, shadowed: true });
const plate = new PaintMaterial({ color: 0x8fc3dc, shadowed: true });
const ink = new PaintMaterial({ color: 0x1c1d19, shadowed: true });
const glass = new MeshBasicMaterial({ color: 0x2e6d7e });

/** The centre of the seeker dome at the front of the tube: where the Seeker's ray starts. */
export const seekerHead = [0, 0.06, -0.262] as const;
/** The dark colour of an unlit lamp or ring. */
export const seekerUnlit = 0x2b2e27;

const radius = 0.036;
const back = 0.09;
const front = -0.25;
const top = 0.1;

export const seeker = new Group();
seeker.name = 'Seeker';
// The handle leans back a little, as a pistol's does, under the tube's rear half.
const handle = box(seeker, [0.032, 0.105, 0.042], grip, [0, -0.008, 0.012]);
handle.rotation.x = 0.26;
box(seeker, [0.012, 0.004, 0.05], grip, [0, -0.012, -0.04], 'Trigger guard');
const tube = new Mesh(new CylinderGeometry(radius, radius, back - front, 16).rotateX(Math.PI / 2), olive);
tube.position.set(0, seekerHead[1], (back + front) / 2);
seeker.add(tube);
const rim = new Mesh(new CylinderGeometry(radius + 0.005, radius + 0.005, 0.018, 16).rotateX(Math.PI / 2), grip);
rim.position.set(0, seekerHead[1], front + 0.004);
seeker.add(rim);
const dome = new Mesh(new SphereGeometry(radius - 0.004, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), glass);
dome.name = 'Seeker dome';
dome.position.set(0, seekerHead[1], front);
seeker.add(dome);
const cap = new Mesh(new CylinderGeometry(radius + 0.004, radius + 0.004, 0.014, 16).rotateX(Math.PI / 2), grip);
cap.position.set(0, seekerHead[1], back + 0.004);
seeker.add(cap);
box(seeker, [0.05, 0.014, 0.13], plate, [0, top - 0.007, -0.06]);
stencil(seeker, 'SEEKER', 0.0066, 0.011, 0.0018, -0.004, top, ink);
// The sighting ring stands on a post above the front of the tube, upright and facing the gunner's eye.
box(seeker, [0.006, 0.034, 0.006], grip, [0, top + 0.012, -0.195]);
const ring = new Mesh(new TorusGeometry(0.022, 0.003, 8, 24), new MeshBasicMaterial({ color: seekerUnlit }));
ring.name = 'Seeker ring';
ring.position.set(0, top + 0.05, -0.195);
ring.userData.lamp = true;
seeker.add(ring);
// Each lamp has its own material so the client can light it.
for (const [index, x] of [[1, -0.018], [2, 0], [3, 0.018]] as const) {
  const lamp = box(seeker, [0.012, 0.012, 0.004], new MeshBasicMaterial({ color: seekerUnlit }),
    [x, seekerHead[1], back + 0.013], `Seeker lamp ${index}`);
  lamp.userData.lamp = true;
}
