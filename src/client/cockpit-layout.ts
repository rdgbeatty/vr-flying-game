import { Vector3 } from '@iwsdk/core';
import type { Archetype, SeatRole } from '../shared/aircraft.ts';
import { radians, type Vec3 } from '../shared/flight-math.ts';
import type { ConsoleSwitch, PanelSpec, Placement, SideConsole } from '../scene-assets/control-panel.scene-asset.ts';

// Seat-local positions of cockpit controls in metres, relative to the eye point, with the seat facing -Z.

export const controlLocations = {
  stick: new Vector3(0.25, -0.42, -0.53),
  throttle: new Vector3(-0.31, -0.43, -0.48),
  aim: new Vector3(0.22, -0.38, -0.39),
};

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
  // The Kestrel's seats sit side by side, each close to its own door. Its gunner's map stands clear of the round corner of the dash.
  'helicopter/pilot': narrowPilot,
  'helicopter/observer': { ...gunnerPanel, screen: [-0.42, -0.44, -0.04],
    scale: 0.8, free: deck(-0.28, -0.52, -0.53, -0.50), map: [-0.46, -0.36, -0.32], mapScale: 0.8 },
};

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
  return {
    screen: facing(flip(seat.screen), seat.scale ?? 1), mount: seat.mount, switches,
    free: flipConsole(seat.free), stick: flipConsole(seat.stick),
    toggles: seat.toggles?.map((entry) => flipPoint(entry)!), bomb: flipPoint(seat.bomb),
    gate: seat.gate ? flipPoint([controlLocations.throttle.x, controlLocations.throttle.z]) : undefined,
    map: seat.map && facing(flip(seat.map), seat.mapScale ?? 1), mapConsole: seat.mapConsole,
  };
}

/** Where a seat's laser scope is ([ADR 85](../../docs/adr/85-gunner-stations.md)). */
export interface ScopePlacement {
  /** 1 where it is with the stick in the right hand, and -1 for the mirror of that. */
  readonly side: 1 | -1;
  /** The lens on the airframe where the beam starts, in the aircraft's frame. The Portside's is on the scope's own camera ball. */
  readonly lens?: Vec3;
}

const lenses: Partial<Record<Archetype, Vec3 | null>> = { bulwark: [0, -0.70, -2.40], helicopter: [0, -0.66, -2.25], fortress: null };
const scopePlaces = Object.fromEntries(Object.entries(lenses).map(([archetype, lens]) => {
  const place = (side: 1 | -1): ScopePlacement => lens ? { side, lens } : { side };
  return [archetype, { right: place(1), left: place(-1) }];
})) as Partial<Record<Archetype, Record<'left' | 'right', ScopePlacement>>>;

/** The laser scope of a station that carries one: the Bulwark's in the roof, the Kestrel's in the dash and the Portside's screen. */
export function laserScopePlace(archetype: Archetype, role: SeatRole, mirror: boolean) {
  return role === 'observer' ? scopePlaces[archetype]?.[mirror ? 'left' : 'right'] : undefined;
}

/**
 * How far the glide bomb's station is turned from a seat's front, in radians to the left: nearly a quarter turn to the right, on
 * the stick hand's side ([ADR 85](../../docs/adr/85-gunner-stations.md)). It is used a few times a flight, so the gunner turns
 * to it. Any further round, its headpiece would leave the turret's ball.
 */
export const stationHeading = radians(-78);

/** The side of the glide bomb's station in a seat that has one, the Bulwark nose: 1 on the right, and -1 with Stick on left. */
export function bombStationSide(archetype: Archetype, role: SeatRole, mirror: boolean): 1 | -1 | undefined {
  return archetype === 'bulwark' && role === 'observer' ? mirror ? -1 : 1 : undefined;
}

/** The powered-nose yoke handle for one hand, moved fore or aft by the Reach setting. */
export function noseGrip(side: 'left' | 'right', reach: number, out: Vector3) {
  return out.set(side === 'left' ? -0.16 : 0.16, -0.36, -0.42 + reach);
}

/** The gunner's mission sign at full size, in metres. */
export const missionSignWidth = 0.50;

/**
 * Where that sign stands in the seat's frame. It is clear of the guns with the turret at rest, and moves aside for a scope that
 * is out in front of it.
 */
export function missionSign(station: 'turret' | 'window' | 'dash' | 'cabin', besideScope = false): { position: [number, number, number]; turn: number; scale: number } {
  if (station === 'turret') return { position: [besideScope ? -0.085 : -0.34, -0.42, -0.81], turn: 0, scale: 0.74 };
  // Beside the window gun's ammunition box, turned to face the gunner.
  if (station === 'window') return { position: [-0.50, -0.16, -0.78], turn: 0.35, scale: 0.9 };
  // On the empty side of the dash, below anything the gunner aims at.
  if (station === 'dash' && besideScope) return { position: [0.19, -0.385, -0.74], turn: 0, scale: 0.85 };
  return { position: [-0.32, -0.18, -0.78], turn: 0, scale: 1 };
}
