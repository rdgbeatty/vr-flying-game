import {
  CanvasTexture, CircleGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry,
  Quaternion, Vector3, type World,
} from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { laserLocal, laserTerrainDistance, quantizeLaser, type LaserRay } from '../shared/laser.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { targetHitDistance } from '../shared/target-hit-volume.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import { laserFlight } from '../shared/weapons.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { designatorLens } from '../scene-assets/designator.scene-asset.ts';
import type { GunTarget } from './gun-aim.ts';
import { cueReady } from './objective-views.ts';

// The laser designator ([ADR 63](../../docs/adr/63-gunner-tools.md)) as both crew see it. The gunner's own sits in
// its clip until a hand grabs it; held, its beam leaves the lens along the controller's pointing ray, and a dot with
// the range marks where it strikes. The crewmate's figure holds one with the same beam and dot, drawn from the
// snapshot, but only the gunner reads the range: the owner keeps the gunner's numbers off the pilot's displays.

const beamRed = 0xff3a2a;
/** The amber of a mark beyond a weapon's reach: the designator's dot and the glide cue. */
export const beyondReach = 0xffb35c;
/** The beam's half-width per metre of length: a cone from the lens, about 0.1° wide seen from behind it. */
const beamSpread = 0.0009;
/** The dot and label keep a constant angular size, sized in metres at this distance, like the gun sight. */
const referenceDistance = 2.8;
const labelStep = 10;
const labels = Array.from({ length: laserFlight.designatorRange / labelStep + 1 }, (_, i) => `${i * labelStep} m`);
const minus = new Vector3(0, 0, -1);
const vertical = new Vector3(0, 1, 0);

/** The local cast's result: how far the beam runs, and whether it struck terrain or a live target before its range. */
export interface LaserCast { distance: number; struck: boolean; onTarget: boolean }

/** Casts a beam against the terrain and the live targets, as the server does, out to the designator's range. */
export function castLaser(from: Vec3, direction: Vec3, terrain: Terrain, targets: readonly GunTarget[], scratch: Vec3,
  center: Vec3, out: LaserCast) {
  const range = laserFlight.designatorRange;
  let distance = laserTerrainDistance(terrain, from, direction, range, scratch);
  let onTarget = false;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!target.live) continue;
    center[0] = target.position.x; center[1] = target.position.y; center[2] = target.position.z;
    const near = targetHitDistance(target.volume, center, from, direction, 0, distance);
    if (near < distance) {
      distance = near;
      onTarget = true;
    }
  }
  out.distance = distance;
  out.struck = distance < range;
  out.onTarget = onTarget;
  return out;
}

/** The dot's colour: green on a target within the missile's reach, white on terrain within it, amber beyond it. */
export function laserCue(cast: LaserCast) {
  return !cast.struck ? beamRed : cast.distance > laserFlight.reach ? beyondReach : cast.onTarget ? cueReady : 0xffffff;
}

/** A beam from a lens and the dot where it strikes. */
class Beam {
  readonly root = new Group();
  private readonly cone: Mesh;
  readonly dot: Mesh;
  readonly dotMaterial = new MeshBasicMaterial({
    color: beamRed, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });

  constructor(name: string) {
    this.root.name = name;
    // A unit cone along +Y with its tip at the origin, scaled to the beam's length. Normal blending keeps it red over
    // grass, where an additive red reads as the amber of the beyond-reach cue.
    const geometry = new ConeGeometry(1, 1, 10, 1, true).translate(0, -0.5, 0).rotateX(Math.PI);
    this.cone = new Mesh(geometry, new MeshBasicMaterial({
      color: beamRed, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, fog: false,
    }));
    this.cone.name = `${name} beam`;
    this.cone.frustumCulled = false;
    this.dot = new Mesh(new CircleGeometry(0.014, 14), this.dotMaterial);
    this.dot.name = `${name} dot`;
    this.dot.renderOrder = 1000;
    this.dot.frustumCulled = false;
    this.root.add(this.cone, this.dot);
    this.root.visible = false;
  }

  /** Draws the beam from `from` along `direction` for `distance`, with a dot at its end when it struck. */
  draw(from: Vector3, direction: Vector3, distance: number, struck: boolean, color: number, eye: Vector3, facing: Quaternion) {
    this.root.visible = true;
    this.cone.position.copy(from);
    this.cone.quaternion.setFromUnitVectors(vertical, direction);
    this.cone.scale.set(distance * beamSpread, distance, distance * beamSpread);
    this.dot.visible = struck;
    if (!struck) return;
    this.dot.position.copy(from).addScaledVector(direction, distance);
    this.dot.quaternion.copy(facing);
    this.dot.scale.setScalar(Math.max(0.01, eye.distanceTo(this.dot.position) / referenceDistance));
    this.dotMaterial.color.setHex(color);
  }

