import type { MapId } from '../maps.ts';
import { mission, type Activity } from './catalog.ts';

// The Mission page groups missions by place (ADR 66). Each map belongs to one place, so a new map or a new place is
// data here, and the mission tree inside a place still comes from each mission's `after` link.

export const places = {
  islands: { label: 'Islands', maps: ['island', 'outer-island'] },
  'hollow-coast': { label: 'Hollow Coast', maps: ['hollow-coast'] },
} as const satisfies Record<string, { label: string; maps: readonly MapId[] }>;

export type PlaceId = keyof typeof places;

export const placeIds = Object.keys(places) as PlaceId[];

export const missionPlace = (id: Activity): PlaceId =>
  placeIds.find((place) => (places[place].maps as readonly MapId[]).includes(mission(id).map))!;

/**
 * One row of a place's page. `start` missions open from the beginning; `after` missions open from a mission in
 * another place; a `branch` is a mission and everything it opens here.
 */
export type BranchKind =
  | { kind: 'practice' }
  | { kind: 'start' }
  | { kind: 'after'; parent: Activity }
  | { kind: 'branch'; head: Activity };

export type Branch = BranchKind & { missions: Activity[] };

/**
 * The place's missions from `list`, in tree order. Each mission that opens from outside the place, or from nothing,
 * starts a row with the missions it opens. A child that opens more missions of its own starts its own branch row.
 */
export function placeBranches(place: PlaceId, list: readonly Activity[]): Branch[] {
  const here = list.filter((id) => missionPlace(id) === place);
  const parent = (id: Activity) => {
    const after = mission(id).after;
    return after && here.includes(after) ? after : undefined;
  };
  const children = (id: Activity) => here.filter((child) => parent(child) === id);
  const subtree = (id: Activity): Activity[] => [id, ...children(id).flatMap(subtree)];
  const branches: Branch[] = [];
  const practice = here.filter((id) => mission(id).practice);
  for (const root of here.filter((id) => !parent(id) && !mission(id).practice)) {
    const heads = children(root).filter((child) => children(child).length > 0);
    const after = mission(root).after;
    branches.push({
      ...(after ? { kind: 'after' as const, parent: after } : { kind: 'start' as const }),
      missions: [root, ...children(root).filter((child) => !heads.includes(child))],
    });
    for (const head of heads) branches.push({ kind: 'branch', head, missions: subtree(head) });
  }
  if (practice.length) branches.push({ kind: 'practice', missions: practice });
  return branches;
}
