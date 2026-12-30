import { coastAmbushes, veteranAmbushes } from '../../../shared/missions/theater/coast-escort.ts';
import { until, type MissionScript } from '../script.ts';

const escortScript = (ambushes: readonly { id: string; progress: number }[], ...guns: string[]): MissionScript => function* (api) {
  // How many ambushes have sprung, and which of them are beaten.
  const at = api.remember({ sprung: 0, beaten: [] as string[] });
  for (const group of guns) api.spawn(group);
  api.stage('escort');
  api.moveAsset('convoy');
  const lost = () => api.assetHealth('convoy') === 0;
  const clear = () => at.beaten.length === at.sprung;
  /** Waits. A beaten ambush repairs the convoy, and saves a checkpoint beside it if no other attacker is on the road. */
  const escort = (condition: () => boolean) => until(() => {
    if (lost()) return true;
    for (const { id } of ambushes.slice(0, at.sprung)) {
      if (at.beaten.includes(id) || !api.groupDestroyed(id)) continue;
      at.beaten.push(id);
      api.repairAsset('convoy');
      if (clear()) {
        const [x, y, z] = api.assetPosition('convoy');
        api.checkpoint({ label: 'the convoy', position: [x, y, z] });
      }
    }
    return condition();
  });
  for (; at.sprung < ambushes.length; at.sprung++) {
    const { id, progress } = ambushes[at.sprung];
    yield* escort(() => api.assetProgress('convoy') >= progress);
    if (lost()) { api.fail(); return; }
    api.spawn(id);
  }
  yield* escort(() => api.assetProgress('convoy') >= 1);
  if (lost()) { api.fail(); return; }
  if (!clear()) {
    api.stage('secure');
    yield* escort(clear);
  }
  if (lost()) { api.fail(); return; }
  api.achieve('rescued');
};

export const coastEscortScript = escortScript(coastAmbushes);
export const veteranCoastEscortScript = escortScript(veteranAmbushes, 'guns');
