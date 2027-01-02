import { type Object3D, Quaternion, Vector3, type World } from '@iwsdk/core';
import { trims } from '../look/trims.ts';
import { dashHandle, dashPost, dashYoke, wingTurn } from '../scene-assets/dash-scope.scene-asset.ts';
import { clamp } from '../shared/flight-math.ts';
import { LaserScope, ScopePlate } from './laser-scope.ts';

// The Kestrel gunner's laser scope ([ADR 85](../../docs/adr/85-gunner-stations.md)), which lies in the dash glass up. The hand
// lifts it by the yellow handle on its near edge, and the head stands up behind the handle, already turned to the gunner.

/** Where the handle is on the dash's wing, stowed and up: its height, and how far it is behind the eye. */
const stowed = { y: -0.452, z: -0.402 } as const, up = { y: -0.323, z: -0.444 } as const;
const way = { y: up.y - stowed.y, z: up.z - stowed.z };
/** How far the hand lifts it, in metres. */
export const dashHaul = Math.hypot(way.y, way.z);
/** Flat on its back, and square to the eye, in radians. */
const flat = -Math.PI / 2, standing = -0.266;
/** The grips lie behind the head, and come round once it is clear of the dash. */
const gripsBehind = 1.9;
const [, handleY, handleZ] = dashHandle;
const vertical = new Vector3(0, 1, 0);

export class DashScope extends LaserScope {
  private readonly head: Object3D;
  private readonly plate: ScopePlate;
  private readonly posts: readonly [Object3D, Object3D];
  private readonly reach = new Vector3();
  private readonly lean = new Quaternion();
  private side: 1 | -1 = 1;

  constructor(world: World, model: Object3D) {
    super(world, model, trims.helicopter, dashHaul);
    const named = (name: string) => model.getObjectByName(name)!;
    this.head = named('Scope head');
    this.plate = new ScopePlate(model);
    this.posts = [named('Scope left post'), named('Scope right post')];
  }

  override get heading() { return wingTurn * this.side; }

  along(hand: Vector3) {
    const toEye = hand.x * Math.sin(wingTurn) * this.side + hand.z * Math.cos(wingTurn);
    return -(hand.y * way.y + toEye * way.z) / dashHaul;
  }

  protected pose(side: 1 | -1) {
    this.side = side;
    this.plate.turn(side);
    const { travel } = this.haul, { head, handles: { lean }, reach } = this, eased = travel * travel * (3 - 2 * travel);
    this.root.rotation.y = wingTurn * side;
    const y = stowed.y + way.y * travel, z = stowed.z + way.z * travel, tilt = flat + (standing - flat) * eased;
    const cos = Math.cos(tilt), sin = Math.sin(tilt);
    head.position.set(0, y - handleY * cos + handleZ * sin, z - handleY * sin - handleZ * cos);
    head.rotation.set(tilt + lean.y * 0.07, lean.x * 0.09, 0);
    this.handles.stow(1 - clamp((travel - 0.45) / 0.5, 0, 1), -gripsBehind);
    for (let i = 0; i < 2; i++) {
      const post = this.posts[i];
      post.position.set((i ? 1 : -1) * dashPost.x, dashPost.y, dashPost.z);
      reach.set(0, y + dashYoke.y * cos - dashYoke.z * sin - dashPost.y, z + dashYoke.y * sin + dashYoke.z * cos - dashPost.z);
      post.scale.y = reach.length();
      post.quaternion.copy(this.lean.setFromUnitVectors(vertical, reach.normalize()));
    }
  }
}
