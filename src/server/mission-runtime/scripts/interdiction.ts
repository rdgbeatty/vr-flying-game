import { interdictionKillCount, interdictionLeadCount } from '../../../shared/missions/theater/interdiction.ts';
import type { MissionScript } from '../script.ts';

export const interdictionScript: MissionScript = function* (api) {
  api.spawn('column');
  api.spawn('aa');
  api.stage('approach');
  let stage = 0;
  const column = api.members('column');
  while (true) {
    let kills = 0;
    let leadKills = 0;
    for (let i = 0; i < column.length; i++) {
      if (api.unitAlive(column[i])) continue;
      kills++;
      if (i < interdictionLeadCount) leadKills++;
    }
    if (leadKills === interdictionLeadCount || kills >= interdictionKillCount) { api.achieve('stopped'); return; }
    const progress = api.progress('column');
    if (progress >= 1) { api.fail(); return; }
    if (stage === 0 && progress >= 0.37) { stage++; api.stage('bridge'); }
    if (stage === 1 && progress >= 0.44) { stage++; api.stage('needles'); }
    yield;
  }
};
