import { Color, type InstancedMesh, type Mesh, type MeshBasicMaterial, type Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { fireRise } from '../scene-assets/fittings.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { showTrigger } from './fire-trigger.ts';
import { handMaterial, type HandState } from './hand-state.ts';

// The working parts that the gunner's fittings and the bomb's own cockpit share
// ([ADR 85](../../docs/adr/85-gunner-stations.md)).

/** The colours of a round's lamp: gone, ready, and one that flies or cannot go yet. */
export const lampOff = 0x2b2e27, lampReady = 0x7dff8a, lampWaiting = 0xffb35c;

/** Where a part's origin is in the frame of `seat`. */
export function seatPoint(seat: Object3D, part: Object3D, out: Vector3) {
  part.updateWorldMatrix(true, false);
  return seat.worldToLocal(out.setFromMatrixPosition(part.matrixWorld));
}

const shade = new Color();
/** Lights a row of lamps: one for each round left, and amber for the one that flies or cannot go yet. */
export class RoundLamps {
  private readonly rows: readonly InstancedMesh[];
  private state = -1;

  constructor(...rows: Object3D[]) { this.rows = rows as InstancedMesh[]; }

  /** `amber` is the lamp that waits, or -1. */
  show(rounds: number, amber: number) {
    const state = rounds * 8 + amber + 1;
    if (state === this.state) return;
    this.state = state;
    for (const row of this.rows) {
      for (let i = 0; i < row.count; i++) row.setColorAt(i, shade.setHex(i === amber ? lampWaiting : i < rounds ? lampReady : lampOff));
      row.instanceColor!.needsUpdate = true;
    }
  }
}

/** How long a button stays in once pressed, in seconds. */
const pressTime = 0.16;
const spentCap = new PaintMaterial({ color: 0x5b231a, gloss: 0.4, shadowed: true });
const words = { ready: 0xffffff, near: 0xffe0c0, resting: 0x6b5a55, 'resting-near': 0xa08a80 } as const;
export type FireState = 'ready' | 'resting' | 'away';

/** The big red button. It stands out and lights while a press would launch, and reads AWAY once it has. */
export class FireButton {
  /** What a finger presses. */
  readonly face: Object3D;
  private readonly cap: Mesh;
  private readonly live;
  private readonly signs: { readonly fire: Mesh; readonly away: Mesh };
  private rise: number = fireRise.resting;
  private pressed = 0;

  constructor(root: Object3D) {
    const named = (name: string) => root.getObjectByName(name) as Mesh;
    this.face = named('Fire button');
    this.cap = named('Fire cap');
    this.live = this.cap.material;
    this.signs = { fire: named('Fire word'), away: named('Away word') };
    for (const sign of [this.signs.fire, this.signs.away]) sign.material = (sign.material as MeshBasicMaterial).clone();
  }

  press() { this.pressed = pressTime; }

  show(dt: number, state: FireState, near: boolean) {
    const ready = state === 'ready';
    this.pressed = Math.max(0, this.pressed - dt);
    this.rise += ((ready ? fireRise.ready : fireRise.resting) - this.rise) * (1 - Math.exp(-16 * dt));
    this.face.position.z = 0.004 + (this.pressed ? Math.min(this.rise, 0) : this.rise);
    this.cap.material = near ? handMaterial('near', this.live) : ready ? this.live : spentCap;
    const { fire, away } = this.signs, sign = state === 'away' ? away : fire;
    fire.visible = sign === fire;
    away.visible = sign === away;
    (sign.material as MeshBasicMaterial).color.setHex(words[ready ? near ? 'near' : 'ready' : near ? 'resting-near' : 'resting']);
  }
}

/** How far the stick leans at full deflection, in radians. */
const stickLean = 0.42;

/** The bomb's stick. */
export class BombStick {
  /** Where a hand holds it. */
  readonly hold: Object3D;
  private readonly stick: Object3D;
  private readonly skin: Mesh;
  private readonly resting;
  private readonly triggers: Record<1 | -1, { readonly finger: Object3D; readonly pull: Mesh }>;
  private readonly turn = new Quaternion();
  private readonly lean = new Quaternion();
  private readonly axis = new Vector3();

  constructor(root: Object3D) {
    const named = (name: string) => root.getObjectByName(name)!;
    this.stick = named('Glide stick');
    this.hold = named('Glide hold');
    this.skin = named('Glide grip') as Mesh;
    this.resting = this.skin.material;
    const finger = (name: string) => {
      const holder = named(name);
      holder.visible = false;
      return { finger: holder, pull: holder.getObjectByName('Glide trigger') as Mesh };
    };
    this.triggers = { 1: finger('Glide trigger right'), [-1]: finger('Glide trigger left') };
  }

  /**
   * Leans the stick the way it is pushed. `base` is how its foot stands in the frame of the picture it steers, whose way
   * ahead is -Z.
   */
  steer({ yaw, pitch }: AimCommand, base: Quaternion) {
    const push = Math.hypot(yaw, pitch);
    if (!push) {
      this.stick.quaternion.identity();
      return;
    }
    this.axis.set(pitch / push, 0, -yaw / push);
    this.lean.setFromAxisAngle(this.axis, Math.min(1, push) * stickLean);
    this.stick.quaternion.copy(this.turn.copy(base).invert()).multiply(this.lean).multiply(base);
  }

  /** `side` is 1 for a stick in the right hand. */
  show(side: 1 | -1, hand: HandState, pulled: boolean, ready: boolean) {
    this.skin.material = handMaterial(hand, this.resting);
    for (const each of [1, -1] as const) this.triggers[each].finger.visible = each === side;
    showTrigger(this.triggers[side].pull, side, pulled, ready);
  }
}
