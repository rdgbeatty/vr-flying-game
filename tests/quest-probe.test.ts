import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foundPosition, freshTarget, selectQuest, type Page } from '../scripts/quest-probe/device.ts';
import { calibration, checkBeat, flightWindows, parseMetrics, summarize, type Heartbeat } from '../scripts/quest-probe/measure.ts';

test('selects only an authorized Quest and preserves the complete new physical target', () => {
  const one = 'Q1 device product:eureka model:Quest_3 device:eureka transport_id:1\r\n';
  const many = one + 'Q2 device product:hollywood model:Quest_2 device:hollywood transport_id:2';
  assert.equal(selectQuest(one), 'Q1');
  assert.throws(() => selectQuest(many));
  assert.throws(() => selectQuest('Q1 unauthorized\n'));
  assert.throws(() => selectQuest('phone device product:phone model:Pixel device:phone'));
  assert.equal(selectQuest(many, 'Q2'), 'Q2');

  function page(headsetId: string, pageId: string, tabGeneration = 1): Page {
    const target = { headsetId, pageId, deviceClass: 'physical', tabGeneration, sessionId: 'session' };
    return { ...target, role: 'app', commandReady: true, runtimeTarget: target };
  }
  const old = page('Q1', 'old'), next = page('Q1', 'old', 2), other = page('Q2', 'tab');
  assert.equal(freshTarget([other, old, { ...next, commandReady: false }], 'Q1', [old]), undefined);
  assert.equal(freshTarget([other, old, next], 'Q1', [old]), next.runtimeTarget);
  assert.throws(() => freshTarget([next, page('Q1', 'new')], 'Q1', [old]));
});

test('reads epoch VrApi counters only, keeping missing and zero App distinct from CPU&GPU', () => {
  const line = '  1797700000.125  1023 1030 I VrApi   : FPS=71/72,Stale=1,CPU4/GPU=2/2,1171/441MHz,PLS=0,TW=1.25ms,App=4.49ms,CPU&GPU=12.96ms,GPU%=0.43';
  assert.deepEqual(parseMetrics(line), { time: 1797700000125, fps: 71, refresh: 72, stale: 1,
    gpuMHz: 441, power: 0, timewarpMs: 1.25, appMs: 4.49 });
  assert.equal(parseMetrics(line.replace('VrApi', 'Other')), undefined);
  assert.equal(parseMetrics(line.replace('App=4.49ms,', ''))?.appMs, undefined);
  assert.equal(parseMetrics(line.replace('4.49', '0.00'))?.appMs, 0);
});

const beat: Heartbeat = { time: 5000, build: 'A', iterations: 1, frames: 72, draws: 72,
  visible: true, native: true, hz: 72, width: 2000, height: 1000 };

test('stale code, emulation, gaps, hidden sessions and missing draws invalidate a physical trial', () => {
  const next = { ...beat, time: 6000 };
  checkBeat(next, 'A', 1, true, beat);
  for (const bad of [{ build: 'B' }, { native: false }, { iterations: 32 }, { time: 10000 }, { visible: false },
    { frames: 0 }, { draws: 0 }, { width: 1999 }, { hz: 90 }, { error: 'shader' }]) {
    assert.throws(() => checkBeat({ ...next, ...bad }, 'A', 1, true, beat));
  }
});

test('requires a reversible signal at comparable clocks and excludes samples outside the trial', () => {
  const beats = Array.from({ length: 11 }, (_, i) => ({ ...beat, time: beat.time + i * 1000 }));
  const trial = (appMs: number, gpuMHz = 441) => summarize(beats, [
    { time: 5300, appMs: 500 }, ...beats.map(b => ({ time: b.time, appMs, gpuMHz })), { time: 16000, appMs: 500 },
  ]);
  assert.equal(trial(4).gpuSamples, 10);
  assert.equal(trial(4).callbackFps, 72);
  assert.match(calibration([trial(4), trial(8), trial(4.2)]), /responded/);
  assert.match(calibration([trial(4), trial(4.1), trial(4.2)]), /no clear/);
  assert.match(calibration([trial(4), trial(8), trial(7)]), /no clear/);
  assert.match(calibration([trial(4), trial(8, 500), trial(4)]), /inconclusive/);
  assert.match(calibration([trial(4), trial(0), trial(4)]), /insufficient/);
  assert.equal(calibration([trial(4)]), 'incomplete');
});

test('flight comparisons discard transitions and report the dominant clock and actual texture uploads', () => {
  const beats = Array.from({ length: 15 }, (_, seconds) => ({ ...beat, time: seconds * 1000, seconds,
    index: 0, mode: 'full', foveation: 0, calls: 100, triangles: 500, uploads: seconds * 5, redraws: seconds * 5, drawMs: 1 }));
  const metrics = beats.map(b => ({ time: b.time, stale: 1, appMs: b.seconds < 4 ? 20 : 4, gpuMHz: b.seconds === 8 ? 545 : 456 }));
  const [result] = flightWindows(beats, metrics, ['full']);
  assert.equal(result.matchedSamples, 10);
  assert.equal(result.matchedMs, 4);
  assert.equal(result.uploads, 5);
  assert.equal(result.stale, 11);
  assert.equal(result.foveation, 0);
  assert.throws(() => flightWindows(beats.slice(0, -1), metrics, ['full']));
  assert.throws(() => flightWindows(beats, metrics, ['simple']));
});

import { strikeClip } from '../scripts/quest-probe/replay.ts';

test('a launch waits until the headset knows its position and its dialog has closed', () => {
  const [lost, found] = ['Mode=DescriptorVega,3DoF,Agg=2s', 'Mode=DescriptorVega,6DoF,Agg=24s'];
  const dialog = 'Hist #0: com.oculus.guardian/.GuardianDialogActivity', browser = 'Hist #0: com.oculus.browser/.BrowserActivity';
  assert.equal(foundPosition('', browser), false);
  assert.equal(foundPosition([found, lost].join('\n'), browser), false);
  assert.equal(foundPosition([lost, found].join('\n'), dialog), false);
  assert.equal(foundPosition([lost, found].join('\n'), browser), true);
});

test('combat clip holds flight while traversing the Table under fire', () => {
  const frames = strikeClip();
  assert.equal(frames.length, 320);
  assert.ok(frames.every(f => f.phase === 'flying' && f.aircraft[0].health! > 0));
  assert.ok(frames[0].aircraft[0].position[2] - frames.at(-1)!.aircraft[0].position[2] > 700);
  const events = new Set(frames.flatMap(f => f.strike!.events.map(e => e.kind)));
  for (const kind of ['aa-fire', 'gun', 'flak-burst'] as const) assert.ok(events.has(kind));
});
