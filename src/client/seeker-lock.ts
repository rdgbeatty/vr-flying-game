import { clamp } from '../shared/flight-math.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { seekerFlight } from '../shared/weapons.ts';
import type { LaunchFacts } from './scope-launch.ts';

// What the Seeker lid's screen shows ([ADR 85](../../docs/adr/85-gunner-stations.md)).

export type SeekerState = 'ready' | 'no-pilot' | 'empty' | 'cooling' | 'tracking' | 'far' | 'searching';
type Lock = AircraftSnapshot['seeker'];

/** Whether a press launches a Seeker now, by the room's rules, and what stops it if not. */
export function seekerState({ pilot, rounds, cooling }: Omit<LaunchFacts, 'guiding'>, lock: Lock): SeekerState {
  if (!pilot) return 'no-pilot';
  if (rounds === 0) return 'empty';
  if (cooling) return 'cooling';
  return lock?.locked ? 'ready' : lock?.target ? 'tracking' : lock?.far ? 'far' : 'searching';
}

/** How much of a lock has built, from 0 to 1. The room says only when it is done, so it reaches 1 no sooner than that. */
export class LockProgress {
  private target?: string;
  private since = 0;

  at(lock: Lock, tick: number) {
    if (lock?.target !== this.target) {
      this.target = lock?.target;
      this.since = tick;
    }
    if (lock?.locked) return 1;
    return lock?.target ? clamp((tick - this.since) / seekerFlight.lockTicks, 0.08, 0.92) : 0;
  }
}