  hide() { this.root.visible = false; }
}

/**
 * A range beside a gunner's mark, redrawn only when its 10 m step or colour changes: the designator's dot, and the
 * turret sight's ring. The plane starts just right of the mark it is placed on.
 */
export class RangeLabel {
  readonly mesh: Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private shown = -1;
  private color = -1;

  constructor(name: string) {
    this.canvas.width = 256;
    this.canvas.height = 64;
    this.texture = new CanvasTexture(this.canvas);
    this.mesh = new Mesh(new PlaneGeometry(0.24, 0.06).translate(0.144, 0.03, 0), new MeshBasicMaterial({
      map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    }));
    this.mesh.name = name;
    this.mesh.renderOrder = 1001;
    this.mesh.frustumCulled = false;
  }

  show(distance: number, color: number) {
    const step = Math.min(labels.length - 1, Math.round(distance / labelStep));
    if (step === this.shown && color === this.color) return;
    this.shown = step;
    this.color = color;
    const context = this.canvas.getContext('2d')!;
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.font = 'bold 52px system-ui, sans-serif';
    context.textBaseline = 'middle';
    context.lineWidth = 8;
    context.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    context.strokeText(labels[step], 6, 34);
    context.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    context.fillText(labels[step], 6, 34);
    this.texture.needsUpdate = true;
  }
}

export class LaserView {
  /** The gunner's own designator, in its clip or their hand. */
  private readonly own: Object3D;
  /** The one the crewmate's figure holds. */
  private readonly mate: Object3D;
  private readonly ownBeam = new Beam('Own designator');
  private readonly mateBeam = new Beam('Crewmate designator');
  private readonly label = new RangeLabel('Designator range');
  private readonly lens = new Vector3();
  private readonly direction = new Vector3();
  private readonly eye = new Vector3();
  private readonly facing = new Quaternion();
  private readonly seatOrigin = new Vector3();
  private readonly seatInverse = new Quaternion();
  private readonly local = new Vector3();
  private readonly localDirection = new Vector3();
  private readonly from: Vec3 = [0, 0, 0];
  private readonly aim: Vec3 = [0, 0, 0];
  private readonly scratch: Vec3 = [0, 0, 0];
  private readonly center: Vec3 = [0, 0, 0];
  private readonly spot = new Vector3();
  readonly cast: LaserCast = { distance: 0, struck: false, onTarget: false };
  /** The held designator's beam, seat-local for the aim message; set by `drawOwn`. */
  readonly ray: LaserRay = [0, 0, 0, 0, 0, -1000];
  /** The gunner's lamps for the missiles left, lit green, and amber while one cools or flies. */
  private readonly lamps: MeshBasicMaterial[] = [];
  private lampState = -1;

  constructor(world: World, model: Object3D) {
    // One draw per material; the lamps stay separate so they can light.
    mergeByMaterial(model, (node) => Boolean(node.userData.lamp));
    this.own = model;
    this.own.visible = false;
    for (const index of [1, 2]) {
      const lamp = model.getObjectByName(`Designator lamp ${index}`) as Mesh<PlaneGeometry, MeshBasicMaterial>;
      lamp.material = lamp.material.clone();
      this.lamps.push(lamp.material);
    }
    this.mate = model.clone();
    this.mate.name = 'Crewmate designator';
    this.mate.visible = false;
    for (const beam of [this.ownBeam, this.mateBeam]) world.createTransformEntity(beam.root);
    this.ownBeam.root.add(this.label.mesh);
  }

  /** Hangs the gunner's designator in its clip, seat-local in `cockpit`, pointing forward and down. */
  stow(cockpit: Object3D, clip: Vector3) {
    if (this.own.parent !== cockpit) cockpit.add(this.own);
    this.own.visible = true;
    this.own.position.copy(clip);
    this.own.rotation.set(-0.9, 0, 0);
    this.ownBeam.hide();
  }

  /** Lights one lamp for each missile left; the next one shows amber while it cannot launch yet. */
  showRounds(rounds: number, waiting: boolean) {
    const state = rounds * 2 + Number(waiting);
    if (state === this.lampState) return;
    this.lampState = state;
    for (let i = 0; i < this.lamps.length; i++) {
      this.lamps[i].color.setHex(i < rounds ? waiting && i === rounds - 1 ? 0xffb35c : 0x7dff8a : 0x2b2e27);
    }
  }

  /** Hides the gunner's designator: a seat without one, or a view from outside the cabin. */
  hideOwn() {
    this.own.visible = false;
    this.ownBeam.hide();
  }

