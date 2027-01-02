import type { SeatCapabilities, SeatSwitchOffer } from './seat-context.ts';

/**
 * The frequent in-flight actions. Each is a flush switch built into a cockpit console, a key on desktop and, in VR,
 * a controller button, except the moving map's MODE and RANGE, which are touch and keys only ([ADR 38](../../docs/adr/38-cockpit-map.md)).
 * Everything else is on the crew screen ([ADR 29](../../docs/adr/29-control-panels.md)). LINE UP is a prompt on the map's
 * face, the crew screen and a key ([ADR 61](../../docs/adr/61-line-up-after-service.md)).
 */
export const panelSwitches = ['assist', 'hold', 'drop', 'map-mode', 'map-range'] as const;
export type PanelSwitch = typeof panelSwitches[number];
/** Every action a seat can take from a console switch, the crew screen, the desktop panel or a key. */
export type SwitchAction = PanelSwitch | 'recenter' | 'reset' | 'restart' | 'gunner-help' | 'lobby' | 'switch-seat' | 'line-up';
/**
 * The keys on the laser scope ([ADR 85](../../docs/adr/85-gunner-stations.md)): two zoom, and the round RECENTER key sends its
 * beam ahead of the aircraft.
 */
export const scopeKeys = ['zoom-in', 'zoom-out', 'beam-ahead'] as const;
export type ScopeKeyAction = typeof scopeKeys[number];
/** What the glide bomb's station says: a launch, and a try to launch before it is down and locked. */
export type StationAction = 'glide' | 'bomb-stowed';
/** `drop-lock` lets go of the Seeker's target, and `zoom` is the desktop's one key for the scope's zoom. */
export type CockpitAction = SwitchAction | ScopeKeyAction | StationAction | 'zoom' | 'view' | 'cycle' | 'launch' | 'laser' | 'seeker' | 'drop-lock' | 'map';

/** The read-only seat state shared by input, the cockpit and the flight panel. */
export interface SeatControls {
  readonly capabilities: SeatCapabilities;
  readonly seatSwitch: SeatSwitchOffer;
}

/**
 * Whether the seat can release a bomb or payload, by any control. Crew pilots have no BOMB switch on the console
 * (ADR 29) but release with the throttle hand's trigger, A/X on the stick hand or B on the keyboard (ADR 62).
 */
export const dropAvailable = ({ capabilities: seat }: SeatControls) => seat.armedAircraft && !seat.payloadLocked;

export function switchVisible({ capabilities: seat, seatSwitch }: SeatControls, action: SwitchAction) {
  switch (action) {
    case 'recenter':
    case 'lobby': return true;
    // Every seat reads the map. Its buttons are fitted wherever the seat's consoles carry a map screen.
    case 'map-mode':
    case 'map-range': return Boolean(seat.role);
    case 'switch-seat': return seatSwitch.available;
    case 'gunner-help': return seat.gunner && seat.poweredTurret;
    case 'drop': return seat.armedAircraft && !seat.payloadLocked && (!seat.crewPilot || seat.payloadPilot);
    case 'restart': return (seat.armedAircraft || seat.crewPilot || seat.gunner) && seat.host;
    case 'hold': return seat.crewPilot || seat.rotaryPilot;
    default: return seat.role === 'pilot';
  }
}
