import {
  CircleGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, RingGeometry, Vector3, type World,
} from '@iwsdk/core';
import { muzzlePoint, type AimMount } from '../shared/aircraft.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import type { Orientation, Vec3 } from '../shared/flight-math.ts';
import { glideReach, gunRange, leadPoint, shotFlight } from '../shared/weapons.ts';
import { GunAim, type GunImpact, type GunTarget } from './gun-aim.ts';
import { beyondReach, CountLabel, RangeLabel } from './laser-view.ts';
import { lockBoxTexture, lockCyan } from './lock-box.ts';
import { cueReady } from './objective-views.ts';

/** The ring's size, in metres at this distance from the eye: about 0.6° across its radius. */
const referenceDistance = 2.8;
const ready = 0xffdf99;
const interrupted = 0xffba69;
const noTargets: readonly GunTarget[] = [];
/** The lead pip leads the live target nearest the ring, within this angle of it. */
const leadCone = Math.cos(12 * Math.PI / 180);
const leadColor = 0x7df3ff;

/**
 * The gun sight marks the first enemy or terrain impact and fades at the end of the range. Both eyes see the
 * ring at the impact’s depth. It keeps a constant angular size and draws over the cockpit. A gunner's sight shows
 * the range beside the ring ([ADR 63](../../docs/adr/63-gunner-tools.md)); the pilot's does not.
 */
export class GunSight {
  readonly root = new Group();
  private readonly ringMaterial = new MeshBasicMaterial({
    color: ready, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });
  private readonly dot: Mesh;
  private readonly lockBox: Mesh;
  private readonly label = new RangeLabel('Sight range');
  /** The mission's targets left, below the ring ([ADR 65](../../docs/adr/65-mission-pacing.md)). */
  private readonly count = new CountLabel();
  private targetsLeft?: number;
  private ringColor = ready;
  private readonly from: Vec3 = [0, 0, 0];
  private readonly aim: Vec3 = [0, 0, 0];
  private readonly point: Vec3 = [0, 0, 0];
  private readonly muzzleRotation: Orientation = [0, 0, 0, 1];
  private readonly prediction = new GunAim();
  /** Where to aim at the target under the ring, for a gunner with the Lead pipper ([ADR 64](../../docs/adr/64-progression-and-economy.md)). */
  readonly lead: Mesh;
  private readonly leadMaterial = new MeshBasicMaterial({
    color: leadColor, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });
  private readonly center: Vec3 = [0, 0, 0];
  private readonly nearest: Vec3 = [0, 0, 0];
  private readonly flight: Vec3 = [0, 0, 0];
  /**
   * The rocket pipper: a square where a pair fired now would strike, green when it would hurt a target and faint past
   * the rockets' reach ([ADR 64](../../docs/adr/64-progression-and-economy.md)).
   */
  readonly rockets: Mesh;
  private readonly rocketMaterial = new MeshBasicMaterial({
    color: ready, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });
  readonly origin = new Vector3();
  private readonly direction = new Vector3();
  private readonly eye = new Vector3();
  private readonly facing = new Quaternion();
  onTarget = false;

  constructor(world: World) {
    this.root.name = 'Gun impact sight';
    this.root.visible = false;
    const ring = new Mesh(new RingGeometry(0.028, 0.033, 24), this.ringMaterial);
    ring.name = 'Impact ring';
    this.dot = new Mesh(new CircleGeometry(0.0045, 10), this.ringMaterial);
    this.dot.name = 'Impact dot';
    this.lockBox = new Mesh(new PlaneGeometry(0.17, 0.17), new MeshBasicMaterial({
      color: lockCyan, map: lockBoxTexture(), transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    }));
    this.lockBox.name = 'Sight lock box';
    this.lockBox.visible = false;
    for (const part of [ring, this.dot, this.lockBox] as Object3D[]) {
      part.renderOrder = 1000;
      part.frustumCulled = false;
      this.root.add(part);
    }
    // Right of the ring and centred on it, between the lock box's corners.
    this.label.mesh.position.set(0.018, -0.03, 0);
    this.root.add(this.label.mesh);
    // Below the ring and its lock box, centred.
    this.count.mesh.position.set(0, -0.15, 0);
    this.root.add(this.count.mesh);
    // A diamond with a hollow centre, which the ring's dot fills when the guns are on it.
    this.lead = new Mesh(new RingGeometry(0.0125, 0.0215, 4), this.leadMaterial);
    this.lead.name = 'Lead pip';
    this.lead.renderOrder = 1001;
    this.lead.frustumCulled = false;
    this.lead.visible = false;
    world.createTransformEntity(this.root);
    world.createTransformEntity(this.lead);
    // A square frame around the gun's ring, a little larger, so both read when they overlap.
    this.rockets = new Mesh(new RingGeometry(0.062, 0.070, 4, 1, Math.PI / 4), this.rocketMaterial);
    this.rockets.name = 'Rocket pipper';
    this.rockets.renderOrder = 1000;
    this.rockets.frustumCulled = false;
    this.rockets.visible = false;
    world.createTransformEntity(this.rockets);
  }

