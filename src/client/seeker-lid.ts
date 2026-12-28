import { type BufferGeometry, type Mesh, type MeshBasicMaterial, type Object3D, Vector3 } from '@iwsdk/core';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { lidHinge, lidScreen } from '../scene-assets/seeker-lid.scene-asset.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { gestureTargets } from './gesture-targets.ts';
import { lampOff, lampReady, lampWaiting } from './hand-tool.ts';
import { Haul, type Fitting } from './haul.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { Lettering } from './lettering.ts';
import type { LaunchFacts } from './scope-launch.ts';
import { LockProgress, seekerState, type SeekerState } from './seeker-lock.ts';

// The Bulwark nose gunner's Seeker ([ADR 85](../../docs/adr/85-gunner-stations.md)), in a lid on the turret's yoke. While
// the lid is up the Seeker looks along the guns, and the yoke's trigger launches it instead of firing them.

/** How far a hand lifts the handle, in metres, and how far the lid turns: its screen then faces the gunner's eye. */
export const lidLift = 0.20;
const opened = 2.03;
/** The way the handle goes: up and away from the gunner. */
const upward = 0.75, away = 0.66;

const size = 512, high = Math.round(size * lidScreen[1] / lidScreen[0]);
const barLeft = 190, barTop = 224, barWide = 300, barHigh = 66, steps = 24;
const ground = '#14191a', trough = '#2b2e27', good = '#7dff8a', caution = '#ffb35c', stopped = '#ff9a80', dark = '#0c140d';

/** What each state writes across the bar, and its colour. */
const words: Record<SeekerState, readonly [text: string, color: string]> = {
  ready: ['LOCKED', dark],
  tracking: ['', caution],
  far: ['TOO FAR', caution],
  searching: ['', caution],
  'no-pilot': ['NO PILOT', caution],
  empty: ['EMPTY', stopped],
  cooling: ['WAIT', caution],
};

const noLock = ['NO LOCK', caution] as const;

type Lamp = Mesh<BufferGeometry, MeshBasicMaterial>;

export class SeekerLid implements Fitting {
  readonly haul = new Haul(lidLift);
  readonly handle = new Vector3();
  ready = false;
  private readonly root: Object3D;
  private readonly lid: Object3D;
  private readonly screen: Object3D;
  private readonly bar: Mesh;
  private readonly barMaterial;
  /** Each missile's lamp on the screen, and on the lid's back for while it is shut. */
  private readonly lamps: readonly { readonly open: Lamp; readonly shut: Lamp }[];
  private lampState = -1;
  private readonly sign = new Lettering(size, lidScreen[0], 40);
  private readonly progress = new LockProgress();
  private shownState?: SeekerState;
  private shownFill = 0;
  private shownRefused = false;
  /** How long the screen still answers a trigger pull that launched nothing, in seconds. */
  private refused = 0;

  constructor(model: Object3D) {
    this.root = model;
    this.root.visible = false;
    this.root.position.set(...lidHinge);
    const named = (name: string) => model.getObjectByName(name)!;
    this.lid = named('Seeker lid panel');
    this.bar = named('Seeker lid handle') as Mesh;
    this.barMaterial = this.bar.material;
    const lamp = (name: string) => {
      const mesh = named(name) as Lamp;
      mesh.material = mesh.material.clone();
      return mesh;
    };
    this.lamps = [1, 2, 3].map((i) => ({ open: lamp(`Seeker lid lamp ${i}`), shut: lamp(`Seeker lid lamp ${i} shut`) }));
    const { mesh } = this.sign;
    mesh.name = 'Seeker lid readout';
    mesh.position.z = 0.0014;
    mesh.userData.lamp = true;
    const screen = this.screen = named('Seeker lid screen');
    screen.add(mesh);
    screen.userData.lamp = true;
    mergeByMaterial(screen, (node) => Boolean(node.userData.lamp));
    mergeByMaterial(this.lid, (node) => node === this.bar || Boolean(node.userData.lamp));
    mergeByMaterial(this.root, (node) => node === this.lid);
    this.draw('searching', 0, false);
    if (import.meta.env?.DEV) gestureTargets(this.bar, (add) => add('grip/lid-handle'));
  }

