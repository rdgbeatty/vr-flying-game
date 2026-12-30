import {
  CircleGeometry, Color, type InstancedMesh, Matrix4, Mesh, type MeshBasicMaterial, type Object3D, PerspectiveCamera, Quaternion, ShaderMaterial,
  Vector2, Vector3, type World,
} from '@iwsdk/core';
import type { Trim } from '../look/trims.ts';
import { blockTilt, eyeGlass, eyeLamps, eyeTurn } from '../scene-assets/seeker-eye.scene-asset.ts';
import { clamp, radians } from '../shared/flight-math.ts';
import type { Station } from '../shared/aircraft.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { fit } from './fit.ts';
import { FireButton, lampReady, lampWaiting, RoundLamps, seatPoint } from './fitting-parts.ts';
import { gestureTargets } from './gesture-targets.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { Haul, type SeekerControls } from './haul.ts';
import { Lettering, outlinedSign } from './lettering.ts';
import { drawPicture, pictureTarget } from './picture-target.ts';
import type { LaunchFacts } from './scope-launch.ts';
import { SeatRay } from './seat-ray.ts';
import { LockProgress, seekerState, type SeekerState } from './seeker-lock.ts';
import { ViewCheck } from './view-check.ts';

// A gunner's Seeker ([ADR 85](../../docs/adr/85-gunner-stations.md)), on the yoke of the Bulwark's turret and on the Kestrel's
// dash. A hand lifts its eye off the FIRE button, and it wakes. It looks along the guns until it has a target, and then at that,
// so the guns are free again once it locks. The picture on its back shows what it sees.

/** What the eye is on. `at` is in the world. */
interface SeekerSight { readonly at: Vector3; distance: number; name: string }

/** How far the eye turns to follow its target, so that the picture on its back stays in sight, in radians. */
const furthest = 0.55;
/** How much of the world the picture frames at the target, in metres, as a lock builds and once it is set. */
const tracked = 48, building = 21, locked = 17;
const closest = radians(1.8), widest = radians(12), searching = radians(11);
/** How high the handle is over the hinge, in metres. */
const handleRise = { shut: -0.104, open: 0.172 } as const;
const underEye = new Vector3(0.09, -0.14, -0.28);
const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const picturePeriod = 1000 / 30;
/** How long a pressed key stays in, and how long the picture says AWAY, in seconds. */
const keyPress = 0.14, awayTime = 1.4;
const turnRate = 9;

const size = 320, ground = '#0d181c', good = '#7dff8a', caution = '#ffab4a', stopped = '#ff9a80', white = '#fff6df', dark = '#0c140d', edge = '#07151e';
const unlit = 0x3a3226;
const words: Record<SeekerState, readonly [text: string, band: string, ink: string]> = {
  ready: ['LOCKED', good, dark], tracking: ['LOCKING', caution, dark], far: ['TOO FAR', ground, caution], searching: ['ON GUNS', ground, white],
  'no-pilot': ['NO PILOT', ground, caution], empty: ['EMPTY', ground, stopped], cooling: ['WAIT', ground, caution],
};
const signs = { lit: 0xffffff, resting: 0x6d695b, near: 0xb0a890 } as const;
const shade = new Color();

export class SeekerEye implements SeekerControls {
  readonly haul = new Haul(1);
  readonly handle = new Vector3();
  readonly fire = new Vector3();
  readonly drop = new Vector3();
  ready = false;
  private readonly seatRay = new SeatRay();
  private readonly world: World;
  private readonly root: Object3D;
  private readonly hinge: Object3D;
  private readonly arm: Object3D;
  private readonly drum: Object3D;
  private readonly bar: Mesh;
  private readonly barMaterial;
  private readonly button: FireButton;
  private readonly key: Object3D;
  private readonly keySign: MeshBasicMaterial;
  private readonly keyRest: number;
  private keyIn = 0;
  /** It has a lock to fire on, or to drop. */
  private held = false;
  private readonly rounds: RoundLamps;
  private readonly lamps: InstancedMesh;
  private lit = -1;
  private readonly glass: Mesh<CircleGeometry, ShaderMaterial>;
  private readonly target = pictureTarget(400, 400);
  private readonly camera = new PerspectiveCamera(11, 1, 1, 5000);
  private readonly inView = new ViewCheck();
  private nextPicture = 0;
  private warmed = false;
  private pictured = false;
  private readonly sign = new Lettering(size, eyeGlass * 2, 60, outlinedSign());
  private shown = '';
  private readonly progress = new LockProgress();
  /** How far a lock has built, from 0 to 1. */
  private built = 0;
  /** How long the picture still answers a press that launched nothing, and still says AWAY, in seconds. */
  private refused = 0;
  private away = 0;
  private roundsLeft = -1;
  private view = searching;
  /** The way the eye looks, in the world. */
  private readonly look = new Vector3(0, 0, -1);
  private readonly wanted = new Vector3();
  private readonly lens = new Vector3();
  private readonly toHinge = new Matrix4();
  private readonly local = new Vector3();
  private readonly mount = new Quaternion();
  private readonly swing = new Quaternion();

