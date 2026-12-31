import { aircraftDefinitions, archetypes, type AircraftDefinition, type Archetype } from './aircraft.ts';

// Crewmate poses ride on the 30 Hz flight and aim messages and come back in the aircraft snapshot, so a crew sees
// each other's head and hands without any extra messages. Poses are seat-local, relative to the station's eye
// with the seat facing -Z, and quantized to whole numbers to keep the JSON short.

/** `[x, y, z, qx, qy, qz, qw]`: position in centimetres and a unit quaternion scaled by `ROTATION_SCALE`. */
export type QuantizedPose = [number, number, number, number, number, number, number];

export interface CrewPose {
  head: QuantizedPose;
  /** Present only while that controller is tracked. */
  left?: QuantizedPose;
  right?: QuantizedPose;
}

export const POSITION_SCALE = 100;
/** Poses are clamped to this many centimetres from the eye on each axis, about a seated arm's reach. */
export const POSITION_RANGE = 150;
export const ROTATION_SCALE = 100;
/** A pose not refreshed within this time is dropped and the crewmate falls back to a posed figure. */
export const POSE_TIMEOUT_MS = 1000;

/**
 * Whether crewmates see each other's figure: the two-seaters whose crew share a cabin. The Lantern ball is
 * sealed off from the pilot, so its gunner is never shown.
 */
export function showsCrewmate(archetype: Archetype) {
  const { stations, gunner }: AircraftDefinition = aircraftDefinitions[archetype];
  return stations.length > 1 && gunner?.station !== 'ball-turret';
}

const position = (metres: number) =>
  Math.max(-POSITION_RANGE, Math.min(POSITION_RANGE, Math.round(metres * POSITION_SCALE)));

/** Writes a seat-local position in metres and a unit quaternion to `out`. */
export function quantizePose(x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number,
  out: QuantizedPose = [0, 0, 0, 0, 0, 0, 0]): QuantizedPose {
  // q and -q are the same rotation; a non-negative w keeps the encoding unique.
  const sign = qw < 0 ? -ROTATION_SCALE : ROTATION_SCALE;
  out[0] = position(x);
  out[1] = position(y);
  out[2] = position(z);
  out[3] = Math.round(qx * sign);
  out[4] = Math.round(qy * sign);
  out[5] = Math.round(qz * sign);
  out[6] = Math.round(qw * sign);
  return out;
}

const whole = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= -limit && value <= limit;

function readQuantized(value: unknown): QuantizedPose | null {
  if (!Array.isArray(value) || value.length !== 7) return null;
  for (let i = 0; i < 3; i++) if (!whole(value[i], POSITION_RANGE)) return null;
  for (let i = 3; i < 7; i++) if (!whole(value[i], ROTATION_SCALE)) return null;
  // A rotation must be close to unit length after rounding.
  const length = Math.hypot(value[3], value[4], value[5], value[6]) / ROTATION_SCALE;
  if (length < 0.9 || length > 1.1) return null;
  return value.slice() as QuantizedPose;
}

/** Validates a pose from a client message. */
export function readCrewPose(value: unknown): CrewPose | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { head, left, right } = value as Record<string, unknown>;
  const headPose = readQuantized(head);
  if (!headPose) return null;
  const pose: CrewPose = { head: headPose };
  for (const [side, data] of [['left', left], ['right', right]] as const) {
    if (data === undefined) continue;
    const hand = readQuantized(data);
    if (!hand) return null;
    pose[side] = hand;
  }
  return pose;
}

/** Copies a pose so a snapshot never shares arrays with server state. */
export const copyCrewPose = ({ head, left, right }: CrewPose): CrewPose =>
  ({ head: [...head], ...(left ? { left: [...left] } : {}), ...(right ? { right: [...right] } : {}) });

/** A player at their dispatch desk, relative to their seat facing the window. */
export interface DeskFigure {
  pose: CrewPose;
  /** Desk angle in whole degrees. */
  turn: number;
  held?: Archetype;
}

export function readDeskFigure(value: unknown): DeskFigure | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'pose' && key !== 'turn' && key !== 'held')) return null;
  const { pose, turn, held } = value as Record<string, unknown>;
  if (!whole(turn, 180) || (held !== undefined && !archetypes.includes(held as Archetype))) return null;
  const tracked = readCrewPose(pose);
  if (!tracked || Object.keys(pose as object).some((key) => key !== 'head' && key !== 'left' && key !== 'right')) return null;
  return { pose: tracked, turn, ...(held !== undefined ? { held: held as Archetype } : {}) };
}
