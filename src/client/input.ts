import { InputComponent, Quaternion, Vector3, type StatefulGamepad, type World } from '@iwsdk/core';
import { clamp, deadZone, expoCurve, neutralFlight } from '../shared/flight.ts';
import type { FlightCommand } from '../shared/flight.ts';
import { pitchCommand, yawCommand, type AimMount } from '../shared/aircraft.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { handheldTools, type HandheldTool } from '../shared/weapons.ts';
import type { CockpitAction, SeatControls, SwitchAction, ZoomKeyAction } from './cockpit-actions.ts';
import { controlLocations, noseGrip } from './cockpit-layout.ts';
import { readyAfterMenu } from './menu-input.ts';
import type { Fitting, GlideControls, ScopeControls, SeekerControls } from './haul.ts';
import { stickSteering } from './stick-tilt.ts';
import { pullOff } from './visor.ts';
import type { CockpitSettings, Store } from './settings.ts';

const SIDES = ['left', 'right'] as const;
const thumbstickDeadZone = 0.14;
/** Powered turret slew rates at full yoke, in radians per second. */
const TRAVERSE_RATE = 0.96;
const ELEVATION_RATE = 0.70;
/** The parts of the gunner's fittings a hand holds ([ADR 85](../../docs/adr/85-gunner-stations.md)). */
type FittingControl = 'Scope Handle' | 'Scope Grip' | 'Seeker Handle' | 'Station Handle' | 'Visor' | 'Glide Stick' | 'Seat Handle';
const fittingControls: ReadonlySet<unknown> = new Set<FittingControl>(
  ['Scope Handle', 'Scope Grip', 'Seeker Handle', 'Station Handle', 'Visor', 'Glide Stick', 'Seat Handle']);
type Control = 'Stick' | 'Throttle' | 'Aim Grip' | 'Designator' | 'Seeker' | FittingControl;
/** The control a hand takes from each tool's clip. */
const toolControls = { laser: 'Designator', seeker: 'Seeker' } as const satisfies Record<HandheldTool, Control>;
const heldTool = (control: Control | CockpitAction | null): HandheldTool | null =>
  control === 'Designator' ? 'laser' : control === 'Seeker' ? 'seeker' : null;
/** The desktop key that takes each tool and puts it back. */
const toolKeys = { KeyL: 'laser', KeyJ: 'seeker' } as const satisfies Record<string, HandheldTool>;
/** How near a hand must be to a tool's clip, or a fitting's handle or grips, to take it, in metres. */
const clipRadius = 0.10;
/** How far a grip is pushed for full deflection, in metres, on the yoke and the laser scope. */
const fullPush = 0.075;

function pulse(pad: StatefulGamepad | undefined, strength: number, ms: number) {
  const gamepad = pad?.gamepad as Gamepad & { hapticActuators?: { pulse(intensity: number, ms: number): Promise<boolean> }[] } | undefined;
  const actuator = gamepad?.hapticActuators?.[0];
  if (actuator) void actuator.pulse(strength, ms).catch(() => {});
}

/** How near a hand must be to a switch or key to press it with the trigger, in metres. */
const switchRadius = 0.085;
const zoomKeys = ['zoom-in', 'zoom-out'] as const satisfies readonly ZoomKeyAction[];
const seekerKeys = ['seeker', 'drop-lock'] as const satisfies readonly CockpitAction[];

const isFitting = (control: Control | CockpitAction | null): control is FittingControl => fittingControls.has(control);
/**
 * A finger is ahead of the hand that points it, so a hand that presses one of two close buttons is about this much nearer the
 * gunner than the button, in metres.
 */
const fingerAhead = 0.045;

const movementCodes = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight']);
const actions = new Map<string, CockpitAction>([['KeyR', 'reset'], ['KeyF', 'assist'],
  ['KeyV', 'recenter'], ['KeyC', 'view'], ['KeyB', 'drop'], ['KeyT', 'restart'], ['KeyG', 'cycle'],
  ['KeyH', 'hold'], ['KeyZ', 'zoom'], ['KeyX', 'drop-lock'], ['KeyM', 'map'], ['KeyN', 'map-mode'], ['KeyK', 'map-range'],
  ['KeyL', 'line-up']]);

interface Hand {
  pose: Vector3;
  origin: Vector3;
  /** How the hand is turned in the seat's frame, read while it squeezes, and how it was when it took what it holds. */
  turn: Quaternion;
  turnAtGrab: Quaternion;
  aimAtGrab: AimCommand;
  held: Control | null;
  /** What the hand is at. */
  hover: Control | CockpitAction | null;
  tracked: boolean;
  armed: boolean;
  stickReady: boolean;
  squeeze: boolean;
  trigger: boolean;
  triggerDown: boolean;
  /** A or X has just been pressed. */
  faceDown: boolean;
  /** This pull of the trigger already pressed a key or launched something, so it does not go on to fire the guns. */
  spent: boolean;
  thumbX: number;
  thumbY: number;
  /** The laser scope grip this hand is at or holding. */
  scopeGrip: 'left' | 'right';
  /** Which of the bomb station's handles it is at or holding. */
  part: number;
}

function makeHand(): Hand {
  return {
    pose: new Vector3(), origin: new Vector3(), turn: new Quaternion(), turnAtGrab: new Quaternion(), aimAtGrab: { yaw: 0, pitch: 0 },
    held: null, hover: null, tracked: false, armed: false, stickReady: false, squeeze: false,
    trigger: false, triggerDown: false, faceDown: false, spent: false, thumbX: 0, thumbY: 0, scopeGrip: 'left', part: 0,
  };
}

/**
 * Turns keyboard, mouse, gamepad and tracked controllers into flight and aim commands and cockpit actions.
 * Seat permissions come from `SeatControls`; preferences come from the settings store.
 */
