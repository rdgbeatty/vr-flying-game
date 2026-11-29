import type { FixedWingDefinition } from './aircraft.ts';
import { GRAVITY, bankAngle, clamp, orientationFromEuler, radians, rotateVector } from './flight-math.ts';
import type { FixedWingState } from './flight-state.ts';

export const airstrip = {
  x: 0, z: -112, width: 36, length: 478, surface: 0.16, thickness: 0.12,
};
export type Runway = typeof airstrip;

const edgeMargin = 2;
const insideRunway = (x: number, z: number, airstrip: Runway) =>
  Math.abs(x - airstrip.x) <= airstrip.width / 2 - edgeMargin &&
  Math.abs(z - airstrip.z) <= airstrip.length / 2 - edgeMargin;

const normalContact = {
  maxSink: 2.8,
  maxBank: radians(12),
  maxNoseUp: radians(16),
  maxNoseDown: radians(7),
  maxHeadingError: radians(16),
  maxTrackError: radians(12),
  maxCrab: radians(12),
};

/** Return true for a contact that requires a respawn. */
export function checkRunwayContact(state: FixedWingState, config: FixedWingDefinition, airstrip: Runway, terrainContact = false): boolean {
  const height = airstrip.surface + config.aerodynamics.gearHeight;
  if (state.position[1] > height) return false;
  const [x, , z] = state.position;
  if (terrainContact && (Math.abs(x - airstrip.x) > airstrip.width / 2 ||
    Math.abs(z - airstrip.z) > airstrip.length / 2)) return false;
  const [vx, vy, vz] = state.velocity;
  const speed = Math.hypot(vx, vz);
  const forward = rotateVector(state.orientation, 0, 0, -1);
  const pitch = Math.asin(clamp(forward[1]));
  const heading = Math.atan2(-forward[0], -forward[2]);
  const bank = bankAngle(state.orientation);
  const contact = normalContact;
  if (!insideRunway(x, z, airstrip) || vy < -contact.maxSink || Math.abs(bank) > contact.maxBank ||
    pitch < -contact.maxNoseDown || pitch > contact.maxNoseUp ||
    Math.abs(Math.cos(heading)) < Math.cos(contact.maxHeadingError)) return true;

  const alongAirframe = (vx * forward[0] + vz * forward[2]) / Math.hypot(forward[0], forward[2]);
  if (Math.abs(vz) < speed * Math.cos(contact.maxTrackError) ||
    alongAirframe < speed * Math.cos(contact.maxCrab)) return true;

  state.position[1] = height;
  state.velocity = [-Math.sin(heading) * alongAirframe, 0, -Math.cos(heading) * alongAirframe];
  state.angularVelocity = [0, 0, 0];
  state.aero.onRunway = true;
  clearAirData(state);
  return false;
}

function clearAirData(state: FixedWingState) {
  state.aero.angleOfAttack = 0;
  state.aero.sideslip = 0;
  state.aero.loadFactor = 1;
  state.aero.stall = 'normal';
}

export function rollAlongRunway(state: FixedWingState, dt: number, airstrip: Runway): boolean {
  const [vx, , vz] = state.velocity;
  const speed = Math.hypot(vx, vz);
  const next = Math.max(0, speed - (0.21 * GRAVITY + 0.0013 * speed ** 2) * dt);
  if (speed > 0) {
    const distanceScale = dt * (next + speed) / (2 * speed);
    state.position[0] += vx * distanceScale;
    state.position[2] += vz * distanceScale;
    state.velocity[0] *= next / speed;
    state.velocity[2] *= next / speed;
  }

  const forward = rotateVector(state.orientation, 0, 0, -1);
  const damping = Math.exp(-5 * dt);
  state.orientation = orientationFromEuler(
    Math.asin(clamp(forward[1])) * damping, Math.atan2(-forward[0], -forward[2]),
    bankAngle(state.orientation) * damping,
  );
  return !insideRunway(state.position[0], state.position[2], airstrip);
}