  /**
   * Draws the held designator at the grip, `position` and `rotation` in `cockpit`'s frame, and its beam, and
   * writes the seat-local `ray` for the aim message. With `rotation` null (desktop) the model stays hidden and
   * the beam leaves just below the eye along `pointing`, a world direction. Returns the local cast.
   */
  drawOwn(cockpit: Object3D, aircraft: Object3D, station: Station, position: Vector3, rotation: Quaternion | null,
    pointing: Vector3, terrain: Terrain, targets: readonly GunTarget[], camera: Object3D) {
    const { lens, direction } = this;
    cockpit.updateWorldMatrix(true, false);
    aircraft.updateWorldMatrix(true, false);
    if (rotation) {
      if (this.own.parent !== cockpit) cockpit.add(this.own);
      this.own.visible = true;
      this.own.position.copy(position);
      this.own.quaternion.copy(rotation);
      this.own.updateMatrixWorld(true);
      lens.set(...designatorLens).applyMatrix4(this.own.matrixWorld);
      direction.copy(minus).applyQuaternion(this.own.getWorldQuaternion(this.facing));
    } else {
      this.own.visible = false;
      lens.copy(position).applyMatrix4(cockpit.matrixWorld);
      direction.copy(pointing);
    }
    const { from, aim } = this;
    from[0] = lens.x; from[1] = lens.y; from[2] = lens.z;
    aim[0] = direction.x; aim[1] = direction.y; aim[2] = direction.z;
    const cast = castLaser(from, aim, terrain, targets, this.scratch, this.center, this.cast);
    camera.getWorldPosition(this.eye);
    camera.getWorldQuaternion(this.facing);
    const color = laserCue(cast);
    this.ownBeam.draw(lens, direction, cast.distance, cast.struck, color, this.eye, this.facing);
    this.label.mesh.visible = cast.struck;
    if (cast.struck) {
      this.label.mesh.position.copy(this.ownBeam.dot.position);
      this.label.mesh.quaternion.copy(this.facing);
      this.label.mesh.scale.copy(this.ownBeam.dot.scale);
      this.label.show(cast.distance, color);
    }
    // Seat-local against the airframe, as the crew poses are, so riding the turret does not skew it.
    this.seatOrigin.set(...station.eye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.seatInverse.setFromAxisAngle(vertical, station.heading).premultiply(aircraft.quaternion).invert();
    this.local.copy(lens).sub(this.seatOrigin).applyQuaternion(this.seatInverse);
    this.localDirection.copy(direction).applyQuaternion(this.seatInverse);
    quantizeLaser(this.local.x, this.local.y, this.local.z, this.localDirection.x, this.localDirection.y,
      this.localDirection.z, this.ray);
    return cast;
  }

  /**
   * The crewmate's designator from the latest snapshot: the model at their lens in the drawn `aircraft`, the beam
   * to the dot the server found, and no range.
   */
  drawMate(aircraft: Object3D, station: Station, laser: AircraftSnapshot['laser'], camera: Object3D) {
    if (!laser) {
      this.hideMate();
      return;
    }
    if (this.mate.parent !== aircraft) aircraft.add(this.mate);
    aircraft.updateWorldMatrix(true, false);
    const { from, aim } = this;
    laserLocal(laser.ray, from, aim);
    // Into the aircraft's frame: turn by the station's heading and offset from its eye.
    this.direction.set(aim[0], aim[1], aim[2]).applyAxisAngle(vertical, station.heading);
    this.lens.set(from[0], from[1], from[2]).applyAxisAngle(vertical, station.heading).add(this.local.set(...station.eye));
    this.mate.visible = true;
    this.mate.quaternion.setFromUnitVectors(minus, this.direction);
    this.mate.position.set(...designatorLens).negate().applyQuaternion(this.mate.quaternion).add(this.lens);
    this.lens.applyMatrix4(aircraft.matrixWorld);
    this.direction.transformDirection(aircraft.matrixWorld);
    camera.getWorldPosition(this.eye);
    camera.getWorldQuaternion(this.facing);
    let distance = laserFlight.designatorRange;
    if (laser.spot) distance = this.spot.set(...laser.spot).distanceTo(this.lens);
    this.mateBeam.draw(this.lens, this.direction, distance, Boolean(laser.spot), beamRed, this.eye, this.facing);
    // Point the beam at the dot itself, which the server cast from a pose slightly ahead of the one drawn.
    if (laser.spot) this.mateBeam.root.children[0].quaternion.setFromUnitVectors(vertical, this.spot.sub(this.lens).normalize());
  }

  hideMate() {
    this.mate.visible = false;
    this.mateBeam.hide();
  }
}
