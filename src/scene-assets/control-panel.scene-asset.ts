import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group,
  type Material, Matrix4, Mesh, MeshBasicMaterial, Object3D, Path, Shape, Vector3,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { mergeByMaterial } from './cabin.ts';
import { PaintMaterial, rolePaint } from '../look/paint-material.ts';

// Cockpit consoles that carry the crew screen and the flush console switches (ADR 29). Every part is built with its
// face at the origin and its outward normal along +Z; `assemblePanel` places them in a seat's frame, eye at the origin.

/** Console body and side panels. */
const housing = rolePaint('lining', 0x2b3437);
/** The panel inserts the switches are set into. */
const faceplate = rolePaint('dash', 0x3d4a4c);
const bezelPaint = rolePaint('dark', 0x161c1e);
const glass = new MeshBasicMaterial({ color: 0x0b1418 });
const fastener = rolePaint('metal', 0x8c958f);
const fixedChrome = rolePaint('metal', 0xb7c0bb);
/** Parts that move or light up keep their own paint. */
const moving = (color: number) => new PaintMaterial({ color, shadowed: true });
const chrome = moving(0xb7c0bb), guardRed = moving(0xb83a2c), capPaint = moving(0x26302f);
export const panelMaterials = { housing, faceplate, bezelPaint, glass, fastener, chrome, guardRed, capPaint };
/** Lamp colours, swapped at runtime to show a switch's state. */
export const lampOff = new MeshBasicMaterial({ color: 0x2f3a33 });
export const lampOn = new MeshBasicMaterial({ color: 0x8ff0a4, toneMapped: false });

/** The crew screen's face, in metres, and the canvas it carries in pixels. */
export const crewScreenSize = { width: 0.36, pixels: [800, 560] as const };
export const crewScreenHeight = crewScreenSize.width * crewScreenSize.pixels[1] / crewScreenSize.pixels[0];
export const glideScreenSize = 0.235;
/** The moving map's square face in metres and its canvas in pixels (ADR 38). */
export const mapScreenSize = { width: 0.22, pixels: 512 } as const;
/** Map unit geometry: the bezel margin round the face and the button strip below it, which carries MODE and RANGE. */
const mapMargin = 0.022;
const mapStrip = 0.078;
/** Where the map's two buttons sit on the unit, relative to the centre of the face. */
export const mapButtons = { spacing: 0.092, drop: mapScreenSize.width / 2 + mapMargin / 2 + mapStrip / 2 } as const;
/** The map face's YES button while it offers a line-up (ADR 61): its centre below the face's centre and its size, in metres. */
export const mapLineUpButton = { drop: 0.022, width: 0.1, height: 0.05 } as const;

function roundedShape(width: number, height: number, corner: number) {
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

/** A rounded plate `depth` thick whose front face is at z = 0, optionally with a rectangular opening. */
function plate(width: number, height: number, depth: number, corner = 0.012, opening?: [number, number]) {
  const shape = roundedShape(width, height, corner);
  if (opening) {
    const [w, h] = opening;
    const hole = new Path();
    hole.moveTo(-w / 2, -h / 2);
    hole.lineTo(-w / 2, h / 2);
    hole.lineTo(w / 2, h / 2);
    hole.lineTo(w / 2, -h / 2);
    hole.closePath();
    shape.holes.push(hole);
  }
  const bevel = Math.min(0.004, depth / 3);
  return new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: true, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel, curveSegments: 4,
  }).translate(0, 0, -depth + bevel);
}

