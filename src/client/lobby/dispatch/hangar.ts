import {
  Box3, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, Mesh,
  MeshStandardMaterial, RepeatWrapping, Vector3,
} from '@iwsdk/core';
import { sunDirection } from '../../../look/light.ts';
import { bluePlane, bulwarkPlane, swiftPlane } from '../../../scene-assets/aircraft.scene-asset.ts';
import { poweredNose, bellyTurret } from '../../../scene-assets/powered-nose.scene-asset.ts';
import { crewTurret } from '../../../scene-assets/crew-turret.scene-asset.ts';
import { fortress, portGun } from '../../../scene-assets/fortress.scene-asset.ts';
import { helicopter } from '../../../scene-assets/helicopter.scene-asset.ts';
import { bomber } from '../../../scene-assets/bomber.scene-asset.ts';
import { liveries } from '../../../look/liveries.ts';
import { aircraftDefinitions } from '../../../shared/aircraft.ts';
import {
  badge, ball, batch, beam, body, box, brass, dark, decal, drum, flat, group, ivory,
  pi, randomSource, red, ring, shadow, teal, texture
} from './parts.ts';

export const fleet = [
  { id: 'trainer', model: bluePlane, paint: liveries.trainer },
  { id: 'bulwark', model: bulwarkPlane, paint: liveries.bulwark },
  { id: 'helicopter', model: helicopter, paint: liveries.kestrel },
  { id: 'swift', model: swiftPlane, paint: liveries.swift },
  { id: 'fortress', model: fortress, paint: liveries.gunship },
  { id: 'bomber', model: bomber, paint: liveries.bomber },
] as const;
export type Plane = typeof fleet[number];

