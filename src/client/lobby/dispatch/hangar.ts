import { Box3, BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Matrix3, Matrix4, Mesh, MeshBasicMaterial, RepeatWrapping, Vector3 } from '@iwsdk/core';
import { sunDirection } from '../../../look/light.ts';
import { liveries } from '../../../look/liveries.ts';
import { PaintMaterial } from '../../../look/paint-material.ts';
import { bluePlane, bulwarkPlane, swiftPlane } from '../../../scene-assets/aircraft.scene-asset.ts';
import { bomber } from '../../../scene-assets/bomber.scene-asset.ts';
import { crewTurret } from '../../../scene-assets/crew-turret.scene-asset.ts';
import { fortress, portGun } from '../../../scene-assets/fortress.scene-asset.ts';
import { helicopter } from '../../../scene-assets/helicopter.scene-asset.ts';
import { bellyTurret, poweredNose } from '../../../scene-assets/powered-nose.scene-asset.ts';
import { aircraftDefinitions, type Archetype } from '../../../shared/aircraft.ts';
import { stand } from '../desk/solids.ts';
import {
  badge, ball, beam, body, box, brass, dark, decal, drum, flat, fuse, group, ivory, moving, pi, randomSource, red, ring, shadow, teal,
  texture,
} from './parts.ts';

const fleet: Record<Archetype, { model: Group; title: string }> = {
  trainer: { model: bluePlane, title: liveries.trainer.title },
  bulwark: { model: bulwarkPlane, title: liveries.bulwark.title },
  helicopter: { model: helicopter, title: liveries.kestrel.title },
  swift: { model: swiftPlane, title: liveries.swift.title },
  fortress: { model: fortress, title: liveries.gunship.title },
  bomber: { model: bomber, title: liveries.bomber.title },
};

/**
 * Joins meshes that share a material, in `root`'s space. An airframe is painted by its own coordinates, so this only
 * suits parts that sit unturned in the aircraft, or whose paint is a plain colour.
 */
function joined(root: Group, parts: Mesh[]) {
  const names = [...new Set(parts.flatMap((part) => Object.keys(part.geometry.attributes)))];
  const sizes = new Map(names.map((name) => [name, parts.find((part) => part.geometry.attributes[name])!.geometry.attributes[name].itemSize]));
  const total = parts.reduce((sum, part) => sum + part.geometry.attributes.position.count, 0);
  const geometry = new BufferGeometry(), index: number[] = [];
  const out = new Map(names.map((name) => [name, new BufferAttribute(new Float32Array(total * sizes.get(name)!), sizes.get(name)!)]));
  const toRoot = new Matrix4(), turn = new Matrix3(), at = new Vector3();
  let start = 0;
  for (const part of parts) {
    const { attributes, index: order } = part.geometry as BufferGeometry, { count } = attributes.position;
    toRoot.copy(root.matrixWorld).invert().multiply(part.matrixWorld);
    turn.getNormalMatrix(toRoot);
    for (const [name, attribute] of out) {
      const from = attributes[name];
      if (from) for (let i = 0; i < count; i++) for (let c = 0; c < attribute.itemSize; c++) attribute.setComponent(start + i, c, from.getComponent(i, c));
    }
    for (let i = start; i < start + count; i++) {
      const position = out.get('position')!, normal = out.get('normal')!;
      at.fromBufferAttribute(position, i).applyMatrix4(toRoot); position.setXYZ(i, at.x, at.y, at.z);
      at.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize(); normal.setXYZ(i, at.x, at.y, at.z);
    }
    for (let i = 0, n = order?.count ?? count; i < n; i++) index.push(start + (order ? order.getX(i) : i));
    start += count;
  }
  for (const [name, attribute] of out) geometry.setAttribute(name, attribute);
  geometry.setIndex(index);
  return new Mesh(geometry, parts[0].material);
}

/**
 * Fewer triangles for a model a hand's width across: corners in the same small cube that face the same way become one.
 * The kept corners are the airframe's own, so its paint is unchanged.
 */
