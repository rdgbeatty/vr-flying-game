import {
  BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshLambertMaterial, Shape, SphereGeometry,
} from '@iwsdk/core';

const slate = new MeshLambertMaterial({ color: 0x496c76 });
const dark = new MeshLambertMaterial({ color: 0x29363a });
const teal = new MeshLambertMaterial({ color: 0x78c2c2 });
const cream = new MeshLambertMaterial({ color: 0xe0c48f });
const sphere = new SphereGeometry(1, 18, 10);

export const fortress = new Group();
fortress.name = 'Portside Gunship';
const fuselage = new Mesh(sphere, slate);
fuselage.name = 'Broad cargo fuselage';
fuselage.scale.set(1.55, 1.28, 6.9);
fortress.add(fuselage);
const glazing = new Mesh(sphere, teal);
glazing.name = 'Forward cockpit glazing';
glazing.scale.set(1.1, 0.50, 1.37);
glazing.position.set(0, 0.88, -4.15);
fortress.add(glazing);

const planform = new Shape();
planform.moveTo(-10.1, -0.95);
planform.lineTo(-9.7, 0.82);
planform.lineTo(-2.9, 1.91);
planform.lineTo(2.9, 1.91);
planform.lineTo(9.7, 0.82);
planform.lineTo(10.1, -0.95);
planform.lineTo(3.1, -1.66);
planform.lineTo(-3.1, -1.66);
planform.closePath();
const wings = new Mesh(new ExtrudeGeometry(planform, {
  depth: 0.17, bevelSize: 0.15, bevelThickness: 0.10, bevelSegments: 1,
}).rotateX(-Math.PI / 2), slate);
wings.name = 'Tapered main wings';
wings.position.y = -0.33;
fortress.add(wings);

for (const side of [-1, 1]) {
  const engine = new Mesh(sphere, slate);
  engine.name = 'Engine nacelle';
  engine.scale.set(0.68, 0.65, 1.94);
  engine.position.set(side * 4.55, -0.25, -0.2);
  fortress.add(engine);
  const intake = new Mesh(new CylinderGeometry(0.32, 0.42, 0.19, 12).rotateX(Math.PI / 2), dark);
  intake.position.set(side * 4.55, -0.25, -1.92);
  fortress.add(intake);
  const tip = new Mesh(sphere, cream);
  tip.scale.set(0.50, 0.11, 0.61);
  tip.position.set(side * 9.87, -0.18, 0.1);
  fortress.add(tip);
}
const tail = new Mesh(sphere, slate);
tail.scale.set(3.25, 0.16, 0.91);
tail.position.set(0, 0.07, 5.06);
fortress.add(tail);
const fin = new Mesh(sphere, slate);
fin.scale.set(0.18, 1.50, 0.94);
fin.position.set(0, 0.73, 5.36);
fin.rotation.x = 0.31;
fortress.add(fin);

export const convoyTruck = new Group();
convoyTruck.name = 'Friendly convoy hauler';
const bed = new Mesh(new BoxGeometry(4.35, 1.3, 7.6), dark);
bed.position.y = 1.38;
const cargo = new Mesh(new BoxGeometry(3.95, 2.12, 4.65), teal);
cargo.position.set(0, 2.72, 1.20);
const cab = new Mesh(new BoxGeometry(3.6, 2.05, 2.26), slate);
cab.position.set(0, 2.64, -2.44);
const glass = new Mesh(new BoxGeometry(2.92, 0.55, 0.1), cream);
glass.position.set(0, 3.14, -3.60);
convoyTruck.add(bed, cargo, cab, glass);
const wheel = new CylinderGeometry(1.09, 1.09, 0.74, 9).rotateZ(Math.PI / 2);
for (const x of [-2.04, 2.04]) for (const z of [-2.53, 2.55]) {
  const tyre = new Mesh(wheel, dark);
  tyre.position.set(x, 1.09, z);
  convoyTruck.add(tyre);
}
