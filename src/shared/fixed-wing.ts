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
/** Trim angle per g of along-path acceleration while the stick is centered. ADR 72. */
const phugoidDamping = 0.5;
const phugoidDampingLimit = radians(4);
type Aerodynamics = FixedWingDefinition['aerodynamics'];

const smoothstep = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

interface Trim {
  cruiseAngle: number;
  cruisePower: number;
  glideAngle: number;
  glideSpeed: number;
  /** The 1 g speed at the critical angle. */
  stallSpeed: number;
  /** The level-flight speed at full power. */
  maxLevelSpeed: number;
}

/** Level flight at one airspeed, written by `solveLevel` so that per-step use allocates nothing. */
const level = { angle: 0, power: 0 };
/** Solve the angle of attack and power for level 1 g flight, including the lift share of body-axis thrust. */
function solveLevel(config: Aerodynamics, speed: number, iterations = 4) {
  const weight = config.mass * GRAVITY;
  const pressureArea = dynamicPressure(speed) * config.wingArea;
  let angle = (weight / pressureArea - config.zeroAngleLift) / config.liftSlope;
  let drag = 0;
  for (let i = 0; i < iterations; i++) {
    const lift = config.zeroAngleLift + config.liftSlope * angle;
    drag = pressureArea * (config.parasiteDrag + config.inducedDrag * lift ** 2);
    angle = ((weight - drag * Math.tan(angle)) / pressureArea - config.zeroAngleLift) / config.liftSlope;
  }
  level.angle = angle;
  level.power = drag / (Math.cos(angle) * config.maxThrust);
  return level;
}

