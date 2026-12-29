import {
  CircleGeometry, Color, Group, type InstancedMesh, Mesh, type Object3D, Quaternion, ShaderMaterial, Vector3, type World,
} from '@iwsdk/core';
import { bombDials, bombStand, bombTrim, panelRange } from '../scene-assets/bomb-cockpit.scene-asset.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { AimGlass, type BombRange } from './aim-glass.ts';
import { fit } from './fit.ts';
import { BombStick, FireButton, RoundLamps, seatPoint, type FireState } from './fitting-parts.ts';
import { gestureTargets } from './gesture-targets.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { lampReady, lampWaiting } from './hand-tool.ts';
import { Lettering } from './lettering.ts';
import { RangeBar } from './range-bar.ts';
import type { LaunchFacts } from './scope-launch.ts';

// The inside of the glide bomb's nose, which the gunner sees with the visor at their face
// ([ADR 85](../../docs/adr/85-gunner-stations.md)): the station's stick and button, the range bar, how high it is and which way
// it points, and the handle that takes them back to their seat.

/** The height dial's sweep, in radians, and the height at its end, in metres. */
const sweep = 270 * Math.PI / 180, fullHeight = 400;
const degree = 180 / Math.PI;
/** How far the brackets are, to sit on the world rather than on the glass, and their size there. */
const far = 60, bracket = 0.0383 / 0.92 * far;
const numbers = 450;
const shade = new Color();

const horizonFace = () => new ShaderMaterial({
  toneMapped: false,
  uniforms: { down: { value: 0 } },
  vertexShader: 'varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  // Forty degrees from the middle to the edge, with a mark every ten.
  fragmentShader: /* glsl */ `
    uniform float down;
    varying vec2 at;
    float line(float y, float half_) { return 1.0 - smoothstep(half_, half_ + fwidth(at.y), abs(y)); }
    void main() {
      float y = at.y - down;
      vec3 color = mix(vec3(0.195, 0.125, 0.044), vec3(0.090, 0.310, 0.500), step(0.0, y));
      float marks = line(mod(y + 0.125, 0.25) - 0.125, 0.008) * step(y, -0.1) * step(abs(at.x), 0.24);
      color = mix(color, vec3(1.0, 0.92, 0.74), max(line(y, 0.014), marks));
      gl_FragColor = vec4(color * (1.0 - 0.45 * smoothstep(0.80, 1.0, length(at))), 1.0);
      #include <colorspace_fragment>
    }
  `,
});

/** What the hands are doing with the parts. */
interface BombHands { stick: HandState; seat: HandState; fire: boolean; finger: boolean }

export class BombCockpit {
  /** In the gunner's seat's frame, as the hands are. The nose in it is turned to the way they face. */
  readonly root: Object3D;
  /** Where hands take the stick, press the button and take the way back, in its frame. */
  readonly grip = new Vector3();
  readonly fire = new Vector3();
  readonly seat = new Vector3();
  private readonly nose: Object3D;
  private readonly stand: Object3D;
  private readonly stick: BombStick;
  private readonly button: FireButton;
  private readonly lamps: RoundLamps;
  private readonly status: InstancedMesh;
  private readonly way: Object3D;
  private readonly bar: Mesh;
  private readonly resting;
  private readonly range = new RangeBar(panelRange[0]);
  private readonly glass = new AimGlass(bracket, true);
  private readonly needle: Object3D;
  private readonly card: Object3D;
  private readonly horizon = horizonFace();
  private readonly numbers = new Lettering(numbers, 0.300, 16);
  private shownNumbers = '';
  private shownFlying?: boolean;
  private readonly foot = new Quaternion();

