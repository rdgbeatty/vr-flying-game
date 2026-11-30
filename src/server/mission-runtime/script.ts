export interface MissionApi {
  readonly tick: number;
  spawn(group: string): void;
  despawn(group: string): void;
  inZone(zone: string): boolean;
  groupDestroyed(group: string): boolean;
  /** Progress of the leading live unit from 0 to 1. */
  progress(group: string): number;
  stage(id: string): void;
  achieve(id: string): void;
  score(points: number): void;
  complete(): void;
  fail(): void;
}

export type MissionScript = (api: MissionApi) => Generator<void, void>;
export function* until(condition: () => boolean): Generator<void, void> {
  while (!condition()) yield;
}
export function* waitTicks(ticks: number): Generator<void, void> {
  for (let i = 0; i < ticks; i++) yield;
}

/** Server-only timeline for the shared practice range. */
export const practiceScript: MissionScript = function* (api) {
  for (const group of ['depot', 'column', 'patrol', 'relay', 'bonus', 'aa']) api.spawn(group);
  api.stage('ingress');
  yield* until(() => api.inZone('entrance') || api.inZone('abort'));
  if (api.inZone('abort')) { api.fail(); return; }
  api.stage('strike');
  yield* until(() => api.groupDestroyed('relay'));
  if (api.groupDestroyed('bonus')) api.achieve('bonus');
  api.achieve('relay');
  api.score(25);
  api.despawn('patrol');
  api.stage('convoy');
  yield* until(() => api.progress('column') >= 0.3 || api.groupDestroyed('column'));
  if (api.groupDestroyed('column')) { api.fail(); return; }
  yield* waitTicks(3);
  api.achieve('convoy');
  api.complete();
};
