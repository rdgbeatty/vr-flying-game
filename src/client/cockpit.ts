import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, CylinderGeometry, Euler, Group, LinearFilter, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, Vector3, type World,
} from '@iwsdk/core';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { aircraftDefinitions, type GunnerStation } from '../shared/aircraft.ts';
import { InstrumentPanel } from './instruments.ts';
import type { CockpitInput } from './input.ts';
import { cockpitSwitches, switchVisible, type CockpitAction, type CockpitSwitch, type SeatControls } from './cockpit-actions.ts';
import { controlLocations, switchLocation } from './cockpit-layout.ts';
import type { CockpitSettings } from './settings.ts';
import { GunnerScope } from './gunner-scope.ts';
import { yokeGripHeight } from '../scene-assets/powered-nose.scene-asset.ts';
import type { FrameTiming } from './frame-timing.ts';
import { lockBoxTexture, lockCyan } from './lock-box.ts';
import { StrikePanel } from './strike-panel.ts';

/** The seat's view axis, about which the player rig levels the horizon. */
const lineOfSight = new Vector3(0, 0, 1);
const paint = (color: number) => new MeshLambertMaterial({ color });
const knob = paint(0x4eaaa9);
const lever = paint(0xd29355);
const highlight = new MeshLambertMaterial({ color: 0xffd186, emissive: 0xaa6519, emissiveIntensity: 0.4 });
const active = new MeshLambertMaterial({ color: 0xeefaf8, emissive: 0x94b1ac, emissiveIntensity: 0.45 });
const rubber = paint(0x283235);
const steel = paint(0x8b9997);
const buttonColors = {
  recenter: paint(0x60aca9), assist: paint(0x7ba883), reset: paint(0xc36349),
  drop: paint(0xeaaa57), restart: paint(0x648aa4),
  hold: paint(0x65ba9e),
  zoom: paint(0x648aa4),
  reach: paint(0xc7b076), 'gunner-help': paint(0x60aca9),
};
const capGeometry = new CylinderGeometry(0.029, 0.030, 0.019, 18);
const bezelGeometry = new CylinderGeometry(0.040, 0.042, 0.014, 20);
const handGeometry = new SphereGeometry(0.037, 12, 8);
const noseReady = new MeshBasicMaterial({ color: 0xb5c984 });
/** Names of the interiors in `scene-assets/gunner-stations.scene-asset.ts`. Powered turrets have their own models. */
const gunnerInteriors: Record<GunnerStation, string | undefined> = {
  'ball-turret': undefined, 'port-window': 'Port gunship station', 'helicopter-glazing': 'Helicopter glazing',
  'powered-nose': undefined,
};
const noseLimit = new MeshBasicMaterial({ color: 0xffba69 });
const reticle = new MeshBasicMaterial({ color: 0xdcd3af });
const lockSightGeometry = new PlaneGeometry(0.072, 0.072);
let lockSightMaterial: MeshBasicMaterial | undefined;

/** The moving parts of a powered turret interior in `scene-assets/powered-nose.scene-asset.ts`. */
class TurretInterior {
  readonly gimbal;
  readonly cage;
  readonly lamp;
  readonly reticle;
  readonly lockBox;
  constructor(readonly root: Group) {
    this.gimbal = root.getObjectByName('Local nose gimbal')!;
    this.cage = root.getObjectByName('Moving lower cage')!;
    this.lamp = root.getObjectByName('Readiness lamp') as Mesh;
    this.reticle = root.getObjectByName('Sight reticle') as Mesh;
    lockSightMaterial ??= new MeshBasicMaterial({ color: lockCyan, map: lockBoxTexture(),
      transparent: true, toneMapped: false });
    this.lockBox = new Mesh(lockSightGeometry, lockSightMaterial);
    this.lockBox.name = 'Sight lock box';
    this.lockBox.position.z = 0.004;
    this.lockBox.visible = false;
    this.reticle.add(this.lockBox);
  }
}

