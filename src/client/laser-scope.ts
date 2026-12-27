import {
  type BufferGeometry, CircleGeometry, Color, Mesh, type MeshBasicMaterial, Object3D, PerspectiveCamera, Quaternion,
  ShaderMaterial, Vector2, Vector3, type World,
} from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import { pictureTarget } from './picture-target.ts';
import { clamp, radians } from '../shared/flight-math.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { scopeCentre, scopeGlass, zoomScale } from '../scene-assets/laser-scope.scene-asset.ts';
import type { ScopePlacement } from './cockpit-layout.ts';
import { showTrigger } from './fire-trigger.ts';
import type { GunTarget } from './gun-aim.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { lampOff, lampReady, lampWaiting } from './hand-tool.ts';
import { Haul, type ScopeControls } from './haul.ts';
import { laserCue, type LaserView } from './laser-view.ts';
import { ScopeAim } from './scope-aim.ts';
import { launchState, ScopeZoom, type LaunchFacts } from './scope-launch.ts';
import { ScopeReadout } from './scope-readout.ts';
import { ViewCheck } from './view-check.ts';

// The Bulwark nose gunner's laser scope ([ADR 85](../../docs/adr/85-gunner-stations.md)). It folds against the roof until
// the gunner hauls it down; then its beam is on, and its glass shows what the beam sees. `Haul` moves it,
// `ScopeAim` points it, and `LaserView` draws the beam and dot that both crew see.

const picturePeriod = 1000 / 30;
/** The picture frames about this many metres at the dot, so a target looks the same size at any range. */
const framed = 46;
const closest = radians(3), widest = radians(13), openSky = radians(10);
const viewFor = (distance: number, struck: boolean) =>
  struck ? clamp(2 * Math.atan(framed / 2 / Math.max(1, distance)), closest, widest) : openSky;

/** The folded head's tilt: nearly flat under the roof, with the LASER plate's lower edge turned to the gunner. */
const foldedTilt = -1.2;
const forward = new Vector3(0, 0, -1);
/** How far the handle moves between folded and down, in metres, so the scope keeps pace with the hand. */
export const haulLength = 0.52;
/** How long a pressed zoom key stays in, in seconds. */
const keyPress = 0.12;

interface ZoomKey { readonly cap: Object3D; readonly face: Mesh; readonly rest: number; pressed: number }

export class LaserScope implements ScopeControls {
  readonly haul = new Haul(haulLength);
  readonly aim = new ScopeAim();
  readonly handle = new Vector3();
  readonly grips = { left: new Vector3(), right: new Vector3() };
  readonly zoomKeys = { 'zoom-in': new Vector3(), 'zoom-out': new Vector3() };
  readonly steer = { yaw: 0, pitch: 0 };
  readonly push = { x: 0, y: 0, held: false };
  ready = false;
  /** `?scope=off` keeps the glass dark, for a frame-time A/B test on the headsets, as `?map=off` does for the map. */
  pictureOff = false;
  private readonly world: World;
  private readonly root: Object3D;
  private readonly column: Object3D;
  private readonly rod: Object3D;
  private readonly head: Object3D;
  private readonly bar: Object3D;
  private readonly handleMesh: Mesh;
  private readonly pointer: Object3D;
  private readonly barrel: Object3D;
  private readonly arms: { readonly left: Object3D; readonly right: Object3D };
  private readonly gripMeshes: { readonly left: Mesh; readonly right: Mesh };
  private readonly triggers: { readonly left: Mesh; readonly right: Mesh };
  /** The zoom keys' caps, how long each still stays in, and the pointer on the rim's scale. */
  private readonly keys: { readonly 'zoom-in': ZoomKey; readonly 'zoom-out': ZoomKey };
  private readonly keyMaterial;
  private readonly zoomPointer: Object3D;
  private readonly handleMaterial;
  private readonly gripMaterial;
  /** Each round's lamp on the plate's front, and on its lower edge, which faces the gunner while the scope is folded. */
  private readonly lamps: readonly (readonly [Mesh<BufferGeometry, MeshBasicMaterial>, Mesh<BufferGeometry, MeshBasicMaterial>])[];
  private lampState = -1;
  private readonly glass: Mesh<CircleGeometry, ShaderMaterial>;
  private readonly readout = new ScopeReadout();
  private readonly zoom = new ScopeZoom();
  private readonly facts: LaunchFacts = { pilot: false, rounds: 0, guiding: false, cooling: false };
  /** How long the readout still answers a trigger pull that launched nothing, in seconds. */
  private refused = 0;
  private readonly target = pictureTarget(512, 512);
  private readonly camera = new PerspectiveCamera(10, 1, 1, 5000);
  private readonly inView = new ViewCheck();
  private nextPicture = 0;
  private warmed = false;
  /** The picture's width in radians, eased toward the one that frames the dot. */
  private view = openSky;
  private readonly lens = new Vector3();
  private readonly start = new Vector3();
  private readonly turn = new Quaternion();

