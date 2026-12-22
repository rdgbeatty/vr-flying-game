import { SIM_HZ } from '../../../shared/flight.ts';
import { bomberDamage, bomberGroups, interceptTheater, interceptWaves, veteranIntercept } from '../../../shared/missions/theater/intercept.ts';
import type { TheaterData } from '../../../shared/missions/theater/types.ts';
import { until, type MissionScript } from '../script.ts';

const waveSpacing = 200 * SIM_HZ;

const raidScript = (data: TheaterData): MissionScript => function* (api) {
  if ('guns' in data.groups) api.spawn('guns');
  for (const [index, wave] of interceptWaves.entries()) {
    yield* until(() => api.tick >= index * waveSpacing);
    api.stage(wave);
    api.spawn(wave);
    const bombers = bomberGroups(data, wave);
    for (const bomber of bombers) api.spawn(bomber);
    yield* until(() => {
      let remaining = false;
      for (const bomber of bombers) {
        if (!api.unitAlive(api.members(bomber)[0])) continue;
        if (api.progress(bomber) < 1) { remaining = true; continue; }
        api.damageAsset('gull', bomberDamage);
        api.despawn(bomber);
      }
      return api.assetHealth('gull') === 0 || !remaining;
    });
    if (api.assetHealth('gull') === 0) { api.fail(); return; }
    api.despawn(wave);
    for (const bomber of bombers) api.despawn(bomber);
    api.stage(wave + '-clear');
    api.achieve(wave);
  }
};

export const interceptScript = raidScript(interceptTheater);
export const veteranInterceptScript = raidScript(veteranIntercept);
