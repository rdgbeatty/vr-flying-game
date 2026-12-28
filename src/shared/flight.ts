import type { AircraftDefinition, Spawn } from './aircraft.ts';
import { clamp, orientationFromEuler, rotateVector, type Vec3 } from './flight-math.ts';
import { landRotaryWing, rotaryWing, skidHeight } from './rotary-wing.ts';
import { fixedWing, spawnFixedWing } from './fixed-wing.ts';
import type { FlightCommand, FlightState } from './flight-state.ts';
import type { Terrain } from './terrain/index.ts';
import { insideRunway, type Runway } from './runway.ts';

export type { FlightCommand, FlightState } from './flight-state.ts';
export { rotaryWing };
export { clamp } from './flight-math.ts';

export const SIM_HZ = 30;
export const STEP = 1 / SIM_HZ;
export const INPUT_TIMEOUT_MS = 300;
export const deadZone = (value: number, zone = 0.1) =>
  Math.abs(value) <= zone ? 0 : clamp((value - Math.sign(value) * zone) / (1 - zone));
/** RC-style expo: a gentler slope around center, with full deflection unchanged. */
export const expoCurve = (value: number, expo: number) => value * (1 - expo + expo * value * value);
export const neutralFlight = (throttle: number): FlightCommand => ({ pitch: 0, roll: 0, yaw: 0, throttle });

export function spawnFlight(spawn: Spawn, definition: AircraftDefinition): FlightState {
  if (definition.model === 'fixed-wing') return spawnFixedWing(spawn, definition);
  return {
    model: 'rotary-wing', landed: false, position: [...spawn.position], velocity: [0, 0, 0],
    orientation: orientationFromEuler(0, spawn.heading, 0), pitch: 0, bank: 0,
    heading: spawn.heading, yawRate: 0, throttle: definition.defaultThrottle, assist: true,
  };
}

// Scratch points are shared only during this synchronous step.
const previous: Vec3 = [0, 0, 0], bottom: Vec3 = [0, 0, 0], contact: Vec3 = [0, 0, 0];
const left: Vec3 = [0, 0, 0], right: Vec3 = [0, 0, 0];

/** Advance one tick. Test the swept gear/skid and fuselage, plus the span at the new pose. */
export function stepFlight(state: FlightState, command: FlightCommand, config: AircraftDefinition, dt: number,
  runway?: Runway, terrain?: Terrain): boolean {
  const [x, y, z] = state.position;
  const wasLanded = state.model === 'rotary-wing' && state.landed;
  if (state.model === 'fixed-wing' && config.model === 'fixed-wing') {
    if (fixedWing(state, command, config, dt, runway, Boolean(terrain))) return true;
  } else if (state.model === 'rotary-wing' && config.model === 'rotary-wing') {
    rotaryWing(state, command, config, dt);
  } else throw new Error('Flight state and airframe model do not match.');
  if (!terrain) return false;

  previous[0] = x; previous[1] = y; previous[2] = z;
  if (terrain.segmentBlocked(previous, state.position)) return true;
  const gear = config.model === 'fixed-wing' ? config.aerodynamics.gearHeight : skidHeight;
  previous[1] -= gear;
  bottom[0] = state.position[0]; bottom[1] = state.position[1] - gear; bottom[2] = state.position[2];
  if (state.model === 'rotary-wing') {
    if (wasLanded) {
      // A parked skid already touches the terrain. A lift-off starts with upward motion from that contact.
      if (terrain.obstacleAt(bottom)) return true;
    } else {
      const blocked = terrain.segmentBlocked(previous, bottom, contact);
      const onPavement = runway && bottom[1] <= runway.surface && insideRunway(bottom[0], bottom[2], runway);
      if (blocked || onPavement) {
        if (blocked && (contact[1] > terrain.heightAt(contact[0], contact[2]) + 1e-6 || terrain.obstacleAt(contact))) return true;
        const [east, , south] = onPavement ? bottom : contact;
        const height = onPavement ? runway.surface : terrain.heightAt(east, south);
        if (height <= terrain.seaLevel || state.velocity[1] > 0 ||
          (!onPavement && bottom[1] > terrain.heightAt(bottom[0], bottom[2])) ||
          landRotaryWing(state, terrain, east, height, south)) return true;
      }
    }
  } else if (terrain.segmentBlocked(previous, bottom)) return true;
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