function part(parent: Object3D, geometry: BufferGeometry, material: Material, position: Vec3 = [0, 0, 0], name = '') {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

const screwGeometry = new CylinderGeometry(0.0035, 0.0035, 0.003, 8).rotateX(Math.PI / 2);
function screws(parent: Object3D, width: number, height: number, z: number) {
  for (const x of [-1, 1]) for (const y of [-1, 1]) part(parent, screwGeometry, fastener, [x * width / 2, y * height / 2, z]);
}

/**
 * The display unit: a bezel round the crew screen, a recessed glass, a short hood over the top edge and a housing
 * behind, carried by a console body. Origin at the centre of the screen face.
 */
function screenUnit() {
  const unit = new Group();
  unit.name = 'Crew screen unit';
  const { width } = crewScreenSize;
  const height = crewScreenHeight;
  const outer: [number, number] = [width + 0.044, height + 0.044];
  part(unit, plate(outer[0], outer[1], 0.018, 0.016, [width + 0.004, height + 0.004]), bezelPaint, [0, 0, 0.012], 'Screen bezel');
  part(unit, new BoxGeometry(width + 0.006, height + 0.006, 0.004), glass, [0, 0, -0.004], 'Screen glass');
  part(unit, plate(outer[0] + 0.012, outer[1] + 0.012, 0.07, 0.02), housing, [0, 0, -0.006], 'Screen housing');
  const hood = part(unit, new BoxGeometry(outer[0], 0.006, 0.05), bezelPaint, [0, outer[1] / 2 + 0.002, 0.03], 'Screen hood');
  hood.rotation.x = 0.18;
  screws(unit, outer[0] - 0.014, outer[1] - 0.014, 0.0135);
  const mount = new Object3D();
  mount.name = 'Screen mount';
  unit.add(mount);
  return unit;
}

/**
 * The moving map's display unit: a square face in a bezel whose lower edge widens into a strip for the MODE and RANGE
 * buttons, a hood over the top and a housing behind. Origin at the centre of the face.
 */
function mapUnit() {
  const unit = new Group();
  unit.name = 'Map screen unit';
  const { width } = mapScreenSize;
  const outer: [number, number] = [width + mapMargin * 2, width + mapMargin + mapStrip];
  const below = (mapStrip - mapMargin) / 2;
  const bezel = new Group();
  bezel.position.y = -below;
  unit.add(bezel);
  // The opening is shifted up so the face sits above the button strip.
  const shape = roundedShape(outer[0], outer[1], 0.014);
  const hole = new Path();
  const top = outer[1] / 2 - mapMargin;
  const w = width / 2 + 0.002;
  hole.moveTo(-w, top - width - 0.004);
  hole.lineTo(-w, top);
  hole.lineTo(w, top);
  hole.lineTo(w, top - width - 0.004);
  hole.closePath();
  shape.holes.push(hole);
  part(bezel, new ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.004,
    bevelThickness: 0.004, curveSegments: 4 }).translate(0, 0, -0.014), bezelPaint, [0, 0, 0.012], 'Map bezel');
  part(bezel, plate(outer[0] + 0.012, outer[1] + 0.012, 0.06, 0.018), housing, [0, 0, -0.006], 'Map housing');
  part(unit, new BoxGeometry(width + 0.006, width + 0.006, 0.004), glass, [0, 0, -0.004], 'Map glass');
  const hood = part(unit, new BoxGeometry(outer[0], 0.006, 0.04), bezelPaint, [0, width / 2 + mapMargin + 0.002, 0.026], 'Map hood');
  hood.rotation.x = 0.18;
  screws(bezel, outer[0] - 0.014, outer[1] - 0.014, 0.0135);
  const mount = new Object3D();
  mount.name = 'Map mount';
  unit.add(mount);
  return unit;
}

/** A bat-handle toggle on a round boss, with a lamp above. The lever pivots about X at the boss. */
function toggleSwitch() {
  const group = new Group();
  group.name = 'Toggle switch';
  part(group, new CylinderGeometry(0.011, 0.012, 0.008, 14).rotateX(Math.PI / 2), fixedChrome, [0, 0, 0.004], 'Switch boss');
  part(group, new CapsuleGeometry(0.0042, 0.02, 3, 8).rotateX(Math.PI / 2).translate(0, 0, 0.015), chrome, [0, 0, 0.007],
    'Switch lever');
  part(group, new CylinderGeometry(0.0055, 0.0055, 0.004, 12).rotateX(Math.PI / 2), lampOff, [0, 0.026, 0.002], 'Switch lamp');
  return group;
}

/** A toggle under a red guard hinged along its top edge, which lifts while a hand is near. */
function guardedSwitch() {
  const group = toggleSwitch();
  group.name = 'Guarded switch';
  group.getObjectByName('Switch lamp')!.removeFromParent();
  const hinge = new Group();
  hinge.name = 'Switch guard';
  hinge.position.set(0, 0.022, 0.004);
  group.add(hinge);
  part(hinge, new BoxGeometry(0.036, 0.046, 0.003), guardRed, [0, -0.023, 0.04], 'Guard cover');
  for (const side of [-1, 1]) part(hinge, new BoxGeometry(0.003, 0.046, 0.039), guardRed, [side * 0.0165, -0.023, 0.0205], 'Guard cheek');
  return group;
}

