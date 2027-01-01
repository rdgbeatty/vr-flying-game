import { BufferGeometry, Color, Float32BufferAttribute, Group, Mesh } from '@iwsdk/core';
import { PaintMaterial } from '../../../look/paint-material.ts';
import { maps, type MapId } from '../../../shared/maps.ts';
import { ball, box, dark, drum, flat, fuse, group, ivory, moving, pi, randomSource, red, slab, teal } from './parts.ts';
import { deskHeight, plate, runwayOn, toDesk } from './relief-model.ts';

const columns = 100, rows = 74;
const greens = [0x71863d, 0x7f9345, 0x90a04e, 0xa3ad5b, 0xb1ae72, 0xae9a74, 0xd0c8b6].map((hex) => new Color(hex));
const sand = new Color(0xe9cf92), cliff = new Color(0xa9824f), shallow = new Color(0x4fc4c4), water = new Color(0x1286a8);

/** The part of a map that a tray shows. */
export interface View {
  map: MapId;
  /** The middle of the map, this many times as large as the whole of it would be. */
  zoom: number;
  /** Where toys stand, and how much room each one needs, as the map measures them. */
  sites: readonly (readonly [number, number])[];
  clear: number;
}

/** The ground's height, level under each toy so that no hill grows through it. */
function levelled({ map, sites, clear }: View) {
  const stands = sites.map(([x, z]) => [x, z, deskHeight(map, x, z)] as const).filter(([, , y]) => y > 0);
  return (x: number, z: number) => {
    const own = deskHeight(map, x, z);
    if (own <= 0) return own;
    let height = own;
    for (const [u, v, y] of stands) {
      const t = (Math.hypot(u - x, v - z) - clear) / (clear * .45);
      if (t < 1) height = y + (height - y) * Math.max(0, t) ** 2;
    }
    return height;
  };
}

/** Land, beach and water as one carved sheet, cut to the round tray. */
function ground({ map, zoom }: View, height: (x: number, z: number) => number) {
  const heights = new Float32Array(columns * rows), inside = new Uint8Array(columns * rows);
  const position: number[] = [], color: number[] = [], index: number[] = [];
  const edge = { x: plate.x / zoom, z: plate.z / zoom };
  const cell = { x: edge.x * 2.06 / (columns - 1), z: edge.z * 2.06 / (rows - 1) };
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    let x = column * cell.x - edge.x * 1.03, z = row * cell.z - edge.z * 1.03;
    const reach = Math.hypot(x / edge.x, z / edge.z), i = row * columns + column;
    // Corners past the edge slide back onto it, which gives the sheet a clean rim.
    if (reach > 1) { x /= reach; z /= reach; }
    inside[i] = reach <= 1 ? 1 : 0;
    heights[i] = height(x, z);
    if (heights[i] > 0 && reach < 1) {
      // The last corner on land moves out to the water's edge, so the shore is a line and not a staircase.
      let nearest = 1, toX = 0, toZ = 0;
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const dx = u * cell.x, dz = v * cell.z;
        if (deskHeight(map, x + dx, z + dz) > 0) continue;
        let on = 0, off = 1;
        for (let n = 0; n < 5; n++) {
          const half = (on + off) / 2;
          if (deskHeight(map, x + dx * half, z + dz * half) > 0) on = half; else off = half;
        }
        if (on < nearest) { nearest = on; toX = dx * on; toZ = dz * on; }
      }
      x += toX * .9; z += toZ * .9;
    }
    position.push(x, Math.max(.0035, heights[i]), z);
  }
  const near = (row: number, column: number, reach: number, land: boolean) => {
    for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
      for (let c = Math.max(0, column - reach); c <= Math.min(columns - 1, column + reach); c++) {
        if (heights[r * columns + c] > 0 === land) return true;
      }
    }
    return false;
  };
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const h = heights[row * columns + column];
    let paint: Color;
    if (h <= 0) paint = near(row, column, 1, true) ? cliff : near(row, column, 3, true) ? shallow : water;
    else if (near(row, column, 1, false)) paint = sand;
    else paint = greens[Math.min(greens.length - 1, Math.round((h - .012) / .0125))];
    color.push(paint.r, paint.g, paint.b);
    if (!row || !column) continue;
    const d = row * columns + column, c = d - 1, b = d - columns, a = b - 1;
    if (inside[a] || inside[b] || inside[c] || inside[d]) index.push(a, c, b, b, c, d);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return new Mesh(geometry, new PaintMaterial({ vertexColors: true, flatShading: true, gloss: 0 }));
}

function tower(p: Group, x: number, z: number, y: number) {
  drum(p, .012, .005, 0xeacf8f, x, y + .002, z);
  for (let i = 0; i < 5; i++) drum(p, .009 - i * .0007, .009, i % 2 ? ivory : red, x, y + .007 + i * .009, z, .0083 - i * .0007, 12);
  drum(p, .0095, .003, dark, x, y + .049, z, .0095, 12);
  drum(p, .006, .01, flat(0xffde75), x, y + .055, z, .006, 10);
  drum(p, .0095, .007, red, x, y + .064, z, .001, 12);
}
function shed(p: Group, x: number, z: number, y: number, w: number) {
  box(p, w, w * .48, w * .84, ivory, x, y + w * .24, z);
  box(p, w * .72, w * .36, .002, teal, x, y + w * .18, z + w * .42);
  for (const side of [-1, 1]) box(p, w * .61, .004, w, red, x + side * w * .265, y + w * .56, z).rotation.z = -side * .31;
}

