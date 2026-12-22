import { coastAmbushes, veteranAmbushes } from '../../../shared/missions/theater/coast-escort.ts';
import { until, type MissionScript } from '../script.ts';

const escortScript = (ambushes: readonly { id: string; progress: number }[], ...guns: string[]): MissionScript => function* (api) {
  for (const group of guns) api.spawn(group);
  api.stage('escort');
  api.moveAsset('convoy');
  const lost = () => api.assetHealth('convoy') === 0;
  for (const { id, progress } of ambushes) {
    yield* until(() => lost() || api.assetProgress('convoy') >= progress);
    if (lost()) { api.fail(); return; }
    api.spawn(id);
  }
  yield* until(() => lost() || api.assetProgress('convoy') >= 1);
  if (lost()) { api.fail(); return; }
  if (!ambushes.every(({ id }) => api.groupDestroyed(id))) {
    api.stage('secure');
    yield* until(() => lost() || ambushes.every(({ id }) => api.groupDestroyed(id)));
  }
  if (lost()) { api.fail(); return; }
  api.achieve('rescued');
};

export const coastEscortScript = escortScript(coastAmbushes);
export const veteranCoastEscortScript = escortScript(veteranAmbushes, 'guns');