/** A square push button with a lit cap. */
function pushButton() {
  const group = new Group();
  group.name = 'Push button';
  part(group, new BoxGeometry(0.036, 0.036, 0.008), bezelPaint, [0, 0, 0.003], 'Button bezel');
  part(group, new BoxGeometry(0.026, 0.026, 0.008), capPaint, [0, 0, 0.007], 'Button cap');
  return group;
}

/** Prototypes cloned by `assemblePanel`. */
export const controlPanel = new Group();
controlPanel.name = 'Control panel parts';
controlPanel.add(screenUnit(), mapUnit(), toggleSwitch(), guardedSwitch(), pushButton());

/** Placard legends, one per row of the placard texture, in this order. */
export const placardLegends = ['ASSIST', 'HOLD', 'BOMB', 'ZOOM', 'ON', 'ARM', 'MODE', 'RANGE'] as const;
export type PlacardLegend = typeof placardLegends[number];

/** A part's placement in a seat's frame: its face's centre, the face's outward normal and which way is up on it. */
export interface Placement {
  readonly position: Vec3;
  readonly normal: Vec3;
  /** Up on the face; world up by default. Console tops use forward, so legends read from the seat. */
  readonly up?: Vec3;
  readonly scale?: number;
}

/**
 * A side console in a seat's frame: a body along the cockpit wall from `front` to `back` (z), between an `inner` and an
 * `outer` x, whose top slopes up by `rise` toward the wall so it faces the seat. Its body runs down to `floor`.
 */
export interface SideConsole {
  readonly inner: number;
  readonly outer: number;
  readonly top: number;
  readonly rise: number;
  readonly front: number;
  readonly back: number;
  readonly floor: number;
}

/** The switches a console can carry. */
export type ConsoleSwitch = 'assist' | 'hold' | 'drop' | 'zoom' | 'map-mode' | 'map-range';

export interface PanelSpec {
  /** The crew screen, raised on the free hand's console or bracketed to a turret seat. */
  readonly screen: Placement;
  readonly glideScreen?: Placement;
  readonly mount: 'console' | 'bracket';
  /** The free hand's console, with the screen and toggles, and the stick hand's, with the bomb switch. */
  readonly free?: SideConsole;
  readonly stick?: SideConsole;
  /** Where on the free console's top the toggles go (x, z), first to last. */
  readonly toggles?: readonly (readonly [number, number])[];
  /** Where on the stick console's top the bomb switch goes (x, z). */
  readonly bomb?: readonly [number, number];
  /** A throttle gate cut into the free console's top (x, z of its centre), for a pilot. */
  readonly gate?: readonly [number, number];
  readonly zoom?: Placement;
  /** The moving map, raised on the console named by `mapConsole`, with its MODE and RANGE buttons below the face. */
  readonly map?: Placement;
  readonly mapConsole?: 'free' | 'stick';
  readonly switches: readonly ConsoleSwitch[];
}

export interface AssembledPanel {
  readonly root: Group;
  readonly screenMount: Object3D;
  readonly glideMount?: Object3D;
  /** Where the moving map's canvas goes, at the centre of its face. */
  readonly mapMount?: Object3D;
  /** The moving part of each switch: the lever, or the button cap. */
  readonly levers: Partial<Record<ConsoleSwitch, Mesh>>;
  readonly lamps: Partial<Record<ConsoleSwitch, Mesh>>;
  readonly guard?: Object3D;
  /** Where a hand presses each switch, in the seat's frame. */
  readonly points: readonly { action: ConsoleSwitch; point: Vector3 }[];
  /** Where a hand presses the map face's YES button, in the seat's frame. */
  readonly mapLineUp?: Vector3;
  /** Geometries made for this panel alone, to dispose when it is replaced. */
  readonly geometries: readonly BufferGeometry[];
}

const basis = new Matrix4();
const axisX = new Vector3();
const axisY = new Vector3();
const axisZ = new Vector3();
function place(object: Object3D, placement: Placement) {
  axisZ.set(...placement.normal).normalize();
  axisX.set(...(placement.up ?? [0, 1, 0])).cross(axisZ).normalize();
  axisY.crossVectors(axisZ, axisX);
  object.quaternion.setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ));
  object.position.set(...placement.position);
  object.scale.setScalar(placement.scale ?? 1);
}

