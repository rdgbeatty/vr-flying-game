import {
  BoxGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Mesh, Shape, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector3,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { cabinMaterials, type Eye, type Kit } from './cabin.ts';
import { rolePaint, type PaintMaterial } from '../look/paint-material.ts';

const padding = rolePaint('pad', 0x192329);
const consolePaint = rolePaint('plate', 0x465759);
const instrumentPaint = rolePaint('dash', 0x252e33);
const trim = rolePaint('bezel', 0x687a78);
const metal = rolePaint('metal', 0x919690);

function solid(parent: Group, name: string, shape: Shape, color: PaintMaterial, depth: number, bevel: number) {
  const mesh = new Mesh(new ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel, bevelThickness: bevel, curveSegments: 8,
  }), color);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function line(parent: Group, name: string, points: Vec3[], radius: number, color: PaintMaterial, segments = 18) {
  const path = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const mesh = new Mesh(new TubeGeometry(path, segments, radius, 8), color);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

/** The panel's outline. `open` leaves out the tongue in the middle, for a seat that looks down past the panel. */
function dashboardOutline(open = false) {
  const outline = new Shape();
  outline.moveTo(-0.69, 0.02);
  outline.quadraticCurveTo(-0.63, 0.17, -0.47, 0.18);
  outline.quadraticCurveTo(0, 0.218, 0.47, 0.18);
  outline.quadraticCurveTo(0.63, 0.17, 0.69, 0.02);
  outline.lineTo(0.65, -0.15);
  outline.quadraticCurveTo(0.64, -0.20, 0.53, -0.20);
  if (!open) {
    outline.lineTo(0.33, -0.20);
    outline.lineTo(0.24, -0.252);
    outline.lineTo(-0.24, -0.252);
    outline.lineTo(-0.33, -0.20);
  }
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

/** The two shapes of panel. The cockpit view shows one of them. */
export const closedPanel = 'Closed panel', openPanel = 'Open panel', switchPanel = 'Switch panel';

function addPanel(parent: Group) {
  // Origin is the pilot's eye, with the nose down -Z. The face group supplies
  // the mount coordinate system for the live instruments.
  const dashboard = new Group();
  dashboard.name = 'Instrument panel';
  dashboard.position.set(0, -0.32, -0.95);
  dashboard.rotation.x = -0.19;
  parent.add(dashboard);
  for (const open of [false, true]) {
    const board = new Group();
    board.name = open ? openPanel : closedPanel;
    board.visible = !open;
    dashboard.add(board);
    solid(board, 'Beveled panel shell', dashboardOutline(open), trim, 0.07, 0.019).position.z = -0.10;
    solid(board, 'Recessed instrument plate', dashboardOutline(open), instrumentPaint, 0.016, 0.012).scale.set(0.963, 0.91, 1);
  }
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
  const locations = [[-0.55, 0.134], [0.55, 0.134], [-0.54, -0.134], [0.54, -0.134], [-0.38, -0.158], [0.38, -0.158]];
  locations.forEach(([x, y], index) => {
    screw.setMatrixAt(index, matrix.setPosition(x, y, 0.024));
  });
  dashboard.add(screw);

  const switchPlate = solid(parent, switchPanel, roundedRectangle(0.54, 0.11, 0.027),
    consolePaint, 0.056, 0.014);
  switchPlate.position.set(0, -0.462, -0.831);
  switchPlate.rotation.x = -0.29;
}

const extruded = (shape: Shape, depth: number, bevel: number) => new ExtrudeGeometry(shape, {
  depth, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel, bevelThickness: bevel, curveSegments: 8,
});
const seatTube = (points: Vec3[], radius: number, segments = 18) =>
  new TubeGeometry(new CatmullRomCurve3(points.map((point) => new Vector3(...point))), segments, radius, 8);

/**
 * The single-seat cockpit tub, windscreen frame and seat, in the seat's frame with the eye at the origin.
 * The Trainer, the Swift and the Bulwark pilot share it; each airframe adds its own hull and bulkhead. With `window`, the
 * floor between the pilot's feet is open to the crew below.
 */
export function fighterCockpit(kit: Kit, eye: Eye, window = false) {
  const { structure, lining, frame, floor, upholstery: cushion, stitching, metal: fitting, rubber, brass } = cabinMaterials;
  const arch = (scale: number, offset: number): Vec3[] => [
    [-0.71, -0.33, -1.01], [-0.68, 0.10, -0.99], [-0.50, 0.44, -0.89],
    [-0.27, 0.56, -0.79], [0, 0.59, -0.76], [0.27, 0.56, -0.79],
    [0.50, 0.44, -0.89], [0.68, 0.10, -0.99], [0.71, -0.33, -1.01],
  ].map(([x, y, z]) => [x * scale, y * scale, z + offset]);
  // Thin enough to stay under 4 cm at arm's length where its posts cross the forward view.
  kit.seat(eye, seatTube(arch(1, 0), 0.03, 32), frame);
  kit.seat(eye, seatTube(arch(0.956, 0.033), 0.014, 32), frame);

  // Bolts round the arch, a compass at its top and a grab handle either side.
  const line = arch(1, 0).slice(1, -1), bolt = new SphereGeometry(0.0062, 8, 6);
  for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < 4; k++) {
    const [x, y, z] = [0, 1, 2].map((axis) => line[i][axis] + (line[i + 1][axis] - line[i][axis]) * k / 4);
    const out = i === 0 || i === line.length - 2 ? 1 : 1.018, length = Math.hypot(x, y, z);
    kit.seat(eye, bolt, fitting, [x * out - x / length * 0.030, y * out - y / length * 0.030, z - z / length * 0.030]);
  }
  kit.seat(eye, new CylinderGeometry(0.034, 0.038, 0.05, 24), brass, [0, 0.535, -0.735]);
  kit.seat(eye, new CylinderGeometry(0.008, 0.008, 0.05, 8), brass, [0, 0.57, -0.75]);
  for (const side of [-1, 1]) kit.seat(eye, seatTube([[side * 0.585, 0.255, -0.935], [side * 0.55, 0.265, -0.89],
    [side * 0.505, 0.375, -0.86], [side * 0.50, 0.41, -0.885]], 0.0085, 12), brass);

  const sideShape = new Shape();
  sideShape.moveTo(-0.44, -0.38);
  sideShape.quadraticCurveTo(0.08, -0.34, 0.59, -0.35);
  sideShape.quadraticCurveTo(0.86, -0.35, 1.04, -0.30);
  sideShape.lineTo(1.04, -0.70);
  sideShape.quadraticCurveTo(0.35, -0.83, -0.44, -0.74);
  sideShape.closePath();
  const wall = extruded(sideShape, 0.064, 0.016);
  for (const side of [-1, 1]) {
    kit.seat(eye, wall, structure, [side < 0 ? -0.69 : 0.626, 0, 0], [0, Math.PI / 2, 0]);
    kit.seat(eye, seatTube([
      [side * 0.656, -0.301, -1.045], [side * 0.662, -0.346, -0.63],
      [side * 0.663, -0.346, -0.09], [side * 0.665, -0.374, 0.44],
    ], 0.041), frame);
    kit.seat(eye, seatTube([
      [side * 0.643, -0.335, -1.034], [side * 0.641, -0.386, -0.62],
      [side * 0.645, -0.385, -0.08], [side * 0.649, -0.415, 0.43],
    ], 0.012), structure);
    kit.seat(eye, seatTube([
      [side * 0.615, -0.485, -0.38], [side * 0.555, -0.468, -0.31],
      [side * 0.551, -0.468, -0.20], [side * 0.615, -0.485, -0.13],
    ], 0.016, 12), fitting);
  }
  if (window) {
    kit.seat(eye, new BoxGeometry(1.13, 0.04, 0.92), floor, [0, -0.75, -0.06]);
    for (const side of [-1, 1]) {
      kit.seat(eye, new BoxGeometry(0.21, 0.04, 0.62), floor, [side * 0.46, -0.75, -0.83]);
      kit.seat(eye, new BoxGeometry(0.13, 0.17, 0.025), fitting, [side * 0.44, -0.62, -0.98]);
      kit.seat(eye, seatTube([[side * 0.44, -0.74, -0.90], [side * 0.44, -0.64, -1.0]], 0.014, 4), fitting);
    }
    kit.seat(eye, seatTube([[-0.355, -0.735, -1.12], [-0.355, -0.735, -0.66], [-0.30, -0.735, -0.54], [0, -0.735, -0.515],
      [0.30, -0.735, -0.54], [0.355, -0.735, -0.66], [0.355, -0.735, -1.12]], 0.026, 48), rubber);
  } else {
    kit.seat(eye, extruded(roundedRectangle(1.13, 1.40, 0.17), 0.035, 0.02), floor, [0, -0.74, -0.30], [-Math.PI / 2, 0, 0]);
    // The bulkhead behind the panel.
    kit.seat(eye, new BoxGeometry(1.26, 0.52, 0.02), lining, [0, -0.52, -1.0]);
  }
  kit.seat(eye, extruded(roundedRectangle(0.52, 0.60, 0.12), 0.06, 0.038), cushion, [0, -0.66, 0.08], [-Math.PI / 2, 0, 0]);
  kit.seat(eye, extruded(roundedRectangle(0.48, 0.76, 0.12), 0.06, 0.036), cushion, [0, -0.18, 0.42], [-0.12, Math.PI, 0]);
  kit.seat(eye, extruded(roundedRectangle(0.30, 0.18, 0.07), 0.07, 0.03), cushion, [0, 0.30, 0.37], [-0.12, Math.PI, 0]);
  kit.seat(eye, seatTube([
    [-0.19, -0.46, 0.357], [-0.19, 0.12, 0.34], [0, 0.16, 0.34],
    [0.19, 0.12, 0.34], [0.19, -0.46, 0.357],
  ], 0.008, 16), stitching);
}

export const cockpitShell = new Group();
cockpitShell.name = 'Pilot instrument panel';
addPanel(cockpitShell);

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
