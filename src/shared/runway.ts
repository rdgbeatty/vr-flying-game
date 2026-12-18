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
  state.runwayRollTime = 0;
  state.takeoff = undefined;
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
/** The speed at which the wing supports the aircraft at the full rotation pitch. */
export const liftoffSpeed = (config: FixedWingDefinition['aerodynamics']) => Math.sqrt(GRAVITY /
  (0.5 * 1.225 * config.wingArea / config.mass * (config.zeroAngleLift + config.liftSlope * takeoffPitch)));
const taxiSpeed = 8;
const maxRotationRate = radians(5);
const automaticRotationRate = radians(4);
const brakeRampSeconds = 1.5;

function limitGroundTravel(x: number, z: number, east: number, south: number, runway: Runway): number {
  const eastLimit = runway.x + Math.sign(east) * runway.width / 2;
  const southLimit = runway.z + Math.sign(south) * runway.length / 2;
  return Math.max(0, Math.min(
    Math.abs(east) < 1e-9 ? Infinity : (eastLimit - x) / east,
    Math.abs(south) < 1e-9 ? Infinity : (southLimit - z) / south,
  ));
}

export function rollAlongRunway(state: FixedWingState, command: FlightCommand, definition: FixedWingDefinition,
  dt: number, airstrip: Runway): boolean {
  const [vx, , vz] = state.velocity;
  const speed = Math.hypot(vx, vz);
  const config = definition.aerodynamics;
  const braking = command.throttle <= 0.35;
  const thrust = braking ? 0 : state.power * config.maxThrust / config.mass;
  const rollTime = state.runwayRollTime ?? 0;
  const brakeFraction = clamp((rollTime + dt / 2) / brakeRampSeconds, 0, 1);
  const drag = (0.022 + (braking ? (0.5 - 0.022) * brakeFraction : 0)) * GRAVITY + 0.0013 * speed ** 2;
  const next = Math.max(0, speed + (thrust - drag) * dt);
  state.runwayRollTime = Math.min(rollTime + dt, brakeRampSeconds);
  const forward = rotateVector(state.orientation, 0, 0, -1, runwayForward);
  // At taxi speed the rudder steers the wheels, including a turnaround from rest.
  const steering = clamp(1 - speed / taxiSpeed, 0, 1) * command.yaw * dt;
  const heading = Math.atan2(-forward[0], -forward[2]) - steering;
  const distance = (speed + next) * dt / 2;
  const east = -Math.sin(heading), south = -Math.cos(heading);
  const edgeDistance = limitGroundTravel(state.position[0], state.position[2], east, south, airstrip);
  const overrun = distance > edgeDistance;
  const travel = Math.min(distance, edgeDistance);
  const halfWidth = airstrip.width / 2, halfLength = airstrip.length / 2;
  state.position[0] = airstrip.x + clamp(state.position[0] - airstrip.x + east * travel, -halfWidth, halfWidth);
  state.position[2] = airstrip.z + clamp(state.position[2] - airstrip.z + south * travel, -halfLength, halfLength);
  if (overrun) {
    const edgeSpeed = Math.sqrt(speed ** 2 + (next ** 2 - speed ** 2) * edgeDistance / distance);
    if (edgeSpeed >= taxiSpeed) return true;
  }
  state.velocity[0] = overrun ? 0 : east * next;
  state.velocity[2] = overrun ? 0 : south * next;

  const liftPerSpeedSquared = 0.5 * 1.225 * config.wingArea / config.mass;
  // Begin rotation below the speed at which the wing can support the aircraft at 14°.
  const rotationSpeed = 0.85 * liftoffSpeed(config);
  const previousPitch = Math.asin(clamp(forward[1]));
  const damping = Math.exp(-5 * dt);
  let pitch = previousPitch * damping;
  if (!overrun && command.throttle >= 0.75 && next >= rotationSpeed) {
    const rotationRate = state.assist && command.pitch >= 0
      ? automaticRotationRate + (maxRotationRate - automaticRotationRate) * command.pitch
      : maxRotationRate * command.pitch;
    pitch = clamp(previousPitch + rotationRate * dt, Math.min(previousPitch, 0), takeoffPitch);
  }
  const bank = bankAngle(state.orientation) * damping;
  orientationFromEuler(pitch, heading, bank, state.orientation);
  state.angularVelocity[0] = (pitch - previousPitch) / dt;

  // At release, the airborne integrator starts from this gear-height pose and rolling velocity.
  const lift = liftPerSpeedSquared * next ** 2 * (config.zeroAngleLift + config.liftSlope * pitch) * Math.cos(bank);
  if (!overrun && command.throttle >= 0.75 && lift > GRAVITY) {
    state.aero.onRunway = false;
    state.runwayRollTime = undefined;
    state.takeoff = { surface: airstrip.surface, elapsed: 0, rotationPitch: pitch };
    state.trimSpeed = config.cruiseSpeed;
  }
  return false;
}
