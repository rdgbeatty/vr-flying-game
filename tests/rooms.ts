import type { Archetype, Station } from '../src/shared/aircraft.ts';
import { rotateVector, type Orientation, type Vec3 } from '../src/shared/flight-math.ts';
import { quantizeLaser, type LaserRay } from '../src/shared/laser.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import type { DefenseIntensity } from '../src/shared/missions/defense.ts';
import type { FlightPlan } from '../src/shared/missions/plan.ts';
import type { Activity } from '../src/shared/strike.ts';
import type { Award } from '../src/server/profiles.ts';
import { Room } from '../src/server/room.ts';

/** Crews the mode tests fly. Aircraft are always `blue` then `orange`, so seats are `blue/pilot`, `blue/observer` and so on. */
export const presets = {
  separate: ['trainer', 'trainer'],
  shared: ['bulwark'],
  fortress: ['fortress'],
  bomber: ['bomber'],
  rotary: ['helicopter'],
} satisfies Record<string, Archetype[]>;
export type Preset = keyof typeof presets;

const defaultMission = (preset: Preset): Activity => preset === 'fortress' ? 'escort' : preset === 'bomber' ? 'defense' : 'flight';

export function plan(preset: Preset, activity = defaultMission(preset), intensity?: DefenseIntensity): FlightPlan {
  return {
    mission: activity, aircraft: [...presets[preset]],
    ...(mission(activity).intensity ? { intensity: intensity ?? 'standard' } : {}),
  };
}

/**
 * A room that has already launched its plan, so players can claim seats aboard straight away. With `award` it is a
 * scored Arcade room.
 */
export function flyingRoom(code: string, preset: Preset, activity?: Activity, intensity?: DefenseIntensity,
  award?: (run: number, award: Award) => void) {
  const room = new Room(code, { mode: award ? 'arcade' : 'sandbox', plan: plan(preset, activity, intensity), award });
  room.begin();
  return room;
}

/** Where the tests hold a tool: just ahead of and below the gunner's eye, in the seat's frame. */
export const toolLens: Vec3 = [0.05, -0.2, -0.3];

/**
 * A seat-local tool ray, as the client sends for a held designator or Seeker, from `toolLens` toward the world
 * `point`, for an aircraft at `position` and `orientation` and a gunner's `station`.
 */
export function seekerRay(position: Vec3, orientation: Orientation, station: Pick<Station, 'eye' | 'heading'>, point: Vec3): LaserRay {
  const cos = Math.cos(station.heading), sin = Math.sin(station.heading);
  const [lx, ly, lz] = toolLens;
  const offset = rotateVector(orientation, station.eye[0] + cos * lx + sin * lz, station.eye[1] + ly, station.eye[2] - sin * lx + cos * lz);
  const [x, y, z, w] = orientation;
  const [ax, ay, az] = rotateVector([-x, -y, -z, w], point[0] - position[0] - offset[0], point[1] - position[1] - offset[1],
    point[2] - position[2] - offset[2]);
  return quantizeLaser(lx, ly, lz, cos * ax - sin * az, ay, sin * ax + cos * az);
}
