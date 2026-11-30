import {
  DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Quaternion, RingGeometry,
  Vector3, type World,
} from '@iwsdk/core';
import { aircraftDefinitions, archetypes, poweredStation, wrapAngle, type AircraftDefinition, type Archetype } from '../shared/aircraft.ts';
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

export class AircraftView {
  readonly root = new Group();
  readonly from = new Vector3();
  readonly to = new Vector3();
  readonly q0 = new Quaternion();
  readonly q1 = new Quaternion();
  readonly mount = new Group();
  readonly playback = new SnapshotPlayback<AircraftSnapshot>();
  private readonly smoke = new InstancedMesh(smokeGeometry, smokeMaterial, puffs);
  private readonly smokeTransform = new Object3D();
  private smokeSince = 0;
  private readonly maxHealth: number;
  private marker?: Group;
  private swivel?: Group;
  private portMuzzles?: readonly Object3D[];
  private readonly muzzleTip = new Vector3();
  private readonly nearestTip = new Vector3();
  private rotor?: Group;
  private readonly powered: boolean;
  /** The exterior parts that enclose the crew, hidden from inside, and the cabin drawn in their place. */
  private readonly shell?: Object3D;
  private readonly cabin?: Object3D;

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
        if (definition.gunner?.station === 'port-window') {
          this.portMuzzles = this.swivel.children.filter((child) => child.name === 'Muzzle');
        }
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
    const { from: a, to: b, alpha } = this.playback;
    this.from.set(...a!.position);
    this.to.set(...b!.position);
    this.q0.set(...a!.orientation);
    this.q1.set(...b!.orientation);
    this.root.position.lerpVectors(this.from, this.to, alpha);
    this.root.quaternion.slerpQuaternions(this.q0, this.q1, alpha);
    this.renderSmoke(now, b!);
    if (this.marker) {
      const from = a!.aim;
      const to = b!.aim;
      // A full-circle turret can cross from +180° to -180°; turn the short way.
      this.aim(from.yaw + wrapAngle(to.yaw - from.yaw) * alpha, from.pitch + (to.pitch - from.pitch) * alpha);
    }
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
    this.marker?.rotation.set(pitch, -yaw, 0, 'YXZ');
  }

  /** Match the server shot to the nearest tip on the gun as drawn in this frame. */
  alignPortMuzzle(origin: Vector3) {
    if (!this.root.visible || !this.portMuzzles?.length) return;
    let nearest = Infinity;
    for (const muzzle of this.portMuzzles) {
      const distance = muzzle.getWorldPosition(this.muzzleTip).distanceToSquared(origin);
      if (distance >= nearest) continue;
      nearest = distance;
      this.nearestTip.copy(this.muzzleTip);
    }
    origin.copy(this.nearestTip);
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
    mergeByMaterial(exterior, (node) => node.name === 'Cabin shell' || node.name === 'Cabin' || node.name === 'Main rotor');
    const rotor = exterior.getObjectByName('Main rotor');
    if (rotor) mergeByMaterial(rotor);
    const turret = definition.gunner ? await world.assets.instantiate<Group>(definition.gunner.turret) : undefined;
    const swivel = turret?.getObjectByName('Turret swivel');
    if (turret && swivel) {
      mergeByMaterial(turret, (node) => node === swivel);
      mergeByMaterial(swivel);
    }
    return [viewKey(spawn), new AircraftView(world, spawn, exterior, turret)] as const;
  }));
  return new Map(views);
}
