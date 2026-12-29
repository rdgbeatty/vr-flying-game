import { northFieldRaid, strikeStage, theaterStrike, veteranNorthFieldRaid, veteranTheaterStrike, type StrikeMission } from '../../../shared/missions/theater/theater-strike.ts';
import type { MissionScript } from '../script.ts';

const primaryPoints = 50, secondaryPoints = 25;

/** Every site is live from the start; the waypoints follow whichever primary sites still stand. */
export function strikeScript(data: StrikeMission): MissionScript {
  const objectives = [...data.primaries, ...data.secondaries];
  return function* (api) {
    for (const group of Object.keys(data.groups)) api.spawn(group);
    // Back at a checkpoint, the script starts again with the finished sites already done.
    const done = new Set<string>(objectives.filter(id => api.hasAchieved(id)));
    let stage = '';
    for (;;) {
      for (const id of objectives) {
        if (done.has(id) || !data.siteObjectives![id].groups.every(group => api.groupDestroyed(group))) continue;
        done.add(id);
        api.score(data.objectives[id] === 'primary' ? primaryPoints : secondaryPoints);
        api.achieve(id);
      }
      const left = data.primaries.filter(id => !done.has(id));
      if (!left.length) return;
      const next = strikeStage(left);
      if (next !== stage) api.stage(stage = next);
      yield;
    }
  };
}

export const theaterStrikeScript = strikeScript(theaterStrike);
export const northFieldRaidScript = strikeScript(northFieldRaid);
export const veteranTheaterStrikeScript = strikeScript(veteranTheaterStrike);
export const veteranNorthFieldRaidScript = strikeScript(veteranNorthFieldRaid);
