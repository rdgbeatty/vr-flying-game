import assert from 'node:assert/strict';
import { Room } from '../src/server/room.ts';
import { STEP } from '../src/shared/flight.ts';
import { maps } from '../src/shared/maps.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';

const room = new Room('0123456789', { plan: { mission: 'strike', aircraft: ['bulwark', 'bulwark'] } });
room.begin();
assert.ok(room.join('blue-pilot'));
assert.ok(room.join('orange-pilot'));
// Populate both gunners for the theater baseline. The current lobby has two player slots.
for (const id of ['blue', 'orange']) {
  const pilot = room.players.get(`${id}-pilot`)!;
  room.players.set(`${id}-gunner`, { ...pilot, seat: null });
  assert.equal(room.handle(`${id}-pilot`, { v, type: 'claim', seat: `${id}/pilot` }, 0), undefined);
  assert.equal(room.handle(`${id}-gunner`, { v, type: 'claim', seat: `${id}/observer` }, 0), undefined);
}

const strike = room['strike']!;
const targets = strike['targets'];
const target = targets[0];
targets.length = 0;
for (let i = 0; i < 80; i++) {
  targets.push({ ...target, definition: { ...target.definition, id: `unit-${i}` } });
}

const { runway } = maps.island;
let offset = -45;
const aircraft = [...room['aircraft'].values()];
for (const { state, config } of aircraft) {
  assert.ok(state.model === 'fixed-wing' && config.model === 'fixed-wing');
  state.position = [runway.x, runway.surface + config.aerodynamics.gearHeight, runway.z + offset];
  offset += 90;
  state.velocity = [0, 0, 0];
  state.aero.onRunway = true;
  state.throttle = state.power = 0;
}

const times: number[] = [];
let maxBytes = 0;
for (let frame = 0; frame < 11_000; frame++) {
  // Keep both aircraft inside the ten-second service interval through the measurement.
  if (frame % 300 === 0) for (const { service, weapons, crew } of aircraft) {
    service.ticks = 0;
    weapons!.gun = weapons!.bomb = 0;
    crew!.ammo.turret = crew!.ammo.seeker = crew!.ammo.glide = 0;
  }
  const start = performance.now();
  room.step(frame * STEP * 1000);
  const elapsed = performance.now() - start;
  if (frame >= 1000) {
    times.push(elapsed);
    maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(room.snapshot())));
  }
}
assert.ok(room.snapshot().aircraft.every(({ service }) => service && service.percent > 0));
times.sort((a, b) => a - b);
const percentile = (p: number) => times[Math.floor((times.length - 1) * p)].toFixed(4);
console.log(`Room step over ${times.length} ticks with two servicing aircraft, two crews and 80 targets`);
console.log(`Step p50 ${percentile(0.5)} ms · p95 ${percentile(0.95)} ms · largest JSON snapshot ${maxBytes} bytes`);