  hide() {
    this.root.visible = false;
    this.lead.visible = false;
    this.rockets.visible = false;
    this.onTarget = false;
  }

  /** The mission's count of targets left, shown under a gunner's ring; undefined hides it. */
  setTargetsLeft(left: number | undefined) {
    this.targetsLeft = left;
    if (left !== undefined) this.count.show(left);
  }

  // `aircraft` is the drawn aircraft root, a child of the scene, posed this frame.

  /** The pilot's fixed gun: a barrel at `muzzle`, in the aircraft's frame, firing along the nose. */
  pilot(aircraft: Object3D, velocity: Vec3, muzzle: Vec3, terrain: Terrain, camera: Object3D,
    targets: readonly GunTarget[] | undefined) {
    this.origin.set(muzzle[0], muzzle[1], muzzle[2]).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.direction.set(0, 0, -1).applyQuaternion(aircraft.quaternion);
    this.place(velocity, gunRange.pilot, terrain, camera, targets, false, false);
    this.label.mesh.visible = false;
    this.count.mesh.visible = false;
    this.lead.visible = false;
    this.rockets.visible = false;
  }

  /** The Kestrel pilot's rocket pipper, beside the gun sight `pilot` has just placed. `mount` lies between the pods. */
  rocket(aircraft: Object3D, mount: Vec3, terrain: Terrain, targets: readonly GunTarget[] | undefined) {
    const { direction, from, aim, point, rockets, eye } = this;
    direction.set(mount[0], mount[1], mount[2]).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    from[0] = direction.x; from[1] = direction.y; from[2] = direction.z;
    direction.set(0, 0, -1).applyQuaternion(aircraft.quaternion);
    aim[0] = direction.x; aim[1] = direction.y; aim[2] = direction.z;
    const impact = this.prediction.rocket(from, aim, terrain, targets ?? noTargets, point);
    rockets.visible = true;
    rockets.position.set(point[0], point[1], point[2]);
    rockets.quaternion.copy(this.facing);
    rockets.scale.setScalar(Math.max(0.01, eye.distanceTo(rockets.position) / referenceDistance));
    this.rocketMaterial.color.setHex(impact === 'target' ? cueReady : ready);
    this.rocketMaterial.opacity = impact === 'range' ? 0.35 : 1;
  }

