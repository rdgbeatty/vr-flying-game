import { SIM_HZ } from '../../../shared/flight.ts';
import { bomberDamage, bomberGroups, interceptTheater, interceptWaves, raidNorth, raidWatch, veteranIntercept } from '../../../shared/missions/theater/intercept.ts';
import type { TheaterData } from '../../../shared/missions/theater/types.ts';
import { until, type MissionScript } from '../script.ts';

const waveSpacing = 200 * SIM_HZ;

const raidScript = (data: TheaterData): MissionScript => function* (api) {
  if ('guns' in data.groups) api.spawn('guns');
  // `through` lists the bombers that got past the crew, so none of them flies in twice.
  const at = api.remember({ wave: 0, through: new Set<string>() });
  for (; at.wave < interceptWaves.length; at.wave++) {
    const wave = interceptWaves[at.wave];
    yield* until(() => api.tick >= at.wave * waveSpacing);
    api.stage(wave);
    api.spawn(wave);
    const bombers = bomberGroups(data, wave);
    for (const bomber of bombers) if (!at.through.has(bomber)) api.spawn(bomber);
    yield* until(() => {
      let remaining = false;
      for (const bomber of bombers) {
        if (!api.unitAlive(api.members(bomber)[0])) continue;
        if (api.progress(bomber) < 1) { remaining = true; continue; }
        at.through.add(bomber);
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
    api.checkpoint(raidWatch, raidNorth);
  }
};

export const interceptScript = raidScript(interceptTheater);
export const veteranInterceptScript = raidScript(veteranIntercept);