/** The home runway is drawn large enough to hold the miniature. Other airfields and helipads are marked at their places. */
function airfields(p: Group, map: MapId) {
  const { runway, servicePoints } = maps[map];
  for (const point of servicePoints) {
    const home = point.kind === 'runway' && point.runway === runway;
    const [x, z] = point.kind === 'runway' ? toDesk(map, point.runway.x, point.runway.z) : toDesk(map, point.x, point.z);
    const y = deskHeight(map, x, z);
    if (!home) {
      if (point.kind === 'runway') box(p, .009, .003, .036, point.friendly ? 0x526268 : 0x5e3532, x, y + .002, z);
      else drum(p, .007, .003, point.friendly ? 0xd8dccb : 0xa03322, x, y + .002, z, .007, 12);
      continue;
    }
    const length = .15, strip = group(p, x, y + .003, z);
    slab(strip, .05, .005, length, .004, 0x526268);
    for (const s of [-1, 1]) {
      box(strip, .0015, .0006, length - .008, ivory, s * .022, .003, 0);
      for (let i = -2; i <= 2; i++) box(strip, .004, .001, .014, ivory, i * .007, .003, s * (length / 2 - .014));
    }
    for (let i = -4; i <= 4; i++) box(strip, .002, .001, .01, ivory, 0, .003, i * length * .08);
    shed(p, x + .044, z + .03, y, .026);
    shed(p, x + .046, z - .002, y, .021);
    drum(p, .0015, .034, ivory, x - .034, y + .017, z + .03, .0015, 6);
    for (let i = 0; i < 4; i++) drum(p, .005 - i * .0006, .007, i % 2 ? ivory : red, x - .031 + i * .007, y + .033 - i * .001, z + .03, .0054 - i * .0006, 8).rotation.z = 1.47;
  }
}

function details(p: Group, { map, zoom, sites, clear }: View, height: (x: number, z: number) => number) {
  const random = randomSource(153), [homeX, homeZ] = runwayOn(map), edge = { x: plate.x / zoom, z: plate.z / zoom };
  airfields(p, map);
  const light = maps[map].obstacles.find(({ id }) => id === 'lighthouse');
  if (light && 'x' in light) {
    const [x, z] = toDesk(map, light.x, light.z);
    if (Math.hypot(x / edge.x, z / edge.z) < .95) tower(p, x, z, Math.max(.012, height(x, z)));
  }
  for (let i = 0, planted = 0; i < 2400 && planted < 90; i++) {
    const x = (random() * 2 - 1) * edge.x, z = (random() * 2 - 1) * edge.z;
    if (Math.hypot(x / edge.x, z / edge.z) > .93 || Math.abs(x - homeX) < .062 && Math.abs(z - homeZ) < .1) continue;
    const y = height(x, z);
    // Groves, on level ground, clear of the toys.
    if (y < .012 || Math.sin(x * 47 + 1) * Math.sin(z * 53) < .12 || y > .062) continue;
    if (Math.abs(height(x + .006, z) - y) > .004 || sites.some(([u, v]) => Math.hypot(u - x, v - z) < clear + .008)) continue;
    const h = .014 + random() * .015;
    drum(p, h * .28, h * .62, 0x1d6435, x, y + h * .36, z, h * .06, 6);
    drum(p, h * .21, h * .5, 0x388441, x, y + h * .74, z, 0, 6);
    planted++;
  }
  const sea = (x: number, z: number, room: number) =>
    [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]].every(([u, v]) => deskHeight(map, x + u, z + v) <= 0) &&
    sites.every(([u, v]) => Math.hypot(u - x, v - z) > clear + .01);
  for (let i = 0; i < 90; i++) {
    const a = random() * 2 * pi, r = .5 + random() * .44, x = edge.x * r * Math.sin(a), z = edge.z * r * Math.cos(a);
    if (sea(x, z, .03)) box(p, .004 + .013 * random(), .0005, .0012, i % 2 ? 0x73ced0 : 0x50b6c0, x, .0042, z);
  }
  for (const [u, v, a] of [[-.77, .3, -.6], [.82, .23, .76], [-.72, -.43, .92], [.62, -.66, 2.2]]) {
    const x = u * edge.x, z = v * edge.z;
    if (!sea(x, z, .02)) continue;
    const boat = group(p, x, .008, z);
    boat.rotation.y = a;
    ball(boat, .007, .0055, .017, ivory);
    box(boat, .008, .008, .013, red, 0, .006, .002);
  }
}

/** A map carved to fill a tray `plate` across. */
export function relief(view: View) {
  const root = moving(new Group()), extras = group(root), height = levelled(view);
  root.name = `Relief · ${maps[view.map].label}`;
  details(extras, view, height);
  fuse(extras);
  root.add(ground(view, height));
  return root;
}
