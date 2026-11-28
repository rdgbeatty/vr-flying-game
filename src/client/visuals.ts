import {
  Group, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, Vector3, type Object3D, type World,
} from '@iwsdk/core';
import { aircraftDefinitions, archetypes, poweredStation, wrapAngle, type AircraftDefinition, type Archetype } from '../shared/aircraft.ts';
import { aircraftSlots } from '../shared/missions/plan.ts';
import { clamp, SIM_HZ } from '../shared/flight.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { box } from '../scene-assets/geometry.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';

const accent = new MeshBasicMaterial({ color: 0xffd775 });
const ticksPerMs = SIM_HZ / 1000;
const bufferTicks = SIM_HZ * 0.10;
const maxBacklog = SIM_HZ * 0.40;

interface PoseSample {
  state: AircraftSnapshot;
  tick: number;
}

class AircraftView {
  readonly root = new Group();
  readonly from = new Vector3();
  readonly to = new Vector3();
  readonly q0 = new Quaternion();
  readonly q1 = new Quaternion();
  readonly mount = new Group();
  private readonly samples: PoseSample[] = [];
  private playhead = 0;
  private renderedAt = 0;
  private buffering = true;
  private marker?: Group;
  private swivel?: Group;
  private rotor?: Group;
  private readonly powered: boolean;
  /** The exterior parts that enclose the crew, hidden from inside, and the cabin drawn in their place. */
  private readonly shell?: Object3D;
  private readonly cabin?: Object3D;

  constructor(world: World, spawn: { id: string; archetype: Archetype }, readonly exterior: Group, private turret?: Group) {
    const definition: AircraftDefinition = aircraftDefinitions[spawn.archetype];
    this.powered = poweredStation(definition.gunner?.station);
    this.root.name = `Aircraft ${spawn.id}`;
    this.root.add(exterior);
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
        this.mount.add(turret);
        turret.visible = false;
      }
      this.root.add(this.mount);
    }
  }

  receive(state: AircraftSnapshot, tick: number, now: number) {
    const latest = this.samples.at(-1);
    if (!latest || latest.state.generation !== state.generation || tick - this.playhead > maxBacklog) {
      this.samples.length = 0;
      this.playhead = tick;
      this.renderedAt = now;
      this.buffering = true;
    } else if (tick <= latest.tick) return;
    this.samples.push({ state, tick });
  }

  render(now: number) {
    const latest = this.samples.at(-1);
    if (!latest) return;
    if (this.rotor && this.exterior.visible) this.rotor.rotation.y = (now * 0.008) % (Math.PI * 2);
    const elapsed = Math.min(now - this.renderedAt, 100);
    this.renderedAt = now;
    const backlog = latest.tick - this.playhead;
    if (this.buffering) this.buffering = backlog < bufferTicks;
    if (!this.buffering) {
      // Advance against server ticks on our own clock. A new packet can change
      // the playback rate slightly but never rewinds the in-progress pose.
      const rate = clamp(1 + (backlog - bufferTicks) * 0.025, 0.90, 1.10);
      this.playhead = Math.min(latest.tick, this.playhead + elapsed * ticksPerMs * rate);
    }
    while (this.samples.length > 2 && this.samples[1].tick <= this.playhead) this.samples.shift();
    const a = this.samples[0];
    const b = this.samples[1] ?? a;
    const alpha = a === b ? 0 : clamp((this.playhead - a.tick) / (b.tick - a.tick), 0, 1);
    this.from.set(...a.state.position);
    this.to.set(...b.state.position);
    this.q0.set(...a.state.orientation);
    this.q1.set(...b.state.orientation);
    this.root.position.lerpVectors(this.from, this.to, alpha);
    this.root.quaternion.slerpQuaternions(this.q0, this.q1, alpha);
    if (this.marker) {
      const from = a.state.aim;
      const to = b.state.aim;
      // A full-circle turret can cross from +180° to -180°; turn the short way.
      this.aim(from.yaw + wrapAngle(to.yaw - from.yaw) * alpha, from.pitch + (to.pitch - from.pitch) * alpha);
    }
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
    this.exterior.visible = visible || ridingBall || inside;
    if (this.shell) this.shell.visible = !inside;
    if (this.cabin) this.cabin.visible = inside;
    // A powered-turret gunner sees their own guns in the cockpit model, so the exterior turret stays hidden.
    if (this.turret) this.turret.visible = ridingBall ? false : this.powered ? visible || (inside && !localGunner) :
      (visible || inside) && Boolean(this.samples.at(-1)?.state.crew);
  }

  aim(yaw: number, pitch: number) {
    this.swivel?.rotation.set(pitch, -yaw, 0, 'YXZ');
    this.marker?.rotation.set(pitch, -yaw, 0, 'YXZ');
  }

  clear() {
    this.samples.length = 0;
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
