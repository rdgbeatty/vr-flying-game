import { escortWaves } from '../../../shared/missions/escort.ts';
import { until, type MissionScript } from '../script.ts';

export const islandEscortScript: MissionScript = function* (api) {
  api.stage('escort');
  api.moveAsset('convoy');
  const lost = () => api.assetHealth('convoy') === 0;
  for (const { id, progress } of [...escortWaves, { id: '', progress: 1 }]) {
    yield* until(() => lost() || api.assetProgress('convoy') >= progress);
    if (lost()) { api.fail(); return; }
    if (id) api.spawn(id);
  }
  api.score(150);
  api.achieve('rescued');
};
