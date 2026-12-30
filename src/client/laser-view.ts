import {
  CanvasTexture, CircleGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry,
  Quaternion, Vector3, type World,
} from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { laserLocal, laserTerrainDistance } from '../shared/laser.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { targetHitDistance } from '../shared/target-hit-volume.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import { laserFlight, standardReach } from '../shared/weapons.ts';
import type { GunTarget } from './gun-aim.ts';
import { cueReady } from './objective-views.ts';
import { sendPicture } from './pictures.ts';
import { SeatRay } from './seat-ray.ts';

// The laser designator's beam ([ADR 63](../../docs/adr/63-gunner-tools.md)) as both crew see it. The gunner's leaves the lens
// of their scope, and a dot marks where it strikes. The pilot sees the same beam and dot, drawn from the snapshot, but only the
// gunner reads the range: the owner keeps the gunner's numbers off the pilot's displays.

const beamRed = 0xff3a2a;
/** The amber of a mark beyond a weapon's reach: the designator's dot and the glide cue. */
export const beyondReach = 0xffb35c;
/** The beam's half-width per metre of length: a cone from the lens, about 0.1° wide seen from behind it. */
const beamSpread = 0.0009;
/** The dot and label keep a constant angular size, sized in metres at this distance, like the gun sight. */
const referenceDistance = 2.8;
const labelStep = 10;
const labels = Array.from({ length: laserFlight.designatorRange / labelStep + 1 }, (_, i) => `${i * labelStep} m`);
/** A range to the gunner, in 10 m steps. */
export const rangeText = (distance: number) => labels[Math.min(labels.length - 1, Math.round(distance / labelStep))];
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
export function laserCue(cast: LaserCast, reach = standardReach.laser) {
  return !cast.struck ? beamRed : cast.distance > reach ? beyondReach : cast.onTarget ? cueReady : 0xffffff;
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
    sendPicture(this.texture);
  }
}

/**
 * "7 LEFT" under the turret sight's ring: the mission's targets left ([ADR 65](../../docs/adr/65-mission-pacing.md)).
 * Redrawn only when the count changes.
 */
export class CountLabel {
  readonly mesh: Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private shown = -1;

  constructor() {
    this.canvas.width = 256;
    this.canvas.height = 64;
    this.texture = new CanvasTexture(this.canvas);
    this.mesh = new Mesh(new PlaneGeometry(0.4, 0.1), new MeshBasicMaterial({
      map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    }));
    this.mesh.name = 'Sight targets left';
    this.mesh.renderOrder = 1001;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  show(left: number) {
    if (left === this.shown) return;
    this.shown = left;
    const context = this.canvas.getContext('2d')!;
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.font = 'bold 50px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineWidth = 8;
    context.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    const text = left === 1 ? '1 LEFT' : `${left} LEFT`;
    context.strokeText(text, 128, 34);
    context.fillStyle = '#ffdf99';
    context.fillText(text, 128, 34);
    sendPicture(this.texture);
  }
}

export class LaserView {
  private readonly ownBeam = new Beam('Own designator');
  private readonly mateBeam = new Beam('Crewmate designator');
  private readonly label = new RangeLabel('Designator range');
  private readonly eye = new Vector3();
  private readonly cameraFacing = new Quaternion();
  private readonly from: Vec3 = [0, 0, 0];
  private readonly heading: Vec3 = [0, 0, 0];
  private readonly scratch: Vec3 = [0, 0, 0];
  private readonly center: Vec3 = [0, 0, 0];
  private readonly head = new Vector3();
  private readonly direction = new Vector3();
  private readonly spot = new Vector3();
  private readonly seatRay = new SeatRay();
  readonly cast: LaserCast = { distance: 0, struck: false, onTarget: false };
  /** The gunner's own beam and dot, which their scope's picture leaves out. */
  readonly beam = this.ownBeam.root;

  constructor(world: World) {
    for (const beam of [this.ownBeam, this.mateBeam]) world.createTransformEntity(beam.root);
    this.ownBeam.root.add(this.label.mesh);
  }

  /** The beam in the seat's frame, for the aim message; `drawOwn` writes it. */
  get ray() { return this.seatRay.ray; }

  hideOwn() { this.ownBeam.hide(); }
  hideMate() { this.mateBeam.hide(); }

  /**
   * Casts the gunner's beam from `lens` along `direction`, both in the world, draws it, and writes its `ray`. The dot is amber
   * beyond `reach`. The range is on the scope, and beside the dot too with `ranged`.
   */
  drawOwn(aircraft: Object3D, station: Station, lens: Vector3, direction: Vector3, terrain: Terrain,
    targets: readonly GunTarget[], camera: Object3D, reach: number, ranged = false) {
    const { from, heading, label, cameraFacing } = this, { dot } = this.ownBeam;
    this.seatRay.write(aircraft, station, lens, direction);
    from[0] = lens.x; from[1] = lens.y; from[2] = lens.z;
    heading[0] = direction.x; heading[1] = direction.y; heading[2] = direction.z;
    const cast = castLaser(from, heading, terrain, targets, this.scratch, this.center, this.cast);
    camera.getWorldPosition(this.eye);
    camera.getWorldQuaternion(cameraFacing);
    this.ownBeam.draw(lens, direction, cast.distance, cast.struck, laserCue(cast, reach), this.eye, cameraFacing);
    label.mesh.visible = ranged && cast.struck;
    if (label.mesh.visible) {
      label.mesh.position.copy(dot.position);
      label.mesh.quaternion.copy(cameraFacing);
      label.mesh.scale.copy(dot.scale);
      label.show(cast.distance, laserCue(cast, reach));
    }
    return cast;
  }

  /** The crewmate's beam from the latest snapshot, in the drawn `aircraft`, to the dot the server found. */
  drawMate(aircraft: Object3D, station: Station, laser: AircraftSnapshot['laser'], camera: Object3D) {
    if (!laser) {
      this.hideMate();
      return;
    }
    const { head, direction, from, heading, spot } = this;
    laserLocal(laser.ray, from, heading);
    // Into the aircraft's frame: turn by the station's heading and offset from its eye.
    aircraft.updateWorldMatrix(true, false);
    direction.set(...heading).applyAxisAngle(vertical, station.heading).transformDirection(aircraft.matrixWorld);
    head.set(...from).applyAxisAngle(vertical, station.heading).add(spot.set(...station.eye)).applyMatrix4(aircraft.matrixWorld);
    camera.getWorldPosition(this.eye);
    camera.getWorldQuaternion(this.cameraFacing);
    const distance = laser.spot ? spot.set(...laser.spot).distanceTo(head) : laserFlight.designatorRange;
    this.mateBeam.draw(head, direction, distance, Boolean(laser.spot), beamRed, this.eye, this.cameraFacing);
    // Point the beam at the dot itself, which the server cast from a pose slightly ahead of the one drawn.
    if (laser.spot) this.mateBeam.root.children[0].quaternion.setFromUnitVectors(vertical, spot.sub(head).normalize());
  }
}
