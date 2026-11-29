import type { Archetype } from '../src/shared/aircraft.ts';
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