export function thinned(geometry: BufferGeometry, cell: number) {
  const { position, normal, skin } = geometry.attributes, order = geometry.index!;
  const kept = new Map<string, number>(), index: number[] = [];
  const corner = (i: number) => {
    const side = (n: number) => n > .5 ? 1 : n < -.5 ? -1 : 0;
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v / cell)).join() + '/' +
      [normal.getX(i), normal.getY(i), normal.getZ(i)].map(side).join() + '/' + (skin?.getX(i) ?? 0);
    const found = kept.get(key);
    if (found === undefined) kept.set(key, i);
    return found ?? i;
  };
  for (let i = 0; i < order.count; i += 3) {
    const [a, b, c] = [corner(order.getX(i)), corner(order.getX(i + 1)), corner(order.getX(i + 2))];
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  geometry.setIndex(index);
  return geometry;
}

/** Each propeller or rotor hub: its place, and the radius of its disc. */
type Hub = readonly [number, number, number, number];
const crafts = new Map<Archetype, { model: Group; bounds: Box3; hubs: Hub[] }>();
/** The aircraft as flown, in one draw for each material, with its turret at rest and still propellers. */
function assembled(plane: Archetype) {
  const known = crafts.get(plane);
  if (known) return known;
  const source = fleet[plane].model.clone();
  source.position.set(0, 0, 0);
  source.getObjectByName('Cabin')?.removeFromParent();
  // In flight these are separate moving entities.
  const definition = aircraftDefinitions[plane];
  if ('gunner' in definition && definition.gunner && definition.aimMount) {
    const turret = { poweredNose, crewTurret, bellyTurret, portGun }[definition.gunner.turret].clone();
    const mount = definition.aimMount;
    turret.position.fromArray(mount.position);
    turret.rotation.y = 'heading' in mount ? mount.heading ?? 0 : 0;
    source.add(turret);
  }
  const blades = new Group();
  const discs: Mesh[] = [], hubs: Hub[] = [];
  source.updateMatrixWorld(true);
  source.traverse((part) => { if (part instanceof Mesh && part.name === 'Propeller disc') discs.push(part); });
  for (const disc of discs) {
    const at = disc.getWorldPosition(new Vector3()), hub = group(blades, at.x, at.y, at.z), r = disc.scale.x;
    hubs.push([at.x, at.y, at.z, r]);
    for (let i = 0; i < 3; i++) {
      const spoke = group(hub);
      spoke.rotation.z = .38 + i * 2 * pi / 3;
      ball(spoke, .074 * r, .51 * r, .036 * r, dark, 0, .47 * r, 0);
      ball(spoke, .047 * r, .046 * r, .027 * r, 0xf6b73a, 0, .92 * r, 0);
    }
    disc.removeFromParent();
  }
  const groups = new Map<unknown, Mesh[]>();
  source.traverse((part) => {
    if (part instanceof Mesh && part.visible) groups.set(part.material, [...groups.get(part.material) ?? [], part]);
  });
  const model = new Group();
  for (const parts of groups.values()) model.add(joined(source, parts));
  if (discs.length) { fuse(blades); model.add(...blades.children); }
  const known2 = { model, bounds: new Box3().setFromObject(model, true), hubs };
  crafts.set(plane, known2);
  return known2;
}

/** The aircraft at full size, or a miniature `span` metres across, standing on its wheels. */
export function aircraft(plane: Archetype, span?: number) {
  const { model, bounds } = assembled(plane), size = bounds.getSize(new Vector3()), widest = Math.max(size.x, size.z);
  const root = new Group(), craft = new Group();
  for (const part of model.children) {
    if (!(part instanceof Mesh)) continue;
    const { attributes, index } = part.geometry as BufferGeometry;
    // Cabin linings and seats are lost at this size.
    if (span && !attributes.skin && !attributes.color && !part.material.transparent) continue;
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(index);
    craft.add(new Mesh(span ? thinned(geometry, widest / 64) : geometry, part.material));
  }
  // The toys on the desk fire from here.
  craft.name = 'Airframe';
  craft.position.y = -bounds.min.y;
  root.scale.setScalar(span ? span / widest : 1);
  root.name = fleet[plane].title;
  root.add(craft);
  return moving(root);
}

