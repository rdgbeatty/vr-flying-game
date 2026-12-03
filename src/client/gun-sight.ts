import {
  CircleGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, RingGeometry, Vector3, type World,
} from '@iwsdk/core';
import type { AimMount } from '../shared/aircraft.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { shotFlight } from '../shared/weapons.ts';
import { lockBoxTexture, lockCyan } from './lock-box.ts';

/** The ring's size, in metres at this distance from the eye: about 0.6° across its radius. */
const referenceDistance = 2.8;
const ready = 0xffdf99;
const confirmed = 0x9ff4c4;
const interrupted = 0xffba69;

/**
 * The gun sight, drawn in the world where the rounds will strike: on the terrain where the gun line meets it within
 * range, otherwise faded at the end of the range. It sits on the bullet path, so it has no parallax from the eye's
 * offset to the gun and both eyes see it at the impact's depth. It keeps a constant angular size and draws over
 * the cockpit.
 */
export class GunSight {
  readonly root = new Group();
  private readonly ringMaterial = new MeshBasicMaterial({
    color: ready, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });
  private readonly dot: Mesh;
  private readonly lockBox: Mesh;
  private readonly from: Vec3 = [0, 0, 0];
  private readonly end: Vec3 = [0, 0, 0];
  private readonly hit: Vec3 = [0, 0, 0];
  private readonly flight: Vec3 = [0, 0, 0];
  private readonly origin = new Vector3();
  private readonly direction = new Vector3();
  private readonly eye = new Vector3();
  private readonly facing = new Quaternion();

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

  hide() { this.root.visible = false; }

  // `aircraft` is the drawn aircraft root, a child of the scene, posed this frame.

  /** The pilot's fixed gun: a barrel at `muzzle`, in the aircraft's frame, firing along the nose. */
  pilot(aircraft: Object3D, velocity: Vec3, muzzle: Vec3, range: number, terrain: Terrain, camera: Object3D, hit: boolean) {
    this.origin.set(...muzzle).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.direction.set(0, 0, -1).applyQuaternion(aircraft.quaternion);
    this.place(velocity, range, terrain, camera, hit ? confirmed : ready, false);
  }

  /** A gunner's turret at `yaw` and `pitch`, along the aim line from its pivot, as the server fires it. */
  turret(aircraft: Object3D, velocity: Vec3, mount: AimMount, yaw: number, pitch: number, range: number, terrain: Terrain,
    camera: Object3D, hit: boolean, blocked: boolean, locked: boolean) {
    this.origin.set(...mount.position).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    const bearing = (mount.heading ?? 0) - yaw;
    const level = Math.cos(pitch);
    this.direction.set(-Math.sin(bearing) * level, Math.sin(pitch), -Math.cos(bearing) * level)
      .applyQuaternion(aircraft.quaternion);
    this.place(velocity, range, terrain, camera, blocked ? interrupted : hit ? confirmed : ready, locked);
  }

  /** Casts the round's flight, which carries the aircraft's `velocity`, from `origin` along the aim in `direction`. */
  private place(velocity: Vec3, range: number, terrain: Terrain, camera: Object3D, color: number, locked: boolean) {
    const { origin, direction, from, end, hit, flight } = this;
    shotFlight(direction.x, direction.y, direction.z, velocity, flight);
    direction.set(flight[0], flight[1], flight[2]);
    from[0] = origin.x; from[1] = origin.y; from[2] = origin.z;
    end[0] = origin.x + direction.x * range;
    end[1] = origin.y + direction.y * range;
    end[2] = origin.z + direction.z * range;
    const strikes = terrain.segmentBlocked(from, end, hit);
    const point = strikes ? hit : end;
    this.root.position.set(point[0], point[1], point[2]);
    camera.getWorldPosition(this.eye);
    camera.getWorldQuaternion(this.facing);
    this.root.quaternion.copy(this.facing);
    this.root.scale.setScalar(Math.max(0.01, this.eye.distanceTo(this.root.position) / referenceDistance));
    this.ringMaterial.color.setHex(color);
    // Out of range the ring fades and loses its centre dot.
    this.ringMaterial.opacity = strikes ? 1 : 0.45;
    this.dot.visible = strikes;
    this.lockBox.visible = locked;
    this.root.visible = true;
  }
}
