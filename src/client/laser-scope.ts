import {
  type BufferGeometry, CircleGeometry, Color, Mesh, type MeshBasicMaterial, type Object3D, PerspectiveCamera,
  ShaderMaterial, Vector3, type World,
} from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import { drawPicture, pictureTarget } from './picture-target.ts';
import { clamp, radians } from '../shared/flight-math.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import { trims, type Trim } from '../look/trims.ts';
import { scopeCentre, scopeGlass, zoomScale } from '../scene-assets/laser-scope.scene-asset.ts';
import { BeamDial } from './beam-dial.ts';
import { scopeKeys, type ScopeKeyAction } from './cockpit-actions.ts';
import type { ScopePlacement } from './cockpit-layout.ts';
import { FireTrigger } from './fire-trigger.ts';
import { fit } from './fit.ts';
import { lampOff, lampReady, lampWaiting, seatPoint } from './fitting-parts.ts';
import type { GunTarget } from './gun-aim.ts';
import { gestureTargets } from './gesture-targets.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import { Haul, type ScopeControls } from './haul.ts';
import { laserCue, type LaserView } from './laser-view.ts';
import { ScopeAim } from './scope-aim.ts';
import { ScopeGrips } from './scope-grips.ts';
import { launchState, ScopeZoom, type LaunchFacts } from './scope-launch.ts';
import { ScopeReadout } from './scope-readout.ts';
import { ViewCheck } from './view-check.ts';

// A gunner's laser scope ([ADR 85](../../docs/adr/85-gunner-stations.md)). Put away, it is dark. Hauled out by its yellow handle,
// its beam is on, and its glass shows what the beam sees. `Haul` moves it, `ScopeAim` points it, and `LaserView` draws the beam
// and dot that both crew see. Each aircraft carries it its own way: the Bulwark's folds against the roof (`RoofScope`), the
// Kestrel's lies in the dash (`dash-scope.ts`), and the Portside's is a screen (`gunship-eye.ts`).

const picturePeriod = 1000 / 30;
/** The picture frames about this many metres at the dot, so a target looks the same size at any range. */
const framed = 46;
const closest = radians(3), widest = radians(13), openSky = radians(10);
const viewFor = (distance: number, struck: boolean) =>
  struck ? clamp(2 * Math.atan(framed / 2 / Math.max(1, distance)), closest, widest) : openSky;

/** How long a pressed key stays in, in seconds. */
const keyPress = 0.12;

interface ScopeKey { readonly cap: Object3D; readonly face: Mesh; readonly rest: number; pressed: number }
const keyNames = { 'zoom-in': 'Scope zoom in', 'zoom-out': 'Scope zoom out', 'beam-ahead': 'Scope recenter' } as const satisfies Record<ScopeKeyAction, string>;

/** The picture on the scope's back. */
export interface ScopeFace {
  readonly geometry: BufferGeometry;
  /** The picture's size in pixels. */
  readonly pixels: readonly [width: number, height: number];
  /** How wide the picture is for its height, and how square its corners are: 2 is a circle. */
  readonly aspect: number;
  readonly power: number;
  /** How much of the round scope's picture it is high, which keeps things the same size on it. */
  readonly share: number;
  /** How large it is, for finding whether it is in view, in metres. */
  readonly radius: number;
}
const roundFace = (): ScopeFace => ({
  geometry: new CircleGeometry(scopeGlass, 40), pixels: [512, 512], aspect: 1, power: 2, share: 1, radius: 0.14,
});

