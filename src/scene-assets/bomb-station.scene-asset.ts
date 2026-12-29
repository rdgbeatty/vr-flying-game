import { Group, InstancedMesh, Matrix4, Object3D } from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { tube } from './cabin.ts';
import { plate } from './control-panel.scene-asset.ts';
import { add, bombStick, box, fireButton, handle, inside, lampRow, loft, loop, part, rod, role } from './fittings.ts';
import { bombLamp } from './missile-lamp.ts';
import { placard } from './placards.ts';

// The Bulwark nose gunner's glide bomb station ([ADR 85](../../docs/adr/85-gunner-stations.md)), a quarter turn to the
// side. A headpiece with the bomb's picture rides a curved track down the inside of the turret's ball, and a chain along
// the track opens the box in the sill as it comes: its lid stands up with the range bar inside, and the bomb's stick
// stands up beside FIRE. The origin is the gunner's eye, and the station faces it along +Z from -Z.
// `client/bomb-station.ts` turns it into place and moves it. Parts marked `handed` swap sides with Stick on left.

const quarter = Math.PI / 2;
/** The track is part of a circle about the ball's middle, which is this far below the eye. */
export const trackCentre = -0.240;
const track = 0.590;
/** Where the headpiece is on the track, in radians up from level ahead of that middle, down and put away. */
export const visorAngle = { down: 0.430, away: 1.200 } as const;
export const visorTrack = track - 0.066;
/** The screen, and how far the front slides out on its bellows. */
export const visorScreen = [0.360, 0.218] as const;
export const visorReach = 0.330;
/** The sill box's lid round its hinge, put away and open. */
export const lidTurn = { shut: Math.PI, open: quarter - 0.08 } as const;
/** The range bar in the lid. */
export const lidRange = [0.286, 0.058] as const;
/** The chain's pitch, in radians round the track. */
export const chainPitch = 1.76 / 32;

const [w, h] = visorScreen;
const onTrack = (angle: number, radius: number, x = 0): Vec3 =>
  [x, trackCentre + Math.sin(angle) * radius, -Math.cos(angle) * radius];
const run = (from: number, to: number, radius: number, x: number, count: number) =>
  Array.from({ length: count }, (_, i) => onTrack(from + (to - from) * i / (count - 1), radius, x));

export const bombStation = new Group();
bombStation.name = 'Bomb station';
const rail = 0.140, chainSide = -rail - 0.030;
for (const x of [-rail, rail]) add(bombStation, tube(run(-0.34, 1.50, track + 0.016, x, 30), 0.0120, 60, 8), role.frame);
for (const angle of [-0.30, 0.98, 1.46]) add(bombStation, box(rail * 2 + 0.040, 0.026, 0.016), role.brass, onTrack(angle, track + 0.018), [angle, 0, 0]);
const handed = (node: Object3D) => { node.userData.handed = true; return node; };

// The chain turns about the track's middle by a link or two at a time, so it seems to run.
const chain = handed(part(bombStation, 'Station chain', true, [chainSide, trackCentre, 0]));
const links = 32, place = new Matrix4();
for (const [offset, width] of [[0, 0.0140], [0.5, 0.0060]] as const) {
  const row = new InstancedMesh(box(width, 0.0175, 0.0060).translate(0, 0, -(track + 0.012)), role.brass, links);
  for (let i = 0; i < links; i++) row.setMatrixAt(i, place.makeRotationX(-0.30 + (i + offset) * chainPitch));
  chain.add(row);
}
for (const [i, angle] of [-0.30, 1.46].entries()) {
  const [, y, z] = onTrack(angle, track + 0.012);
  const wheel = handed(part(bombStation, `Station sprocket ${i + 1}`, true, [chainSide, y, z]));
  add(wheel, rod(0.026, 0.006, 0.026, 24), role.metal, [0, 0, 0], [0, 0, quarter]);
  for (let tooth = 0; tooth < 12; tooth++) {
    const at = tooth / 12 * Math.PI * 2;
    add(wheel, box(0.005, 0.0075, 0.0075), role.metal, [0, Math.cos(at) * 0.028, Math.sin(at) * 0.028], [at, 0, 0]);
  }
}
const carriage = part(bombStation, 'Station carriage', true, [0, trackCentre, 0]);
for (const x of [-rail, rail]) add(carriage, box(0.034, 0.110, 0.036), role.dark, [x, 0, -(track + 0.004)]);

// The headpiece, with its origin at the middle of its glass, which looks along +Z.
const visor = part(bombStation, 'Station visor', true);
add(visor, box(rail * 2, 0.050, 0.030), role.metal, [0, 0, -0.088]);
add(visor, plate(w + 0.024, h + 0.022, 0.070, 0.062), role.wall, [0, 0, -0.014]);
add(visor, plate(w + 0.014, h + 0.012, 0.012, 0.060), role.frame, [0, 0, -0.004]);
const brow = part(visor, 'Station brow', false, [0, h / 2 + 0.036, -0.010]);
add(brow, plate(0.262, 0.044, 0.026, 0.012), role.dash);
placard(brow, 'bombs-eye', 0.134, [-0.052, 0, 0.0010], { name: 'Station eye sign' });
lampRow(brow, 'Station visor lamps', bombLamp(0.030), 0.030, [0.040, 0, 0.0010], 0.035);

