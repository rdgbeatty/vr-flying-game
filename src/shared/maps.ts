import { airstrip, type Runway } from './runway.ts';

// Maps that missions take place on.

export interface MapDefinition {
  label: string;
  /** Aircraft that leave this space reset: a ceiling in metres and a horizontal radius from the origin. */
  bounds: { ceiling: number; radius: number };
  runway: Runway;
}

export const maps = {
  island: { label: 'Starter Island', bounds: { ceiling: 650, radius: 2400 }, runway: airstrip },
  'outer-island': {
    label: 'Outer Island', bounds: { ceiling: 850, radius: 3500 },
    runway: { ...airstrip, x: 475, z: 135, length: 620, width: 43 },
  },
} satisfies Record<string, MapDefinition>;

export type MapId = keyof typeof maps;
