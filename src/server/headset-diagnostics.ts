import type { RunSummary } from '../shared/run-stats.ts';
import { missionRunLog } from './run-archive.ts';
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import { dirname } from 'node:path';
import { HeadsetTiming } from './headset-timing.ts';

export class HeadsetDiagnostics extends HeadsetTiming {
  private log?: WriteStream;

  constructor(path: string) {
    super((entry, headline) => {
      if (this.log?.writable && !this.log.writableNeedDrain) this.log.write(JSON.stringify(entry) + '\n');
      if (headline) {
        const refresh = entry.refreshHz === null ? 'unknown refresh' : `${Math.round(entry.refreshHz)} Hz`;
        const rtt = entry.rttMs === null ? 'unknown RTT' : `${entry.rttMs} ms RTT`;
        const scene = entry.work?.scene;
        const draws = scene ? ` | ${scene.drawCalls.p50}–${scene.drawCalls.peak} draws, ${scene.textureUploads} uploads, ${scene.programLinks} links` : '';
        const gpu = entry.work?.gpuTimer ? ` | GPU timer ${entry.work.gpuTimer}` : '';
        console.info(`[headset ${entry.headset}] ${entry.runtime} ${entry.mission}/${entry.seat} | ${entry.fps} FPS at ${refresh}, ${entry.renderScale}× | p95 ${entry.p95Ms} ms, peak ${entry.peakMs} ms, ${entry.slowFrames} slow | ${rtt} | ${entry.server.stalls} server stalls${draws}${gpu}`);
      }
    });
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

  missionRun(summary: RunSummary) {
    if (this.log?.writable) this.log.write(JSON.stringify(missionRunLog(summary)) + '\n');
  }

  close() {
    this.log?.end();
  }
}
