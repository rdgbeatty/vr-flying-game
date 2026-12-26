import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Euler, Group, Mesh, Object3D, Quaternion, Raycaster, Vector3, type Intersection } from '@iwsdk/core';
import { aircraftDefinitions, archetypes, muzzlePoint, poweredStation, type AircraftDefinition, type Archetype } from '../src/shared/aircraft.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { bluePlane, swiftPlane, bulwarkPlane } from '../src/scene-assets/aircraft.scene-asset.ts';
import { bomber } from '../src/scene-assets/bomber.scene-asset.ts';
import { crewTurret } from '../src/scene-assets/crew-turret.scene-asset.ts';
import { designator, designatorLens } from '../src/scene-assets/designator.scene-asset.ts';
import { fortress, portGun } from '../src/scene-assets/fortress.scene-asset.ts';
import { helicopter } from '../src/scene-assets/helicopter.scene-asset.ts';
import { ballTurretInterior, bellyTurret, poweredNose, poweredNoseInterior } from '../src/scene-assets/powered-nose.scene-asset.ts';
import {
  assemblePanel, controlPanel, crewScreenHeight, crewScreenSize, glideScreenSize, mapLineUpButton, mapScreenSize, type ConsoleSwitch,
} from '../src/scene-assets/control-panel.scene-asset.ts';
import { controlLocations, missionSign, missionSignWidth, panelSpec, scopePlacement, toolClip } from '../src/client/cockpit-layout.ts';
import { HandTool } from '../src/client/hand-tool.ts';
import { poseTurretGimbal } from '../src/client/turret-pose.ts';
import { gearSpeed } from '../src/client/landing-gear.ts';
import { trimFor } from '../src/shared/fixed-wing.ts';

// Airframe geometry from the seats: every eye is inside its hull, every forward view is clear, crew can see
// each other, and the drawn gun barrels are where the server fires from.

const exteriors: Record<Archetype, Group> = {
  trainer: bluePlane, swift: swiftPlane, bulwark: bulwarkPlane, fortress, bomber, helicopter,
};
const turrets = { crewTurret, poweredNose, bellyTurret, portGun };

/** The exterior as the crew sees it from a seat: the cabin replaces the enclosing shell. */
function fromInside(archetype: Archetype) {
  const model = exteriors[archetype].clone();
  model.getObjectByName('Cabin shell')!.visible = false;
  model.getObjectByName('Cabin')!.visible = true;
  const definition: AircraftDefinition = aircraftDefinitions[archetype];
  if (definition.gunner && definition.aimMount) model.add(placedTurret(definition));
  model.updateMatrixWorld(true);
  return model;
}

function placedTurret(definition: AircraftDefinition, yaw = 0, pitch = 0) {
  const mount = definition.aimMount!;
  const turret = turrets[definition.gunner!.turret].clone();
  turret.position.set(...mount.position);
  turret.rotation.y = mount.heading ?? 0;
  turret.getObjectByName('Turret swivel')!.rotation.set(pitch, -yaw, 0, 'YXZ');
  turret.updateMatrixWorld(true);
  return turret;
}

