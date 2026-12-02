import { coastAmbushes } from '../../../shared/missions/theater/coast-escort.ts';
import { until, type MissionScript } from '../script.ts';

export const coastEscortScript: MissionScript = function* (api) {
  api.stage('escort');
  api.moveAsset('convoy');
  const lost = () => api.assetHealth('convoy') === 0;
  for (const { id, progress } of coastAmbushes) {
    yield* until(() => lost() || api.assetProgress('convoy') >= progress);
    if (lost()) { api.fail(); return; }
    api.spawn(id);
  }
  yield* until(() => lost() || api.assetProgress('convoy') >= 1);
  if (lost()) { api.fail(); return; }
  if (!coastAmbushes.every(({ id }) => api.groupDestroyed(id))) {
    api.stage('secure');
    yield* until(() => lost() || coastAmbushes.every(({ id }) => api.groupDestroyed(id)));
  }
  if (lost()) { api.fail(); return; }
  api.achieve('rescued');
};
