import { coastAmbushes, veteranAmbushes } from '../../../shared/missions/theater/coast-escort.ts';
import { until, type MissionScript } from '../script.ts';

const escortScript = (ambushes: readonly { id: string; progress: number }[], ...guns: string[]): MissionScript => function* (api) {
  // Ambushes sprung so far, and how many of them were beaten at the last checkpoint.
  const at = api.remember({ sprung: 0, beaten: 0 });
  for (const group of guns) api.spawn(group);
  api.stage('escort');
  api.moveAsset('convoy');
  const lost = () => api.assetHealth('convoy') === 0;
  const clear = () => ambushes.slice(0, at.sprung).every(({ id }) => api.groupDestroyed(id));
  /** Waits, saving a checkpoint beside the convoy each time the last attacker falls. */
  const escort = (condition: () => boolean) => until(() => {
    if (at.beaten < at.sprung && !lost() && clear()) {
      at.beaten = at.sprung;
      const [x, y, z] = api.assetPosition('convoy');
      api.checkpoint({ label: 'the convoy', position: [x, y, z] });
    }
    return lost() || condition();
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
