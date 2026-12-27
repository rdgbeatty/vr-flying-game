// What late frames have in common: node --experimental-strip-types scripts/quest-probe/late-frames.ts REPORT_PATH
import { readFileSync } from 'node:fs';
import type { FlightBeat } from './measure.ts';

interface Traced extends FlightBeat { trace: number[][]; names: string[] }
const report: { runs: { aircraft?: string; beats: Traced[] }[] } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
/** A frame is late if it took over 20 ms, and work may delay its own frame or either of the next two. */
const late = (frame: number[] | undefined) => frame !== undefined && frame[0] > 200, reach = 2;

for (const { aircraft, beats } of report.runs) {
  if (!beats.at(-1)?.names) continue;
  const last = beats.at(-1)?.index ?? 0;
  const windows = Array.from({ length: last }, (_, index) => beats.filter((beat) => beat.index === index && beat.seconds >= 3))
    .filter((window) => window.length === 12);
  console.log(`\n${aircraft}`);
  console.table(windows.map((window) => {
    const frames = window.flatMap((beat) => beat.trace), median = (at: number) => frames.map((frame) => frame[at]).sort((a, b) => a - b)[frames.length >> 1] / 10;
    return { mode: window[0].mode, frames: frames.length, late: frames.filter(late).length, worst: Math.max(...frames.map((frame) => frame[0])) / 10,
      update: median(2), render: median(3), bufferKB: frames.reduce((sum, frame) => sum + frame[4], 0) / frames.length | 0 };
  }));
  const names = beats.at(-1)!.names, frames = windows.filter((window) => window[0].mode === 'combat').flatMap((window) => window.flatMap((beat) => beat.trace));
  const followed = (i: number) => { for (let k = 0; k <= reach; k++) if (late(frames[i + k])) return true; return false; };
  const rows = names.map((name, at) => {
    const having = frames.flatMap((frame, i) => frame.indexOf(at, 6) >= 0 ? [i] : []), without = frames.flatMap((frame, i) => frame.indexOf(at, 6) < 0 ? [i] : []);
    const share = (list: number[]) => list.length ? Math.round(100 * list.filter(followed).length / list.length) : 0;
    return { work: name, frames: having.length, 'late after, %': share(having), 'late otherwise, %': share(without) };
  });
  console.table(rows.filter((row) => row.frames).sort((a, b) => b['late after, %'] - a['late after, %']));
}
