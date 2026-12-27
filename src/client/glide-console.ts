import { type BufferGeometry, type Mesh, type MeshBasicMaterial, type Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { place } from '../scene-assets/control-panel.scene-asset.ts';
import { armLean, armLength, glideScreenSize, glideSpread } from '../scene-assets/glide-console.scene-asset.ts';
import type { AimCommand } from '../shared/protocol.ts';
import type { GlidePlacement } from './cockpit-layout.ts';
import { showTrigger } from './fire-trigger.ts';
import { gestureTargets } from './gesture-targets.ts';
import { lampOff, lampReady, lampWaiting } from './hand-tool.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { Haul, type GlideControls } from './haul.ts';
import { Lettering, outlinedSign } from './lettering.ts';
import { glideState, type GlideState, type LaunchFacts } from './scope-launch.ts';

// The Bulwark nose gunner's glide bomb console ([ADR 85](../../docs/adr/85-gunner-stations.md)). Its lever arms the bomb and
// quiets the guns, the trigger on its stick launches at the lock, and the stick then flies the bomb. RIDE and SCREEN say
// whether a hand on the stick rides the bomb or watches it from the seat.

/** How far a hand throws the ARM lever, in metres. */
export const armThrow = 2 * armLength * Math.sin(armLean);
/** How far the stick leans at full deflection, and the switch to either side, in radians. */
const stickLean = 0.42, switchLean = 0.5;
/** Where a hand presses the switch, above its pivot. */
const switchHeight = 0.045;

const size = 512;
const plain = '#d3fff8', good = '#7dff8a', caution = '#ffb35c', stopped = '#ff9a80', edge = '#07151e';
const words: Record<GlideState, readonly [text: string, color: string]> = {
  ready: ['LOCKED', good],
  flying: ['FLYING', plain],
  safe: ['SAFE', plain],
  'no-pilot': ['NO PILOT', caution],
  empty: ['EMPTY', stopped],
  cooling: ['WAIT', caution],
  searching: ['ARMED', plain],
};
const signs = { chosen: 0x7dff8a, other: 0x7f9aa8, armed: 0xff5134, unlit: 0x73706a } as const;
const button = { flying: 0xff5134, resting: 0x7c2a1f } as const;

type Lamp = Mesh<BufferGeometry, MeshBasicMaterial>;

/** The console built one way round. */
interface Assembly {
  readonly root: Object3D;
  readonly face: Object3D;
  readonly shelf: Object3D;
  readonly stick: Object3D;
  readonly grip: Mesh;
  readonly trigger: Mesh;
  readonly triggerSide: 1 | -1;
  readonly lever: Object3D;
  readonly bar: Mesh;
  readonly flip: Object3D;
  readonly knob: Mesh;
}

export class GlideConsole implements GlideControls {
  readonly haul = new Haul(armThrow);
  readonly handle = new Vector3();
  readonly grip = new Vector3();
  readonly rideSwitch = new Vector3();
  ready = false;
  private readonly model: Object3D;
  private readonly picture: Object3D;
  private readonly built = new Map<1 | -1, Assembly>();
  private parts?: Assembly;
  private readonly lamps;
  private readonly rideSign;
  private readonly screenSign;
  private readonly safeSign;
  private readonly armSign;
  private readonly button;
  private readonly gripMaterial;
  private readonly barMaterial;
  private readonly knobMaterial;
  private readonly words = new Lettering(size, glideScreenSize, 24, outlinedSign());
  private lampState = -1;
  private shownState?: GlideState;
  private shownRefusal = '';
  /** What a trigger pull that launched nothing was told, and for how much longer, in seconds. */
  private refusal = '';
  private refused = 0;
  /** The lever has yet to take up the weapon the room says is chosen. */
  private fresh = true;
  /** The way the lever goes as it arms, in the seat's frame. */
  private readonly way = new Vector3();
  private readonly turn = new Quaternion();
  private readonly turnBack = new Quaternion();
  private readonly lean = new Quaternion();
  private readonly axis = new Vector3();

  /** `picture` is the face that shows the view from the bomb. */
  constructor(model: Object3D, picture: Object3D) {
    this.model = model;
    this.picture = picture;
    const material = (name: string) => {
      const mesh = model.getObjectByName(name) as Lamp;
      return mesh.material = mesh.material.clone();
    };
    this.lamps = [1, 2, 3].map((i) => material(`Glide lamp ${i}`));
    this.rideSign = material('Glide ride sign');
    this.screenSign = material('Glide screen sign');
    this.safeSign = material('Glide safe sign');
    this.armSign = material('Glide arm sign');
    this.button = material('Glide button');
    this.gripMaterial = (model.getObjectByName('Glide grip') as Mesh).material;
    this.barMaterial = (model.getObjectByName('Glide arm handle') as Mesh).material;
    this.knobMaterial = (model.getObjectByName('Glide ride knob') as Mesh).material;
    const { mesh } = this.words;
    mesh.name = 'Glide console readout';
    mesh.position.z = 0.003;
    this.draw('safe', '');
  }

  /** Puts the parts in the seat for one side, and joins those that never move into one mesh for each material. */
  private build(at: GlidePlacement): Assembly {
    const root = this.model.clone();
    const named = (name: string) => root.getObjectByName(name)!;
    place(named('Glide screen unit'), at.screen);
    const shelf = named('Glide shelf');
    shelf.position.set(...at.shelf);
    shelf.rotation.set(at.pitch, at.yaw, 0, 'YXZ');
    named('Glide ride switch').position.x = glideSpread.ride * at.side;
    named('Glide arm').position.x = glideSpread.arm * at.side;
    named('Glide post').position.set(at.shelf[0] * 1.02, at.shelf[1] - 0.022, at.shelf[2]);
    const [finger, spare] = at.side > 0 ? ['Glide trigger right', 'Glide trigger left'] : ['Glide trigger left', 'Glide trigger right'];
    named(spare).removeFromParent();
    const stick = named('Glide stick'), lever = named('Glide arm lever'), flip = named('Glide ride lever');
    const grip = named('Glide grip') as Mesh, bar = named('Glide arm handle') as Mesh, knob = named('Glide ride knob') as Mesh;
    const trigger = named(finger).getObjectByName('Glide trigger') as Mesh;
    const lit = (node: Object3D) => Boolean(node.userData.lamp);
    mergeByMaterial(stick, (node) => node === grip || node === trigger || lit(node));
    mergeByMaterial(lever, (node) => node === bar);
    mergeByMaterial(flip, (node) => node === knob);
    mergeByMaterial(root, (node) => lit(node) || Boolean(node.userData.moving));
    if (import.meta.env?.DEV) gestureTargets(root, (add) => {
      add('grip/arm-lever', this.handle);
      add('grip/glide-stick', this.grip);
      add('trigger/ride-view', this.rideSwitch);
    });
    return { root, face: named('Glide screen'), shelf, stick, grip, trigger, triggerSide: at.side, lever, bar, flip, knob };
  }

  along(hand: Vector3) { return -hand.dot(this.way); }

  /** Hides the console: a seat without one, or a view from outside the cabin. */
  hide() {
    this.ready = false;
    if (this.parts) this.parts.root.visible = false;
  }

  /** A new seat or aircraft: the lever goes where the room's chosen weapon says. */
  leave() {
    this.hide();
    this.fresh = true;
    this.refused = 0;
  }

  /** A trigger was pulled and nothing will launch: the screen says why, brighter for a moment. */
  refuse(guns = false) {
    this.refusal = guns ? 'GUNS OFF' : 'NO LOCK';
    this.refused = 0.9;
  }

  /**
   * Moves the lever and leans the stick with `steering`, in the seat's frame `cockpit`, and says when the lever has just
   * locked at ARM or gone back to SAFE. `chosen` says the room has the glide bomb selected.
   */
  move(dt: number, cockpit: Object3D, at: GlidePlacement, chosen: boolean, steering: AimCommand, riding: boolean) {
    let parts = this.built.get(at.side);
    if (!parts) this.built.set(at.side, parts = this.build(at));
    if (parts !== this.parts) {
      this.parts?.root.removeFromParent();
      this.parts = parts;
      parts.face.add(this.picture, this.words.mesh);
      cockpit.add(parts.root);
      parts.shelf.updateMatrix();
      this.turn.copy(parts.shelf.quaternion);
      this.turnBack.copy(this.turn).invert();
      this.way.set(0, 0, 1).applyQuaternion(this.turn);
      this.rideSwitch.set(glideSpread.ride * at.side, switchHeight, 0).applyMatrix4(parts.shelf.matrix);
    }
    parts.root.visible = true;
    if (this.fresh) {
      this.haul.reset(chosen);
      this.fresh = false;
    }
    const change = this.haul.update(dt);
    parts.lever.rotation.x = armLean * (2 * this.haul.travel - 1);
    parts.flip.rotation.x += ((riding ? -switchLean : switchLean) - parts.flip.rotation.x) * (1 - Math.exp(-22 * dt));
    // The stick leans the way it is pushed in the seat, though the shelf it stands on is turned toward the gunner.
    const { yaw, pitch } = steering, push = Math.hypot(yaw, pitch);
    if (push) this.lean.setFromAxisAngle(this.axis.set(pitch / push, 0, -yaw / push), Math.min(1, push) * stickLean);
    else this.lean.identity();
    parts.stick.quaternion.copy(this.turnBack).multiply(this.lean).multiply(this.turn);
    cockpit.updateWorldMatrix(true, false);
    this.seatPoint(cockpit, parts.bar, this.handle);
    this.seatPoint(cockpit, parts.grip, this.grip);
    this.rideSign.color.setHex(riding ? signs.chosen : signs.other);
    this.screenSign.color.setHex(riding ? signs.other : signs.chosen);
    this.safeSign.color.setHex(this.haul.travel < 0.5 ? signs.chosen : signs.unlit);
    this.armSign.color.setHex(this.haul.open ? signs.armed : signs.unlit);
    return change;
  }

  /** Lights the lever, stick and switch for hands near them or on them, and moves the trigger with the finger on it. */
  showHands(lever: HandState, stick: HandState, atSwitch: boolean, finger: boolean) {
    const { parts } = this;
    if (!parts) return;
    parts.bar.material = handMaterial(lever, this.barMaterial);
    parts.grip.material = handMaterial(stick, this.gripMaterial);
    parts.knob.material = handMaterial(atSwitch ? 'near' : 'idle', this.knobMaterial);
    showTrigger(parts.trigger, parts.triggerSide, finger, this.ready);
  }

  /** Shows the bombs left, the one flying, and what a pull of the trigger would do. `locked` is the room's lock. */
  show(dt: number, facts: LaunchFacts, locked: boolean) {
    const { rounds, guiding, cooling } = facts;
    const lampState = rounds * 4 + Number(guiding) * 2 + Number(cooling);
    if (lampState !== this.lampState) {
      this.lampState = lampState;
      // A launch or a fresh bomb answers the last pull.
      this.refused = 0;
      // Amber is the bomb in the air, or the next one while it cannot launch yet.
      const amber = guiding ? rounds : cooling ? rounds - 1 : -1;
      for (let i = 0; i < this.lamps.length; i++) {
        this.lamps[i].color.setHex(i === amber ? lampWaiting : i < rounds ? lampReady : lampOff);
      }
      this.button.color.setHex(guiding ? button.flying : button.resting);
    }
    this.refused = Math.max(0, this.refused - dt);
    const state = glideState(facts, this.haul.open, locked);
    this.ready = state === 'ready';
    this.draw(state, this.refused > 0 ? this.refusal : '');
  }

  /** Writes the state across the top of the screen, redrawn only when it changes. */
  private draw(state: GlideState, refusal: string) {
    if (state === this.shownState && refusal === this.shownRefusal) return;
    this.shownState = state;
    this.shownRefusal = refusal;
    const [text, color] = words[state];
    // The state already says what stopped the launch, unless it was the lock or the guns.
    const answer = refusal === 'GUNS OFF' || refusal && state === 'searching' ? refusal : text;
    this.words.clear(size);
    this.words.line(answer, size / 2, 62, size - 60, refusal ? 72 : 52, 36, refusal ? '#ffffff' : color, edge);
    this.words.show();
  }

  private seatPoint(cockpit: Object3D, part: Object3D, out: Vector3) {
    part.updateWorldMatrix(true, false);
    cockpit.worldToLocal(out.setFromMatrixPosition(part.matrixWorld));
  }
}
