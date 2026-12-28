import { Euler, Vector3 } from '@iwsdk/core';
import type { Archetype, SeatRole } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import type { HandheldTool } from '../shared/weapons.ts';
import type { ConsoleSwitch, PanelSpec, Placement, SideConsole } from '../scene-assets/control-panel.scene-asset.ts';

// Seat-local positions of cockpit controls in metres, relative to the eye point, with the seat facing -Z.

export const controlLocations = {
  stick: new Vector3(0.25, -0.42, -0.53),
  throttle: new Vector3(-0.31, -0.43, -0.48),
  aim: new Vector3(0.22, -0.38, -0.39),
};

/** The Portside gunner's scope, low on the right below the port window. Mirrored with Stick on left. */
export const scopePlacement = { position: [0.50, -0.36, -0.40] as Vec3, pitch: -0.55, yaw: -0.85 };

/** A screen at `position` with its face turned toward the eye. */
function facing(position: Vec3, scale = 1): Placement {
  return { position, normal: [-position[0], -position[1], -position[2]], scale };
}

interface SeatPanel {
  /** The crew screen's centre, before mirroring: on the free hand's side, which is the left. */
  readonly screen: Vec3;
  readonly scale?: number;
  readonly mount: 'console' | 'bracket';
  /** The free hand's console (left) and the stick hand's (right), before mirroring. */
  readonly free?: SideConsole;
  readonly stick?: SideConsole;
  /** The toggles, x and z on the free console's top, and the bomb switch on the stick console's. */
  readonly toggles?: readonly (readonly [number, number])[];
  readonly bomb?: readonly [number, number];
  /** Pilots' throttles run in a gate on the free console. */
  readonly gate?: boolean;
  /** The moving map's centre, before mirroring, raised on the stick hand's console or ahead of the crew screen. */
  readonly map?: Vec3;
  readonly mapScale?: number;
  readonly mapConsole?: 'free' | 'stick';
}

const deck = (inner: number, outer: number, top: number, front = -0.68, back = 0.14): SideConsole =>
  ({ inner, outer, top, rise: 0.03, front, back, floor: -0.80 });

/**
 * Single-seat tubs are about a metre wide at the hip, so their consoles are narrow and the screen is smaller. The
 * throttle comes up through the free console; the stick stands just inboard of the other. Every console sits well
 * below the 12° lower edge of the clear forward view.
 */
const narrowPilot: SeatPanel = {
  screen: [-0.395, -0.44, -0.04], scale: 0.8, mount: 'console', gate: true,
  free: deck(-0.27, -0.50, -0.53), stick: deck(0.34, 0.50, -0.53),
  toggles: [[-0.435, -0.40], [-0.435, -0.31]], bomb: [0.42, -0.42],
  map: [0.40, -0.37, -0.17], mapConsole: 'stick',
};
const widePilot: SeatPanel = {
  screen: [-0.50, -0.40, -0.04], mount: 'console', gate: true,
  free: deck(-0.27, -0.70, -0.51), stick: deck(0.34, 0.70, -0.51),
  toggles: [[-0.50, -0.42], [-0.50, -0.33]], bomb: [0.50, -0.42],
  map: [0.50, -0.36, -0.17], mapConsole: 'stick',
};
/** A gunner's map sits ahead of the crew screen, so the free console runs further forward. */
const gunnerPanel: SeatPanel = {
  screen: [-0.46, -0.42, -0.04], scale: 0.9, mount: 'console', free: deck(-0.30, -0.62, -0.53, -0.52),
  map: [-0.46, -0.38, -0.36], mapScale: 0.85, mapConsole: 'free',
};

