import { Euler, Quaternion, Vector3, type Object3D, type World } from '@iwsdk/core';
import { pitchCommand, yawCommand, type AircraftDefinition, type Station } from '../shared/aircraft.ts';
import { clamp } from '../shared/flight-math.ts';
import { quantizePose, type CrewPose, type QuantizedPose } from '../shared/crew-pose.ts';
import type { CockpitInput } from './input.ts';
import type { CockpitSettings, Store } from './settings.ts';

type AimMount = AircraftDefinition['aimMount'];

const vertical = new Vector3(0, 1, 0);
const lineOfSight = new Vector3(0, 0, 1);
const orbit = new Vector3(305, 225, 570);
const lobbyEye = new Vector3(0, 1.55, 240.15);
/** Steady tracked frames to wait for before calibrating on entering VR: about a quarter second at 72 Hz. */
const settleOnStart = 18;
/** Frames with a pose after which calibration uses whatever the headset reports: about 3 s on entry, 1 s otherwise. */
const patienceOnStart = 216;
const patience = 72;

/**
 * Places `world.player` and the camera: in the seat, in the VR lobby, or orbiting the island
 * on the desktop home page. In VR, recentering keeps the tracked head over the seat's eye point.
 */
export class PlayerRig {
  /** Seat eye point and orientation in world space. */
  readonly position = new Vector3();
  readonly orientation = new Quaternion();
  private recenterPending = false;
  /** Steady frames still needed, and frames left before calibrating on any pose, while a recenter is pending. */
  private settle = 0;
  private settleRun = 1;
  private patience = 0;
  private watchedSpace: XRReferenceSpace | null = null;
  /** The headset moved its origin, for example after a system recenter: the stored calibration no longer holds. */
  private readonly onReferenceReset = () => this.requestRecenter();
  private readonly rigYaw = new Quaternion();
  private readonly yaw = new Quaternion();
  private readonly inverseSeat = new Quaternion();
  private readonly recenterOffset = new Vector3();
  private readonly seatOffset = new Vector3();
  private readonly temp = new Vector3();
  private readonly direction = new Vector3();
  private readonly desktopRotation = new Euler(0, 0, 0, 'YXZ');
  private readonly turretAngles = new Euler(0, 0, 0, 'YXZ');
  private readonly turn = new Quaternion();
  private readonly seatOrigin = new Vector3();
  private readonly poseOffset = new Vector3();
  private readonly seatInverse = new Quaternion();
  private readonly poseRotation = new Quaternion();
  private readonly crewPose = { head: [0, 0, 0, 0, 0, 0, 1] as QuantizedPose,
    left: undefined as QuantizedPose | undefined, right: undefined as QuantizedPose | undefined };
  private readonly handPoses = { left: [0, 0, 0, 0, 0, 0, 1] as QuantizedPose, right: [0, 0, 0, 0, 0, 0, 1] as QuantizedPose };
  private readonly world: World;
  private readonly surface: HTMLElement;
  private readonly settings: Store<CockpitSettings>;

  constructor(world: World, surface: HTMLElement, settings: Store<CockpitSettings>) {
    this.world = world;
    this.surface = surface;
    this.settings = settings;
  }

  /** Capture the physical seated origin and heading on the next tracked frame.
   * This calibration is shared by the lobby and all seats in the session.
   */
  requestRecenter() {
    this.recenterPending = true;
    this.settle = this.settleRun = 1;
    this.patience = patience;
  }

  /**
   * Calibrates on entering VR. The first frames of a session can carry a pose from before tracking settles,
   * which put the lobby menu off to the side or behind the player, so this waits for a run of tracked frames
   * while the session is visible.
   */
  startSession() {
    this.requestRecenter();
    this.settle = this.settleRun = settleOnStart;
    this.patience = patienceOnStart;
  }

