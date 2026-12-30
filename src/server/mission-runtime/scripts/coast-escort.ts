import { SIM_HZ } from '../../../shared/flight.ts';
import { coastAmbushes, veteranAmbushes } from '../../../shared/missions/theater/coast-escort.ts';
import { until, type MissionScript } from '../script.ts';

/** The least time from one beaten ambush to the next one setting out, for a crew that has fallen behind the convoy. */
const rest = 20 * SIM_HZ;

const escortScript = (ambushes: readonly { id: string; progress: number }[], ...guns: string[]): MissionScript => function* (api) {
  // How many ambushes have set out, how many of them are beaten, and the tick the last one was.
  const at = api.remember({ sprung: 0, beaten: 0, since: -rest });
  for (const group of guns) api.spawn(group);
  api.stage('escort');
  api.moveAsset('convoy');
  const lost = () => api.assetHealth('convoy') === 0;
  const arrived = () => api.assetProgress('convoy') >= 1;
  let secure = false;
  /** Waits. A beaten ambush repairs the convoy and saves a checkpoint beside it. */
  const escort = (condition: () => boolean) => until(() => {
    if (lost()) return true;
    if (at.beaten < at.sprung && api.groupDestroyed(ambushes[at.beaten].id)) {
      at.beaten++;
      at.since = api.tick;
      api.repairAsset('convoy');
      const [x, y, z] = api.assetPosition('convoy');
      api.checkpoint({ label: 'the convoy', position: [x, y, z] });
    }
    if (arrived() && !secure) {
      secure = true;
      api.stage('secure');
    }
    return at.beaten === at.sprung && condition();
  });
  for (; at.sprung < ambushes.length; at.sprung++) {
    const { id, progress } = ambushes[at.sprung];
    yield* escort(() => api.assetProgress('convoy') >= progress && api.tick - at.since >= rest);
    if (lost()) { api.fail(); return; }
    api.spawn(id);
  }
  yield* escort(arrived);
  if (lost()) { api.fail(); return; }
  api.achieve('rescued');
};

export const coastEscortScript = escortScript(coastAmbushes);
export const veteranCoastEscortScript = escortScript(veteranAmbushes, 'guns');