/** Shows `aim` on the scope's readout and moves its parts. Each kind of scope adds how it comes out. */
export abstract class LaserScope implements ScopeControls {
  readonly haul: Haul;
  readonly aim: ScopeAim;
  readonly handle = new Vector3();
  readonly grips = { left: new Vector3(), right: new Vector3() };
  readonly keyPoints = { 'zoom-in': new Vector3(), 'zoom-out': new Vector3(), 'beam-ahead': new Vector3() };
  readonly steer = { yaw: 0, pitch: 0 };
  held = false;
  ready = false;
  /** Its picture is out of a desktop gunner's sight, so the range is beside the dot there. */
  readonly besideDot: boolean = false;
  /** `?scope=off` keeps the glass dark, for a frame-time A/B test on the headsets, as `?map=off` does for the map. */
  pictureOff = false;
  private readonly world: World;
  protected readonly root: Object3D;
  /** The handles, which show how the beam is steered ([ADR 101](../../docs/adr/101-handles-show-their-push.md)). */
  protected readonly handles: ScopeGrips;
  private readonly handleMesh: Mesh;
  private readonly gripMeshes: { readonly left: Mesh; readonly right: Mesh };
  private readonly triggers: { readonly left: FireTrigger; readonly right: FireTrigger };
  /** The keys' caps, and how long each still stays in. */
  private readonly keys: Readonly<Record<ScopeKeyAction, ScopeKey>>;
  private readonly keyMaterial;
  /** The aircraft and the beam's dot on the RECENTER key. */
  private readonly dial: BeamDial;
  /** Slides along the scale on the round scope's rim. */
  private readonly zoomPointer?: Object3D;
  private readonly handleMaterial;
  private readonly gripMaterial;
  /** Each round's lamp. A round scope has one on its plate's front, and one on the lower edge for while it is folded. */
  protected readonly lamps: readonly (readonly Mesh<BufferGeometry, MeshBasicMaterial>[])[];
  private lampState = -1;
  private readonly face: ScopeFace;
  private readonly glass: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly readout: ScopeReadout;
  private readonly zoom = new ScopeZoom();
  private readonly facts: LaunchFacts = { pilot: false, rounds: 0, guiding: false, cooling: false };
  /** How long the readout still answers a trigger pull that launched nothing, in seconds. */
  private refused = 0;
  private readonly target;
  private readonly camera;
  private readonly inView = new ViewCheck();
  private nextPicture = 0;
  private warmed = false;
  /** The picture's width in radians, eased toward the one that frames the dot. */
  private view = openSky;
  private readonly lens = new Vector3();
  protected readonly start = new Vector3();

