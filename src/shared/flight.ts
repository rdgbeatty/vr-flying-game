import type { AircraftDefinition, Spawn } from './aircraft.ts';
import { clamp, orientationFromEuler, rotateVector, type Vec3 } from './flight-math.ts';
import { rotaryWing } from './rotary-wing.ts';
import { fixedWing, spawnFixedWing } from './fixed-wing.ts';
import type { FlightCommand, FlightState } from './flight-state.ts';
import type { Terrain } from './terrain/index.ts';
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

// Scratch points are shared only during this synchronous step.
const previous: Vec3 = [0, 0, 0], bottom: Vec3 = [0, 0, 0], left: Vec3 = [0, 0, 0], right: Vec3 = [0, 0, 0];

/** Advance one tick. Test the swept gear/skid and fuselage, plus the span at the new pose. */
export function stepFlight(state: FlightState, command: FlightCommand, config: AircraftDefinition, dt: number,
  runway?: Runway, terrain?: Terrain): boolean {
  const [x, y, z] = state.position;
  if (state.model === 'fixed-wing' && config.model === 'fixed-wing') {
    if (fixedWing(state, command, config, dt, runway, Boolean(terrain))) return true;
  } else if (state.model === 'rotary-wing' && config.model === 'rotary-wing') {
    rotaryWing(state, command, config, dt);
  } else throw new Error('Flight state and airframe model do not match.');
  if (!terrain) return false;

  previous[0] = x; previous[1] = y; previous[2] = z;
  if (terrain.segmentBlocked(previous, state.position)) return true;
  const gear = config.model === 'fixed-wing' ? config.aerodynamics.gearHeight : 1.22;
  previous[1] -= gear;
  bottom[0] = state.position[0]; bottom[1] = state.position[1]-gear; bottom[2] = state.position[2];
  if (terrain.segmentBlocked(previous, bottom)) return true;
  const halfSpan = config.model === 'fixed-wing' ? config.aerodynamics.span/2 : 4.7;
  const spanHeight = config.model === 'fixed-wing' ? 0 : 1.43;
  rotateVector(state.orientation, -halfSpan, spanHeight, 0, left);
  rotateVector(state.orientation, halfSpan, spanHeight, 0, right);
  for (let i = 0; i < 3; i++) {
    left[i] += state.position[i];
    right[i] += state.position[i];
  }
  return terrain.segmentBlocked(left, right);
}
