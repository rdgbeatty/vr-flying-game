import type { SeatCapabilities, SeatSwitchOffer } from './seat-context.ts';

/**
 * The frequent in-flight actions. Each is a flush switch built into a cockpit console, a key on desktop and, in VR,
 * a controller button. Everything else is on the crew screen ([ADR 29](../../docs/adr/29-control-panels.md)).
 */
export const panelSwitches = ['assist', 'hold', 'drop', 'zoom'] as const;
export type PanelSwitch = typeof panelSwitches[number];
/** Every action a seat can take from a console switch, the crew screen, the desktop panel or a key. */
export type SwitchAction = PanelSwitch | 'recenter' | 'reset' | 'restart' | 'gunner-help' | 'lobby' | 'switch-seat';
export type CockpitAction = SwitchAction | 'view' | 'cycle' | 'launch' | 'detonate';

/** The read-only seat state shared by input, the cockpit and the flight panel. */
export interface SeatControls {
  readonly capabilities: SeatCapabilities;
  readonly seatSwitch: SeatSwitchOffer;
}

export function switchVisible({ capabilities: seat, seatSwitch }: SeatControls, action: SwitchAction) {
  switch (action) {
    case 'recenter':
    case 'lobby': return true;
    case 'switch-seat': return seatSwitch.available;
    case 'zoom': return seat.scopeAvailable;
    case 'gunner-help': return seat.gunner && seat.poweredTurret;
    case 'drop': return seat.armedAircraft && !seat.payloadLocked && (!seat.crewPilot || seat.payloadPilot);
    case 'restart': return (seat.armedAircraft || seat.crewPilot || seat.gunner) && seat.host;
    case 'hold': return seat.crewPilot || seat.rotaryPilot;
    default: return seat.role === 'pilot';
  }
}
