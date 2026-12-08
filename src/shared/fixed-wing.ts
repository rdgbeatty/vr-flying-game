import type { FixedWingDefinition, Spawn } from './aircraft.ts';
import {
  GRAVITY, clamp, cross, dot, integrateOrientation, orientationFromEuler, radians, rotateVector,
  type Vec3,
} from './flight-math.ts';
import type { FixedWingState, FlightCommand } from './flight-state.ts';
import { airstrip, checkRunwayContact, liftoffSpeed, rollAlongRunway, takeoffPitch, type Runway } from './runway.ts';

const SEA_LEVEL_DENSITY = 1.225;
const dynamicPressure = (speed: number) => 0.5 * SEA_LEVEL_DENSITY * speed ** 2;
const takeoffPitchRateLimit = radians(5.5);
const departureClimbAngle = radians(12);
type Aerodynamics = FixedWingDefinition['aerodynamics'];

interface Trim {
  cruiseAngle: number;
  cruisePower: number;
  glideAngle: number;
  glideSpeed: number;
}

const trims = new WeakMap<Aerodynamics, Trim>();
export function trimFor(config: Aerodynamics): Trim {
  const cached = trims.get(config);
  if (cached) return cached;

  const weight = config.mass * GRAVITY;
  const pressureArea = dynamicPressure(config.cruiseSpeed) * config.wingArea;
  const glideLift = Math.sqrt(config.parasiteDrag / config.inducedDrag);
  const glideAngle = (glideLift - config.zeroAngleLift) / config.liftSlope;
  const glideDrag = config.parasiteDrag + config.inducedDrag * glideLift ** 2;
  const glideSpeed = Math.sqrt(2 * weight / (SEA_LEVEL_DENSITY * config.wingArea * Math.hypot(glideLift, glideDrag)));

  // Solve level cruise including the upward component of body-axis thrust.
  let cruiseAngle = (weight / pressureArea - config.zeroAngleLift) / config.liftSlope;
  let drag = 0;
  for (let i = 0; i < 8; i++) {
    const lift = config.zeroAngleLift + config.liftSlope * cruiseAngle;
    drag = pressureArea * (config.parasiteDrag + config.inducedDrag * lift ** 2);
    cruiseAngle = ((weight - drag * Math.tan(cruiseAngle)) / pressureArea - config.zeroAngleLift) / config.liftSlope;
  }
  const trim = { cruiseAngle, cruisePower: drag / (Math.cos(cruiseAngle) * config.maxThrust), glideAngle, glideSpeed };
  trims.set(config, trim);
  return trim;
}

export function spawnFixedWing(spawn: Spawn, definition: FixedWingDefinition): FixedWingState {
  const config = definition.aerodynamics;
  const trim = trimFor(config);
  return {
    model: 'fixed-wing', position: [...spawn.position],
    velocity: [-Math.sin(spawn.heading) * config.cruiseSpeed, 0, -Math.cos(spawn.heading) * config.cruiseSpeed],
    orientation: orientationFromEuler(trim.cruiseAngle, spawn.heading, 0), angularVelocity: [0, 0, 0],
    power: trim.cruisePower, throttle: trim.cruisePower, assist: true,
    aero: { angleOfAttack: trim.cruiseAngle, sideslip: 0, loadFactor: 1, stall: 'normal', onRunway: false },
  };
}

function coefficients(config: Aerodynamics, alpha: number, beta: number) {
  const t = clamp((Math.abs(alpha) - config.criticalAngle) / radians(19), 0, 1);
  const separation = t * t * (3 - 2 * t);
  const attachedLift = config.zeroAngleLift + config.liftSlope * clamp(alpha, -config.criticalAngle, config.criticalAngle);
  const lift = attachedLift * (1 - separation) + 0.85 * Math.sin(2 * alpha) * separation;
  const separatedDrag = separation * (0.18 + 0.75 * Math.sin(alpha) ** 2);
  const drag = config.parasiteDrag + config.inducedDrag * lift ** 2 + separatedDrag + 0.34 * beta ** 2;
  return { lift, drag, separation };
}

/** The departure ends with height above the field, or once a low departure reaches cruise speed. */
function departureRelease(state: FixedWingState, config: Aerodynamics, speed: number) {
  const height = state.position[1] - (state.takeoff?.surface ?? state.position[1]);
  return Math.max(clamp((height - 30) / 70, 0, 1), clamp((speed - config.cruiseSpeed) / 6, 0, 1));
}