const legends: Record<CockpitSwitch, string> = {
  recenter: 'CENTER', assist: 'ASSIST', reset: 'RESET', drop: 'BOMB', restart: 'RETRY',
  hold: 'HOLD', zoom: 'ZOOM', reach: 'REACH', 'gunner-help': 'HELP',
};

function controlButton(parent: Group, action: CockpitSwitch) {
  const position = controlLocations[action];
  const body = new Group();
  body.name = `${legends[action]} button`;
  body.position.copy(position);
  const bezel = new Mesh(bezelGeometry, rubber);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.z = -0.016;
  const cap = new Mesh(capGeometry, buttonColors[action]);
  cap.name = 'Switch cap';
  cap.rotation.x = Math.PI / 2;

  const canvas = document.createElement('canvas');
  canvas.width = 216;
  canvas.height = 64;
  const context = canvas.getContext('2d', { alpha: false })!;
  context.fillStyle = '#202d30';
  context.fillRect(0, 0, 216, 64);
  context.fillStyle = '#eef3e8';
  context.font = '700 42px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(legends[action], 108, 33, 188);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const legend = new Mesh(new PlaneGeometry(0.125, 0.037), new MeshBasicMaterial({ map: texture, toneMapped: false }));
  legend.name = `${legends[action]} placard`;
  legend.position.set(0, -0.060, 0.014);
  body.add(bezel, cap, legend);
  parent.add(body);
  return { body, cap };
}

class LobbyTablet {
  private readonly canvas = document.createElement('canvas');
  private readonly ink = this.canvas.getContext('2d', { alpha: false })!;
  private readonly texture = new CanvasTexture(this.canvas);
  readonly root = new Group();
  private readonly face = new Mesh(new PlaneGeometry(0.265, 0.152),
    new MeshBasicMaterial({ map: this.texture, toneMapped: false }));
  private lastFps = -1;
  private lastPeak = 0;
  private lastSlow = 0;
  private lastHz = 0;
  private lastHover = false;
  private lastExiting = false;
  private lastSeatLabel = '';
  private lastSeatHover = false;
  private lastSeatAvailable = false;
  private lastAutopilot?: AircraftSnapshot['autopilot'];

  constructor(parent: Group) {
    this.canvas.width = 424;
    this.canvas.height = 244;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.root.name = 'Lap tablet';
    this.root.position.copy(controlLocations.lobby);
    this.root.rotation.x = -0.88;
    this.root.visible = false;
    const bezel = new Mesh(new BoxGeometry(0.286, 0.174, 0.018), rubber);
    bezel.position.z = -0.011;
    this.face.name = 'Back to lobby';
    this.root.add(bezel, this.face);
    parent.add(this.root);
  }

