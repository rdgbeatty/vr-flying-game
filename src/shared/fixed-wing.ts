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
/** Trim angle per g of unwanted along-path acceleration while the stick is centered. ADRs 72 and 73. */
const phugoidDamping = 0.5;
const phugoidDampingLimit = radians(4);
/** Power above the least that holds level flight, over which the damper's level-flight reference fades in. */
const poweredBand = 0.05;
/** Speed above best glide, in metres per second, over which the level-flight reference returns at idle. */
const glideBand = 5;
/** The throttle-led trim's time constant near its goal, in seconds. */
const throttleLeadTime = 2;
/** Stick travel over which the Direct damper and throttle-led trim yield together. */
const directStickBand = 0.15;
/** A held path this close to level eases onto it, so a small correction does not leave a slow climb or descent. */
const levelBand = radians(1);
const levelTime = 2;
/** Steeper than this, the hold gives way to the stick and trim alone. */
const pathHoldSteep = radians(45);
/** How fast the hold may bend the path when it is not settling onto the nose attitude the stick left. */
const pathHoldRate = radians(12);
/** Extra pitch damping, as a multiple of the airframe's own, that stops the nose when the stick is centered. */
const arrestDamping = 3;
/** Nose movement slower than this counts as stopped. */
const arrestedRate = radians(0.5);
/**
 * Stick travel, out of 1, within which the nose stops the way it does on release, but for the slow turn the stick still asks
 * for. A hand seldom brings the stick back to exactly the middle, and its dead zone is gone (ADR 100).
 */
const fineStick = 0.06;
const pathHoldIntegral = 0.5;
const pathHoldTrimLimit = radians(3);
/** Pitching moment coefficients of full elevator, and per radian of angle of attack away from the trim. */
const elevatorMoment = 0.39;
const pitchStability = 1.18;
const pitchDampingMoment = 14;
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
  /** Level-flight power at evenly spaced speeds from best glide to `maxLevelSpeed`, rising with speed. */
  levelPowers: Float64Array;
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

