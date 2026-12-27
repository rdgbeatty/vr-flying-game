import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, PerspectiveCamera, Quaternion } from '@iwsdk/core';
import { defaultShadows, headsetModel } from '../src/client/headset-model.ts';
import { contentsSignature, type MapContents } from '../src/client/map-model.ts';
import { savedCockpitSettings } from '../src/client/settings.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type HeadsetReport } from '../src/shared/protocol.ts';

// The moving map's skipped redraws and the headset model in timing reports (ADR 68).

/** A 2D context that accepts every call and property, so the map can draw in Node. */
function fakeContext(): CanvasRenderingContext2D {
  const noop = () => {};
  return new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key] : noop,
    set: (target, key, value) => { target[key] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

Object.assign(globalThis, {
  document: { createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext() }) },
  ImageData: class {},
});
const { MapDisplay } = await import('../src/client/map-display.ts');
const { pictures, sendPicture } = await import('../src/client/pictures.ts');

function contents(alive = true, objective = 'Strike the battery'): MapContents {
  return {
    map: 'island', objective, route: [], sites: [], convoys: [], rings: [],
    units: [{ x: 400, z: -300, kind: 'unarmored', alive, locked: false, optional: false }],
    aircraft: [{ id: 'blue', x: 0, z: 0, heading: 0, own: true }, { id: 'red', x: 120, z: 40, heading: 1, own: false }],
  };
}

const level = new Quaternion();

function display() {
  pictures.sent = false;
  const map = new MapDisplay();
  map.setMap('island');
  map.receive(contents());
  return map;
}

test('the map redraws only when something on it changes', () => {
  const map = display();
  assert.equal(map.update(0, 0, 0, level, true, true), true);
  assert.equal(map.update(100, 50, 0, level, true, true), false, 'a redraw waits for its 200 ms slot');
  assert.equal(map.update(250, 0.5, 0, level, true, true), false, 'under half a pixel of movement');
  assert.equal(map.unchanged, 1);
  assert.equal(map.update(500, 30, 0, level, true, true), true, 'the aircraft moved');
  const turned = new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, 0.05);
  assert.equal(map.update(750, 30, 0, turned, true, true), true, 'the aircraft turned');
  assert.equal(map.update(1000, 30, 0, turned, true, true), false);
  map.receive(contents(false));
  assert.equal(map.update(1250, 30, 0, turned, true, true), true, 'a target was destroyed');
  map.cycleRange();
  assert.equal(map.update(1300, 30, 0, turned, true, true), true, 'the range changed at once');
  map.offerLineUp('Starter Island runway', false, 'Press YES', 1400);
  assert.equal(map.update(1400, 30, 0, turned, true, true), true);
  assert.equal(map.update(1650, 30, 0, turned, true, true), true, 'the line-up prompt flashes');
  assert.equal(map.update(5450, 30, 0, turned, true, true), true, 'the flash ends lit');
  assert.equal(map.update(5700, 30, 0, turned, true, true), false, 'the prompt stays lit without redrawing');
  assert.equal(map.draws, 8);
});

test('the map skips redraws while its face is out of view and catches up when it returns', () => {
  const map = display();
  assert.equal(map.update(0, 0, 0, level, true, true), true);
  assert.equal(map.update(250, 200, 0, level, false, false), false);
  assert.equal(map.update(500, 400, 0, level, false, false), false);
  assert.equal(map.draws, 1);
  assert.equal(map.update(510, 400, 0, level, true, true), true, 'back in view, it redraws without waiting');
  const version = map.texture.version;
  // On desktop the canvas draws for the panel while the cockpit face is away; the upload waits for the face.
  assert.equal(map.update(800, 600, 0, level, true, false), true);
  assert.equal(map.texture.version, version);
  assert.equal(map.update(820, 600, 0, level, true, true), false);
  assert.equal(map.texture.version, version + 1, 'the waiting redraw is uploaded');
});

test('the map goes to the screen in a frame of its own', () => {
  const map = display(), { version } = map.texture, alert = new MapDisplay().texture;
  assert.equal(map.update(0, 0, 0, level, true, true), true);
  assert.equal(map.texture.version, version, 'not in the frame that paints it');
  sendPicture(alert);
  map.update(14, 0, 0, level, true, true);
  assert.equal(map.texture.version, version, 'nor in a frame that sends an alert');
  pictures.sent = false;
  map.update(28, 0, 0, level, true, true);
  assert.equal(map.texture.version, version + 1);
  pictures.sent = false;
  map.update(42, 0, 0, level, true, true);
  assert.equal(map.texture.version, version + 1, 'and only once');
});

test('the map face is in view only inside the camera frustum', () => {
  const map = display();
  const camera = new PerspectiveCamera(90, 1, 0.08, 100);
  camera.updateMatrixWorld();
  const mount = new Group();
  mount.add(map.screen);
  mount.position.set(0, 0, -0.6);
  mount.updateMatrixWorld();
  assert.equal(map.inView(camera), true);
  // About 65° right and 40° below the line of sight, as in the pilot seats: out of a 90° view.
  mount.position.set(0.5, -0.35, -0.23);
  mount.updateMatrixWorld();
  assert.equal(map.inView(camera), false);
  mount.position.set(0, 0, 0.6);
  mount.updateMatrixWorld();
  assert.equal(map.inView(camera), false, 'behind the camera');
  mount.position.set(0, 0, -0.6);
  mount.updateMatrixWorld();
  map.screen.visible = false;
  assert.equal(map.inView(camera), false, 'hidden by ?map=off');
});