  along(hand: Vector3) { return away * hand.z - upward * hand.y; }

  /** Shuts the lid and hides it: a seat without one, or a view from outside the cabin. */
  hide() {
    this.haul.reset();
    this.ready = false;
    this.refused = 0;
    this.root.visible = false;
  }

  /** The trigger was pulled and nothing will launch: the screen says why, brighter for a moment. */
  refuse() { this.refused = 0.9; }

  /** Turns the lid on the yoke, `mount`, in the seat's frame `cockpit`, and says when it has just locked open or shut. */
  move(dt: number, mount: Object3D, cockpit: Object3D) {
    if (this.root.parent !== mount) mount.add(this.root);
    this.root.visible = true;
    const change = this.haul.update(dt);
    // The handle's way is an arc, so the lid turns slowly at first to stay under the hand.
    this.lid.rotation.x = -opened * this.haul.travel ** 1.4;
    // Only the side that can be seen is drawn.
    this.screen.visible = this.haul.travel > 0.04;
    for (let i = 0; i < this.lamps.length; i++) this.lamps[i].shut.visible = this.haul.travel < 0.5;
    if (!this.haul.open) this.ready = false;
    this.bar.updateWorldMatrix(true, false);
    cockpit.updateWorldMatrix(true, false);
    cockpit.worldToLocal(this.handle.setFromMatrixPosition(this.bar.matrixWorld));
    return change;
  }

  /** Lights the handle for a hand near it or on it. */
  showHand(state: HandState) { this.bar.material = handMaterial(state, this.barMaterial); }

  /** Shows the missiles left, the lock as it builds and what stops a launch. */
  show(dt: number, facts: Omit<LaunchFacts, 'guiding'>, lock: AircraftSnapshot['seeker'], tick: number) {
    const { rounds, cooling } = facts;
    const lampState = rounds * 2 + Number(cooling);
    if (lampState !== this.lampState) {
      this.lampState = lampState;
      // A launch or a fresh missile answers the last pull.
      this.refused = 0;
      for (let i = 0; i < this.lamps.length; i++) {
        const color = i < rounds ? cooling && i === rounds - 1 ? lampWaiting : lampReady : lampOff;
        this.lamps[i].open.material.color.setHex(color);
        this.lamps[i].shut.material.color.setHex(color);
      }
    }
    this.refused = Math.max(0, this.refused - dt);
    const live = this.haul.open ? lock : undefined;
    const state = seekerState(facts, live);
    this.ready = this.haul.open && state === 'ready';
    this.draw(state, Math.round(this.progress.at(live, tick) * steps), this.refused > 0);
  }

  /** Redraws the lettering only when something on it changes. */
  private draw(state: SeekerState, filled: number, refused: boolean) {
    const blocked = state === 'no-pilot' || state === 'empty' || state === 'cooling';
    const unlocked = refused && (state === 'tracking' || state === 'searching');
    const fill = blocked || unlocked ? 0 : filled;
    if (state === this.shownState && fill === this.shownFill && refused === this.shownRefused) return;
    this.shownState = state;
    this.shownFill = fill;
    this.shownRefused = refused;
    const { sign } = this;
    sign.clear(high);
    sign.box(0, 0, size, high, ground);
    sign.line('SEEKER', 96, barTop + barHigh / 2, 160, 44, 30, '#8fc3dc');
    sign.box(barLeft, barTop, barWide, barHigh, trough);
    if (fill) sign.box(barLeft, barTop, barWide * fill / steps, barHigh, state === 'ready' ? good : caution);
    const [text, color] = unlocked ? noLock : words[state];
    const bright = refused && state !== 'ready';
    if (text) sign.line(text, barLeft + barWide / 2, barTop + barHigh / 2, barWide - 16, bright ? 58 : 50, 34, bright ? '#ffffff' : color);
    sign.show();
  }
}
