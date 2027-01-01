import {
  Euler, IcosahedronGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type Object3D,
  type World,
} from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { wrapAngle } from '../shared/aircraft.ts';
import { clamp } from '../shared/flight-math.ts';
import { aircraftSlots } from '../shared/missions/plan.ts';
import type { GlidePose, StrikeSnapshot } from '../shared/strike.ts';
import { glideFlight } from '../shared/weapons.ts';
import { face } from '../scene-assets/fittings.ts';
import { visorScreen } from '../scene-assets/bomb-station.scene-asset.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import type { GunTarget } from './gun-aim.ts';
import { castLaser, type LaserCast } from './laser-view.ts';
import { drawPicture, pictureTarget } from './picture-target.ts';
import { SnapshotPlayback } from './snapshot-playback.ts';
import { StrikeReplay } from './strike-replay.ts';
import { ViewCheck } from './view-check.ts';

/** How far the gunner's view is ahead of the middle of the bomb. */
const eyeAhead = 1.6;
const bombShape = new IcosahedronGeometry(1, 0).scale(0.36, 0.24, 1.05);
const bombPaint = new PaintMaterial({ color: 0xe3a0ff, emissive: 0x4a2a58 });
const fadeToBlackMs = 100;
const revealMs = 180;
const monitorPeriod = 1000 / 30;
/** How much the screen shows, in degrees from top to bottom: from the bomb, and of its hit from farther away. */
const bombFov = 46, strikeFov = 34;

/** Where the gunner looks from: their seat, the bomb, or beside what it hit. */
export type GlidePlace = 'seat' | 'bomb' | 'strike';

