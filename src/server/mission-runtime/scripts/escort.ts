import { until, type MissionScript } from '../script.ts';

export const islandEscortScript: MissionScript = function* (api) {
  api.stage('escort');
  api.moveAsset('convoy');
  api.spawn('scouts');
  yield* until(() => api.assetHealth('convoy') === 0 || api.assetProgress('convoy') >= 1);
  if (api.assetHealth('convoy') === 0) { api.fail(); return; }
  api.score(150);
  api.achieve('rescued');
};