  constructor(world: World, model: Object3D, trim: Trim) {
    this.world = world;
    this.root = model;
    this.root.visible = false;
    fit(model, trim);
    const named = (name: string) => model.getObjectByName(name)!;
    this.hinge = named('Seeker hinge');
    this.arm = named('Seeker arm');
    this.drum = named('Seeker drum');
    this.bar = named('Seeker handle') as Mesh;
    this.barMaterial = this.bar.material;
    this.button = new FireButton(model);
    this.key = named('Seeker drop key');
    this.keyRest = this.key.position.z;
    this.keySign = (named('Drop lock sign') as Mesh).material as MeshBasicMaterial;
    this.rounds = new RoundLamps(named('Seeker lamps'));
    this.lamps = named('Seeker lock lamps') as InstancedMesh;
    this.glass = new Mesh(new CircleGeometry(eyeGlass, 48), new ShaderMaterial({
      toneMapped: false,
      uniforms: { feed: { value: this.target.texture }, live: { value: 0 }, awake: { value: 0 }, box: { value: new Vector2() }, tone: { value: new Color() }, band: { value: new Color() } },
      vertexShader: 'varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D feed;
        uniform float live, awake;
        uniform vec2 box;
        uniform vec3 tone, band;
        varying vec2 at;
        // Brackets of the size of \`box\`, or a cross while that is nothing, \`wide\` thick.
        float marks(float wide) {
          vec2 p = abs(at - vec2(0.0, 0.08));
          float soft = fwidth(at.x), far = 1.0;
          if (box.x > 0.0) {
            vec2 corner = box * 0.42;
            far = min(max(abs(p.x - box.x), max(box.y - corner.y - p.y, p.y - box.y)), max(abs(p.y - box.y), max(box.x - corner.x - p.x, p.x - box.x)));
          } else far = min(max(p.x, p.y - 0.18), max(p.y, p.x - 0.18));
          return 1.0 - smoothstep(wide, wide + soft, far);
        }
        void main() {
          vec3 color = mix(vec3(0.007, 0.019, 0.024), sRGBTransferEOTF(texture2D(feed, at * 0.5 + 0.5)).rgb, live);
          color *= 1.0 - 0.55 * smoothstep(0.86, 1.0, length(at));
          color = mix(color, vec3(0.002, 0.008, 0.012), awake * 0.8 * marks(0.052));
          color = mix(color, tone, awake * marks(0.026));
          color = mix(color, band, awake * (1.0 - smoothstep(-0.48, -0.48 + fwidth(at.y), at.y)));
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }));
    this.glass.name = 'Seeker picture';
    this.sign.mesh.name = 'Seeker readout';
    this.sign.mesh.position.z = 0.0012;
    this.sign.mesh.renderOrder = 3;
    named('Seeker screen').add(this.glass, this.sign.mesh);
    if (import.meta.env?.DEV) {
      gestureTargets(this.bar, (add) => add('grip/seeker-handle'));
      gestureTargets(this.button.face, (add) => { if (this.haul.open) add('trigger/seeker-fire'); });
      gestureTargets(this.key, (add) => { if (this.haul.open) add('trigger/drop-lock'); });
    }
  }

  /**
   * How far round its hinge the hand has the eye. Height counts for half of it, so a hand that lifts straight up, and does not
   * follow the handle round, still opens it.
   */
  along(hand: Vector3) {
    const { y, z } = this.local.copy(hand).applyMatrix4(this.toHinge), turned = Math.atan2(z, y);
    const round = (eyeTurn.shut - (turned < -Math.PI / 2 ? turned + 2 * Math.PI : turned)) / (eyeTurn.shut - eyeTurn.open);
    const up = y * Math.cos(blockTilt) + z * Math.sin(blockTilt);
    return -mix(round, (up - handleRise.shut) / (handleRise.open - handleRise.shut), 0.5);
  }

  /** Shuts the eye and hides it: a seat without one, or a view from outside the cabin. */
  hide() {
    this.haul.reset();
    this.ready = this.pictured = false;
    this.refused = this.away = this.built = 0;
    this.roundsLeft = -1;
    this.root.visible = false;
  }

  /** Where the room looks for a target: along the guns, from just below the gunner's eye. */
  get ray() { return this.seatRay.ray; }

  /** Writes that ray for the aim message. `guns` is the way they point in the world. */
  point(cockpit: Object3D, aircraft: Object3D, station: Station, guns: Vector3) {
    this.seatRay.write(aircraft, station, this.local.copy(underEye).applyMatrix4(cockpit.matrixWorld), guns);
  }

  /** A press that will launch nothing: the picture says why, brighter for a moment. */
  refuse() { this.refused = 0.9; }

  press() { this.button.press(); }
  pressDrop() { this.keyIn = keyPress; }

  /** Turns the eye on its foot, `mount`, in the seat's frame `cockpit`, and says when it has just locked up or shut. */
  move(dt: number, mount: Object3D, cockpit: Object3D) {
    if (this.root.parent !== mount) mount.add(this.root);
    this.root.visible = true;
    const change = this.haul.update(dt), { travel, open } = this.haul;
    this.arm.rotation.x = mix(eyeTurn.shut, eyeTurn.open, travel);
    this.keyIn = Math.max(0, this.keyIn - dt);
    this.key.position.z = this.keyRest - (this.keyIn ? 0.005 : 0);
    if (!open) {
      this.ready = false;
      this.drum.quaternion.identity();
    }
    cockpit.updateWorldMatrix(true, false);
    seatPoint(cockpit, this.bar, this.handle);
    seatPoint(cockpit, this.button.face, this.fire);
    seatPoint(cockpit, this.key, this.drop);
    this.toHinge.copy(this.hinge.matrixWorld).invert().multiply(cockpit.matrixWorld);
    return change;
  }

  /** Lights the handle and the keys for the hands near them. */
  showHands(dt: number, handle: HandState, fire: boolean, drop: boolean) {
    this.bar.material = handMaterial(handle, this.barMaterial);
    this.button.show(dt, this.away > 0 ? 'away' : this.ready ? 'ready' : 'resting', fire);
    this.keySign.color.setHex(this.held ? signs.lit : drop ? signs.near : signs.resting);
  }

  /**
   * Shows the missiles left, the lock as it builds and what stops a launch, and turns the eye to `sight`, or along
   * `guns` without a target.
   */
  show(dt: number, facts: Omit<LaunchFacts, 'guiding'>, lock: AircraftSnapshot['seeker'], tick: number, guns: Vector3, sight: SeekerSight | undefined) {
    const { rounds, cooling } = facts, { open } = this.haul;
    this.rounds.show(rounds, cooling ? rounds - 1 : -1);
    if (rounds !== this.roundsLeft) {
      if (rounds < this.roundsLeft) this.away = awayTime;
      this.roundsLeft = rounds;
      this.refused = 0;
    }
    this.refused = Math.max(0, this.refused - dt);
    this.away = Math.max(0, this.away - dt);
    const live = open ? lock : undefined, state = seekerState(facts, live);
    this.ready = open && state === 'ready';
    this.held = Boolean(live?.locked);
    this.built = this.progress.at(live, tick);
    const filled = this.held ? eyeLamps : Math.min(eyeLamps - 1, Math.floor(this.built * eyeLamps));
    this.light(live?.target ? filled : 0);
    this.write(state, open, live?.target ? sight : undefined);
    if (!open) return;
    this.lens.setFromMatrixPosition(this.drum.matrixWorld);
    this.wanted.copy(guns);
    if (sight && live?.target) this.wanted.subVectors(sight.at, this.lens).normalize();
    this.look.lerp(this.wanted, 1 - Math.exp(-turnRate * dt)).normalize();
    this.aim();
    const frame = this.held ? locked : mix(tracked, building, this.built);
    const width = sight && live?.target ? clamp(2 * Math.atan(frame / 2 / Math.max(1, sight.distance)), closest, widest) : searching;
    this.view += (width - this.view) * (1 - Math.exp(-7 * dt));
  }

  /** Turns the drum to the way it looks, as far as its picture stays in sight. */
  private aim() {
    this.arm.updateWorldMatrix(true, false);
    this.arm.getWorldQuaternion(this.mount).invert();
    const { x, y, z } = this.local.copy(this.look).applyQuaternion(this.mount);
    // From straight ahead of the arm, -Z, to the look.
    this.swing.setFromUnitVectors(this.wanted.set(0, 0, -1), this.local.set(x, y, z));
    const angle = 2 * Math.acos(Math.min(1, Math.abs(this.swing.w)));
    this.drum.quaternion.identity().slerp(this.swing, angle > furthest ? furthest / angle : 1);
  }

  private light(filled: number) {
    const state = filled * 2 + Number(this.held);
    if (state === this.lit) return;
    this.lit = state;
    for (let i = 0; i < eyeLamps; i++) this.lamps.setColorAt(i, shade.setHex(i >= filled ? unlit : this.held ? lampReady : lampWaiting));
    this.lamps.instanceColor!.needsUpdate = true;
  }

  /** Writes on the picture only when something on it changes. */
  private write(state: SeekerState, open: boolean, sight: SeekerSight | undefined) {
    const { uniforms } = this.glass.material, { sign } = this;
    uniforms.awake.value = open ? 1 : 0;
    this.sign.mesh.visible = open;
    const [text, band, ink] = this.away > 0 ? ['AWAY', ground, white] as const :
      this.refused > 0 && (state === 'searching' || state === 'tracking') ? ['NO LOCK', ground, white] as const : words[state];
    const bright = this.refused > 0 && state !== 'ready', range = sight ? `${Math.round(sight.distance / 5) * 5} m` : '';
    const box = uniforms.box.value as Vector2;
    if (!sight) box.set(0, 0);
    else if (this.held) box.set(0.48, 0.36);
    else box.set(0.76 - 0.26 * this.built, 0.58 - 0.20 * this.built);
    (uniforms.tone.value as Color).set(!sight ? white : this.held ? good : caution);
    const key = `${text}${range}${bright}${this.held && sight ? sight.name : ''}`;
    if (key === this.shown) return;
    this.shown = key;
    (uniforms.band.value as Color).set(band);
    sign.clear(size);
    sign.line(text, size / 2, range ? 262 : 268, 210, bright ? 44 : 38, 26, bright ? '#ffffff' : ink, band);
    if (range) sign.line(range, size / 2, 296, 140, 27, 20, ink, band);
    if (this.held && sight) sign.line(sight.name, size / 2, 42, 190, 30, 20, white, edge);
    sign.show();
  }

  /**
   * Draws what the eye sees, from the seat at `from`, 30 times a second at most and only while it is in view. `hidden` is what the
   * picture leaves out. The first call for a seat draws one picture early, so its shaders are built before the eye wakes.
   */
  drawPicture(now: number, from: Vector3, hidden: readonly Object3D[]) {
    const live = this.haul.travel > 0.6;
    if (!live) this.pictured = false;
    const { uniforms } = this.glass.material;
    uniforms.live.value = this.pictured ? 1 : 0;
    if (this.warmed && (!live || now < this.nextPicture || !this.inView.sees(this.world.camera, this.glass, eyeGlass * 1.3))) return;
    this.warmed = true;
    this.nextPicture = now + picturePeriod;
    const { camera } = this;
    camera.fov = this.view * 180 / Math.PI;
    camera.updateProjectionMatrix();
    camera.position.copy(from);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.lens.copy(from).add(this.look));
    camera.updateMatrixWorld();
    drawPicture(this.world, this.target, camera, hidden);
    this.pictured = live;
    uniforms.live.value = live ? 1 : 0;
  }
}