// Use the actual exterior and its paint shader both on the apron and at model scale.
// A parked aircraft has visible blades instead of the propeller blur used in flight.
export function aircraft(plane: Plane, span?: number) {
  const model = plane.model.clone();
  model.getObjectByName('Cabin')?.removeFromParent();
  // In flight these are separate moving entities. Park them at neutral aim.
  const definition = aircraftDefinitions[plane.id];
  if ('gunner' in definition && definition.gunner && definition.aimMount) {
    const turret = { poweredNose, crewTurret, bellyTurret, portGun }[definition.gunner.turret].clone();
    const mount = definition.aimMount;
    turret.position.fromArray(mount.position);
    turret.rotation.y = 'heading' in mount ? mount.heading ?? 0 : 0;
    model.add(turret);
  }
  const props: Mesh[] = [];
  model.traverse(m => {
    if (m instanceof Mesh) {
      if (m.name === 'Propeller disc') props.push(m);
    }
  });
  for (const prop of props) {
    const root = group(model, ...prop.position.toArray());
    prop.removeFromParent();
    const blades = group(root);
    blades.rotation.z = .38;
    for (let i = 0; i < 3; i++) {
      const r = prop.scale.x, spoke = group(blades);
      spoke.rotation.z = i * 2 * pi / 3;
      ball(spoke, .074 * r, .51 * r, .036 * r, dark, 0, .47 * r, 0);
      ball(spoke, .047 * r, .046 * r, .027 * r, 0xf6b73a, 0, .92 * r, 0);
    }
  }
  const bounds = new Box3().setFromObject(model, true);
  const size = bounds.getSize(new Vector3());
  const root = new Group();
  const k = span ? span / Math.max(size.x, size.z) : 1;
  root.scale.setScalar(k);
  root.add(model);
  model.position.y = -bounds.min.y;
  root.name = plane.paint.title;
  return root;
}
const apronY = -.94;
function islandRidge(p: Group, x: number, z: number, w: number, d: number, h: number) {
  const land = group(p, x, -2.23, z);
  const pos: number[] = [], colors: number[] = [], indices: number[] = [];
  const random = randomSource(Math.floor(453 + x));
  const n = 96, rows = 30;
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
    if (t < .875 && t > .14 && dz > 0 && random() < .34) {
      const scale = 1 + random() * 2.2;
      drum(land, scale * .47, scale, random() < .6 ? 0x285139 : 0x467043, dx, y + scale * .3, dz, .14, 6);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.setIndex(indices); g.computeVertexNormals();
  batch(land);
  body(land, g, new MeshStandardMaterial({ vertexColors: true, flatShading: true }));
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
    wash.addColorStop(0, '#34516e99'); wash.addColorStop(.22, '#243842ca');
    wash.addColorStop(.72, '#293c50be'); wash.addColorStop(.74, '#ffc88555'); wash.addColorStop(1, '#6a473d88');
    c.fillStyle = wash; c.fillRect(0, 0, 512, 512);
  });
  tex.wrapS = tex.wrapT = RepeatWrapping; tex.repeat.set(4, 1);
  return new MeshStandardMaterial({ map: tex, roughness: .64 });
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
  batch(sock);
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
    box(tower, .105, .78, .105, teal, 2.39 * Math.sin(i * pi / 4), 6.96, 2.39 * Math.cos(i * pi / 4));
  }
  const rail = ring(tower, 2.39, .057, teal, 0, 7.34); rail.scale.z = .85;
  box(tower, .81, 1.85, .15, teal, 0, .93, 1.92);
  batch(tower); batch(land);
  land.traverse(o => { o.castShadow = false; o.receiveShadow = false; });
}
function frame(p: Group) {
  const shed = group(p);
  const steel = 0x255257, lit = 0x498082;
  box(shed, 9, .16, 8, flooring(), 0, -.09, 1.66);
  shadow(shed, 4.7, 3.7, 0, .002, -.57, .89);
  for (const side of [-1, 1]) {
    const moulding = group(shed, side * 2.99, 0, -2.28);
    for (let i = 0; i < 3; i++) {
      const pillar = group(moulding, 0, 0, i * 2.19);
      box(pillar, .33, 4.65, .24, steel, 0, 2.34);
      box(pillar, .37, 4.65, .07, lit, 0, 2.34, .146);
      box(pillar, .45, .16, .41, 0x183539, 0, .49);
      box(pillar, .47, .04, .42, brass, 0, .59);
      for (let k = 0; k < 6; k++)for (const s of [-1, 1]) ball(pillar, .02, .02, .014, brass, s * .124, .71 + k * .25, .19);
      beam(pillar, new Vector3(0, 1.71, 0), new Vector3(-side * 1.3, 2.83, 0), .125, steel);
      batch(pillar);
    }
    for (let i = 0; i < 5; i++) {
      box(moulding, .22, .092, 7, i === 3 ? lit : steel, 0, [.43, .52, 2.36, 2.57, 3.55][i], 3.4);
    }
    box(moulding, .23, .45, 7, teal, 0, .22, 3.4);
    box(moulding, .22, 3.8, .08, steel, 0, 1.91, 1.04);
    batch(moulding);
  }
  // The wide opening leaves a clear sightline from desk to the selected aircraft.
  for (const side of [-1, 1]) {
    const joinery = group(shed, side * 1.65, 0, -2.32);
    box(joinery, .072, 3.91, .095, steel, 0, 1.92);
    box(joinery, .094, 3.92, .03, lit, 0, 1.92, .055);
    box(joinery, .12, .31, .14, steel, 0, .58);
    for (let j = 0; j < 7; j++)ball(joinery, .014, .014, .01, brass, 0, .65 + j * .25, .086);
    batch(joinery);
  }
  box(shed, 6, .36, .12, teal, 0, .18, -2.32);
  for (let i = -17; i <= 17; i++) {
    box(shed, .013, .36, .022, 0x19393c, i * .171, .18, -2.259);
  }
  box(shed, 6, .072, .31, 0x92542d, 0, .421, -2.30);
  box(shed, 6, .022, .23, brass, 0, .364, -2.30);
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
  for (let i = 0; i < 2; i++) {
    const crest = group(shed, i ? 2.72 : -2.72, 1.61, -2.07);
    box(crest, .66, 1.14, .035, teal);
    box(crest, .66, .05, .037, 0xe89e3c, 0, -.49, 0);
    decal(crest, .82, .66, texture(480, 365, c => badge(c, 240, 190, 102)), 0, .13, .021).rotation.x = 0;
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
  batch(shed);
  shed.traverse(o => { o.castShadow = false; o.receiveShadow = false; });
}
export function hangar(scene: Group) {
  const sun = new DirectionalLight(0xffecd0, 2.36);
  const target = group(scene, 0, .8, -.54);
  sun.target = target;
  sun.position.copy(sunDirection).multiplyScalar(5).add(target.position);
  const bounce = new DirectionalLight(0xffe5c6, .62);
  bounce.target = target;
  bounce.position.set(2.5, 4, -2);
  scene.add(new HemisphereLight(0xfff8eb, 0x99adc4, 1.72), sun, bounce);
  frame(group(scene)); exterior(group(scene));
  const apron = group(scene, 0, apronY, 0);
  const parked = new Map<Plane, Group>();
  function park(plane: Plane) {
    apron.clear();
    if (parked.has(plane)) { apron.add(parked.get(plane)!); return; }
    const craft = aircraft(plane);
    const size = new Box3().setFromObject(craft, true).getSize(new Vector3());
    const z = -Math.max(10.8, size.x * 1.06, size.z * 1.20);
    const mount = group(apron, z * .044, 0, z);
    mount.rotation.y = pi * .754;
    mount.add(craft);
    parked.set(plane, mount);
    shadow(mount, size.x * 1.15, size.z * .48, 0, .035, .35, .72);
    shadow(mount, size.x * .39, size.z * 1.42, 0, .04, 0, .74);
    // A thin ground projection anchors the wheels and the tips in the same sunlight.
    const shade = group(mount);
    const light = sunDirection.clone().applyAxisAngle(new Vector3(0, 1, 0), -mount.rotation.y);
    shade.matrixAutoUpdate = false;
    shade.matrix.set(1, -light.x / light.y, 0, 0, 0, .0001, 0, .019, 0, -light.z / light.y, 1, 0, 0, 0, 0, 1);
    const silhouette = craft.clone();
    const mat = flat(0x58534e);
    silhouette.traverse(m => { if (m instanceof Mesh) m.material = mat; });
    shade.add(silhouette);
  }
  return { park };
}