export class CockpitInput {
  readonly keys = new Set<string>();
  readonly hands = { left: makeHand(), right: makeHand() };
  readonly flight: FlightCommand = neutralFlight(0.5);
  /** Where the pilot has the stick, before expo shapes it into `flight`. The cockpit's stick is drawn here. */
  readonly stick = { pitch: 0, roll: 0 };
  readonly aim: AimCommand = { yaw: 0, pitch: 0 };
  /** Seat-local displacement of the hand holding the Portside aiming lever. */
  readonly windowGrip = new Vector3();
  private readonly windowGrab = new Vector3();
  readonly glide: AimCommand = { yaw: 0, pitch: 0 };
  flyingGlide = false;
  readonly pointer = { x: 0, y: 0, active: false, dirty: false };
  readonly look = { yaw: 0, pitch: 0 };
  chase = false;
  /** Powered-nose yoke offset in metres: 0 standard, positive near, negative far. */
  noseReach = 0;
  /** The yoke's deflection in the gunner's view, -1 to 1: positive is right and up. */
  readonly yoke = { yaw: 0, pitch: 0 };
  /** How hard the slew motor is working, 0 to 1. */
  slew = 0;
  /** Radians the gunner's view is rolled about its line of sight to keep the horizon level. */
  viewRoll = 0;
  private yokeOwners = 0;
  private yokeSafe = false;
  scopeZoom = 1;
  gun = false;
  /** The console switches in the seat's frame, set by the cockpit for the current seat. */
  switchPoints: readonly { action: SwitchAction; point: Vector3 }[] = [];
  /** Hands at the crew screen, which takes their buttons and thumbstick while they are there. */
  atScreen: { readonly left: boolean; readonly right: boolean } = { left: false, right: false };
  /**
   * The handheld tools' clips in the seat's frame, set by the game for a seat that carries them
   * ([ADR 63](../../docs/adr/63-gunner-tools.md)). In VR a hand squeezes at a clip to take its tool and lets go to put
   * it back; on desktop L takes the laser designator and J the Seeker, and the same key puts it back. The gunner holds
   * one tool at a time, so the aim message carries at most one.
   */
  readonly toolClips: Record<HandheldTool, Vector3 | null> = { laser: null, seeker: null };
  /** The tool in hand, and in VR the hand holding it; on desktop the hand is null. */
  tool: HandheldTool | null = null;
  toolHand: 'left' | 'right' | null = null;
  /** The held tool's grip position and pointing rotation in the seat's frame, as hand poses are. */
  readonly toolPose = { position: new Vector3(), rotation: new Quaternion() };
  /**
   * The laser scope of a seat that has one, set by the game ([ADR 85](../../docs/adr/85-gunner-stations.md)). In VR a hand
   * hauls it down by its handle and pushes it back up, and either hand steers it by its grips. The guns stay on the
   * yoke, so the beam can hold its spot while the gunner shoots.
   */
  scope: ScopeControls | null = null;
  private scopeOwners = 0;
  /**
   * The Seeker of a seat that has one on the yoke, set by the game. A hand lifts its eye by the handle and shuts it again.
   * While it is up, a finger on FIRE launches it and one on DROP LOCK lets go of its target. The yoke still aims, and its
   * triggers still fire the guns.
   */
  seeker: SeekerControls | null = null;
  /**
   * The glide bomb's station in a seat that has one, set by the game. Any of its handles pulls it down and puts it away. Down,
   * its button or the trigger on its stick launches, and the stick then flies the bomb. A hand on the visor can also pull it to
   * the gunner's face, and then only the bomb's cockpit is in reach.
   */
  bomb: GlideControls | null = null;
  /** Where the gunner's eyes are in the seat's frame, set by the rig in VR. */
  readonly eye = new Vector3();
  private wasInBomb = false;
  private wasFlying = false;
  private readonly goal = new Vector3();
  private readonly direction = new Vector3();
  private readonly rayRotation = new Quaternion();
  private readonly stickMoved = new Vector3();
  // IWER labels all synthetic space positions as emulated. A native controller
  // reporting an estimated position cannot safely drive a held lever.
  private readonly iwer = import.meta.env.DEV && 'IWER_DEVICE' in window && !Reflect.get(window, 'IWER_NATIVE_OVERRIDE');
  private drag: 'stick' | 'look' | 'throttle' | null = null;
  private dragPointer: number | null = null;
  private dragX = 0;
  private dragY = 0;
  private padArmed = false;
  private padIndex: number | undefined;
  private padLook = false;
  private padReset = false;
  private padRecenter = false;
  private padAssist = false;
  private padBomb = false;
  private padFire = false;

  private readonly canvas: HTMLElement;
  private readonly controls: SeatControls;
  private readonly settings: Store<CockpitSettings>;
  private readonly enabled: () => boolean;
  private readonly action: (action: CockpitAction) => void;