const front = part(visor, 'Station front', true, [0, 0, 0.002]);
// Rubber moulded to a face, with a notch for the nose.
const mouth = (x: number, y: number) => 0.044 + 0.62 * x * x - (y < -0.05 ? 0.024 * Math.exp(-((x / 0.026) ** 2)) : 0);
const outer = loop(w + 0.004, h + 0.004, () => 0.002, 5, 72);
const rim = loop(w + 0.016, h + 0.012, mouth, 4.1, 72);
add(front, loft([outer, loop(w + 0.026, h + 0.022, (x, y) => mouth(x, y) * 0.55, 4.4, 72), rim]), role.pad);
add(front, loft([outer, loop(w + 0.008, h + 0.006, (x, y) => mouth(x, y) * 0.5, 5, 72), rim]), inside.pad);
add(front, tube(rim, 0.0085, 110, 8, true), role.pad);
add(front, plate(w + 0.010, h + 0.010, 0.004, 0.026), role.dark, [0, 0, 0.0020]);
const screen = new Object3D();
screen.name = 'Station screen';
screen.position.z = 0.003;
screen.userData.moving = true;
front.add(screen);
for (const x of [-1, 1]) {
  const edge = w / 2 + 0.016, far = edge + 0.054, side = x < 0 ? 'left' : 'right';
  handle(front, `Station ${side} handle`, [[x * edge, 0.078, 0], [x * (far - 0.014), 0.074, 0.022], [x * far, 0.050, 0.034], [x * far, 0, 0.038],
    [x * far, -0.050, 0.034], [x * (far - 0.014), -0.074, 0.022], [x * edge, -0.078, 0]], 0.0140);
  part(front, `Station ${side} hold`, true, [x * far, 0, 0.038]);
}
// The bellows between the case and the front, one metre long before the client squeezes them.
const bellows = part(visor, 'Station bellows', true);
const folds = 30;
add(bellows, loft(Array.from({ length: folds + 1 }, (_, i) =>
  loop(w - (i % 2 ? 0.030 : 0.002), h - (i % 2 ? 0.030 : 0.002), () => i / folds, 5, 40))), role.pad);
for (const x of [-1, 1]) add(bellows, rod(0.0050, 1), role.metal, [x * (w / 2 + 0.006), -h * 0.30, 0.5], [quarter, 0, 0]);

// The box in the sill, whose top looks up at the gunner along +Z.
const deep = 0.206, across = 0.360, tall = 0.196;
const sill = part(bombStation, 'Station sill', false, [0, -0.418, -0.395], [-quarter + 0.20, 0, 0]);
add(sill, plate(across, deep, 0.150, 0.020), role.wall);
add(sill, plate(across - 0.022, deep - 0.022, 0.004, 0.014), role.dash, [0, 0, 0.002]);
bombStick(handed(part(sill, 'Station stick foot', true, [0.128, -0.026, 0.004])));
handed(fireButton(sill, 0.112, 0.080, [-0.050, -0.010, 0.003]));
const hinge = part(sill, 'Station hinge', false, [0, deep / 2 - 0.004, 0.006]);
add(hinge, rod(0.0065, across - 0.03), role.brass, [0, 0, 0], [0, 0, quarter]);
const lid = part(hinge, 'Station lid', true);
add(lid, plate(across - 0.006, tall, 0.012, 0.018), role.frame, [0, tall / 2, 0]);
const top = part(lid, 'Station lid top', false, [0, tall / 2, -0.0122]);
top.rotation.set(0, Math.PI, Math.PI);
add(top, plate(across - 0.030, tall - 0.026, 0.004, 0.014), role.wall, [0, 0, 0.002]);
placard(top, 'badge', 0.104, [-0.088, 0.010, 0.0034]);
placard(top, 'glide-bomb-name', 0.160, [0.052, 0.034, 0.0034]);
lampRow(top, 'Station lid lamps', bombLamp(0.038), 0.038, [0.010, -0.010, 0.0034], 0.044);
const pull = part(top, 'Station pull', false, [0, -tall / 2 + 0.004, 0.026]), long = 0.170;
handle(pull, 'Station lid handle', [[-long / 2, 0.012, -0.030], [-long / 2 + 0.003, 0.004, -0.006], [-long / 2 + 0.022, 0, 0.004], [0, -0.001, 0.007],
  [long / 2 - 0.022, 0, 0.004], [long / 2 - 0.003, 0.004, -0.006], [long / 2, 0.012, -0.030]], 0.0135);
part(pull, 'Station lid hold', true, [0, 0, 0.007]);
const gauge = handed(part(lid, 'Station gauge', false, [-0.026, 0, 0]));
add(gauge, plate(lidRange[0] + 0.014, lidRange[1] + 0.014, 0.009, 0.007, [...lidRange]), role.bezel, [0, 0.080, 0.007]);
add(gauge, box(lidRange[0], lidRange[1], 0.001), role.dark, [0, 0.080, 0.0004]);
const range = new Object3D();
range.name = 'Station range';
range.position.set(0, 0.080, 0.0014);
range.userData.moving = true;
gauge.add(range);
placard(gauge, 'glide-bomb', 0.112, [-0.086, 0.030, 0.0012]);
lampRow(gauge, 'Station gauge lamps', bombLamp(0.030), 0.030, [-0.002, 0.030, 0.0012], 0.036);
