import { Mesh, MeshBasicMaterial, Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { laserLocal, quantizeLaser, type LaserRay } from '../shared/laser.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';

// A gunner's handheld tool ([ADR 63](../../docs/adr/63-gunner-tools.md)), the laser designator or the Seeker, as both
// crew see it. The gunner's own hangs in its clip until a hand takes it, then points along the controller's ray from
// the grip; the tool's ray goes to the server seat-local. The crewmate's figure holds one drawn from the snapshot.

const minus = new Vector3(0, 0, -1);
const vertical = new Vector3(0, 1, 0);
export const lampOff = 0x2b2e27;
export const lampReady = 0x7dff8a;
export const lampWaiting = 0xffb35c;

export class HandTool {
  /** The gunner's own tool, in its clip or their hand. */
  protected readonly own: Object3D;
  /** The one the crewmate's figure holds. */
  protected readonly mate: Object3D;
  /** Where the tool's ray starts in the world, and the way it points: set by `hold` and `holdMate`. */
  protected readonly head = new Vector3();
  protected readonly direction = new Vector3();
  private readonly facing = new Quaternion();
  private readonly seatOrigin = new Vector3();
  private readonly seatInverse = new Quaternion();
  private readonly local = new Vector3();
  private readonly localDirection = new Vector3();
  private readonly from: Vec3 = [0, 0, 0];
  private readonly aim: Vec3 = [0, 0, 0];
  /** The held tool's ray, seat-local for the aim message; set by `hold`. */
  readonly ray: LaserRay = [0, 0, 0, 0, 0, -1000];
  /** The lamps for the missiles left, lit green, and amber while one cools or flies. */
  private readonly lamps: MeshBasicMaterial[];
  private readonly headOffset: readonly [number, number, number];
  private lampState = -1;

  /**
   * `model` is the tool's prototype with its origin at the grip, pointing along -Z, and its ray starting at
   * `headOffset`. Nodes marked `userData.lamp` keep their own materials so they can light, and those marked
   * `userData.moving` stay unmerged so they can move; `lampNames` are the missile lamps in order.
   */
  constructor(model: Object3D, mateName: string, lampNames: readonly string[], headOffset: readonly [number, number, number]) {
    this.headOffset = headOffset;
    // One draw per material; the lamps stay separate so they can light.
    mergeByMaterial(model, (node) => Boolean(node.userData.lamp || node.userData.moving));
    model.traverse((node) => {
      if (node.userData.lamp && node instanceof Mesh) node.material = (node.material as MeshBasicMaterial).clone();
    });
    this.lamps = lampNames.map((name) => (model.getObjectByName(name) as Mesh).material as MeshBasicMaterial);
    this.own = model;
    this.own.visible = false;
    // The crewmate's copy shares the lit materials: a client draws only one of the two.
    this.mate = model.clone();
    this.mate.name = mateName;
    this.mate.visible = false;
  }

  /** Hangs the gunner's tool in its clip, seat-local in `cockpit`, pointing forward and down. */
  stow(cockpit: Object3D, clip: Vector3) {
    if (this.own.parent !== cockpit) cockpit.add(this.own);
    this.own.visible = true;
    this.own.position.copy(clip);
    this.own.rotation.set(-0.9, 0, 0);
  }

  /** Lights one lamp for each missile left; the next one shows amber while it cannot launch yet. */
  showRounds(rounds: number, waiting: boolean) {
    const state = rounds * 2 + Number(waiting);
    if (state === this.lampState) return;
    this.lampState = state;
    for (let i = 0; i < this.lamps.length; i++) {
      this.lamps[i].color.setHex(i < rounds ? waiting && i === rounds - 1 ? lampWaiting : lampReady : lampOff);
    }
  }

  /** Hides the gunner's tool: a seat without one, or a view from outside the cabin. */
  hideOwn() { this.own.visible = false; }

  hideMate() { this.mate.visible = false; }

  /**
   * Puts the held tool at the grip, `position` and `rotation` in `cockpit`'s frame, sets `head` and `direction`
   * in the world, and writes the seat-local `ray`. With `rotation` null (desktop) the model stays hidden and the
   * ray leaves `position` along `pointing`, a world direction.
   */
  protected hold(cockpit: Object3D, aircraft: Object3D, station: Station, position: Vector3, rotation: Quaternion | null,
    pointing: Vector3) {
    const { head, direction } = this;
    cockpit.updateWorldMatrix(true, false);
    aircraft.updateWorldMatrix(true, false);
    if (rotation) {
      if (this.own.parent !== cockpit) cockpit.add(this.own);
      this.own.visible = true;
      this.own.position.copy(position);
      this.own.quaternion.copy(rotation);
      this.own.updateMatrixWorld(true);
      head.set(...this.headOffset).applyMatrix4(this.own.matrixWorld);
      direction.copy(minus).applyQuaternion(this.own.getWorldQuaternion(this.facing));
    } else {
      this.own.visible = false;
      head.copy(position).applyMatrix4(cockpit.matrixWorld);
      direction.copy(pointing);
    }
    this.writeRay(aircraft, station);
  }

  /** Writes `head` and `direction` as the seat-local `ray`: against the airframe, as the crew poses are, so riding the turret does not skew it. */
  protected writeRay(aircraft: Object3D, station: Station) {
    const { head, direction } = this;
    this.seatOrigin.set(...station.eye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.seatInverse.setFromAxisAngle(vertical, station.heading).premultiply(aircraft.quaternion).invert();
    this.local.copy(head).sub(this.seatOrigin).applyQuaternion(this.seatInverse);
    this.localDirection.copy(direction).applyQuaternion(this.seatInverse);
    quantizeLaser(this.local.x, this.local.y, this.local.z, this.localDirection.x, this.localDirection.y,
      this.localDirection.z, this.ray);
  }

  /** Puts the crewmate's tool along their seat-local `ray` in the drawn `aircraft`, and sets `head` and `direction`. */
  protected holdMate(aircraft: Object3D, station: Station, ray: LaserRay) {
    if (this.mate.parent !== aircraft) aircraft.add(this.mate);
    aircraft.updateWorldMatrix(true, false);
    const { from, aim } = this;
    laserLocal(ray, from, aim);
    // Into the aircraft's frame: turn by the station's heading and offset from its eye.
    this.direction.set(aim[0], aim[1], aim[2]).applyAxisAngle(vertical, station.heading);
    this.head.set(from[0], from[1], from[2]).applyAxisAngle(vertical, station.heading).add(this.local.set(...station.eye));
    this.mate.visible = true;
    this.mate.quaternion.setFromUnitVectors(minus, this.direction);
    this.mate.position.set(...this.headOffset).negate().applyQuaternion(this.mate.quaternion).add(this.head);
    this.head.applyMatrix4(aircraft.matrixWorld);
    this.direction.transformDirection(aircraft.matrixWorld);
  }
}