  constructor(canvas: HTMLElement, controls: SeatControls, settings: Store<CockpitSettings>,
    enabled: () => boolean, action: (action: CockpitAction) => void) {
    this.canvas = canvas;
    this.controls = controls;
    this.settings = settings;
    this.enabled = enabled;
    this.action = action;
    window.addEventListener('keydown', (event) => {
      const interactive = (event.target as HTMLElement | null)?.closest('input, select, button, textarea, summary');
      if (interactive && (event.key === ' ' || event.key.startsWith('Arrow') ||
        (event.target as HTMLElement).matches('input, select, textarea'))) return;
      const seat = this.controls.capabilities;
      if (!seat.role || !this.enabled() || event.repeat || event.altKey || event.metaKey ||
        (event.ctrlKey && !movementCodes.has(event.code))) return;
      const tool = toolKeys[event.code as keyof typeof toolKeys];
      if (tool && (tool === 'laser' ? seat.designator : seat.seeker)) {
        this.tool = this.tool === tool ? null : tool;
        this.toolHand = null;
        return;
      }
      const action = actions.get(event.code);
      if (action) this.action(action);
      if (seat.gunner && event.code === 'Space') this.action(this.launchAction());
      if (movementCodes.has(event.code) && (event.code !== 'Space' || seat.armedAircraft || seat.gunner)) {
        this.keys.add(event.code);
        event.preventDefault();
      }
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => {
      const role = this.controls.capabilities.role;
      if (!role || !this.enabled() || event.pointerType === 'touch' || this.drag) return;
      if (event.button === 2 && !this.flyingGlide) { this.drag = 'look'; this.pointer.active = false; }
      else if (event.button === 0 && role === 'pilot') this.drag = event.altKey ? 'throttle' : 'stick';
      else return;
      this.dragX = 0;
      this.dragY = 0;
      this.dragPointer = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      const role = this.controls.capabilities.role;
      if (!role || !this.enabled() || event.pointerType === 'touch') return;
      if (this.drag === 'look') {
        this.look.yaw -= event.movementX * 0.006;
        this.look.pitch -= event.movementY * 0.006;
      } else if (this.drag === 'stick') {
        this.dragX = clamp(this.dragX + event.movementX / 100);
        this.dragY = clamp(this.dragY + event.movementY / 100);
      } else if (this.drag === 'throttle') {
        this.flight.throttle = clamp(this.flight.throttle - event.movementY / 200, 0, 1);
      } else if (role === 'observer') {
        const rect = canvas.getBoundingClientRect();
        this.pointer.x = event.clientX - rect.left;
        this.pointer.y = event.clientY - rect.top;
        this.pointer.active = true;
        this.pointer.dirty = true;
      }
    });
    const endDrag = (event: PointerEvent) => {
      if (event.pointerId === this.dragPointer) { this.drag = null; this.dragPointer = null; }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
    canvas.addEventListener('pointerleave', () => { this.pointer.active = false; });
    canvas.addEventListener('wheel', (event) => {
      if (this.controls.capabilities.role !== 'pilot' || !this.enabled()) return;
      this.flight.throttle = clamp(this.flight.throttle - Math.sign(event.deltaY) * 0.035, 0, 1);
      event.preventDefault();
    }, { passive: false });
  }

  /** What the fire control launches: the pointed tool's missile, or the selected guided weapon. */
  private launchAction(): CockpitAction {
    return this.tool === 'laser' || this.tool === 'seeker' ? this.tool : 'launch';
  }

  private hasControl() { return this.keys.has('ControlLeft') || this.keys.has('ControlRight'); }

  /** Puts back the tool in hand, as a fitting locks out: the gunner has one out at a time. */
  dropTool() {
    if (this.toolHand) this.hands[this.toolHand].held = null;
    this.tool = this.toolHand = null;
  }

  /** Turns the gunner's aim without letting go of the lever: a held grip keeps its place from the new aim. */
  setAim(yaw: number, pitch: number) {
    for (const side of SIDES) {
      const { aimAtGrab } = this.hands[side];
      aimAtGrab.yaw += yaw - this.aim.yaw;
      aimAtGrab.pitch += pitch - this.aim.pitch;
    }
    this.aim.yaw = yaw;
    this.aim.pitch = pitch;
  }

  cycleScopeZoom() {
    this.scopeZoom = this.scopeZoom === 4 ? 1 : this.scopeZoom * 2;
    for (const side of SIDES) {
      const hand = this.hands[side];
      if (hand.held !== 'Aim Grip') continue;
      hand.origin.copy(hand.pose);
      hand.aimAtGrab.yaw = this.aim.yaw;
      hand.aimAtGrab.pitch = this.aim.pitch;
    }
  }

  /** Drops every held control and key. */
  resetTransient() {
    this.keys.clear();
    if (this.dragPointer !== null && this.canvas.hasPointerCapture(this.dragPointer)) {
      this.canvas.releasePointerCapture(this.dragPointer);
    }
    this.drag = null;
    this.dragPointer = null;
    this.pointer.active = false;
    this.pointer.dirty = false;
    this.padArmed = false;
    this.yokeOwners = 0;
    this.yokeSafe = false;
    this.yoke.yaw = this.yoke.pitch = 0;
    this.windowGrip.set(0, 0, 0);
    this.slew = 0;
    this.tool = this.toolHand = null;
    this.scopeOwners = 0;
    this.seeker?.haul.release();
    this.bomb?.haul.release();
    this.bomb?.visor.release();
    if (this.scope) {
      this.scope.haul.release();
      this.scope.steer.yaw = this.scope.steer.pitch = this.scope.push.x = this.scope.push.y = 0;
      this.scope.push.held = false;
    }
    for (const side of SIDES) this.loseHand(this.hands[side]);
    this.neutral();
    this.glide.yaw = this.glide.pitch = 0;
  }

  recenter() {
    this.resetTransient();
    this.look.yaw = 0;
    this.look.pitch = 0;
  }

  private neutral() {
    this.gun = false;
    this.flight.pitch = 0;
    this.flight.roll = 0;
    this.flight.yaw = 0;
    this.stick.pitch = this.stick.roll = 0;
  }

  /** Remembers where the stick is, then softens it around center by the pilot's expo setting. */
  private shapeStick() {
    const { expo } = this.settings.value;
    this.stick.pitch = this.flight.pitch;
    this.stick.roll = this.flight.roll;
    this.flight.pitch = expoCurve(this.flight.pitch, expo);
    this.flight.roll = expoCurve(this.flight.roll, expo);
  }

  desktop(dt: number) {
    const k = this.keys;
    const seat = this.controls.capabilities;
    const { sensitivity } = this.settings.value;
    this.neutral();
    const pad = Array.from(navigator.getGamepads?.() ?? []).find((item) => item?.mapping === 'standard');
    if (this.padIndex !== pad?.index) {
      this.padIndex = pad?.index;
      this.padArmed = false;
    }
    const button = (index: number) => pad?.buttons[index]?.pressed ?? false;
    let x = pad?.axes[0] ?? 0;
    let y = pad?.axes[1] ?? 0;
    let yaw = pad?.axes[2] ?? 0;
    if (pad && !this.padArmed && Math.max(Math.abs(x), Math.abs(y), Math.abs(yaw), Math.abs(pad?.axes[3] ?? 0)) < 0.18 &&
      ![0, 1, 2, 3, 4, 5, 6, 7, 9].some(button)) this.padArmed = true;
    if (!this.padArmed) x = y = yaw = 0;
    const use = (index: number) => this.padArmed && button(index);
    if (this.flyingGlide) {
      const right = k.has('KeyD') || k.has('ArrowRight');
      const left = k.has('KeyA') || k.has('ArrowLeft');
      const up = k.has('KeyW') || k.has('ArrowUp');
      const down = k.has('KeyS') || k.has('ArrowDown');
      const usingPad = Math.abs(x) > 0.14 || Math.abs(y) > 0.14;
      if (usingPad) this.pointer.active = false;
      const mouseX = this.pointer.active ? this.pointer.x / this.canvas.clientWidth * 2 - 1 : 0;
      const mouseY = this.pointer.active ? 1 - this.pointer.y / this.canvas.clientHeight * 2 : 0;
      this.glide.yaw = right || left ? Number(right) - Number(left) :
        clamp(deadZone(usingPad ? x : mouseX, usingPad ? 0.14 : 0.09) * sensitivity);
      this.glide.pitch = up || down ? Number(up) - Number(down) :
        clamp(deadZone(usingPad ? -y : mouseY, usingPad ? 0.14 : 0.09) * sensitivity);
    } else if (seat.role === 'observer') {
      if (Math.abs(x) > 0.14 || Math.abs(y) > 0.14) {
        this.pointer.active = false;
        this.pointer.dirty = false;
        this.aim.yaw = clamp(this.aim.yaw + deadZone(x, 0.14) * dt * sensitivity / this.scopeZoom);
        this.aim.pitch = clamp(this.aim.pitch - deadZone(y, 0.14) * dt * sensitivity / this.scopeZoom);
      }
    } else {
      const right = k.has('KeyD') || k.has('ArrowRight');
      const left = k.has('KeyA') || k.has('ArrowLeft');
      const up = k.has('KeyS') || k.has('ArrowDown');
      const down = k.has('KeyW') || k.has('ArrowUp');
      this.flight.roll = clamp(Number(right) - Number(left) + (this.drag === 'stick' ? this.dragX : deadZone(x)) * sensitivity);
      this.flight.pitch = clamp(Number(up) - Number(down) + (this.drag === 'stick' ? this.dragY : deadZone(y)) * sensitivity);
      this.shapeStick();
      this.flight.yaw = clamp(Number(k.has('KeyE')) - Number(k.has('KeyQ')) + deadZone(yaw) * sensitivity);
      const more = k.has('ShiftLeft') || k.has('ShiftRight') || use(7) || use(5);
      const less = this.hasControl() || use(6) || use(4);
      this.flight.throttle = clamp(this.flight.throttle + (Number(more) - Number(less)) * dt * 0.36, 0, 1);
    }
    if (!this.flyingGlide && (seat.armedAircraft || seat.gunner)) {
      // With a tool in hand, the fire control launches its missile instead of firing the turret.
      this.gun = !this.tool && (k.has('Space') || use(0));
      if (use(1) && !this.padBomb) this.action(seat.gunner ? 'cycle' : 'drop');
      if (seat.gunner && use(0) && !this.padFire) this.action(this.launchAction());
    }
    this.padBomb = use(1);
    this.padFire = use(0);
    if (use(2) && !this.padLook) this.action('view');
    if (use(3) && !this.padRecenter) this.action('recenter');
    if (use(9) && !this.padReset) this.action('reset');
    if (use(5) && use(4) && !this.padAssist) this.action('assist');
    this.padLook = use(2);
    this.padRecenter = use(3);
    this.padReset = use(9);
    this.padAssist = use(5) && use(4);
  }

  private loseHand(hand: Hand) {
    hand.hover = hand.held = null;
    hand.armed = hand.tracked = hand.squeeze = hand.stickReady = false;
    hand.trigger = hand.triggerDown = hand.faceDown = false;
    hand.thumbX = hand.thumbY = 0;
  }

  xr(world: World, frame: XRFrame, reference: XRReferenceSpace, recenterOffset: Vector3, rigYaw: Quaternion, dt: number, mount: AimMount | undefined) {
    this.neutral();
    const seat = this.controls.capabilities;
    const { mirror, sensitivity } = this.settings.value;
    const pilot = seat.role === 'pilot';
    const stickSide = mirror ? 'left' : 'right';
    this.glide.yaw = this.glide.pitch = 0;
    this.windowGrip.set(0, 0, 0);
    const linked = this.bomb?.visor.on ?? false;
    if (linked !== this.wasInBomb) {
      // The hands are somewhere else now. The visor stays in the hand that moved it, and so does the stick, which steers from where
      // it was taken in either place.
      this.wasInBomb = linked;
      for (const side of SIDES) {
        const { held } = this.hands[side];
        if (held === 'Visor') pulse(world.input.xr.gamepads[side], 0.5, 60);
        else if (held !== 'Glide Stick') this.hands[side].held = null;
      }
    }
    if (this.flyingGlide !== this.wasFlying) {
      // However a hand has the stick as the bomb goes, that is straight ahead.
      this.wasFlying = this.flyingGlide;
      for (const side of SIDES) if (this.hands[side].held === 'Glide Stick') {
        this.hands[side].origin.copy(this.hands[side].pose);
        this.hands[side].turnAtGrab.copy(this.hands[side].turn);
      }
    }
    for (const side of SIDES) {
      const hand = this.hands[side];
      const other = this.hands[side === 'left' ? 'right' : 'left'];
      const pad = world.input.xr.gamepads[side];
      const source = pad?.inputSource;
      const space = source?.gripSpace;
      const tracking = space && frame.getPose(space, reference);
      if (!pad || !tracking || (tracking.emulatedPosition && !this.iwer)) {
        if (this.toolHand === side) this.tool = this.toolHand = null;
        // A hand out of the cameras' sight for a moment still has the bomb's stick if it still squeezes. The bomb flies
        // straight until it is seen again.
        if (hand.held === 'Glide Stick' && pad?.getButtonPressed(InputComponent.Squeeze)) {
          hand.tracked = false;
          hand.hover = null;
        } else this.loseHand(hand);
        continue;
      }
      hand.tracked = true;
      const { position } = tracking.transform;
      hand.pose.set(position.x, position.y, position.z).applyQuaternion(rigYaw).add(recenterOffset);
      const squeeze = pad.getButtonPressed(InputComponent.Squeeze);
      const trigger = pad.getButtonPressed(InputComponent.Trigger);
      hand.trigger = trigger;
      hand.triggerDown = pad.getButtonDown(InputComponent.Trigger);
      hand.faceDown = pad.getButtonDown(InputComponent.A_Button) || pad.getButtonDown(InputComponent.X_Button);
      if (!trigger) hand.spent = false;
      if (squeeze) {
        const ray = frame.getPose(source.targetRaySpace, reference);
        if (ray) {
          const q = ray.transform.orientation;
          hand.turn.set(q.x, q.y, q.z, q.w).premultiply(rigYaw);
        }
      }
      const axes = pad.getAxesValues(InputComponent.Thumbstick);
      const x = axes?.x ?? 0;
      const y = axes?.y ?? 0;
      const atScreen = this.atScreen[side];
      hand.stickReady = readyAfterMenu(hand.stickReady, atScreen,
        Math.abs(x) < thumbstickDeadZone && Math.abs(y) < thumbstickDeadZone);
      hand.thumbX = hand.stickReady ? deadZone(x, thumbstickDeadZone) : 0;
      hand.thumbY = hand.stickReady ? deadZone(y, thumbstickDeadZone) : 0;
      const control: Control = !pilot ? 'Aim Grip' : side === stickSide ? 'Stick' : 'Throttle';
      const location = control === 'Aim Grip' ? controlLocations.aim :
        control === 'Stick' ? controlLocations.stick : controlLocations.throttle;
      this.goal.copy(location);
      if (seat.poweredTurret && control === 'Aim Grip') noseGrip(side, this.noseReach, this.goal);
      else if (mirror) this.goal.x *= -1;
      if (control === 'Throttle') this.goal.z -= (this.flight.throttle - 0.5) * 0.22;
      const grabRadius = seat.poweredTurret ? 0.135 : 0.17;
      const reach = hand.pose.distanceToSquared(this.goal);
      hand.hover = reach < grabRadius ** 2 && !linked ? control : null;
      // A tool's clip, when no tool is in hand and the clip is nearer than the grip.
      let nearer = hand.hover === null ? Infinity : reach;
      for (const tool of handheldTools) {
        const clip = this.toolClips[tool];
        if (!clip || this.tool !== null || linked) continue;
        const toClip = hand.pose.distanceToSquared(clip);
        if (toClip >= clipRadius ** 2 || toClip >= nearer) continue;
        hand.hover = toolControls[tool];
        nearer = toClip;
      }
      if (!hand.held) hand.hover = this.reachFitting(hand, nearer) ?? hand.hover;
      const switchNear = this.pressSwitch(hand, pad, squeeze);
      hand.armed = readyAfterMenu(hand.armed, atScreen, !squeeze && !trigger && !pad.getButtonPressed(InputComponent.B_Button) &&
        !pad.getButtonPressed(InputComponent.Y_Button) &&
        !pad.getButtonPressed(InputComponent.A_Button) && !pad.getButtonPressed(InputComponent.X_Button));
      if (!squeeze) hand.held = null;
      if (this.toolHand === side && heldTool(hand.held) === null) this.tool = this.toolHand = null;
      const clipped = heldTool(hand.hover);
      if (hand.armed && squeeze && !hand.squeeze && clipped && !hand.held) {
        hand.held = toolControls[clipped];
        this.tool = clipped;
        this.toolHand = side;
        // One beam or Seeker out at a time: taking a tool sends the others home.
        this.scope?.haul.send(false);
        this.seeker?.haul.send(false);
        pulse(pad, 0.3, 45);
      }
      if (hand.armed && squeeze && !hand.squeeze && hand.hover === control &&
        (!seat.windowGun || other.held !== 'Aim Grip')) {
        hand.held = control;
        hand.origin.copy(hand.pose);
        if (seat.windowGun) this.windowGrab.copy(hand.pose);
        hand.aimAtGrab.yaw = this.aim.yaw;
        hand.aimAtGrab.pitch = this.aim.pitch;
        pulse(pad, 0.18, 35);
      }
      this.takeFitting(hand, pad, squeeze);
      hand.squeeze = squeeze;
      if (hand.armed && (pad.getButtonDown(InputComponent.B_Button) || pad.getButtonDown(InputComponent.Y_Button))) this.action('recenter');
      const face = hand.armed && hand.faceDown;
      if (seat.armedAircraft && side === stickSide && face) this.action('drop');
      // The throttle hand's A or X works the hold, so neither frequent pilot action needs a reach.
      if ((seat.crewPilot || seat.rotaryPilot) && side !== stickSide && face) this.action('hold');
      if (seat.scopeAvailable && hand.armed && pad.getButtonDown(InputComponent.Thumbstick)) this.action('zoom');
      const holding = heldTool(hand.held);
      if (holding) {
        // The tool points along the controller's pointing ray; the model sits at the grip.
        this.toolPose.position.copy(hand.pose);
        this.toolPose.rotation.copy(hand.turn);
        if (hand.armed && pad.getButtonDown(InputComponent.Trigger)) this.action(holding);
      } else if (hand.held === 'Scope Grip') {
        // The guns' trigger is on the yoke, so this one launches at the beam's dot.
        if (hand.armed && pad.getButtonDown(InputComponent.Trigger) && this.scope) {
          hand.spent = true;
          this.launchFrom(this.scope, pad, 'laser');
        }
      } else if (hand.held === 'Glide Stick') {
        if (this.bomb) {
          stickSteering(hand.turnAtGrab, hand.turn, this.stickMoved.subVectors(hand.pose, hand.origin), this.bomb.heading,
            sensitivity, this.glide);
          if (hand.armed && hand.triggerDown && !this.flyingGlide) {
            hand.spent = true;
            this.launchBomb(this.bomb, pad);
          }
        }
      } else if (hand.held === 'Stick') {
        this.gun = seat.armedAircraft && hand.armed && trigger;
        this.flight.roll = deadZone((hand.pose.x - hand.origin.x) * sensitivity / 0.13);
        this.flight.pitch = deadZone((hand.pose.z - hand.origin.z) * sensitivity / 0.13);
      } else if (hand.held === 'Throttle') {
        // The throttle hand's trigger releases a bomb, as the stick's fires the gun (ADR 62). A/X on the stick still drops.
        if (seat.armedAircraft && hand.armed && pad.getButtonDown(InputComponent.Trigger)) this.action('drop');
        // Integrate displacement since the last pose so regrabbing never jumps the lever.
        this.flight.throttle = clamp(this.flight.throttle + (hand.origin.z - hand.pose.z) * (seat.rotaryPilot ? 2.8 : 3.8), 0, 1);
        hand.origin.copy(hand.pose);
      } else if (hand.held === 'Aim Grip' && !seat.poweredTurret) {
        this.aim.yaw = clamp(hand.aimAtGrab.yaw + (hand.pose.x - hand.origin.x) * sensitivity / (0.20 * this.scopeZoom));
        const elevation = seat.windowGun ? hand.pose.z - hand.origin.z : hand.pose.y - hand.origin.y;
        this.aim.pitch = clamp(hand.aimAtGrab.pitch + elevation * sensitivity / (0.16 * this.scopeZoom));
        if (seat.windowGun) this.windowGrip.subVectors(hand.pose, this.windowGrab);
        if (seat.gunner && hand.armed && trigger) {
          this.gun = true;
          // The grip fires only guns: a trigger pull fires the Burst cannon where the station has one.
          if (seat.gunChoice && pad.getButtonDown(InputComponent.Trigger)) this.action('launch');
        }
      } else if (!pilot && !seat.poweredTurret && !linked && mount && hand.armed && trigger && !switchNear &&
        (!seat.windowGun || other.held !== 'Aim Grip')) {
        const ray = frame.getPose(source.targetRaySpace, reference);
        if (ray) {
          const q = ray.transform.orientation;
          this.rayRotation.set(q.x, q.y, q.z, q.w).premultiply(rigYaw);
          this.direction.set(0, 0, -1).applyQuaternion(this.rayRotation);
          this.aim.yaw = yawCommand(mount, Math.atan2(this.direction.x, -this.direction.z) * sensitivity);
          this.aim.pitch = pitchCommand(mount, Math.asin(this.direction.y) * sensitivity);
        }
      }
      // Grab only (ADR 63): the tool in hand is the weapon, so A or X cycles only between two built-in guns.
      if (seat.gunChoice && face) this.action('cycle');
    }
    if (this.seeker) this.haulFitting(world, this.seeker, 'Seeker Handle');
    if (this.scope) this.updateScope(world, this.scope, sensitivity);
    if (this.bomb) {
      this.carryVisor(world, this.bomb);
      this.haulFitting(world, this.bomb, 'Station Handle');
    }
    if (seat.poweredTurret) this.updatePoweredYoke(dt, seat.gunner, seat.gunChoice, mirror, sensitivity, mount, linked);
    if (pilot) {
      const stick = this.hands[stickSide];
      const other = this.hands[stickSide === 'left' ? 'right' : 'left'];
      if (stick.held !== 'Stick') {
        this.flight.pitch = clamp(stick.thumbY * sensitivity);
        this.flight.roll = clamp(stick.thumbX * sensitivity);
      }
      this.shapeStick();
      this.flight.yaw = clamp(other.thumbX * sensitivity);
      if (other.held !== 'Throttle') this.flight.throttle = clamp(this.flight.throttle - other.thumbY * dt * 0.36, 0, 1);
    }
  }

  /** Presses the switch or key a free hand is at with its trigger, and returns the nearest one within its reach. */
  private pressSwitch(hand: Hand, pad: StatefulGamepad, squeeze: boolean) {
    const { bomb } = this;
    let near: SwitchAction | ZoomKeyAction | 'glide' | 'seeker' | 'drop-lock' | undefined;
    let nearest = switchRadius ** 2;
    if (!bomb?.visor.on) {
      for (const { action, point } of this.switchPoints) {
        const distance = hand.pose.distanceToSquared(point);
        if (distance >= nearest) continue;
        nearest = distance;
        near = action;
      }
      if (this.scope?.haul.open) for (const action of zoomKeys) {
        const distance = hand.pose.distanceToSquared(this.scope.zoomKeys[action]);
        if (distance >= nearest) continue;
        nearest = distance;
        near = action;
      }
      if (this.seeker?.haul.open) for (const action of seekerKeys) {
        const { x, y, z } = action === 'seeker' ? this.seeker.fire : this.seeker.drop, { pose } = hand;
        const distance = (pose.x - x) ** 2 + (pose.y - y) ** 2 + (pose.z - fingerAhead - z) ** 2;
        if (distance >= nearest) continue;
        nearest = distance;
        near = action;
      }
    }
    if (bomb && (bomb.haul.travel > 0.5 || bomb.visor.on) && hand.pose.distanceToSquared(bomb.fire) < nearest) near = 'glide';
    if (!near || hand.held) return near;
    // Let squeeze pick up a nearby grip even if the same hand can reach a switch.
    if (!squeeze || !hand.hover) hand.hover = near;
    if (hand.armed && !squeeze && pad.getButtonDown(InputComponent.Trigger)) {
      hand.spent = true;
      if (near === 'glide') this.launchBomb(bomb!, pad);
      else if (near === 'seeker') this.launchFrom(this.seeker!, pad, 'seeker');
      else {
        pulse(pad, 0.3, 30);
        this.action(near);
      }
    }
    return near;
  }

  /** Closes a hand on the part of a fitting it is at, as it squeezes. */
  private takeFitting(hand: Hand, pad: StatefulGamepad, squeeze: boolean) {
    if (!hand.armed || !squeeze || hand.squeeze || hand.held || !isFitting(hand.hover)) return;
    // One hand at a time on a handle or the stick.
    if (hand.hover !== 'Scope Grip' && (this.hands.left.held === hand.hover || this.hands.right.held === hand.hover)) return;
    hand.held = hand.hover;
    hand.origin.copy(hand.pose);
    hand.turnAtGrab.copy(hand.turn);
    if (hand.held === 'Station Handle') this.bomb!.part = hand.part;
    const hauled = hand.held === 'Scope Handle' ? this.scope : hand.held === 'Seeker Handle' ? this.seeker :
      hand.held === 'Station Handle' ? this.bomb : null;
    hauled?.haul.grab(hauled.along(hand.pose));
    if (hand.held === 'Visor') this.bomb!.takeVisor(hand.pose);
    pulse(pad, 0.3, 45);
  }

  /**
   * Offers a fitting's handle, the glide bomb's stick, or a grip of the scope while it is down, to a free hand nearer it than to
   * anything else.
   */
  private reachFitting(hand: Hand, nearest: number): Control | null {
    const { bomb } = this, linked = bomb?.visor.on;
    const scope = linked ? null : this.scope, seeker = linked ? null : this.seeker;
    let near: Control | null = null;
    let nearer = Math.min(nearest, clipRadius ** 2);
    if (bomb) {
      const toStick = bomb.haul.open || linked ? hand.pose.distanceToSquared(bomb.grip) : Infinity;
      if (toStick < nearer) {
        near = 'Glide Stick';
        nearer = toStick;
      }
      const toSeat = linked ? hand.pose.distanceToSquared(bomb.seat) : Infinity;
      if (toSeat < nearer) {
        near = 'Seat Handle';
        nearer = toSeat;
      }
      // The station is out of reach in the bomb.
      if (!linked) for (let part = 0; part < bomb.handles.length; part++) {
        const toHandle = hand.pose.distanceToSquared(bomb.handles[part]);
        if (toHandle >= nearer) continue;
        // Down, the visor also comes on to the gunner's face. The lid only goes back down.
        near = bomb.haul.open && part < 2 ? 'Visor' : 'Station Handle';
        hand.part = part;
        nearer = toHandle;
      }
    }
    const toSeeker = seeker ? hand.pose.distanceToSquared(seeker.handle) : Infinity;
    if (toSeeker < nearer) {
      near = 'Seeker Handle';
      nearer = toSeeker;
    }
    if (!scope) return near;
    const toHandle = hand.pose.distanceToSquared(scope.handle);
    if (toHandle < nearer) {
      near = 'Scope Handle';
      nearer = toHandle;
    }
    if (scope.haul.open) for (const side of SIDES) {
      const toGrip = hand.pose.distanceToSquared(scope.grips[side]);
      if (toGrip >= nearer) continue;
      near = 'Scope Grip';
      hand.scopeGrip = side;
      nearer = toGrip;
    }
    return near;
  }

  /** Pulls a fitting's trigger, or presses its button. The controller kicks for a launch, and only ticks when nothing will go. */
  private launchFrom({ ready }: Fitting, pad: StatefulGamepad | undefined, action: 'laser' | 'seeker' | 'glide') {
    pulse(pad, ready ? 0.9 : 0.2, ready ? 140 : 35);
    this.action(action);
  }

  /** Launches a glide bomb, unless its station is not locked down yet. */
  private launchBomb(bomb: GlideControls, pad: StatefulGamepad | undefined) {
    if (bomb.haul.open) return this.launchFrom(bomb, pad, 'glide');
    pulse(pad, 0.2, 35);
    this.action('bomb-stowed');
  }

  /** Moves the visor with the hand on it, and takes a gunner who pulls the handle in the bomb back to their seat. */
  private carryVisor(world: World, bomb: GlideControls) {
    const { left, right } = this.hands, { visor } = bomb;
    const seat = left.held === 'Seat Handle' ? left : right.held === 'Seat Handle' ? right : undefined;
    if (seat && seat.pose.distanceTo(seat.origin) > pullOff) {
      seat.held = null;
      pulse(world.input.xr.gamepads[seat === left ? 'left' : 'right'], 0.5, 60);
      visor.leave();
    }
    const side = left.held === 'Visor' ? 'left' : right.held === 'Visor' ? 'right' : undefined;
    if (!side) return visor.release();
    const hand = this.hands[side];
    const goes = bomb.haul.open ? bomb.carryVisor(hand.pose) : 'shut';
    if (!goes) return;
    visor.release();
    hand.held = null;
    if (goes === 'shut') bomb.haul.send(false);
    else {
      hand.held = 'Station Handle';
      bomb.part = hand.part;
      bomb.haul.grab(bomb.along(hand.pose));
    }
  }

  /** Moves a fitting with the hand on its handle. */
  private haulFitting(world: World, fitting: Fitting, handle: 'Scope Handle' | 'Seeker Handle' | 'Station Handle') {
    const { haul } = fitting;
    const side = this.hands.left.held === handle ? 'left' : this.hands.right.held === handle ? 'right' : undefined;
    if (!side) return haul.release();
    const hand = this.hands[side];
    haul.pull(fitting.along(hand.pose));
    if (haul.hauling) return;
    // It has caught, and goes home by itself.
    hand.held = null;
    pulse(world.input.xr.gamepads[side], 1, 90);
  }

  /** Hauls the scope, and steers it by how far the hands on its grips have pushed. */
  private updateScope(world: World, scope: ScopeControls, sensitivity: number) {
    this.haulFitting(world, scope, 'Scope Handle');
    const { haul, steer, push } = scope, { left, right } = this.hands;
    if (!haul.open) for (const each of SIDES) if (this.hands[each].held === 'Scope Grip') this.hands[each].held = null;
    const leftHeld = left.held === 'Scope Grip', rightHeld = right.held === 'Scope Grip';
    const owners = Number(leftHeld) + 2 * Number(rightHeld);
    if (owners !== this.scopeOwners) {
      if (leftHeld) left.origin.copy(left.pose);
      if (rightHeld) right.origin.copy(right.pose);
      this.scopeOwners = owners;
    }
    const count = Math.max(1, Number(leftHeld) + Number(rightHeld));
    const lateral = (leftHeld ? left.pose.x - left.origin.x : 0) + (rightHeld ? right.pose.x - right.origin.x : 0);
    const vertical = (leftHeld ? left.pose.y - left.origin.y : 0) + (rightHeld ? right.pose.y - right.origin.y : 0);
    const across = lateral / count * sensitivity / fullPush, up = vertical / count * sensitivity / fullPush;
    steer.yaw = clamp(deadZone(across, 0.13));
    steer.pitch = clamp(deadZone(up, 0.13));
    const beyond = Math.max(1, Math.hypot(across, up));
    push.x = across / beyond;
    push.y = up / beyond;
    push.held = owners !== 0;
  }

  private updatePoweredYoke(dt: number, gunner: boolean, gunChoice: boolean, mirror: boolean, sensitivity: number,
    mount: AimMount | undefined, linked: boolean) {
    const { left, right } = this.hands;
    const leftHeld = left.held === 'Aim Grip';
    const rightHeld = right.held === 'Aim Grip';
    const owners = Number(leftHeld) + 2 * Number(rightHeld);
    if (owners !== this.yokeOwners) {
      if (leftHeld) left.origin.copy(left.pose);
      if (rightHeld) right.origin.copy(right.pose);
      this.yokeOwners = owners;
      this.yokeSafe = false;
    }
    const preferred = this.hands[mirror ? 'left' : 'right'];
    const fallback = this.hands[mirror ? 'right' : 'left'];
    const stick = preferred.tracked ? preferred : fallback;
    // The thumbstick of a hand on a fitting is not the turret's, and in the bomb's cockpit there is no turret.
    const steering = linked || isFitting(stick.held);
    let yaw = steering ? 0 : stick.thumbX;
    let pitch = steering ? 0 : -stick.thumbY;
    if (owners) {
      // Both hands push the grips the same way: sideways to traverse, up or back to elevate.
      const count = Number(leftHeld) + Number(rightHeld);
      const lateral = (leftHeld ? left.pose.x - left.origin.x : 0) + (rightHeld ? right.pose.x - right.origin.x : 0);
      const vertical = (leftHeld ? left.pose.y - left.origin.y : 0) + (rightHeld ? right.pose.y - right.origin.y : 0);
      const depth = (leftHeld ? left.pose.z - left.origin.z : 0) + (rightHeld ? right.pose.z - right.origin.z : 0);
      yaw = deadZone(lateral / count * sensitivity / fullPush, 0.13);
      pitch = deadZone((vertical + depth * 0.65) / count * sensitivity / fullPush, 0.13);
    } else {
      yaw *= sensitivity;
      pitch *= sensitivity;
    }
    this.yoke.yaw = clamp(yaw);
    this.yoke.pitch = clamp(pitch);
    this.slew = 0;
    if (mount) {
      // The yoke moves in the gunner's view, which may be rolled level with the horizon.
      // Rotate it into the turret's frame so the view follows the hands.
      const cos = Math.cos(this.viewRoll);
      const sin = Math.sin(this.viewRoll);
      const traverse = cos * this.yoke.yaw - sin * this.yoke.pitch;
      const elevate = sin * this.yoke.yaw + cos * this.yoke.pitch;
      let nextYaw = this.aim.yaw + traverse * TRAVERSE_RATE * dt / mount.yawLimit;
      if (mount.continuous) nextYaw -= 2 * Math.round(nextYaw / 2);
      const nextPitch = clamp(this.aim.pitch + elevate * ELEVATION_RATE * dt / mount.pitchLimit);
      nextYaw = clamp(nextYaw);
      // The slew motor is quiet while the yoke pushes against a travel stop.
      const moved = Math.max(nextYaw === this.aim.yaw ? 0 : Math.abs(traverse), nextPitch === this.aim.pitch ? 0 : Math.abs(elevate));
      this.slew = Math.min(1, moved);
      this.aim.yaw = nextYaw;
      this.aim.pitch = nextPitch;
    }
    // A grip transition or tracking loss must not turn an already-held trigger into a shot.
    if (!left.trigger && !right.trigger) this.yokeSafe = true;
    // A hand holding a tool or a fitting never fires the guns with its trigger.
    const leftFire = left.armed && !left.spent && heldTool(left.held) === null && !isFitting(left.held) &&
      (leftHeld || (!owners && stick === left && (left.hover === null || left.hover === 'Aim Grip')));
    const rightFire = right.armed && !right.spent && heldTool(right.held) === null && !isFitting(right.held) &&
      (rightHeld || (!owners && stick === right && (right.hover === null || right.hover === 'Aim Grip')));
    if (!gunner || linked || !this.yokeSafe) return;
    this.gun = (leftFire && left.trigger) || (rightFire && right.trigger);
    // The yoke fires only guns: a trigger pull fires the Lantern's Burst cannon, and launches nothing guided.
    if (gunChoice && ((leftFire && left.triggerDown) || (rightFire && right.triggerDown))) this.action('launch');
  }
}
