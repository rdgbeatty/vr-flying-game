import { type InstancedMesh, type Mesh, type MeshBasicMaterial, type Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import { trims } from '../look/trims.ts';
import {
  chainPitch, lidRange, lidTurn, trackCentre, visorAngle, visorReach, visorScreen, visorTrack,
} from '../scene-assets/bomb-station.scene-asset.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { AimGlass, type BombRange } from './aim-glass.ts';
import type { BombCockpit } from './bomb-cockpit.ts';
import { stationHeading } from './cockpit-layout.ts';
import { fit } from './fit.ts';
import { BombStick, FireButton, RoundLamps, seatPoint } from './fitting-parts.ts';
import { gestureTargets } from './gesture-targets.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { Haul, type GlideControls } from './haul.ts';
import { Lettering, outlinedSign } from './lettering.ts';
import { RangeBar } from './range-bar.ts';
import { glideState, type GlideState, type LaunchFacts } from './scope-launch.ts';
import { Visor } from './visor.ts';

// The Bulwark nose gunner's glide bomb station ([ADR 85](../../docs/adr/85-gunner-stations.md)). A hand pulls down the
// headpiece or lifts the lid in the sill, and a chain brings the other with it. Down and locked, the bomb is armed: the
// headpiece shows the view from its nose, and the sill has its stick, FIRE and how far it can fly. Pulled on to the
// gunner's face, the headpiece puts them in the bomb, where `BombCockpit` has the same controls.

/** How far round the track the chain runs between put away and down, in radians: as far as the headpiece. */
const chainRun = visorAngle.away - visorAngle.down;
const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const share = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));
/** The handles: the visor's two and the lid's. */
const lidHandle = 2;

const size = 512, high = Math.round(size * visorScreen[1] / visorScreen[0]);
const caution = '#ffb35c', stopped = '#ff9a80';
const notices: Record<GlideState, readonly [text: string, color: string]> = {
  ready: ['', caution], flying: ['', caution], stowed: ['', caution],
  'no-pilot': ['NO PILOT', caution], empty: ['EMPTY', stopped], cooling: ['WAIT', caution],
};

/** The hands on the station's parts, or on the same parts of the bomb's cockpit. */
export interface StationHands { handles: [HandState, HandState, HandState]; stick: HandState; seat: HandState; fire: boolean; finger: boolean }

/** The station built one way round. */
interface Assembly {
  readonly root: Object3D;
  readonly chain: Object3D;
  readonly sprockets: readonly Object3D[];
  readonly carriage: Object3D;
  readonly visor: Object3D;
  readonly front: Object3D;
  readonly bellows: Object3D;
  readonly screen: Object3D;
  readonly sill: Object3D;
  readonly foot: Object3D;
  readonly lid: Object3D;
  readonly gauge: Object3D;
  readonly range: Object3D;
  /** The yellow handles, and where a hand holds each. */
  readonly bars: readonly Mesh[];
  readonly holds: readonly Object3D[];
  readonly stick: BombStick;
  readonly button: FireButton;
  readonly lamps: RoundLamps;
  readonly sign: MeshBasicMaterial;
  /** The lid's hinge in the sill's frame. */
  readonly hinge: Vector3;
}

export class BombStation implements GlideControls {
  readonly haul = new Haul(1);
  readonly visor = new Visor();
  readonly handles = [new Vector3(), new Vector3(), new Vector3()] as const;
  readonly handle = this.handles[lidHandle];
  readonly grip = new Vector3();
  readonly fire = new Vector3();
  readonly seat = new Vector3();
  part = lidHandle;
  heading = 0;
  live = false;
  ready = false;
  private readonly model: Object3D;
  private readonly picture: Object3D;
  private readonly bomb: BombCockpit;
  private readonly glass = new AimGlass(visorScreen[0] / 25);
  private readonly words = new Lettering(size, visorScreen[0], 24, outlinedSign());
  private shownState?: GlideState;
  private shownRefusal = false;
  private readonly bar = new RangeBar(lidRange[0]);
  private readonly built = new Map<1 | -1, Assembly>();
  private parts?: Assembly;
  private readonly resting;
  private readonly base = new Quaternion();
  private readonly local = new Vector3();
  private readonly eye = new Vector3();
  /** How long the station still answers a press that launched nothing, in seconds. */
  private refused = 0;

  /** `picture` is the view from the bomb, and `bomb` the cockpit the visor shows. */
  constructor(model: Object3D, picture: Object3D, bomb: BombCockpit) {
    this.model = model;
    this.picture = picture;
    this.bomb = bomb;
    this.resting = (model.getObjectByName('Station lid handle') as Mesh).material;
    this.words.mesh.name = 'Station readout';
    this.glass.root.position.z = 0.0015;
    this.words.mesh.position.z = 0.0018;
    this.words.mesh.renderOrder = 3;
    this.draw('stowed', false);
  }