function visibleMeshes(root: Object3D) {
  const meshes: Mesh[] = [];
  const visit = (node: Object3D) => {
    if (!node.visible) return;
    if (node instanceof Mesh) meshes.push(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return meshes;
}

/** Whether `point` is inside a closed mesh, by counting crossings along a ray in both facing directions. */
function insideMesh(mesh: Mesh, point: Vector3) {
  const raycaster = new Raycaster(point, new Vector3(0.123, 0.457, 0.881).normalize());
  const material = mesh.material as { side: number };
  const side = material.side;
  material.side = 2;
  const hits: Intersection[] = [];
  mesh.raycast(raycaster, hits);
  material.side = side;
  return hits.length % 2 === 1;
}

/** A point in a seat's frame, turned by the station heading, in aircraft coordinates. */
function seatPoint(eye: Vec3, heading: number, [x, y, z]: Vec3) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return new Vector3(eye[0] + x * c + z * s, eye[1] + y, eye[2] - x * s + z * c);
}

/** The head around a seat eye: the eye, the crown, both temples and the back of the head. */
const head: Vec3[] = [[0, 0, 0], [0, 0.11, 0.02], [-0.08, 0.02, 0.05], [0.08, 0.02, 0.05], [0, 0.03, 0.12]];

test('every seat eye and head is inside its airframe cabin', () => {
  for (const archetype of archetypes) {
    const definition: AircraftDefinition = aircraftDefinitions[archetype];
    const model = exteriors[archetype].clone();
    model.updateMatrixWorld(true);
    const volume = visibleMeshes(model.getObjectByName('Cabin shell')!);
    assert.ok(volume.length, `${archetype} should group its enclosing parts as a cabin shell`);
    for (const station of definition.stations) {
      const powered = station.role === 'observer' && poweredStation(definition.gunner?.station);
      // A powered-turret gunner sits in the turret glazing.
      const enclosure = powered ? visibleMeshes(placedTurret(definition)).filter((mesh) => /Glazed ball|Ball shell/.test(mesh.name)) : volume;
      for (const offset of head) {
        const point = seatPoint(station.eye, station.heading, offset);
        assert.ok(enclosure.some((mesh) => insideMesh(mesh, point)),
          `${archetype} ${station.label} head point ${offset} at ${point.toArray().map((v) => v.toFixed(2))} is outside the cabin`);
      }
    }
  }
});

test('drawn gun barrel tips match the server muzzle within 5 cm', () => {
  const aims: [number, number][] = [[0, 0], [0.6, 0.3], [-0.9, -0.4], [1.0, -0.5], [-0.3, 0.55]];
  for (const archetype of archetypes) {
    const definition: AircraftDefinition = aircraftDefinitions[archetype];
    if (!definition.gunner || !definition.aimMount) continue;
    for (const [yawCommand, pitchCommand] of aims) {
      const mount = definition.aimMount;
      const yaw = yawCommand * mount.yawLimit;
      const pitch = (mount.pitchCenter ?? 0) + pitchCommand * mount.pitchLimit;
      const turret = placedTurret(definition, yaw, pitch);
      const swivel = turret.getObjectByName('Turret swivel')!;
      const tips = swivel.children.filter((child) => child.name === 'Muzzle').sort((a, b) => a.position.x - b.position.x);
      assert.equal(tips.length, 2, `${archetype} turret should mark both barrel tips`);
      tips.forEach((tip, index) => {
        const drawn = tip.getWorldPosition(new Vector3());
        const fired = new Vector3(...muzzlePoint(mount, yaw, pitch, index ? 1 : -1));
        assert.ok(drawn.distanceTo(fired) < 0.05,
          `${archetype} barrel ${index} at aim ${yawCommand},${pitchCommand}: drawn ${drawn.toArray().map((v) => v.toFixed(3))}, ` +
          `fired ${fired.toArray().map((v) => v.toFixed(3))}`);
      });
    }
  }
});

test('powered cockpit barrels match the shot origin with a fixed, riding or leveled seat', () => {
  const aircraft = new Object3D();
  aircraft.position.set(12, 80, -35);
  aircraft.rotation.set(0.25, -0.4, 0.35, 'YXZ');
  const yaw = 0.72;
  const pitch = -0.43;
  const aim = new Quaternion().setFromEuler(new Euler(pitch, -yaw, 0, 'YXZ'));
  const level = new Quaternion().setFromEuler(new Euler(0, 0, -0.32));
  const seatInverse = new Quaternion();
  for (const [definition, model] of [
    [aircraftDefinitions.bulwark, poweredNoseInterior], [aircraftDefinitions.bomber, ballTurretInterior],
  ] as const) {
    const station = definition.stations[1];
    const mount = definition.aimMount;
    const cockpit = model.clone();
    const gimbal = cockpit.getObjectByName('Local nose gimbal')!;
    const tips = gimbal.children.filter(({ name }) => name === 'Muzzle').sort((a, b) => a.position.x - b.position.x);
    assert.equal(tips.length, 2);
    cockpit.position.set(...station.eye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    const base = aircraft.quaternion.clone().multiply(new Quaternion().setFromEuler(new Euler(0, station.heading, 0)));
    for (const riding of [false, true]) {
      for (const leveled of [false, true]) {
        cockpit.quaternion.copy(base);
        if (riding) cockpit.quaternion.multiply(aim);
        if (leveled) cockpit.quaternion.multiply(level);
        poseTurretGimbal(gimbal, cockpit, aircraft, mount, yaw, pitch, seatInverse);
        tips.forEach((tip, index) => {
          const shot = new Vector3(...muzzlePoint(mount, yaw, pitch, index ? 1 : -1))
            .applyQuaternion(aircraft.quaternion).add(aircraft.position);
          assert.ok(tip.getWorldPosition(new Vector3()).distanceTo(shot) < 0.01,
            `${definition.name} barrel ${index}, riding=${riding}, leveled=${leveled}`);
        });
      }
    }
  }
});

test('each pilot gun is drawn at the server muzzle and fires clear of its own airframe', () => {
  const raycaster = new Raycaster();
  for (const archetype of archetypes) {
    const definition: AircraftDefinition = aircraftDefinitions[archetype];
    const gun = definition.weaponMounts?.gun;
    if (!gun) continue;
    const model = exteriors[archetype].clone();
    if (definition.gunner && definition.aimMount) model.add(placedTurret(definition));
    model.updateMatrixWorld(true);
    const tip = model.getObjectByName('Pilot gun muzzle');
    assert.ok(tip, `${archetype} should draw its pilot gun`);
    const drawn = tip.getWorldPosition(new Vector3());
    assert.ok(drawn.distanceTo(new Vector3(...gun.position)) < 0.05, `${archetype} pilot gun tip ${drawn.toArray()}`);
    raycaster.set(drawn, new Vector3(0, 0, -1));
    raycaster.far = 60;
    const meshes = visibleMeshes(model).filter((mesh) => !/Propeller disc|Main rotor/.test(mesh.name));
    const hit = raycaster.intersectObjects(meshes, false)[0];
    assert.equal(hit?.object.name, undefined, `${archetype} pilot gun fires into its own ${hit?.object.name}`);
  }
});

test('the Portside gun clears the airframe, and fires level or down past the wing and engines', () => {
  const mount = aircraftDefinitions.fortress.aimMount;
  const model = fortress.clone();
  model.updateMatrixWorld(true);
  const surfaces = visibleMeshes(model).filter((mesh) => flyingSurfaces.test(mesh.name) || /Wingtip/.test(mesh.name));
  // The tailplane crosses the lane only at the aft limit; the high wing only above the horizon, forward.
  const wingAndEngines = surfaces.filter((mesh) => !/Tailplane|fin\b/i.test(mesh.name));
  assert.ok(wingAndEngines.some((mesh) => /wing/i.test(mesh.name)));
  const pivot = new Vector3(...mount.position);
  const raycaster = new Raycaster();
  const failures: string[] = [];
  for (let y = -10; y <= 10; y++) {
    for (let p = -10; p <= 10; p++) {
      const yaw = y / 10 * mount.yawLimit;
      const pitch = p / 10 * mount.pitchLimit;
      for (const side of [-1, 1]) {
        const tip = new Vector3(...muzzlePoint(mount, yaw, pitch, side));
        const breech = new Vector3(...muzzlePoint({ ...mount, muzzle: 0 }, yaw, pitch, side));
        raycaster.set(pivot, tip.clone().sub(pivot).normalize());
        raycaster.far = tip.distanceTo(pivot);
        const barrel = raycaster.intersectObjects(surfaces, false)[0];
        if (barrel) failures.push(`barrel at yaw ${y / 10}, pitch ${p / 10}: ${barrel.object.name}`);
        if (p > 0) continue;
        raycaster.set(tip, tip.clone().sub(breech).normalize());
        raycaster.far = 60;
        const lane = raycaster.intersectObjects(wingAndEngines, false)[0];
        if (lane) failures.push(`fire at yaw ${y / 10}, pitch ${p / 10}: ${lane.object.name}`);
      }
    }
  }
  assert.deepEqual(failures.slice(0, 8), []);
});

test('the Kestrel and Portside designators stow inside the cabin and clear of the controls', () => {
  for (const archetype of ['helicopter', 'fortress'] as const) {
    const station = aircraftDefinitions[archetype].stations[1];
    const enclosure = visibleMeshes(shellOf(archetype));
    for (const mirror of [false, true]) {
      const clip = toolClip('laser', archetype, station.role, mirror, new Vector3());
      const label = `${archetype}${mirror ? ' with Stick on left' : ''}`;
      assert.ok(clip, `${label} needs a clip`);
      assert.ok(mirror ? clip.x > 0 : clip.x < 0, `${label} clip goes on the free hand's side`);

      const cockpit = new Group();
      const model = designator.clone();
      const tool = new HandTool(model, 'Crewmate designator', ['Designator lamp 1', 'Designator lamp 2'], designatorLens);
      tool.stow(cockpit, clip);
      const { min, max } = new Box3().setFromObject(model, true);
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        const point = seatPoint(station.eye, station.heading, [x, y, z]);
        assert.ok(enclosure.some((mesh) => insideMesh(mesh, point)), `${label} stowed designator leaves the cabin`);
      }

      const stickSide = mirror ? -1 : 1;
      const aim = controlLocations.aim.clone();
      aim.x *= stickSide;
      assert.ok(clip.distanceTo(aim) > 0.27, `${label} clip and aim-grip grab areas overlap`);
      const neighbor = archetype === 'fortress' ? new Vector3(...scopePlacement.position) :
        toolClip('seeker', archetype, station.role, false, new Vector3())!;
      neighbor.x *= stickSide;
      assert.ok(clip.distanceTo(neighbor) > 0.2, `${label} clip is too close to the scope or Seeker`);
    }
  }
});

test('each laser missile launcher fires clear of the airframe', () => {
  for (const archetype of archetypes) {
    const definition: AircraftDefinition = aircraftDefinitions[archetype];
    const launcher = definition.laserLaunch;
    assert.equal(Boolean(launcher), Boolean(definition.crewMounts?.laser), `${archetype} needs a launcher for its designator`);
    if (!launcher) continue;
    const model = exteriors[archetype].clone();
    model.add(placedTurret(definition));
    model.updateMatrixWorld(true);
    const direction = new Vector3(0, 0, -1).applyAxisAngle(new Vector3(0, 1, 0), launcher.heading ?? 0);
    const ray = new Raycaster(new Vector3(...launcher.position), direction, 0, 5);
    // The landing gear is up in flight.
    const hit = ray.intersectObjects(visibleMeshes(model).filter((mesh) => !/Gear legs/.test(mesh.name)), false)[0];
    assert.equal(hit?.object.name, undefined, `${archetype} missile fires into its own ${hit?.object.name}`);
  }
});

/** Meshes that may cross the forward view: thin frames, clear glazing, moving rotors and the gunner's own weapon. */
// The brass grab handles on the windscreen are thinner than its frame.
const frames = /Cabin frames|Cabin brass|Opening rims|bow/;
const clear = /Glazed ball|Clear|Propeller disc|Main rotor|Turret swivel/;
/** The airframe's own wings and engines, seen from a side window, are the cues this view is for. */
const flyingSurfaces = /wing|nacelle|intake|Tailplane|fin\b/i;
function allowed(mesh: Object3D) {
  if (flyingSurfaces.test(mesh.name)) return true;
  for (let node: Object3D | null = mesh; node; node = node.parent) if (clear.test(node.name)) return true;
  return false;
}
/** Points around a direction at 1.75°, so a frame wider than about 3.5° hits all of them. */
const ring = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4) * 1.75, Math.sin(i * Math.PI / 4) * 1.75]);

