import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry } from '@iwsdk/core';
import { box } from './geometry.ts';
import { stencil } from './stencil.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The gunner's glide stick ([ADR 63](../../docs/adr/63-gunner-tools.md)): a small control box over a pistol grip, with
// a thumb-sized joystick standing on the front of its lid. GLIDE is stencilled on an amber plate behind the joystick
// so the tool names itself. Three lamps on the back show the glide bombs left. While a bomb flies, the joystick
// leans the way the gunner steers it. The origin is the controller's grip point and the box faces along -Z.
// `client/glide-stick-view.ts` draws it in its clip or in the gunner's hand.

const shell = new PaintMaterial({ color: 0x3d4147, shadowed: true });
const grip = new PaintMaterial({ color: 0x24261f, shadowed: true });
const plate = new PaintMaterial({ color: 0xe0a34a, shadowed: true });
const ink = new PaintMaterial({ color: 0x1c1d19, shadowed: true });
const knob = new PaintMaterial({ color: 0xc9732e, shadowed: true });

/** The dark colour of an unlit lamp. */
export const glideStickUnlit = 0x2b2e27;
/** A point at the front of the box, where a `HandTool` would start its ray; the glide stick sends none. */
export const glideStickHead = [0, 0.05, -0.1] as const;
/** How far the joystick leans at full deflection, in radians. */
export const glideStickLean = 0.45;

const back = 0.05;
const front = -0.09;
const top = 0.07;

export const glideStick = new Group();
glideStick.name = 'Glide stick';
// The handle leans back a little, as the Seeker's does.
const handle = box(glideStick, [0.032, 0.105, 0.042], grip, [0, -0.008, 0.012]);
handle.rotation.x = 0.26;
box(glideStick, [0.012, 0.004, 0.05], grip, [0, -0.012, -0.04], 'Trigger guard');
box(glideStick, [0.074, top - 0.03, back - front], shell, [0, (top + 0.03) / 2, (back + front) / 2]);
box(glideStick, [0.056, 0.004, 0.056], plate, [0, top + 0.002, 0.016]);
stencil(glideStick, 'GLIDE', 0.0068, 0.012, 0.0018, 0.022, top + 0.004, ink);
// The joystick pivots at the lid; `client/glide-stick-view.ts` leans it. It stays out of the merge so it can move.
const lever = new Group();
lever.name = 'Glide stick lever';
lever.position.set(0, top, -0.055);
lever.userData.moving = true;
glideStick.add(lever);
const boot = new Mesh(new CylinderGeometry(0.014, 0.018, 0.008, 12), grip);
boot.position.y = 0.004;
lever.add(boot);
const shaft = new Mesh(new CylinderGeometry(0.004, 0.005, 0.034, 8), grip);
shaft.position.y = 0.021;
lever.add(shaft);
const ball = new Mesh(new SphereGeometry(0.009, 12, 8), knob);
ball.position.y = 0.041;
lever.add(ball);
// Each lamp has its own material so the client can light it.
for (const [index, x] of [[1, -0.018], [2, 0], [3, 0.018]] as const) {
  const lamp = box(glideStick, [0.012, 0.012, 0.004], new MeshBasicMaterial({ color: glideStickUnlit }),
    [x, 0.05, back + 0.002], `Glide lamp ${index}`);
  lamp.userData.lamp = true;
}
