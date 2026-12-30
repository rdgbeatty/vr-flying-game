import assert from 'node:assert/strict';
import { trims } from '../src/look/trims.ts';
import { test } from 'node:test';
import { Group, Vector3, type BufferAttribute } from '@iwsdk/core';

// Letters are 20 pixels wide at the painted size, except the narrow digit 1.
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, key) => key === 'measureText' ? (value: string) => ({ width: value === '1' ? 10 : 20 }) : key in target ? target[key] : () => ({ addColorStop() {} }),
  set: (target, key, value) => { target[key] = value; return true; },
});
Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
const { Lettering } = await import('../src/client/lettering.ts');
const { GlareshieldStatus } = await import('../src/client/glareshield.ts');
const { InstrumentPanel } = await import('../src/client/instruments.ts');
const { WaypointLabel } = await import('../src/client/strike-view.ts');
const { ScopeReadout } = await import('../src/client/scope-readout.ts');
const { SeekerEye } = await import('../src/client/seeker-eye.ts');
const { seekerEye } = await import('../src/scene-assets/seeker-eye.scene-asset.ts');
const { RangeBar } = await import('../src/client/range-bar.ts');
const { AimGlass } = await import('../src/client/aim-glass.ts');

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

test('flak warnings, hits and rolling never send a picture', () => {
  const panel = new InstrumentPanel(new Group()), sign = panel['annunciator'], letters = sign.mesh.material.map!;
  const { uMap, uCard, uTurn } = panel['attitude']['face'].material.uniforms;
  const pictures = [letters, uMap.value, uCard.value], sent = pictures.map((picture) => picture.version);
  const tiles = new Set<number>();
  for (const cue of [{ text: 'FLAK REAR RIGHT', warning: true }, { text: 'HIT CONFIRMED', warning: false }, { text: 'LEAVING FLIGHT AREA', warning: true }]) {
    panel.setCue(cue);
    tiles.add(sign.mesh.geometry.drawRange.count / 6);
  }
  // Two boxes and the letters of each cue.
  assert.deepEqual([...tiles], ['FLAKREARRIGHT', 'HITCONFIRMED', 'LEAVINGFLIGHTAREA'].map((cue) => cue.length + 2));
  panel['attitude'].update(0.2, Math.PI / 2, 90, false);
  assert.ok(Math.abs(uTurn.value.y - 384) < 1e-9 && Math.abs(uTurn.value.z - 91) < 1e-9, 'the shader turns the horizon');
  assert.deepEqual(pictures.map((picture) => picture.version), sent);
});

test('the mode and the power stand on the face of the panel, not on the divider', () => {
  const panel = new InstrumentPanel(new Group());
  panel['mode'] = 'DIRECT';
  panel['power'] = '46% PWR';
  panel['drawAnnunciator']();
  const { paper } = panel['annunciator'].mesh.geometry.attributes, tone = (tile: number) => paper.getX(tile * 4).toFixed(3);
  const letters = 'DIRECT46%PWR'.length;
  // The frame, the face, the letters and the divider.
  for (let tile = 2; tile < 2 + letters; tile++) assert.equal(tone(tile), tone(1));
  assert.notEqual(tone(2 + letters), tone(1));
});

test('the waypoint label changes its distance without sending a picture', () => {
  const label = new WaypointLabel(), waypoint = { x: 0, z: 0, y: 0, label: 'Table bunkers', objective: 'Destroy' };
  label.update(waypoint as Parameters<typeof label.update>[0], 3000, 0);
  const { map } = label.sprite.material, sent = map!.version, uv = label.sprite.geometry.attributes.uv as BufferAttribute, first = uv.version;
  for (let metres = 2990; metres > 100; metres -= 10) label.update(waypoint as Parameters<typeof label.update>[0], metres, 0);
  assert.equal(map!.version, sent);
  assert.ok(uv.version > first + 100);
  // Every border is drawn before every letter, so no border covers its neighbour's letter.
  const paper = label.sprite.geometry.attributes.paper, count = 'TABLEBUNKERS'.length;
  const red = Array.from({ length: count * 2 }, (_, tile) => paper.getX(tile * 4));
  assert.deepEqual(red, [...Array(count).fill(0), ...Array(count).fill(1)]);
});