  /** Puts the parts together for one side. */
  private build(side: 1 | -1): Assembly {
    const root = this.model.clone(), named = (name: string) => root.getObjectByName(name)!;
    root.rotation.y = stationHeading * side;
    root.traverse((node) => { if (node.userData.handed) node.position.x *= side; });
    const sill = named('Station sill');
    fit(root, trims.bulwark);
    const row = (name: string) => named(name) as InstancedMesh;
    const sign = named('Station eye sign') as Mesh, material = (sign.material as MeshBasicMaterial).clone();
    sign.material = material;
    const parts: Assembly = {
      root, sill, chain: named('Station chain'), sprockets: [named('Station sprocket 1'), named('Station sprocket 2')], carriage: named('Station carriage'),
      visor: named('Station visor'), front: named('Station front'), bellows: named('Station bellows'), screen: named('Station screen'),
      foot: named('Station stick foot'), lid: named('Station lid'), gauge: named('Station gauge'), range: named('Station range'),
      bars: ['left', 'right', 'lid'].map((name) => named(`Station ${name} handle`) as Mesh),
      holds: ['left', 'right', 'lid'].map((name) => named(`Station ${name} hold`)),
      stick: new BombStick(root), button: new FireButton(sill),
      lamps: new RoundLamps(row('Station visor lamps'), row('Station lid lamps'), row('Station gauge lamps')),
      sign: material, hinge: named('Station hinge').position,
    };
    if (import.meta.env?.DEV) gestureTargets(root, (add) => {
      // In the seat's frame, which turns with the station's.
      const at = (point: Vector3) => root.worldToLocal(root.parent!.localToWorld(point.clone()));
      for (const [i, name] of ['visor-left', 'visor-right', 'sill'].entries()) add(`grip/${name}`, at(this.handles[i]));
      if (this.haul.open) {
        add('grip/glide-stick', at(this.grip));
        add('trigger/glide-fire', at(this.fire));
      }
    });
    return parts;
  }

  get linked() { return this.visor.on; }

  /** Where a hand is in the station's frame. */
  private inStation(hand: Vector3) {
    const cos = Math.cos(this.heading), sin = Math.sin(this.heading), { x, y, z } = hand;
    return this.local.set(cos * x - sin * z, y, sin * x + cos * z);
  }

  along(hand: Vector3) {
    const { y, z } = this.inStation(hand);
    if (this.part !== lidHandle) return (Math.atan2(y - trackCentre, -z) - visorAngle.away) / (visorAngle.away - visorAngle.down);
    const { sill, hinge } = this.parts!, tilt = sill.rotation.x;
    const up = y - sill.position.y, back = z - sill.position.z, cos = Math.cos(tilt), sin = Math.sin(tilt);
    // Round the lid's hinge, from the way it lies when it is shut.
    const across = cos * up + sin * back - hinge.y, high = cos * back - sin * up - hinge.z;
    const turned = Math.atan2(high, across);
    return ((turned < -Math.PI / 2 ? turned + 2 * Math.PI : turned) - lidTurn.shut) / (lidTurn.shut - lidTurn.open);
  }

  /** A hand on the visor's handles once it is down. */
  takeVisor(hand: Vector3) { this.visor.take(this.inStation(hand)); }
  carryVisor(hand: Vector3) { return this.visor.carry(this.inStation(hand)); }

  /** Hides the station: a seat without one, or a view from outside the cabin. */
  hide() {
    this.ready = this.live = false;
    if (this.parts) this.parts.root.visible = false;
  }

  /** A new seat or aircraft: everything is put away. */
  leave() {
    this.hide();
    this.haul.reset();
    this.visor.reset();
    this.refused = 0;
  }

  /** A hand tried to launch and nothing will: the picture says why, brighter for a moment. */
  refuse() { this.refused = 0.9; }

  /** Pushes the button in. */
  press() {
    if (this.visor.on) this.bomb.press();
    else this.parts?.button.press();
  }