const panels: Record<`${Archetype}/${SeatRole}`, SeatPanel> = {
  'trainer/pilot': narrowPilot, 'trainer/observer': gunnerPanel,
  'swift/pilot': narrowPilot, 'swift/observer': gunnerPanel,
  'bulwark/pilot': narrowPilot,
  // The nose and ball gunners ride their turrets, so the screen is bracketed to the seat inside the glazing.
  'bulwark/observer': { screen: [-0.43, -0.36, -0.08], scale: 0.8, mount: 'bracket' },
  'fortress/pilot': widePilot, 'fortress/observer': gunnerPanel,
  'bomber/pilot': widePilot,
  'bomber/observer': { screen: [-0.34, -0.33, -0.06], scale: 0.62, mount: 'bracket' },
  // The Kestrel's seats sit side by side, each close to its own door.
  'helicopter/pilot': narrowPilot,
  'helicopter/observer': { ...gunnerPanel, screen: [-0.42, -0.44, -0.04],
    scale: 0.8, free: deck(-0.28, -0.52, -0.53, -0.50), map: [-0.42, -0.40, -0.34], mapScale: 0.8 },
};

const scopeTurn = new Euler();
const zoomOffset = new Vector3();
const zoomNormal = new Vector3();
const zoomUp = new Vector3();

/** Whether a seat's consoles carry the moving map. Seats on a turret bracket have no room for one. */
export function seatHasMap(archetype: Archetype, role: SeatRole) {
  return Boolean(panels[`${archetype}/${role}`].map);
}

/**
 * Where one seat's consoles go and which switches they carry. Stick on left mirrors the layout, so the screen and
 * the toggles stay under the free hand and the bomb switch beside the stick.
 */
export function panelSpec(archetype: Archetype, role: SeatRole, switches: readonly ConsoleSwitch[], mirror: boolean): PanelSpec {
  const seat = panels[`${archetype}/${role}`];
  const side = mirror ? -1 : 1;
  const flip = ([x, y, z]: Vec3): Vec3 => [x * side, y, z];
  const flipConsole = (entry?: SideConsole) => entry && { ...entry, inner: entry.inner * side, outer: entry.outer * side };
  const flipPoint = (entry?: readonly [number, number]) => entry && [entry[0] * side, entry[1]] as const;
  let zoom: Placement | undefined;
  if (switches.includes('zoom')) {
    // Below the scope's inboard corner, on its shelf and at its angle.
    const { position, pitch, yaw } = scopePlacement;
    scopeTurn.set(pitch, yaw, 0, 'YXZ');
    zoomOffset.set(-0.12, -0.16, 0.01).applyEuler(scopeTurn);
    zoomNormal.set(0, 0, 1).applyEuler(scopeTurn);
    zoomUp.set(0, 1, 0).applyEuler(scopeTurn);
    zoom = {
      position: flip([position[0] + zoomOffset.x, position[1] + zoomOffset.y, position[2] + zoomOffset.z]),
      normal: flip(zoomNormal.toArray() as Vec3), up: flip(zoomUp.toArray() as Vec3),
    };
  }
  return {
    screen: facing(flip(seat.screen), seat.scale ?? 1), mount: seat.mount, switches,
    free: flipConsole(seat.free), stick: flipConsole(seat.stick),
    toggles: seat.toggles?.map((entry) => flipPoint(entry)!), bomb: flipPoint(seat.bomb),
    gate: seat.gate ? flipPoint([controlLocations.throttle.x, controlLocations.throttle.z]) : undefined,
    zoom,
    map: seat.map && facing(flip(seat.map), seat.mapScale ?? 1), mapConsole: seat.mapConsole,
  };
}

/**
 * Where a gunner's handheld tools hang in their clips, seat-local ([ADR 63](../../docs/adr/63-gunner-tools.md)). They sit
 * on the free hand's side, the left before mirroring, so that hand leaves the yoke or aim grip for one while the other
 * keeps aiming the turret. In the Bulwark nose the laser is a scope (`laserScopePlace`) and the Seeker a lid on the yoke
 * (`SeekerLid`) rather than tools. In the Kestrel the designator hangs ahead of the map and above the Seeker.
 * In the Portside it hangs above the window sill, across from the scope and aim grip.
 * The Bulwark nose has none: its glide bomb is on a console (`glideConsolePlace`). They ride with the seat like the screens.
 */
const toolClips: Partial<Record<`${Archetype}/${SeatRole}`, Partial<Record<HandheldTool, readonly [number, number, number]>>>> = {
  'helicopter/observer': { laser: [-0.32, -0.315, -0.52], seeker: [-0.30, -0.56, -0.20] },
  'fortress/observer': { laser: [-0.34, -0.24, -0.43] },
};

