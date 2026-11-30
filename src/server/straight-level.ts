import type { AircraftDefinition } from '../shared/aircraft.ts';
import { trimFor } from '../shared/fixed-wing.ts';
import { clamp, rotateVector, type Orientation } from '../shared/flight-math.ts';
import type { FlightCommand, FlightState } from '../shared/flight-state.ts';

export function headingOf(orientation: Orientation) {
  const [x, , z] = rotateVector(orientation, 0, 0, -1);
  return Math.atan2(-x, -z);
}

export interface StraightLevel {
  heading: number;
  altitude: number;
  forwardSpeed: number;
}

export function captureStraightLevel(state: FlightState): StraightLevel {
  const heading = headingOf(state.orientation);
  const [vx, , vz] = state.velocity;
  const forwardSpeed = -Math.sin(heading) * vx - Math.cos(heading) * vz;
  return { heading, altitude: state.position[1], forwardSpeed: Math.abs(forwardSpeed) < 0.75 ? 0 : forwardSpeed };
}

export function straightLevelCommand(hold: StraightLevel, state: FlightState, config: AircraftDefinition, bankAuthority = 0.55): FlightCommand {
  const error = hold.heading - headingOf(state.orientation);
  const headingError = Math.atan2(Math.sin(error), Math.cos(error));
  const altitudeError = hold.altitude - state.position[1];

  if (state.model === 'rotary-wing' && config.model === 'rotary-wing') {
    const forward = clamp(hold.forwardSpeed / config.speed.max, -0.8, 0.8);
    const lift = clamp(altitudeError * 0.35 - state.velocity[1] * 0.26, -4, 4);
    return {
      pitch: clamp(-forward / 0.78, -0.9, 0.9), roll: 0,
      yaw: clamp(-headingError * 1.9, -0.45, 0.45),
      throttle: clamp(config.defaultThrottle + lift / (2 * config.speed.vertical), 0, 1),
    };
  }

  if (state.model === 'fixed-wing' && config.model === 'fixed-wing') {
    const trim = trimFor(config.aerodynamics);
    const speed = Math.hypot(...state.velocity);
    const speedError = config.aerodynamics.cruiseSpeed - speed;
    const climb = clamp(altitudeError * 0.22, -4, 4);
    const [x, y, z, w] = state.orientation;
    const pitch = Math.asin(clamp(2 * (w * x - y * z)));
    const pitchGoal = trim.cruiseAngle + Math.atan2(climb, Math.max(15, speed)) -
      clamp(speedError / config.aerodynamics.cruiseSpeed, 0, 0.14) * 0.55;
    return {
      pitch: clamp((pitchGoal - pitch) * 2.6 + (climb - state.velocity[1]) * 0.028 -
        state.angularVelocity[0] * 0.20, -0.52, 0.52),
      roll: clamp(-headingError * 1.8, -bankAuthority, bankAuthority), yaw: 0,
      throttle: clamp(trim.cruisePower + speedError * 0.073, 0, 1),
    };
  }
  throw new Error('Flight state and airframe model do not match.');
}