test('the contents signature changes with what the map shows', () => {
  const base = contentsSignature(contents());
  assert.equal(contentsSignature(contents()), base);
  assert.notEqual(contentsSignature(contents(false)), base);
  assert.notEqual(contentsSignature(contents(true, 'Strike the bridge')), base);
  const moved = contents();
  moved.aircraft[1].x += 5;
  assert.notEqual(contentsSignature(moved), base);
  const own = contents();
  own.aircraft[0].x += 500;
  assert.equal(contentsSignature(own), base, 'the own aircraft is drawn from its pose, not the snapshot');
});

test('the headset model comes from the Quest Browser user agent', () => {
  const quest = (device: string) =>
    `Mozilla/5.0 (X11; Linux x86_64; ${device}) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/37.0 Chrome/132.0 VR Safari/537.36`;
  assert.equal(headsetModel(quest('Quest 2')), 'Quest 2');
  assert.equal(headsetModel(quest('Quest 3')), 'Quest 3');
  assert.equal(headsetModel(quest('Quest 3S')), 'Quest 3S');
  assert.equal(headsetModel(quest('Quest Pro')), 'Quest Pro');
  assert.equal(headsetModel('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 OculusBrowser/37.0 Chrome/132.0 VR'), undefined);
  assert.equal(headsetModel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/132.0 Safari/537.36 Quest 3'), undefined);
});

test('Cockpit shadows start soft where they were measured, and a player keeps their choice', () => {
  const quest = (device: string) => `Mozilla/5.0 (X11; Linux x86_64; ${device}) OculusBrowser/37.0 Chrome/132.0 VR Safari/537.36`;
  assert.deepEqual(['Quest 3', 'Quest 3S', 'Quest 2', 'Quest Pro', 'Quest'].map((device) => defaultShadows(quest(device))),
    ['soft', 'soft', 'off', 'off', 'off']);
  assert.equal(defaultShadows('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/132.0'), 'soft');
  const saved = (value: string | null) => savedCockpitSettings({ getItem: (key) => key === 'flight-cockpitShadows' ? value : null }, 'off');
  assert.equal(saved(null).cockpitShadows, 'off');
  assert.equal(saved('hard').cockpitShadows, 'hard');
  assert.equal(saved('nonsense').cockpitShadows, 'off');
});

test('a headset report carries the model and the map A/B flag', () => {
  const report: HeadsetReport = {
    runtime: 'quest', windowMs: 10_000, frames: 720, p95Ms: 14, peakMs: 32, slowFrames: 2,
    refreshHz: 72, renderScale: 0.82, rttMs: 10,
  };
  const read = (extra: object) => readClientMessage(JSON.stringify({ v, type: 'headset-timing', report: { ...report, ...extra } }));
  const accepted = read({ model: 'Quest 2', mapHidden: true });
  assert.ok(accepted?.type === 'headset-timing');
  assert.equal(accepted.report.model, 'Quest 2');
  assert.equal(accepted.report.mapHidden, true);
  const plain = read({});
  assert.ok(plain?.type === 'headset-timing');
  assert.equal(plain.report.model, undefined);
  assert.equal(plain.report.mapHidden, undefined);
  assert.equal(read({ model: '' }), null);
  assert.equal(read({ model: 'Quest 3<script>' }), null);
  assert.equal(read({ model: 'x'.repeat(25) }), null);
  assert.equal(read({ mapHidden: false }), null);
  for (const cockpitShadows of ['soft', 'hard', 'off']) {
    const shaded = read({ cockpitShadows });
    assert.ok(shaded?.type === 'headset-timing');
    assert.equal(shaded.report.cockpitShadows, cockpitShadows);
  }
  assert.equal(read({ cockpitShadows: 'maybe' }), null);
});

test('numeric gauges share a static atlas across values, heading padding and large HUD', async () => {
  const { Readout, fillDigits } = await import('../src/client/readout.ts');
  const out = new Float32Array(6);
  const glyphs = (value: number, heading = false) => Array.from(out.subarray(0, fillDigits(out, value, heading)));
  assert.deepEqual(glyphs(4921), [4, 9, 2, 1]);
  assert.deepEqual(glyphs(0), [0]);
  assert.deepEqual(glyphs(9, true), [0, 0, 9, 10]);
  assert.deepEqual(glyphs(359, true), [3, 5, 9, 10]);
  for (let value = 0; value <= 5000; value++) assert.equal(glyphs(value).join(''), String(value));

  const parent = new Group();
  const alt = new Readout(parent, 0, 'Altitude');
  const heading = new Readout(parent, 0, 'Heading', true);
  const texture = alt.mesh.material.map!;
  assert.equal(texture, heading.mesh.material.map);
  const version = texture.version;
  alt.update(999, false);
  heading.update(2, true);
  alt.update(1000, true);
  assert.equal(texture.version, version);
  assert.deepEqual(Array.from(alt['glyphs'].slice(0, 4)), [1, 0, 0, 0]);
  assert.deepEqual(Array.from(heading['glyphs'].slice(0, 4)), [0, 0, 2, 10]);
  assert.equal(alt['large'].value, true);
});