const screenVertex = /* glsl */ `
  varying vec2 screenUv;
  void main() {
    screenUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

class GlideTrack {
  readonly mesh = new Mesh(bombShape, bombPaint);
  readonly eye = new Vector3();
  private readonly end = new Vector3();
  private readonly playback = new SnapshotPlayback<GlidePose>();

  constructor(world: World) {
    this.mesh.name = 'Flown Glide bomb';
    this.mesh.visible = false;
    world.createTransformEntity(this.mesh);
  }

  receive(pose: GlidePose | undefined, tick: number, now: number) {
    this.mesh.visible = Boolean(pose);
    if (pose) this.playback.receive(pose, tick, now, this.playback.latest?.id === pose.id);
    else this.playback.clear();
  }

  render(now: number) {
    if (!this.mesh.visible) return;
    this.playback.advance(now);
    const { from, to, alpha } = this.playback;
    const a = from!, b = to!;
    this.mesh.position.set(...a.position).lerp(this.end.set(...b.position), alpha);
    const yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * alpha;
    const pitch = a.pitch + (b.pitch - a.pitch) * alpha;
    this.mesh.rotation.set(pitch, -yaw, 0, 'YXZ');
    this.eye.set(0, 0, -eyeAhead).applyQuaternion(this.mesh.quaternion).add(this.mesh.position);
  }
}

/** Interpolated world models, the way into the bomb and back, and the picture in the gunner's visor. */
export class GlideView {
  private readonly world: World;
  private readonly tracks: ReadonlyMap<string, GlideTrack>;
  private readonly target = pictureTarget(768, 465);
  private readonly camera = new PerspectiveCamera(bombFov, visorScreen[0] / visorScreen[1], 0.1, 5000);
  /** Black over the view while it moves from one place to another. */
  private readonly shade = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial({
    color: 0, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  }));
  readonly monitor = new Mesh(face(visorScreen[0], visorScreen[1], 7), new ShaderMaterial({
    toneMapped: false,
    uniforms: { feed: { value: this.target.texture }, live: { value: 0 } },
    vertexShader: screenVertex,
    fragmentShader: /* glsl */ `
      uniform sampler2D feed;
      uniform float live;
      varying vec2 screenUv;
      void main() {
        vec3 video = mix(vec3(0.007, 0.019, 0.024), sRGBTransferEOTF(texture2D(feed, screenUv)).rgb, live);
        gl_FragColor = vec4(video, 1.0);
        #include <colorspace_fragment>
      }
    `,
  }));
  private readonly inView = new ViewCheck();
  private nextMonitor = 0;
  /** Whether the picture is of what the screen should show now. */
  private pictured = false;
  private warmed = false;
  private switchAt = 0;
  private revealAt = -Infinity;
  private pending = false;
  place: GlidePlace = 'seat';
  /** The last of the gunner's bomb, and what it did. */
  readonly replay: StrikeReplay;
  /** The view from the gunner's bomb: the one that flies, or the next one on its rack. */
  readonly eye = new Vector3();
  readonly turn = new Quaternion();
  /** The way it points: to the right of north and up, in radians. */
  bearing = 0;
  climb = 0;
  private readonly rack = new Vector3();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private readonly ahead = new Vector3();
  private readonly from: Vec3 = [0, 0, 0];
  private readonly way: Vec3 = [0, 0, 0];
  private readonly scratch: Vec3 = [0, 0, 0];
  private readonly center: Vec3 = [0, 0, 0];
  private readonly cast: LaserCast = { distance: 0, struck: false, onTarget: false };

  constructor(world: World) {
    this.world = world;
    this.tracks = new Map(aircraftSlots.map((id) => [id, new GlideTrack(world)]));
    this.replay = new StrikeReplay(world, new Mesh(bombShape, bombPaint));
    this.shade.name = 'Bomb view shade';
    this.shade.position.z = -0.56;
    this.shade.renderOrder = 990;
    this.shade.frustumCulled = false;
    this.shade.visible = false;
    this.monitor.name = 'Glide monitor display';
  }

  receive(strike: StrikeSnapshot | undefined, tick: number, now: number) {
    for (const [aircraftId, track] of this.tracks) {
      track.receive(strike?.glides?.find((pose) => pose.aircraftId === aircraftId), tick, now);
    }
  }

  /** Renders the models, and moves the viewer to the place they want to be in while the display is black. */
  update(now: number, flight: GlidePose | undefined, wanted: GlidePlace, immersive: boolean) {
    for (const track of this.tracks.values()) track.render(now);
    const track = flight && this.tracks.get(flight.aircraftId);
    if (track) {
      this.eye.copy(track.eye);
      this.turn.copy(track.mesh.quaternion);
      this.bearing = -track.mesh.rotation.y;
      this.climb = track.mesh.rotation.x;
    }
    const { shade } = this, parent = immersive ? this.world.player.head : this.world.camera;
    if (shade.parent !== parent) parent.add(shade);
    if (wanted === this.place) this.pending = false;
    else if (!this.pending) {
      this.pending = true;
      this.switchAt = now + fadeToBlackMs;
    }
    if (this.pending && now >= this.switchAt) {
      this.place = wanted;
      this.pending = false;
      this.revealAt = now;
    }
    const fade = this.pending ? 1 - (this.switchAt - now) / fadeToBlackMs : clamp(1 - (now - this.revealAt) / revealMs, 0, 1);
    shade.material.opacity = fade;
    shade.visible = fade > 0;
    return this.place;
  }

  /** Looks from the next bomb on its rack under `aircraft`, the way the room will send it: along the nose, and no higher than level. */
  hang(aircraft: Object3D) {
    const { x, y, z } = this.ahead.set(0, 0, -1).applyQuaternion(aircraft.quaternion);
    const pitch = clamp(Math.atan2(y, Math.hypot(x, z)), glideFlight.minPitch, 0);
    this.bearing = Math.atan2(x, -z);
    this.climb = pitch;
    this.turn.setFromEuler(this.angles.set(pitch, -this.bearing, 0));
    this.rack.set(...glideFlight.launch).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.eye.set(0, 0, -eyeAhead).applyQuaternion(this.turn).add(this.rack);
  }

  /** How far it is to what the bomb points at, in metres, or undefined for open sky and far-off sea. */
  distance(terrain: Terrain, targets: readonly GunTarget[]) {
    this.eye.toArray(this.from);
    this.ahead.set(0, 0, -1).applyQuaternion(this.turn).toArray(this.way);
    const { distance, struck } = castLaser(this.from, this.way, terrain, targets, this.scratch, this.center, this.cast);
    return struck ? distance : undefined;
  }

  clear() {
    this.pending = false;
    this.place = 'seat';
    this.revealAt = -Infinity;
    this.shade.visible = false;
    this.pictured = false;
    this.monitor.material.uniforms.live.value = 0;
  }

  /**
   * Draws the view from the bomb, or of its hit, in the visor while it is `wanted`, 30 times a second at most and only while the visor is in
   * view. `hidden` is what the picture leaves out. The first call for a seat draws one picture early, so its shaders are
   * built before the gunner first pulls the station down.
   */
  updateMonitor(now: number, wanted: boolean, hidden: readonly Object3D[]) {
    const live = this.monitor.material.uniforms.live;
    if (!wanted) this.pictured = false;
    live.value = this.pictured ? 1 : 0;
    if (this.warmed && (!wanted || now < this.nextMonitor || !this.inView.sees(this.world.camera, this.monitor, visorScreen[0] * 0.6))) return;
    this.nextMonitor = now + monitorPeriod;
    const { replay, camera } = this, from = replay.running ? replay : this, fov = replay.running ? strikeFov : bombFov;
    camera.position.copy(from.eye);
    camera.quaternion.copy(from.turn);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const draw = () => drawPicture(this.world, this.target, camera, hidden);
    if (this.warmed) draw(); else replay.warm(draw);
    this.warmed = true;
    this.pictured = wanted;
    live.value = wanted ? 1 : 0;
  }
}