  draw(timing: FrameTiming, hover: boolean, exiting: boolean, seatLabel: string, seatHover: boolean,
    seatAvailable: boolean, autopilot: AircraftSnapshot['autopilot']) {
    if (this.lastFps === timing.fps && this.lastPeak === timing.longestMs && this.lastSlow === timing.slowFrames &&
      this.lastHz === timing.targetHz && this.lastHover === hover && this.lastExiting === exiting &&
      this.lastSeatLabel === seatLabel && this.lastSeatHover === seatHover &&
      this.lastSeatAvailable === seatAvailable && this.lastAutopilot === autopilot) return;
    this.lastFps = timing.fps;
    this.lastPeak = timing.longestMs;
    this.lastSlow = timing.slowFrames;
    this.lastHz = timing.targetHz;
    this.lastHover = hover;
    this.lastExiting = exiting;
    this.lastSeatLabel = seatLabel;
    this.lastSeatHover = seatHover;
    this.lastSeatAvailable = seatAvailable;
    this.lastAutopilot = autopilot;
    const status = timing.fps ? `${Math.round(timing.fps)} FPS   ${timing.longestMs.toFixed(1)} ms peak` : 'Measuring frame time';
    const { ink } = this;
    ink.fillStyle = '#14272c';
    ink.fillRect(0, 0, 424, 244);
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    const button = (label: string, x: number, width: number, bright: boolean, enabled: boolean) => {
      ink.fillStyle = bright ? '#b0ead6' : enabled ? '#31665f' : '#344148';
      ink.fillRect(x, 40, width, 103);
      ink.fillStyle = bright ? '#14272c' : enabled ? '#f4fff8' : '#adbdc0';
      ink.font = `bold ${seatLabel ? 26 : 41}px system-ui`;
      ink.fillText(label, x + width / 2, 92, width - 12);
    };
    button(exiting ? 'RETURNING…' : 'BACK TO LOBBY', 18, seatLabel ? 188 : 388, hover, !exiting);
    if (seatLabel) button(seatLabel, 218, 188, seatHover, seatAvailable);
    ink.fillStyle = '#e0eee2';
    ink.font = '26px system-ui';
    ink.fillText(status, 212, 178);
    ink.font = '21px system-ui';
    if (autopilot === 'take-controls') ink.fillStyle = '#ffcf79';
    ink.fillText(autopilot === 'take-controls' ? 'TAKE CONTROLS' : autopilot === 'active' ? 'STRAIGHT & LEVEL' :
      timing.fps ? `${Math.round(timing.targetHz)} Hz target   ·   ${timing.slowFrames} slow frames` : 'Reach here and press trigger', 212, 220);
    this.texture.needsUpdate = true;
  }
}

function leverControl(parent: Group, name: string, location: Vector3, color: MeshLambertMaterial, crossbar = false) {
  const assembly = new Group();
  assembly.name = name;
  assembly.position.copy(location);
  assembly.position.y -= 0.16;

  const socket = new Mesh(new CylinderGeometry(0.064, 0.078, 0.07, 20), rubber);
  socket.name = 'Control boot';
  socket.position.y = -0.028;
  const collar = new Mesh(new CylinderGeometry(0.069, 0.069, 0.012, 20), steel);
  collar.position.y = -0.006;
  const stem = new Mesh(new CylinderGeometry(0.016, 0.023, 0.16, 12), steel);
  stem.name = 'Control shaft';
  stem.position.y = 0.08;

  const pivot = new Group();
  pivot.name = 'Control pivot';
  const handle = new Mesh(new CapsuleGeometry(crossbar ? 0.020 : 0.026, crossbar ? 0.078 : 0.050, 4, 12), color);
  handle.name = 'Grip';
  handle.position.y = 0.16;
  handle.rotation.z = crossbar ? Math.PI / 2 : -0.13;
  pivot.add(stem, handle);
  assembly.add(socket, collar, pivot);
  parent.add(assembly);
  return { assembly, pivot, handle };
}

export class CockpitView {
  readonly root = new Group();
  private readonly unroll = new Quaternion();
  private readonly gunAngles = new Euler();
  private readonly stick = leverControl(this.root, 'Flight stick / cyclic', controlLocations.stick, knob);
  private readonly throttle = leverControl(this.root, 'Throttle / collective', controlLocations.throttle, lever, true);
  private readonly aiming = leverControl(this.root, 'Observer aiming grip', controlLocations.aim, lever);
  private readonly buttons = {
    recenter: controlButton(this.root, 'recenter'), assist: controlButton(this.root, 'assist'),
    reset: controlButton(this.root, 'reset'), drop: controlButton(this.root, 'drop'),
    restart: controlButton(this.root, 'restart'),
    hold: controlButton(this.root, 'hold'), zoom: controlButton(this.root, 'zoom'),
    reach: controlButton(this.root, 'reach'), 'gunner-help': controlButton(this.root, 'gunner-help'),
  };
  private readonly left = new Mesh(handGeometry, knob);
  private readonly right = new Mesh(handGeometry, lever);
  private readonly instruments: InstrumentPanel;
  readonly strike = new StrikePanel(this.root);
  readonly scope = new GunnerScope(this.root);
  private readonly tablet = new LobbyTablet(this.root);
  private readonly cowling;
  private readonly turrets: Record<'powered-nose' | 'ball-turret', TurretInterior>;
  private turret?: TurretInterior;
  private readonly leftGrip;
  private readonly rightGrip;
  private pressed?: { action: CockpitAction; until: number };

