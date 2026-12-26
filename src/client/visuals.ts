import {
  BufferAttribute, Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Quaternion, RingGeometry,
  Vector3, type World,
} from '@iwsdk/core';
import { aircraftDefinitions, archetypes, poweredStation, wrapAngle, type AircraftDefinition, type Archetype } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { aircraftSlots } from '../shared/missions/plan.ts';
import { criticalHealth } from '../shared/missions/theater/damage.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { box } from '../scene-assets/geometry.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { isAirframePaint } from '../look/airframe-material.ts';
import { PuffMaterial } from '../look/puff-material.ts';
import { trims } from '../look/trims.ts';
import type { CornerShade } from './corner-shade.ts';
import { dress } from './dress.ts';
import { gearSpeed } from './landing-gear.ts';
import { SnapshotPlayback } from './snapshot-playback.ts';

const accent = new MeshBasicMaterial({ color: 0xffd775 });
const smokeGeometry = new IcosahedronGeometry(1, 2);
const smokeMaterial = new PuffMaterial({ color: 0x4a4d52, opacity: 0.8 });
const puffs = 14;
/** Seconds between puffs. */
const puffEvery = 0.075;
const smokeLeft = new Color(1, 1, 1);

export class AircraftView {
  readonly root = new Group();
  readonly from = new Vector3();
  readonly to = new Vector3();
  readonly q0 = new Quaternion();
  readonly q1 = new Quaternion();
  readonly mount = new Group();
  readonly velocity: Vec3 = [0, 0, 0];
  readonly playback = new SnapshotPlayback<AircraftSnapshot>();
  private readonly smoke = new InstancedMesh(smokeGeometry, smokeMaterial, puffs);
  private readonly smokeTransform = new Object3D();
  private smokeSince = 0;
  private readonly maxHealth: number;
  private marker?: Group;
  private swivel?: Group;
  /** The parts of a turret that turn with it but do not tip. */
  private cheeks?: Object3D;
  private rotor?: Group;
  private readonly powered: boolean;
  /** The exterior parts that enclose the crew, hidden from inside, and the cabin drawn in their place. */
  private readonly shell?: Object3D;
  private readonly cabin?: Object3D;
  /** Wheels that come down to take off and land, and how far up they are, from 0 to 1. */
  private readonly gear?: Object3D;
  private raised = 0;
  /** Shades the corners. Called once, in the briefing or when the aircraft first flies. */
  shade?: () => void;
  private gearAt = 0;
  private readonly gearSpeed: number;

