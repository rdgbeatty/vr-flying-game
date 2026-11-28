import type { SeatRole } from '../shared/aircraft.ts';
import type { Layout } from '../shared/layouts.ts';
import type { HeadsetReport } from '../shared/protocol.ts';
import type { Activity } from '../shared/strike.ts';

export const HEADSET_REPORT_MIN_INTERVAL_MS = 8000;

export interface HeadsetContext {
  headset: string;
  layout: Layout;
  mission: Activity;
  seat: SeatRole;
  players: number;
}

export interface FlightDiagnostics {
  scheduler(now: number, gapMs: number, droppedMs: number): void;
  write(now: number, context: HeadsetContext, report: HeadsetReport, headline: boolean): void;
}

const SERVER_WINDOW_SECONDS = 10;
const round = (value: number) => Math.round(value * 100) / 100;

type HeadsetLog = HeadsetContext & HeadsetReport & {
  time: string;
  fps: number;
  server: { peakTimerGapMs: number; stalls: number; droppedSimulationMs: number };
};

export class HeadsetTiming implements FlightDiagnostics {
  private readonly emit: (entry: HeadsetLog, headline: boolean) => void;
  private readonly buckets = Array.from({ length: SERVER_WINDOW_SECONDS }, () => ({
    second: -1, peakMs: 0, stalls: 0, droppedMs: 0,
  }));

  constructor(emit: (entry: HeadsetLog, headline: boolean) => void) {
    this.emit = emit;
  }

  scheduler(now: number, gapMs: number, droppedMs: number) {
    const second = Math.floor(now / 1000);
    const bucket = this.buckets[second % this.buckets.length];
    if (bucket.second !== second) {
      bucket.second = second;
      bucket.peakMs = bucket.stalls = bucket.droppedMs = 0;
    }
    bucket.peakMs = Math.max(bucket.peakMs, gapMs);
    if (gapMs >= 50) bucket.stalls++;
    bucket.droppedMs += droppedMs;
  }

  write(now: number, context: HeadsetContext, report: HeadsetReport, headline: boolean) {
    const firstSecond = Math.max(0, Math.floor(now / 1000) - SERVER_WINDOW_SECONDS + 1);
    let peakTimerGapMs = 0;
    let stalls = 0;
    let droppedSimulationMs = 0;
    for (const bucket of this.buckets) {
      if (bucket.second < firstSecond) continue;
      peakTimerGapMs = Math.max(peakTimerGapMs, bucket.peakMs);
      stalls += bucket.stalls;
      droppedSimulationMs += bucket.droppedMs;
    }
    this.emit({
      time: new Date().toISOString(),
      ...context,
      ...report,
      windowMs: round(report.windowMs),
      fps: round(report.frames * 1000 / report.windowMs),
      p95Ms: round(report.p95Ms),
      peakMs: round(report.peakMs),
      rttMs: report.rttMs === null ? null : round(report.rttMs),
      server: {
        peakTimerGapMs: round(peakTimerGapMs),
        stalls,
        droppedSimulationMs: round(droppedSimulationMs),
      },
    }, headline);
  }
}
