import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, type BufferAttribute } from '@iwsdk/core';

// Letters are 20 pixels wide at the painted size, except the narrow digit 1.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? (value: string) => ({ width: value === '1' ? 10 : 20 }) : key in target ? target[key] : () => {},
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { Lettering } = await import('../src/client/lettering.ts');
const { GlareshieldStatus } = await import('../src/client/glareshield.ts');

function spread(sign: InstanceType<typeof Lettering>, from = 4) {
  const { geometry } = sign.mesh, { position } = geometry.attributes;
  const xs: number[] = [], ys: number[] = [];
  for (let i = from; i < geometry.drawRange.count / 6 * 4; i++) { xs.push(position.getX(i)); ys.push(position.getY(i)); }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.max(...ys), bottom: Math.min(...ys) };
}

test('firing never repaints or sends a picture', () => {
  const mount = new Group(), status = new GlareshieldStatus(mount);
  const text = { objective: 'TARGETS 0/3 · 0 PTS', weapons: 'GUN 320 · ROCKETS 8 · READY', weaponsLit: false, health: 'HEALTH 100%', healthAlarm: false };
  status.update(text);
  const { mesh } = status['weapons']['display'], letters = mesh.material.map!, uv = mesh.geometry.attributes.uv as BufferAttribute;
  assert.equal(status['health']['display'].mesh.material.map, letters, 'the plates share their letters');
  const painted = letters.version, sent = uv.version;
  for (let rounds = 319; rounds >= 0; rounds--) {
    text.weapons = `GUN ${rounds} · ROCKETS 8 · READY`;
    status.update(text);
  }
  assert.equal(letters.version, painted);
  assert.equal(uv.version, sent + 320, 'the count changes once a round');
  // Only the tiles in use are sent: two boxes and the letters, spaces aside.
  assert.deepEqual(uv.updateRanges, [{ start: 0, count: (2 + 'GUN0·ROCKETS8·READY'.length) * 4 * 2 }]);
});

test('letters stay inside the frame of every plate', () => {
  const status = new GlareshieldStatus(new Group());
  status.update({ objective: 'STOP THE COLUMN', weapons: 'GUN 9', weaponsLit: false, health: 'HEALTH 9%', healthAlarm: true });
  for (const plate of ['objective', 'weapons', 'health'] as const) {
    const { position } = status[plate]['display'].mesh.geometry.attributes;
    // The second box is the face inside the frame; the letters follow it.
    const face = Math.max(...[4, 5, 6, 7].map((i) => position.getY(i))), at = spread(status[plate]['display'], 8);
    assert.ok(at.top <= face && at.bottom >= -face, plate);
  }
});

test('a line is centred, and long text shrinks before it is squeezed', () => {
  const sign = new Lettering(400, 0.4, 80);
  const draw = (value: string) => { sign.clear(84); sign.box(0, 0, 400, 84, '#000000'); sign.line(value, 200, 42, 372, 44, 30, '#ffffff'); sign.show(); return spread(sign); };
  const short = draw('GUN');
  assert.ok(Math.abs(short.left + short.right) < 1e-6 && Math.abs(short.right - 0.030) < 1e-6);
  const medium = draw('A'.repeat(22)), long = draw('A'.repeat(60));
  for (const at of [medium, long]) assert.ok(at.left >= -0.1861 && at.right <= 0.1861, 'it stays on the sign');
  assert.ok(medium.top < short.top && long.top < medium.top, 'the letters shrink');
  assert.ok(Math.abs((long.top - long.bottom) / (short.top - short.bottom) - 30 / 44) < 1e-5, 'but not below the minimum');
});

test('a sign holds the longest text the game shows, and drops what does not fit', () => {
  const sign = new Lettering(512, 0.5, 6);
  sign.clear(60);
  sign.box(0, 0, 512, 60, '#172a30');
  sign.line('ABCDEFGHIJ', 256, 30, 480, 38, 28, '#ffffff');
  sign.show();
  assert.equal(sign.mesh.geometry.drawRange.count, 36);
});
