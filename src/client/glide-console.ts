import { type BufferGeometry, type Mesh, type MeshBasicMaterial, type Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { place } from '../scene-assets/control-panel.scene-asset.ts';
import { glideApron, glideLink, glideScreenSize, keyTurn } from '../scene-assets/glide-console.scene-asset.ts';
import type { AimCommand } from '../shared/protocol.ts';
import type { BombCockpit } from './bomb-cockpit.ts';
import type { GlidePlacement } from './cockpit-layout.ts';
import { gestureTargets } from './gesture-targets.ts';
import { GlideSet, seatPoint, type GlideHands } from './glide-set.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { Haul, type GlideControls } from './haul.ts';
import { Lettering, outlinedSign } from './lettering.ts';
import { OpticalLink } from './optical-link.ts';
import { glideState, type GlideState, type LaunchFacts } from './scope-launch.ts';

// The Bulwark nose gunner's glide bomb console ([ADR 85](../../docs/adr/85-gunner-stations.md)). Its key arms the bomb and
// lights the screen. FIRE, or the trigger on its stick, launches along the guns' line, and the stick then flies the bomb.
// With the optical link's goggles on, the same controls are in the bomb's cockpit instead.

/** How far a hand turns the key, in radians. It is less than the key itself turns. */
export const keyTwist = 1.05;

const size = 512;
const good = '#7dff8a', caution = '#ffb35c', stopped = '#ff9a80', edge = '#07151e';
const words: Record<GlideState, readonly [text: string, color: string]> = {
  ready: ['READY', good],
  flying: ['', good],
  off: ['', good],
  'no-pilot': ['NO PILOT', caution],
  empty: ['EMPTY', stopped],
  cooling: ['WAIT', caution],
};
const signs = { chosen: 0x7dff8a, armed: 0xff5134, unlit: 0x73706a, link: 0x7fe3ee } as const;
const lens = { live: 0x9df3f6, dark: 0x20302f } as const;

type Lamp = Mesh<BufferGeometry, MeshBasicMaterial>;

/** The hands on the console's parts, or on the same parts of the bomb's cockpit. */
export interface ConsoleHands extends GlideHands { key: HandState; link: HandState }

/** The console built one way round. */
interface Assembly {
  readonly root: Object3D;
  readonly face: Object3D;
  readonly shelf: Object3D;
  readonly set: GlideSet;
  readonly key: Object3D;
  readonly bow: Mesh;
  readonly goggles: Object3D;
  readonly grips: readonly Mesh[];
}

export class GlideConsole implements GlideControls {
  readonly haul = new Haul(keyTwist);
  readonly link = new OpticalLink();
  readonly handle = new Vector3();
  readonly grip = new Vector3();
  readonly fire = new Vector3();
  readonly linkHandle = new Vector3();
  heading = 0;
  live = false;
  ready = false;
  private readonly model: Object3D;
  private readonly picture: Object3D;
  private readonly bomb: BombCockpit;
  private readonly built = new Map<1 | -1, Assembly>();
  private parts?: Assembly;
  private readonly signs;
  private readonly lenses;
  private readonly bowMaterial;
  private readonly gripMaterial;
  private readonly words = new Lettering(size, glideScreenSize, 24, outlinedSign());
  private shownState?: GlideState;
  private shownRefusal = false;
  /** How long the console still answers a trigger pull that launched nothing, in seconds. */
  private refused = 0;
  private readonly turn = new Quaternion();
  private readonly cradle = new Vector3();
  private readonly cradleTurn = new Quaternion();

  /** `picture` is the face that shows the view from the bomb, and `bomb` the cockpit its goggles show. */
  constructor(model: Object3D, picture: Object3D, bomb: BombCockpit) {
    this.model = model;
    this.picture = picture;
    this.bomb = bomb;
    const lit = (name: string) => {
      const mesh = model.getObjectByName(name) as Lamp;
      return mesh.material = mesh.material.clone();
    };
    lit('Glide title').color.setHex(0xd9963c);
    this.signs = { off: lit('Glide off sign'), arm: lit('Glide arm sign'), link: lit('Glide link sign') };
    this.lenses = [lit('Glide left lens'), lit('Glide right lens')];
    this.bowMaterial = (model.getObjectByName('Glide key bow') as Mesh).material;
    this.gripMaterial = (model.getObjectByName('Glide goggles left grip') as Mesh).material;
    const { mesh } = this.words;
    mesh.name = 'Glide console readout';
    mesh.position.z = 0.003;
    this.draw('off', false);
  }

  /** Puts the parts in the seat for one side, and joins those that never move into one mesh for each material. */
  private build(at: GlidePlacement): Assembly {
    const root = this.model.clone();
    const named = (name: string) => root.getObjectByName(name)!;
    place(named('Glide screen unit'), at.screen);
    const shelf = named('Glide shelf');
    shelf.position.set(...at.shelf);
    shelf.rotation.set(at.pitch, at.yaw, 0, 'YXZ');
    named('Glide key switch').position.x = -glideApron.key * at.side;
    named('Glide fire').position.x = glideApron.fire * at.side;
    named('Glide post').position.set(at.shelf[0], at.shelf[1] - 0.022, at.shelf[2]);
    const set = new GlideSet(root, 'Glide lamp');
    const key = named('Glide key'), bow = named('Glide key bow') as Mesh, goggles = named('Glide goggles');
    const grips = ['left', 'right'].map((side) => named(`Glide goggles ${side} grip`) as Mesh);
    const lit = (node: Object3D) => Boolean(node.userData.lamp);
    mergeByMaterial(key, (node) => node === bow);
    mergeByMaterial(goggles, (node) => lit(node) || grips.includes(node as Mesh));
    mergeByMaterial(root, (node) => lit(node) || Boolean(node.userData.moving));
    if (import.meta.env?.DEV) gestureTargets(root, (add) => {
      add('grip/arm-key', this.handle);
      add('grip/glide-stick', this.grip);
      add('trigger/glide-fire', this.fire);
      add('grip/optical-link', this.linkHandle);
    });
    return { root, face: named('Glide screen'), shelf, set, key, bow, goggles, grips };
  }

  get linked() { return this.link.on; }

  along(_hand: Vector3, twist: number) { return -twist; }

  /** Hides the console: a seat without one, or a view from outside the cabin. */
  hide() {
    this.ready = this.live = false;
    if (this.parts) this.parts.root.visible = false;
  }

  /** A new seat or aircraft: the key is at OFF and the goggles are in their cradle. */
  leave() {
    this.hide();
    this.haul.reset();
    this.link.reset(this.cradle, this.cradleTurn);
    this.refused = 0;
  }

  /** A hand tried to launch and nothing will: the console says why, brighter for a moment. */
  refuse() { this.refused = 0.9; }

  /** Pushes the button in. */
  press() {
    if (this.link.on) this.bomb.press();
    else this.parts?.set.press();
  }

  /**
   * Moves the key and the goggles and leans the stick with `steering`, in the seat's frame `cockpit`, and says when the key
   * has just reached ARM or OFF.
   */
  move(dt: number, cockpit: Object3D, at: GlidePlacement, steering: AimCommand) {
    let parts = this.built.get(at.side);
    if (!parts) this.built.set(at.side, parts = this.build(at));
    const { link } = this;
    if (parts !== this.parts) {
      this.parts?.root.removeFromParent();
      this.parts = parts;
      parts.face.add(this.picture, this.words.mesh);
      cockpit.add(parts.root);
      this.turn.copy(parts.shelf.quaternion);
      this.heading = at.yaw;
      const screen = parts.root.getObjectByName('Glide screen unit')!;
      screen.updateMatrix();
      this.cradle.set(0, glideLink.goggles, glideLink.forward).applyMatrix4(screen.matrix);
      this.cradleTurn.copy(screen.quaternion);
      link.reset(this.cradle, this.cradleTurn);
    }
    parts.root.visible = true;
    const change = this.haul.update(dt);
    parts.key.rotation.z = -keyTurn * this.haul.travel;
    parts.set.steer(steering, this.heading, this.turn);
    link.settle(dt, this.cradle, this.cradleTurn);
    parts.goggles.visible = !link.on;
    parts.goggles.position.copy(link.position);
    parts.goggles.quaternion.copy(link.rotation);
    cockpit.updateWorldMatrix(true, false);
    seatPoint(cockpit, parts.bow, this.handle);
    if (!link.on) {
      seatPoint(cockpit, parts.set.grip, this.grip);
      seatPoint(cockpit, parts.set.button, this.fire);
      this.linkHandle.copy(link.position);
    }
    return change;
  }

  /** Shows the bombs left, the one flying, what a launch would do now, and the hands on the parts. */
  show(dt: number, side: 1 | -1, facts: LaunchFacts, steering: AimCommand, hands: ConsoleHands) {
    const { parts, link, haul, bomb } = this;
    if (!parts) return;
    this.refused = Math.max(0, this.refused - dt);
    const state = glideState(facts, haul.open), refused = this.refused > 0;
    this.ready = state === 'ready';
    const live = this.live = facts.guiding || haul.open && facts.rounds > 0;
    parts.bow.material = handMaterial(hands.key, this.bowMaterial);
    for (const grip of parts.grips) grip.material = handMaterial(hands.link, this.gripMaterial);
    parts.set.show(dt, side, facts, state, hands);
    for (const glass of this.lenses) glass.color.setHex(live ? lens.live : lens.dark);
    this.signs.off.color.setHex(haul.travel < 0.5 ? signs.chosen : signs.unlit);
    // With the key at OFF, a launch lights the word it wants.
    this.signs.arm.color.setHex(haul.open || refused && state === 'off' ? signs.armed : signs.unlit);
    this.signs.link.color.setHex(live ? signs.link : signs.unlit);
    this.draw(state, refused);
    // Its cockpit is in view with the goggles on, for a moment after they come off, and on desktop while a bomb flies.
    if (link.on || bomb.root.visible) bomb.update(dt, side, steering, facts, state, hands, hands.link);
    if (link.on) {
      this.grip.copy(bomb.grip);
      this.fire.copy(bomb.fire);
      this.linkHandle.copy(bomb.handle);
    }
  }

  /** Writes the state across the top of the screen, redrawn only when it changes. */
  private draw(state: GlideState, refused: boolean) {
    if (state === this.shownState && refused === this.shownRefusal) return;
    this.shownState = state;
    this.shownRefusal = refused;
    const [text, color] = words[state], bright = refused && state !== 'ready';
    this.words.clear(size);
    if (text) this.words.line(text, size / 2, 62, size - 60, bright ? 72 : 52, 36, bright ? '#ffffff' : color, edge);
    this.words.show();
  }
}
