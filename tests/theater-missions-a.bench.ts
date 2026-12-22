// `MISSIONS=<id>,<id>` picks other missions, such as the Veteran ones (ADR 64), and lets several runs share the work.
// Server cost of the task 9.8 missions (the $0 hosting rule): Room.step time and snapshot bytes per recipient, with two
// aircraft firing and, for close support, search and the Veteran missions, every group spawned at once as the worst case.
import assert from 'node:assert/strict';
import { flyingRoom } from './rooms.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import type { HealthCursor } from '../src/server/objectives/scripted.ts';
import { mission, standardMission, type Activity } from '../src/shared/missions/catalog.ts';
import { maps } from '../src/shared/maps.ts';

const terrain = maps['hollow-coast'].terrain;

function report(values: number[], digits: number) {
  values.sort((a, b) => a - b);
  const at = (q: number) => values[Math.min(values.length - 1, Math.floor(q * values.length))].toFixed(digits);
  return `${at(0.5)} / ${at(0.95)} / ${values[values.length - 1].toFixed(digits)}`;
}

for (const id of (process.env.MISSIONS?.split(',') ?? ['theater-strike', 'valley-run', 'close-support', 'search']) as Activity[]) {
  const room = flyingRoom('0123456789', 'separate', id);
  const pilots = ['blue', 'orange'];
  const cursors: HealthCursor[] = pilots.map(() => ({ health: [] }));
  for (const pilot of pilots) {
    room.join(pilot);
    assert.equal(room.handle(pilot, { v, type: 'claim', seat: pilot + '/pilot' }, 0), undefined);
  }
  const objective = room['strike']!['objective'] as unknown as { spawn(group: string): void };
  if (['close-support', 'search'].includes(standardMission(id)) || id.startsWith('veteran')) for (const group of Object.keys(mission(id).theater!.groups)) objective.spawn(group);
  const command = neutralFlight(0.52);
  const steps: number[] = [], bytes: number[] = [];
  let seq = 0, live = 0;
  const { aircraft } = room.snapshot();
  // Hold both aircraft over the mission's busiest site, inside AA range, and keep them alive so the run never ends.
  const busy = ({ 'theater-strike': [390, -1810], 'valley-run': [3800, -3600], 'close-support': [-400, 2200], search: [-4300, -2950],
    'north-field-raid': [-1900, -4150], 'coast-escort': [-1900, 1650], interdiction: [1250, -4350], intercept: [-3950, -900],
    'supply-run': [700, -1250] } as Record<string, number[]>)[standardMission(id)];
  const crafts = [...room['aircraft'].values()] as { state: { position: number[]; velocity: number[] }; health: number; config: { health: number } }[];
  for (let i = 0; i < 14000; i++) {
    const now = i * STEP * 1000;
    if (i % 120 === 0) crafts.forEach((craft, k) => {
      craft.state.position = [busy[0] + k * 40, terrain.heightAt(busy[0], busy[1] + 300) + 250, busy[1] + 300];
    });
    for (const craft of crafts) craft.health = craft.config.health;
    for (const asset of (objective as unknown as { assets: Map<string, { health: number }> }).assets.values()) asset.health = 1e6;
    for (const { id: craft, generation } of aircraft) {
      room.handle(craft, { v, type: 'flight', seq: ++seq, generation, command, weapons: { gun: true, assist: true } }, now);
    }
    const start = performance.now();
    room.step(now);
    if (i >= 2000) steps.push(performance.now() - start);
    if (i % 3 === 2) continue;
    for (const cursor of cursors) {
      const snapshot = room.snapshot(cursor);
      if (i >= 2000) bytes.push(Buffer.byteLength(JSON.stringify(snapshot)));
      live = Math.max(live, snapshot.strike?.theater?.groups.length ?? 0);
    }
  }
  assert.equal(room.snapshot().phase, 'flying', `${id} still flying`);
  console.log(`${id}: ${mission(id).theater!.units.length} units, up to ${live} groups live. ` +
    `Room.step ${report(steps, 4)} ms; snapshot ${report(bytes, 0)} bytes (p50 / p95 / max)`);
}