/** Directions within the clear forward view of a seat: ±50° across, 12° below to 35° above the line of sight. */
function forwardHits(archetype: Archetype, eye: Vec3, heading: number, step: number) {
  const meshes = visibleMeshes(fromInside(archetype));
  const raycaster = new Raycaster();
  raycaster.far = 60;
  const origin = new Vector3(...eye);
  const hitAt = (az: number, el: number) => {
    const a = az * Math.PI / 180;
    const e = el * Math.PI / 180;
    const local: Vec3 = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
    const direction = seatPoint([0, 0, 0], heading, local).normalize();
    raycaster.set(origin, direction);
    return raycaster.intersectObjects(meshes, false)[0];
  };
  const blocked: string[] = [];
  for (let az = -50; az <= 50; az += step) {
    for (let el = -12; el <= 35; el += step) {
      const hit = hitAt(az, el);
      if (!hit) continue;
      if (allowed(hit.object)) continue;
      // The glare shield of a single-seat panel hides everything from about 6° down, so the nose may fill that.
      if (el < -6 && /cowling|Nose|Hull skin/.test(hit.object.name) && ['trainer', 'swift', 'bulwark'].includes(archetype)) continue;
      // A frame may be up to about 4 cm wide at arm's length, about 3.5° across.
      if (frames.test(hit.object.name) && !ring.every(([a, e]) => hitAt(az + a, el + e))) continue;
      blocked.push(`${hit.object.name} at ${az}°, ${el}°`);
    }
  }
  return blocked;
}

