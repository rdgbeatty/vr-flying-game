import {
  CircleGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, RingGeometry, Vector3, type World,
} from '@iwsdk/core';
import { muzzlePoint, type AimMount } from '../shared/aircraft.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import type { Orientation, Vec3 } from '../shared/flight-math.ts';
import { gunRange } from '../shared/weapons.ts';
import { GunAim, type GunTarget } from './gun-aim.ts';
import { lockBoxTexture, lockCyan } from './lock-box.ts';
import { cueReady } from './objective-views.ts';

/** The ring's size, in metres at this distance from the eye: about 0.6° across its radius. */
const referenceDistance = 2.8;
const ready = 0xffdf99;
const interrupted = 0xffba69;
const noTargets: readonly GunTarget[] = [];

/**
 * The gun sight marks the first enemy or terrain impact and fades at the end of the range. Both eyes see the
 * ring at the impact’s depth. It keeps a constant angular size and draws over the cockpit.
 */
export class GunSight {
  readonly root = new Group();
  private readonly ringMaterial = new MeshBasicMaterial({
    color: ready, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });
  private readonly dot: Mesh;
  private readonly lockBox: Mesh;
  private readonly from: Vec3 = [0, 0, 0];
  private readonly aim: Vec3 = [0, 0, 0];
  private readonly point: Vec3 = [0, 0, 0];
  private readonly muzzleRotation: Orientation = [0, 0, 0, 1];
  private readonly prediction = new GunAim();
  private readonly origin = new Vector3();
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
    world.createTransformEntity(this.root);
  }

  hide() {
    this.root.visible = false;
    this.onTarget = false;
  }

  // `aircraft` is the drawn aircraft root, a child of the scene, posed this frame.

  /** The pilot's fixed gun: a barrel at `muzzle`, in the aircraft's frame, firing along the nose. */
  pilot(aircraft: Object3D, velocity: Vec3, muzzle: Vec3, terrain: Terrain, camera: Object3D,
    targets: readonly GunTarget[] | undefined) {
    this.origin.set(muzzle[0], muzzle[1], muzzle[2]).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.direction.set(0, 0, -1).applyQuaternion(aircraft.quaternion);
    this.place(velocity, gunRange.pilot, terrain, camera, targets, false, false);
  }

  /** A gunner's turret, casting from the barrel that will fire next. Guided weapons keep their pivot sight. */
  turret(aircraft: Object3D, velocity: Vec3, mount: AimMount, yaw: number, pitch: number, ammo: number | undefined,
    terrain: Terrain, camera: Object3D, targets: readonly GunTarget[] | undefined, blocked: boolean, locked: boolean) {
    const muzzle = ammo === undefined ? mount.position :
      muzzlePoint(mount, yaw, pitch, ammo % 2 ? -1 : 1, this.from, this.muzzleRotation);
    this.origin.set(muzzle[0], muzzle[1], muzzle[2]).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    const bearing = (mount.heading ?? 0) - yaw;
    const level = Math.cos(pitch);
    this.direction.set(-Math.sin(bearing) * level, Math.sin(pitch), -Math.cos(bearing) * level)
      .applyQuaternion(aircraft.quaternion);
    this.place(velocity, gunRange.observer, terrain, camera, !ammo || blocked ? undefined : targets, blocked, locked);
  }

  private place(velocity: Vec3, range: number, terrain: Terrain, camera: Object3D, targets: readonly GunTarget[] | undefined,
    blocked: boolean, locked: boolean) {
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
    this.ringMaterial.color.setHex(blocked ? interrupted : this.onTarget ? cueReady : ready);
    // Out of range the ring fades and loses its centre dot.
    this.ringMaterial.opacity = impact === 'range' ? 0.45 : 1;
    this.dot.visible = impact !== 'range';
    this.lockBox.visible = locked;
    this.root.visible = true;
  }
}