  /**
   * Moves everything in the seat's frame `cockpit`, for a gunner whose eyes are at `eye`, and leans the stick with
   * `steering`. Says when the station has just locked down or been put away, or the gunner has just gone into the bomb,
   * come back, or found it dark.
   */
  move(dt: number, cockpit: Object3D, side: 1 | -1, steering: AimCommand, eye: Vector3 | undefined) {
    let parts = this.built.get(side);
    if (!parts) this.built.set(side, parts = this.build(side));
    if (parts !== this.parts) {
      this.parts?.root.removeFromParent();
      this.parts = parts;
      parts.screen.add(this.picture, this.glass.root, this.words.mesh);
      parts.range.add(this.bar.mesh);
      cockpit.add(parts.root);
      this.heading = stationHeading * side;
      this.visor.reset();
    }
    parts.root.visible = true;
    const change = this.haul.update(dt), { travel, open } = this.haul, { visor } = this;
    const seen = eye ? visor.update(dt, this.eye.copy(this.inStation(eye)), open, this.live) : undefined;
    const angle = mix(visorAngle.away, visorAngle.down, travel);
    parts.carriage.rotation.x = angle;
    // Put away, it is drawn in a little, clear of the turret's glazing.
    const rides = visorTrack * mix(0.94, 1, travel), y = trackCentre + Math.sin(angle) * rides, z = -Math.cos(angle) * rides;
    parts.visor.position.set(0, y, z);
    // It faces the gunner's eyes when it is down, and lies closer to the glazing when it is away.
    parts.visor.rotation.x = Math.asin(y / Math.hypot(y, z)) * mix(0.72, 1, travel);
    const out = visor.reach * visorReach;
    parts.front.position.z = 0.002 + out;
    parts.bellows.visible = out > 0.004;
    parts.bellows.scale.z = Math.max(0.004, out);
    // Every link looks the same, so it runs by one link and starts again.
    parts.chain.rotation.x = (1 - travel) * chainRun % chainPitch;
    for (const wheel of parts.sprockets) wheel.rotation.x = travel * 4;
    parts.lid.rotation.x = mix(lidTurn.shut, lidTurn.open, travel);
    // Only the side of the lid that can be seen is drawn.
    parts.gauge.visible = travel > 0.08;
    // The stick stands up out of the box, square to the gunner.
    const stand = share(travel, 0.35, 0.95);
    parts.foot.visible = travel > 0.30;
    parts.foot.rotation.x = Math.PI / 2 * stand - 0.20 * travel;
    parts.stick.steer(steering, this.base.copy(parts.sill.quaternion).multiply(parts.foot.quaternion));
    cockpit.updateWorldMatrix(true, false);
    for (let i = 0; i < this.handles.length; i++) seatPoint(cockpit, parts.holds[i], this.handles[i]);
    if (!visor.on) {
      seatPoint(cockpit, parts.stick.hold, this.grip);
      seatPoint(cockpit, parts.button.face, this.fire);
    }
    return change ?? seen;
  }

  /**
   * Shows the bombs left, the one flying, what a launch would do now, how far it goes, and the hands on the parts. While
   * the picture is `replaying` a hit there is nothing to aim, and a gunner who watches from there has no button to press.
   */
  show(dt: number, side: 1 | -1, facts: LaunchFacts, range: BombRange, steering: AimCommand, hands: StationHands, replaying = false) {
    const { parts, visor, haul, bomb } = this;
    if (!parts) return;
    this.refused = Math.max(0, this.refused - dt);
    const state = glideState(facts, haul.open), { rounds, guiding, cooling } = facts;
    this.ready = state === 'ready' && !(replaying && visor.on);
    const live = this.live = guiding || haul.open && rounds > 0;
    for (let i = 0; i < parts.bars.length; i++) parts.bars[i].material = handMaterial(hands.handles[i], this.resting);
    parts.lamps.show(rounds, guiding ? rounds : cooling ? rounds - 1 : -1);
    parts.sign.color.setHex(live && haul.open ? 0xffffff : 0x8d7c66);
    this.bar.show(range, live && haul.open);
    this.glass.root.visible = live && haul.open && !replaying;
    this.words.mesh.visible = !replaying;
    if (live) this.glass.show(range, guiding);
    this.draw(state, this.refused > 0);
    const fire = guiding ? 'away' : this.ready ? 'ready' : 'resting';
    parts.stick.show(side, hands.stick, hands.finger, this.ready);
    parts.button.show(dt, fire, hands.fire);
    // Its cockpit is in view while the gunner is in it, for a moment after, and on desktop while a bomb flies.
    if (visor.on || bomb.root.visible) {
      bomb.update(dt, side, steering, facts, range, fire, hands);
      if (visor.on) {
        this.grip.copy(bomb.grip);
        this.fire.copy(bomb.fire);
        this.seat.copy(bomb.seat);
      }
    }
  }

  /** Says at the top of the picture why no bomb can go, redrawn only when that changes. */
  private draw(state: GlideState, refused: boolean) {
    if (state === this.shownState && refused === this.shownRefusal) return;
    this.shownState = state;
    this.shownRefusal = refused;
    const [text, color] = notices[state], { words } = this;
    words.clear(high);
    if (text) words.line(text, size / 2, 46, size - 120, refused ? 56 : 40, 30, refused ? '#ffffff' : color, '#07151e');
    words.show();
  }
}
