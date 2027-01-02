import { ExtrudeGeometry, Group, Path, Shape, ShapeGeometry } from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { tube } from './cabin.ts';
import { add, box, handle, inside, loft, part, rod, role } from './fittings.ts';
import { scopeHead } from './laser-scope.scene-asset.ts';

// The Kestrel gunner's dash and the laser scope that lies in it ([ADR 85](../../docs/adr/85-gunner-stations.md)). The dash's
// left wing is turned to the gunner, so the scope, which lies glass up in a well there, stands up on one hinge and faces them
// without twisting. The Seeker stands beside it. Everything is in the seat's frame, eye at the origin, for a stick in the right
// hand; `client/dash-scope.ts` moves the scope.

/** How far the wing is turned to the gunner, in radians to the left. In its frame the eye is straight up +Z from the scope. */
export const wingTurn = 0.448;
const cos = Math.cos(wingTurn), sin = Math.sin(wingTurn);
/** The height of the dash's top. */
const top = -0.470, thick = 0.050;
/** Where the Seeker stands: its foot, as the foot of the Bulwark's yoke is there. */
export const dashSeeker: Vec3 = [-0.034, -0.688, -0.560];
/** The yellow handle on the head's near edge, and the bracket under it that the posts hold, in the head's frame. */
export const dashHandle: Vec3 = [0, -0.320, 0.080];
/** The rod behind the handle that the posts hold, from the handle. Nothing stands before the words on the plate. */
export const dashYoke = { y: 0.030, z: -0.036 } as const;
/** The bottom of the well the scope lies in. */
export const wellFloor = top - 0.120;
/** Where the posts come out of the dash, on the wing. */
export const dashPost = { x: 0.056, y: top - 0.050, z: -0.436 } as const;

/** A point on the wing, `across` to its right and `away` from the eye, as x and -z in the seat. */
const wing = (across: number, away: number) => [-sin * away + cos * across, cos * away + sin * across] as const;

/** Points round the RECENTER key as it lies in the dash, `radius` from its middle, between two angles in degrees from the right. */
const roundKey = (radius: number, from: number, to: number) => Array.from({ length: 8 }, (_, i) => {
  const angle = (from + (to - from) * i / 7) * Math.PI / 180;
  return wing(-0.105 + Math.cos(angle) * radius, 0.4577 + Math.sin(angle) * radius);
});

/** A path through `points` with its corners rounded off. */
function rounded<T extends Path>(path: T, points: readonly (readonly [number, number])[], radius: number) {
  const n = points.length, toward = ([x, y]: readonly [number, number], [u, v]: readonly [number, number]) => {
    const way = Math.hypot(u - x, v - y), share = Math.min(0.5, radius / way);
    return [x + (u - x) * share, y + (v - y) * share] as const;
  };
  points.forEach((corner, i) => {
    const from = toward(corner, points[(i + n - 1) % n]), to = toward(corner, points[(i + 1) % n]);
    if (i) path.lineTo(...from); else path.moveTo(...from);
    path.quadraticCurveTo(...corner, ...to);
  });
  path.closePath();
  return path;
}

const outline = [[0.385, 0.435], [0.385, 0.735], [-0.075, 0.735], wing(0.155, 0.775), wing(-0.174, 0.775), ...roundKey(0.067, 190, 305),
  wing(-0.045, 0.423), [-0.045, 0.435]] as const;
/** The near left corner of both goes round the RECENTER key, which is at the end of the scope's plate. */
const well = [wing(0.105, 0.447), wing(0.105, 0.500), wing(0.142, 0.565), wing(0.142, 0.740), wing(-0.142, 0.740), wing(-0.142, 0.565),
  wing(-0.155, 0.520), ...roundKey(0.052, 180, 347)] as const;