const apronY = -.94;
function islandRidge(p: Group, x: number, z: number, w: number, d: number, h: number) {
  const land = group(p, x, -2.23, z);
  const pos: number[] = [], colors: number[] = [], indices: number[] = [];
  const random = randomSource(Math.floor(453 + x));
  const n = 72, rows = 20;
  for (let j = 0; j <= rows; j++)for (let i = 0; i < n; i++) {
    const a = 2 * pi * i / n, t = j / rows;
    const r = t * (1 + .068 * Math.cos(4 * a) + .044 * Math.sin(7 * a) + .013 * Math.cos(24 * a + 1));
    const dx = w * r * Math.cos(a), dz = d * r * Math.sin(a);
    const noise = Math.sin(dx * .17) * Math.sin(dz * .11) + .35 * Math.sin(dx * .54 + dz * .33) + .22 * Math.sin(dx + dz * .76);
    const k = .49 + .34 * Math.cos(dx * .068 + 1) + .22 * Math.sin(dx * .14) + .13 * noise;
    const rise = h * (.13 + .11 * Math.sin(dx * .09) + .81 * k) * (1 - t * t);
    const y = j === rows ? 0 : 2.1 + rise + 1.25 * Math.sin(t * 7) + .35 * noise + Math.min(1, (1 - t) * 12) * (1.9 + noise);
    const c = new Color(t > .962 ? 0xd7b580 : t > .89 ? 0x8c7e65 : 0x6d9745);
    c.multiplyScalar(.8 + .15 * noise + .11 * Math.sin(a * 9) * t + .15 * random());
    colors.push(c.r, c.g, c.b);
    pos.push(dx, y, dz);
    if (j) {
      const b = (j - 1) * n + i, e = (j - 1) * n + (i + 1) % n;
      indices.push(b, e, b + n, b + n, e, e + n);
    }
    if (t < .875 && t > .14 && dz > 0 && random() < .12) {
      const scale = 1 + random() * 2.2;
      drum(land, scale * .47, scale, random() < .6 ? 0x285139 : 0x467043, dx, y + scale * .3, dz, .14, 6);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.setIndex(indices); g.computeVertexNormals();
  body(land, g, new PaintMaterial({ vertexColors: true, flatShading: true, gloss: 0 }));
}
function flooring() {
  const random = randomSource(81);
  const tex = texture(512, 512, c => {
    c.fillStyle = '#b87d54'; c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 8; i++) {
      c.fillStyle = 'rgba(72,31,19,' + (.04 + random() * .21) + ')';
      c.fillRect(0, i * 64, 512, 62);
      c.fillStyle = '#482d21'; c.fillRect(0, i * 64 + 62, 512, 2);
      c.fillStyle = '#ffd192'; c.fillRect(0, i * 64, 512, 1);
      c.fillStyle = '#653721'; c.fillRect(50 + random() * 412, i * 64, 2, 64);
    }
    for (let i = 0; i < 5000; i++) {
      c.fillStyle = random() > .51 ? '#47261121' : '#fcbe8518'; c.fillRect(random() * 512, random() * 512, random() * 99, 1);
    }
    // A narrow strip of sun through the glass. Soft horizontal shade settles under the desk.
    const wash = c.createLinearGradient(0, 0, 0, 512);
    wash.addColorStop(0, '#34516e66'); wash.addColorStop(.22, '#2f434a90');
    wash.addColorStop(.72, '#33465688'); wash.addColorStop(.74, '#ffc88555'); wash.addColorStop(1, '#6a473d88');
    c.fillStyle = wash; c.fillRect(0, 0, 512, 512);
  });
  tex.wrapS = tex.wrapT = RepeatWrapping;
  return new PaintMaterial({ map: tex, gloss: .1 });
}
function exterior(p: Group) {
  const rng = randomSource(759);
  const land = group(p, 0, apronY, 0);
  box(land, 4000, 1, 4000, 0x167fba, 0, -.81, 0);
  box(land, 210, 1, 71, 0x87a048, 0, -.51, -25);
  box(land, 150, .06, 36, 0x95948a, 0, -.035, -13);
  for (let i = -7; i <= 7; i++) {
    box(land, .024, .01, 36, 0x65685d, i * 4, -.002, -13);
    box(land, 130, .01, .024, 0x707267, 0, -.002, i * 4 - 14);
  }
  box(land, 140, .007, .19, 0xfadd72, 0, .003, -6.7);
  for (const side of [-1, 1]) {
    box(land, .18, .008, 21, 0xf6c75e, side * 9, .004, -17);
    box(land, 4, .01, .18, 0xffe8b0, side * 7, .006, -25);
    for (let i = 0; i < 5; i++) box(land, .38, .01, 3, ivory, side * (11 + i * .63), .007, -8.9);
  }
  box(land, 190, .018, 13, 0x48505a, 0, 0, -47);
  for (let i = -6; i <= 6; i++)box(land, 6, .01, .33, ivory, 14 * i, .012, -47);
  islandRidge(land, -105, -125, 87, 54, 22);
  islandRidge(land, 125, -155, 53, 65, 17);
  islandRidge(land, 145, -2, 61, 115, 16);
  islandRidge(land, -172, 14, 69, 164, 30);
  for (let i = 0; i < 190; i++) {
    box(land, 1 + rng() * 6, .02, .18, 0xa2e3df, (rng() - .5) * 290, -.279, -78 - rng() * 95);
  }
  for (let i = 0; i < 145; i++) {
    const x = (rng() - .5) * 177, z = -38 - rng() * 21;
    if (x > -26 && x < 30) continue;
    const h = 1.3 + 3.7 * rng();
    drum(land, .13, h * .5, 0x55432f, x, h * .25, z, .1, 6);
    drum(land, h * .27, h * .8, i % 2 ? 0x406b3d : 0x618638, x, h * .62, z, .11, 8);
  }
  // Windsock and mast, outside the swept wings.
  const sock = group(land, 9, 0, -22);
  drum(sock, .048, 5.3, ivory, 0, 2.65, 0);
  ball(sock, .11, .11, .11, red, 0, 5.3, 0);
  for (let i = 0; i < 5; i++)drum(sock, .39 - i * .048, .64, i % 2 ? ivory : red, .3 + i * .62, 5.11 - i * .13, 0, .342 - i * .048, 18).rotation.z = -1.78;
  const tower = group(land, -17, 0, -34);
  tower.scale.setScalar(.82);
  drum(tower, 2, 6.5, ivory, 0, 3.25, 0, 1.65, 8);
  drum(tower, 1.94, 1, red, 0, 3.5, 0, 1.91, 8);
  drum(tower, 2.72, .32, teal, 0, 6.52, 0, 2.72, 8);
  drum(tower, 2, 1.74, 0x356578, 0, 7.4, 0, 2.6, 8);
  for (let i = 0; i < 8; i++)box(tower, .105, 1.8, .12, ivory, 2.33 * Math.sin(i * pi / 4), 7.5, 2.33 * Math.cos(i * pi / 4));
  drum(tower, 2.85, .61, red, 0, 8.55, 0, 1.45, 8);
  drum(tower, .054, 2, ivory, 0, 9.6, 0);
  for (let i = 0; i < 8; i++) {
    drum(tower, .037, 1.94, ivory, 1.96 * Math.sin(i * pi / 4), 7.48, 1.96 * Math.cos(i * pi / 4));
    box(tower, .125, .78, .125, teal, 2.39 * Math.sin(i * pi / 4), 6.96, 2.39 * Math.cos(i * pi / 4));
  }
  const rail = ring(tower, 2.39, .057, teal, 0, 7.34); rail.scale.z = .85;
  box(tower, .81, 1.85, .15, teal, 0, .93, 1.92);
}
/** Two parts that meet keep their faces a few millimetres apart. Where two faces are in one plane they flicker. */
function frame(p: Group) {
  const shed = group(p);
  const steel = 0x34696e, lit = 0x5b9596;
  const boards = box(shed, 9, .16, 8, flooring(), 0, -.09, 1.66), { uv } = boards.geometry.attributes;
  boards.geometry = boards.geometry.clone();
  for (let i = 0; i < uv.count; i++) boards.geometry.attributes.uv.setX(i, uv.getX(i) * 4);
  shadow(shed, 4.7, 3.7, 0, .002, -.57, .89);
  for (const side of [-1, 1]) {
    const moulding = group(shed, side * 2.99, 0, -2.28);
    for (let i = 0; i < 3; i++) {
      const pillar = group(moulding, 0, 0, i * 2.19);
      box(pillar, .33, 4.65, .24, steel, 0, 2.34);
      box(pillar, .37, 4.63, .07, lit, 0, 2.34, .146);
      box(pillar, .45, .16, .41, 0x183539, 0, .49);
      box(pillar, .47, .04, .42, brass, 0, .59);
      for (let k = 0; k < 6; k++)for (const s of [-1, 1]) ball(pillar, .02, .02, .014, brass, s * .124, .71 + k * .25, .19);
      beam(pillar, new Vector3(0, 1.71, 0), new Vector3(-side * 1.3, 2.83, 0), .125, steel);
    }
    for (let i = 0; i < 5; i++) {
      box(moulding, .22, .092, 7, i === 3 ? lit : steel, 0, [.43, .52, 2.36, 2.57, 3.55][i], 3.4);
    }
    box(moulding, .23, .45, 6.98, teal, 0, .22, 3.4);
    box(moulding, .2, 3.8, .08, steel, 0, 1.91, 1.04);
  }
  // The wide opening leaves a clear sightline from desk to the selected aircraft.
  for (const side of [-1, 1]) {
    const joinery = group(shed, side * 1.65, 0, -2.32);
    box(joinery, .072, 3.91, .095, steel, 0, 1.92);
    box(joinery, .094, 3.92, .03, lit, 0, 1.92, .055);
    box(joinery, .12, .31, .156, steel, 0, .58);
    for (let j = 0; j < 7; j++)ball(joinery, .014, .014, .01, brass, 0, .65 + j * .25, .086);
  }
  box(shed, 6, .36, .12, teal, 0, .18, -2.32);
  for (let i = -17; i <= 17; i++) {
    box(shed, .013, .36, .022, 0x19393c, i * .171, .18, -2.259);
  }
  box(shed, 6, .072, .31, 0x92542d, 0, .421, -2.30);
  box(shed, 5.98, .022, .23, brass, 0, .364, -2.30);
  for (const y of [2.46, 3.5, 4.4]) box(shed, 7, .13, .18, steel, 0, y, -2.32);
  for (let i = -3; i <= 3; i++) {
    box(shed, .068, 2.1, .085, steel, i * .83, 3.49, -2.32);
    if (Math.abs(i) > 1) box(shed, .075, 3, .09, steel, i * .83, 1.9, -2.32);
  }
  for (let i = 0; i < 6; i++) {
    box(shed, 9, .22, .19, steel, 0, 4.42, i * 1.82 - 3.4);
    box(shed, 9, .09, .1, lit, 0, 4.21, i * 1.82 - 3.4);
  }
  box(shed, 12, .2, 14, 0x3b5959, 0, 5.4, 2);
  box(shed, 10, 5.45, .2, teal, 0, 2.72, 4.8);
  const crests = texture(480, 365, c => badge(c, 240, 190, 102));
  for (let i = 0; i < 2; i++) {
    const crest = group(shed, i ? 2.72 : -2.72, 1.61, -2.07);
    box(crest, .66, 1.14, .035, teal);
    box(crest, .67, .05, .041, 0xe89e3c, 0, -.49, 0);
    decal(crest, .82, .66, crests, 0, .13, .021).rotation.x = 0;
    for (const d of [-1, 1]) box(crest, .29, .041, .016, ivory, d * .128, -.296, .02).rotation.z = d * .4;
    box(crest, .27, .018, .016, brass, 0, -.176, .02);
  }
  for (const side of [-1, 1]) {
    const hinge = group(shed, side * 1.65, 0, -2.32);
    for (const y of [.57, 1.93]) {
      box(hinge, .096, .183, .028, brass, 0, y, .087);
      drum(hinge, .016, .204, brass, .05 * side, y, .109);
      for (const h of [-.06, .06]) ball(hinge, .008, .008, .005, dark, 0, y + h, .102);
    }
  }
}
/** The hangar around the desk, the apron outside, and the chosen aircraft parked on it. */
export function hangar(scene: Group) {
  const inside = moving(group(scene)), outside = moving(group(scene));
  frame(inside); exterior(outside);
  fuse(inside); fuse(outside);
  const apron = moving(group(scene, 0, apronY, 0));
  const parked = new Map<Archetype, Group>();
  /** Built, and not yet drawn. */
  const fresh: Group[] = [];
  let drawing: Group | undefined;
  const spin = new MeshBasicMaterial({ color: 0xf6efd8, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide }), sweep = new CircleGeometry(1, 40);
  const eachMesh = (root: Group, culled: boolean) => root.traverse((part) => { if (part instanceof Mesh) part.frustumCulled = culled; });
  /** Builds an aircraft out of sight. A headset takes about a fifth of a second over a large one. */
  const build = (plane: Archetype) => {
    if (parked.has(plane)) return;
    const craft = aircraft(plane), size = assembled(plane).bounds.getSize(new Vector3());
    const z = -Math.max(10.8, size.x * 1.06, size.z * 1.20);
    const mount = group(apron, z * .044, 0, z);
    mount.rotation.y = pi * .754;
    mount.add(craft);
    mount.visible = false;
    parked.set(plane, mount);
    fresh.push(mount);
    const { bounds, hubs } = assembled(plane);
    for (const [x, y, z, r] of hubs) {
      const disc = new Mesh(sweep, spin);
      disc.position.set(x, y - bounds.min.y, z - .06);
      disc.scale.setScalar(r);
      craft.add(disc);
    }
    const patches = moving(group(mount));
    shadow(patches, size.x * 1.15, size.z * .48, 0, .035, .35, .72);
    shadow(patches, size.x * .39, size.z * 1.42, 0, .04, 0, .74);
    fuse(patches);
    // A thin copy flattened along the sunlight anchors the wheels and the wing tips.
    const shade = stand(group(mount)), light = sunDirection.clone().applyAxisAngle(new Vector3(0, 1, 0), -mount.rotation.y);
    shade.matrixAutoUpdate = false;
    shade.matrix.set(1, -light.x / light.y, 0, 0, 0, .0001, 0, .019, 0, -light.z / light.y, 1, 0, 0, 0, 0, 1);
    const outline = aircraft(plane, 1), dull = flat(0x58534e);
    outline.scale.setScalar(1);
    outline.traverse((part) => { if (part instanceof Mesh) part.material = dull; });
    shade.add(outline);
    // That copy is also what a round or a toy strikes, in place of an aircraft of many more triangles.
    const solid: Mesh[] = [];
    outline.traverse((part) => { if (part instanceof Mesh) solid.push(new Mesh(part.geometry, dull)); });
    stand(craft.getObjectByName('Airframe')!, solid);
  };
  /** Shows the aircraft that will be flown, with its engines `running` from 0 to 1. Call every frame. */
  const park = (plane: Archetype, running = 0) => {
    spin.opacity = .42 * running;
    spin.visible = running > 0;
    build(plane);
    for (const [other, mount] of parked) mount.visible = other === plane;
    // Each new one is drawn once, too small to see, so that the graphics chip has it before the player picks up its toy.
    if (drawing) { drawing.scale.setScalar(1); eachMesh(drawing, true); }
    drawing = fresh.pop();
    if (!drawing || drawing === parked.get(plane)) { drawing = undefined; return; }
    drawing.scale.setScalar(1e-4);
    eachMesh(drawing, false);
    drawing.visible = true;
  };
  /** Builds one more aircraft before it is wanted. Says whether there are others left to build. */
  const prepare = () => {
    const left = (Object.keys(fleet) as Archetype[]).filter((plane) => !parked.has(plane));
    if (left.length) build(left[0]);
    return left.length > 1;
  };
  return { park, prepare };
}