  constructor(world: World, model: Object3D) {
    this.world = world;
    this.root = model;
    this.root.visible = false;
    const named = (name: string) => model.getObjectByName(name)!;
    this.column = named('Scope column');
    this.rod = named('Scope rod');
    this.head = named('Scope head');
    this.bar = named('Scope handle');
    this.handleMesh = named('Scope handle bar') as Mesh;
    this.pointer = named('Scope pointer');
    this.barrel = named('Scope pointer barrel');
    this.arms = { left: named('Scope left arm'), right: named('Scope right arm') };
    this.gripMeshes = { left: named('Scope left grip') as Mesh, right: named('Scope right grip') as Mesh };
    this.triggers = { left: named('Scope left trigger') as Mesh, right: named('Scope right trigger') as Mesh };
    const key = (name: string): ZoomKey => {
      const cap = named(name);
      return { cap, face: named(`${name} key`) as Mesh, rest: cap.position.z, pressed: 0 };
    };
    this.keys = { 'zoom-in': key('Scope zoom in'), 'zoom-out': key('Scope zoom out') };
    this.keyMaterial = this.keys['zoom-in'].face.material;
    this.zoomPointer = named('Scope zoom pointer');
    this.handleMaterial = this.handleMesh.material;
    this.gripMaterial = this.gripMeshes.left.material;
    this.lamps = [1, 2].map((lamp) => ['', ' folded'].map((face) => {
      const mesh = named(`Scope lamp ${lamp}${face}`) as Mesh<BufferGeometry, MeshBasicMaterial>;
      mesh.material = mesh.material.clone();
      return mesh;
    }) as [Mesh<BufferGeometry, MeshBasicMaterial>, Mesh<BufferGeometry, MeshBasicMaterial>]);
    const mount = named('Scope glass');
    this.glass = new Mesh(new CircleGeometry(scopeGlass, 40), new ShaderMaterial({
      toneMapped: false,
      uniforms: {
        feed: { value: this.target.texture }, live: { value: 0 }, limited: { value: 0 }, rim: { value: 0 },
        cue: { value: new Color(0xffffff) }, push: { value: new Vector2() }, hands: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 glass;
        void main() {
          glass = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D feed;
        uniform float live;
        uniform float limited;
        uniform float rim;
        uniform vec3 cue;
        uniform vec2 push;
        uniform float hands;
        varying vec2 glass;
        const float fullPush = 0.42;
        float ring(float radius, float at, float thick) {
          return 1.0 - smoothstep(thick, thick + fwidth(radius), abs(radius - at));
        }
        float line(float across, float along, float end) {
          float soft = fwidth(across);
          return (1.0 - smoothstep(0.006, 0.006 + soft, abs(across))) * step(0.16, abs(along)) * step(abs(along), end);
        }
        void main() {
          float radius = length(glass);
          vec3 color = mix(vec3(0.006, 0.012, 0.010), sRGBTransferEOTF(texture2D(feed, glass * 0.5 + 0.5)).rgb, live);
          color *= 1.0 - 0.85 * smoothstep(0.84, 1.0, radius);
          color = mix(color, vec3(0.90, 1.0, 0.92), live * 0.85 * max(line(glass.x, glass.y, 0.42), line(glass.y, glass.x, 0.80)));
          float soft = fwidth(radius);
          // The hand on the grips: a ring that leaves the middle as far as it pushes, inside the circle of a full push.
          vec2 hand = push * fullPush;
          float along = clamp(dot(glass, hand) / max(dot(hand, hand), 1e-5), 0.0, 1.0);
          float stem = (1.0 - smoothstep(0.008, 0.008 + soft, length(glass - hand * along))) * step(0.05, length(glass - hand));
          float held = max(max(stem, ring(length(glass - hand), 0.056, 0.009)),
            mix(0.28, 0.9, smoothstep(0.9, 1.0, length(push))) * ring(radius, fullPush, 0.004));
          color = mix(color, vec3(1.0, 0.72, 0.16), live * hands * 0.9 * held);
          color = mix(color, vec3(0.0), live * (1.0 - smoothstep(0.034, 0.034 + soft, radius)));
          color = mix(color, cue, live * (1.0 - smoothstep(0.024, 0.024 + soft, radius)));
          float off = abs(mod(atan(glass.y, glass.x) - rim + 3.14159265, 6.28318531) - 3.14159265);
          float edge = smoothstep(0.88, 0.88 + soft, radius) * (1.0 - smoothstep(0.80, 0.84, off));
          color = mix(color, vec3(1.0, 0.45, 0.11), live * limited * edge);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }));
    this.glass.name = 'Scope picture';
    this.glass.position.z = 0.001;
    mount.add(this.glass, this.readout.mesh);
    const keep = (node: Object3D) => Boolean(node.userData.lamp || node.userData.moving || node === mount);
    for (const { cap, face } of Object.values(this.keys)) mergeByMaterial(cap, (node) => node === face);
    mergeByMaterial(this.head, keep);
    mergeByMaterial(this.bar, (node) => node === this.handleMesh);
    mergeByMaterial(this.pointer, keep);
    mergeByMaterial(this.barrel);
  }

  /** Folds the scope away and hides it: a seat without one, or a view from outside the cabin. */
  hide() {
    this.haul.reset();
    this.steer.yaw = this.steer.pitch = this.push.x = this.push.y = 0;
    this.push.held = this.ready = false;
    this.root.visible = false;
  }

  along(hand: Vector3) { return hand.y; }

  /** Presses a zoom key, which goes in even at the end of the scale. */
  pressZoom(action: 'zoom-in' | 'zoom-out') {
    if (!this.haul.open) return;
    this.keys[action].pressed = keyPress;
    this.zoom.turn(action === 'zoom-in' ? 1 : -1);
  }

  /** The desktop's one zoom key. */
  cycleZoom() { if (this.haul.open) this.zoom.cycle(); }

  /** The trigger was pulled and nothing will launch: the readout says why, larger for a moment. */
  refuse() { this.refused = 0.9; }

  /** Lights one missile for each one left; the next one shows amber while it cannot launch yet. */
  showRounds(pilot: boolean, rounds: number, guiding: boolean, cooling: boolean) {
    const { facts } = this;
    facts.pilot = pilot;
    facts.rounds = rounds;
    facts.guiding = guiding;
    facts.cooling = cooling;
    const waiting = guiding || cooling;
    const state = rounds * 2 + Number(waiting);
    if (state === this.lampState) return;
    this.lampState = state;
    for (let i = 0; i < this.lamps.length; i++) {
      const color = i < rounds ? waiting && i === rounds - 1 ? lampWaiting : lampReady : lampOff;
      this.lamps[i][0].material.color.setHex(color);
      this.lamps[i][1].material.color.setHex(color);
    }
  }

  /**
   * Moves the scope in the seat, whose frame is `cockpit`, and says when it has just locked down or folded away.
   * As it locks, the beam starts toward `spot`, the gun sight's mark in the world, or along `bearing` without one.
   */
  move(dt: number, cockpit: Object3D, aircraft: Object3D, place: ScopePlacement, spot: Vector3 | undefined, bearing: Vector3) {
    if (this.root.parent !== cockpit) cockpit.add(this.root);
    this.root.visible = true;
    const change = this.haul.update(dt);
    this.lens.set(...place.lens).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    if (change === 'out') {
      this.aim.begin(spot ? this.start.subVectors(spot, this.lens) : bearing);
      this.view = openSky;
      this.zoom.reset();
    }
    const { travel, open } = this.haul;
    const hinge = place.folded + (place.down - place.folded) * travel;
    this.root.position.set(place.x, hinge, place.z);
    this.root.rotation.y = Math.atan2(-place.x, -place.z);
    this.column.scale.y = Math.max(0.01, place.roof - hinge);
    // The head unfolds over the last part of the haul, clear of the roof.
    const unfold = clamp((travel - 0.35) / 0.6, 0, 1);
    const eased = unfold * unfold * (3 - 2 * unfold);
    const centre = place.down + scopeCentre[1];
    const facing = Math.atan2(centre, Math.hypot(place.x, place.z));
    this.head.rotation.set(foldedTilt + eased * (facing - foldedTilt) + this.steer.pitch * 0.07, this.steer.yaw * 0.09, 0);
    for (let i = 0; i < this.lamps.length; i++) {
      this.lamps[i][0].visible = unfold > 0;
      this.lamps[i][1].visible = unfold === 0;
    }
    this.arms.left.rotation.y = (1 - eased) * 1.75;
    this.arms.right.rotation.y = (1 - eased) * -1.75;
    // The handle runs out below the head as it comes down.
    this.bar.position.set(0, -0.062 - 0.258 * travel, 0.066);
    this.rod.scale.y = Math.max(0.01, -this.bar.position.y - 0.036);
    this.rod.position.y = this.bar.position.y + 0.036;
    const pointerSize = clamp((travel - 0.75) / 0.25, 0, 1);
    this.pointer.visible = pointerSize > 0;
    this.pointer.scale.setScalar(Math.max(0.01, pointerSize));
    this.zoomPointer.rotation.z += (zoomScale[0] + (zoomScale[1] - zoomScale[0]) * this.zoom.along - this.zoomPointer.rotation.z) *
      (1 - Math.exp(-14 * dt));
    this.moveKey(this.keys['zoom-in'], dt);
    this.moveKey(this.keys['zoom-out'], dt);
    this.readout.mesh.visible = open;
    if (!open) {
      this.glass.material.uniforms.live.value = 0;
      this.ready = false;
    }
    cockpit.updateWorldMatrix(true, false);
    this.seatPoint(cockpit, this.handleMesh, this.handle);
    this.seatPoint(cockpit, this.gripMeshes.left, this.grips.left);
    this.seatPoint(cockpit, this.gripMeshes.right, this.grips.right);
    this.seatPoint(cockpit, this.keys['zoom-in'].cap, this.zoomKeys['zoom-in']);
    this.seatPoint(cockpit, this.keys['zoom-out'].cap, this.zoomKeys['zoom-out']);
    return change;
  }

  private moveKey(key: ZoomKey, dt: number) {
    key.pressed = Math.max(0, key.pressed - dt);
    key.cap.position.z = key.rest - (key.pressed ? 0.008 : 0);
  }

  /** Lights the handle and grips for the hands near them or on them. */
  showHands(handle: HandState, left: HandState, right: HandState) {
    this.handleMesh.material = handMaterial(handle, this.handleMaterial);
    this.gripMeshes.left.material = handMaterial(left, this.gripMaterial);
    this.gripMeshes.right.material = handMaterial(right, this.gripMaterial);
  }

  /** Moves the triggers with the fingers on them, and lights the zoom key a hand is at. */
  showFingers(left: boolean, right: boolean, zoomIn: boolean, zoomOut: boolean) {
    showTrigger(this.triggers.left, -1, left, this.ready);
    showTrigger(this.triggers.right, 1, right, this.ready);
    this.keys['zoom-in'].face.material = handMaterial(zoomIn ? 'near' : 'idle', this.keyMaterial);
    this.keys['zoom-out'].face.material = handMaterial(zoomOut ? 'near' : 'idle', this.keyMaterial);
  }

  /**
   * Points the beam while the scope is down, draws it with its dot, and leaves its seat-local ray in `laser` for the
   * aim message. With `follow`, a world direction, the beam goes along it instead of holding its spot: a desktop gunner
   * aims it with the mouse.
   */
  shine(dt: number, laser: LaserView, aircraft: Object3D, station: Station, terrain: Terrain,
    targets: readonly GunTarget[], camera: Object3D, reach: number, follow?: Vector3) {
    const { aim } = this;
    if (follow) aim.begin(follow);
    const { times } = this.zoom;
    aim.update(dt, this.lens, aircraft.quaternion, this.steer, this.view, times);
    const cast = laser.drawFitted(aircraft, station, this.lens, aim.direction, terrain, targets, camera, reach);
    aim.track(this.lens, cast.distance, cast.struck);
    this.view += (viewFor(cast.distance, cast.struck) / times - this.view) * (1 - Math.exp(-6 * dt));
    const color = laserCue(cast, reach);
    const { uniforms } = this.glass.material;
    (uniforms.cue.value as Color).setHex(color);
    uniforms.limited.value = aim.limited ? 1 : 0;
    uniforms.rim.value = aim.rimAngle;
    (uniforms.push.value as Vector2).set(this.push.x, this.push.y);
    uniforms.hands.value += (Number(this.push.held) - uniforms.hands.value) * (1 - Math.exp(-10 * dt));
    const state = launchState(this.facts, cast.struck, cast.distance, reach);
    this.ready = state === 'ready';
    this.refused = Math.max(0, this.refused - dt);
    this.readout.show(state, aim.limited, cast.struck ? cast.distance : undefined, this.refused > 0);
    this.barrel.quaternion.setFromUnitVectors(forward,
      this.start.copy(aim.direction).applyQuaternion(this.root.getWorldQuaternion(this.turn).invert()));
  }

  /**
   * Draws the glass from the lens, 30 times a second at most and only while the glass is in view. `hidden` is what the
   * lens must not see: the gunner's own aircraft, cockpit, beam and sight. The main render state is saved around the
   * pass, as the glide monitor's is. The first call for a seat draws one wide picture early, so the shaders it needs
   * are built before the gunner first pulls the scope down.
   */
  drawPicture(now: number, hidden: readonly Object3D[], aircraft: Object3D) {
    if (!this.root.visible || this.pictureOff) return;
    const { open } = this.haul;
    if (this.warmed && (!open || now < this.nextPicture || !this.inView.sees(this.world.camera, this.glass, 0.14))) return;
    this.nextPicture = now + picturePeriod;
    const { camera } = this;
    const wide = !this.warmed;
    this.warmed = true;
    camera.fov = (wide ? radians(80) : this.view) * 180 / Math.PI;
    camera.updateProjectionMatrix();
    camera.position.copy(this.lens);
    if (open) {
      camera.up.copy(this.aim.up);
      camera.lookAt(this.start.copy(this.lens).add(this.aim.direction));
    } else camera.quaternion.copy(aircraft.quaternion);
    const { renderer, scene } = this.world;
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled;
    const shadows = renderer.shadowMap.autoUpdate;
    let shown = 0;
    for (let i = 0; i < hidden.length; i++) if (hidden[i].visible) {
      shown |= 1 << i;
      hidden[i].visible = false;
    }
    try {
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
      if (open) this.glass.material.uniforms.live.value = 1;
    } finally {
      renderer.setRenderTarget(previous, face, level);
      renderer.shadowMap.autoUpdate = shadows;
      renderer.xr.enabled = xr;
      for (let i = 0; i < hidden.length; i++) if (shown & 1 << i) hidden[i].visible = true;
    }
  }

  private seatPoint(cockpit: Object3D, part: Object3D, out: Vector3) {
    part.updateWorldMatrix(true, false);
    cockpit.worldToLocal(out.setFromMatrixPosition(part.matrixWorld));
  }
}