const levelSamples = 33;
/** The level-flight speed that a power setting holds, from best glide up to full power's top speed. */
function levelSpeedFor(trim: Trim, power: number) {
  const powers = trim.levelPowers;
  if (power <= powers[0]) return trim.glideSpeed;
  const last = powers.length - 1;
  if (power >= powers[last]) return trim.maxLevelSpeed;
  let i = 1;
  while (powers[i] < power) i++;
  const t = (power - powers[i - 1]) / (powers[i] - powers[i - 1]);
  return trim.glideSpeed + (trim.maxLevelSpeed - trim.glideSpeed) * (i - 1 + t) / last;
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
  const levelPowers = new Float64Array(levelSamples);
  for (let i = 0; i < levelSamples; i++) {
    levelPowers[i] = solveLevel(config, glideSpeed + (slow - glideSpeed) * i / (levelSamples - 1), 8).power;
  }
  const trim = { cruiseAngle, cruisePower, glideAngle, glideSpeed, stallSpeed, maxLevelSpeed: slow, levelPowers };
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
    power: trim.cruisePower, throttle: trim.cruisePower, trimSpeed: config.cruiseSpeed, assist: false,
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

/** What `holdPath` asks for, written in place so that per-step use allocates nothing. */
const path = { trim: 0, arrest: 0, fineRate: 0 };

/**
 * Hold the nose where the stick leaves it, and let the flight path rise or fall to meet it (ADR 95).
 *
 * In a pull the nose is above the path by more than steady flight needs. `pathHold` is the path on which the present
 * nose attitude would be steady, so asking for the angle of attack between the nose and the path keeps the nose still
 * while the path catches up. After that the hold keeps the path, and the nose follows the slow change of angle of
 * attack with speed. A climb that is losing speed keeps its nose attitude and lets the path sag.
 */
function holdPath(state: FixedWingState, config: Aerodynamics, trim: Trim, speed: number, alpha: number,
  bank: number, nose: number, noseRate: number, upHeight: number, pressureArea: number, pitch: number, stickAngle: number,
  alongAcceleration: number, trimLimit: number, dt: number) {
  const flightPath = Math.asin(clamp(state.velocity[1] / Math.max(speed, 1)));
  const weight = smoothstep((upHeight - 0.4) / 0.2) * (1 - smoothstep((Math.abs(flightPath) - pathHoldSteep) / radians(15)));
  const cosBank = Math.max(Math.cos(bank), 0.5);
  // The angle of attack that keeps the present path through the bank, less thrust's share of the lift.
  const lift = config.mass * GRAVITY * Math.cos(flightPath) / cosBank - config.maxThrust * state.power * Math.sin(alpha);
  const steady = (lift / Math.max(pressureArea, 1) - config.zeroAngleLift) / config.liftSlope;
  const liftRate = Math.max(pressureArea, 1) * config.liftSlope / (config.mass * Math.max(speed, 1));
  path.arrest = path.fineRate = 0;
  if (weight < 0.5) {
    state.pathHold = state.pathHoldTrim = state.noseHold = undefined;
    path.trim = clamp(steady, -0.5 * config.criticalAngle, trimLimit);
    return weight;
  }

  if (state.pathHold === undefined) {
    const start = clamp(flightPath, -pathHoldSteep, pathHoldSteep);
    state.pathHold = pitch >= 0 && speed < trim.glideSpeed ? Math.max(0, start) : start;
  }
  const hold = state.noseHold ??= { nose, reach: 0, turning: 0 };
  // A stick near the middle turns the nose slowly from where it is held, at the rate its elevator would.
  const fine = Math.abs(pitch) < fineStick, damping = pitchDampingMoment * config.chord / (2 * Math.max(speed, 1) * pitchStability);
  const fineRate = fine ? stickAngle * liftRate / (1 + liftRate * damping) : 0;
  if (!fine) hold.turning = Math.sign(pitch);
  else if ((noseRate - fineRate) * hold.turning < arrestedRate) hold.turning = 0;
  // The nose carries the hold with it in the direction of the stick, until it stops after release. Only a push can
  // deepen a dive, so an automatic recovery descent is never taken for one.
  const nosePath = clamp(nose - steady * cosBank, -pathHoldSteep, pathHoldSteep);
  if (hold.turning * (nosePath - state.pathHold) > 0) state.pathHold = nosePath;
  if (hold.turning !== 0) {
    hold.nose = nose;
    if (fine) path.arrest = 1;
    path.fineRate = fineRate;
  } else {
    hold.nose += fineRate * dt;
    state.pathHold = clamp(state.pathHold + fineRate * dt, -pathHoldSteep, pathHoldSteep);
    if (state.pathHold > 0) state.pathHold = Math.min(state.pathHold, Math.max(0, hold.nose - steady * cosBank));
    if (pitch === 0) state.pathHold *= 1 - (1 - smoothstep(Math.abs(state.pathHold) / levelBand - 1)) * dt / levelTime;
  }

  const fast = clamp((1.2 * trim.maxLevelSpeed - speed) / (0.25 * trim.maxLevelSpeed), 0, 1);
  const error = Math.max(state.pathHold, -pathHoldSteep * fast) - flightPath;
  // Settling onto the captured nose may use the angle of attack the pull already had. Anything else bends gently.
  hold.reach = hold.turning !== 0 ? Math.abs(nosePath - flightPath) : Math.min(hold.reach, Math.abs(error));
  const reach = Math.max(hold.reach, pathHoldRate / liftRate);
  const settle = clamp(error, -reach, reach) / cosBank;
  // Use actual acceleration along the path, including the drag in a loaded turn. Ease support as
  // speed bleeds away and restore it more quickly as speed builds in the recovery descent.
  const excess = alongAcceleration / GRAVITY;
  // Well above stall speed the wing has lift to spare, so a steep turn or a zoom climb is not lost yet.
  const spare = 0.5 * config.criticalAngle * smoothstep((speed / trim.stallSpeed - 1.6) / 0.4);
  const ceiling = Math.max(spare, clamp(trim.glideAngle + (excess < 0 ? 0.18 : 0.75) * excess,
    0.3 * trim.glideAngle, trimLimit));
  const noseError = clamp(state.pathHold + steady * cosBank - nose, -pathHoldTrimLimit, pathHoldTrimLimit);
  const correction = hold.turning !== 0 ? 0 :
    clamp((state.pathHoldTrim ?? 0) + pathHoldIntegral * noseError * dt, -pathHoldTrimLimit, pathHoldTrimLimit);
  if (steady + correction >= ceiling) {
    // Follow a lost climb down to level and discard the integral so power cannot bring the climb back.
    state.pathHold = Math.min(state.pathHold, Math.max(flightPath, 0));
    state.pathHoldTrim = 0;
    path.trim = clamp(steady, -0.5 * config.criticalAngle, ceiling);
    return weight;
  }
  state.pathHoldTrim = correction;
  let angle = steady + correction + settle;
  // Under pressure the stick adds its own angle of attack. The hold only makes up what the nose needs to stay put as
  // the pressure eases, so that letting the stick back to center moves the nose no more than letting go of it.
  // A stick near the middle leaves the hold alone, since the hold moves with it.
  if (!fine && pitch > 0) angle = Math.max(steady, angle - stickAngle);
  else if (!fine && pitch < 0) angle = Math.min(steady, angle - stickAngle);
  path.trim = clamp(angle, -0.5 * config.criticalAngle, Math.max(ceiling, Math.min(trimLimit, steady + hold.reach)));
  return weight;
}

function applyMoments(
  state: FixedWingState, command: FlightCommand, definition: FixedWingDefinition,
  speed: number, alpha: number, beta: number, betaRate: number, separation: number, forward: Vec3, right: Vec3, up: Vec3,
  phugoidAcceleration: number, alongAcceleration: number, dt: number,
) {
  const config = definition.aerodynamics;
  const trim = trimFor(config);
  const [pitchRate, yawRate, rollRate] = state.angularVelocity;
  const upHeight = up[1];
  const bank = Math.atan2(right[1], upHeight);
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
  let airborneControl = 1;
  if (state.takeoff) {
    const height = state.position[1] - state.takeoff.surface;
    const release = departureRelease(state, config, speed);
    // Bring in the normal controller as the height or speed restrictions fade, before takeoff ends.
    airborneControl = smoothstep(release);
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
  // it while it slows, counting only the speed changes the trim does not ask for. This damps the phugoid, which
  // constant thrust leaves undamped at high power. Assist's flight-path hold replaces it.
  const handsOff = 1 - smoothstep(Math.abs(command.pitch) / directStickBand);
  const upright = smoothstep((upHeight - 0.4) / 0.2);
  // Leave room below critical AoA, especially when even peak lift cannot support the airplane at 1 g.
  const trimLimit = config.criticalAngle * (0.9 - 0.5 * smoothstep((1 - speed / trim.stallSpeed) / 0.3));
  const authority = 1 - 0.64 * separation;
  let pathHold = 0;
  // Both modes hold the nose attitude and path that the pilot leaves (ADR 95). The server's autopilots command pitch.
  if (!state.autopilot && airborneControl > 0) {
    const nose = Math.asin(clamp(forward[1]));
    const noseRate = (pitchRate * up[1] - yawRate * right[1]) / Math.max(Math.cos(nose), 0.1);
    pathHold = holdPath(state, config, trim, speed, alpha, bank, nose, noseRate, upHeight, pressureArea, command.pitch,
      elevatorMoment * pitchSurface * authority / pitchStability, alongAcceleration, trimLimit, dt);
    trimAngle += (path.trim - trimAngle) * pathHold * airborneControl;
  } else {
    state.pathHold = state.pathHoldTrim = state.noseHold = undefined;
    path.arrest = path.fineRate = 0;
  }
  // Its limit is sized at cruise speed and shrinks with dynamic pressure, so it never asks for more load factor.
  const damperLimit = phugoidDampingLimit * Math.min(1, (config.cruiseSpeed / Math.max(speed, 1)) ** 2);
  trimAngle += airborneControl * handsOff * upright * (1 - pathHold) *
    clamp(phugoidDamping * phugoidAcceleration / GRAVITY, -damperLimit, damperLimit);
  trimAngle = Math.min(trimAngle, trimLimit);
  // When the path falls faster than the nose, pitch damping can drive AoA back through critical.
  // Near stall, offset part of that damping on the way down. The pilot still has the full elevator moment.
  const falling = Math.min(0, pitchRate) * config.chord / Math.max(speed, 1);
  trimAngle += 5.0 * falling * smoothstep((alpha / config.criticalAngle - 0.75) / 0.25);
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
  const pitchMoment = elevatorMoment * pitchSurface * authority -
    pitchStability * clamp(alpha - trimAngle, -0.65, 0.65);
  const yawMoment = -0.035 * command.yaw * authority - 0.10 * beta + autoRudder;
  const rollMoment = aileron * rollSurface * rollAuthority + 0.06 * beta;
  const pitchCoupling = (rollInertia - yawInertia) * yawRate * rollRate / pitchInertia;
  const yawCoupling = (pitchInertia - rollInertia) * rollRate * pitchRate / yawInertia;
  const rollCoupling = (yawInertia - pitchInertia) * pitchRate * yawRate / rollInertia;

  // Integrate the linear rate damping implicitly as pressure builds in a dive.
  // Stopping the nose leaves alone the pitch rate that keeps it level in a turn.
  const pitchDamping = pitchScale * pitchDampingMoment * config.chord * rateLength;
  const arrest = arrestDamping * path.arrest * pathHold * airborneControl * pitchDamping;
  const turnRate = yawRate * right[1] / Math.max(upHeight, 0.4);
  const nextPitchRate = (pitchRate + dt * (pitchScale * pitchMoment - pitchCoupling + arrest * (turnRate + path.fineRate))) /
    (1 + dt * (pitchDamping + arrest));
  const limitedPitchRate = clamp(nextPitchRate, -takeoffPitchRateLimit, takeoffPitchRateLimit);
  state.angularVelocity[0] = nextPitchRate + (limitedPitchRate - nextPitchRate) * pitchRateLimit;
  state.angularVelocity[1] = (yawRate + dt * (yawScale * yawMoment - yawCoupling)) /
    (1 + dt * yawScale * 0.28 * config.span * rateLength);
  state.angularVelocity[2] = (rollRate + dt * (rollScale * rollMoment - rollCoupling)) /
    (1 + dt * rollScale * rollDampingCoefficient * config.span * rateLength);

  integrateOrientation(state.orientation, state.angularVelocity, dt);
}

/**
 * Move the trim speed toward the airspeed while the pilot holds the stick toward it near 1 g and upright, and
 * toward the speed the throttle holds while the stick is centered (ADR 73). It reads the previous step's load factor.
 */
function followTrim(state: FixedWingState, command: FlightCommand, config: Aerodynamics, speed: number,
  upHeight: number, dt: number) {
  const trim = trimFor(config);
  const steady = (1 - smoothstep((Math.abs(state.aero.loadFactor - 1) - 0.3) / 0.3)) * smoothstep((upHeight - 0.4) / 0.2);
  const stick = smoothstep(Math.abs(command.pitch) / directStickBand);
  const agree = (command.pitch < 0 && speed > state.trimSpeed) || (command.pitch > 0 && speed < state.trimSpeed);
  if (agree) state.trimSpeed += (speed - state.trimSpeed) * (1 - Math.exp(-dt / 2.5)) * stick * steady;
  // Hands-off, the throttle leads the trim toward the speed its power holds in level flight. The trim speed
  // changes no faster than the power would change the airspeed in level flight at the trim speed, so the nose
  // stays near the horizon and the power goes into speed rather than climb or descent.
  const powerSpeed = levelSpeedFor(trim, state.power);
  const levelAcceleration = (state.power - solveLevel(config, state.trimSpeed).power) * config.maxThrust / config.mass;
  const limit = Math.abs(levelAcceleration) * dt;
  state.trimSpeed += clamp((powerSpeed - state.trimSpeed) * (1 - Math.exp(-dt / throttleLeadTime)), -limit, limit) *
    (1 - stick) * steady;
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
  // The airplane should gain or lose speed as it would in level flight, except in a glide: with too little power to
  // hold level flight, near best-glide speed. The rest of the along-path acceleration is the phugoid's exchange of
  // height for speed.
  const trim = trimFor(config);
  const levelAcceleration = (thrust - solveLevel(config, Math.max(speed, 1)).power * config.maxThrust) / config.mass;
  const levelWeight = Math.max(smoothstep((state.power - trim.levelPowers[0]) / poweredBand),
    smoothstep((speed - trim.glideSpeed) / glideBand));
  const phugoidAcceleration = alongAcceleration - levelAcceleration * levelWeight;

  state.aero.angleOfAttack = alpha;
  state.aero.sideslip = beta;
  state.aero.loadFactor = (liftMagnitude * dot(liftDirection, up) + sideMagnitude * dot(sideDirection, up)) /
    (config.mass * GRAVITY);
  const stallFraction = Math.abs(alpha) / config.criticalAngle;
  state.aero.stall = stallFraction >= 1 ? 'stalled' : stallFraction >= 0.84 ? 'approaching' : 'normal';

  applyMoments(state, command, definition, speed, alpha, beta, betaRate, separation, forward, right, up,
    phugoidAcceleration, alongAcceleration, dt);
  if (state.takeoff) state.takeoff.elapsed += dt;
  return checkRunwayContact(state, definition, runway, terrainContact);
}