  /** `haul` is how far the hand goes between away and out, in metres. */
  constructor(world: World, model: Object3D, trim: Trim, haul: number, face = roundFace(), aim = new ScopeAim()) {
    this.world = world;
    this.haul = new Haul(haul);
    this.aim = aim;
    this.root = model;
    this.root.visible = false;
    this.face = face;
    this.target = pictureTarget(...face.pixels);
    this.camera = new PerspectiveCamera(10, face.aspect, 1, 5000);
    fit(model, trim);
    const named = (name: string) => model.getObjectByName(name)!;
    this.handleMesh = named('Scope handle bar') as Mesh;
    this.handles = new ScopeGrips(model);
    this.gripMeshes = { left: named('Scope left grip') as Mesh, right: named('Scope right grip') as Mesh };
    this.triggers = { left: new FireTrigger(model, 'Scope left trigger'), right: new FireTrigger(model, 'Scope right trigger') };
    const key = (action: ScopeKeyAction): ScopeKey => {
      const name = keyNames[action], cap = named(name);
      return { cap, face: named(`${name} key`) as Mesh, rest: cap.position.z, pressed: 0 };
    };
    this.keys = { 'zoom-in': key('zoom-in'), 'zoom-out': key('zoom-out'), 'beam-ahead': key('beam-ahead') };
    this.keyMaterial = this.keys['zoom-in'].face.material;
    this.dial = new BeamDial(model);
    this.zoomPointer = model.getObjectByName('Scope zoom pointer');
    this.handleMaterial = this.handleMesh.material;
    this.gripMaterial = this.gripMeshes.left.material;
    this.lamps = [1, 2].map((lamp) => ['', ' folded'].flatMap((at) => {
      const mesh = model.getObjectByName(`Scope lamp ${lamp}${at}`) as Mesh<BufferGeometry, MeshBasicMaterial> | undefined;
      if (mesh) mesh.material = mesh.material.clone();
      return mesh ?? [];
    }));
    const mount = named('Scope glass');
    this.readout = new ScopeReadout(face.aspect > 1);
    this.glass = new Mesh(face.geometry, new ShaderMaterial({
      toneMapped: false,
      defines: { ASPECT: face.aspect.toFixed(4), POWER: face.power.toFixed(1), SQUARE: Number(face.power > 2) },
      uniforms: {
        feed: { value: this.target.texture }, live: { value: 0 }, limited: { value: 0 }, rim: { value: 0 },
        cue: { value: new Color(0xffffff) },
      },
      vertexShader: /* glsl */ `
        varying vec2 glass;
        void main() {
          glass = (uv * 2.0 - 1.0) * vec2(ASPECT, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D feed;
        uniform float live;
        uniform float limited;
        uniform float rim;
        uniform vec3 cue;
        varying vec2 glass;
        float line(float across, float along, float end) {
          float soft = fwidth(across);
          return (1.0 - smoothstep(0.006, 0.006 + soft, abs(across))) * step(0.16, abs(along)) * step(abs(along), end);
        }
        void main() {
          float radius = length(glass);
          // How far out this is toward the edge of the glass.
          #if SQUARE
            vec2 side = abs(glass) / vec2(ASPECT, 1.0);
            float outward = pow(pow(side.x, POWER) + pow(side.y, POWER), 1.0 / POWER);
          #else
            float outward = radius;
          #endif
          vec3 color = mix(vec3(0.006, 0.012, 0.010), sRGBTransferEOTF(texture2D(feed, glass / vec2(ASPECT, 1.0) * 0.5 + 0.5)).rgb, live);
          color *= 1.0 - 0.85 * smoothstep(0.84, 1.0, outward);
          color = mix(color, vec3(0.90, 1.0, 0.92), live * 0.85 * max(line(glass.x, glass.y, 0.42), line(glass.y, glass.x, 0.80)));
          float soft = fwidth(radius);
          color = mix(color, vec3(0.0), live * (1.0 - smoothstep(0.034, 0.034 + soft, radius)));
          color = mix(color, cue, live * (1.0 - smoothstep(0.024, 0.024 + soft, radius)));
          float off = abs(mod(atan(glass.y, glass.x) - rim + 3.14159265, 6.28318531) - 3.14159265);
          float edge = smoothstep(0.88, 0.88 + fwidth(outward), outward) * (1.0 - smoothstep(0.80, 0.84, off));
          color = mix(color, vec3(1.0, 0.45, 0.11), live * limited * edge);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }));
    this.glass.name = 'Scope picture';
    this.glass.position.z = 0.001;
    mount.add(this.glass, this.readout.mesh);
    if (import.meta.env?.DEV) {
      gestureTargets(this.handleMesh, (add) => add('grip/scope-handle'));
      gestureTargets(this.root, (add) => {
        if (!this.haul.open) return;
        const { root } = this, at = (part: Object3D) => root.worldToLocal(part.getWorldPosition(new Vector3()));
        for (const side of ['left', 'right'] as const) add(`grip/scope-${side}`, at(this.gripMeshes[side]));
        for (const key of scopeKeys) add(`trigger/${key}`, at(this.keys[key].cap));
      });
    }
  }

  /** Puts the scope away and hides it: a seat without one, or a view from outside the cabin. */
  hide() {
    this.haul.reset();
    this.steer.yaw = this.steer.pitch = 0;
    this.held = this.ready = false;
    this.handles.rest();
    this.root.visible = false;
  }

  /** The way a push steers, in radians to the left of the seat's front. */
  get heading() { return 0; }

  abstract along(hand: Vector3): number;

  /** Puts the parts where `haul` has them. `side` is -1 with Stick on left. */
  protected abstract pose(side: 1 | -1): void;

  /** Finds where the beam starts, in the world. The parts are where `pose` put them. */
  protected findLens(out: Vector3, place: ScopePlacement, aircraft: Object3D) {
    out.set(...place.lens!).applyQuaternion(aircraft.quaternion).add(aircraft.position);
  }

  /** Turns what looks along the beam, on a scope that has such a part. */
  protected showAim(_direction: Vector3) {}

  /** Presses a zoom key, which goes in even at the end of the scale. */
  pressZoom(action: 'zoom-in' | 'zoom-out') {
    if (!this.haul.open) return;
    this.keys[action].pressed = keyPress;
    this.zoom.turn(action === 'zoom-in' ? 1 : -1);
  }

  /** Presses RECENTER: the beam swings ahead of the aircraft at the usual zoom, and stays there until a hand takes a grip. */
  pressRecenter() {
    if (!this.haul.open) return;
    this.keys['beam-ahead'].pressed = keyPress;
    this.aim.recenter();
    this.zoom.reset();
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
      for (const lamp of this.lamps[i]) lamp.material.color.setHex(color);
    }
  }

  /**
   * Moves the scope in the seat, whose frame is `cockpit`, and says when it has just locked down or folded away.
   * As it locks, the beam starts ahead of the aircraft.
   */
  move(dt: number, cockpit: Object3D, aircraft: Object3D, place: ScopePlacement) {
    if (this.root.parent !== cockpit) cockpit.add(this.root);
    this.root.visible = true;
    const change = this.haul.update(dt);
    this.handles.update(dt, this.steer);
    this.pose(place.side);
    cockpit.updateWorldMatrix(true, false);
    this.findLens(this.lens, place, aircraft);
    if (change === 'out') {
      this.aim.recenter(true);
      this.view = openSky;
      this.zoom.reset();
    }
    const { open } = this.haul, { zoomPointer } = this;
    if (zoomPointer) {
      zoomPointer.rotation.z += (zoomScale[0] + (zoomScale[1] - zoomScale[0]) * this.zoom.along - zoomPointer.rotation.z) * (1 - Math.exp(-14 * dt));
    }
    for (const key of scopeKeys) this.moveKey(this.keys[key], dt);
    this.readout.mesh.visible = open;
    if (!open) {
      this.glass.material.uniforms.live.value = 0;
      this.ready = false;
      this.dial.point(undefined);
    }
    seatPoint(cockpit, this.handleMesh, this.handle);
    seatPoint(cockpit, this.gripMeshes.left, this.grips.left);
    seatPoint(cockpit, this.gripMeshes.right, this.grips.right);
    for (const key of scopeKeys) seatPoint(cockpit, this.keys[key].cap, this.keyPoints[key]);
    return change;
  }

  private moveKey(key: ScopeKey, dt: number) {
    key.pressed = Math.max(0, key.pressed - dt);
    key.cap.position.z = key.rest - (key.pressed ? 0.008 : 0);
  }

  /** Lights the handle and grips for the hands near them or on them. */
  showHands(handle: HandState, left: HandState, right: HandState) {
    this.handleMesh.material = handMaterial(handle, this.handleMaterial);
    this.gripMeshes.left.material = handMaterial(left, this.gripMaterial);
    this.gripMeshes.right.material = handMaterial(right, this.gripMaterial);
  }

  /** Moves the triggers with the fingers on them, and lights the key a hand is at. RECENTER also lights while the beam is lost. */
  showFingers(dt: number, left: boolean, right: boolean, zoomIn: boolean, zoomOut: boolean, recenter: boolean) {
    this.triggers.left.show(dt, left, this.ready, 'fire');
    this.triggers.right.show(dt, right, this.ready, 'fire');
    this.keys['zoom-in'].face.material = handMaterial(zoomIn ? 'near' : 'idle', this.keyMaterial);
    this.keys['zoom-out'].face.material = handMaterial(zoomOut ? 'near' : 'idle', this.keyMaterial);
    this.dial.light(this.haul.open && this.aim.lost, recenter);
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
    aim.update(dt, this.lens, aircraft.quaternion, this.steer, this.view, times, this.held);
    const cast = laser.drawOwn(aircraft, station, this.lens, aim.direction, terrain, targets, camera, reach, follow !== undefined && this.besideDot);
    aim.track(this.lens, cast.distance, cast.struck);
    this.view += (viewFor(cast.distance, cast.struck) / times - this.view) * (1 - Math.exp(-6 * dt));
    const color = laserCue(cast, reach);
    const { uniforms } = this.glass.material;
    (uniforms.cue.value as Color).setHex(color);
    uniforms.limited.value = aim.limited ? 1 : 0;
    uniforms.rim.value = aim.rimAngle;
    const state = launchState(this.facts, cast.struck, cast.distance, reach);
    this.ready = state === 'ready';
    this.refused = Math.max(0, this.refused - dt);
    this.readout.show(state, aim.limited, cast.struck ? cast.distance : undefined, this.refused > 0, times);
    this.dial.point(aim.local);
    this.showAim(aim.direction);
  }

  /**
   * Draws the glass from the lens, 30 times a second at most and only while the glass is in view. `hidden` is what the
   * lens must not see: the gunner's own aircraft, cockpit, beam and sight. The first call for a seat draws one wide
   * picture early, so the shaders it needs are built before the gunner first pulls the scope down.
   */
  drawPicture(now: number, hidden: readonly Object3D[], aircraft: Object3D) {
    if (!this.root.visible || this.pictureOff) return;
    const { open } = this.haul;
    if (this.warmed && (!open || now < this.nextPicture || !this.inView.sees(this.world.camera, this.glass, this.face.radius))) return;
    this.nextPicture = now + picturePeriod;
    const { camera } = this;
    const wide = !this.warmed;
    this.warmed = true;
    camera.fov = (wide ? radians(80) : this.view * this.face.share) * 180 / Math.PI;
    camera.updateProjectionMatrix();
    camera.position.copy(this.lens);
    if (open) {
      camera.up.copy(this.aim.up);
      camera.lookAt(this.start.copy(this.lens).add(this.aim.direction));
    } else camera.quaternion.copy(aircraft.quaternion);
    drawPicture(this.world, this.target, camera, hidden);
    if (open) this.glass.material.uniforms.live.value = 1;
  }
}

/**
 * The plate under a round scope, with RECENTER at its end on the free hand's side. Stick on left turns it round, part by part,
 * so the words still read.
 */
export class ScopePlate {
  private readonly bed: Object3D;
  private readonly parts: readonly (readonly [Object3D, number])[];

  constructor(model: Object3D) {
    this.bed = model.getObjectByName('Scope plate')!;
    this.parts = ['Scope recenter', 'Scope name', 'Scope lamp 1', 'Scope lamp 1 folded', 'Scope lamp 2', 'Scope lamp 2 folded'].map((name) => {
      const part = model.getObjectByName(name)!;
      return [part, part.position.x] as const;
    });
  }

  turn(side: 1 | -1) {
    this.bed.scale.x = side;
    for (const [part, x] of this.parts) part.position.x = x * side;
  }
}

/** Folded nearly flat under the roof, with the LASER plate's lower edge turned to the gunner. */
const foldedTilt = -1.2;
/** Where the Bulwark's scope hangs on the left: its hinge, folded and down, and where its column meets the roof. */
const roof = { x: -0.307, z: -0.50, folded: 0.33, down: 0.03, top: 0.60 } as const;
/** How far its handle moves between folded and down, in metres, so the scope keeps pace with the hand. */
export const roofHaul = 0.52;

/** The Bulwark nose's scope, which is hauled down from the roof on a column. */
export class RoofScope extends LaserScope {
  private readonly column: Object3D;
  private readonly rod: Object3D;
  private readonly head: Object3D;
  private readonly bar: Object3D;
  private readonly plate: ScopePlate;

  constructor(world: World, model: Object3D) {
    super(world, model, trims.bulwark, roofHaul);
    const named = (name: string) => model.getObjectByName(name)!;
    this.column = named('Scope column');
    this.rod = named('Scope rod');
    this.head = named('Scope head');
    this.bar = named('Scope handle');
    this.plate = new ScopePlate(model);
  }

  along(hand: Vector3) { return hand.y; }

  protected pose(side: 1 | -1) {
    const { travel } = this.haul, x = roof.x * side;
    this.plate.turn(side);
    const hinge = roof.folded + (roof.down - roof.folded) * travel;
    this.root.position.set(x, hinge, roof.z);
    this.root.rotation.y = Math.atan2(-x, -roof.z);
    this.column.scale.y = Math.max(0.01, roof.top - hinge);
    // The head unfolds over the last part of the haul, clear of the roof.
    const unfold = clamp((travel - 0.35) / 0.6, 0, 1);
    const eased = unfold * unfold * (3 - 2 * unfold);
    const centre = roof.down + scopeCentre[1];
    const facing = Math.atan2(centre, Math.hypot(x, roof.z));
    this.head.rotation.set(foldedTilt + eased * (facing - foldedTilt) + this.handles.lean.y * 0.07, this.handles.lean.x * 0.09, 0);
    for (let i = 0; i < this.lamps.length; i++) {
      this.lamps[i][0].visible = unfold > 0;
      this.lamps[i][1].visible = unfold === 0;
    }
    this.handles.stow(1 - eased, 1.75);
    // The handle runs out below the head as it comes down.
    this.bar.position.set(0, -0.062 - 0.258 * travel, 0.066);
    this.rod.scale.y = Math.max(0.01, -this.bar.position.y - 0.036);
    this.rod.position.y = this.bar.position.y + 0.036;
  }
}
