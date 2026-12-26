import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Group, InstancedMesh, Mesh, Object3D, SphereGeometry, CylinderGeometry, Vector3 } from '@iwsdk/core';
import { PaintMaterial } from '../../../look/paint-material.ts';
import { maps, type MapId } from '../../../shared/maps.ts';
import { missions, type Activity } from '../../../shared/missions/catalog.ts';
import { ball, box, brass, dark, drum, flat, fuse, group, ivory, moving, pi, randomSource, red, slab, teal } from './parts.ts';
import { deskHeight, pegs, plate, runwayOn, toDesk } from './relief-model.ts';

const columns = 116, rows = 88;
const greens = [0x71863d, 0x7f9345, 0x90a04e, 0xa3ad5b, 0xb1ae72, 0xae9a74, 0xd0c8b6].map((hex) => new Color(hex));
const sand = new Color(0xe9cf92), cliff = new Color(0xa9824f), shallow = new Color(0x4fc4c4), water = new Color(0x1286a8);

/** Land, beach and water as one carved sheet, cut to the round plate. */
function ground(map: MapId) {
  const heights = new Float32Array(columns * rows), inside = new Uint8Array(columns * rows);
  const position: number[] = [], color: number[] = [], index: number[] = [];
  const span = (i: number, n: number, half: number) => (i / (n - 1) * 2 - 1) * half * 1.03;
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    let x = span(column, columns, plate.x), z = span(row, rows, plate.z);
    const reach = Math.hypot(x / plate.x, z / plate.z);
    // Corners past the edge slide back onto it, which gives the sheet a clean rim.
    if (reach > 1) { x /= reach; z /= reach; }
    const i = row * columns + column;
    inside[i] = reach <= 1 ? 1 : 0;
    heights[i] = deskHeight(map, x, z);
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

function details(p: Group, map: MapId) {
  const random = randomSource(153), [homeX, homeZ] = runwayOn(map);
  airfields(p, map);
  const light = maps[map].obstacles.find(({ id }) => id === 'lighthouse');
  if (light && 'x' in light) {
    const [x, z] = toDesk(map, light.x, light.z);
    tower(p, x, z, Math.max(.012, deskHeight(map, x, z)));
  }
  const taken = Object.keys(missions).filter((id) => missions[id as Activity].map === map).flatMap((id) => pegs(id as Activity));
  for (let i = 0, planted = 0; i < 2400 && planted < 110; i++) {
    const x = (random() * 2 - 1) * plate.x, z = (random() * 2 - 1) * plate.z;
    if (Math.hypot(x / plate.x, z / plate.z) > .93 || Math.abs(x - homeX) < .062 && Math.abs(z - homeZ) < .1) continue;
    // The mission plate and its keys cover the front.
    if (z > .145) continue;
    const y = deskHeight(map, x, z);
    // Groves, on level ground, clear of the targets.
    if (y < .012 || Math.sin(x * 47 + 1) * Math.sin(z * 53) < .12 || y > .062) continue;
    if (Math.abs(deskHeight(map, x + .006, z) - y) > .004 || taken.some(([u, v]) => Math.hypot(u - x, v - z) < .024)) continue;
    const h = .014 + random() * .015;
    drum(p, h * .28, h * .62, 0x1d6435, x, y + h * .36, z, h * .06, 6);
    drum(p, h * .21, h * .5, 0x388441, x, y + h * .74, z, 0, 6);
    planted++;
  }
  for (let i = 0; i < 90; i++) {
    const a = random() * 2 * pi, r = .5 + random() * .46, x = plate.x * r * Math.sin(a), z = plate.z * r * Math.cos(a);
    if ([-.03, 0, .03].some((d) => deskHeight(map, x + d, z) > 0)) continue;
    box(p, .004 + .013 * random(), .0005, .0012, i % 2 ? 0x73ced0 : 0x50b6c0, x, .0042, z);
  }
  for (const [x, z, a] of [[-.31, .09, -.6], [.33, .07, .76], [-.29, -.13, .92], [.25, -.2, 2.2]]) {
    if ([-.02, 0, .02].some((d) => deskHeight(map, x + d, z) > 0 || deskHeight(map, x, z + d) > 0)) continue;
    const boat = group(p, x, .008, z);
    boat.rotation.y = a;
    ball(boat, .007, .0055, .017, ivory);
    box(boat, .008, .008, .013, red, 0, .006, .002);
  }
}

const place = new Object3D();
const pegLimit = 14, dotCount = 14;

/** The three maps, each carved the first time it is wanted, with pegs at the shown mission's targets and a dotted way there. */
export class Relief {
  private readonly parent: Group;
  private readonly built = new Map<MapId, Group>();
  private shown?: string;
  private readonly pins: InstancedMesh;
  private readonly heads: InstancedMesh;
  private readonly dots: InstancedMesh;
  /** The miniature's place on the home runway. */
  readonly runway: Group;

  constructor(parent: Group) {
    this.parent = parent;
    this.runway = moving(group(parent));
    this.pins = new InstancedMesh(new CylinderGeometry(.0012, .0012, 1, 5), brass, pegLimit);
    this.heads = new InstancedMesh(new SphereGeometry(.0062, 10, 7), new PaintMaterial({ color: red, gloss: .6 }), pegLimit);
    this.dots = new InstancedMesh(new SphereGeometry(.0042, 8, 6), flat(0xffe785), dotCount);
    for (const mesh of [this.pins, this.heads, this.dots]) {
      mesh.frustumCulled = false;
      parent.add(moving(mesh));
    }
  }

  show(map: MapId, id?: Activity) {
    const key = `${map}/${id}`;
    if (key === this.shown) return;
    this.shown = key;
    if (!this.built.has(map)) {
      const relief = moving(group(this.parent)), extras = group(relief);
      relief.name = `Relief · ${maps[map].label}`;
      details(extras, map);
      fuse(extras);
      relief.add(ground(map));
      this.built.set(map, relief);
    }
    for (const [other, relief] of this.built) relief.visible = other === map;
    const [homeX, homeZ] = runwayOn(map), home = deskHeight(map, homeX, homeZ) + .006;
    this.runway.position.set(homeX, home, homeZ);
    const list = id ? pegs(id, pegLimit) : [];
    list.forEach(([x, z], i) => {
      const y = deskHeight(map, x, z);
      place.rotation.set(0, 0, 0);
      place.position.set(x, y + .009, z); place.scale.set(1, .018, 1); place.updateMatrix();
      this.pins.setMatrixAt(i, place.matrix);
      place.position.y = y + .02; place.scale.setScalar(1); place.updateMatrix();
      this.heads.setMatrixAt(i, place.matrix);
    });
    this.pins.count = this.heads.count = list.length;
    this.dots.count = list.length ? dotCount : 0;
    if (list.length) {
      const [x, z] = [0, 1].map((axis) => list.reduce((sum, peg) => sum + peg[axis], 0) / list.length);
      const height = (u: number, v: number) => Math.max(home, deskHeight(map, u, v)) + .022;
      const line = new CatmullRomCurve3([0, .33, .66, 1].map((t) => {
        const u = homeX + (x - homeX) * t, v = homeZ - .05 + (z - homeZ + .05) * t;
        return new Vector3(u + Math.sin(t * pi) * .02, height(u, v), v);
      }));
      line.getSpacedPoints(dotCount - 1).forEach((point, i) => {
        place.position.copy(point); place.scale.setScalar(1); place.updateMatrix();
        this.dots.setMatrixAt(i, place.matrix);
      });
    }
    for (const mesh of [this.pins, this.heads, this.dots]) mesh.instanceMatrix.needsUpdate = true;
  }
}