  /** Moves the eye point to a station in an aircraft. */
  seatIn(aircraft: Object3D, station: Station) {
    this.position.set(...station.eye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.yaw.setFromAxisAngle(vertical, station.heading);
    this.orientation.copy(aircraft.quaternion).multiply(this.yaw);
  }

  /**
   * With `ride`, turns the seat with a powered turret so the gunner rides it, pivoting at the eye. Call after
   * `seatIn`; the station faces the turret's heading. With `level`, then rolls the view about its line of sight to
   * keep the horizon level while the aircraft banks: the gunner steers the turret but not the aircraft, and
   * unexpected roll is the motion most likely to cause sickness. Both are comfort settings, on by default.
   * The roll fades out looking steeply down, where there is no horizon, and in extreme attitudes.
   * Returns the roll applied, in radians.
   */
  rideTurret(yaw: number, pitch: number, ride: boolean, levelHorizon: boolean) {
    if (ride) this.orientation.multiply(this.turn.setFromEuler(this.turretAngles.set(pitch, -yaw, 0)));
    if (!levelHorizon) return 0;
    const right = this.temp.set(1, 0, 0).applyQuaternion(this.orientation).y;
    const up = this.direction.set(0, 1, 0).applyQuaternion(this.orientation).y;
    const level = Math.hypot(right, up);
    const tilt = Math.atan2(right, up);
    const weight = clamp((level - 0.3) / 0.4, 0, 1) * clamp((1.6 - Math.abs(tilt)) / 0.6, 0, 1);
    const roll = -tilt * weight;
    this.orientation.multiply(this.turn.setFromAxisAngle(lineOfSight, roll));
    return roll;
  }

  /** How far to the left of the seat's front the player looks, in radians. */
  gaze() {
    this.direction.set(0, 0, -1).applyQuaternion(this.world.player.head.quaternion).applyQuaternion(this.rigYaw);
    return Math.atan2(-this.direction.x, -this.direction.z);
  }

  /** The seated position in front of the immersive lobby menu. */
  seatInLobby() {
    this.position.copy(lobbyEye);
    this.orientation.identity();
  }

  /** The desktop home page view. */
  showOrbit() {
    this.world.player.position.copy(orbit);
    this.world.player.quaternion.identity();
    this.world.camera.position.set(0, 0, 0);
    this.world.camera.lookAt(0, 16, -130);
  }

  updateXR(input: CockpitInput, dt: number, active: boolean, mount: AimMount) {
    const frame = this.world.xrFrame;
    const reference = this.world.xrReferenceSpace;
    if (reference !== this.watchedSpace) {
      this.watchedSpace?.removeEventListener('reset', this.onReferenceReset);
      reference?.addEventListener('reset', this.onReferenceReset);
      this.watchedSpace = reference;
    }
    if (frame && reference && this.recenterPending) {
      const viewer = frame.getViewerPose(reference);
      if (viewer) {
        const steady = !viewer.emulatedPosition && this.world.session?.visibilityState === 'visible';
        this.settle = steady ? this.settle - 1 : this.settleRun;
        this.patience--;
      }
      if (viewer && (this.settle <= 0 || this.patience <= 0)) {
        const { position, orientation } = viewer.transform;
        this.yaw.set(orientation.x, orientation.y, orientation.z, orientation.w);
        this.direction.set(0, 0, -1).applyQuaternion(this.yaw);
        this.rigYaw.setFromAxisAngle(vertical, Math.atan2(this.direction.x, -this.direction.z));
        this.recenterOffset.set(-position.x, -position.y, -position.z).applyQuaternion(this.rigYaw);
        this.recenterPending = false;
      }
    }
    this.seatOffset.copy(this.recenterOffset);
    this.seatOffset.y += this.settings.value.seatHeight;
    input.eye.copy(this.world.player.head.position).applyQuaternion(this.rigYaw).add(this.seatOffset);
    this.world.player.position.copy(this.seatOffset).applyQuaternion(this.orientation).add(this.position);
    this.world.player.quaternion.copy(this.orientation).multiply(this.rigYaw);
    if (active && frame && reference && !this.recenterPending) {
      input.xr(this.world, frame, reference, this.seatOffset, this.rigYaw, dt, mount);
    } else if (active) input.resetTransient();
  }

  updateDesktop(input: CockpitInput, dt: number, active: boolean, station: Station, mount: AimMount, ridingGlide = false) {
    if (active) input.desktop(dt);
    this.world.player.position.copy(this.position);
    this.world.player.quaternion.copy(this.orientation);
    const camera = this.world.camera;
    if (ridingGlide) {
      camera.position.set(0, 0, 0);
      camera.quaternion.identity();
      return;
    }
    camera.position.set(0, this.settings.value.seatHeight, 0);
    if (input.chase) camera.position.set(0, 7, 20);
    const look = input.look;
    look.pitch = clamp(look.pitch, -station.desktopView.pitch, station.desktopView.pitch);
    look.yaw = clamp(look.yaw, -station.desktopView.yaw, station.desktopView.yaw);
    camera.quaternion.setFromEuler(this.desktopRotation.set(look.pitch - (input.chase ? 0.27 : 0.13), look.yaw, 0));
    if (active && station.input === 'aim' && !input.flyingGlide) this.aimAtPointer(input, mount);
  }

  /**
   * The tracked head and hands for the crewmate's figure of this player, relative to the station's eye with the
   * seat facing -Z. Riding a turret or levelling the horizon turns the view, so poses are measured against the
   * airframe, not the rig. Call after `updateXR`. The result is reused on the next call.
   */
  sampleCrewPose(aircraft: Object3D, station: Pick<Station, 'eye' | 'heading'>, hands: Record<'left' | 'right', { tracked: boolean }>): CrewPose | undefined {
    const frame = this.world.xrFrame;
    const reference = this.world.xrReferenceSpace;
    const viewer = frame && reference && !this.recenterPending ? frame.getViewerPose(reference) : undefined;
    if (!frame || !reference || !viewer) return undefined;
    this.seatOrigin.set(...station.eye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.seatInverse.setFromAxisAngle(vertical, station.heading).premultiply(aircraft.quaternion).invert();
    const pose = this.crewPose;
    this.seatLocal(viewer.transform, pose.head);
    for (const side of ['left', 'right'] as const) {
      const space = hands[side].tracked ? this.world.input.xr.gamepads[side]?.inputSource?.gripSpace : undefined;
      const grip = space && frame.getPose(space, reference);
      pose[side] = grip ? this.seatLocal(grip.transform, this.handPoses[side]) : undefined;
    }
    return pose;
  }

  private seatLocal(transform: XRRigidTransform, out: QuantizedPose) {
    const { position: p, orientation: q } = transform;
    const player = this.world.player;
    const offset = this.poseOffset.set(p.x, p.y, p.z).applyQuaternion(player.quaternion).add(player.position)
      .sub(this.seatOrigin).applyQuaternion(this.seatInverse);
    const rotation = this.poseRotation.set(q.x, q.y, q.z, q.w).premultiply(player.quaternion).premultiply(this.seatInverse);
    return quantizePose(offset.x, offset.y, offset.z, rotation.x, rotation.y, rotation.z, rotation.w, out);
  }

  /** Points a desktop gunner's mount at the mouse cursor. */
  aimAtPointer(input: CockpitInput, mount: AimMount) {
    const pointer = input.pointer;
    if (!pointer.dirty || !mount) return;
    const camera = this.world.camera;
    camera.updateWorldMatrix(true, false);
    this.temp.set(pointer.x / this.surface.clientWidth * 2 - 1, 1 - pointer.y / this.surface.clientHeight * 2, 0.5)
      .unproject(camera);
    this.direction.copy(this.temp).sub(camera.getWorldPosition(this.temp)).normalize()
      .applyQuaternion(this.inverseSeat.copy(this.orientation).invert());
    const { sensitivity } = this.settings.value;
    input.aim.yaw = yawCommand(mount, Math.atan2(this.direction.x, -this.direction.z) * sensitivity);
    input.aim.pitch = pitchCommand(mount, Math.asin(this.direction.y) * sensitivity);
    pointer.dirty = false;
  }
}
