import { InputComponent, Quaternion, Vector3, type World } from '@iwsdk/core';
import { clamp, deadZone, neutralFlight } from '../shared/flight.ts';
import type { FlightCommand } from '../shared/flight.ts';
import type { AircraftDefinition, SeatRole } from '../shared/aircraft.ts';
import type { AimCommand } from '../shared/protocol.ts';

const SIDES = ['left', 'right'] as const;
type HandSide = typeof SIDES[number];
type Control = 'Stick' | 'Throttle' | 'Aim Grip';
export const cockpitSwitches = ['recenter', 'assist', 'reset', 'drop', 'restart', 'mark', 'cycle', 'hold', 'zoom', 'reach'] as const;
export const immersiveSwitches = [...cockpitSwitches, 'lobby', 'switch-seat'] as const;
export type SwitchAction = typeof immersiveSwitches[number];
export type CockpitAction = SwitchAction | 'view' | 'launch';

const movementCodes = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight']);
const actions = new Map<string, CockpitAction>([['KeyR', 'reset'], ['KeyF', 'assist'],
  ['KeyV', 'recenter'], ['KeyC', 'view'], ['KeyB', 'drop'], ['KeyM', 'restart'], ['KeyT', 'mark'], ['KeyG', 'cycle'],
  ['KeyH', 'hold'], ['KeyZ', 'zoom']]);

export const controlLocations = {
  stick: new Vector3(0.25, -0.42, -0.53),
  throttle: new Vector3(-0.31, -0.43, -0.48),
  aim: new Vector3(0.22, -0.38, -0.39),
  recenter: new Vector3(-0.075, -0.31, -0.50),
  assist: new Vector3(-0.23, -0.31, -0.50),
  reset: new Vector3(0.09, -0.31, -0.50),
  drop: new Vector3(0.42, -0.33, -0.47),
  restart: new Vector3(-0.42, -0.34, -0.50),
  mark: new Vector3(-0.32, -0.30, -0.48),
  cycle: new Vector3(-0.15, -0.30, -0.48),
  hold: new Vector3(0.42, -0.47, -0.42),
  zoom: new Vector3(0.02, -0.30, -0.48),
  reach: new Vector3(0.33, -0.39, -0.43),
  lobby: new Vector3(0.015, -0.56, -0.29),
  'switch-seat': new Vector3(0.093, -0.56, -0.29),
};
const gunnerRestart = new Vector3(-0.32, -0.44, -0.43);
const gunnerRecenter = new Vector3(-0.15, -0.44, -0.43);
const assistedLobby = new Vector3(-0.063, -0.56, -0.29);

interface Hand {
  pose: Vector3;
  origin: Vector3;
  aimAtGrab: AimCommand;
  held: Control | null;
  hover: Control | CockpitAction | null;
  tracked: boolean;
  armed: boolean;
  stickReady: boolean;
  squeeze: boolean;
  trigger: boolean;
  triggerDown: boolean;
  thumbX: number;
  thumbY: number;
}

function makeHand(): Hand {
  return {
    pose: new Vector3(), origin: new Vector3(), aimAtGrab: { yaw: 0, pitch: 0 },
    held: null, hover: null, tracked: false, armed: false, stickReady: false, squeeze: false,
    trigger: false, triggerDown: false, thumbX: 0, thumbY: 0,
  };
}

export class CockpitInput {
  readonly keys = new Set<string>();
  readonly hands = { left: makeHand(), right: makeHand() };
  readonly flight: FlightCommand = neutralFlight(0.5);
  readonly aim: AimCommand = { yaw: 0, pitch: 0 };
  readonly pointer = { x: 0, y: 0, active: false, dirty: false };
  readonly look = { yaw: 0, pitch: 0 };
  mirror = false;
  sensitivity = 1;
  chase = false;
  armedAircraft = false;
  payloadLocked = false;
  crewPilot = false;
  payloadPilot = false;
  rotaryPilot = false;
  gunner = false;
  poweredNose = false;
  noseReach = 0;
  readonly yoke = { yaw: 0, pitch: 0 };
  private yokeOwners = 0;
  private yokeSafe = false;
  scopeAvailable = false;
  scopeZoom = 1;
  seatSwitchLabel = '';
  seatSwitchAvailable = false;
  host = false;
  gun = false;
  private readonly goal = new Vector3();
  private readonly direction = new Vector3();
  private readonly rayRotation = new Quaternion();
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

