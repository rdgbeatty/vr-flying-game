import { type Object3D, Quaternion, Vector3, type World } from '@iwsdk/core';
import { trims } from '../look/trims.ts';
import { face } from '../scene-assets/fittings.ts';
import { eyeFoot, eyeHandle, eyeHinge, eyeScreen, eyeSwing } from '../scene-assets/gunship-eye.scene-asset.ts';
import { radians } from '../shared/flight-math.ts';
import type { ScopePlacement } from './cockpit-layout.ts';
import { LaserScope } from './laser-scope.ts';
import { ScopeAim } from './scope-aim.ts';

// The Portside gunner's laser scope, the gunship's eye ([ADR 85](../../docs/adr/85-gunner-stations.md)). It lies face down in its
// box beside the forward leg. The hand hauls its yellow handle up and round, like the lid of a case, and the screen stands
// facing the gunner while the camera ball swings down outside the window. The beam leaves the ball.

const shut = Math.PI / 2, standing = -0.02;
/** Where the handle is in the box's frame, shut and up, as height and distance toward the gunner. */
const from = { y: eyeHinge.away, z: eyeHinge.z + eyeHandle };
const to = { y: eyeHinge.up + eyeHandle * Math.cos(standing), z: eyeHinge.z + eyeHandle * Math.sin(standing) };
const way = { y: to.y - from.y, z: to.z - from.z };
/** How far the hand hauls it, in metres. */
export const eyeHaul = Math.hypot(way.y, way.z);
/** The grips lie against the screen in the box, and come out beside it once it is clear. */
const gripsIn = 1.9;
/** The arm of the camera ball, swung up over the window. */
const swungUp = 1.5;
/**
 * The ball hangs outside the left of the aircraft. It sees everything on that side of a plane through it that leans a
 * little under the belly, in the aircraft's frame.
 */
const lean = radians(25);
const outboard = [-Math.cos(lean), -Math.sin(lean), 0] as const;
const forward = new Vector3(0, 0, -1);
const mix = (a: number, b: number, share: number) => a + (b - a) * share;

export class GunshipEye extends LaserScope {
  override readonly besideDot = true;
  private readonly foot: Object3D;
  private readonly lid: Object3D;
  private readonly posts: readonly [Object3D, Object3D];
  private readonly swing: Object3D;
  private readonly arm: Object3D;
  private readonly ball: Object3D;
  private readonly turn = new Quaternion();
  private side: 1 | -1 = 1;

  constructor(world: World, model: Object3D) {
    const { width, height, power } = eyeScreen;
    super(world, model, trims.fortress, eyeHaul, {
      geometry: face(width, height, power), pixels: [640, 424], aspect: width / height, power, share: 0.75, radius: 0.20,
    }, new ScopeAim(outboard, 0));
    const named = (name: string) => model.getObjectByName(name)!;
    this.foot = named('Eye foot');
    this.lid = named('Eye lid');
    this.posts = [named('Eye left post'), named('Eye right post')];
    this.posts.forEach((post, i) => post.position.set((i ? 1 : -1) * 0.110, 0, eyeHinge.z - 0.004));
    this.swing = named('Eye swing');
    this.arm = named('Eye arm');
    this.ball = named('Eye ball');
  }

  override get heading() { return eyeFoot.turn * this.side; }

  along(hand: Vector3) {
    const [x, y, z] = eyeFoot.position, { heading, side } = this;
    const toGunner = (hand.x - x * side) * Math.sin(heading) + (hand.z - z) * Math.cos(heading);
    return -((hand.y - y) * way.y + toGunner * way.z) / eyeHaul;
  }

  protected pose(side: 1 | -1) {
    this.side = side;
    const { travel } = this.haul, eased = travel * travel * (3 - 2 * travel);
    const { foot, lid, swing } = this, [x, y, z] = eyeFoot.position, [outX, outY, outZ] = eyeSwing.position;
    foot.position.set(x * side, y, z);
    foot.rotation.y = eyeFoot.turn * side;
    const hinge = mix(eyeHinge.away, eyeHinge.up, travel);
    lid.position.set(0, hinge, eyeHinge.z);
    lid.rotation.x = mix(shut, standing, travel);
    for (const post of this.posts) post.scale.y = hinge;
    const inside = (1 - Math.min(1, Math.max(0, (travel - 0.5) / 0.5))) * gripsIn;
    this.arms.left.rotation.y = inside;
    this.arms.right.rotation.y = -inside;
    swing.position.set(outX * side, outY, outZ);
    swing.rotation.y = eyeSwing.turn * side;
    this.arm.rotation.x = mix(swungUp, 0, eased);
    if (!this.haul.open) this.ball.quaternion.identity();
  }

  protected override findLens(out: Vector3, _place: ScopePlacement) {
    this.ball.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(this.ball.matrixWorld);
  }

  protected showAim(direction: Vector3) {
    this.ball.quaternion.setFromUnitVectors(forward, this.start.copy(direction).applyQuaternion(this.arm.getWorldQuaternion(this.turn).invert()));
  }
}