/** Where a station's `tool` hangs, seat-local, or undefined for a station without that tool. */
export function toolClip(tool: HandheldTool, archetype: Archetype, role: SeatRole, mirror: boolean, out: Vector3) {
  const clip = toolClips[`${archetype}/${role}`]?.[tool];
  if (!clip) return undefined;
  return out.set(mirror ? -clip[0] : clip[0], clip[1], clip[2]);
}

/** Where a seat's laser scope hangs ([ADR 85](../../docs/adr/85-gunner-stations.md)). */
export interface ScopePlacement {
  /** The hinge at the head's top edge, seat-local, and its height folded and down. */
  readonly x: number;
  readonly z: number;
  readonly folded: number;
  readonly down: number;
  /** Where the column meets the roof. */
  readonly roof: number;
  /** The lens under the nose where the beam starts, in the aircraft's frame. */
  readonly lens: Vec3;
}

/** On the free hand's side, clear of the view over the nose, with its handle within reach overhead. */
const scopeLeft: ScopePlacement = { x: -0.307, z: -0.50, folded: 0.33, down: 0.03, roof: 0.60, lens: [0, -0.70, -2.40] };
const scopeRight: ScopePlacement = { ...scopeLeft, x: -scopeLeft.x };

/** The laser scope of a station that has one fitted instead of a handheld designator: the Bulwark nose. */
export function laserScopePlace(archetype: Archetype, role: SeatRole, mirror: boolean) {
  return archetype === 'bulwark' && role === 'observer' ? mirror ? scopeRight : scopeLeft : undefined;
}

/** Where a seat's glide bomb console stands ([ADR 85](../../docs/adr/85-gunner-stations.md)). */
export interface GlidePlacement {
  /** The screen, facing the eye. */
  readonly screen: Placement;
  /** The stick's pivot on its ledge, and the ledge's tilt toward the gunner and turn, in radians. */
  readonly shelf: Vec3;
  readonly pitch: number;
  readonly yaw: number;
  /** 1 on the right, and -1 with Stick on left. */
  readonly side: 1 | -1;
}

/**
 * On the stick hand's side, so the hand that leaves the yoke for the stick is not the one that aims, and far enough round
 * that a gunner who looks ahead does not see it: it is used a few times a flight.
 */
const glideRight: GlidePlacement = {
  screen: facing([0.518, -0.148, -0.188]), shelf: [0.384, -0.500, -0.140], pitch: 0.16, yaw: -1.22, side: 1,
};
const glideLeft: GlidePlacement = {
  ...glideRight, screen: facing([-0.518, -0.148, -0.188]), shelf: [-0.384, -0.500, -0.140], yaw: -glideRight.yaw, side: -1,
};

/** The glide bomb console of a station that has one: the Bulwark nose. */
export function glideConsolePlace(archetype: Archetype, role: SeatRole, mirror: boolean) {
  return archetype === 'bulwark' && role === 'observer' ? mirror ? glideLeft : glideRight : undefined;
}

/** The powered-nose yoke handle for one hand, moved fore or aft by the Reach setting. */
export function noseGrip(side: 'left' | 'right', reach: number, out: Vector3) {
  return out.set(side === 'left' ? -0.16 : 0.16, -0.36, -0.42 + reach);
}

/** The gunner's mission sign at full size, in metres. */
export const missionSignWidth = 0.50;

/** Where that sign stands in the seat's frame. It is clear of the guns with the turret at rest. */
export function missionSign(station: 'turret' | 'window' | 'cabin', besideScope = false): { position: [number, number, number]; turn: number; scale: number } {
  if (station === 'turret') return { position: [besideScope ? -0.085 : -0.34, -0.42, -0.81], turn: 0, scale: 0.74 };
  // Beside the window gun's ammunition box, turned to face the gunner.
  if (station === 'window') return { position: [-0.50, -0.16, -0.78], turn: 0.35, scale: 0.9 };
  return { position: [-0.32, -0.18, -0.78], turn: 0, scale: 1 };
}
