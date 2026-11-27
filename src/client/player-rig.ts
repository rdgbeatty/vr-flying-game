import { Euler, Quaternion, Vector3, type Object3D, type World } from '@iwsdk/core';
import type { AircraftDefinition, Station } from '../shared/aircraft.ts';
import { clamp } from '../shared/flight-math.ts';
import type { CockpitInput } from './input.ts';
import type { CockpitSettings, Store } from './settings.ts';

type AimMount = AircraftDefinition['aimMount'];

const vertical = new Vector3(0, 1, 0);
const orbit = new Vector3(305, 225, 570);
const lobbyEye = new Vector3(0, 1.55, 240.15);

/**
 * Places `world.player` and the camera: in the seat, in the VR lobby, or orbiting the island
 * on the desktop home page. In VR, recentering keeps the tracked head over the seat's eye point.
 */
export class PlayerRig {
  /** Seat eye point and orientation in world space. */
  readonly position = new Vector3();
  readonly orientation = new Quaternion();
  /** Capture the headset pose as the new seated origin on the next XR frame. */
  recenterPending = false;
  private readonly rigYaw = new Quaternion();
  private readonly yaw = new Quaternion();
  private readonly inverseSeat = new Quaternion();
  private readonly recenterOffset = new Vector3();
  private readonly temp = new Vector3();
  private readonly direction = new Vector3();
  private readonly desktopRotation = new Euler(0, 0, 0, 'YXZ');
  private readonly world: World;
  private readonly surface: HTMLElement;
  private readonly settings: Store<CockpitSettings>;

  constructor(world: World, surface: HTMLElement, settings: Store<CockpitSettings>) {
    this.world = world;
    this.surface = surface;
    this.settings = settings;
  }

  /** Moves the eye point to a station in an aircraft. */
  seatIn(aircraft: Object3D, station: Station) {
    this.position.set(...station.eye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.yaw.setFromAxisAngle(vertical, station.heading);
    this.orientation.copy(aircraft.quaternion).multiply(this.yaw);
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
    if (frame && reference && this.recenterPending) {
      const viewer = frame.getViewerPose(reference);
      if (viewer) {
        const { position, orientation } = viewer.transform;
        this.yaw.set(orientation.x, orientation.y, orientation.z, orientation.w);
        this.direction.set(0, 0, -1).applyQuaternion(this.yaw);
        this.rigYaw.setFromAxisAngle(vertical, Math.atan2(this.direction.x, -this.direction.z));
        this.recenterOffset.set(-position.x, -position.y, -position.z).applyQuaternion(this.rigYaw);
        this.recenterPending = false;
      }
    }
    this.temp.copy(this.recenterOffset);
    this.temp.y += this.settings.value.seatHeight;
    this.world.player.position.copy(this.temp).applyQuaternion(this.orientation).add(this.position);
    this.world.player.quaternion.copy(this.orientation).multiply(this.rigYaw);
    if (active && frame && reference && !this.recenterPending) {
      input.xr(this.world, frame, reference, this.temp, this.rigYaw, dt, mount);
    } else if (active) input.resetTransient();
  }

  updateDesktop(input: CockpitInput, dt: number, active: boolean, station: Station, mount: AimMount) {
    if (active) input.desktop(dt);
    this.world.player.position.copy(this.position);
    this.world.player.quaternion.copy(this.orientation);
    const camera = this.world.camera;
    camera.position.set(0, this.settings.value.seatHeight, 0);
    if (input.chase) camera.position.set(0, 7, 20);
    const look = input.look;
    look.pitch = clamp(look.pitch, -station.desktopView.pitch, station.desktopView.pitch);
    look.yaw = clamp(look.yaw, -station.desktopView.yaw, station.desktopView.yaw);
    camera.quaternion.setFromEuler(this.desktopRotation.set(look.pitch - (input.chase ? 0.27 : 0.13), look.yaw, 0));
    if (active && station.input === 'aim') this.aimAtPointer(input, mount);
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
    input.aim.yaw = clamp(Math.atan2(this.direction.x, -this.direction.z) * sensitivity / mount.yawLimit);
    input.aim.pitch = clamp(Math.asin(this.direction.y) * sensitivity / mount.pitchLimit);
    pointer.dirty = false;
  }
}