  /**
   * A gunner's turret, casting from the barrel that will fire next, with the range to the impact beside the ring.
   * Guided weapons keep their pivot sight. With the glide bomb selected, `glide` is the locked target, and the range
   * beside the ring is to it: green while a bomb launched now can reach it, amber while it cannot. With `pipper`, a
   * pip marks where to lay the ring to hit the target nearest it.
   */
  turret(aircraft: Object3D, velocity: Vec3, mount: AimMount, yaw: number, pitch: number, ammo: number | undefined,
    terrain: Terrain, camera: Object3D, targets: readonly GunTarget[] | undefined, blocked: boolean, locked: boolean,
    glide?: GunTarget['position'], glideRange?: number, pipper = false) {
    const muzzle = ammo === undefined ? mount.position :
      muzzlePoint(mount, yaw, pitch, ammo % 2 ? -1 : 1, this.from, this.muzzleRotation);
    this.origin.set(muzzle[0], muzzle[1], muzzle[2]).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    const bearing = (mount.heading ?? 0) - yaw;
    const level = Math.cos(pitch);
    this.direction.set(-Math.sin(bearing) * level, Math.sin(pitch), -Math.cos(bearing) * level)
      .applyQuaternion(aircraft.quaternion);
    const impact = this.place(velocity, gunRange.observer, terrain, camera, !ammo || blocked ? undefined : targets, blocked,
      locked);
    const { origin, point, label } = this;
    this.count.mesh.visible = this.targetsLeft !== undefined;
    if (glide) {
      const height = origin.y - glide.y;
      const across = Math.hypot(glide.x - origin.x, glide.z - origin.z);
      label.mesh.visible = true;
      label.show(Math.hypot(height, across), glideReach(height, across, glideRange) ? cueReady : beyondReach);
    } else if (ammo !== undefined && impact !== 'range') {
      label.mesh.visible = true;
      label.show(Math.hypot(point[0] - origin.x, point[1] - origin.y, point[2] - origin.z), this.ringColor);
    } else label.mesh.visible = false;
    this.lead.visible = this.rockets.visible = false;
    if (pipper && ammo && targets) this.placeLead(velocity, targets);
  }

  /** The distance from the gun to what the ring marks, or to the end of the range. */
  get range() { return this.origin.distanceTo(this.root.position); }

  /** Marks the lead on the live target nearest the guns' line, from the barrel `place` has just cast from. */
  private placeLead(velocity: Vec3, targets: readonly GunTarget[]) {
    const { from, aim, center, nearest, flight, lead } = this;
    shotFlight(aim[0], aim[1], aim[2], velocity, flight);
    let best = leadCone, range = 0;
    for (let i = 0; i < targets.length; i++) {
      const { live, position, volume, velocity: drift } = targets[i];
      if (!live) continue;
      // The middle of the hull, which a round aimed at the target strikes.
      const [low, high] = volume[0];
      center[0] = position.x + (low[0] + high[0]) / 2;
      center[1] = position.y + (low[1] + high[1]) / 2;
      center[2] = position.z + (low[2] + high[2]) / 2;
      const x = center[0] - from[0], y = center[1] - from[1], z = center[2] - from[2];
      const distance = Math.hypot(x, y, z);
      // A target beyond the guns still gets a faint pip while it closes.
      if (distance > gunRange.observer * 1.5) continue;
      const alignment = (x * flight[0] + y * flight[1] + z * flight[2]) / distance;
      if (alignment < best) continue;
      best = alignment;
      range = leadPoint(from, center, drift, velocity, nearest);
    }
    if (!range) return;
    lead.visible = true;
    lead.position.set(nearest[0], nearest[1], nearest[2]);
    lead.quaternion.copy(this.facing);
    lead.scale.setScalar(Math.max(0.01, this.eye.distanceTo(lead.position) / referenceDistance));
    this.leadMaterial.color.setHex(this.onTarget ? cueReady : leadColor);
    this.leadMaterial.opacity = range > gunRange.observer ? 0.4 : 1;
  }

  private place(velocity: Vec3, range: number, terrain: Terrain, camera: Object3D, targets: readonly GunTarget[] | undefined,
    blocked: boolean, locked: boolean): GunImpact {
    const { origin, direction, from, aim, point } = this;
    from[0] = origin.x; from[1] = origin.y; from[2] = origin.z;
    aim[0] = direction.x; aim[1] = direction.y; aim[2] = direction.z;
    const impact = this.prediction.cast(from, aim, velocity, range, terrain, targets ?? noTargets, point);
    this.onTarget = impact === 'target';
    this.root.position.set(point[0], point[1], point[2]);
    camera.getWorldPosition(this.eye);
    camera.getWorldQuaternion(this.facing);
    this.root.quaternion.copy(this.facing);
    this.root.scale.setScalar(Math.max(0.01, this.eye.distanceTo(this.root.position) / referenceDistance));
    this.ringColor = blocked ? interrupted : this.onTarget ? cueReady : ready;
    this.ringMaterial.color.setHex(this.ringColor);
    // Out of range the ring fades and loses its centre dot.
    this.ringMaterial.opacity = impact === 'range' ? 0.45 : 1;
    this.dot.visible = impact !== 'range';
    this.lockBox.visible = locked;
    this.root.visible = true;
    return impact;
  }
}