/** The top of a console at `x`, and the top's outward normal. */
function consoleTop(side: SideConsole, x: number, out: number[]): Vec3 {
  const span = side.outer - side.inner;
  out[0] = Math.sign(-span) * side.rise;
  out[1] = Math.abs(span);
  out[2] = 0;
  return [x, side.top + side.rise * (x - side.inner) / span, 0];
}

const insert = 0.006;
/** The console body as one extruded section, with a lighter faceplate along its top and a row of fasteners. */
function sideConsole(root: Group, name: string, side: SideConsole) {
  const { inner, outer, top, rise, front, back, floor } = side;
  const section = new Shape();
  section.moveTo(inner, floor);
  section.lineTo(inner, top - 0.012);
  section.quadraticCurveTo(inner, top, inner + Math.sign(outer - inner) * 0.012, top + rise * 0.012 / Math.abs(outer - inner));
  section.lineTo(outer, top + rise);
  section.lineTo(outer, floor);
  section.closePath();
  const body = part(root, new ExtrudeGeometry(section, { depth: back - front, bevelEnabled: false, curveSegments: 3 }), housing,
    [0, 0, front], name);
  body.name = name;
  const span = outer - inner;
  const width = Math.hypot(span, rise) - 0.03;
  const normal = [0, 0, 0];
  // Separate removable panels along the top, as on a real console rail, each held by four fasteners.
  const panels = Math.max(1, Math.round((back - front) / 0.24));
  const length = (back - front) / panels;
  for (let index = 0; index < panels; index++) {
    const z0 = front + index * length + 0.008;
    const z1 = front + (index + 1) * length - 0.008;
    const face = part(root, new BoxGeometry(width, insert, z1 - z0), faceplate,
      [(inner + outer) / 2, top + rise / 2 + insert / 2, (z0 + z1) / 2], `${name} faceplate`);
    face.rotation.z = Math.atan2(rise, span);
    for (const edge of [0.026, Math.abs(span) - 0.026]) {
      const x = inner + Math.sign(span) * edge;
      const at = consoleTop(side, x, normal);
      for (const z of [z0 + 0.014, z1 - 0.014]) {
        part(root, screwGeometry, fastener, [x, at[1] + insert + 0.001, z]).quaternion.setFromUnitVectors(
          axisZ.set(0, 0, 1), axisY.set(normal[0], normal[1], 0).normalize());
      }
    }
  }
}

const placardSize = { width: 0.058, height: 0.0145, small: 0.022 };
const legendOf: Record<ConsoleSwitch, PlacardLegend> = {
  assist: 'ASSIST', hold: 'HOLD', drop: 'BOMB', zoom: 'ZOOM', 'map-mode': 'MODE', 'map-range': 'RANGE',
};

/**
 * Builds one seat's consoles from the prototypes: the free hand's side console with the crew screen raised on its aft
 * end and the toggles set into its top, the stick side's console with the guarded bomb switch, and the scope's zoom
 * button. Static parts merge into one mesh per material, and every placard into one mesh, so a whole panel costs a
 * few draw calls. `placards` is the material carrying the legend texture; without it the placards are left out.
 */
