import { CatmullRomCurve3, Group, Shape, TubeGeometry, Vector3 } from '@iwsdk/core';
import { ball, batch, body, box, brass, dark, deg, drum, edge, flat, group, ivory, label, pi, randomSource, red, ring, screw, shadow, shapeMesh, slab, teal } from './parts.ts';

export const jobs = ['west', 'north', 'east'] as const;
export type Job = typeof jobs[number];
const boardHeight = .885;
const boardDepth = .787;
const sites = { west: [-.266, .071, -.001], north: [.009, .092, -.128], east: [.261, .052, .012] } as const;

// A carved island, with exaggerated landmarks and distances chosen for legibility on a model.
const outline: [number, number][] = [
  [-.35, .022], [-.295, -.044], [-.211, -.072], [-.182, -.12], [-.12, -.15], [-.098, -.22],
  [-.046, -.226], [.018, -.218], [.067, -.182], [.12, -.19], [.184, -.147], [.205, -.102],
  [.30, -.065], [.344, -.028], [.33, .018], [.267, .054], [.206, .038], [.175, .073],
  [.22, .121], [.159, .16], [.075, .159], [.043, .207], [-.046, .206], [-.104, .17],
  [-.171, .185], [-.235, .15], [-.248, .102], [-.19, .072], [-.226, .038], [-.307, .062]
];
function contour(p: Group, points: [number, number][], x: number, z: number, k: number, h: number, base: number, color: number) {
  const s = new Shape();
  const xy = points.map(([u, v]) => [u * k, -v * k]);
  for (let i = 0; i < xy.length; i++) {
    const last = xy[(i + xy.length - 1) % xy.length], [a, b] = xy[i], [c, d] = xy[(i + 1) % xy.length];
    if (!i) s.moveTo((last[0] + a) / 2, (last[1] + b) / 2);
    s.quadraticCurveTo(a, b, (a + c) / 2, (b + d) / 2);
  }
  s.closePath();
  shapeMesh(p, s, h, Math.min(.003, h * .26), color, x, base + h / 2, z);
}
function hill(p: Group, x: number, z: number, w: number, d: number, y: number, n: number) {
  const points: [number, number][] = [];
  for (let i = 0; i < 20; i++) {
    const a = i * pi / 10, v = 1 + .09 * Math.sin(4 * a + x * 33) + .09 * Math.cos(3 * a);
    points.push([w * v * Math.cos(a), d * v * Math.sin(a)]);
  }
  for (let i = 0; i < n; i++) {
    const scale = 1 - i * .78 / n;
    contour(p, points, x + .003 * i, z - .004 * i, scale, .014, y + .013 * i, [0x759937, 0x89a943, 0xa7bf4b, 0xbbc866][i]);
  }
}
function tree(p: Group, x: number, z: number, y: number, h: number) {
  drum(p, h * .053, h * .57, 0x633b1d, x, y + h * .24, z, h * .053, 6);
  drum(p, h * .26, h * .53, 0x1d6435, x, y + h * .48, z, h * .06, 8);
  drum(p, h * .21, h * .51, 0x388441, x, y + h * .75, z, h * .02, 8);
}
function tower(p: Group, x: number, z: number, y: number) {
  drum(p, .024, .009, 0xeacf8f, x, y + .004, z, .024);
  for (let i = 0; i < 5; i++)drum(p, .018 - i * .0014, .017, i % 2 ? ivory : red, x, y + .014 + i * .017, z, .0166 - i * .0014);
  drum(p, .018, .005, dark, x, y + .093, z);
  drum(p, .012, .02, flat(0xffde75), x, y + .104, z);
  for (let i = 0; i < 6; i++) drum(p, .001, .022, dark, x + .012 * Math.sin(i * pi / 3), y + .104, z + .012 * Math.cos(i * pi / 3), .001, 6);
  drum(p, .018, .012, red, x, y + .121, z, .003);
  ball(p, .004, .005, .004, brass, x, y + .13, z);
}
function hangar(p: Group, x: number, z: number, w: number) {
  box(p, w, w * .48, w * .84, ivory, x, .026 + w * .24, z);
  box(p, w * .72, w * .36, .002, teal, x, .026 + w * .18, z + w * .42);
  for (const side of [-1, 1]) box(p, w * .61, .004, w, red, x + side * w * .265, .026 + w * .56, z).rotation.z = -side * .31;
}
function strip(p: Group) {
  const field = group(p, 0, .027, .119);
  field.rotation.y = .11;
  slab(field, .275, .004, .053, .006, 0x526268);
  for (const s of [-1, 1]) {
    box(field, .266, .0006, .0015, ivory, 0, .0024, s * .023);
    for (let i = -2; i <= 2; i++)box(field, .016, .001, .004, ivory, s * .118, .0025, i * .007);
  }
  for (let i = -5; i <= 5; i++)box(field, .011, .001, .002, ivory, i * .018, .0025, 0);
  batch(field);
  hangar(p, -.118, .061, .034); hangar(p, -.162, .072, .028);
  drum(p, .002, .049, ivory, .13, .05, .075);
  for (let i = 0; i < 4; i++) drum(p, .006 - i * .0007, .009, i % 2 ? ivory : red, .134 + i * .009, .075 - i * .001, .075, .0065 - i * .0007, 10).rotation.z = 1.47;
}
function route(p: Group, job: Job) {
  const [x, , z] = sites[job];
  const line = new CatmullRomCurve3([
    new Vector3(.034, .032, .12), new Vector3(.07, .041, .058),
    new Vector3(x * .66, job === 'north' ? .082 : .08, z + .045), new Vector3(x, .046, z + .019)
  ]);
  const dots = flat(0xffe785);
  for (const v of line.getSpacedPoints(15)) ball(p, .0048, .0048, .0048, dots, v.x, v.y, v.z);
  batch(p);
}