  constructor(private canvas: HTMLElement, private role: () => SeatRole | undefined,
    private enabled: () => boolean, private action: (action: CockpitAction) => void) {
    window.addEventListener('keydown', (event) => {
      const interactive = (event.target as HTMLElement | null)?.closest('input, select, button, textarea, summary');
      if (interactive && (event.key === ' ' || event.key.startsWith('Arrow') ||
        (event.target as HTMLElement).matches('input, select, textarea'))) return;
      if (!this.role() || !this.enabled() || event.repeat || event.altKey || event.metaKey ||
        (event.ctrlKey && !movementCodes.has(event.code))) return;
      const action = actions.get(event.code);
      if (action) this.action(action);
      if (this.gunner && event.code === 'Space') this.action('launch');
      if (movementCodes.has(event.code) && (event.code !== 'Space' || this.armedAircraft || this.gunner)) {
        this.keys.add(event.code);
        event.preventDefault();
      }
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => {
      if (!this.role() || !this.enabled() || event.pointerType === 'touch' || this.drag) return;
      if (event.button === 2) { this.drag = 'look'; this.pointer.active = false; }
      else if (event.button === 0 && this.role() === 'pilot') this.drag = event.altKey ? 'throttle' : 'stick';
      else return;
      this.dragX = 0;
      this.dragY = 0;
      this.dragPointer = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!this.role() || !this.enabled() || event.pointerType === 'touch') return;
      if (this.drag === 'look') {
        this.look.yaw -= event.movementX * 0.006;
        this.look.pitch -= event.movementY * 0.006;
      } else if (this.drag === 'stick') {
        this.dragX = clamp(this.dragX + event.movementX / 100);
        this.dragY = clamp(this.dragY + event.movementY / 100);
      } else if (this.drag === 'throttle') {
        this.flight.throttle = clamp(this.flight.throttle - event.movementY / 200, 0, 1);
      } else if (this.role() === 'observer') {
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
      if (this.role() !== 'pilot' || !this.enabled()) return;
      this.flight.throttle = clamp(this.flight.throttle - Math.sign(event.deltaY) * 0.035, 0, 1);
      event.preventDefault();
    }, { passive: false });
  }

  private hasControl() { return this.keys.has('ControlLeft') || this.keys.has('ControlRight'); }

  switchVisible(action: SwitchAction) {
    if (action === 'recenter' || action === 'lobby') return true;
    if (action === 'switch-seat') return this.seatSwitchAvailable;
    if (action === 'zoom') return this.scopeAvailable;
    if (action === 'reach') return this.poweredNose;
    if (action === 'drop') return this.armedAircraft && !this.payloadLocked && (!this.crewPilot || this.payloadPilot);
    if (action === 'restart') return (this.armedAircraft || this.crewPilot || this.gunner) && this.host;
    if (action === 'hold') return this.crewPilot || this.rotaryPilot;
    if (action === 'mark' || action === 'cycle') return this.gunner;
    return this.role() === 'pilot';
  }

  switchLocation(action: SwitchAction) {
    if (action === 'lobby' && this.seatSwitchLabel) return assistedLobby;
    if (this.role() === 'observer') {
      if (action === 'restart') return gunnerRestart;
      if (action === 'recenter') return gunnerRecenter;
    }
    return controlLocations[action];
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

  setNoseGrip(side: HandSide, out: Vector3) {
    return out.set(side === 'left' ? -0.16 : 0.16, -0.36, -0.42 + this.noseReach);
  }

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
    for (const side of SIDES) this.loseHand(this.hands[side]);
    this.neutral();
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
  }

  desktop(dt: number) {
    const k = this.keys;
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
    if (this.role() === 'observer') {
      if (Math.abs(x) > 0.14 || Math.abs(y) > 0.14) {
        this.pointer.active = false;
        this.pointer.dirty = false;
        this.aim.yaw = clamp(this.aim.yaw + deadZone(x, 0.14) * dt * this.sensitivity / this.scopeZoom);
        this.aim.pitch = clamp(this.aim.pitch - deadZone(y, 0.14) * dt * this.sensitivity / this.scopeZoom);
      }
    } else {
      const right = k.has('KeyD') || k.has('ArrowRight');
      const left = k.has('KeyA') || k.has('ArrowLeft');
      const up = k.has('KeyS') || k.has('ArrowDown');
      const down = k.has('KeyW') || k.has('ArrowUp');
      this.flight.roll = clamp(Number(right) - Number(left) + (this.drag === 'stick' ? this.dragX : deadZone(x)) * this.sensitivity);
      this.flight.pitch = clamp(Number(up) - Number(down) + (this.drag === 'stick' ? this.dragY : deadZone(y)) * this.sensitivity);
      this.flight.yaw = clamp(Number(k.has('KeyE')) - Number(k.has('KeyQ')) + deadZone(yaw) * this.sensitivity);
      const more = k.has('ShiftLeft') || k.has('ShiftRight') || use(7) || use(5);
      const less = this.hasControl() || use(6) || use(4);
      this.flight.throttle = clamp(this.flight.throttle + (Number(more) - Number(less)) * dt * 0.36, 0, 1);
    }
    if (this.armedAircraft || this.gunner) {
      this.gun = !this.payloadPilot && (k.has('Space') || use(0));
      if (use(1) && !this.padBomb) this.action(this.gunner ? 'mark' : 'drop');
      if (this.gunner && use(0) && !this.padFire) this.action('launch');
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
    hand.trigger = hand.triggerDown = false;
    hand.thumbX = hand.thumbY = 0;
  }

  xr(world: World, frame: XRFrame, reference: XRReferenceSpace, recenterOffset: Vector3, rigYaw: Quaternion, dt: number, mount: AircraftDefinition['aimMount']) {
    this.neutral();
    const pilot = this.role() === 'pilot';
    const stickSide = this.mirror ? 'left' : 'right';
    for (const side of SIDES) {
      const hand = this.hands[side];
      const pad = world.input.xr.gamepads[side];
      const source = pad?.inputSource;
      const space = source?.gripSpace;
      const tracking = space && frame.getPose(space, reference);
      if (!pad || !tracking || (tracking.emulatedPosition && !this.iwer)) {
        this.loseHand(hand);
        continue;
      }
      hand.tracked = true;
      const { position } = tracking.transform;
      hand.pose.set(position.x, position.y, position.z).applyQuaternion(rigYaw).add(recenterOffset);
      const squeeze = pad.getButtonPressed(InputComponent.Squeeze);
      const trigger = pad.getButtonPressed(InputComponent.Trigger);
      hand.trigger = trigger;
      hand.triggerDown = pad.getButtonDown(InputComponent.Trigger);
      const axes = pad.getAxesValues(InputComponent.Thumbstick);
      const x = axes?.x ?? 0;
      const y = axes?.y ?? 0;
      if (Math.abs(x) < 0.14 && Math.abs(y) < 0.14) hand.stickReady = true;
      hand.thumbX = hand.stickReady ? deadZone(x, 0.14) : 0;
      hand.thumbY = hand.stickReady ? deadZone(y, 0.14) : 0;
      const control: Control = !pilot ? 'Aim Grip' : side === stickSide ? 'Stick' : 'Throttle';
      const location = control === 'Aim Grip' ? controlLocations.aim :
        control === 'Stick' ? controlLocations.stick : controlLocations.throttle;
      this.goal.copy(location);
      if (this.poweredNose && control === 'Aim Grip') this.setNoseGrip(side, this.goal);
      else if (this.mirror) this.goal.x *= -1;
      if (control === 'Throttle') this.goal.z -= (this.flight.throttle - 0.5) * 0.22;
      const grabRadius = this.poweredNose ? 0.135 : 0.17;
      hand.hover = hand.pose.distanceToSquared(this.goal) < grabRadius ** 2 ? control : null;
      let switchNear: SwitchAction | undefined;
      let nearest = Infinity;
      for (const action of immersiveSwitches) {
        if (!this.switchVisible(action)) continue;
        const distance = hand.pose.distanceToSquared(this.switchLocation(action));
        const radius = action === 'lobby' && !this.seatSwitchLabel ? 0.10 : 0.085;
        if (distance >= nearest || distance >= radius ** 2) continue;
        nearest = distance;
        switchNear = action;
      }
      if (switchNear && !hand.held) {
        // Let squeeze pick up a nearby grip even if the same hand can reach a switch.
        if (!squeeze || !hand.hover) hand.hover = switchNear;
        if (hand.armed && !squeeze && pad.getButtonDown(InputComponent.Trigger)) {
          this.action(switchNear);
          if (switchNear === 'lobby' || switchNear === 'switch-seat') return;
        }
      }
      if (!squeeze && !trigger && !pad.getButtonPressed(InputComponent.B_Button) &&
        !pad.getButtonPressed(InputComponent.Y_Button) &&
        !pad.getButtonPressed(InputComponent.A_Button) && !pad.getButtonPressed(InputComponent.X_Button)) hand.armed = true;
      if (!squeeze) hand.held = null;
      if (hand.armed && squeeze && !hand.squeeze && hand.hover === control) {
        hand.held = control;
        hand.origin.copy(hand.pose);
        hand.aimAtGrab.yaw = this.aim.yaw;
        hand.aimAtGrab.pitch = this.aim.pitch;
        const actuator = (pad.gamepad as Gamepad & { hapticActuators?: { pulse(intensity: number, ms: number): Promise<boolean> }[] })
          .hapticActuators?.[0];
        if (actuator) void actuator.pulse(0.18, 35).catch(() => {});
      }
      hand.squeeze = squeeze;
      if (hand.armed && (pad.getButtonDown(InputComponent.B_Button) || pad.getButtonDown(InputComponent.Y_Button))) {
        this.action('recenter');
      }
      if (this.armedAircraft && side === stickSide && hand.armed &&
        (pad.getButtonDown(InputComponent.A_Button) || pad.getButtonDown(InputComponent.X_Button))) this.action('drop');
      if (hand.held === 'Stick') {
        this.gun = this.armedAircraft && !this.payloadPilot && hand.armed && trigger;
        this.flight.roll = deadZone((hand.pose.x - hand.origin.x) * this.sensitivity / 0.13);
        this.flight.pitch = deadZone((hand.pose.z - hand.origin.z) * this.sensitivity / 0.13);
      } else if (hand.held === 'Throttle') {
        // Integrate displacement since the last pose so regrabbing never jumps the lever.
        this.flight.throttle = clamp(this.flight.throttle + (hand.origin.z - hand.pose.z) * (this.rotaryPilot ? 2.8 : 3.8), 0, 1);
        hand.origin.copy(hand.pose);
      } else if (hand.held === 'Aim Grip' && !this.poweredNose) {
        this.aim.yaw = clamp(hand.aimAtGrab.yaw + (hand.pose.x - hand.origin.x) * this.sensitivity / (0.20 * this.scopeZoom));
        this.aim.pitch = clamp(hand.aimAtGrab.pitch + (hand.pose.y - hand.origin.y) * this.sensitivity / (0.16 * this.scopeZoom));
        if (this.gunner && hand.armed && trigger) {
          this.gun = true;
          if (pad.getButtonDown(InputComponent.Trigger)) this.action('launch');
        }
      } else if (!pilot && !this.poweredNose && mount && hand.armed && trigger && !switchNear) {
        const ray = frame.getPose(source.targetRaySpace, reference);
        if (ray) {
          const q = ray.transform.orientation;
          this.rayRotation.set(q.x, q.y, q.z, q.w).premultiply(rigYaw);
          this.direction.set(0, 0, -1).applyQuaternion(this.rayRotation);
          this.aim.yaw = clamp(Math.atan2(this.direction.x, -this.direction.z) * this.sensitivity / mount.yawLimit);
          this.aim.pitch = clamp(Math.asin(this.direction.y) * this.sensitivity / mount.pitchLimit);
        }
      }
      if (this.gunner && hand.armed &&
        (pad.getButtonDown(InputComponent.A_Button) || pad.getButtonDown(InputComponent.X_Button))) this.action('mark');
    }
    if (this.poweredNose) this.updatePoweredYoke(dt);
    if (pilot) {
      const stick = this.hands[stickSide];
      const other = this.hands[stickSide === 'left' ? 'right' : 'left'];
      if (stick.held !== 'Stick') {
        this.flight.pitch = clamp(stick.thumbY * this.sensitivity);
        this.flight.roll = clamp(stick.thumbX * this.sensitivity);
      }
      this.flight.yaw = clamp(other.thumbX * this.sensitivity);
      if (other.held !== 'Throttle') this.flight.throttle = clamp(this.flight.throttle - other.thumbY * dt * 0.36, 0, 1);
    }
  }

  private updatePoweredYoke(dt: number) {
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
    const preferred = this.hands[this.mirror ? 'left' : 'right'];
    const fallback = this.hands[this.mirror ? 'right' : 'left'];
    const stick = preferred.tracked ? preferred : fallback;
    let yaw = stick.thumbX;
    let pitch = -stick.thumbY;
    if (owners) {
      const count = Number(leftHeld) + Number(rightHeld);
      const leftDepth = leftHeld ? left.pose.z - left.origin.z : 0;
      const rightDepth = rightHeld ? right.pose.z - right.origin.z : 0;
      const lateral = (leftHeld ? left.pose.x - left.origin.x : 0) + (rightHeld ? right.pose.x - right.origin.x : 0);
      const vertical = (leftHeld ? left.pose.y - left.origin.y : 0) + (rightHeld ? right.pose.y - right.origin.y : 0);
      const twist = count === 2 ? (leftDepth - rightDepth) * 0.55 : 0;
      yaw = deadZone((lateral / count + twist) * this.sensitivity / 0.075, 0.13);
      pitch = deadZone((vertical + (leftDepth + rightDepth) * 0.65) / count * this.sensitivity / 0.075, 0.13);
    } else {
      yaw *= this.sensitivity;
      pitch *= this.sensitivity;
    }
    this.yoke.yaw = clamp(yaw);
    this.yoke.pitch = clamp(pitch);
    this.aim.yaw = clamp(this.aim.yaw + this.yoke.yaw * dt * 1.15);
    this.aim.pitch = clamp(this.aim.pitch + this.yoke.pitch * dt * 1.3);
    // A grip transition or tracking loss must not turn an already-held trigger into a shot.
    if (!left.trigger && !right.trigger) this.yokeSafe = true;
    const leftFire = left.armed && (leftHeld || (!owners && stick === left && (left.hover === null || left.hover === 'Aim Grip')));
    const rightFire = right.armed && (rightHeld || (!owners && stick === right && (right.hover === null || right.hover === 'Aim Grip')));
    if (!this.gunner || !this.yokeSafe) return;
    this.gun = (leftFire && left.trigger) || (rightFire && right.trigger);
    if ((leftFire && left.triggerDown) || (rightFire && right.triggerDown)) this.action('launch');
  }
}
