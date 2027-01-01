import type { RotaryWingDefinition } from './aircraft.ts';
import { clamp, orientationFromEuler, radians, type Vec3 } from './flight-math.ts';
import type { FlightCommand, RotaryWingState } from './flight-state.ts';
import type { Terrain } from './terrain/index.ts';

const approach = (value: number, target: number, rate: number, dt: number) =>
  value + (target - value) * (1 - Math.exp(-rate * dt));
const softCyclic = (value: number) => value * (0.62 + 0.38 * value * value);
/** How far the stick moves, out of 1, before it ends a hover. The stick itself has no dead zone (ADR 100). */
const holdBreak = 0.19;
const landingAngle = radians(10);
const landingNormal = Math.cos(landingAngle);
const normal: Vec3 = [0, 0, 0];
export const skidHeight = 1.22;

/** Settle onto the ground after the skid sweep. Return true if the contact is too hard. */
export function landRotaryWing(state: RotaryWingState, terrain: Terrain, x: number, height: number, z: number) {
  if (terrain.normalAt(x, z, normal)[1] < landingNormal || state.velocity[1] < -2.5 ||
    Math.hypot(state.velocity[0], state.velocity[2]) > 3 ||
    Math.abs(state.bank) > landingAngle || Math.abs(state.pitch) > landingAngle) return true;

  state.position[0] = x;
  state.position[1] = height + skidHeight;
  state.position[2] = z;
  state.velocity[0] = state.velocity[1] = state.velocity[2] = 0;
  state.pitch = state.bank = state.yawRate = 0;
  state.hold = undefined;
  state.landed = true;
  orientationFromEuler(0, state.heading, 0, state.orientation);
  return false;
}

export function cycleRotaryHold(state: RotaryWingState) {
  if (state.landed) return;
  if (!state.hold) {
    state.hold = { altitude: state.position[1], collective: state.throttle, anchor: [...state.position] };
  } else if (state.hold.anchor) {
    state.hold.anchor = undefined;
  } else {
    state.hold = undefined;
  }
}

export function rotaryWing(state: RotaryWingState, command: FlightCommand, config: RotaryWingDefinition, dt: number) {
  state.throttle = command.throttle;
  if (state.landed) {
    if (command.throttle <= config.defaultThrottle + 0.02) return;
    state.landed = false;
  }
  if (state.hold && Math.abs(command.throttle - state.hold.collective) > 0.055) state.hold = undefined;
  if (state.hold && Math.hypot(command.pitch, command.roll) > holdBreak) state.hold.anchor = undefined;

  state.yawRate = approach(state.yawRate, -command.yaw * config.turnRate, 4.5, dt);
  const heading = state.heading + state.yawRate * dt;
  state.heading = Math.atan2(Math.sin(heading), Math.cos(heading));
  const cos = Math.cos(state.heading);
  const sin = Math.sin(state.heading);

  const anchor = state.hold?.anchor;
  const assisted = state.assist || Boolean(anchor);
  const pitchLimit = config.pitchLimit * (assisted ? 1 : 1.45);
  const bankLimit = config.bankLimit * (assisted ? 1 : 1.45);
  const speed = config.speed.max;
  let goalX = 0;
  let goalZ = 0;

  if (anchor) {
    const [x, , z] = state.position;
    goalX = (anchor[0] - x) * 0.95;
    goalZ = (anchor[2] - z) * 0.95;
    const limit = Math.max(1, Math.hypot(goalX, goalZ) / 7);
    goalX /= limit;
    goalZ /= limit;
    state.pitch = approach(state.pitch, (sin * goalX + cos * goalZ) / speed * pitchLimit, config.response, dt);
    state.bank = approach(state.bank, -(cos * goalX - sin * goalZ) / speed * bankLimit, config.response, dt);
  } else {
    if (assisted) {
      state.pitch = approach(state.pitch, softCyclic(command.pitch) * pitchLimit, config.response, dt);
      state.bank = approach(state.bank, -softCyclic(command.roll) * bankLimit, config.response, dt);
    } else {
      state.pitch = clamp(state.pitch + command.pitch * 0.44 * dt, -pitchLimit, pitchLimit);
      state.bank = clamp(state.bank - command.roll * 0.62 * dt, -bankLimit, bankLimit);
    }
    const forward = -state.pitch / pitchLimit;
    const right = -state.bank / bankLimit;
    const scale = speed / Math.max(1, Math.hypot(forward, right));
    goalX = (cos * right - sin * forward) * scale;
    goalZ = (-sin * right - cos * forward) * scale;
  }

  const goalY = state.hold ? clamp((state.hold.altitude - state.position[1]) * 1.10, -7, 7) :
    (command.throttle - config.defaultThrottle) * 2 * config.speed.vertical;
  state.velocity[0] = approach(state.velocity[0], goalX, 2.6, dt);
  state.velocity[1] = approach(state.velocity[1], goalY, 3.1, dt);
  state.velocity[2] = approach(state.velocity[2], goalZ, 2.6, dt);
  for (let axis = 0; axis < 3; axis++) state.position[axis] += state.velocity[axis] * dt;
  orientationFromEuler(state.pitch, state.heading, state.bank, state.orientation);
}
