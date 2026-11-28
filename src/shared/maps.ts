// Maps that missions take place on. The island is the compact introductory map; larger maps come later.

export interface MapDefinition {
  label: string;
  /** Aircraft that leave this space reset: a ceiling in metres and a horizontal radius from the origin. */
  bounds: { ceiling: number; radius: number };
}

export const maps = {
  island: { label: 'Island', bounds: { ceiling: 650, radius: 2400 } },
} satisfies Record<string, MapDefinition>;

export type MapId = keyof typeof maps;