export function assemblePanel(parts: Group, spec: PanelSpec, placards?: Material): AssembledPanel {
  const root = new Group();
  root.name = 'Seat control panel';
  const prototype = (name: string) => parts.getObjectByName(name)!.clone();
  const levers: Partial<Record<ConsoleSwitch, Mesh>> = {};
  const lamps: Partial<Record<ConsoleSwitch, Mesh>> = {};
  const legends: { owner: Object3D; legend: PlacardLegend; at: Vec3; small?: boolean }[] = [];
  const moving = new Set<Object3D>();
  let guard: Object3D | undefined;

  /** One switch in a small dark bezel, with its legend below and its state mark beside the lamp. */
  const fit = (placement: Placement, action: ConsoleSwitch) => {
    const owner = new Group();
    place(owner, placement);
    root.add(owner);
    part(owner, plate(0.054, 0.078, 0.004, 0.006), bezelPaint, [0, -0.006, 0.0005], 'Switch bezel');
    const button = action === 'zoom' || action === 'map-mode' || action === 'map-range';
    const name = action === 'drop' ? 'Guarded switch' : button ? 'Push button' : 'Toggle switch';
    const control = prototype(name);
    control.position.set(0, 0.004, 0.0005);
    owner.add(control);
    const lever = control.getObjectByName(button ? 'Button cap' : 'Switch lever') as Mesh;
    levers[action] = lever;
    moving.add(lever);
    const lamp = control.getObjectByName('Switch lamp') as Mesh | undefined;
    if (lamp) {
      lamps[action] = lamp;
      moving.add(lamp);
    }
    if (action === 'drop') {
      guard = control.getObjectByName('Switch guard')!;
      moving.add(guard);
    }
    legends.push({ owner, legend: legendOf[action], at: [0, -0.031, 0.001] });
    if (action === 'assist' || action === 'hold') legends.push({ owner, legend: 'ON', at: [0.0, 0.0255, 0.001], small: true });
    if (action === 'drop') legends.push({ owner, legend: 'ARM', at: [0, 0.03, 0.001], small: true });
  };
  const normal = [0, 0, 0];
  const onTop = (side: SideConsole, [x, z]: readonly [number, number]): Placement => {
    const at = consoleTop(side, x, normal);
    return { position: [x, at[1] + insert, z], normal: [normal[0], normal[1], 0], up: [0, 0, -1] };
  };

  const unit = prototype('Crew screen unit') as Group;
  place(unit, spec.screen);
  root.add(unit);
  const scale = spec.screen.scale ?? 1;
  if (spec.mount === 'bracket') {
    // A yoke-mounted arm: a clamp behind the unit, a post down to the turret floor and a foot plate.
    const drop = 0.24 / scale;
    part(unit, new BoxGeometry(0.12, 0.05, 0.05), housing, [0, -crewScreenHeight / 2 + 0.01, -0.06], 'Screen clamp');
    part(unit, new CylinderGeometry(0.018, 0.022, drop, 10), fixedChrome, [0, -crewScreenHeight / 2 - drop / 2, -0.06], 'Screen post');
    part(unit, new CylinderGeometry(0.06, 0.07, 0.016, 16), housing, [0, -crewScreenHeight / 2 - drop, -0.06], 'Screen foot');
  } else if (spec.free) {
    riser(root, spec.free, spec.screen.position, 0.05, (crewScreenSize.width + 0.03) * scale, 'Screen riser');
  }
  let mapMount: Object3D | undefined;
  const mapSide = spec.mapConsole === 'stick' ? spec.stick : spec.free;
  if (spec.map && mapSide) {
    const map = prototype('Map screen unit') as Group;
    place(map, spec.map);
    root.add(map);
    mapMount = map.getObjectByName('Map mount')!;
    const mapScale = spec.map.scale ?? 1;
    riser(root, mapSide, spec.map.position, 0.13 * mapScale, (mapScreenSize.width + 0.03) * mapScale, 'Map riser');
    // MODE and RANGE: push buttons on the strip below the face, in the face's plane.
    map.updateMatrix();
    for (const [action, side] of [['map-mode', -1], ['map-range', 1]] as const) {
      if (!spec.switches.includes(action)) continue;
      // On the bezel's front face, which stands 12 mm proud of the glass.
      const at = new Vector3(side * mapButtons.spacing / 2, -mapButtons.drop, 0.0125).applyMatrix4(map.matrix);
      fit({ position: [at.x, at.y, at.z], normal: spec.map.normal, up: spec.map.up, scale: mapScale }, action);
    }
  }
  if (spec.free) sideConsole(root, 'Free hand console', spec.free);
  if (spec.stick) sideConsole(root, 'Stick hand console', spec.stick);
  const glideMount = spec.glideScreen && new Group();
  if (glideMount && spec.glideScreen) {
    glideMount.name = 'Glide monitor mount';
    place(glideMount, spec.glideScreen);
    root.add(glideMount);
    const outer = glideScreenSize + 0.024;
    part(glideMount, plate(outer, outer, 0.022), bezelPaint, undefined, 'Glide monitor bezel');
    part(glideMount, new BoxGeometry(0.105, 0.15, 0.035), housing, [0, -0.13, -0.028], 'Glide monitor bracket');
  }
  if (spec.free && spec.gate) {
    // The throttle runs in a slot along the console top, between two rails.
    const at = onTop(spec.free, spec.gate);
    const gate = new Group();
    place(gate, at);
    root.add(gate);
    part(gate, plate(0.07, 0.30, 0.004, 0.012), bezelPaint, [0, 0, 0.003], 'Throttle gate');
    for (const x of [-0.022, 0.022]) part(gate, new BoxGeometry(0.008, 0.28, 0.006), fixedChrome, [x, 0, 0.005], 'Throttle rail');
  }
  const toggles = spec.switches.filter((action) => action === 'assist' || action === 'hold');
  if (spec.free && spec.toggles) toggles.forEach((action, index) => fit(onTop(spec.free!, spec.toggles![index]), action));
  if (spec.stick && spec.bomb && spec.switches.includes('drop')) fit(onTop(spec.stick, spec.bomb), 'drop');
  if (spec.zoom && spec.switches.includes('zoom')) {
    const plateGroup = new Group();
    place(plateGroup, spec.zoom);
    root.add(plateGroup);
    part(plateGroup, plate(0.075, 0.1, 0.01, 0.008), faceplate, [0, 0, 0], 'Zoom faceplate');
    part(plateGroup, plate(0.089, 0.114, 0.05, 0.012), housing, [0, 0, -0.006], 'Zoom housing');
    screws(plateGroup, 0.063, 0.088, 0.0015);
    fit({ position: spec.zoom.position, normal: spec.zoom.normal, up: spec.zoom.up }, 'zoom');
  }

  root.updateMatrixWorld(true);
  const points = (Object.keys(levers) as ConsoleSwitch[]).map((action) =>
    ({ action, point: levers[action]!.getWorldPosition(new Vector3()) }));
  const mapLineUp = mapMount?.localToWorld(new Vector3(0, -mapLineUpButton.drop, 0.004));
  const placardMesh = placards ? placardGeometry(legends) : undefined;
  mergeByMaterial(root, (node) => moving.has(node) || node.name === 'Screen mount' || node.name === 'Map mount');
  const geometries: BufferGeometry[] = [];
  root.traverse((node) => { if (node instanceof Mesh && node.name.startsWith('Merged')) geometries.push(node.geometry); });
  if (placardMesh && placards) {
    const mesh = new Mesh(placardMesh, placards);
    mesh.name = 'Switch placards';
    root.add(mesh);
    geometries.push(placardMesh);
  }
  return { root, screenMount: root.getObjectByName('Screen mount')!, glideMount, mapMount, levers, lamps, guard, points, mapLineUp,
    geometries };
}

