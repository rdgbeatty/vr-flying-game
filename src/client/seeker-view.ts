import { Mesh, MeshBasicMaterial, Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { seekerHead } from '../scene-assets/seeker.scene-asset.ts';
import { HandTool, lampReady, lampWaiting } from './hand-tool.ts';

// The Seeker ([ADR 63](../../docs/adr/63-gunner-tools.md)) as both crew see it: a `HandTool` with no beam. Its
// sighting ring lights amber while the seeker growls on a target and green once the server has set the lock, so
// the gunner reads the lock on the tube as well as on the target's box and in the tone.

const ringOff = 0x2b2e27;

export class SeekerView extends HandTool {
  private readonly ring: MeshBasicMaterial;
  private ringState = -1;

  constructor(model: Object3D) {
    super(model, 'Crewmate Seeker', ['Seeker lamp 1', 'Seeker lamp 2', 'Seeker lamp 3'], seekerHead);
    this.ring = (this.own.getObjectByName('Seeker ring') as Mesh).material as MeshBasicMaterial;
  }

  /** Lights the ring for the server's lock: off, amber while it growls on a target, green once locked. */
  showLock(seeker: AircraftSnapshot['seeker']) {
    const state = seeker?.locked ? 2 : seeker?.target ? 1 : 0;
    if (state === this.ringState) return;
    this.ringState = state;
    this.ring.color.setHex(state === 2 ? lampReady : state === 1 ? lampWaiting : ringOff);
  }

  override stow(cockpit: Object3D, clip: Vector3) {
    super.stow(cockpit, clip);
    this.showLock(undefined);
  }

  /**
   * Draws the held Seeker at the grip, `position` and `rotation` in `cockpit`'s frame, and writes the seat-local
   * `ray` for the aim message. With `rotation` null (desktop) the model stays hidden and the ray leaves just below
   * the eye along `pointing`, a world direction.
   */
  drawOwn(cockpit: Object3D, aircraft: Object3D, station: Station, position: Vector3, rotation: Quaternion | null,
    pointing: Vector3, seeker: AircraftSnapshot['seeker']) {
    this.hold(cockpit, aircraft, station, position, rotation, pointing);
    this.showLock(seeker);
  }

  /** The crewmate's Seeker from the latest snapshot, in their hand in the drawn `aircraft`, its ring lit as theirs is. */
  drawMate(aircraft: Object3D, station: Station, seeker: AircraftSnapshot['seeker']) {
    if (!seeker) {
      this.hideMate();
      return;
    }
    this.holdMate(aircraft, station, seeker.ray);
    this.showLock(seeker);
  }
}
