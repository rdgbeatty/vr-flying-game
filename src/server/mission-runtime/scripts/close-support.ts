import { SIM_HZ } from '../../../shared/flight.ts';
import { supportWaves, veteranSupportWaves, waveGroup, type SupportWaves } from '../../../shared/missions/theater/close-support.ts';
import { until, type MissionScript } from '../script.ts';

/** The next wave comes once this one is destroyed, or after this long. */
const waveSeconds = 150;

const supportScript = (waves: SupportWaves): MissionScript => function* (api) {
  const fortHealth = api.assetHealth('fort');
  api.spawn('guns');
  api.stage('ingress');
  yield* until(() => api.inZone('fort') || api.tick > 90 * SIM_HZ);
  const lost = () => api.assetHealth('fort') === 0;
  const spawned: string[] = [];
  for (let wave = 0; wave < waves.length; wave++) {
    const groups = waves[wave].map(([route]) => waveGroup(wave, route));
    for (const group of groups) api.spawn(group);
    spawned.push(...groups);
    api.stage(`wave-${wave + 1}`);
    const start = api.tick;
    const last = wave === waves.length - 1;
    yield* until(() => lost() || spawned.every(group => api.groupDestroyed(group)) ||
      !last && api.tick - start > waveSeconds * SIM_HZ);
    if (lost()) {
      api.fail();
      return;
    }
  }
  api.score(60);
  if (api.groupDestroyed('guns')) api.achieve('guns');
  if (api.assetHealth('fort') >= fortHealth / 2) {
    api.score(40);
    api.achieve('fort');
  }
  api.achieve('waves');
};

export const closeSupportScript = supportScript(supportWaves);
export const veteranCloseSupportScript = supportScript(veteranSupportWaves);