  constructor(world: World, spawn: { id: string; archetype: Archetype }, readonly exterior: Group, private turret?: Group) {
    const definition: AircraftDefinition = aircraftDefinitions[spawn.archetype];
    this.maxHealth = definition.health;
    this.powered = poweredStation(definition.gunner?.station);
    this.root.name = `Aircraft ${spawn.id}`;
    this.root.add(exterior);
    this.smoke.name = 'Aircraft damage smoke';
    this.smoke.count = 0;
    this.smoke.frustumCulled = false;
    this.smoke.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < puffs; i++) this.smoke.setColorAt(i, smokeLeft);
    this.root.add(this.smoke);
    if (definition.model === 'rotary-wing') this.rotor = exterior.getObjectByName('Main rotor') as Group;
    this.shell = exterior.getObjectByName('Cabin shell');
    this.cabin = exterior.getObjectByName('Cabin');
    this.gear = exterior.getObjectByName('Landing gear');
    this.gearSpeed = gearSpeed(definition);
    this.root.visible = false;
    world.createTransformEntity(this.root);
    if (definition.aimMount) {
      this.mount.name = 'Gunner mount';
      this.mount.position.set(...definition.aimMount.position);
      this.mount.rotation.y = definition.aimMount.heading ?? 0;
      this.marker = new Group();
      this.marker.name = 'Dummy aim direction';
      box(this.marker, [0.022, 0.022, 4], accent, [0, 0, -2]);
      const ring = new Mesh(new RingGeometry(0.45, 0.54, 24), accent);
      ring.position.z = -34;
      this.marker.add(ring);
      this.mount.add(this.marker);
      if (turret) {
        this.swivel = turret.getObjectByName('Turret swivel') as Group;
        this.cheeks = turret.getObjectByName('Turret cheeks');
        this.mount.add(turret);
        turret.visible = false;
      }
      this.root.add(this.mount);
    }
  }

  /** The inside of the cabin. */
  cabinParts() {
    const parts: Mesh[] = [];
    this.cabin?.traverse((node) => { if (node instanceof Mesh) parts.push(node); });
    return parts;
  }

  /** What stands round a seat inside this aircraft, hull included: it casts the shadows. */
  cockpitParts() {
    const parts = this.cabinParts();
    for (const child of this.exterior.children) if (child instanceof Mesh && isAirframePaint(child.material)) parts.push(child);
    return parts;
  }

  /** Work this aircraft needs before it flies. */
  prepare() {
    this.shade?.();
    this.shade = undefined;
  }

  receive(state: AircraftSnapshot, tick: number, now: number) {
    this.prepare();
    this.playback.receive(state, tick, now, this.playback.latest?.generation === state.generation);
  }

  render(now: number) {
    if (!this.playback.latest) return;
    if (this.rotor && this.exterior.visible) this.rotor.rotation.y = (now * 0.008) % (Math.PI * 2);
    this.playback.advance(now);
    const a = this.playback.from!, b = this.playback.to!;
    const { alpha } = this.playback;
    this.from.set(...a.position);
    this.to.set(...b.position);
    this.q0.set(...a.orientation);
    this.q1.set(...b.orientation);
    this.root.position.lerpVectors(this.from, this.to, alpha);
    this.root.quaternion.slerpQuaternions(this.q0, this.q1, alpha);
    for (let axis = 0; axis < 3; axis++) this.velocity[axis] = a.velocity[axis] + (b.velocity[axis] - a.velocity[axis]) * alpha;
    this.renderSmoke(now, b);
    this.moveGear(now);
    if (this.marker) {
      const from = a.aim;
      const to = b.aim;
      // A full-circle turret can cross from +180° to -180°; turn the short way.
      this.aim(from.yaw + wrapAngle(to.yaw - from.yaw) * alpha, from.pitch + (to.pitch - from.pitch) * alpha);
    }
  }

  /** The gear goes by airspeed alone: up while flying, down slow enough to land. It is only for show. */
  private moveGear(now: number) {
    if (!this.gear) return;
    const [x, y, z] = this.velocity, up = Math.hypot(x, y, z) > this.gearSpeed;
    const step = Math.min(0.1, Math.max(0, (now - this.gearAt) / 1000)) / 1.4;
    this.gearAt = now;
    this.raised = Math.max(0, Math.min(1, this.raised + (up ? step : -step)));
    this.gear.position.y = this.raised * 0.9;
    this.gear.visible = this.raised < 1;
  }

  private renderSmoke(now: number, pose: AircraftSnapshot) {
    const { health } = this.playback.latest!;
    if (!health || health >= this.maxHealth * criticalHealth) {
      this.smoke.count = 0;
      this.smokeSince = 0;
      return;
    }
    this.smokeSince ||= now;
    const { smoke, smokeTransform: transform } = this;
    const elapsed = (now - this.smokeSince) / 1000;
    const [vx, vy, vz] = pose.velocity;
    const speed = Math.hypot(vx, vy, vz);
    smoke.count = Math.min(puffs, 1 + Math.floor(elapsed / puffEvery));
    const newest = Math.floor(elapsed / puffEvery);
    for (let i = 0; i < smoke.count; i++) {
      const age = elapsed % puffEvery + i * puffEvery, serial = newest - i;
      transform.position.set(Math.sin(serial * 2.4) * (0.15 + age * 0.5), 0.38 + age * 1.6 + Math.cos(serial * 1.7) * age * 0.4, 1 + speed * age);
      transform.rotation.set(0, 0, serial * 2.1 + age);
      const size = 0.45 + age * 1.9;
      // Long enough to run into the next puff.
      transform.scale.set(size, size, Math.max(size, speed * puffEvery * 0.85));
      transform.updateMatrix();
      smoke.setMatrixAt(i, transform.matrix);
      smoke.setColorAt(i, smokeLeft.setScalar(1 - age / (puffs * puffEvery)));
    }
    smoke.instanceColor!.needsUpdate = true;
    smoke.instanceMatrix.needsUpdate = true;
  }

  showSight(visible: boolean) {
    if (this.marker) this.marker.visible = visible && !this.powered;
  }

  /**
   * `localGunner` is set for the aircraft the local player crews as gunner. `ridingBall` shows a ball
   * gunner their own airframe around them while hiding the turret their eye sits inside. `inside` shows the
   * crew their own airframe from a seat: the cabin replaces the fuselage and canopies that enclose them.
   */
  showExterior(visible: boolean, localGunner = false, ridingBall = false, inside = false) {
    if (this.playback.latest?.health === 0) {
      this.exterior.visible = this.mount.visible = false;
      return;
    }
    this.mount.visible = true;
    this.exterior.visible = visible || ridingBall || inside;
    if (this.shell) this.shell.visible = !inside;
    if (this.cabin) this.cabin.visible = inside;
    // A powered-turret gunner sees their own guns in the cockpit model, so the exterior turret stays hidden.
    if (this.turret) this.turret.visible = ridingBall ? false : this.powered ? visible || (inside && !localGunner) :
      (visible || inside) && Boolean(this.playback.latest?.crew);
  }

  aim(yaw: number, pitch: number) {
    this.swivel?.rotation.set(pitch, -yaw, 0, 'YXZ');
    this.cheeks?.rotation.set(0, -yaw, 0);
    this.marker?.rotation.set(pitch, -yaw, 0, 'YXZ');
  }

  clear() {
    this.playback.clear();
    this.smokeSince = 0;
    this.smoke.count = 0;
    this.root.visible = false;
  }
}

