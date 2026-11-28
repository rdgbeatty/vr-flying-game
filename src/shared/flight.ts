import type { AircraftDefinition, Spawn } from './aircraft.ts';
import { clamp, orientationFromEuler } from './flight-math.ts';
import { rotaryWing } from './rotary-wing.ts';
import { fixedWing, spawnFixedWing } from './fixed-wing.ts';
import type { FlightCommand, FlightState } from './flight-state.ts';
import type { Runway } from './runway.ts';

export type { FlightCommand, FlightState } from './flight-state.ts';
export { rotaryWing };
export { clamp } from './flight-math.ts';

export const SIM_HZ = 30;
export const STEP = 1 / SIM_HZ;
export const INPUT_TIMEOUT_MS = 300;
export const deadZone = (value: number, zone = 0.1) =>
  Math.abs(value) <= zone ? 0 : clamp((value - Math.sign(value) * zone) / (1 - zone));
export const neutralFlight = (throttle: number): FlightCommand => ({ pitch: 0, roll: 0, yaw: 0, throttle });

export function spawnFlight(spawn: Spawn, definition: AircraftDefinition): FlightState {
  if (definition.model === 'fixed-wing') return spawnFixedWing(spawn, definition);
  return {
    model: 'rotary-wing', position: [...spawn.position], velocity: [0, 0, 0],
    orientation: orientationFromEuler(0, spawn.heading, 0), pitch: 0, bank: 0,
    heading: spawn.heading, yawRate: 0, throttle: definition.defaultThrottle, assist: true,
  };
}

/** Advance either airframe at the same fixed timestep. True requests a respawn. */
export function stepFlight(state: FlightState, command: FlightCommand, config: AircraftDefinition, dt: number, runway?: Runway): boolean {
  if (state.model === 'fixed-wing' && config.model === 'fixed-wing') return fixedWing(state, command, config, dt, runway);
  if (state.model === 'rotary-wing' && config.model === 'rotary-wing') {
    rotaryWing(state, command, config, dt);
    return false;
  }
  throw new Error('Flight state and airframe model do not match.');
}
