import { SIM_HZ } from '../../../shared/flight.ts';
import { bomberDamage, interceptWaves } from '../../../shared/missions/theater/intercept.ts';
import { until, type MissionScript } from '../script.ts';

const waveSpacing = 200 * SIM_HZ;

export const interceptScript: MissionScript = function* (api) {
  for (const [index, wave] of interceptWaves.entries()) {
    yield* until(() => api.tick >= index * waveSpacing);
    api.stage(wave);
    api.spawn(wave);
    const bombers = [wave + '-bomber-1', wave + '-bomber-2', wave + '-bomber-3'];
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
