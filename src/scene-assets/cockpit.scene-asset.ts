import {
  CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group,
  InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Shape, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector3,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';

const material = (color: number) => new MeshLambertMaterial({ color, flatShading: false });
const paint = material(0xc6c7b7);
const padding = material(0x192329);
const consolePaint = material(0x465759);
const instrumentPaint = material(0x252e33);
const trim = material(0x687a78);
const metal = material(0x919690);
const upholstery = material(0x4d6664);
const stitchedEdge = material(0x718783);
const orange = material(0xdb7145);

function solid(parent: Group, name: string, shape: Shape, color: MeshLambertMaterial, depth: number, bevel: number) {
  const mesh = new Mesh(new ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel, bevelThickness: bevel, curveSegments: 8,
  }), color);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function line(parent: Group, name: string, points: Vec3[], radius: number, color: MeshLambertMaterial, segments = 18) {
  const path = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const mesh = new Mesh(new TubeGeometry(path, segments, radius, 8), color);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function dashboardOutline() {
  const outline = new Shape();
  outline.moveTo(-0.69, 0.02);
  outline.quadraticCurveTo(-0.63, 0.17, -0.47, 0.18);
  outline.quadraticCurveTo(0, 0.218, 0.47, 0.18);
  outline.quadraticCurveTo(0.63, 0.17, 0.69, 0.02);
  outline.lineTo(0.65, -0.15);
  outline.quadraticCurveTo(0.64, -0.20, 0.53, -0.20);
  outline.lineTo(0.33, -0.20);
  outline.lineTo(0.24, -0.252);
  outline.lineTo(-0.24, -0.252);
  outline.lineTo(-0.33, -0.20);
  outline.lineTo(-0.53, -0.20);
  outline.quadraticCurveTo(-0.64, -0.20, -0.65, -0.15);
  outline.closePath();
  return outline;
}

function roundedRectangle(width: number, height: number, corner: number) {
  const shape = new Shape();
  const x = width / 2;
  const y = height / 2;
  shape.moveTo(-x + corner, -y);
  shape.lineTo(x - corner, -y);
  shape.quadraticCurveTo(x, -y, x, -y + corner);
  shape.lineTo(x, y - corner);
  shape.quadraticCurveTo(x, y, x - corner, y);
  shape.lineTo(-x + corner, y);
  shape.quadraticCurveTo(-x, y, -x, y - corner);
  shape.lineTo(-x, -y + corner);
  shape.quadraticCurveTo(-x, -y, -x + corner, -y);
  return shape;
}

function addPanel(parent: Group) {
  // Origin is the pilot's eye, with the nose down -Z. The face group supplies
  // the mount coordinate system for the live instruments.
  const dashboard = new Group();
  dashboard.name = 'Instrument panel';
  dashboard.position.set(0, -0.32, -0.95);
  dashboard.rotation.x = -0.19;
  parent.add(dashboard);
  solid(dashboard, 'Beveled panel shell', dashboardOutline(), trim, 0.07, 0.019).position.z = -0.10;
  solid(dashboard, 'Recessed instrument plate', dashboardOutline(), instrumentPaint, 0.016, 0.012)
    .scale.set(0.963, 0.91, 1);
  line(dashboard, 'Padded glare shield', [
    [-0.68, 0.058, -0.005], [-0.56, 0.168, -0.015], [-0.34, 0.206, -0.10], [0, 0.215, -0.13],
    [0.34, 0.206, -0.10], [0.56, 0.168, -0.015], [0.68, 0.058, -0.005],
  ], 0.031, padding, 24);

  const faces = new Group();
  faces.name = 'Instrument faces';
  faces.position.set(0, 0.026, 0.055);
  dashboard.add(faces);

  const screw = new InstancedMesh(new CylinderGeometry(0.009, 0.009, 0.004, 8), metal, 6);
  screw.name = 'Panel fasteners';
  const matrix = new Matrix4().makeRotationX(Math.PI / 2);
  const locations = [[-0.55, 0.134], [0.55, 0.134], [-0.54, -0.134], [0.54, -0.134], [-0.18, -0.191], [0.18, -0.191]];
  locations.forEach(([x, y], index) => {
    screw.setMatrixAt(index, matrix.setPosition(x, y, 0.024));
  });
  dashboard.add(screw);

  const switchPlate = solid(parent, 'Switch panel', roundedRectangle(0.54, 0.11, 0.027),
    consolePaint, 0.056, 0.014);
  switchPlate.position.set(0, -0.462, -0.831);
  switchPlate.rotation.x = -0.29;
}

function addCabin(parent: Group) {
  const arch = (scale: number, offset: number): Vec3[] => [
    [-0.71, -0.33, -1.01], [-0.68, 0.10, -0.99], [-0.50, 0.44, -0.89],
    [-0.27, 0.56, -0.79], [0, 0.59, -0.76], [0.27, 0.56, -0.79],
    [0.50, 0.44, -0.89], [0.68, 0.10, -0.99], [0.71, -0.33, -1.01],
  ].map(([x, y, z]) => [x * scale, y * scale, z + offset]);

  line(parent, 'Swept windscreen frame', arch(1, 0), 0.042, paint, 32);
  line(parent, 'Windscreen rubber seal', arch(0.956, 0.033), 0.018, padding, 32);

  const sideShape = new Shape();
  sideShape.moveTo(-0.44, -0.38);
  sideShape.quadraticCurveTo(0.08, -0.34, 0.59, -0.35);
  sideShape.quadraticCurveTo(0.86, -0.35, 1.04, -0.30);
  sideShape.lineTo(1.04, -0.70);
  sideShape.quadraticCurveTo(0.35, -0.83, -0.44, -0.74);
  sideShape.closePath();
  for (const side of [-1, 1]) {
    const wall = solid(parent, 'Molded cabin sidewall', sideShape, consolePaint, 0.064, 0.016);
    wall.rotation.y = Math.PI / 2;
    wall.position.x = side < 0 ? -0.69 : 0.626;
    line(parent, 'Padded window sill', [
      [side * 0.656, -0.301, -1.045], [side * 0.662, -0.346, -0.63],
      [side * 0.663, -0.346, -0.09], [side * 0.665, -0.374, 0.44],
    ], 0.041, padding);
    line(parent, 'Window sill edge', [
      [side * 0.643, -0.335, -1.034], [side * 0.641, -0.386, -0.62],
      [side * 0.645, -0.385, -0.08], [side * 0.649, -0.415, 0.43],
    ], 0.012, trim);
    line(parent, 'Door pull', [
      [side * 0.615, -0.485, -0.38], [side * 0.555, -0.468, -0.31],
      [side * 0.551, -0.468, -0.20], [side * 0.615, -0.485, -0.13],
    ], 0.016, metal, 12);
  }

  const footwell = solid(parent, 'Footwell', roundedRectangle(1.13, 1.40, 0.17), padding, 0.035, 0.02);
  footwell.position.set(0, -0.74, -0.30);
  footwell.rotation.x = -Math.PI / 2;

  const seat = solid(parent, 'Seat cushion', roundedRectangle(0.52, 0.60, 0.12), upholstery, 0.06, 0.038);
  seat.position.set(0, -0.66, 0.08);
  seat.rotation.x = -Math.PI / 2;
  const seatBack = solid(parent, 'Seatback', roundedRectangle(0.48, 0.76, 0.12), upholstery, 0.06, 0.036);
  seatBack.position.set(0, -0.18, 0.42);
  seatBack.rotation.set(-0.12, Math.PI, 0);
  line(parent, 'Seatback seam', [
    [-0.19, -0.46, 0.357], [-0.19, 0.12, 0.34], [0, 0.16, 0.34],
    [0.19, 0.12, 0.34], [0.19, -0.46, 0.357],
  ], 0.008, stitchedEdge, 16);
}

function addCowling(parent: Group) {
  const group = new Group();
  group.name = 'Fixed-wing cowling';
  const nose = new Mesh(new SphereGeometry(1, 24, 12), paint);
  nose.name = 'Rounded engine cowling';
  // The aft end of the cowling must stay ahead of the instrument panel.
  nose.scale.set(0.61, 0.235, 0.90);
  nose.position.set(0, -0.39, -2.00);
  group.add(nose);
  line(group, 'Cowling stripe', [
    [0, -0.176, -1.62], [0, -0.149, -2.00], [0, -0.167, -2.38], [0, -0.235, -2.71],
  ], 0.016, orange, 16);
  parent.add(group);
}

export const cockpitShell = new Group();
cockpitShell.name = 'Trainer cockpit shell';
addCabin(cockpitShell);
addPanel(cockpitShell);
addCowling(cockpitShell);

/** Each bezel leaves its face open for the live display. */
export function addInstrumentBezel(holder: Group, radius: number) {
  const body = new Mesh(new CylinderGeometry(radius, radius * 1.04, 0.028, 48), padding);
  body.name = 'Instrument housing';
  body.rotation.x = Math.PI / 2;
  holder.add(body);
  const lip = new Mesh(new TorusGeometry(radius - 0.005, 0.006, 8, 48), metal);
  lip.name = 'Rolled instrument bezel';
  lip.position.z = 0.014;
  holder.add(lip);
}