const trims = new WeakMap<Aerodynamics, Trim>();
export function trimFor(config: Aerodynamics): Trim {
  const cached = trims.get(config);
  if (cached) return cached;

  const weight = config.mass * GRAVITY;
  const glideLift = Math.sqrt(config.parasiteDrag / config.inducedDrag);
  const glideAngle = (glideLift - config.zeroAngleLift) / config.liftSlope;
  const glideDrag = config.parasiteDrag + config.inducedDrag * glideLift ** 2;
  const glideSpeed = Math.sqrt(2 * weight / (SEA_LEVEL_DENSITY * config.wingArea * Math.hypot(glideLift, glideDrag)));

  const { angle: cruiseAngle, power: cruisePower } = solveLevel(config, config.cruiseSpeed, 8);
  const maximumLift = config.zeroAngleLift + config.liftSlope * config.criticalAngle;
  const stallSpeed = Math.sqrt(2 * weight / (SEA_LEVEL_DENSITY * config.wingArea * maximumLift));
  // Above the minimum-power speed, level power rises with airspeed.
  let slow = glideSpeed, fast = 10 * config.cruiseSpeed;
  for (let i = 0; i < 48; i++) {
    const middle = (slow + fast) / 2;
    if (solveLevel(config, middle, 8).power < 1) slow = middle;
    else fast = middle;
  }
  const trim = { cruiseAngle, cruisePower, glideAngle, glideSpeed, stallSpeed, maxLevelSpeed: slow };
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
    power: trim.cruisePower, throttle: trim.cruisePower, trimSpeed: config.cruiseSpeed, assist: true,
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
  speed: number, alpha: number, beta: number, betaRate: number, separation: number, bank: number, upHeight: number,
  alongAcceleration: number, dt: number,
) {
  const config = definition.aerodynamics;
  const trim = trimFor(config);
  const [pitchRate, yawRate, rollRate] = state.angularVelocity;
  const pressureArea = dynamicPressure(speed) * config.wingArea;
  // The trim holds the level angle of attack for the trim speed. As propwash falls away below the power that
  // holds that speed, the neutral pitching moment approaches the idle curve: the nose trims slightly lower, and
  // toward the glide angle as the airspeed falls below the trim speed.
  const { angle: levelAngle, power: trimPower } = solveLevel(config, state.trimSpeed);
  const powerFraction = clamp(state.power / trimPower, 0, 1);
  const slowAirflow = clamp((state.trimSpeed - speed) / Math.max(state.trimSpeed - trim.glideSpeed, 1), 0, 1.08) ** 1.05;
  const cruiseTrim = levelAngle + (1 - powerFraction) *
    ((trim.glideAngle - levelAngle) * slowAirflow - radians(0.6) * (1 - slowAirflow));
  let trimAngle = cruiseTrim;
  let pitchSurface = command.pitch * (state.assist ? 0.86 : 1);
  let pitchRateLimit = 0;
  let damping = 1;
  if (state.takeoff) {
    const height = state.position[1] - state.takeoff.surface;
    const release = departureRelease(state, config, speed);
    damping = release;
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
  // With the stick centered and the airplane upright, raise the nose while it speeds up along its path and lower
  // it while it slows. This damps the phugoid, which constant thrust leaves undamped at high power, so the
  // damper fades in with power and leaves the idle response alone.
  const handsOff = 1 - smoothstep(Math.abs(command.pitch) / 0.05);
  const upright = smoothstep((upHeight - 0.4) / 0.2);
  const highPower = smoothstep((state.power - 0.3) / 0.4);
  trimAngle += damping * handsOff * upright * highPower *
    clamp(phugoidDamping * alongAcceleration / GRAVITY, -phugoidDampingLimit, phugoidDampingLimit);
  const authority = 1 - 0.64 * separation;
  // The ailerons soften between the stall warning and the critical angle.
  const rollAuthority = authority *
    (1 - 0.4 * smoothstep((Math.abs(alpha) - 0.84 * config.criticalAngle) / (0.16 * config.criticalAngle)));
  const rateLength = 1 / (2 * Math.max(speed, 1));
  const [pitchInertia, yawInertia, rollInertia] = config.inertia;
  const pitchScale = pressureArea * config.chord / pitchInertia;
  const yawScale = pressureArea * config.span / yawInertia;
  const rollScale = pressureArea * config.span / rollInertia;

  // The steady full-aileron roll rate grows with airspeed up to maxRollRate at cruise speed and holds above it.
  const rollDampingCoefficient = 0.40;
  const aileron = config.maxRollRate * rollDampingCoefficient * config.span / (2 * Math.max(speed, config.cruiseSpeed));
  let rollSurface = -command.roll;
  if (state.assist) {
    // Hold bank while upright and not steep. Otherwise the stick commands roll rate, because bank is
    // ill-defined near vertical and inverted.
    const hold = smoothstep((upHeight - 0.25) / 0.3);
    const assistRate = Math.min(config.maxRollRate, radians(90));
    const toBank = clamp(3 * (-command.roll * definition.bankLimit - bank), -assistRate, assistRate);
    const wanted = hold * toBank + (1 - hold) * (-command.roll * assistRate);
    // Invert the roll model so that bank capture takes the same time at every airspeed.
    const rollAcceleration = rollScale * aileron * rollAuthority;
    const rollDamping = rollScale * rollDampingCoefficient * config.span * rateLength;
    rollSurface = clamp((8 * (wanted - rollRate) + rollDamping * rollRate) / Math.max(rollAcceleration, 1e-6));
  }
  // The automatic rudder nulls sideslip in both modes and yields as the pilot adds rudder.
  const autoRudder = (1 - Math.min(1, Math.abs(command.yaw))) *
    clamp(-(36 * beta + 9.6 * betaRate) / Math.max(yawScale, 1), -0.08, 0.08);
  // Stability moments oppose both excess angle of attack and sideways drift. Sideslip from the right raises
  // the right wing.
  const pitchMoment = 0.39 * pitchSurface * authority -
    1.18 * clamp(alpha - trimAngle, -0.65, 0.65);
  const yawMoment = -0.035 * command.yaw * authority - 0.10 * beta + autoRudder;
  const rollMoment = aileron * rollSurface * rollAuthority + 0.06 * beta;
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
    (1 + dt * rollScale * rollDampingCoefficient * config.span * rateLength);

  integrateOrientation(state.orientation, state.angularVelocity, dt);
}

/**
 * Move the trim speed toward the airspeed while the pilot holds the stick toward it near 1 g and upright.
 * At idle it drifts down to best-glide speed. It reads the previous step's load factor.
 */
function followTrim(state: FixedWingState, command: FlightCommand, config: Aerodynamics, speed: number,
  upHeight: number, dt: number) {
  const trim = trimFor(config);
  const agree = (command.pitch < 0 && speed > state.trimSpeed) || (command.pitch > 0 && speed < state.trimSpeed);
  if (agree) {
    const gate = smoothstep(Math.abs(command.pitch) / 0.04) *
      (1 - smoothstep((Math.abs(state.aero.loadFactor - 1) - 0.3) / 0.3)) * smoothstep((upHeight - 0.4) / 0.2);
    state.trimSpeed += (speed - state.trimSpeed) * (1 - Math.exp(-dt / 2.5)) * gate;
  }
  if (state.trimSpeed > trim.glideSpeed) {
    const idle = 1 - smoothstep(state.power / 0.15);
    state.trimSpeed += (trim.glideSpeed - state.trimSpeed) * (1 - Math.exp(-dt / 8)) * idle;
  }
  state.trimSpeed = clamp(state.trimSpeed, 1.3 * trim.stallSpeed, trim.maxLevelSpeed);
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

  let alongAcceleration = 0;
  for (let axis = 0; axis < 3; axis++) {
    const force = thrust * forward[axis] + liftMagnitude * liftDirection[axis] -
      dragMagnitude * airDirection[axis] + sideMagnitude * sideDirection[axis];
    const acceleration = force / config.mass - (axis === 1 ? GRAVITY : 0);
    alongAcceleration += acceleration * airDirection[axis];
    state.position[axis] += (state.velocity[axis] + acceleration * dt / 2) * dt;
    state.velocity[axis] += acceleration * dt;
  }

  const betaRate = clamp((beta - state.aero.sideslip) / dt, -2, 2);
  if (!state.takeoff) followTrim(state, command, config, speed, up[1], dt);

  state.aero.angleOfAttack = alpha;
  state.aero.sideslip = beta;
  state.aero.loadFactor = (liftMagnitude * dot(liftDirection, up) + sideMagnitude * dot(sideDirection, up)) /
    (config.mass * GRAVITY);
  const stallFraction = Math.abs(alpha) / config.criticalAngle;
  state.aero.stall = stallFraction >= 1 ? 'stalled' : stallFraction >= 0.84 ? 'approaching' : 'normal';

  applyMoments(state, command, definition, speed, alpha, beta, betaRate, separation, Math.atan2(right[1], up[1]), up[1],
    alongAcceleration, dt);
  if (state.takeoff) state.takeoff.elapsed += dt;
  return checkRunwayContact(state, definition, runway, terrainContact);
}
