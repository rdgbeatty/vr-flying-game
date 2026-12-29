import { SIM_HZ } from '../../../shared/flight.ts';
import { isGrounded } from '../../../shared/flight-state.ts';
import {
  fortWaypoint, roadWaypoints, supportWaves, veteranSupportWaves, waveGroup, type SupportWaves,
} from '../../../shared/missions/theater/close-support.ts';
import { until, type MissionScript } from '../script.ts';

/** The first wave comes after this long even if nobody flies to the fort. */
const firstWave = 90 * SIM_HZ;
/**
 * Between waves the crew decides whether to rearm. The next wave comes once somebody is over the fort or has taken off
 * again, so it is on its way while they fly back. It never comes before `least`, so a crew that beat the last wave at the
 * fort has time to leave, or after `most`.
 */
const rest = { least: 20 * SIM_HZ, most: 300 * SIM_HZ };

const supportScript = (waves: SupportWaves): MissionScript => function* (api) {
  // `since` is the tick the wait for this wave began, `landed` whether somebody landed during it, and `out` whether the
  // wave has set out.
  const at = api.remember({ wave: 0, since: 0, landed: false, out: false });
  const lost = () => api.assetHealth('fort') === 0;
  for (; at.wave < waves.length; at.wave++) {
    const { groups, gun } = waves[at.wave];
    const wave = groups.map(([route]) => waveGroup(at.wave, route));
    if (!at.out) {
      const [least, most] = at.wave ? [rest.least, rest.most] : [0, firstWave];
      api.stage(at.wave ? `rest-${at.wave}` : 'ingress');
      yield* until(() => {
        const waited = api.tick - at.since, down = api.aircraft.some(({ state }) => isGrounded(state));
        at.landed ||= down;
        return waited >= least && (api.inZone('fort') || at.landed && !down) || waited >= most;
      });
      for (const group of wave) api.spawn(group);
      if (gun) api.spawn(gun[0]);
      api.stage(`wave-${at.wave + 1}`);
      at.out = true;
    }
    yield* until(() => lost() || wave.every(group => api.groupDestroyed(group)));
    if (lost()) {
      api.fail();
      return;
    }
    const next = waves[at.wave + 1];
    if (!next) break;
    api.repairAsset('fort');
    api.checkpoint(fortWaypoint, roadWaypoints[next.groups[0][0]]);
    at.since = api.tick;
    at.landed = at.out = false;
  }
  api.score(60);
  if (waves.every(({ gun }) => !gun || api.groupDestroyed(gun[0]))) api.achieve('guns');
  if (api.protectedShare >= 0.5) {
    api.score(40);
    api.achieve('fort');
  }
  api.achieve('waves');
};

export const closeSupportScript = supportScript(supportWaves);
export const veteranCloseSupportScript = supportScript(veteranSupportWaves);
