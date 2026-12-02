import { strikeObjectiveGroups, strikePrimaries, strikeSecondaries, strikeStage, theaterStrike } from '../../../shared/missions/theater/theater-strike.ts';
import type { MissionScript } from '../script.ts';

const objectives = [...strikePrimaries, ...strikeSecondaries];
const primaryPoints = 50, secondaryPoints = 25;

/** Every site is live from the start; the waypoints follow whichever primary sites still stand. */
export const theaterStrikeScript: MissionScript = function* (api) {
  for (const group of Object.keys(theaterStrike.groups)) api.spawn(group);
  const done = new Set<string>();
  let stage = '';
  for (;;) {
    for (const id of objectives) {
      if (done.has(id) || !strikeObjectiveGroups[id].every(group => api.groupDestroyed(group))) continue;
      done.add(id);
      api.score(theaterStrike.objectives[id] === 'primary' ? primaryPoints : secondaryPoints);
      api.achieve(id);
    }
    const left = strikePrimaries.filter(id => !done.has(id));
    if (!left.length) return;
    const next = strikeStage(left);
    if (next !== stage) api.stage(stage = next);
    yield;
  }
};
