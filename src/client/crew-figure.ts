import { Euler, Quaternion, Vector3, type Group, type Object3D } from '@iwsdk/core';
import { wrapAngle, type AircraftDefinition, type Station } from '../shared/aircraft.ts';
import { clamp } from '../shared/flight-math.ts';
import { POSITION_SCALE, type CrewPose, type QuantizedPose } from '../shared/crew-pose.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { crewForearm, crewHip, crewShoulder, crewUpperArm } from '../scene-assets/crew-figure.scene-asset.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { controlLocations, noseGrip } from './cockpit-layout.ts';

const SIDES = ['left', 'right'] as const;
type Side = typeof SIDES[number];
const forward = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);
/** Where the wrist sits behind a controller's grip point, in the grip's frame. */
const wristOffset = new Vector3(0, 0, 0.075);
/** The base of the neck from the eye, in the head's frame. */
const neckOffset = new Vector3(0, -0.16, 0.12);
/** Elbows bend down, out and back. */
const elbowPole = { left: new Vector3(-0.7, -1, 0.5), right: new Vector3(0.7, -1, 0.5) };
/** A posed hand's fist turned to hold a vertical grip. */
const heldGrip = new Quaternion().setFromEuler(new Euler(-0.7, 0, 0));
const restHand = { left: new Vector3(-0.17, -0.50, -0.20), right: new Vector3(0.17, -0.50, -0.20) };

/** One side's arm: the shoulder to the elbow to the wrist, and the glove at the grip. */
interface Arm {
  upper: Object3D;
  lower: Object3D;
  glove: Object3D;
  /** The grip pose to draw this frame, seat-local. */
  position: Vector3;
  rotation: Quaternion;
  visible: boolean;
}

/**
 * The crewmate's figure, seated at their station in the shared cabin. A VR crewmate's head and hands follow the
 * poses in the snapshot, interpolated with the aircraft; arms reach from fixed shoulders with a two-bone bend.
 * A desktop crewmate or the autopilot is posed: a gunner looks along the aim and a pilot along the nose, with
 * their hands on the controls. The local player's own body is not drawn.
 */
export class CrewFigure {
  readonly root: Group;
  private readonly helmet: Object3D;
  private readonly torso: Object3D;
  private readonly arms: Record<Side, Arm>;
  private readonly headPosition = new Vector3();
  private readonly headRotation = new Quaternion();
  private readonly hip = new Vector3(...crewHip);
  private readonly restNeck = new Vector3();
  private readonly lean = new Quaternion();
  private readonly twist = new Quaternion();
  private readonly shoulder = new Vector3();
  private readonly wrist = new Vector3();
  private readonly elbow = new Vector3();
  private readonly reach = new Vector3();
  private readonly bend = new Vector3();
  private readonly a = { position: new Vector3(), rotation: new Quaternion() };
  private readonly b = { position: new Vector3(), rotation: new Quaternion() };
  private readonly look = new Euler(0, 0, 0, 'YXZ');
  private parent?: Object3D;

  constructor(model: Group) {
    this.root = model;
    this.root.visible = false;
    const named = (name: string) => model.getObjectByName(name)!;
    this.helmet = named('Crew helmet');
    this.torso = named('Crew torso');
    // Static and rigid parts draw once per material; the arms and gloves move separately.
    for (const name of ['Crew helmet', 'Crew torso', 'Crew legs']) mergeByMaterial(named(name));
    const arm = (side: 'L' | 'R'): Arm => {
      const glove = named(`Crew glove ${side}`);
      mergeByMaterial(glove);
      return { upper: named(`Crew upper arm ${side}`), lower: named(`Crew forearm ${side}`), glove,
        position: new Vector3(), rotation: new Quaternion(), visible: false };
    };
    this.arms = { left: arm('L'), right: arm('R') };
    this.restNeck.copy(neckOffset).sub(this.hip).normalize();
  }

  /** Hides the figure, for a seat with no crewmate or a view from outside the cabin. */
  hide() {
    this.root.visible = false;
  }

  /**
   * Draws `crewmate` in `aircraft`, the local player's aircraft view, from its interpolated snapshots. `from`,
   * `to` and `alpha` are that view's playback.
   */
  render(aircraft: Object3D, definition: AircraftDefinition, crewmate: Station, from: AircraftSnapshot,
    to: AircraftSnapshot, alpha: number) {
    this.show(aircraft);
    this.root.position.set(...crewmate.eye);
    this.root.rotation.set(0, crewmate.heading, 0);
    const poseA = from.poses?.[crewmate.role];
    const poseB = to.poses?.[crewmate.role];
    if (poseA || poseB) this.tracked(poseA ?? poseB!, poseB ?? poseA!, alpha);
    else this.posed(definition, crewmate, from, to, alpha);
    this.pose();
  }

  /** Draws tracked poses at the origin of `seat`, facing its -z, for a crewmate at their dispatch desk. */
  renderPose(seat: Object3D, from: CrewPose, to: CrewPose, alpha: number) {
    this.show(seat);
    this.tracked(from, to, alpha);
    this.pose();
  }

  private show(parent: Object3D) {
    if (this.parent !== parent) {
      parent.add(this.root);
      this.parent = parent;
    }
    this.root.visible = true;
  }

