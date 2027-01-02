import {
  CanvasTexture, CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion,
  SRGBColorSpace, Vector3, type World,
} from '@iwsdk/core';
import { interiorMaterial } from '../look/interior-material.ts';
import { liveries, type LiveryId } from '../look/liveries.ts';
import { dialPaper, printMaterial } from '../look/print-material.ts';
import { trims } from '../look/trims.ts';
import { closedPanel, openPanel, switchPanel } from '../scene-assets/cockpit.scene-asset.ts';
import { gloveGeometry, type GlovePose, pointGlove } from '../scene-assets/gloves.ts';
import { trigger, type TriggerWord } from '../scene-assets/trigger.ts';
import { FireTrigger } from './fire-trigger.ts';
import { dress } from './dress.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { aircraftDefinitions, archetypes, type AimMount, type Archetype, type GunnerStation } from '../shared/aircraft.ts';
import { InstrumentPanel } from './instruments.ts';
import type { CockpitInput } from './input.ts';
import { panelSwitches, switchVisible, type CockpitAction, type SeatControls, type SwitchAction } from './cockpit-actions.ts';
import { controlLocations, panelSpec } from './cockpit-layout.ts';
import { gestureTargets } from './gesture-targets.ts';
import {
  assemblePanel, lampOff, lampOn, panelMaterials, placardLegends, type AssembledPanel,
} from '../scene-assets/control-panel.scene-asset.ts';
import type { CockpitSettings } from './settings.ts';
import { dashSeeker } from '../scene-assets/dash-scope.scene-asset.ts';
import { yokeGripHeight } from '../scene-assets/powered-nose.scene-asset.ts';
import { StrikePanel } from './strike-panel.ts';
import { poseTurretGimbal } from './turret-pose.ts';
import { RimBand } from './rim-band.ts';
import { enemyFieldApproach, hudAlert, type AirfieldWarning } from './flight-text.ts';
import { HudAlert } from './hud-alert.ts';
import { PaintMaterial } from '../look/paint-material.ts';

const paint = (color: number) => new PaintMaterial({ color, shadowed: true });
const knob = paint(0x4eaaa9);
const lever = paint(0xd29355);
/** The gunner's grip is amber in every aircraft, as the help calls it, and never red like its trigger. */
const amber = paint(0xe0a52e);
const highlight = new PaintMaterial({ color: 0xffd186, emissive: 0xaa6519, emissiveIntensity: 0.4 });
const active = new PaintMaterial({ color: 0xeefaf8, emissive: 0x94b1ac, emissiveIntensity: 0.45 });
const rubber = paint(0x283235);
const steel = paint(0x8b9997);
const gloves = new PaintMaterial({ vertexColors: true, gloss: 0.15, shadowed: true });
const noseReady = new MeshBasicMaterial({ color: 0xb5c984 });
/** Names of the interiors in `scene-assets/gunner-stations.scene-asset.ts`. Powered turrets have their own models. */
const gunnerInteriors: Record<GunnerStation, string | undefined> = {
  'ball-turret': undefined, 'port-window': undefined, 'helicopter-glazing': 'Helicopter glazing', 'powered-nose': undefined,
};
const noseLimit = new MeshBasicMaterial({ color: 0xffba69 });

/** The moving parts of a powered turret interior in `scene-assets/powered-nose.scene-asset.ts`. */
class TurretInterior {
  readonly gimbal;
  readonly cage;
  readonly lamp;
  constructor(readonly root: Group) {
    this.gimbal = root.getObjectByName('Local nose gimbal')!;
    this.cage = root.getObjectByName('Moving lower cage')!;
    this.lamp = root.getObjectByName('Readiness lamp') as Mesh;
  }
}

