import assert from 'node:assert/strict';
import { flyingRoom } from './rooms.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import type { HealthCursor } from '../src/server/objectives/scripted.ts';

const room = flyingRoom('0123456789', 'separate', 'runtime-practice', 'hard');
const pilots = ['blue', 'orange'];
const cursors: HealthCursor[] = pilots.map(() => ({ health: [] }));
for (const pilot of pilots) {
  room.join(pilot);
  assert.equal(room.handle(pilot, { v, type: 'claim', seat: pilot + '/pilot' }, 0), undefined);
}
const command = neutralFlight(0.52);
const steps: number[] = [], bytes: number[] = [];
let seq = 0;
let peakFlak = 0;
let { aircraft, strike } = room.snapshot();
for (let i = 0; i < 24000; i++) {
  const now = i * STEP * 1000;
  // Keep all thirty movers in motion and both pilots firing on each pass.
  if (i && i % 240 === 0) {
    assert.equal(room.handle('blue', { v, type: 'restart', seq: ++seq, run: strike!.run }, now), undefined);
    // Alternate the close pass with a pass across the edge of AA range to keep several shells airborne.
    if (i % 480 === 0) {
      room['aircraft'].get('blue')!.state.position = [440, 140, 140];
      room['aircraft'].get('orange')!.state.position = [476, 140, 140];
    }
    ({ aircraft, strike } = room.snapshot());
  }
  for (const { id, generation } of aircraft) {
    room.handle(id, { v, type: 'flight', seq: ++seq, generation, command, weapons: { gun: true, assist: true } }, now);
  }
  const start = performance.now();
  room.step(now);
  const duration = performance.now() - start;
  if (i >= 4000) steps.push(duration);
  if (i % 3 === 2) continue; // 20 Hz snapshots at 30 simulation ticks per second.
  for (const cursor of cursors) {
    const snapshot = room.snapshot(cursor);
    assert.equal(snapshot.strike!.theater!.groups.length, 6);
    assert.equal(snapshot.strike!.theater!.positions.length, 30);
    if (i >= 4000) {
      peakFlak = Math.max(peakFlak, snapshot.strike!.flak?.length ?? 0);
      bytes.push(Buffer.byteLength(JSON.stringify(snapshot)));
    }
  }
}
function report(values: number[], digits: number) {
  values.sort((a, b) => a - b);
  return [0.5, 0.95, 1].map(p => values[Math.floor((values.length - 1) * p)].toFixed(digits)).join(' / ');
}
assert.ok(peakFlak > 0);
console.log(`Two Trainer pilots firing, 50 static units, 30 moving, one Hard AA gun, ${peakFlak} flak shells at peak.`);
console.log('20,000 measured steps after 4,000 warm-up.');
console.log('Room.step ms (p50 / p95 / max):', report(steps, 4));
console.log('Full room JSON bytes per recipient (p50 / p95 / max):', report(bytes, 0));