/** A block under a raised screen from its centre line out to the wall, so it stays behind the tilted face. */
function riser(root: Group, side: SideConsole, [x, y, z]: Vec3, clearance: number, depth: number, name: string) {
  const normal = [0, 0, 0];
  const outer = side.outer - Math.sign(side.outer - side.inner) * 0.012;
  const top = consoleTop(side, outer, normal)[1];
  const inner = x + Math.sign(outer - x) * 0.03;
  const height = Math.max(0.02, y - clearance - top + 0.01);
  part(root, new BoxGeometry(Math.abs(outer - inner), height, depth), housing, [(inner + outer) / 2, top - 0.01 + height / 2, z], name);
}

/** Every placard as one textured mesh: a quad per legend, its UVs on that legend's row of the texture. */
function placardGeometry(legends: { owner: Object3D; legend: PlacardLegend; at: Vec3; small?: boolean }[]) {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const corner = new Vector3();
  const normal = new Vector3();
  const rows = placardLegends.length;
  for (const { owner, legend, at, small } of legends) {
    const w = small ? placardSize.small : placardSize.width;
    const h = placardSize.height * (small ? 0.75 : 1);
    const row = placardLegends.indexOf(legend);
    const v0 = 1 - (row + 1) / rows;
    const v1 = 1 - row / rows;
    // A short legend uses the middle of its row so the letters keep their shape.
    const u0 = small ? 0.3 : 0;
    const u1 = small ? 0.7 : 1;
    const quad = [[-w / 2, -h / 2, u0, v0], [w / 2, -h / 2, u1, v0], [w / 2, h / 2, u1, v1], [-w / 2, h / 2, u0, v1]];
    normal.set(0, 0, 1).transformDirection(owner.matrixWorld);
    for (const index of [0, 1, 2, 0, 2, 3]) {
      const [x, y, u, v] = quad[index];
      corner.set(at[0] + x, at[1] + y, at[2] + 0.0005).applyMatrix4(owner.matrixWorld);
      positions.push(corner.x, corner.y, corner.z);
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(u, v);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  return geometry;
}
