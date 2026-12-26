import {
  CanvasTexture, IcosahedronGeometry, Mesh, PerspectiveCamera, PlaneGeometry,
  ShaderMaterial, SRGBColorSpace, Vector3, type Object3D, type World,
} from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { wrapAngle } from '../shared/aircraft.ts';
import { clamp } from '../shared/flight-math.ts';
import { aircraftSlots } from '../shared/missions/plan.ts';
import type { GlidePose, StrikeSnapshot } from '../shared/strike.ts';
import { glideFlight } from '../shared/weapons.ts';
import { glideScreenSize } from '../scene-assets/control-panel.scene-asset.ts';
import { pictureTarget } from './picture-target.ts';
import { SnapshotPlayback } from './snapshot-playback.ts';

const bombShape = new IcosahedronGeometry(1, 0).scale(0.36, 0.24, 1.05);
const bombPaint = new PaintMaterial({ color: 0xe3a0ff, emissive: 0x4a2a58 });
const fadeToBlackMs = 100;
const revealMs = 180;
const monitorPeriod = 1000 / 30;

/** The same sight frame marks the centre of the ride view and the monitor feed. */
function sightTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ink = canvas.getContext('2d')!;
  ink.beginPath();
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    ink.moveTo(256 + x * 56, 256 + y * 34);
    ink.lineTo(256 + x * 56, 256 + y * 55);
    ink.lineTo(256 + x * 35, 256 + y * 55);
  }
  ink.moveTo(247, 256);
  ink.lineTo(265, 256);
  ink.moveTo(256, 247);
  ink.lineTo(256, 265);
  ink.strokeStyle = '#07151e';
  ink.lineWidth = 5;
  ink.stroke();
  ink.strokeStyle = '#d3fff8';
  ink.lineWidth = 2.5;
  ink.stroke();
  ink.font = 'bold 22px system-ui';
  ink.textAlign = 'center';
  ink.lineWidth = 4;
  ink.strokeStyle = '#07151e';
  ink.strokeText('GLIDE', 256, 184);
  ink.fillStyle = '#d3fff8';
  ink.fillText('GLIDE', 256, 184);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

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
  turnRate = 0;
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
    this.eye.set(0, 0, -1.6).applyQuaternion(this.mesh.quaternion).add(this.mesh.position);
    this.turnRate = a.turnRate + (b.turnRate - a.turnRate) * alpha;
  }
}

/** Interpolated world models, the ride transition and the gunner's offscreen video pass. */
export class GlideView {
  private readonly world: World;
  private readonly tracks: ReadonlyMap<string, GlideTrack>;
  private readonly target = pictureTarget(512, 512);
  private readonly camera = new PerspectiveCamera(60, 1, 0.1, 5000);
  private readonly sight = sightTexture();
  private readonly rideOverlay = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    depthWrite: false, depthTest: false, transparent: true, toneMapped: false,
    uniforms: { sight: { value: this.sight }, showSight: { value: 0 }, vignette: { value: 0 }, fade: { value: 0 } },
    vertexShader: screenVertex,
    fragmentShader: /* glsl */ `
      uniform sampler2D sight;
      uniform float showSight;
      uniform float vignette;
      uniform float fade;
      varying vec2 screenUv;
      void main() {
        float radius = length(screenUv - 0.5) * 3.5;
        float edges = smoothstep(0.72 - 0.28 * vignette, 1.04, radius) * vignette;
        vec4 frame = texture2D(sight, (screenUv - 0.5) * 3.0 + 0.5);
        frame.a *= showSight;
        float dark = max(edges, fade);
        float alpha = dark + frame.a * (1.0 - dark);
        gl_FragColor = vec4(frame.rgb * frame.a * (1.0 - dark) / max(alpha, 0.001), alpha);
        #include <colorspace_fragment>
      }
    `,
  }));
  readonly monitor = new Mesh(new PlaneGeometry(glideScreenSize, glideScreenSize), new ShaderMaterial({
    toneMapped: false,
    uniforms: { sight: { value: this.sight }, feed: { value: this.target.texture }, live: { value: 0 } },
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
  private nextMonitor = 0;
  private monitorId?: number;
  private switchAt = 0;
  private revealAt = -Infinity;
  private pending = false;
  private ride?: GlideTrack;

  constructor(world: World) {
    this.world = world;
    this.tracks = new Map(aircraftSlots.map((id) => [id, new GlideTrack(world)]));
    this.rideOverlay.name = 'Glide sight and vignette';
    this.rideOverlay.position.z = -0.56;
    this.rideOverlay.renderOrder = 990;
    this.rideOverlay.frustumCulled = false;
    this.rideOverlay.visible = false;
    this.monitor.name = 'Glide monitor display';
    this.monitor.position.z = 0.002;
  }

  receive(strike: StrikeSnapshot | undefined, tick: number, now: number) {
    for (const [aircraftId, track] of this.tracks) {
      track.receive(strike?.glides?.find((pose) => pose.aircraftId === aircraftId), tick, now);
    }
  }

  /** Render the models and switch cameras while the display is black. */
  update(now: number, flight: GlidePose | undefined, ride: boolean, immersive: boolean) {
    for (const track of this.tracks.values()) track.render(now);
    const desired = ride && flight ? this.tracks.get(flight.aircraftId) : undefined;
    const parent = immersive ? this.world.player.head : this.world.camera;
    if (this.rideOverlay.parent !== parent) parent.add(this.rideOverlay);
    if (desired === this.ride) this.pending = false;
    else if (!this.pending) {
      this.pending = true;
      this.switchAt = now + fadeToBlackMs;
    }
    if (this.pending && now >= this.switchAt) {
      this.ride = desired;
      this.pending = false;
      this.revealAt = now;
    }
    const fade = this.pending ? 1 - (this.switchAt - now) / fadeToBlackMs : clamp(1 - (now - this.revealAt) / revealMs, 0, 1);
    const uniforms = this.rideOverlay.material.uniforms;
    uniforms.fade.value = fade;
    uniforms.showSight.value = this.ride ? 1 : 0;
    uniforms.vignette.value = this.ride && immersive ? 0.18 + 0.74 * clamp(this.ride.turnRate / glideFlight.turnRate, 0, 1) : 0;
    this.rideOverlay.visible = Boolean(this.ride || fade > 0);
    return this.ride;
  }

  clear() {
    this.ride = undefined;
    this.pending = false;
    this.revealAt = -Infinity;
    this.rideOverlay.visible = false;
    this.monitorId = undefined;
    this.monitor.material.uniforms.live.value = 0;
  }

  /** In VR the monitor has one squared, mono view. Save the main render state around the offscreen pass. */
  updateMonitor(flight: GlidePose | undefined, now: number, cockpit: Object3D) {
    this.monitor.material.uniforms.live.value = flight && flight.id === this.monitorId ? 1 : 0;
    if (!flight || now < this.nextMonitor) return;
    this.nextMonitor = now + monitorPeriod;
    const track = this.tracks.get(flight.aircraftId)!;
    this.camera.position.copy(track.eye);
    this.camera.quaternion.copy(track.mesh.quaternion);
    const { renderer, scene } = this.world;
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled;
    const shadows = renderer.shadowMap.autoUpdate;
    const visible = cockpit.visible;
    try {
      cockpit.visible = false;
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, this.camera);
      this.monitorId = flight.id;
      this.monitor.material.uniforms.live.value = 1;
    } finally {
      renderer.setRenderTarget(previous, face, level);
      renderer.shadowMap.autoUpdate = shadows;
      renderer.xr.enabled = xr;
      cockpit.visible = visible;
    }
  }
}