test('the laser scope\'s glass redraws only when its words change, and never sends a picture', () => {
  const readout = new ScopeReadout(), { mesh } = readout, letters = mesh.material.map!, uv = mesh.geometry.attributes.uv as BufferAttribute;
  const painted = letters.version, tiles = () => mesh.geometry.drawRange.count / 6;
  const outlined = (text: string) => 2 * text.replaceAll(' ', '').length;
  readout.show('ready', false, 312, false, 1);
  assert.equal(tiles(), outlined('310 m'), 'a launch that will go needs no words: the trigger is lit');
  const sent = uv.version;
  readout.show('ready', false, 308, false, 1);
  assert.equal(uv.version, sent, 'within the same 10 m');
  readout.show('far', true, 900, false, 1);
  assert.equal(tiles(), outlined('LIMIT' + '900 m'), 'at the rim it says LIMIT');
  readout.show('far', true, 900, true, 1);
  assert.equal(tiles(), outlined('TOO FAR' + '900 m'), 'until a pull of the trigger asks why');
  for (const state of ['guiding', 'no-pilot', 'empty', 'cooling', 'sky', 'far'] as const) {
    for (let distance = 0; distance < 2000; distance += 90) readout.show(state, false, distance, false, 1);
  }
  assert.equal(letters.version, painted, 'every letter was painted before the flight');
});

test('the Seeker redraws its words only when they change, and never sends a picture', () => {
  const eye = new SeekerEye(undefined as never, seekerEye.clone(), trims.bulwark), yoke = new Group(), cockpit = new Group().add(yoke);
  const { mesh } = eye['sign'], letters = mesh.material.map!, uv = mesh.geometry.attributes.uv as BufferAttribute;
  const facts = { pilot: true, rounds: 3, cooling: false }, frame = 1 / 72, guns = new Vector3(0, 0, -1);
  const lock = { ray: [0, 0, 0, 0, 0, -1000] as [number, number, number, number, number, number], target: 'west-1' };
  const sight = { at: new Vector3(0, 0, -400), distance: 400, name: 'TRUCK' };
  const show = (tick: number, seeker?: typeof lock & { locked?: true }) => eye.show(frame, facts, seeker, tick, guns, sight);
  show(0, { ...lock, locked: true });
  assert.equal(eye.ready, false, 'a shut eye launches nothing');
  eye.haul.send(true);
  for (let i = 0; i < 60; i++) eye.move(frame, yoke, cockpit);
  const painted = letters.version;
  show(10);
  const sent = uv.version;
  for (let tick = 11; tick < 40; tick++) show(tick);
  assert.equal(uv.version, sent, 'nothing changes while it looks for a target');
  for (let tick = 40; tick < 70; tick++) show(tick, lock);
  assert.ok(uv.version > sent && uv.version <= sent + 2, 'the lamps and the brackets show the lock building');
  assert.equal(eye.ready, false);
  show(70, { ...lock, locked: true });
  assert.equal(eye.ready, true);
  eye.refuse();
  for (const rounds of [2, 0]) for (const cooling of [true, false]) {
    Object.assign(facts, { rounds, cooling });
    show(80, lock);
  }
  assert.equal(letters.version, painted, 'every letter was painted before the flight');
});

test('the range bar and the sight on the bomb\'s picture redraw in steps of 10 m, and never send a picture', () => {
  const bar = new RangeBar(0.3), glass = new AimGlass(0.0144), signs = [bar['sign'], glass['sign']];
  const versions = () => signs.map(({ mesh }) => (mesh.geometry.attributes.uv as BufferAttribute).version);
  const range = { point: 604, left: 1200, total: 1200 }, painted = signs.map(({ mesh }) => mesh.material.map!.version);
  const show = () => { bar.show(range, true); glass.show(range, true); };
  show();
  const sent = versions();
  for (const point of [600, 602, 599]) { range.point = point; show(); }
  assert.deepEqual(versions(), sent);
  for (let left = 1200; left >= 0; left -= 20) for (const point of [undefined, 90, 700, 1900]) { Object.assign(range, { left, point }); show(); }
  bar.show(range, false);
  assert.deepEqual(signs.map(({ mesh }) => mesh.material.map!.version), painted, 'every letter was painted before the flight');
});
