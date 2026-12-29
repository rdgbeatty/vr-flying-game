import { SIM_HZ } from '../../../shared/flight.ts';
import { fortWaypoint, supportWaves, veteranSupportWaves, waveGroup, type SupportWaves } from '../../../shared/missions/theater/close-support.ts';
import { until, type MissionScript } from '../script.ts';

/** The next wave comes once this one is destroyed, or after this long. */
const waveSeconds = 150;

const supportScript = (waves: SupportWaves): MissionScript => function* (api) {
  // `began` is the tick the present wave appeared, or -1 before the first.
  const at = api.remember({ wave: 0, began: -1, health: api.assetHealth('fort') });
  api.spawn('guns');
  if (at.began < 0) {
    api.stage('ingress');
    yield* until(() => api.inZone('fort') || api.tick > 90 * SIM_HZ);
  }
  const lost = () => api.assetHealth('fort') === 0;
  for (; at.wave < waves.length; at.wave++, at.began = -1) {
    const spawned = waves.slice(0, at.wave + 1).flatMap((groups, wave) => groups.map(([route]) => waveGroup(wave, route)));
    if (at.began < 0) {
      for (const group of spawned) api.spawn(group);
      api.stage(`wave-${at.wave + 1}`);
      at.began = api.tick;
    }
    const last = at.wave === waves.length - 1;
    const clear = () => spawned.every(group => api.groupDestroyed(group));
    yield* until(() => lost() || clear() || !last && api.tick - at.began > waveSeconds * SIM_HZ);
    if (lost()) {
      api.fail();
      return;
    }
    // Never while attackers are left: the next wave comes on its timer, and the fort may not outlast both.
    if (!last && clear()) api.checkpoint(fortWaypoint);
  }
  api.score(60);
  if (api.groupDestroyed('guns')) api.achieve('guns');
  if (api.assetHealth('fort') >= at.health / 2) {
    api.score(40);
    api.achieve('fort');
  }
  api.achieve('waves');
};

export const closeSupportScript = supportScript(supportWaves);
export const veteranCloseSupportScript = supportScript(veteranSupportWaves);