function applyMoments(
  state: FixedWingState, command: FlightCommand, definition: FixedWingDefinition,
  speed: number, alpha: number, beta: number, separation: number, bank: number, dt: number,
) {
  const config = definition.aerodynamics;
  const trim = trimFor(config);
  const [pitchRate, yawRate, rollRate] = state.angularVelocity;
  const pressureArea = dynamicPressure(speed) * config.wingArea;
  // As propwash falls away, the neutral pitching moment approaches the idle
  // curve. The low-power contribution increases as dynamic pressure falls.
  const powerFraction = clamp(state.power / trim.cruisePower, 0, 1);
  const slowAirflow = clamp((config.cruiseSpeed - speed) / (config.cruiseSpeed - trim.glideSpeed), 0, 1.08) ** 1.05;
  const cruiseTrim = trim.cruiseAngle + (1 - powerFraction) *
    ((trim.glideAngle - trim.cruiseAngle) * slowAirflow - radians(0.6) * (1 - slowAirflow));
  let trimAngle = cruiseTrim;
  let pitchSurface = command.pitch * (state.assist ? 0.86 : 1);
  let pitchRateLimit = 0;
  if (state.takeoff) {
    const height = state.position[1] - state.takeoff.surface;
    const release = departureRelease(state, config, speed);
    pitchRateLimit = Math.min(clamp((50 - height) / 20, 0, 1), 1 - release);
    // A sustained pull supports the climb without asking for a second rotation just above the pavement.
    pitchSurface -= Math.max(0, pitchSurface) * (state.assist ? 0.88 : 0.45) * (1 - release);
    if (state.assist) {
      // Steer the flight path toward a climb that flattens as speed falls toward lift-off speed.
      const climbBlend = clamp(state.takeoff.elapsed / 1.5, 0, 1);
      const minimumSpeed = liftoffSpeed(config);
      const path = Math.asin(clamp(state.velocity[1] / Math.max(speed, 1)));
      const targetPath = departureClimbAngle * clamp((speed - 0.95 * minimumSpeed) / (0.25 * minimumSpeed), 0, 1);
      const climbLoad = Math.cos(path) + clamp(0.9 * (targetPath - path), -0.1, 0.12);
      const climbLift = climbLoad * config.mass * GRAVITY - config.maxThrust * state.power * Math.sin(alpha);
      const climbTrim = clamp((climbLift / Math.max(pressureArea, 1) - config.zeroAngleLift) / config.liftSlope,
        cruiseTrim, takeoffPitch);
      const departureTrim = state.takeoff.rotationPitch + (climbTrim - state.takeoff.rotationPitch) * climbBlend;
      trimAngle = departureTrim + (cruiseTrim - departureTrim) * release;
    }
  }
  const authority = 1 - 0.64 * separation;
  const rateLength = 1 / (2 * Math.max(speed, 1));

  const rollSurface = state.assist
    ? clamp(2.6 * (-command.roll * definition.bankLimit - bank) - 0.24 * rollRate)
    : -command.roll;
  const coordinatedRate = GRAVITY * Math.tan(clamp(bank, -definition.bankLimit, definition.bankLimit)) / Math.max(speed, 12);
  const coordination = state.assist ? 0.04 * (coordinatedRate - yawRate) : 0;
  // Stability moments oppose both excess angle of attack and sideways drift.
  const pitchMoment = 0.39 * pitchSurface * authority -
    1.18 * clamp(alpha - trimAngle, -0.65, 0.65);
  const yawMoment = -0.035 * command.yaw * authority - 0.10 * beta + coordination;
  const rollMoment = 0.095 * rollSurface * authority - 0.018 * beta;
  const [pitchInertia, yawInertia, rollInertia] = config.inertia;
  const pitchScale = pressureArea * config.chord / pitchInertia;
  const yawScale = pressureArea * config.span / yawInertia;
  const rollScale = pressureArea * config.span / rollInertia;
  const pitchCoupling = (rollInertia - yawInertia) * yawRate * rollRate / pitchInertia;
  const yawCoupling = (pitchInertia - rollInertia) * rollRate * pitchRate / yawInertia;
  const rollCoupling = (yawInertia - pitchInertia) * pitchRate * yawRate / rollInertia;

  // Integrate the linear rate damping implicitly as pressure builds in a dive.
  const nextPitchRate = (pitchRate + dt * (pitchScale * pitchMoment - pitchCoupling)) /
    (1 + dt * pitchScale * 14 * config.chord * rateLength);
  const limitedPitchRate = clamp(nextPitchRate, -takeoffPitchRateLimit, takeoffPitchRateLimit);
  state.angularVelocity[0] = nextPitchRate + (limitedPitchRate - nextPitchRate) * pitchRateLimit;
  state.angularVelocity[1] = (yawRate + dt * (yawScale * yawMoment - yawCoupling)) /
    (1 + dt * yawScale * 0.28 * config.span * rateLength);
  state.angularVelocity[2] = (rollRate + dt * (rollScale * rollMoment - rollCoupling)) /
    (1 + dt * rollScale * 0.40 * config.span * rateLength);

  integrateOrientation(state.orientation, state.angularVelocity, dt);
}

