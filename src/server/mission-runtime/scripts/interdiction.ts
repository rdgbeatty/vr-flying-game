import { interdictionColumns, interdictionKillCount, interdictionLeadCount, interdictionTheater } from '../../../shared/missions/theater/interdiction.ts';
import type { MissionScript } from '../script.ts';

const { bridge, relay } = interdictionTheater.sites;

export const interdictionScript: MissionScript = function* (api) {
  const at = api.remember({ column: 0 });
  api.spawn('aa');
  for (; at.column < interdictionColumns.length; at.column++) {
    const group = interdictionColumns[at.column];
    const prefix = group === 'reserve' ? 'reserve-' : '';
    api.spawn(group);
    api.stage(prefix + 'approach');
    const column = api.members(group);
    let stage = 0;
    while (true) {
      let kills = 0;
      let leadKills = 0;
      for (let i = 0; i < column.length; i++) {
        if (api.unitAlive(column[i])) continue;
        kills++;
        if (i < interdictionLeadCount) leadKills++;
      }
      if (leadKills === interdictionLeadCount || kills >= interdictionKillCount) break;
      const progress = api.progress(group);
      if (progress >= 1) { api.fail(); return; }
      if (stage === 0 && progress >= 0.37) { stage++; api.stage(prefix + 'bridge'); }
      if (stage === 1 && progress >= 0.44) { stage++; api.stage(prefix + 'needles'); }
      yield;
    }
    api.despawn(group);
    // The second column leaves the relay and comes to the bridge.
    if (at.column + 1 < interdictionColumns.length) api.checkpoint(bridge, relay);
  }
  api.achieve('stopped');
};
