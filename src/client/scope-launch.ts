// What the triggers of the laser scope and the glide bomb console would do, and the scope's zoom
// ([ADR 85](../../docs/adr/85-gunner-stations.md)). The room refuses a launch without a word, so each says why before the
// gunner pulls.

export interface LaunchFacts {
  /** Someone is flying: a pilot, or the autopilot of a gunner alone in the air. */
  pilot: boolean;
  rounds: number;
  /** One of this weapon from this aircraft is in the air. Only one flies at a time. */
  guiding: boolean;
  cooling: boolean;
}

export type LaunchState = 'ready' | 'guiding' | 'no-pilot' | 'empty' | 'cooling' | 'sky' | 'far';

/** Whether a pull of the trigger launches now, by the room's rules, and what stops it if not. */
export function launchState({ pilot, rounds, guiding, cooling }: LaunchFacts, struck: boolean, distance: number, reach: number): LaunchState {
  if (guiding) return 'guiding';
  if (!pilot) return 'no-pilot';
  if (rounds === 0) return 'empty';
  if (cooling) return 'cooling';
  if (!struck) return 'sky';
  return distance > reach ? 'far' : 'ready';
}

export type GlideState = 'ready' | 'flying' | 'safe' | 'no-pilot' | 'empty' | 'cooling' | 'searching';

/** The same for the glide bomb: `armed` is its lever, and `locked` says the room has a lock on a target. */
export function glideState({ pilot, rounds, guiding, cooling }: LaunchFacts, armed: boolean, locked: boolean): GlideState {
  if (guiding) return 'flying';
  if (!armed) return 'safe';
  if (!pilot) return 'no-pilot';
  if (rounds === 0) return 'empty';
  if (cooling) return 'cooling';
  return locked ? 'ready' : 'searching';
}

/** The stops of the scope's zoom. At 1 the picture frames the dot the same at any range. */
export const zoomStops = [0.5, 1, 2, 4] as const;
const middle = zoomStops.indexOf(1);

export class ScopeZoom {
  private stop = middle;

  get times() { return zoomStops[this.stop]; }

  /** Goes `step` stops in, or out when negative. Says whether the zoom changed. */
  turn(step: number) {
    const next = Math.min(zoomStops.length - 1, Math.max(0, this.stop + step));
    const changed = next !== this.stop;
    this.stop = next;
    return changed;
  }

  /** Where the stop is along the scale on the rim, from 0 to 1. */
  get along() { return this.stop / (zoomStops.length - 1); }

  /** One stop in, and from the closest back to the widest: a single key's way through them all. */
  cycle() { this.stop = (this.stop + 1) % zoomStops.length; }

  reset() { this.stop = middle; }
}