/** The placard legends, one per row, as a texture shared by every console. */
function placardMaterial() {
  const canvas = document.createElement('canvas');
  const row = 64;
  canvas.width = 256;
  canvas.height = row * placardLegends.length;
  const ink = canvas.getContext('2d', { alpha: false })!;
  ink.fillStyle = '#1b2325';
  ink.fillRect(0, 0, canvas.width, canvas.height);
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  placardLegends.forEach((legend, index) => {
    const short = legend.length <= 3;
    ink.fillStyle = '#eef3e8';
    ink.font = `700 ${short ? 40 : 44}px system-ui, sans-serif`;
    ink.fillText(legend, 128, index * row + row / 2 + 2, short ? 96 : 236);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return new MeshBasicMaterial({ map: texture, toneMapped: false });
}

/** A strip of compass card in the housing at the top of the windscreen. */
function compassFace() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ink = canvas.getContext('2d', { alpha: false })!;
  ink.fillStyle = '#0d1214';
  ink.fillRect(0, 0, 512, 128);
  ink.fillStyle = '#eae6d2';
  ink.textAlign = 'center';
  ink.font = '700 50px system-ui, sans-serif';
  ['N', '3', '6'].forEach((mark, i) => ink.fillText(mark, 96 + i * 160, 62));
  for (let i = 0; i < 31; i++) ink.fillRect(12 + i * 16.2, i % 5 ? 92 : 80, 3, i % 5 ? 18 : 30);
  ink.fillStyle = '#e24a2a';
  ink.fillRect(253, 0, 6, 128);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const face = new Mesh(new PlaneGeometry(0.052, 0.021), printMaterial('plate', { map }));
  face.name = 'Compass face';
  face.position.set(0, 0.535, -0.6985);
  return face;
}

const plateOf: Record<Archetype, LiveryId> = {
  trainer: 'trainer', bulwark: 'bulwark', swift: 'swift', fortress: 'gunship', bomber: 'bomber', helicopter: 'kestrel',
};
/** The maker's plate: the aircraft's name and its squadron. */
function makersPlate(archetype: Archetype, open: boolean) {
  const { title, number } = liveries[plateOf[archetype]], brass = trims[archetype].plate === 'brass';
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 160;
  const ink = canvas.getContext('2d', { alpha: false })!;
  ink.fillStyle = brass ? '#d8ab5e' : '#1b1f21';
  ink.fillRect(0, 0, 640, 160);
  ink.strokeStyle = ink.fillStyle = brass ? '#3a1d14' : '#efe6cc';
  ink.lineWidth = 5;
  ink.strokeRect(12, 12, 616, 136);
  ink.textAlign = 'center';
  ink.font = '700 62px system-ui, sans-serif';
  // Two aircraft share the Trainer's cockpit, so its plate leaves the number out.
  ink.fillText(archetype === 'trainer' ? title : `${title}  ${number}`, 320, 80);
  ink.font = '600 32px system-ui, sans-serif';
  ink.fillText('HOLLOW COAST AIR PATROL', 320, 124);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const plate = new Mesh(new PlaneGeometry(0.24, 0.06), printMaterial('plate', { map }));
  plate.name = 'Maker plate';
  if (open) {
    plate.scale.setScalar(0.66);
    plate.position.set(0.50, -0.42, -0.888);
    plate.rotation.x = -0.19;
  } else {
    plate.position.set(0, -0.445, -0.752);
    plate.rotation.x = -0.29;
  }
  return plate;
}

/** A hand on a level bar closes over it; any other grip is upright, as the visor's handles are. */
const overBar = ({ held, part }: CockpitInput['hands']['left']) => (held === 'Throttle' || held === 'Scope Handle' ||
  held === 'Seeker Handle' || held === 'Cocking Handle' || held === 'Seat Handle' || held === 'Station Handle' && part === 2);

const gloveShapes = (side: 1 | -1) => {
  const shape = (pose: GlovePose) => gloveGeometry(side, pose);
  return { fist: shape('fist'), bar: shape('bar'), trigger: shape('trigger'), pull: shape('pull') };
};
type GloveShapes = ReturnType<typeof gloveShapes>;

const leverHeight = 0.16;

/** A stick with a trigger on top, or with a `crossbar`, a throttle. */
function leverControl(parent: Group, name: string, location: Vector3, color: PaintMaterial, crossbar = false) {
  const assembly = new Group();
  assembly.name = name;
  assembly.position.copy(location);
  assembly.position.y -= leverHeight;

  const socket = new Mesh(new CylinderGeometry(0.064, 0.078, 0.07, 20), rubber);
  socket.name = 'Control boot';
  socket.position.y = -0.028;
  const collar = new Mesh(new CylinderGeometry(0.069, 0.069, 0.012, 20), steel);
  collar.position.y = -0.006;
  const stem = new Mesh(new CylinderGeometry(0.016, 0.023, leverHeight, 12), steel);
  stem.name = 'Control shaft';
  stem.position.y = 0.08;

  const pivot = new Group();
  pivot.name = 'Control pivot';
  const handle = new Mesh(new CapsuleGeometry(crossbar ? 0.020 : 0.026, 0.078, 4, 12), color);
  handle.name = 'Grip';
  handle.position.y = leverHeight;
  const pull = trigger(`${name} trigger`, ['guns'], { top: 0.065, front: 0.026 });
  pull.position.y = leverHeight;
  pivot.add(stem, handle);
  if (crossbar) handle.rotation.z = Math.PI / 2;
  else pivot.add(pull);
  assembly.add(socket, collar, pivot);
  parent.add(assembly);
  return { assembly, pivot, handle, pull };
}

export class CockpitView {
  readonly root = new Group();
  private readonly seatInverse = new Quaternion();
  private readonly stick = leverControl(this.root, 'Flight stick / cyclic', controlLocations.stick, knob);
  private readonly throttle = leverControl(this.root, 'Throttle / collective', controlLocations.throttle, lever, true);
  private readonly aiming = leverControl(this.root, 'Observer aiming grip', controlLocations.aim, amber);
  private readonly stickTrigger = new FireTrigger(this.stick.pivot, 'Flight stick / cyclic trigger');
  private readonly aimingTrigger = new FireTrigger(this.aiming.pivot, 'Observer aiming grip trigger');
  private readonly gloveShapes = { left: gloveShapes(-1), right: gloveShapes(1) };
  private readonly left = new Mesh(this.gloveShapes.left.fist, gloves);
  private readonly right = new Mesh(this.gloveShapes.right.fist, gloves);
  /** What the guns' trigger on the stick, the yoke or the aiming grip fires, and whether a pull would fire it now. */
  readonly guns: { ready: boolean; fires: TriggerWord } = { ready: false, fires: 'guns' };
  private renderedAt = 0;
  private readonly instruments: InstrumentPanel;
  readonly strike: StrikePanel;
  private readonly alert = new HudAlert(this.root);
  readonly rimBand = new RimBand(this.root);
  private readonly placards = placardMaterial();
  private panel?: AssembledPanel;
  private panelKey = -1;
  /** Where each visible console switch is pressed, in the seat's frame; input reads it. */
  readonly switchPoints: { action: SwitchAction; point: Vector3 }[] = [];
  /** The map face's YES button, a switch point while the seat is offered a line-up (ADR 61). */
  private readonly lineUpSwitch = { action: 'line-up' as const, point: new Vector3() };
  private lineUpOffered = false;
  /** A hand is at the map's YES button. */
  lineUpHovered = false;
  /** The crew screen, mounted in the screen console of each seat's panel. */
  screen?: Object3D;
  /** The moving map's face, mounted on the map unit of seats whose consoles carry one. */
  mapScreen?: Object3D;
  /** Lights the map's MODE button while the map is north-up. */
  mapNorthUp = false;
  private readonly turrets: Record<'powered-nose' | 'ball-turret', TurretInterior>;
  private turret?: TurretInterior;
  private readonly leftGrip;
  private readonly rightGrip;
  private readonly leftTrigger: FireTrigger;
  private readonly rightTrigger: FireTrigger;
  /** Where the Kestrel's Seeker stands on the dash, and the cover over the well of a scope the gunner does not have. */
  private readonly dashFoot = new Object3D();
  private readonly wellCover: Object3D;
  /** The black box between the grips, which gives way to the Seeker where there is one. */
  private readonly controlHead: Object3D;
  private pressed?: { action: CockpitAction; until: number };
  /** The instrument panel in each aircraft's trim, built when it is first flown, and the maker's plate on it. */
  private readonly shells = new Map<Archetype, Mesh>();
  private readonly plates = new Map<Archetype, Mesh>();
  private readonly compass = compassFace();
  private readonly boards: Record<'open' | 'closed', Object3D[]>;
  private trimmed?: Archetype;
  private panelMesh?: Mesh;
  /** Goes up when the parts round the seat change, so their light can be worked out again. */
  partsVersion = 0;

  constructor(world: World, private shell: Group, private gunnerStations: Group,
    nose: Group, ball: Group, private yoke: Group, private panelParts: Group) {
    this.root.name = 'Local cockpit';
    this.root.visible = false;
    this.root.add(shell, gunnerStations, nose, ball, yoke, this.left, this.right);
    this.turrets = { 'powered-nose': new TurretInterior(nose), 'ball-turret': new TurretInterior(ball) };
    nose.visible = ball.visible = false;
    this.leftGrip = yoke.getObjectByName('Nose left grip') as Mesh;
    this.rightGrip = yoke.getObjectByName('Nose right grip') as Mesh;
    if (import.meta.env.DEV) {
      gestureTargets(this.stick.handle, add => add('grip/stick'));
      gestureTargets(this.throttle.handle, add => add('grip/throttle'));
      gestureTargets(this.aiming.handle, add => add('grip/aim'));
      gestureTargets(this.leftGrip, add => add('grip/yoke-left'));
      gestureTargets(this.rightGrip, add => add('grip/yoke-right'));
      gestureTargets(this.root, add => {
        for (const { action, point } of this.switchPoints) add(`trigger/${action}`, point);
      });
    }
    this.leftGrip.material = this.rightGrip.material = rubber;
    this.leftTrigger = new FireTrigger(yoke, 'Nose left trigger');
    this.rightTrigger = new FireTrigger(yoke, 'Nose right trigger');
    const head = yoke.getObjectByName('Control head')!;
    this.controlHead = new Group();
    head.removeFromParent();
    this.controlHead.add(head);
    this.controlHead.add(dress(this.controlHead, trims.bulwark));
    yoke.add(dress(yoke, trims.bulwark), this.controlHead);
    for (const [turret, trim] of [[this.turrets['powered-nose'], trims.bulwark], [this.turrets['ball-turret'], trims.bomber]] as const) {
      // The guns and the lower cage move, so they are dressed apart from the rest.
      for (const part of [turret.gimbal, turret.cage]) if (part.children.length) part.add(dress(part, trim, { take: true }));
      turret.root.visible = true;
      turret.root.add(dress(turret.root, trim, { take: true, skip: [turret.gimbal, turret.cage] }));
      turret.root.visible = false;
    }
    const dash = gunnerStations.getObjectByName(gunnerInteriors['helicopter-glazing']!)!;
    this.wellCover = dash.getObjectByName('Scope well cover')!;
    this.wellCover.add(dress(this.wellCover, trims.helicopter, { take: true }));
    dash.add(dress(dash, trims.helicopter, { take: true, skip: [this.wellCover] }));
    this.dashFoot.name = 'Dash Seeker foot';
    this.root.add(this.dashFoot);
    this.instruments = new InstrumentPanel(shell.getObjectByName('Instrument faces') as Group);
    this.boards = { closed: [closedPanel, switchPanel].map((name) => shell.getObjectByName(name)!), open: [shell.getObjectByName(openPanel)!] };
    // Only a dressed copy of either panel ever shows.
    for (const board of [...this.boards.closed, ...this.boards.open]) {
      board.visible = false;
      board.userData.dressed = true;
    }
    shell.add(this.compass);
    this.strike = new StrikePanel(this.root, this.instruments);
    this.left.name = 'Left grip proxy';
    this.right.name = 'Right grip proxy';
    this.left.visible = this.right.visible = false;
    world.createTransformEntity(this.root);
  }

  /** What carries the Seeker: the powered turret's yoke in the Bulwark, and the dash in the Kestrel. */
  get seekerMount(): Object3D { return this.turret ? this.yoke : this.dashFoot; }

  /** True while the cockpit shows the moving map's screen. */
  get mapShown() { return this.root.visible && Boolean(this.mapScreen?.parent && this.mapScreen.visible); }

  /** Shows or hides the map face's YES button as a switch a hand can press. */
  offerLineUp(offered: boolean) {
    if (offered === this.lineUpOffered) return;
    this.lineUpOffered = offered;
    this.placeSwitches();
  }

  flash(action: CockpitAction) {
    this.pressed = { action, until: performance.now() + 280 };
  }

  /** The gun pivot stays on the airframe while the seat can follow the aim and level the horizon. */
  pointTurret(aircraft: Object3D, mount: AimMount, yaw: number, pitch: number, riding: boolean, blocked: boolean, atStop: boolean) {
    const turret = this.turret;
    if (!turret) return;
    poseTurretGimbal(turret.gimbal, this.root, aircraft, mount, yaw, pitch, this.seatInverse);
    // The lower carriage shows movement while the upper glazing and seat anchor stay steady.
    turret.cage.rotation.set(riding ? 0 : pitch * 0.20, riding ? 0 : -yaw * 0.24, 0, 'YXZ');
    turret.lamp.material = blocked || atStop ? noseLimit : noseReady;
  }

  render(input: CockpitInput, controls: SeatControls, settings: Readonly<CockpitSettings>, flight: AircraftSnapshot,
    attitude: Quaternion, altitude: number, immersive: boolean, now: number, field: AirfieldWarning) {
    const dt = Math.min(0.1, (now - this.renderedAt) / 1000);
    this.renderedAt = now;
    if (!this.root.visible) return;
    const { capabilities: seat } = controls;
    const pilot = seat.flies;
    const side = settings.mirror ? -1 : 1;
    const left = input.hands.left;
    const right = input.hands.right;
    this.shell.visible = pilot;
    const definition = aircraftDefinitions[flight.archetype];
    const station = definition.gunner?.station;
    const turret = !pilot && seat.poweredTurret && (station === 'powered-nose' || station === 'ball-turret')
      ? this.turrets[station] : undefined;
    if (turret !== this.turret) {
      if (this.turret) this.turret.root.visible = false;
      if (turret) turret.root.visible = true;
      this.turret = turret;
    }
    this.yoke.visible = Boolean(turret);
    this.gunnerStations.visible = !pilot && !seat.poweredTurret;
    const interior = definition.gunner ? gunnerInteriors[definition.gunner.station] : undefined;
    const interiors = this.gunnerStations.children;
    for (let i = 0; i < interiors.length; i++) interiors[i].visible = interiors[i].name === interior;
    this.wellCover.visible = !input.scope;
    this.wear(flight.archetype);
    this.renderPanel(controls, settings.mirror, flight, input, now);
    this.stick.assembly.visible = this.throttle.assembly.visible = pilot;
    this.aiming.assembly.visible = !pilot && !seat.poweredTurret && !seat.windowGun;
    // No guns, no trigger: the Portside's pilot has none.
    this.stick.pull.visible = Boolean(definition.weaponMounts);
    this.aiming.pull.visible = seat.gunner;
    this.stick.assembly.position.x = controlLocations.stick.x * side;
    this.throttle.assembly.position.x = controlLocations.throttle.x * side;
    this.aiming.assembly.position.x = controlLocations.aim.x * side;
    this.stick.pivot.rotation.set(input.stick.pitch * 0.53, 0, -input.stick.roll * 0.53);
    this.throttle.pivot.rotation.x = -(input.flight.throttle - 0.5) * 1.35;
    this.aiming.pivot.rotation.set(input.aim.pitch * 0.45, 0, -input.aim.yaw * 0.63);
    this.stick.handle.material = left.held === 'Stick' || right.held === 'Stick' ? knob :
      left.hover === 'Stick' || right.hover === 'Stick' ? highlight : knob;
    this.throttle.handle.material = left.held === 'Throttle' || right.held === 'Throttle' ? lever :
      left.hover === 'Throttle' || right.hover === 'Throttle' ? highlight : lever;
    this.aiming.handle.material = left.held === 'Aim Grip' || right.held === 'Aim Grip' ? active :
      left.hover === 'Aim Grip' || right.hover === 'Aim Grip' ? highlight : amber;
    const { ready } = this.guns;
    if (pilot) this.stickTrigger.show(dt, left.held === 'Stick' && left.trigger || right.held === 'Stick' && right.trigger, ready, 'guns', true);
    else if (!turret) this.aimingTrigger.show(dt, left.held === 'Aim Grip' && left.trigger || right.held === 'Aim Grip' && right.trigger, ready, 'guns', true);
    this.placeGloves(input, immersive);
    if (this.yoke.visible) {
      // The column bends toward the push and lifts for elevation, so each grip follows its hand.
      const { yaw, pitch } = input.yoke;
      this.yoke.position.set(0, -0.36 - yokeGripHeight + pitch * 0.035, -0.42 + input.noseReach);
      this.yoke.rotation.set(pitch * 0.15, 0, -yaw * 0.32);
      this.leftGrip.material = left.held === 'Aim Grip' ? active : left.hover === 'Aim Grip' ? highlight : rubber;
      this.rightGrip.material = right.held === 'Aim Grip' ? active : right.hover === 'Aim Grip' ? highlight : rubber;
      const { ready, fires } = this.guns, guns = fires === 'guns';
      this.leftTrigger.show(dt, left.held === 'Aim Grip' && left.trigger, ready, fires, guns);
      this.rightTrigger.show(dt, right.held === 'Aim Grip' && right.trigger, ready, fires, guns);
      this.controlHead.visible = !input.seeker;
      this.yoke.updateMatrix();
      if (left.held === 'Aim Grip') this.left.position.copy(this.leftGrip.position).applyMatrix4(this.yoke.matrix);
      if (right.held === 'Aim Grip') this.right.position.copy(this.rightGrip.position).applyMatrix4(this.yoke.matrix);
    }
    if (input.scope) {
      const { handle, grips } = input.scope;
      if (left.held === 'Scope Handle') this.left.position.copy(handle);
      else if (left.held === 'Scope Grip') this.left.position.copy(grips[left.grip]);
      if (right.held === 'Scope Handle') this.right.position.copy(handle);
      else if (right.held === 'Scope Grip') this.right.position.copy(grips[right.grip]);
    }
    if (input.windowGun) {
      const { handle, grips } = input.windowGun;
      if (left.held === 'Cocking Handle') this.left.position.copy(handle);
      else if (left.held === 'Aim Grip') this.left.position.copy(grips[left.grip]);
      if (right.held === 'Cocking Handle') this.right.position.copy(handle);
      else if (right.held === 'Aim Grip') this.right.position.copy(grips[right.grip]);
    }
    if (input.seeker) {
      if (left.held === 'Seeker Handle') this.left.position.copy(input.seeker.handle);
      if (right.held === 'Seeker Handle') this.right.position.copy(input.seeker.handle);
    }
    this.turnGloves(input);
    this.lineUpHovered = this.lineUpOffered && (left.hover === 'line-up' || right.hover === 'line-up');
    if (pilot) this.instruments.update(flight, attitude, altitude, input.flight.throttle, pilot, settings.largeHud, now,
      field === enemyFieldApproach ? field : '');
    this.alert.update(pilot ? hudAlert(flight, field) : '');
  }

  /** Shows the player's gloves where their hands are, or on the part of the bomb's station they hold. */
  private placeGloves({ hands: { left, right }, bomb }: CockpitInput, immersive: boolean, parent: Object3D = this.root) {
    for (const [glove, hand] of [[this.left, left], [this.right, right]] as const) {
      if (glove.parent !== parent) parent.add(glove);
      glove.visible = immersive && hand.tracked;
      const { held } = hand;
      glove.position.copy(!bomb ? hand.pose : held === 'Glide Stick' ? bomb.grip : held === 'Seat Handle' ? bomb.seat :
        held === 'Station Handle' || held === 'Visor' && !bomb.visor.on ? bomb.handles[hand.part] : hand.pose);
    }
  }

  private turnGloves(input: CockpitInput) {
    const left = this.glovePose(input, input.hands.left), right = this.glovePose(input, input.hands.right);
    this.left.geometry = this.gloveShapes.left[left];
    this.right.geometry = this.gloveShapes.right[right];
    pointGlove(this.left, -1, left === 'trigger' || left === 'pull');
    pointGlove(this.right, 1, right === 'trigger' || right === 'pull');
  }

  /** The finger on a trigger goes out as far as the lever stands up. */
  private glovePose({ scope, windowGun, bomb }: CockpitInput, hand: CockpitInput['hands']['left']): keyof GloveShapes {
    if (overBar(hand)) return 'bar';
    const { held } = hand;
    const ready = held === 'Scope Grip' ? scope?.ready : held === 'Glide Stick' ? bomb?.ready :
      held === 'Aim Grip' && windowGun ? windowGun.ready : held === 'Aim Grip' || held === 'Stick' ? this.guns.ready : undefined;
    return ready === undefined ? 'fist' : ready && !hand.trigger ? 'trigger' : 'pull';
  }

  /** Shows the gloves in the bomb's cockpit, `place`, instead of the seat. */
  lendGloves(input: CockpitInput, place: Object3D) {
    this.placeGloves(input, true, place);
    this.turnGloves(input);
  }

  /** Puts the instrument panel, controls and dials in an aircraft's trim. */
  wear(archetype: Archetype) {
    if (archetype === this.trimmed) return;
    this.trimmed = archetype;
    const trim = trims[archetype], open = archetype === 'bulwark';
    let shell = this.shells.get(archetype);
    if (!shell) {
      const hidden = this.shell.visible;
      this.shell.visible = true;
      shell = dress(this.shell, trim, { name: 'Panel interior', skip: open ? this.boards.closed : this.boards.open });
      this.shell.visible = hidden;
      this.shell.add(shell);
      this.shells.set(archetype, shell);
      const plate = makersPlate(archetype, open);
      this.shell.add(plate);
      this.plates.set(archetype, plate);
    }
    for (const [key, mesh] of this.shells) mesh.visible = key === archetype;
    for (const [key, mesh] of this.plates) mesh.visible = key === archetype;
    // The windscreens of the small aircraft carry the compass.
    this.compass.visible = archetype === 'trainer' || archetype === 'swift' || open;
    dialPaper.value = trim.dials === 'cream' ? 1 : 0;
    knob.color.setHex(trim.grip);
    lever.color.setHex(trim.lever);
    rubber.color.setHex(trim.parts.pad[0]);
    steel.color.setHex(trim.parts.metal[0]);
    this.partsVersion++;
  }

  /** The dressed parts that belong to the seat, for its light. */
  seatParts() {
    const parts: Mesh[] = [];
    const add = (root: Object3D) => root.traverseVisible((node) => { if (node instanceof Mesh && node.material === interiorMaterial) parts.push(node); });
    if (this.shell.visible) add(this.shell);
    if (this.panel) add(this.panel.root);
    if (this.turret) add(this.turret.root);
    if (this.yoke.visible) add(this.yoke);
    if (this.gunnerStations.visible) add(this.gunnerStations);
    return parts;
  }

  /** Rebuilds the consoles when the seat, its switches or the Stick on left side change, then poses the switches. */
  private renderPanel(controls: SeatControls, mirror: boolean, flight: AircraftSnapshot, input: CockpitInput, now: number) {
    const role = controls.capabilities.role ?? 'pilot';
    let mask = 0;
    for (let i = 0; i < panelSwitches.length; i++) if (switchVisible(controls, panelSwitches[i])) mask |= 1 << i;
    const key = ((archetypes.indexOf(flight.archetype) * 2 + (role === 'pilot' ? 0 : 1)) * 2 + (mirror ? 1 : 0)) *
      (1 << panelSwitches.length) + mask;
    if (key !== this.panelKey) {
      this.panelKey = key;
      this.buildPanel(flight.archetype, role, mask, mirror);
    }
    const panel = this.panel!;
    const { left, right } = input.hands;
    for (let i = 0; i < panelSwitches.length; i++) {
      const action = panelSwitches[i];
      const lever = panel.levers[action];
      if (!lever) continue;
      const hovered = left.hover === action || right.hover === action;
      const clicked = this.pressed?.action === action && now < this.pressed.until;
      const on = action === 'assist' ? flight.assist : action === 'hold' ? Boolean(flight.headingHold || flight.rotaryHold) :
        action === 'map-mode' ? this.mapNorthUp : false;
      const button = action === 'map-mode' || action === 'map-range';
      const resting = button ? (on ? lampOn : panelMaterials.capPaint) : panelMaterials.chrome;
      lever.material = clicked ? active : hovered ? highlight : resting;
      if (button) lever.position.z = clicked ? 0.003 : 0.007;
      else if (action === 'drop') lever.rotation.x = clicked ? -0.5 : 0.5;
      else lever.rotation.x = on ? -0.5 : 0.5;
      const lamp = panel.lamps[action];
      if (lamp) lamp.material = on ? lampOn : lampOff;
      // The guard lifts while a hand is at the bomb switch.
      if (action === 'drop' && panel.guard) panel.guard.rotation.x = hovered || clicked ? -1.35 : 0;
    }
  }

  private buildPanel(archetype: AircraftSnapshot['archetype'], role: 'pilot' | 'observer', mask: number, mirror: boolean) {
    const old = this.panel;
    if (old) {
      old.root.removeFromParent();
      for (const geometry of old.geometries) geometry.dispose();
    }
    const switches = panelSwitches.filter((_, index) => mask & (1 << index));
    const panel = this.panel = assemblePanel(this.panelParts, panelSpec(archetype, role, switches, mirror), this.placards);
    this.panelMesh?.geometry.dispose();
    this.panelMesh = dress(panel.root, trims[archetype], { take: true, name: 'Console interior' });
    panel.root.add(this.panelMesh);
    this.partsVersion++;
    if (this.screen) panel.screenMount.add(this.screen);
    if (this.mapScreen) {
      this.mapScreen.removeFromParent();
      panel.mapMount?.add(this.mapScreen);
    }
    this.root.add(panel.root);
    this.placeSwitches();
    // The gunner's dash moves to the free hand's side with the rest of the layout.
    const side = mirror ? -1 : 1, [x, y, z] = dashSeeker;
    this.gunnerStations.scale.x = side;
    this.dashFoot.position.set(x * side, y, z);
  }

  private placeSwitches() {
    const panel = this.panel;
    this.switchPoints.length = 0;
    if (!panel) return;
    for (const { action, point } of panel.points) this.switchPoints.push({ action, point });
    if (this.lineUpOffered && panel.mapLineUp) {
      this.lineUpSwitch.point.copy(panel.mapLineUp);
      this.switchPoints.push(this.lineUpSwitch);
    }
  }
}
