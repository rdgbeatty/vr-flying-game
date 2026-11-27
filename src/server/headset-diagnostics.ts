import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import { dirname } from 'node:path';
import type { Layout, SeatRole } from '../shared/aircraft.ts';
import type { HeadsetReport } from '../shared/protocol.ts';
import type { Activity } from '../shared/strike.ts';

export const HEADSET_REPORT_MIN_INTERVAL_MS = 8000;
const SERVER_WINDOW_SECONDS = 10;
const round = (value: number) => Math.round(value * 100) / 100;

interface HeadsetContext {
  headset: string;
  layout: Layout;
  mission: Activity;
  seat: SeatRole;
  players: number;
}

export class HeadsetDiagnostics {
  private readonly buckets = Array.from({ length: SERVER_WINDOW_SECONDS }, () => ({
    second: -1, peakMs: 0, stalls: 0, droppedMs: 0,
  }));
  private log?: WriteStream;

  constructor(path: string) {
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const stream = createWriteStream(path, { flags: 'a', mode: 0o600 });
      stream.on('error', (error) => {
        console.warn(`Headset diagnostics file unavailable: ${error.message}`);
        this.log = undefined;
      });
      this.log = stream;
      console.info(`Headset diagnostics: ${path}`);
    } catch (error) {
      console.warn(`Headset diagnostics file unavailable: ${String(error)}`);
    }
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
    const fps = round(report.frames * 1000 / report.windowMs);
    if (this.log?.writable && !this.log.writableNeedDrain) {
      this.log.write(JSON.stringify({
        time: new Date().toISOString(),
        ...context,
        ...report,
        windowMs: round(report.windowMs),
        fps,
        p95Ms: round(report.p95Ms),
        peakMs: round(report.peakMs),
        rttMs: report.rttMs === null ? null : round(report.rttMs),
        server: {
          peakTimerGapMs: round(peakTimerGapMs),
          stalls,
          droppedSimulationMs: round(droppedSimulationMs),
        },
      }) + '\n');
    }
    if (headline) {
      const refresh = report.refreshHz === null ? 'unknown refresh' : `${Math.round(report.refreshHz)} Hz`;
      const rtt = report.rttMs === null ? 'unknown RTT' : `${round(report.rttMs)} ms RTT`;
      console.info(`[headset ${context.headset}] ${report.runtime} ${context.mission}/${context.seat} | ${fps} FPS at ${refresh}, ${report.renderScale}× | p95 ${round(report.p95Ms)} ms, peak ${round(report.peakMs)} ms, ${report.slowFrames} slow | ${rtt} | ${stalls} server stalls`);
    }
  }

  close() {
    this.log?.end();
  }
}
