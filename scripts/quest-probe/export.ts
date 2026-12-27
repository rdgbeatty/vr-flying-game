// One row per settled phase, using the same timing rules for old and new reports.
import { readFileSync } from 'node:fs';
import { checkBeat, flightWindows, type FlightBeat, type Metrics } from './measure.ts';

interface Sample extends FlightBeat {
  timerGap?: number; taskMs?: number; replayPeak?: number;
  severe?: number; misses?: number; before?: number; work?: number; after?: number;
  gunUploads?: number; labelUploads?: number;
  min?: number; max?: number; total?: number; gaps?: number; moving?: number; movingGaps?: number;
  worst?: number; lost?: number; found?: number; inView?: number; z?: number;
  received?: number; events?: number; altUploads?: number; speedUploads?: number; changes?: number; pixels?: number;
}
interface Report {
  completed: boolean; smoke: boolean; cleanupErrors: string[]; metrics: Metrics[];
  runs: { beats: Sample[]; build: string; aircraft?: string }[];
}

let launch = 0;
for (const path of process.argv.slice(2)) {
  const report: Report = JSON.parse(readFileSync(path, 'utf8'));
  if (report.smoke || !report.completed || report.cleanupErrors.length) throw new Error('Check flight report and cleanup');
  for (const { beats, build, aircraft = 'bulwark' } of report.runs) {
    ++launch;
    beats.forEach((beat, i) => checkBeat(beat, build, 0, true, beats[i - 1]));
    const order = beats.filter(b => b.seconds === 0).slice(0, -1).map(b => b.mode);
    if (!order.length || order.length !== beats.at(-1)?.index) throw new Error('Missing phase');
    for (const stats of flightWindows(beats, report.metrics, order)) {
      const window = beats.filter(b => b.index === stats.index && b.seconds >= 3);
      const first = window[0], last = window.at(-1)!;
      const elapsed = window.slice(1);
      const sum = (key: 'severe'|'misses'|'gaps'|'total'|'moving'|'movingGaps'|'lost'|'found'|'inView') =>
        first[key] === undefined ? null : elapsed.reduce((n, b) => n + b[key]!, 0);
      const delta = (key: 'gunUploads'|'labelUploads'|'altUploads'|'speedUploads'|'changes'|'received'|'events'|'z') =>
        first[key] === undefined ? null : last[key]! - first[key]!;
      const peak = elapsed.reduce((a, b) => (a.worst ?? 0) > (b.worst ?? 0) ? a : b);
      const row = {
        launch, ...stats, pixels: first.pixels, altUploads: delta('altUploads'), speedUploads: delta('speedUploads'),
        changes: delta('changes'), snapshots: delta('received'), events: delta('events'), deltaZ: delta('z'),
        minYaw: first.min === undefined ? null : Math.min(...elapsed.map(b => b.min!)),
        maxYaw: first.max === undefined ? null : Math.max(...elapsed.map(b => b.max!)),
        total: sum('total'), gaps: sum('gaps'), moving: sum('moving'), movingGaps: sum('movingGaps'),
        worst: first.worst === undefined ? null : Math.max(...elapsed.map(b => b.worst!)),
        timerGap: peak.timerGap, taskMs: peak.taskMs, replayPeak: peak.replayPeak,
        severe: sum('severe'), misses: sum('misses'), before: peak.before, work: peak.work, after: peak.after,
        gunUploads: delta('gunUploads'), labelUploads: delta('labelUploads'),
        lost: sum('lost'), found: sum('found'), inView: sum('inView'), aircraft,
      };
      if (launch === 1 && !stats.index) console.log(Object.keys(row).join(','));
      console.log(Object.values(row).map(n => typeof n === 'number' ? +n.toFixed(4) : n).join(','));
    }
  }
}
