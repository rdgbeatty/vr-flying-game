import type { Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { glideStickHead, glideStickLean } from '../scene-assets/glide-stick.scene-asset.ts';
import { HandTool } from './hand-tool.ts';

// The glide stick ([ADR 63](../../docs/adr/63-gunner-tools.md)) as the gunner sees it: a `HandTool` that sends no ray.
// Holding it selects the glide bomb, its trigger launches at the turret's lock, and tilting it steers the bomb. Its
// joystick leans the way the bomb is steered. The pilot never sees it: the Bulwark's nose sits under their panel.

export class GlideStickView extends HandTool {
  private readonly lever: Object3D;

  constructor(model: Object3D) {
    super(model, 'Crewmate glide stick', ['Glide lamp 1', 'Glide lamp 2', 'Glide lamp 3'], glideStickHead);
    this.lever = this.own.getObjectByName('Glide stick lever')!;
  }

  override stow(cockpit: Object3D, clip: Vector3) {
    super.stow(cockpit, clip);
    this.lever.rotation.set(0, 0, 0);
  }

  /**
   * Draws the held glide stick at the grip, `position` and `rotation` in `cockpit`'s frame, its joystick leaning with
   * `steering`, the glide command while a bomb flies.
   */
  drawOwn(cockpit: Object3D, aircraft: Object3D, station: Station, position: Vector3, rotation: Quaternion,
    steering: AimCommand) {
    this.hold(cockpit, aircraft, station, position, rotation, position);
    this.lever.rotation.set(steering.pitch * glideStickLean, 0, -steering.yaw * glideStickLean);
  }
}