/** The dash itself, which is dressed with the cabin. */
export function gunnerDash(parent: Group) {
  const face = rounded(new Shape(), outline, 0.030);
  face.holes.push(rounded(new Path(), [...well].reverse(), 0.016));
  const bevel = 0.004;
  add(parent, new ExtrudeGeometry(face, { depth: thick - bevel * 2, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel, bevelThickness: bevel, curveSegments: 5 })
    .rotateX(-Math.PI / 2).translate(0, top - thick + bevel, 0), role.dash);
  // The padded edge toward the gunner.
  const edge = ([x, away]: readonly [number, number], drop = 0): Vec3 => [x, top - 0.014 - drop, -away + 0.004];
  add(parent, tube([edge([0.380, 0.470], 0.004), edge([0.355, 0.436]), edge([0.10, 0.434]), edge([-0.045, 0.434]), edge(wing(0, 0.428)), edge(wing(-0.046, 0.424)),
    ...roundKey(0.063, 305, 190).map((point) => edge(point)), edge(wing(-0.174, 0.475), 0.004)], 0.0165, 60, 10), role.pad);
  // The well the scope lies in.
  const hole = rounded(new Shape(), well, 0.016).getPoints(4);
  const ring = (y: number) => hole.slice(0, -1).map(({ x, y: away }): Vec3 => [x, y, -away]);
  add(parent, loft([ring(top - 0.002), ring(wellFloor)]), inside.dark);
  add(parent, new ShapeGeometry(rounded(new Shape(), well, 0.016)).rotateX(-Math.PI / 2).translate(0, wellFloor, 0), role.dark);
  // Its outside, under the dash, which the gunner sees over the near edge.
  add(parent, loft([ring(top - thick + 0.002), ring(wellFloor)]), role.dash);
  // What carries it: a panel down to the nose, the stick's shelf, and the wedge behind the Seeker.
  add(parent, box(0.78, 0.30, 0.030), role.wall, [0, top - 0.190, -0.700]);
  for (const x of [-0.30, 0.34]) add(parent, box(0.024, 0.20, 0.24), role.wall, [x, top - 0.135, -0.590]);
  const shelf = rounded(new Shape(), [[0.130, 0.300], [0.310, 0.300], [0.310, 0.520], [0.130, 0.520]], 0.040);
  add(parent, new ExtrudeGeometry(shelf, { depth: 0.022, bevelEnabled: true, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel, curveSegments: 5 })
    .rotateX(-Math.PI / 2).translate(0, -0.590, 0), role.dash);
  const wedge = new Shape();
  wedge.moveTo(0.462, top - 0.006);
  wedge.lineTo(0.553, top + 0.086);
  wedge.lineTo(0.640, top - 0.006);
  wedge.closePath();
  add(parent, new ExtrudeGeometry(wedge, { depth: 0.120, bevelEnabled: true, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel }).rotateY(Math.PI / 2)
    .translate(dashSeeker[0] - 0.060, 0, 0), role.dash);
  // Over the well while the gunner has no scope.
  const cover = part(parent, 'Scope well cover');
  add(cover, new ExtrudeGeometry(rounded(new Shape(), well, 0.020), { depth: 0.004, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.008, bevelThickness: 0.002, curveSegments: 4 })
    .rotateX(-Math.PI / 2).translate(0, top, 0), role.plate);
  return cover;
}

export const dashScope = new Group();
dashScope.name = 'Dash scope';
const head = scopeHead();
dashScope.add(head);
// The handle is on the head's near edge. The hand lifts it, and the head stands up behind it.
const grab = part(head, 'Scope handle', true, dashHandle);
handle(grab, 'Scope handle bar', [[-0.066, 0, 0], [-0.022, 0, 0], [0.022, 0, 0], [0.066, 0, 0]], 0.0125);
for (const side of [-1, 1]) add(grab, box(0.014, 0.044, 0.016), role.metal, [side * 0.036, 0.014, -0.016], [-0.80, 0, 0]);
add(grab, rod(0.0085, 0.150), role.metal, [0, dashYoke.y, dashYoke.z], [0, 0, Math.PI / 2]);
for (const side of ['left', 'right']) {
  const post = part(dashScope, `Scope ${side} post`, true);
  add(post, rod(0.0095, 1).translate(0, 0.5, 0), role.metal);
}
