import type { MapId } from '../maps.ts';
import { mission, missionsBefore, type Activity } from './catalog.ts';

// The Mission page groups missions by place (ADR 66). Each map belongs to one place, so a new map or a new place is
// data here, and the mission tree inside a place still comes from each mission's `after` links.

export const places = {
  islands: { label: 'Islands', maps: ['island', 'outer-island'] },
  'hollow-coast': { label: 'Hollow Coast', maps: ['hollow-coast'] },
} as const satisfies Record<string, { label: string; maps: readonly MapId[] }>;

export type PlaceId = keyof typeof places;

export const placeIds = Object.keys(places) as PlaceId[];

export const missionPlace = (id: Activity): PlaceId =>
  placeIds.find((place) => (places[place].maps as readonly MapId[]).includes(mission(id).map))!;

/**
 * One row of a place's page. `lessons` are the Islands' training in order, and `more` is everything else there
 * (ADR 90). Elsewhere, `start` missions open from the beginning; `after` missions open from missions in
 * another place; a `branch` is a mission and everything it opens here.
 */
export type BranchKind =
  | { kind: 'practice' }
  | { kind: 'lessons' }
  | { kind: 'more' }
  | { kind: 'start' }
  | { kind: 'after'; parents: readonly Activity[] }
  | { kind: 'branch'; head: Activity };

export type Branch = BranchKind & { missions: Activity[] };

/**
 * The place's missions from `list`, in tree order. Each mission that opens from outside the place, or from nothing,
 * starts a row with the missions it opens. A mission that needs several here sits under the first of them. A child
 * that opens more missions of its own starts its own branch row.
 */
export function placeBranches(place: PlaceId, list: readonly Activity[]): Branch[] {
  // A Veteran mission sits right after its Standard one, in whichever row that is (ADR 64).
  const all = list.filter((id) => missionPlace(id) === place);
  const here = all.filter((id) => !mission(id).veteran);
  const withVeterans = (ids: Activity[]) => ids.flatMap((id) => [id, ...all.filter((other) => mission(other).veteran === id)]);
  const parent = (id: Activity) => missionsBefore(id).find((before) => here.includes(before));
  const children = (id: Activity) => here.filter((child) => parent(child) === id);
  const subtree = (id: Activity): Activity[] => [id, ...children(id).flatMap(subtree)];
  const branches: Branch[] = [];
  const practice = here.filter((id) => mission(id).practice);
  const lessons = here.filter((id) => mission(id).lesson);
  if (lessons.length) {
    const more = here.filter((id) => !lessons.includes(id) && !practice.includes(id));
    branches.push({ kind: 'lessons', missions: lessons });
    if (more.length) branches.push({ kind: 'more', missions: more });
  } else for (const root of here.filter((id) => !parent(id) && !mission(id).practice)) {
    const heads = children(root).filter((child) => children(child).length > 0);
    const parents = missionsBefore(root);
    branches.push({
      ...(parents.length ? { kind: 'after' as const, parents } : { kind: 'start' as const }),
      missions: [root, ...children(root).filter((child) => !heads.includes(child))],
    });
    for (const head of heads) branches.push({ kind: 'branch', head, missions: subtree(head) });
  }
  if (practice.length) branches.push({ kind: 'practice', missions: practice });
  return branches.map((branch) => ({ ...branch, missions: withVeterans(branch.missions) }));
}