  constructor(world: World, private shell: Group, private helicopterCabin: Group, private gunnerStations: Group,
    nose: Group, ball: Group, private yoke: Group) {
    this.root.name = 'Local cockpit';
    this.root.visible = false;
    this.helicopterCabin.visible = false;
    this.root.add(shell, helicopterCabin, gunnerStations, nose, ball, yoke, this.left, this.right);
    this.turrets = { 'powered-nose': new TurretInterior(nose), 'ball-turret': new TurretInterior(ball) };
    nose.visible = ball.visible = false;
    this.leftGrip = yoke.getObjectByName('Nose left grip') as Mesh;
    this.rightGrip = yoke.getObjectByName('Nose right grip') as Mesh;
    this.cowling = shell.getObjectByName('Fixed-wing cowling')!;
    this.instruments = new InstrumentPanel(shell.getObjectByName('Instrument faces') as Group);
    this.left.name = 'Left grip proxy';
    this.right.name = 'Right grip proxy';
    this.left.visible = this.right.visible = false;
    world.createTransformEntity(this.root);
  }

  flash(action: CockpitAction) {
    this.pressed = { action, until: performance.now() + 280 };
  }

  /**
   * Poses the guns in the powered turret interior. When the gunner rides the turret, the whole interior
   * already turns with it, so the guns stay ahead of the seat. Otherwise the seat stays with the airframe
   * and the guns swing on the turret pivot. `viewRoll` is the horizon correction applied to the seat about its
   * line of sight; a fixed seat takes it back out of the guns so they point where the shots go.
   */
  pointTurret(offset: Vector3, yaw: number, pitch: number, riding: boolean, viewRoll: number, blocked: boolean, atStop: boolean) {
    const turret = this.turret;
    if (!turret) return;
    turret.gimbal.position.copy(offset);
    if (riding) {
      turret.gimbal.rotation.set(0, 0, 0);
      turret.cage.rotation.set(0, 0, 0);
    } else {
      this.unroll.setFromAxisAngle(lineOfSight, -viewRoll);
      turret.gimbal.position.applyQuaternion(this.unroll);
      turret.gimbal.quaternion.setFromEuler(this.gunAngles.set(pitch, -yaw, 0, 'YXZ')).premultiply(this.unroll);
      // The lower carriage shows movement while the upper glazing and seat anchor stay steady.
      turret.cage.rotation.set(pitch * 0.20, -yaw * 0.24, 0, 'YXZ');
    }
    turret.reticle.material = blocked ? noseLimit : reticle;
    turret.lamp.material = blocked || atStop ? noseLimit : noseReady;
  }

