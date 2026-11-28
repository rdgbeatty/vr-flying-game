import type { Archetype } from './aircraft.ts';
import { missionAccepts } from './missions/catalog.ts';
import type { Activity } from './strike.ts';

// Fixed crew presets used by today's room creation. Briefing-time aircraft choice replaces them.

export const layouts = {
  separate: { label: 'Separate planes', aircraft: [{ id: 'blue', archetype: 'trainer' }, { id: 'orange', archetype: 'trainer' }] },
  shared: { label: 'Shared plane', aircraft: [{ id: 'tandem', archetype: 'tandem' }] },
  fortress: { label: 'Portside Gunship', aircraft: [{ id: 'fortress', archetype: 'fortress' }] },
  bomber: { label: 'Lantern Bomber', aircraft: [{ id: 'lantern', archetype: 'bomber' }] },
  rotary: { label: 'Helicopter', aircraft: [{ id: 'hover', archetype: 'helicopter' }] },
} satisfies Record<string, { label: string; aircraft: readonly { id: string; archetype: Archetype }[] }>;

export type Layout = keyof typeof layouts;

export const layoutAircraft = (layout: Layout): Archetype[] => layouts[layout].aircraft.map(({ archetype }) => archetype);

export const defaultActivity = (layout: Layout): Activity =>
  layout === 'fortress' ? 'escort' : layout === 'bomber' ? 'defense' : 'flight';

export function supportsActivity(layout: string, activity: Activity) {
  return Object.hasOwn(layouts, layout) && missionAccepts(activity, layoutAircraft(layout as Layout));
}

/** The preset that flies exactly these aircraft. */
export function layoutFor(aircraft: readonly Archetype[]): Layout {
  const match = (Object.keys(layouts) as Layout[]).find((layout) => {
    const preset = layoutAircraft(layout);
    return preset.length === aircraft.length && preset.every((archetype, index) => archetype === aircraft[index]);
  });
  if (!match) throw new Error(`No crew preset flies ${aircraft.join(', ')}.`);
  return match;
}
