import { type BufferGeometry, type Mesh, type MeshBasicMaterial, type Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { fireButton } from '../scene-assets/glide-parts.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { showTrigger } from './fire-trigger.ts';
import { lampOff, lampReady, lampWaiting } from './hand-tool.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import type { GlideState, LaunchFacts } from './scope-launch.ts';

// The stick, the FIRE button and the bombs left, which are the same on the glide bomb's console and in the bomb's cockpit
// ([ADR 85](../../docs/adr/85-gunner-stations.md)).

/** How far the stick leans at full deflection, in radians. */
const stickLean = 0.42;
const thumb = { flying: 0xff5134, resting: 0x7c2a1f } as const;
const face = { ready: 0xff5134, flying: 0xffab4a, resting: 0x5d241b } as const;
/** How long the button stays in once pressed, in seconds. */
const pressTime = 0.16;
const vertical = new Vector3(0, 1, 0);

type Lamp = Mesh<BufferGeometry, MeshBasicMaterial>;
/** What the hands are doing with the stick and the button. */
export interface GlideHands { stick: HandState; fire: boolean; finger: boolean }

/** Where a part's origin is in the frame of `seat`. */
export function seatPoint(seat: Object3D, part: Object3D, out: Vector3) {
  part.updateWorldMatrix(true, false);
  return seat.worldToLocal(out.setFromMatrixPosition(part.matrixWorld));
}

export class GlideSet {
  readonly grip: Mesh;
  readonly button: Object3D;
  private readonly stick: Object3D;
  private readonly triggers: Record<1 | -1, { finger: Object3D; pull: Mesh }>;
  private readonly fire: Object3D;
  private readonly detonate: Object3D;
  private readonly lamps: MeshBasicMaterial[];
  private readonly thumb: MeshBasicMaterial;
  private readonly face: MeshBasicMaterial;
  private readonly gripMaterial;
  private readonly rest: number;
  private lampState = -1;
  private pressed = 0;
  private readonly turn = new Quaternion();
  private readonly lean = new Quaternion();
  private readonly axis = new Vector3();

  /** Finds the parts in `root`. The lamps are `lamp` followed by 1 to 3. */
  constructor(root: Object3D, lamp: string) {
    const named = (name: string) => root.getObjectByName(name)!;
    const own = (name: string) => {
      const mesh = named(name) as Lamp;
      return mesh.material = mesh.material.clone();
    };
    this.stick = named('Glide stick');
    this.grip = named('Glide grip') as Mesh;
    this.gripMaterial = this.grip.material;
    this.button = named('Glide fire button');
    this.rest = this.button.position.z;
    this.fire = mergeByMaterial(named('Glide fire word'));
    this.detonate = mergeByMaterial(named('Glide detonate word'));
    this.detonate.visible = false;
    const finger = (name: string) => {
      const holder = named(name), pull = holder.getObjectByName('Glide trigger') as Mesh;
      holder.visible = false;
      return { finger: holder, pull };
    };
    this.triggers = { 1: finger('Glide trigger right'), [-1]: finger('Glide trigger left') };
    this.lamps = [1, 2, 3].map((i) => own(`${lamp} ${i}`));
    this.thumb = own('Glide thumb button');
    this.face = own('Glide fire face');
    mergeByMaterial(this.stick, (node) => node === this.grip || Boolean(node.userData.lamp || node.userData.moving));
  }

  /**
   * Leans the stick the way it is pushed. `heading` is how far the picture it steers is turned from the seat's front, and
   * `base` how the stick stands in the seat.
   */
  steer({ yaw, pitch }: AimCommand, heading: number, base: Quaternion) {
    const push = Math.hypot(yaw, pitch);
    if (!push) {
      this.stick.quaternion.identity();
      return;
    }
    this.axis.set(pitch / push, 0, -yaw / push).applyAxisAngle(vertical, heading);
    this.lean.setFromAxisAngle(this.axis, Math.min(1, push) * stickLean);
    this.stick.quaternion.copy(this.turn.copy(base).invert()).multiply(this.lean).multiply(base);
  }

  /** The button has just been pushed in. */
  press() { this.pressed = pressTime; }

  /** Shows the bombs left, what a press would do, and the hands. `side` is 1 for a stick in the right hand. */
  show(dt: number, side: 1 | -1, facts: LaunchFacts, state: GlideState, hands: GlideHands) {
    const { rounds, guiding, cooling } = facts;
    const lampState = rounds * 4 + Number(guiding) * 2 + Number(cooling);
    if (lampState !== this.lampState) {
      this.lampState = lampState;
      // Amber is the bomb in the air, or the next one while it cannot launch yet.
      const amber = guiding ? rounds : cooling ? rounds - 1 : -1;
      for (let i = 0; i < this.lamps.length; i++) {
        this.lamps[i].color.setHex(i === amber ? lampWaiting : i < rounds ? lampReady : lampOff);
      }
      this.thumb.color.setHex(guiding ? thumb.flying : thumb.resting);
      this.fire.visible = !guiding;
      this.detonate.visible = guiding;
    }
    this.face.color.setHex(guiding ? face.flying : state === 'ready' ? face.ready : face.resting);
    if (hands.fire) this.face.color.offsetHSL(0, 0, 0.10);
    this.pressed = Math.max(0, this.pressed - dt);
    this.button.position.z = this.rest - (this.pressed ? fireButton.travel : 0);
    this.grip.material = handMaterial(hands.stick, this.gripMaterial);
    for (const each of [1, -1] as const) this.triggers[each].finger.visible = each === side;
    showTrigger(this.triggers[side].pull, side, hands.finger, state === 'ready');
  }
}
