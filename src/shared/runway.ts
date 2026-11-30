import type { FixedWingDefinition } from './aircraft.ts';
import { GRAVITY, bankAngle, clamp, orientationFromEuler, radians, rotateVector } from './flight-math.ts';
import type { FixedWingState, FlightCommand } from './flight-state.ts';
import type { Vec3 } from './flight-math.ts';

export const airstrip = {
  x: 0, z: -112, width: 36, length: 478, surface: 0.16, thickness: 0.12,
};
export type Runway = typeof airstrip;

const edgeMargin = 2;
export const insideRunway = (x: number, z: number, airstrip: Runway, margin = 0) =>
  Math.abs(x - airstrip.x) <= airstrip.width / 2 - margin &&
  Math.abs(z - airstrip.z) <= airstrip.length / 2 - margin;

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
  if (terrainContact && !insideRunway(x, z, airstrip)) return false;
  const [vx, vy, vz] = state.velocity;
  const speed = Math.hypot(vx, vz);
  const forward = rotateVector(state.orientation, 0, 0, -1);
  const pitch = Math.asin(clamp(forward[1]));
  const heading = Math.atan2(-forward[0], -forward[2]);
  const bank = bankAngle(state.orientation);
  const contact = normalContact;
  if (!insideRunway(x, z, airstrip, edgeMargin) || vy < -contact.maxSink || Math.abs(bank) > contact.maxBank ||
    pitch < -contact.maxNoseDown || pitch > contact.maxNoseUp ||
    Math.abs(Math.cos(heading)) < Math.cos(contact.maxHeadingError)) return true;

  const alongAirframe = (vx * forward[0] + vz * forward[2]) / Math.hypot(forward[0], forward[2]);
  if (Math.abs(vz) < speed * Math.cos(contact.maxTrackError) ||
    alongAirframe < speed * Math.cos(contact.maxCrab)) return true;

  state.position[1] = height;
  state.velocity[0] = -Math.sin(heading) * alongAirframe;
  state.velocity[1] = 0;
  state.velocity[2] = -Math.cos(heading) * alongAirframe;
  state.angularVelocity[0] = state.angularVelocity[1] = state.angularVelocity[2] = 0;
  state.aero.onRunway = true;
  state.takeoffSurface = undefined;
  clearAirData(state);
  return false;
}

function clearAirData(state: FixedWingState) {
  state.aero.angleOfAttack = 0;
  state.aero.sideslip = 0;
  state.aero.loadFactor = 1;
  state.aero.stall = 'normal';
}

const runwayForward: Vec3 = [0, 0, 0];
export const takeoffPitch = radians(14);

export function rollAlongRunway(state: FixedWingState, command: FlightCommand, definition: FixedWingDefinition,
  dt: number, airstrip: Runway): boolean {
  const [vx, , vz] = state.velocity;
  const speed = Math.hypot(vx, vz);
  const config = definition.aerodynamics;
  const braking = command.throttle <= 0.35;
  const thrust = braking ? 0 : state.power * config.maxThrust / config.mass;
  const drag = (braking ? 0.21 : 0.022) * GRAVITY + 0.0013 * speed ** 2;
  const next = Math.max(0, speed + (thrust - drag) * dt);
  const forward = rotateVector(state.orientation, 0, 0, -1, runwayForward);
  // At taxi speed the rudder steers the wheels, including a turnaround from rest.
  const steering = clamp(1 - speed / 8, 0, 1) * command.yaw * dt;
  const heading = Math.atan2(-forward[0], -forward[2]) - steering;
  const distance = (speed + next) * dt / 2;
  const east = -Math.sin(heading), south = -Math.cos(heading);
  state.position[0] += east * distance;
  state.position[2] += south * distance;
  state.velocity[0] = east * next;
  state.velocity[2] = south * next;
  if (!insideRunway(state.position[0], state.position[2], airstrip, edgeMargin)) return true;

  const rotationLift = 0.5 * 1.225 * next ** 2 * config.wingArea *
    (config.zeroAngleLift + config.liftSlope * takeoffPitch) / config.mass;
  if (command.throttle >= 0.75 && rotationLift + thrust * Math.sin(takeoffPitch) >= GRAVITY * 1.07) {
    state.aero.onRunway = false;
    state.takeoffSurface = airstrip.surface;
    state.velocity[1] = 1.25;
    state.position[1] += state.velocity[1] * dt;
    orientationFromEuler(takeoffPitch, heading, 0, state.orientation);
    return false;
  }
  const damping = Math.exp(-5 * dt);
  orientationFromEuler(
    Math.asin(clamp(forward[1])) * damping, heading, bankAngle(state.orientation) * damping, state.orientation,
  );
  return false;
}
