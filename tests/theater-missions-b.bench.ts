import assert from 'node:assert/strict';
import { flyingRoom } from './rooms.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { maps } from '../src/shared/maps.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import type { HealthCursor } from '../src/server/objectives/scripted.ts';

const activity = 'interdiction';
const { theater, map } = mission(activity);
const batteries = theater!.units.filter(unit => unit.behavior.kind === 'aa');
const room = flyingRoom('0123456789', 'separate', activity, 'hard');
const pilots = ['blue', 'orange'];
const cursors: HealthCursor[] = pilots.map(() => ({ health: [] }));
for (const pilot of pilots) {
  room.join(pilot);
  assert.equal(room.handle(pilot, { v, type: 'claim', seat: pilot + '/pilot' }, 0), undefined);
}

const command = neutralFlight(0.52);
const steps: number[] = [];
const bytes: number[][] = pilots.map(() => []);
const terrain = maps[map].terrain;
let seq = 0, peakFlak = 0, bothFiring = 0;
let { aircraft, strike } = room.snapshot();
for (let i = 0; i < 24000; i++) {
  const now = i * STEP * 1000;
  // Keep every unit active and replenish ammunition. Start each pilot on a pass near a different battery.
  if (i % 240 === 0) {
    if (i) assert.equal(room.handle('blue', { v, type: 'restart', seq: ++seq, run: strike!.run }, now), undefined);
    pilots.forEach((id, index) => {
      const battery = batteries[(i % 480 === 0 ? 0 : 2) + index];
      const x = battery.position[0] + 95;
      const z = battery.position[2] + (i % 480 === 0 ? 420 : 560);
      const position: Vec3 = [x, terrain.heightAt(x, z) + 105, z];
      room['aircraft'].get(id)!.state.position = position;
    });
    ({ aircraft, strike } = room.snapshot());
  }
  for (const { id, generation } of aircraft) {
    assert.equal(room.handle(id, { v, type: 'flight', seq: ++seq, generation, command, weapons: { gun: true, assist: true } }, now), undefined);
  }
  const start = performance.now();
  room.step(now);
  const duration = performance.now() - start;
  if (i >= 4000) steps.push(duration);
  if (i % 3 === 2) continue;
  for (const [index, cursor] of cursors.entries()) {
    const snapshot = room.snapshot(cursor);
    const { theater, events, flak } = snapshot.strike!;
    assert.equal(theater!.groups.length, 2);
    assert.equal(theater!.positions.length, 20);
    if (i >= 4000) {
      peakFlak = Math.max(peakFlak, flak?.length ?? 0);
      bytes[index].push(Buffer.byteLength(JSON.stringify(snapshot)));
      if (index === 0 && pilots.every(id => events.some(event => event.kind === 'gun' && event.aircraftId === id))) bothFiring++;
    }
  }
}
function report(values: number[], digits: number) {
  values.sort((a, b) => a - b);
  return [0.5, 0.95, 1].map(p => values[Math.floor((values.length - 1) * p)].toFixed(digits)).join(' / ');
}
assert.ok(peakFlak > 0 && bothFiring > 0);
console.log(`Two Trainer pilots firing, 20 moving vehicles, 4 Hard AA guns, ${peakFlak} flak shells at peak.`);
console.log('20,000 measured steps after 4,000 warm-up.');
console.log('Room.step ms (p50 / p95 / max):', report(steps, 4));
for (const [index, id] of pilots.entries()) {
  console.log(`Full room JSON bytes for ${id} (p50 / p95 / max):`, report(bytes[index], 0));
}
