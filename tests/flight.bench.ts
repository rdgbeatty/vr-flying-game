import { Room } from '../src/server/room.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';

const room = new Room('0123456789', 'separate');
const left = { ...neutralFlight(0.52), roll: -0.48, pitch: 0.20 };
const right = { ...neutralFlight(0.51), roll: 0.48, pitch: 0.20 };
for (const pilot of ['blue', 'orange']) {
  room.join(pilot);
  room.handle(pilot, { v, type: 'claim', seat: `${pilot}/pilot` }, 0);
}

const warmUp = 5000;
const samples: number[] = [];
for (let seq = 0; seq < warmUp + 20_000; seq++) {
  const now = seq * STEP * 1000;
  const [blue, orange] = room.snapshot().aircraft;
  room.handle('blue', { v, type: 'flight', seq, generation: blue.generation, command: left }, now);
  room.handle('orange', { v, type: 'flight', seq, generation: orange.generation, command: right }, now);
  const start = performance.now();
  room.step(now);
  if (seq >= warmUp) samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
const percentile = (p: number) => samples[Math.floor((samples.length - 1) * p)].toFixed(4);
console.log(`Two fixed-wing aircraft, ${samples.length} server steps, excluding input and snapshot work`);
console.log(`p50 ${percentile(0.5)} ms · p95 ${percentile(0.95)} ms · p99 ${percentile(0.99)} ms`);
