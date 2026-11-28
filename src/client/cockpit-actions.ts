import type { SeatCapabilities, SeatSwitchOffer } from './seat-context.ts';

/** Switches with a cockpit button and a desktop button of the same id. */
export const cockpitSwitches = ['recenter', 'assist', 'reset', 'drop', 'restart', 'mark', 'cycle', 'hold', 'zoom', 'reach', 'gunner-help'] as const;
/** Every switch a controller can press in the cockpit, including the lap tablet. */
export const immersiveSwitches = [...cockpitSwitches, 'lobby', 'switch-seat'] as const;
export type CockpitSwitch = typeof cockpitSwitches[number];
export type SwitchAction = typeof immersiveSwitches[number];
export type CockpitAction = SwitchAction | 'view' | 'launch';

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
    case 'reach': return seat.poweredTurret;
    case 'gunner-help': return seat.gunner && seat.poweredTurret;
    case 'drop': return seat.armedAircraft && !seat.payloadLocked && (!seat.crewPilot || seat.payloadPilot);
    case 'restart': return (seat.armedAircraft || seat.crewPilot || seat.gunner) && seat.host;
    case 'hold': return seat.crewPilot || seat.rotaryPilot;
    case 'mark':
    case 'cycle': return seat.gunner;
    default: return seat.role === 'pilot';
  }
}
