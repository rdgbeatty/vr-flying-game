import type { Objective, ObjectiveHost, Target } from './objective.ts';

/** Destroy every target. */
export class TargetsObjective implements Objective {
  readonly failed = false;
  readonly wave = 0;
  restart() {}
  step() {}
  destroyed(host: ObjectiveHost, target: Target) {
    host.achieve?.(target.definition.id);
    if (host.targets.every((target) => !target.health)) host.complete();
  }
  snapshot() { return {}; }
}

const RESPAWN_TICKS = 90;

/** Free play: destroyed targets return after three seconds and the range never completes. */
export class RangeObjective implements Objective {
  readonly failed = false;
  readonly wave = 0;
  restart() {}
  step(host: ObjectiveHost, { tick }: { tick: number }) {
    for (const target of host.targets) {
      if (target.renewAt && target.renewAt <= tick) {
        target.health = target.definition.health;
        target.renewAt = 0;
      }
    }
  }
  destroyed(_host: ObjectiveHost, target: { renewAt: number }, tick: number) {
    target.renewAt = tick + RESPAWN_TICKS;
  }
  snapshot() { return {}; }
}
