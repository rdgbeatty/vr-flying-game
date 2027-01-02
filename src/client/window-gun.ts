import { type InstancedMesh, type Mesh, type Object3D, Vector3 } from '@iwsdk/core';
import { trims } from '../look/trims.ts';
import { cockingHandle, gunGrip } from '../scene-assets/window-gun.scene-asset.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import { clamp } from '../shared/flight-math.ts';
import type { AimCommand, AircraftSnapshot } from '../shared/protocol.ts';
import { FireTrigger } from './fire-trigger.ts';
import { fit } from './fit.ts';
import { RoundLamps, seatPoint } from './fitting-parts.ts';
import { gestureTargets } from './gesture-targets.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { Haul, type GunControls } from './haul.ts';
import { Lettering } from './lettering.ts';

// The Portside gunner's own gun ([ADR 85](../../docs/adr/85-gunner-stations.md)). The hands hold it by its grips and swing it on
// its pivot. The yellow handle along the cannon loads that when it is hauled back, and both triggers then fire the cannon.
// Pushed forward, the triggers fire the guns again. The plate over the grips says which. The gun itself is part of the
// aircraft, where the crewmate sees it too.

const { aimMount, stations } = aircraftDefinitions.fortress;
const seat = stations.find(({ role }) => role === 'observer')!;
/** The gun's pivot in the gunner's seat, which faces it over the window sill. */
export const gunPivot = (() => {
  const [x, y, z] = aimMount.position, [eyeX, eyeY, eyeZ] = seat.eye;
  return new Vector3(x - eyeX, y - eyeY, z - eyeZ).applyAxisAngle(new Vector3(0, 1, 0), -seat.heading);
})();

const size = 256, high = 98;
const lit = '#7dff8a', dim = '#5d6a60', stopped = '#ff9a80', ground = '#14191a';

export class WindowGun implements GunControls {
  readonly haul = new Haul(cockingHandle.loaded - cockingHandle.guns);
  readonly handle = new Vector3();
  readonly grips = { left: new Vector3(), right: new Vector3() };
  ready = false;
  private readonly root: Object3D;
  private readonly cocking: Object3D;
  private readonly bar: Mesh;
  private readonly barMaterial;
  private readonly gripMeshes: { readonly left: Mesh; readonly right: Mesh };
  private readonly gripMaterial;
  private readonly triggers: { readonly left: FireTrigger; readonly right: FireTrigger };
  private readonly signs: { readonly guns: readonly [Object3D, Object3D]; readonly cannon: readonly [Object3D, Object3D] };
  private readonly rounds = new Lettering(size, 0.094, 8);
  private readonly shells: RoundLamps;
  private shown = '';
  private readonly local = new Vector3();

  constructor(model: Object3D) {
    this.root = model;
    this.root.visible = false;
    this.root.position.copy(gunPivot);
    fit(model, trims.fortress);
    const named = (name: string) => model.getObjectByName(name)!;
    this.cocking = named('Cocking handle');
    this.bar = named('Cocking handle bar') as Mesh;
    this.barMaterial = this.bar.material;
    this.gripMeshes = { left: named('Gun left grip') as Mesh, right: named('Gun right grip') as Mesh };
    this.gripMaterial = this.gripMeshes.left.material;
    this.triggers = { left: new FireTrigger(model, 'Gun left trigger'), right: new FireTrigger(model, 'Gun right trigger') };
    this.signs = { guns: [named('guns on'), named('guns off')], cannon: [named('cannon on'), named('cannon off')] };
    this.shells = new RoundLamps(named('Cannon lamps') as InstancedMesh);
    this.rounds.mesh.name = 'Gun rounds left';
    named('Gun rounds').add(this.rounds.mesh);
    if (import.meta.env?.DEV) {
      for (const side of ['left', 'right'] as const) gestureTargets(this.gripMeshes[side], (add) => add(`grip/gun-${side}`));
      gestureTargets(this.bar, (add) => add('grip/cocking-handle'));
    }
  }

  /** Where a hand is along the handle's slot, which falls as the handle comes back. */
  along(hand: Vector3) { return -this.root.worldToLocal(this.root.parent!.localToWorld(this.local.copy(hand))).z; }

  /** The aim that puts a grip where a hand is, or in line with it from the pivot. */
  bearing(side: 'left' | 'right', hand: Vector3, out: AimCommand) {
    const [away, gy, gz] = gunGrip, gx = side === 'left' ? -away : away;
    const { x, y, z } = this.local.subVectors(hand, gunPivot).setLength(Math.hypot(gx, gy, gz));
    // Tipping carries the grip round in its own plane, and turning then swings it to the side.
    out.pitch = Math.atan2(gy, gz) - Math.asin(clamp(y / Math.hypot(gy, gz), -1, 1));
    out.yaw = Math.atan2(gx, gy * Math.sin(out.pitch) + gz * Math.cos(out.pitch)) - Math.atan2(x, z);
  }

  hide() { this.root.visible = false; }

  /** Turns the gun in the seat, whose frame is `cockpit`, and says when its handle has just locked back or gone forward. */
  move(dt: number, cockpit: Object3D, yaw: number, pitch: number) {
    if (this.root.parent !== cockpit) cockpit.add(this.root);
    this.root.visible = true;
    this.root.rotation.set(pitch, -yaw, 0, 'YXZ');
    const change = this.haul.update(dt);
    this.cocking.position.z = cockingHandle.guns + (cockingHandle.loaded - cockingHandle.guns) * this.haul.travel;
    cockpit.updateWorldMatrix(true, false);
    seatPoint(cockpit, this.bar, this.handle);
    seatPoint(cockpit, this.gripMeshes.left, this.grips.left);
    seatPoint(cockpit, this.gripMeshes.right, this.grips.right);
    return change;
  }

  /** Lights the grips and the handle for the hands near them, and moves the triggers with the fingers on them. */
  showHands(dt: number, handle: HandState, left: HandState, right: HandState, leftFinger: boolean, rightFinger: boolean) {
    this.bar.material = handMaterial(handle, this.barMaterial);
    this.gripMeshes.left.material = handMaterial(left, this.gripMaterial);
    this.gripMeshes.right.material = handMaterial(right, this.gripMaterial);
    const { left: leftTrigger, right: rightTrigger } = this.triggers, guns = !this.haul.open, word = guns ? 'guns' : 'cannon';
    leftTrigger.show(dt, leftFinger, this.ready, word, guns);
    rightTrigger.show(dt, rightFinger, this.ready, word, guns);
  }

  /** Shows what the triggers fire, and what is left of both. They stand up while that would go. `blocked` is the airframe in the way. */
  show({ ammo, readyAt }: NonNullable<AircraftSnapshot['crew']>, tick: number, pilot: boolean, blocked = false) {
    const cannon = this.haul.open, cooling = readyAt.burst > tick;
    this.ready = pilot && !blocked && (cannon ? ammo.burst !== 0 && !cooling : ammo.turret !== 0);
    const { guns, cannon: loaded } = this.signs;
    guns[0].visible = loaded[1].visible = !cannon;
    guns[1].visible = loaded[0].visible = cannon;
    this.shells.show(ammo.burst, cooling ? ammo.burst - 1 : -1);
    const key = `${ammo.turret}${cannon}`;
    if (key === this.shown) return;
    this.shown = key;
    const { rounds } = this;
    rounds.clear(high);
    rounds.box(0, 0, size, high, ground);
    rounds.line(String(ammo.turret), size / 2, high * 0.53, size - 24, 92, 60, ammo.turret ? cannon ? dim : lit : stopped);
    rounds.show();
  }
}