  constructor(world: World | undefined, model: Object3D) {
    const nose = this.nose = model, root = this.root = new Group();
    root.name = 'Bomb cockpit';
    root.visible = false;
    root.add(nose);
    const named = (name: string) => nose.getObjectByName(name)!;
    fit(nose, bombTrim);
    this.stand = named('Bomb stick stand');
    this.stick = new BombStick(nose);
    this.button = new FireButton(nose);
    this.lamps = new RoundLamps(named('Bomb lamps'));
    this.status = named('Bomb status') as InstancedMesh;
    this.way = named('Bomb seat bar');
    this.bar = named('Bomb seat handle') as Mesh;
    this.resting = this.bar.material;
    this.needle = named('Bomb height needle');
    this.card = named('Bomb heading card');
    named('Bomb range').add(this.range.mesh);
    const horizon = new Mesh(new CircleGeometry(bombDials.radius, 40), this.horizon);
    horizon.name = 'Bomb horizon face';
    named('Bomb horizon').add(horizon);
    named('Bomb numbers').add(this.numbers.mesh);
    this.numbers.mesh.name = 'Bomb readout';
    this.glass.root.position.z = -far;
    nose.add(this.glass.root);
    if (import.meta.env?.DEV) gestureTargets(root, (add) => {
      add('grip/bomb-stick', this.grip);
      add('trigger/bomb-fire', this.fire);
      if (this.way.visible) add('grip/seat', this.seat);
    });
    world?.createTransformEntity(root);
  }

  hide() { this.root.visible = false; }

  /**
   * Puts the cockpit round a gunner whose seat's frame is at `position`, turned `orientation`. Their eyes were at `eye` in it when they
   * went in, facing `heading`. On desktop there is no visor to take off, so there is no `way` back.
   */
  show(position: Vector3, orientation: Quaternion, eye: Vector3, heading: number, way: boolean) {
    this.root.visible = true;
    this.way.visible = way;
    this.root.position.copy(position);
    this.root.quaternion.copy(orientation);
    this.nose.position.copy(eye);
    this.nose.rotation.y = heading;
  }

  press() { this.button.press(); }

  /** Shows how high the bomb is, in metres above the sea, and the way it points, in radians to the right of north and up. */
  steer(height: number, yaw: number, pitch: number) {
    this.needle.rotation.z = (225 * Math.PI / 180) - sweep * Math.min(1, Math.max(0, height / fullHeight));
    this.card.rotation.z = yaw;
    this.horizon.uniforms.down.value = -pitch * degree / 40;
    const compass = ((Math.round(yaw * degree) % 360) + 360) % 360;
    const high = `${Math.max(0, Math.round(height / 5) * 5)}`, toward = compass < 10 ? `00${compass}` : compass < 100 ? `0${compass}` : `${compass}`;
    const text = `${high} ${toward}`;
    if (text === this.shownNumbers) return;
    this.shownNumbers = text;
    const { numbers: sign } = this, middle = numbers / 2, scale = numbers / 0.300;
    sign.clear(120);
    sign.line(high, middle + bombDials.height * scale, 92, 60, 24, 18, '#fff6df');
    sign.line(toward, middle + bombDials.heading * scale, 60, 60, 24, 18, '#fff6df');
    sign.show();
  }

  /** `side` is 1 for a stick in the right hand. */
  update(dt: number, side: 1 | -1, steering: AimCommand, facts: LaunchFacts, range: BombRange, fire: FireState, hands: BombHands) {
    const { rounds, guiding, cooling } = facts;
    this.stand.position.x = bombStand[0] * side;
    this.stick.steer(steering, this.foot);
    this.stick.show(side, hands.stick, hands.finger, fire === 'ready');
    this.button.show(dt, fire, hands.fire);
    this.lamps.show(rounds, guiding ? rounds : cooling ? rounds - 1 : -1);
    this.bar.material = handMaterial(hands.seat, this.resting);
    this.range.show(range, true);
    this.glass.show(range, guiding);
    this.light(guiding);
    this.root.updateWorldMatrix(true, false);
    seatPoint(this.root, this.stick.hold, this.grip);
    seatPoint(this.root, this.button.face, this.fire);
    seatPoint(this.root, this.bar, this.seat);
  }

  /** LINK and POWER are on, and FUZE goes from amber to green once the bomb is away. */
  private light(flying: boolean) {
    if (flying === this.shownFlying) return;
    this.shownFlying = flying;
    for (const [i, color] of [lampReady, flying ? lampReady : lampWaiting, lampReady].entries()) this.status.setColorAt(i, shade.setHex(color));
    this.status.instanceColor!.needsUpdate = true;
  }
}
