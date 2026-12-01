import type { HeadsetFrameReport } from '../shared/protocol.ts';
import { FrameWorkTiming } from './frame-work-timing.ts';

const reportDurationMs = 10_000;
const maxReportDurationMs = 30_000;

export class FrameTiming {
  readonly work = new FrameWorkTiming();
  fps = 0;
  frameMs = 0;
  longestMs = 0;
  slowFrames = 0;
  targetHz = 72;
  private previous = 0;
  private elapsed = 0;
  private count = 0;
  private longest = 0;
  private slow = 0;
  private readonly frameBuckets = new Uint32Array(1001);
  private reportElapsed = 0;
  private reportFrames = 0;
  private reportPeak = 0;
  private reportSlow = 0;

  reset(targetHz: number) {
    this.targetHz = targetHz;
    this.fps = this.frameMs = this.longestMs = this.slowFrames = 0;
    this.pause();
  }

  pause() {
    this.work.enabled = false;
    this.previous = this.elapsed = this.count = this.longest = this.slow = 0;
    this.clearReport();
  }

  sample(now: number, reportHeadset = false) {
    this.work.enabled = reportHeadset;
    if (!reportHeadset) this.clearReport();
    const gap = now - this.previous;
    const first = this.previous === 0;
    this.previous = now;
    if (first || gap <= 0) return;
    const slow = gap > 1500 / this.targetHz;
    const report = reportHeadset ? this.collectReport(gap, slow) : undefined;
    this.elapsed += gap;
    this.count++;
    this.longest = Math.max(this.longest, gap);
    if (slow) this.slow++;
    if (this.elapsed >= 1000) {
      this.fps = 1000 * this.count / this.elapsed;
      this.frameMs = this.elapsed / this.count;
      this.longestMs = this.longest;
      this.slowFrames = this.slow;
      this.elapsed = this.count = this.longest = this.slow = 0;
    }
    return report;
  }

  private collectReport(gap: number, slow: boolean): HeadsetFrameReport | undefined {
    if (gap + this.reportElapsed > maxReportDurationMs) {
      this.clearReport();
      return;
    }
    this.reportElapsed += gap;
    this.reportFrames++;
    if (slow) this.reportSlow++;
    this.reportPeak = Math.max(this.reportPeak, gap);
    const overflow = this.frameBuckets.length - 1;
    this.frameBuckets[Math.min(Math.ceil(gap), overflow)]++;
    if (this.reportElapsed < reportDurationMs) return;

    let rank = Math.ceil(this.reportFrames * 0.95);
    let percentile = 0;
    while (percentile < overflow && (rank -= this.frameBuckets[percentile]) > 0) percentile++;
    const report = {
      windowMs: this.reportElapsed,
      frames: this.reportFrames,
      // The last bucket covers any interval of a second or longer.
      p95Ms: percentile === overflow ? this.reportPeak : Math.min(percentile, this.reportPeak),
      peakMs: this.reportPeak,
      slowFrames: this.reportSlow,
      work: this.work.summary(),
    };
    this.clearReport();
    return report;
  }

  private clearReport() {
    this.work.clear();
    if (!this.reportFrames) return;
    this.frameBuckets.fill(0);
    this.reportElapsed = this.reportFrames = this.reportPeak = this.reportSlow = 0;
  }
}