  private tracked(from: CrewPose, to: CrewPose, alpha: number) {
    this.blend(from.head, to.head, alpha, this.headPosition, this.headRotation);
    for (const side of SIDES) {
      const arm = this.arms[side];
      const a = from[side] ?? to[side];
      const b = to[side] ?? from[side];
      arm.visible = Boolean(a && b);
      if (a && b) this.blend(a, b, alpha, arm.position, arm.rotation);
    }
  }

  private blend(a: QuantizedPose, b: QuantizedPose, alpha: number, position: Vector3, rotation: Quaternion) {
    decode(a, this.a.position, this.a.rotation);
    decode(b, this.b.position, this.b.rotation);
    position.lerpVectors(this.a.position, this.b.position, alpha);
    rotation.slerpQuaternions(this.a.rotation, this.b.rotation, alpha);
  }

  /** A crewmate without tracked poses faces their work with their hands on the controls. */
  private posed(definition: AircraftDefinition, station: Station, from: AircraftSnapshot, to: AircraftSnapshot, alpha: number) {
    this.headPosition.set(0, 0, 0);
    const { left, right } = this.arms;
    left.visible = right.visible = true;
    left.rotation.copy(heldGrip);
    right.rotation.copy(heldGrip);
    const mount = definition.aimMount;
    if (station.input === 'aim' && mount) {
      const yaw = from.aim.yaw + wrapAngle(to.aim.yaw - from.aim.yaw) * alpha;
      const pitch = from.aim.pitch + (to.aim.pitch - from.aim.pitch) * alpha;
      // The aim is relative to the mount; the head turns from the seat, within a seated neck's reach.
      const turn = wrapAngle(yaw + station.heading - (mount.heading ?? 0));
      this.headRotation.setFromEuler(this.look.set(clamp(pitch, -0.8, 0.6), -clamp(turn, -1.3, 1.3), 0));
      if (definition.gunner && definition.gunner.station === 'powered-nose') {
        noseGrip('left', 0, left.position);
        noseGrip('right', 0, right.position);
      } else {
        left.position.copy(restHand.left);
        right.position.copy(controlLocations.aim);
      }
      return;
    }
    this.headRotation.identity();
    left.position.copy(controlLocations.throttle);
    right.position.copy(controlLocations.stick);
  }

  /** Places the head, leans the torso toward it, and bends each arm to its hand. */
  private pose() {
    this.helmet.position.copy(this.headPosition);
    this.helmet.quaternion.copy(this.headRotation);
    // The torso pivots at the hips toward the neck and turns with a share of the head's yaw.
    this.reach.copy(neckOffset).applyQuaternion(this.headRotation).add(this.headPosition).sub(this.hip).normalize();
    this.lean.setFromUnitVectors(this.restNeck, this.reach);
    this.bend.set(0, 0, -1).applyQuaternion(this.headRotation);
    const yaw = Math.atan2(-this.bend.x, -this.bend.z);
    this.twist.setFromAxisAngle(up, clamp(yaw * 0.35, -0.5, 0.5));
    this.torso.quaternion.copy(this.lean).multiply(this.twist);
    for (const side of SIDES) {
      const arm = this.arms[side];
      arm.upper.visible = arm.lower.visible = arm.glove.visible = arm.visible;
      if (!arm.visible) continue;
      arm.glove.position.copy(arm.position);
      arm.glove.quaternion.copy(arm.rotation);
      this.shoulder.set(side === 'left' ? -crewShoulder[0] : crewShoulder[0], crewShoulder[1] - crewHip[1], crewShoulder[2] - crewHip[2])
        .applyQuaternion(this.torso.quaternion).add(this.hip);
      this.wrist.copy(wristOffset).applyQuaternion(arm.rotation).add(arm.position);
      this.solveElbow(side);
      segment(arm.upper, this.shoulder, this.elbow, this.reach);
      segment(arm.lower, this.elbow, this.wrist, this.reach);
    }
  }

  /** Two-bone reach: the elbow sits where both segments meet, bent toward the side's pole. */
  private solveElbow(side: Side) {
    const reach = this.reach.subVectors(this.wrist, this.shoulder);
    const distance = Math.max(reach.length(), 1e-3);
    reach.divideScalar(distance);
    const a = crewUpperArm;
    const b = crewForearm;
    if (distance >= a + b) {
      // Out of reach: the arm straightens and stretches to the hand.
      this.elbow.copy(reach).multiplyScalar(distance * a / (a + b)).add(this.shoulder);
      return;
    }
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    const across = Math.sqrt(Math.max(0, a * a - along * along));
    const bend = this.bend.copy(elbowPole[side]).applyQuaternion(this.torso.quaternion);
    bend.addScaledVector(reach, -bend.dot(reach));
    if (bend.lengthSq() < 1e-6) bend.set(0, -1, 0);
    bend.normalize();
    this.elbow.copy(this.shoulder).addScaledVector(reach, along).addScaledVector(bend, across);
  }
}

function decode(pose: QuantizedPose, position: Vector3, rotation: Quaternion) {
  position.set(pose[0], pose[1], pose[2]).divideScalar(POSITION_SCALE);
  rotation.set(pose[3], pose[4], pose[5], pose[6]).normalize();
}

/** Stretches a unit segment along +Z from `start` to `end`. */
function segment(part: Object3D, start: Vector3, end: Vector3, scratch: Vector3) {
  scratch.subVectors(end, start);
  const length = scratch.length();
  part.position.copy(start);
  part.scale.set(1, 1, Math.max(length, 1e-3));
  if (length > 1e-6) part.quaternion.setFromUnitVectors(forward, scratch.divideScalar(length));
}
