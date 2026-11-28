import type { Archetype } from '../src/shared/aircraft.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import type { DefenseIntensity } from '../src/shared/missions/defense.ts';
import { fromSortie, type FlightPlan } from '../src/shared/missions/plan.ts';
import type { Sortie } from '../src/shared/progression.ts';
import type { Activity } from '../src/shared/strike.ts';
import type { Award } from '../src/server/profiles.ts';
import { Room } from '../src/server/room.ts';

/** Crews the mode tests fly. Aircraft are always `blue` then `orange`, so seats are `blue/pilot`, `blue/observer` and so on. */
export const presets = {
  separate: ['trainer', 'trainer'],
  shared: ['tandem'],
  fortress: ['fortress'],
  bomber: ['bomber'],
  rotary: ['helicopter'],
} satisfies Record<string, Archetype[]>;
export type Preset = keyof typeof presets;

const defaultMission = (preset: Preset): Activity => preset === 'fortress' ? 'escort' : preset === 'bomber' ? 'defense' : 'flight';

export function plan(preset: Preset, activity = defaultMission(preset), intensity?: DefenseIntensity, assistedCrew = false): FlightPlan {
  return {
    mission: activity, aircraft: [...presets[preset]],
    ...(mission(activity).intensity ? { intensity: intensity ?? 'standard' } : {}),
    ...(assistedCrew ? { assistedCrew: true as const } : {}),
  };
}

/** A room that has already launched its plan, so players can claim seats aboard straight away. */
export function flyingRoom(code: string, preset: Preset, activity?: Activity, intensity?: DefenseIntensity,
  assistedCrew = false, sortie?: Sortie, award?: (run: number, award: Award) => void) {
  const room = sortie ? new Room(code, { mode: 'arcade', plan: fromSortie(sortie), award }) :
    new Room(code, { mode: 'sandbox', plan: plan(preset, activity, intensity, assistedCrew) });
  room.begin();
  return room;
}
