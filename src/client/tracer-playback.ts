import { SIM_HZ } from '../shared/flight.ts';
import type { StrikeEvent, StrikeSnapshot } from '../shared/strike.ts';
import { tracerSpeed, tracerStart } from '../shared/weapons.ts';

/** A new mission can restart event numbering without a briefing snapshot in between. */
export class EventCursor {
  private last = 0;

  begin(previous: StrikeSnapshot | undefined, next: StrikeSnapshot) {
    // Suppress history on joining mid-flight, but keep the first batch of a new run.
    if (!previous) this.last = next.events.at(-1)?.id ?? 0;
    else if (previous.run !== next.run || previous.activity !== next.activity) this.last = 0;
  }

  accept(event: StrikeEvent, tick: number) {
    if (event.id <= this.last) return false;
    this.last = event.id;
    return tick - event.tick <= 12;
  }
}

/** Reused per effect. All distances are measured along the original world-space line. */
export class TracerPlayback {
  private event!: StrikeEvent;
  private distance = 0;
  private drawn = false;
  private ended = false;
  tail = 0;
  front = 0;

  launch(event: StrikeEvent, distance: number) {
    this.event = event;
    this.distance = distance;
    this.drawn = this.ended = false;
  }

  finish(distance: number) {
    this.distance = Math.min(this.distance, distance);
    this.ended = true;
  }

  /** Keep a final clipped streak for one frame if the entire flight fell between frames. */
  sample(tick: number, view?: number) {
    const e = this.event;
    const age = e.fired === undefined ? tick - e.tick : (view ?? tick - SIM_HZ * 0.1) - e.fired;
    const head = age * (e.speed ?? tracerSpeed) / SIM_HZ;
    const length = e.kind === 'burst' ? 9 : 5;
    const start = e.kind === 'asset-fire' ? 0 : Math.min(tracerStart, this.distance / 2);
    if (this.distance <= 0 || (this.drawn && (this.ended || head - length >= this.distance))) return false;
    this.front = this.ended ? this.distance : Math.min(this.distance, head);
    this.tail = Math.max(start, (this.drawn ? head : this.front) - length);
    if (this.front > this.tail) this.drawn = true;
    return true;
  }
}