/** The view for an aircraft in a snapshot: one per crew position and aircraft type. */
export const viewKey = (aircraft: { id: string; archetype: Archetype }) => `${aircraft.id}:${aircraft.archetype}`;

/** One aircraft's exterior in one livery, merged and trimmed. Every slot that flies it shares the geometry. */
async function dressAircraft(world: World, archetype: Archetype, livery: number) {
  const definition: AircraftDefinition = aircraftDefinitions[archetype];
  const model = await world.assets.instantiate<Group>(definition.liveries[livery % definition.liveries.length]);
  const cabin = model.getObjectByName('Cabin') as Group;
  // One draw call per material for the static airframe; the cabin, the gear and the rotor stay separate.
  mergeByMaterial(model, (node) => ['Cabin shell', 'Cabin', 'Main rotor', 'Landing gear'].includes(node.name));
  const rotor = model.getObjectByName('Main rotor');
  if (rotor) mergeByMaterial(rotor);
  mergeByMaterial(model.getObjectByName('Cabin shell')!);
  cabin.visible = true;
  cabin.add(dress(cabin, trims[archetype], { eye: definition.stations[0].eye, take: true, name: 'Cabin interior' }));
  cabin.visible = false;
  // Room for the corner shading, which arrives a moment later.
  model.traverse((node) => {
    if (!(node instanceof Mesh) || !isAirframePaint(node.material)) return;
    node.geometry.setAttribute('closed', new BufferAttribute(new Uint8Array(node.geometry.getAttribute('position').count), 1, true));
  });
  return model;
}

/** Every mesh of an exterior as other players see it, for shading its corners. */
function outside(model: Group) {
  const meshes: Mesh[] = [];
  const visit = (node: Object3D) => {
    if (node.name === 'Cabin' || node.name === 'Main rotor' || node.name === 'Landing gear') return;
    if (node instanceof Mesh && isAirframePaint(node.material)) meshes.push(node);
    for (const child of node.children) visit(child);
  };
  visit(model);
  return meshes;
}

export async function createAircraftViews(world: World, corners: CornerShade) {
  const models = new Map<string, Group>();
  const modelKey = (archetype: Archetype, livery: number) => `${archetype}:${livery % aircraftDefinitions[archetype].liveries.length}`;
  await Promise.all(archetypes.flatMap((archetype) => aircraftDefinitions[archetype].liveries.map(async (_, livery) => {
    models.set(modelKey(archetype, livery), await dressAircraft(world, archetype, livery));
  })));
  /** Shades a model's corners the first time it flies. Every aircraft at once would slow the first seconds of a visit. */
  const shade = (key: string) => {
    const model = models.get(key);
    if (!model) return;
    models.delete(key);
    const parts = outside(model), radius = key.startsWith('bomber') ? 12.4 : key.startsWith('fortress') ? 10.6 : 6;
    corners.add({ parts, shaded: parts, center: [0, 0, 0], radius, directions: 64, pace: 4 });
  };
  // Any aircraft can fill any crew position, and each position wears its own livery when the type has several.
  const entries = aircraftSlots.flatMap((id, livery) => archetypes.map((archetype) => ({ id, archetype, livery })));
  const views = await Promise.all(entries.map(async (spawn) => {
    const definition: AircraftDefinition = aircraftDefinitions[spawn.archetype];
    const exterior = models.get(modelKey(spawn.archetype, spawn.livery))!.clone();
    const turret = definition.gunner ? await world.assets.instantiate<Group>(definition.gunner.turret) : undefined;
    const swivel = turret?.getObjectByName('Turret swivel');
    if (turret && swivel) {
      const cheeks = turret.getObjectByName('Turret cheeks');
      mergeByMaterial(turret, (node) => node === swivel || node === cheeks);
      for (const part of [swivel, cheeks]) {
        if (!part) continue;
        mergeByMaterial(part);
        // The seat and linings inside a turret wear the cockpit's trim.
        const inside = dress(part, trims[spawn.archetype], { take: true, name: 'Turret interior' });
        if (inside.geometry.getAttribute('position').count) part.add(inside);
      }
    }
    const view = new AircraftView(world, spawn, exterior, turret);
    view.shade = () => shade(modelKey(spawn.archetype, spawn.livery));
    return [viewKey(spawn), view] as const;
  }));
  return new Map(views);
}
