import {
  DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Quaternion, RingGeometry,
  Vector3, type World,
} from '@iwsdk/core';
import { aircraftDefinitions, archetypes, poweredStation, wrapAngle, type AircraftDefinition, type Archetype } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { aircraftSlots } from '../shared/missions/plan.ts';
import { criticalHealth } from '../shared/missions/theater/damage.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { box } from '../scene-assets/geometry.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { SnapshotPlayback } from './snapshot-playback.ts';

const accent = new MeshBasicMaterial({ color: 0xffd775 });
const smokeGeometry = new IcosahedronGeometry(1, 1);
const smokeMaterial = new MeshBasicMaterial({ color: 0x353b42, transparent: true, opacity: 0.53, depthWrite: false });
const puffs = 12;
/** Metres a second: above an approach, below a slow cruise. */
const gearSpeed = 31;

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
  private gearAt = 0;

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
    this.root.add(this.smoke);
    if (definition.model === 'rotary-wing') this.rotor = exterior.getObjectByName('Main rotor') as Group;
    this.shell = exterior.getObjectByName('Cabin shell');
    this.cabin = exterior.getObjectByName('Cabin');
    this.gear = exterior.getObjectByName('Landing gear');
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

  receive(state: AircraftSnapshot, tick: number, now: number) {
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
    const [x, y, z] = this.velocity, up = Math.hypot(x, y, z) > gearSpeed;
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
    smoke.count = Math.min(puffs, 1 + Math.floor(elapsed / 0.12));
    for (let i = 0; i < smoke.count; i++) {
      const age = elapsed % 0.12 + i * 0.12;
      transform.position.set(Math.sin(elapsed * 4 - i * 0.7) * (0.3 + age), 0.38 + age * 2.4, 1 + speed * age);
      transform.rotation.set(age * 2.4, age * 3.1, 0);
      transform.scale.setScalar(0.6 + age * 1.4);
      transform.updateMatrix();
      smoke.setMatrixAt(i, transform.matrix);
    }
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

export async function createAircraftViews(world: World) {
  // Any aircraft can fill any crew position, and each position wears its own livery when the type has several.
  const entries = aircraftSlots.flatMap((id, livery) => archetypes.map((archetype) => ({ id, archetype, livery })));
  const views = await Promise.all(entries.map(async (spawn) => {
    const definition: AircraftDefinition = aircraftDefinitions[spawn.archetype];
    const exterior = await world.assets.instantiate<Group>(definition.liveries[spawn.livery % definition.liveries.length]);
    // One draw call per material for the static airframe; the cabin parts and the rotor stay separate.
    mergeByMaterial(exterior, (node) => node.name === 'Cabin shell' || node.name === 'Cabin' || node.name === 'Main rotor' ||
      node.name === 'Landing gear');
    const rotor = exterior.getObjectByName('Main rotor');
    if (rotor) mergeByMaterial(rotor);
    const turret = definition.gunner ? await world.assets.instantiate<Group>(definition.gunner.turret) : undefined;
    const swivel = turret?.getObjectByName('Turret swivel');
    if (turret && swivel) {
      const cheeks = turret.getObjectByName('Turret cheeks');
      mergeByMaterial(turret, (node) => node === swivel || node === cheeks);
      mergeByMaterial(swivel);
      if (cheeks) mergeByMaterial(cheeks);
    }
    return [viewKey(spawn), new AircraftView(world, spawn, exterior, turret)] as const;
  }));
  return new Map(views);
}
