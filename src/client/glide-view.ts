import {
  Euler, IcosahedronGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type Object3D,
  type Texture, type World,
} from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { wrapAngle } from '../shared/aircraft.ts';
import { clamp } from '../shared/flight-math.ts';
import { aircraftSlots } from '../shared/missions/plan.ts';
import type { GlidePose, StrikeSnapshot } from '../shared/strike.ts';
import { glideFlight } from '../shared/weapons.ts';
import { glideScreenSize } from '../scene-assets/glide-console.scene-asset.ts';
import { drawPicture, pictureTarget } from './picture-target.ts';
import { SnapshotPlayback } from './snapshot-playback.ts';
import { ViewCheck } from './view-check.ts';

/** How far the gunner's view is ahead of the middle of the bomb. */
const eyeAhead = 1.6;
const bombShape = new IcosahedronGeometry(1, 0).scale(0.36, 0.24, 1.05);
const bombPaint = new PaintMaterial({ color: 0xe3a0ff, emissive: 0x4a2a58 });
const fadeToBlackMs = 100;
const revealMs = 180;
const monitorPeriod = 1000 / 30;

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

/** Interpolated world models, the way into the bomb and back, and the picture on the gunner's console. */
export class GlideView {
  private readonly world: World;
  private readonly tracks: ReadonlyMap<string, GlideTrack>;
  private readonly target = pictureTarget(512, 512);
  private readonly camera = new PerspectiveCamera(60, 1, 0.1, 5000);
  /** Black over the view while it moves between the seat and the bomb. */
  private readonly shade = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial({
    color: 0, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  }));
  readonly monitor = new Mesh(new PlaneGeometry(glideScreenSize, glideScreenSize), new ShaderMaterial({
    toneMapped: false,
    uniforms: { sight: { value: null as Texture | null }, feed: { value: this.target.texture }, live: { value: 0 } },
    vertexShader: screenVertex,
    fragmentShader: /* glsl */ `
      uniform sampler2D sight;
      uniform sampler2D feed;
      uniform float live;
      varying vec2 screenUv;
      void main() {
        vec3 video = mix(vec3(0.007, 0.019, 0.024), sRGBTransferEOTF(texture2D(feed, screenUv)).rgb, live);
        vec4 frame = texture2D(sight, screenUv);
        gl_FragColor = vec4(mix(video, frame.rgb, frame.a * (0.28 + 0.72 * live)), 1.0);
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
  /** Whether the viewer is in the bomb rather than their seat. */
  riding = false;
  /** The view from the gunner's bomb: the one that flies, or the next one on its rack. */
  readonly eye = new Vector3();
  readonly turn = new Quaternion();
  private readonly rack = new Vector3();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');

  /** `sight` marks the way the bomb flies. */
  constructor(world: World, sight: Texture) {
    this.world = world;
    this.tracks = new Map(aircraftSlots.map((id) => [id, new GlideTrack(world)]));
    this.shade.name = 'Bomb view shade';
    this.shade.position.z = -0.56;
    this.shade.renderOrder = 990;
    this.shade.frustumCulled = false;
    this.shade.visible = false;
    this.monitor.material.uniforms.sight.value = sight;
    this.monitor.name = 'Glide monitor display';
  }

  receive(strike: StrikeSnapshot | undefined, tick: number, now: number) {
    for (const [aircraftId, track] of this.tracks) {
      track.receive(strike?.glides?.find((pose) => pose.aircraftId === aircraftId), tick, now);
    }
  }

  /** Renders the models, and moves the viewer into the bomb while they want to `ride`, and back, while the display is black. */
  update(now: number, flight: GlidePose | undefined, ride: boolean, immersive: boolean) {
    for (const track of this.tracks.values()) track.render(now);
    const track = flight && this.tracks.get(flight.aircraftId);
    if (track) {
      this.eye.copy(track.eye);
      this.turn.copy(track.mesh.quaternion);
    }
    const { shade } = this, parent = immersive ? this.world.player.head : this.world.camera;
    if (shade.parent !== parent) parent.add(shade);
    if (ride === this.riding) this.pending = false;
    else if (!this.pending) {
      this.pending = true;
      this.switchAt = now + fadeToBlackMs;
    }
    if (this.pending && now >= this.switchAt) {
      this.riding = ride;
      this.pending = false;
      this.revealAt = now;
    }
    const fade = this.pending ? 1 - (this.switchAt - now) / fadeToBlackMs : clamp(1 - (now - this.revealAt) / revealMs, 0, 1);
    shade.material.opacity = fade;
    shade.visible = fade > 0;
    return this.riding;
  }

  /** Looks from the next bomb on its rack under `aircraft`, the way the room will send it: along `direction`, the guns' line. */
  hang(aircraft: Object3D, { x, y, z }: Vector3) {
    const pitch = clamp(Math.atan2(y, Math.hypot(x, z)), glideFlight.minPitch, 0);
    this.turn.setFromEuler(this.angles.set(pitch, -Math.atan2(x, -z), 0));
    this.rack.set(...glideFlight.launch).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    this.eye.set(0, 0, -eyeAhead).applyQuaternion(this.turn).add(this.rack);
  }

  clear() {
    this.riding = this.pending = false;
    this.revealAt = -Infinity;
    this.shade.visible = false;
    this.pictured = false;
    this.monitor.material.uniforms.live.value = 0;
  }

  /**
   * Draws the view from the bomb on the console's screen while it is `wanted`, 30 times a second at most and only while the
   * screen is in view. `hidden` is what the picture leaves out. The first call for a seat draws one picture early, so its
   * shaders are built before the gunner first turns the key.
   */
  updateMonitor(now: number, wanted: boolean, hidden: readonly Object3D[]) {
    const live = this.monitor.material.uniforms.live;
    if (!wanted) this.pictured = false;
    live.value = this.pictured ? 1 : 0;
    if (this.warmed && (!wanted || now < this.nextMonitor || !this.inView.sees(this.world.camera, this.monitor, glideScreenSize * 0.75))) return;
    this.warmed = true;
    this.nextMonitor = now + monitorPeriod;
    this.camera.position.copy(this.eye);
    this.camera.quaternion.copy(this.turn);
    drawPicture(this.world, this.target, this.camera, hidden);
    this.pictured = wanted;
    live.value = wanted ? 1 : 0;
  }
}
