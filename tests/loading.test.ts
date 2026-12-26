import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from '@iwsdk/core';
import { FlightConnection } from '../src/client/connection.ts';
import { dress } from '../src/client/dress.ts';
import { patiently } from '../src/client/look-files.ts';
import { bakeRelief, blankRelief, chartLayers, shadeRelief } from '../src/client/map-model.ts';
import { trims } from '../src/look/trims.ts';

// Work that waits on the network or on a slow headset while a map loads (ADR 87).

test('a frozen page keeps a connection whose messages are still waiting, and drops a silent one', () => {
  let online = true, closed = 0;
  const connection = new FlightConnection(() => {}, (now) => { online = now; });
  const timers = globalThis.window;
  Object.assign(globalThis, { WebSocket: { OPEN: 1 }, window: { setTimeout: () => 0 } });
  const start = performance.now();
  Object.assign(connection, { online: true, lastHeard: start, socket: { readyState: 1, bufferedAmount: 0, send() {}, close() { closed++; } } });
  for (let now = start; now < start + 1000; now += 16) connection.service(now);
  // Seven seconds pass without a frame, then nothing arrives.
  connection.service(start + 8000);
  assert.equal(online, true, 'the first frame after a freeze waits for the messages in the queue');
  for (let now = start + 8016; now < start + 9900; now += 16) connection.service(now);
  assert.equal(online, true);
  for (let now = start + 9900; now < start + 10_200; now += 16) connection.service(now);
  assert.equal(online, false, 'silence after the catch-up time is a lost connection');
  assert.equal(closed, 1);
  Object.assign(globalThis, { window: timers });
});

test('a stalled or failed download is tried again, and given up on in the end', async () => {
  let asked = 0;
  assert.equal(await patiently(() => ++asked < 3 ? new Promise<string>(() => {}) : Promise.resolve('here'), 5, 1), 'here');
  assert.equal(asked, 3);
  asked = 0;
  await assert.rejects(patiently(() => { asked++; return Promise.reject(new Error('lost')); }, 5, 1), /lost/);
  assert.equal(asked, 4);
});

test('the chart shaded a little at a time matches one shaded at once', () => {
  const layers = chartLayers('island'), relief = blankRelief(layers), work = shadeRelief(relief, layers);
  let pauses = 0;
  while (!work.next().done) pauses++;
  assert.ok(pauses > relief.size, 'it pauses at least once a row');
  assert.deepEqual(relief.pixels, bakeRelief(layers).pixels);
});

test('a cockpit part dressed for one aircraft is dressed again for the next, without the parts that aircraft lacks', () => {
  const part = (name: string, role: string) => {
    const mesh = new Mesh(new PlaneGeometry(0.05, 0.05), new MeshBasicMaterial());
    mesh.name = name;
    mesh.material.userData.role = role;
    return mesh;
  };
  const shell = new Group(), shared = part('Shared', 'metal'), closed = part('Closed', 'metal'), open = part('Open', 'metal');
  shell.add(shared, closed, open);
  [shared, closed, open].forEach((mesh, i) => { mesh.position.x = i; });
  for (const board of [closed, open]) {
    board.visible = false;
    board.userData.dressed = true;
  }
  const corners = (mesh: Mesh) => mesh.geometry.getAttribute('position').count;
  const first = dress(shell, trims.trainer, { skip: [open] });
  shell.add(first);
  const second = dress(shell, trims.bulwark, { skip: [closed] });
  assert.equal(corners(first), 8, 'the shared part and the closed panel');
  assert.equal(corners(second), 8, 'the shared part and the open panel, and nothing of the first aircraft');
  assert.ok(![shared, closed, open].some((mesh) => mesh.visible), 'the plain parts stay hidden');
});
