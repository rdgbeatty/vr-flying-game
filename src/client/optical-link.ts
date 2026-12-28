import { Quaternion, Vector3 } from '@iwsdk/core';

// The goggles on the glide bomb console ([ADR 85](../../docs/adr/85-gunner-stations.md)). A hand takes them from their cradle
// and brings them to its face, and the gunner looks out of the bomb. Its cockpit has their handle over the window: a pull
// on it takes them off again. Let go of anywhere else, they go back to the cradle by themselves.

/** How near the eyes the goggles go on, and how far they must have been from them first, in metres. */
export const putOn = 0.21;
const clearOfFace = 0.29;
/** How far a hand pulls the handle over the window to take them off. */
export const pullOff = 0.07;
/** How quickly loose goggles close on the cradle, per second. */
const homing = 9;

export class OpticalLink {
  /** On the gunner's face. */
  on = false;
  /** In a hand. */
  carried = false;
  /** The goggles in the seat's frame. */
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  private readonly held = new Vector3();
  private readonly takenAt = new Vector3();
  private readonly takenTurn = new Quaternion();
  private readonly takenPose = new Quaternion();
  private readonly turned = new Quaternion();
  private cleared = false;

  /** A hand at `hand`, turned `turn`, closes on the goggles, or on their handle in the bomb. */
  take(hand: Vector3, turn: Quaternion) {
    this.takenAt.copy(hand);
    if (this.on) return;
    this.carried = true;
    this.cleared = false;
    this.takenTurn.copy(turn).invert();
    this.takenPose.copy(this.rotation);
    this.held.copy(this.position).sub(hand);
  }

  /**
   * Moves the goggles with the hand that has them, and says when they have just gone on or come off. `live` says there is a
   * picture to look at. Without one they stay in the hand, and the answer is `dark` once.
   */
  carry(hand: Vector3, turn: Quaternion, eye: Vector3, live: boolean): 'on' | 'off' | 'dark' | undefined {
    if (this.on) {
      if (hand.distanceTo(this.takenAt) < pullOff) return undefined;
      this.on = false;
      this.position.copy(hand);
      this.take(hand, turn);
      return 'off';
    }
    this.turned.copy(turn).multiply(this.takenTurn);
    this.rotation.copy(this.turned).multiply(this.takenPose);
    this.position.copy(this.held).applyQuaternion(this.turned).add(hand);
    const near = Math.min(this.position.distanceTo(eye), hand.distanceTo(eye));
    if (near > clearOfFace) this.cleared = true;
    if (near > putOn || !this.cleared) return undefined;
    this.cleared = false;
    if (!live) return 'dark';
    this.on = true;
    this.carried = false;
    return 'on';
  }

  /** Goggles no hand has go home to the cradle at `position`, `rotation`. */
  settle(dt: number, position: Vector3, rotation: Quaternion) {
    if (this.carried) return;
    const close = this.on ? 1 : 1 - Math.exp(-homing * dt);
    this.position.lerp(position, close);
    this.rotation.slerp(rotation, close);
    if (this.position.distanceToSquared(position) > 1e-6) return;
    this.position.copy(position);
    this.rotation.copy(rotation);
  }

  release() { this.carried = false; }

  /** Puts them in the cradle at once. */
  reset(position?: Vector3, rotation?: Quaternion) {
    this.on = this.carried = this.cleared = false;
    if (position) this.position.copy(position);
    if (rotation) this.rotation.copy(rotation);
  }
}