test('nothing opaque blocks the forward view from any seat', () => {
  const failures: string[] = [];
  for (const archetype of archetypes) {
    const definition: AircraftDefinition = aircraftDefinitions[archetype];
    for (const station of definition.stations) {
      // Powered-turret gunners look out of their own glazed turret, drawn from the cockpit.
      if (station.role === 'observer' && poweredStation(definition.gunner?.station)) continue;
      const blocked = forwardHits(archetype, station.eye, station.heading, 2.5);
      if (blocked.length) failures.push(`${archetype} ${station.label}: ${blocked.length} blocked, ${blocked.slice(0, 6).join('; ')}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('crew in shared cabins can see each other', () => {
  const failures: string[] = [];
  for (const archetype of ['bulwark', 'fortress', 'helicopter'] as const) {
    const [pilot, gunner] = aircraftDefinitions[archetype].stations;
    // Frames are thin and seats are where the crew sit; anything else in the way blocks the view.
    const meshes = visibleMeshes(fromInside(archetype))
      .filter((mesh) => !frames.test(mesh.name) && !/Seat/.test(mesh.name) && !allowed(mesh));
    for (const [from, to] of [[pilot, gunner], [gunner, pilot]]) {
      const start = new Vector3(...from.eye);
      const end = seatPoint(to.eye, to.heading, [0, 0.10, 0]);
      const direction = end.clone().sub(start);
      const raycaster = new Raycaster(start, direction.clone().normalize(), 0, direction.length());
      const hit = raycaster.intersectObjects(meshes, false)[0];
      if (hit) failures.push(`${archetype} ${from.label} to ${to.label}: ${hit.object.name} at ${hit.distance.toFixed(2)} m`);
    }
  }
  assert.deepEqual(failures, []);
});

/** The consoles one seat gets, with every switch it can show, in the seat's frame. */
function seatPanel(archetype: Archetype, role: 'pilot' | 'observer', mirror: boolean) {
  const definition: AircraftDefinition = aircraftDefinitions[archetype];
  const switches: ConsoleSwitch[] = [...(role === 'pilot' ? ['assist', 'hold', 'drop'] as const : definition.gunner?.scope ? ['zoom'] as const : []),
    'map-mode', 'map-range'];
  const panel = assemblePanel(controlPanel, panelSpec(archetype, role, switches, mirror));
  panel.root.updateMatrixWorld(true);
  return panel;
}

function shellOf(archetype: Archetype) {
  const model = exteriors[archetype].clone();
  model.updateMatrixWorld(true);
  return model.getObjectByName('Cabin shell')!;
}

/** The crew screen's corners and centre, in the seat's frame. */
function screenPoints(mount: Object3D, width = crewScreenSize.width, height = crewScreenHeight, depth = 0) {
  const w = width / 2;
  const h = height / 2;
  return [[0, 0], [-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => mount.localToWorld(new Vector3(x, y, depth)));
}

const everySeat = archetypes.flatMap((archetype) => aircraftDefinitions[archetype].stations.map((station) =>
  ({ archetype, station, powered: station.role === 'observer' && poweredStation(aircraftDefinitions[archetype].gunner?.station) })));

test('the crew screen and console switches stay out of every forward view, either way round', () => {
  const failures: string[] = [];
  const raycaster = new Raycaster();
  for (const { archetype, station } of everySeat) {
    for (const mirror of [false, true]) {
      const meshes = visibleMeshes(seatPanel(archetype, station.role, mirror).root);
      for (let az = -50; az <= 50; az += 2.5) {
        for (let el = -12; el <= 35; el += 2.5) {
          const a = az * Math.PI / 180;
          const e = el * Math.PI / 180;
          raycaster.set(new Vector3(), new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)));
          const hit = raycaster.intersectObjects(meshes, false)[0];
          if (hit) failures.push(`${archetype} ${station.label}${mirror ? ' mirrored' : ''}: ${hit.object.name} at ${az}°, ${el}°`);
        }
      }
    }
  }
  assert.deepEqual(failures.slice(0, 8), []);
});

test('every pilot map has a YES button for a line-up, clear of the console switches either way round', () => {
  const failures: string[] = [];
  for (const { archetype, station } of everySeat) {
    if (station.role !== 'pilot') continue;
    for (const mirror of [false, true]) {
      const panel = seatPanel(archetype, 'pilot', mirror);
      const label = `${archetype}${mirror ? ' mirrored' : ''}`;
      const yes = panel.mapLineUp;
      if (!yes || !panel.mapMount) {
        failures.push(`${label}: no YES button`);
        continue;
      }
      // On the face, below its centre, where the map draws the button.
      const local = panel.mapMount.worldToLocal(yes.clone());
      if (Math.abs(local.x) > 1e-6 || Math.abs(local.y + mapLineUpButton.drop) > 1e-6 || local.z <= 0) {
        failures.push(`${label}: YES at ${local.toArray().map((v) => v.toFixed(3))} on the face`);
      }
      // A hand reaches the nearest switch within 8.5 cm, so YES keeps well apart from MODE, RANGE and BOMB.
      for (const { action, point } of panel.points) {
        if (point.distanceTo(yes) < 0.12) failures.push(`${label}: YES is ${point.distanceTo(yes).toFixed(3)} m from ${action}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('each crew screen sits inside its cabin or turret with a clear line from the eye', () => {
  const failures: string[] = [];
  for (const { archetype, station, powered } of everySeat) {
    const definition: AircraftDefinition = aircraftDefinitions[archetype];
    const interior = definition.gunner?.station === 'ball-turret' ? ballTurretInterior : poweredNoseInterior;
    const enclosure = powered ? visibleMeshes(interior).filter((mesh) => /bubble|ball glazing/i.test(mesh.name)) :
      visibleMeshes(shellOf(archetype));
    const cabin = powered ? [] : visibleMeshes(fromInside(archetype)).filter((mesh) => !allowed(mesh));
    for (const mirror of [false, true]) {
      const panel = seatPanel(archetype, station.role, mirror);
      const label = `${archetype} ${station.label}${mirror ? ' mirrored' : ''}`;
      // In aircraft coordinates, as the airframe meshes are; a turret interior is already in the seat's frame.
      const placed = (point: Vector3) => powered ? point : seatPoint(station.eye, station.heading, point.toArray() as Vec3);
      const monitor = panel.glideMount ? screenPoints(panel.glideMount, glideScreenSize, glideScreenSize, 0.002) : [];
      const map = panel.mapMount ? screenPoints(panel.mapMount, mapScreenSize.width, mapScreenSize.width, 0.002) : [];
      if (station.role === 'pilot' && !panel.mapMount) failures.push(`${label}: no map`);
      const points = [...screenPoints(panel.screenMount), ...monitor, ...map, ...panel.points.map(({ point }) => point)];
      for (const point of [...monitor, ...map]) {
        const azimuth = Math.atan2(point.x, -point.z) * 180 / Math.PI;
        const elevation = Math.atan2(point.y, Math.hypot(point.x, point.z)) * 180 / Math.PI;
        if (Math.abs(azimuth) <= 50 && elevation >= -12 && elevation <= 35) failures.push(`${label}: screen in forward view`);
      }
      for (const point of points) {
        if (!enclosure.some((mesh) => insideMesh(mesh, placed(point)))) {
          failures.push(`${label}: ${point.toArray().map((v) => v.toFixed(2))} is outside`);
        }
      }
      if (powered) continue;
      const eye = new Vector3(...station.eye);
      for (const point of points.slice(0, 1).concat(monitor.slice(0, 1), map, panel.points.map(({ point }) => point))) {
        const target = placed(point);
        const direction = target.clone().sub(eye);
        const hit = new Raycaster(eye, direction.clone().normalize(), 0, direction.length() - 0.03).intersectObjects(cabin, false)[0];
        if (hit) failures.push(`${label}: ${hit.object.name} hides ${point.toArray().map((v) => v.toFixed(2))}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the window gun leaves the whole mission sign in view', () => {
  const { position, turn, scale } = missionSign('window'), half = missionSignWidth * scale / 2;
  const definition = aircraftDefinitions.fortress, station = definition.stations[1];
  const eye = new Vector3(...station.eye), gun = visibleMeshes(placedTurret(definition));
  for (const across of [-1, 0, 1]) for (const up of [-1, 0, 1]) {
    const local: Vec3 = [position[0] + across * half * Math.cos(turn), position[1] + up * half * 0.36, position[2] - across * half * Math.sin(turn)];
    const direction = seatPoint(station.eye, station.heading, local).sub(eye);
    const hit = new Raycaster(eye, direction.clone().normalize(), 0, direction.length()).intersectObjects(gun, false)[0];
    assert.equal(hit?.object.name, undefined, `the gun hides the sign at ${across}, ${up}`);
  }
});

test('wheels are down for every approach and up at cruise', () => {
  for (const archetype of archetypes) {
    const definition: AircraftDefinition = aircraftDefinitions[archetype];
    if (definition.model !== 'fixed-wing') continue;
    const { stallSpeed } = trimFor(definition.aerodynamics), fold = gearSpeed(definition);
    assert.ok(fold > 1.4 * stallSpeed, `${archetype} approaches with its wheels up`);
    assert.ok(fold < 0.95 * definition.aerodynamics.cruiseSpeed, `${archetype} cruises with its wheels down`);
  }
});