  render(input: CockpitInput, controls: SeatControls, settings: Readonly<CockpitSettings>, flight: AircraftSnapshot,
    attitude: Quaternion, altitude: number, immersive: boolean, now: number, timing: FrameTiming, exiting: boolean) {
    if (!this.root.visible) return;
    const { capabilities: seat, seatSwitch } = controls;
    const pilot = seat.flies;
    const side = settings.mirror ? -1 : 1;
    const left = input.hands.left;
    const right = input.hands.right;
    this.shell.visible = pilot;
    const definition = aircraftDefinitions[flight.archetype];
    this.helicopterCabin.visible = pilot && definition.model === 'rotary-wing';
    this.cowling.visible = Boolean(flight.aero);
    const station = definition.gunner?.station;
    const turret = !pilot && seat.poweredTurret && (station === 'powered-nose' || station === 'ball-turret')
      ? this.turrets[station] : undefined;
    if (turret !== this.turret) {
      if (this.turret) this.turret.root.visible = false;
      if (turret) turret.root.visible = true;
      this.turret = turret;
    }
    if (turret) turret.lockBox.visible = Boolean(flight.crew?.designation);
    this.yoke.visible = Boolean(turret);
    this.gunnerStations.visible = !pilot && !seat.poweredTurret;
    const interior = definition.gunner ? gunnerInteriors[definition.gunner.station] : undefined;
    const interiors = this.gunnerStations.children;
    for (let i = 0; i < interiors.length; i++) interiors[i].visible = interiors[i].name === interior;
    this.scope.screen.visible = seat.scopeAvailable;
    this.tablet.root.visible = immersive;
    if (immersive) this.tablet.draw(timing, left.hover === 'lobby' || right.hover === 'lobby', exiting,
      seatSwitch.tabletLabel, left.hover === 'switch-seat' || right.hover === 'switch-seat',
      seatSwitch.available, flight.autopilot);
    this.stick.assembly.visible = this.throttle.assembly.visible = pilot;
    this.aiming.assembly.visible = !pilot && !seat.poweredTurret;
    this.stick.assembly.position.x = controlLocations.stick.x * side;
    this.throttle.assembly.position.x = controlLocations.throttle.x * side;
    this.aiming.assembly.position.x = controlLocations.aim.x * side;
    this.stick.pivot.rotation.set(input.flight.pitch * 0.53, 0, -input.flight.roll * 0.53);
    this.throttle.pivot.rotation.x = -(input.flight.throttle - 0.5) * 1.35;
    this.aiming.pivot.rotation.set(input.aim.pitch * 0.45, 0, -input.aim.yaw * 0.63);
    this.stick.handle.material = left.held === 'Stick' || right.held === 'Stick' ? active :
      left.hover === 'Stick' || right.hover === 'Stick' ? highlight : knob;
    this.throttle.handle.material = left.held === 'Throttle' || right.held === 'Throttle' ? active :
      left.hover === 'Throttle' || right.hover === 'Throttle' ? highlight : lever;
    this.aiming.handle.material = left.held === 'Aim Grip' || right.held === 'Aim Grip' ? active :
      left.hover === 'Aim Grip' || right.hover === 'Aim Grip' ? highlight : lever;
    for (const action of cockpitSwitches) {
      const { body, cap } = this.buttons[action];
      body.visible = switchVisible(controls, action);
      if (!body.visible) continue;
      body.position.copy(switchLocation(controls, action));
      const clicked = this.pressed?.action === action && now < this.pressed.until;
      cap.material = clicked || (action === 'hold' && (flight.headingHold || flight.rotaryHold)) ? active : left.hover === action || right.hover === action ? highlight : buttonColors[action];
      cap.position.z = clicked ? -0.009 : 0;
    }
    this.left.visible = immersive && left.tracked;
    this.right.visible = immersive && right.tracked;
    this.left.position.copy(left.pose);
    this.right.position.copy(right.pose);
    if (this.yoke.visible) {
      // The column bends toward the push and lifts for elevation, so each grip follows its hand.
      const { yaw, pitch } = input.yoke;
      this.yoke.position.set(0, -0.36 - yokeGripHeight + pitch * 0.035, -0.42 + input.noseReach);
      this.yoke.rotation.set(pitch * 0.15, 0, -yaw * 0.32);
      this.leftGrip.material = left.held === 'Aim Grip' ? active : left.hover === 'Aim Grip' ? highlight : rubber;
      this.rightGrip.material = right.held === 'Aim Grip' ? active : right.hover === 'Aim Grip' ? highlight : rubber;
      this.yoke.updateMatrix();
      if (left.held === 'Aim Grip') this.left.position.copy(this.leftGrip.position).applyMatrix4(this.yoke.matrix);
      if (right.held === 'Aim Grip') this.right.position.copy(this.rightGrip.position).applyMatrix4(this.yoke.matrix);
    }
    this.left.material = left.held ? active : knob;
    this.right.material = right.held ? active : lever;
    if (pilot) this.instruments.update(flight, attitude, altitude, input.flight.throttle, pilot, settings.largeHud, now);
  }
}