/** Advance the fixed-wing model and return true when ground contact requires a reset. */
export function fixedWing(state: FixedWingState, command: FlightCommand, definition: FixedWingDefinition, dt: number,
  runway: Runway = airstrip, terrainContact = false): boolean {
  state.throttle = command.throttle;
  state.power += (command.throttle - state.power) * (1 - Math.exp(-2.3 * dt));
  if (state.aero.onRunway) return rollAlongRunway(state, command, definition, dt, runway);

  const config = definition.aerodynamics;
  const forward = rotateVector(state.orientation, 0, 0, -1);
  const right = rotateVector(state.orientation, 1, 0, 0);
  const up = rotateVector(state.orientation, 0, 1, 0);
  const speed = Math.hypot(...state.velocity);
  if (state.takeoff && (command.throttle < 0.75 || departureRelease(state, config, speed) >= 1)) {
    state.takeoff = undefined;
  }
  const airDirection: Vec3 = speed > 1e-6
    ? [state.velocity[0] / speed, state.velocity[1] / speed, state.velocity[2] / speed]
    : forward;
  const alpha = Math.atan2(-dot(airDirection, up), dot(airDirection, forward));
  const beta = Math.asin(clamp(dot(airDirection, right)));
  const { lift, drag, separation } = coefficients(config, alpha, beta);
  const pressureArea = dynamicPressure(speed) * config.wingArea;

  // Lift is perpendicular to the span and flight path. This also lets bank
  // produce a turn through the tilted lift vector.
  const liftDirection = cross(right, airDirection);
  const liftMagnitude = pressureArea * lift;
  const spanProjection = Math.hypot(...liftDirection);
  if (spanProjection > 1e-6) {
    for (let axis = 0; axis < 3; axis++) liftDirection[axis] /= spanProjection;
  }
  const sideDirection = cross(airDirection, liftDirection);
  const dragMagnitude = pressureArea * drag;
  const sideMagnitude = -pressureArea * 0.65 * beta;
  const thrust = config.maxThrust * state.power;

  for (let axis = 0; axis < 3; axis++) {
    const force = thrust * forward[axis] + liftMagnitude * liftDirection[axis] -
      dragMagnitude * airDirection[axis] + sideMagnitude * sideDirection[axis];
    const acceleration = force / config.mass - (axis === 1 ? GRAVITY : 0);
    state.position[axis] += (state.velocity[axis] + acceleration * dt / 2) * dt;
    state.velocity[axis] += acceleration * dt;
  }

  state.aero.angleOfAttack = alpha;
  state.aero.sideslip = beta;
  state.aero.loadFactor = (liftMagnitude * dot(liftDirection, up) + sideMagnitude * dot(sideDirection, up)) /
    (config.mass * GRAVITY);
  const stallFraction = Math.abs(alpha) / config.criticalAngle;
  state.aero.stall = stallFraction >= 1 ? 'stalled' : stallFraction >= 0.84 ? 'approaching' : 'normal';

  applyMoments(state, command, definition, speed, alpha, beta, separation, Math.atan2(right[1], up[1]), dt);
  if (state.takeoff) state.takeoff.elapsed += dt;
  return checkRunwayContact(state, definition, runway, terrainContact);
}
