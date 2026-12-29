import type { Vec3 } from '../../shared/flight-math.ts';
import type { Waypoint } from '../../shared/missions/theater/types.ts';
import type { Terrain } from '../../shared/terrain/index.ts';
import type { CrewAircraft } from '../objectives/objective.ts';

export type ScriptTerrain = Pick<Terrain, 'heightAt' | 'segmentBlocked'>;

export interface MissionApi {
  readonly tick: number;
  /** Live, piloted aircraft this tick. Read only. */
  readonly aircraft: readonly CrewAircraft[];
  readonly terrain: ScriptTerrain;
  spawn(group: string): void;
  despawn(group: string): void;
  inZone(zone: string): boolean;
  groupDestroyed(group: string): boolean;
  /** Progress of the leading live unit from 0 to 1. */
  progress(group: string): number;
  /** Unit indices of a group, in catalog order. */
  members(group: string): readonly number[];
  /** Spawned and not destroyed. */
  unitAlive(unit: number): boolean;
  unitPosition(unit: number): Readonly<Vec3>;
  /** Some aircraft is within `range` metres of the live unit with a clear line of sight over the terrain. */
  inSight(unit: number, range: number): boolean;
  /** Some aircraft is on the ground and almost stopped within the zone's horizontal radius. */
  landedIn(zone: string): boolean;
  assetHealth(asset: string): number;
  /** Progress of a route asset from 0 to 1. */
  assetProgress(asset: string): number;
  assetPosition(asset: string): Readonly<Vec3>;
  /** Starts a route asset moving. */
  moveAsset(asset: string): void;
  damageAsset(asset: string, amount: number): void;
  repairAsset(asset: string): void;
  /** The lowest share of its health any asset has had, 0 to 1. A repair does not raise it. */
  readonly protectedShare: number;
  /** Marks a hidden unit for every client. */
  reveal(unit: number): void;
  revealed(unit: number): boolean;
  stage(id: string): void;
  achieve(id: string): void;
  /**
   * What the script must remember to go back to a checkpoint ([ADR 96](../../../docs/adr/96-checkpoints.md)). A running
   * script cannot be saved, so it starts again from the top, and this returns its own `start` object as it was when the
   * checkpoint was saved. Keep every step and count in it, and change it only between yields.
   */
  remember<T extends object>(start: T): T;
  /**
   * Saves a checkpoint, on a mission that has them. The crew starts again near `place`, facing `toward` or else the
   * nearest waypoint. Achieving an objective named after a site saves one there by itself.
   */
  checkpoint(place: Waypoint, toward?: Waypoint): void;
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
/** Waits until the condition has held on `ticks` consecutive ticks. */
export function* holdFor(condition: () => boolean, ticks: number): Generator<void, void> {
  for (let held = 0; held < ticks;) {
    held = condition() ? held + 1 : 0;
    if (held < ticks) yield;
  }
}

/** Server-only timeline for the shared practice range. */
export const practiceScript: MissionScript = function* (api) {
  for (const group of ['depot', 'column', 'patrol', 'relay', 'bonus', 'aa']) api.spawn(group);
  // The Veteran enemies join once the crew flies through their corner of the range, at any stage.
  let proving = false;
  const when = (condition: () => boolean) => until(() => {
    if (!proving && api.inZone('proving')) { proving = true; api.spawn('proving'); }
    return condition();
  });
  api.stage('ingress');
  yield* when(() => api.inZone('entrance') || api.inZone('abort'));
  if (api.inZone('abort')) { api.fail(); return; }
  api.stage('strike');
  yield* when(() => api.groupDestroyed('relay'));
  if (api.groupDestroyed('bonus')) api.achieve('bonus');
  api.achieve('relay');
  api.score(25);
  api.despawn('patrol');
  api.stage('convoy');
  yield* when(() => api.progress('column') >= 0.3 || api.groupDestroyed('column'));
  if (api.groupDestroyed('column')) { api.fail(); return; }
  yield* waitTicks(3);
  api.achieve('convoy');
  api.complete();
};
