import { plan } from './rooms.ts';
import { Room } from '../src/server/room.ts';
import { openLocalRunArchive } from '../src/server/local-run-archive.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';

const recording = process.env.FLIGHT_BENCH_RECORD ? openLocalRunArchive(':memory:', () => {}) : undefined;
const room = new Room('0123456789', { plan: plan('separate', 'strike'), archive: recording?.archive });
room.begin(0);
const pilots = ['blue', 'orange'];
for (const pilot of pilots) {
  room.join(pilot, 0);
  room.handle(pilot, { v, type: 'claim', seat: `${pilot}/pilot` }, 0);
}

const timings: number[] = [];
let archivePeak = 0;
const bytes: number[] = [];
const warmUp = 5000;
const command = neutralFlight(0.456);
let seq = 0;
for (let i = 0; i < warmUp + 20_000; i++) {
  const now = i * STEP * 1000;
  const phase = i % 190;
  if (phase === 0) room.handle('blue', { v, type: 'restart', seq: ++seq, run: room.snapshot().strike!.run }, now);
  const { aircraft } = room.snapshot();
  for (const { id, generation } of aircraft) {
    room.handle(id, { v, type: 'flight', seq: ++seq, generation, command, weapons: {
      gun: id === 'blue' ? phase < 43 || phase > 135 : phase > 160, assist: true,
    } }, now);
    if (id === 'orange' && phase === 140) room.handle(id, { v, type: 'drop', seq: ++seq, generation }, now);
  }
  const start = performance.now();
  room.step(now);
  const duration = performance.now() - start;
  if (recording) {
    const archiveStart = performance.now();
    recording.archive.advance(now);
    if (i >= warmUp) archivePeak = Math.max(archivePeak, performance.now() - archiveStart);
  }
  if (i >= warmUp) {
    timings.push(duration);
    bytes.push(Buffer.byteLength(JSON.stringify(room.snapshot())));
  }
}
timings.sort((a, b) => a - b);
bytes.sort((a, b) => a - b);
const percentile = (values: number[], p: number) => values[Math.floor((values.length - 1) * p)];
recording?.close();
console.log(`Two pilots, strike range, ${timings.length} measured steps, recording ${recording ? 'on' : 'off'}`);
console.log(`Step p50 ${percentile(timings, 0.5).toFixed(4)} ms · p95 ${percentile(timings, 0.95).toFixed(4)} ms`);
console.log(`Snapshot p50 ${percentile(bytes, 0.5)} bytes · p95 ${percentile(bytes, 0.95)} bytes · max ${bytes.at(-1)} bytes`);
if (recording) console.log(`Archive maintenance peak ${archivePeak.toFixed(4)} ms per pass`);
