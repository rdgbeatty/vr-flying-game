import { Room } from '../src/server/room.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';

const room = new Room('0123456789', 'separate', 'strike');
const pilots = ['blue', 'orange'];
for (const pilot of pilots) {
  room.join(pilot);
  room.handle(pilot, { v, type: 'claim', seat: `${pilot}/pilot` }, 0);
}

const timings: number[] = [];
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
  if (i >= warmUp) {
    timings.push(duration);
    bytes.push(Buffer.byteLength(JSON.stringify(room.snapshot())));
  }
}
timings.sort((a, b) => a - b);
bytes.sort((a, b) => a - b);
const percentile = (values: number[], p: number) => values[Math.floor((values.length - 1) * p)];
console.log(`Two pilots, strike range, ${timings.length} measured steps`);
console.log(`Step p50 ${percentile(timings, 0.5).toFixed(4)} ms · p95 ${percentile(timings, 0.95).toFixed(4)} ms`);
console.log(`Snapshot p50 ${percentile(bytes, 0.5)} bytes · p95 ${percentile(bytes, 0.95)} bytes`);