export function island(parent: Group) {
  const table = group(parent, 0, boardHeight, -boardDepth);
  table.rotation.x = 10 * deg;
  shadow(parent, 1.04, .8, .016, .802, -boardDepth, .85);
  const base = group(table);
  const tablet = group(table, 0, .018, .232);
  tablet.rotation.x = .32;
  slab(tablet, .322, .013, .049, .009, brass);
  slab(tablet, .305, .004, .041, .005, teal, 0, .008);
  const brief = label(tablet, '', .29, .026, 0, .0105, 0);
  const disk = (r: number, y: number, h: number, c: Parameters<typeof drum>[3]) => {
    const m = drum(base, r, h, c, 0, y, 0, r, 128); m.scale.z = .76;
  };
  disk(.425, -.055, .089, 0x58311f);
  disk(.429, -.013, .007, brass);
  disk(.425, -.007, .009, 0x183f41);
  disk(.415, -.002, .006, edge);
  disk(.403, .001, .003, 0x1286a8);
  ring(base, .404, .003, brass, 0, .003).scale.y = .76;
  for (let i = 0; i < 12; i++) {
    const a = i * pi / 6;
    screw(base, .414 * Math.sin(a), .002, .414 * .76 * Math.cos(a), .0056);
  }
  const rng = randomSource(153);
  for (let i = 0; i < 240; i++) {
    const a = rng() * 2 * pi, r = .255 + rng() * .116;
    box(base, .004 + .013 * rng(), .0005, .0012, i % 2 ? 0x73ced0 : 0x50b6c0, r * Math.sin(a), .003, .76 * r * Math.cos(a));
  }
  contour(base, outline, 0, 0, 1.073, .003, .003, 0x50d1cb);
  contour(base, outline, 0, 0, 1.035, .004, .006, 0xffe6a2);
  contour(base, outline, 0, 0, 1, .012, .009, 0xc99558);
  contour(base, outline, 0, 0, .987, .007, .019, 0x99b640);
  hill(base, -.09, -.086, .107, .077, .025, 4);
  hill(base, .102, -.074, .097, .077, .025, 3);
  hill(base, -.20, .127, .039, .034, .025, 1);
  tower(base, -.189, .13, .038);
  for (let i = 0; i < 71; i++) {
    const j = Math.floor(rng() * outline.length), [x, z] = outline[j], [u, v] = outline[(j + 1) % outline.length];
    const f = .3 + .4 * rng(), k = .98 + .045 * rng();
    drum(base, .007 + .008 * rng(), .008 + .013 * rng(), i % 2 ? 0xc29560 : 0xe2c387,
      k * (x + f * (u - x)), .012, k * (z + f * (v - z)), .005, 6);
  }
  for (const [x, z] of [[-.14, -.015], [-.043, .027], [.15, -.01], [.26, -.029], [.172, .106], [-.12, -.127], [.083, -.148]]) {
    for (let i = 0; i < 8; i++) {
      const u = x + (rng() - .5) * .066, v = z + (rng() - .5) * .031;
      tree(base, u, v, .025, .023 + rng() * .036);
    }
  }
  for (let i = 0; i < 7; i++) {
    const x = .215 + .014 * i, z = .138 + .024 * Math.sin(2 * i);
    drum(base, .014, .011, 0xd5b37a, x, .008, z, .009, 7);
  }
  const road = [[-.10, .09], [-.095, .034], [-.07, .007], [.005, .021], [.1, .048], [.187, .007], [.225, .018]];
  body(base, new TubeGeometry(new CatmullRomCurve3(road.map(([x, z]) => new Vector3(x, .025, z))), 46, .004, 6), 0xe5c47a);
  // Small boats leave carved wakes on the edge of the bay.
  for (const [x, z, a] of [[-.302, .122, -.6], [.312, .077, .76], [-.221, -.14, .92]]) {
    const boat = group(base, x, .008, z);
    boat.rotation.y = a;
    ball(boat, .008, .0065, .019, ivory);
    box(boat, .009, .009, .015, red, 0, .006, .002);
    for (const side of [-1, 1]) box(boat, .0018, .001, .034, 0x9de9ea, side * .009, -.004, .023).rotation.y = side * .34;
    batch(boat);
  }
  strip(base);
  batch(base);

  const posts = jobs.map(job => {
    const [x, y, z] = sites[job];
    const root = group(table, x, .027, z);
    const foot = group(root);
    drum(foot, .025, .006, brass, 0, .003, 0, .02);
    drum(foot, .003, y + .02, brass, 0, (y + .02) / 2, 0);
    for (const s of [-1, 1]) {
      const peg = group(foot, s * .022, .012, .022);
      peg.rotation.x = pi * .17;
      drum(peg, .011, .006, red);
      drum(peg, .007, .001, ivory, 0, .0035);
      drum(peg, .003, .001, red, 0, .0042);
      batch(peg);
    }
    const plate = group(root, 0, y + .038, 0);
    plate.rotation.x = pi * .30;
    plate.rotation.z = -x * .29;
    const w = job === 'north' ? .212 : .179;
    const frame = slab(plate, w + .006, .007, .053, .009, edge);
    const face = slab(plate, w, .008, .047, .007, teal, 0, .002);
    const name = label(plate, '', w - .012, .022, 0, .0065, 0);
    const pin = ball(root, .006, .007, .006, brass, 0, y + .067, -.012);
    const trail = group(table);
    route(trail, job);
    return { job, name, root, plate, frame, face, pin, trail };
  });
  return { table, posts, brief };
}
