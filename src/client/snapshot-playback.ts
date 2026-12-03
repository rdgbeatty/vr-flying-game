import { clamp, SIM_HZ } from '../shared/flight.ts';

const ticksPerMs = SIM_HZ / 1000;
const bufferTicks = SIM_HZ * 0.10;
const maxBacklog = SIM_HZ * 0.40;

interface Sample<T> { state: T; tick: number }

/** A short server-tick buffer shared by aircraft and flown weapons. */
export class SnapshotPlayback<T> {
  private readonly samples: Sample<T>[] = [];
  private playhead = 0;
  private renderedAt = 0;
  private buffering = true;
  alpha = 0;

  get latest() { return this.samples.at(-1)?.state; }
  /** The server tick, fractional, of the pose being shown. */
  get view() { return this.playhead; }
  get from() { return this.samples[0]?.state; }
  get to() { return this.samples[1]?.state ?? this.from; }

  clear() { this.samples.length = 0; }

  receive(state: T, tick: number, now: number, sameFlight: boolean) {
    const latest = this.samples.at(-1);
    if (!latest || !sameFlight || tick - this.playhead > maxBacklog) {
      this.clear();
      this.playhead = tick;
      this.renderedAt = now;
      this.buffering = true;
    } else if (tick <= latest.tick) return;
    this.samples.push({ state, tick });
  }

  advance(now: number) {
    const latest = this.samples.at(-1);
    if (!latest) return;
    const elapsed = Math.min(now - this.renderedAt, 100);
    this.renderedAt = now;
    const backlog = latest.tick - this.playhead;
    if (this.buffering) this.buffering = backlog < bufferTicks;
    if (!this.buffering) {
      // Packet timing can change the playback rate slightly, but never rewind the pose.
      const rate = clamp(1 + (backlog - bufferTicks) * 0.025, 0.90, 1.10);
      this.playhead = Math.min(latest.tick, this.playhead + elapsed * ticksPerMs * rate);
    }
    while (this.samples.length > 2 && this.samples[1].tick <= this.playhead) this.samples.shift();
    const [a, b] = this.samples;
    this.alpha = b ? clamp((this.playhead - a.tick) / (b.tick - a.tick), 0, 1) : 0;
  }
}
