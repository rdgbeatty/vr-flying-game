import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshTarget, selectQuest, trackingStatus, type Page } from '../scripts/quest-probe/device.ts';
import { continueButton, continueWithoutTracking, deskTimer, deskWindow } from '../scripts/quest-probe/desk.ts';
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
  assert.equal(trackingStatus('', browser, false), undefined);
  assert.equal(trackingStatus(found, '', false), undefined);
  assert.equal(trackingStatus([found, lost].join('\n'), browser, false), undefined);
  assert.equal(trackingStatus([lost, found].join('\n'), dialog, false), undefined);
  assert.equal(trackingStatus([lost, found].join('\n'), browser, false), '6DoF');
  const dark = lost + '\nImages too dark\nGUARDIAN_TRACKING_TOO_DARK_CONTINUE';
  const confirmed = dark + '\nGetIsIn3DofMode() 1';
  assert.equal(trackingStatus(lost, dialog, false), undefined);
  assert.equal(trackingStatus(dark, dialog, false), 'dark');
  assert.equal(trackingStatus(dark, dialog, true), undefined);
  assert.equal(trackingStatus(dark, browser, true), undefined);
  assert.equal(trackingStatus(confirmed, dialog, true), undefined);
  assert.equal(trackingStatus(confirmed, browser, false), undefined);
  assert.equal(trackingStatus(confirmed, browser, true), '3DoF');
  assert.equal(trackingStatus(confirmed + '\nGetIsIn3DofMode() 0', browser, true), undefined);
});

test('combat clip holds flight while traversing the Table under fire', () => {
  const frames = strikeClip();
  assert.equal(frames.length, 320);
  assert.ok(frames.every(f => f.phase === 'flying' && f.aircraft[0].health! > 0));
  assert.ok(frames[0].aircraft[0].position[2] - frames.at(-1)!.aircraft[0].position[2] > 700);
  const events = new Set(frames.flatMap(f => f.strike!.events.map(e => e.kind)));
  for (const kind of ['aa-fire', 'gun', 'flak-burst'] as const) assert.ok(events.has(kind));
});

const asleep = 'Virtual proximity state: DISABLED\r\nState: STANDBY\r\nMountWakeLock count: 0\r\n';
const override = 'Virtual proximity state: CLOSE\r\nState: HEADSET_MOUNTED\r\n' +
  '  07:25:09.825 (0.20s ago) - received com.oculus.vrpowermanager.prox_close broadcast: duration=300000\r\n';

test('desk windows are opt-in, mutually exclusive and bounded in whole minutes', () => {
  assert.equal(deskWindow({}), undefined);
  assert.equal(deskWindow({ desk: true }), 5);
  assert.equal(deskWindow({ desk: true, 'desk-rolling': true }), 'rolling');
  for (const minutes of [1, 8, 30]) assert.equal(deskWindow({ desk: true, 'desk-minutes': String(minutes) }), minutes);
  for (const minutes of ['', '0', '-1', '1.5', '31', '1e1', '10m', 'Infinity']) {
    assert.throws(() => deskWindow({ desk: true, 'desk-minutes': minutes }));
  }
  assert.throws(() => deskWindow({ 'desk-minutes': '10' }));
  assert.throws(() => deskWindow({ 'desk-rolling': true }));
  assert.throws(() => deskWindow({ desk: true, 'desk-rolling': true, 'desk-minutes': '10' }));
});

function simulatedQuest() {
  const durations: number[] = [];
  const controller = new AbortController();
  const quest = { time: 0, state: asleep, durations, controller, onRead: () => {} };
  const desk = deskTimer(async command => {
    if (command === 'dumpsys vrpowermanager') {
      quest.onRead();
      return quest.state;
    }
    if (command.endsWith('automation_disable')) return quest.state = asleep;
    const duration = Number(command.match(/prox_close --ei duration (\d+)$/)?.[1]);
    assert.ok(duration > 0 && duration <= 1_800_000);
    durations.push(duration);
    return quest.state = override.replace('300000', String(duration)).replace('.825', '.' + (100 + durations.length));
  }, () => quest.time);
  return { quest, desk, progress: () => desk.progress(controller.signal) };
}

test('a fixed 30-minute window never refreshes, even during a long suite', async () => {
  const { quest, desk, progress } = simulatedQuest();
  await assert.rejects(desk.start(31));
  await assert.rejects(desk.start(0));
  await desk.start(30);
  quest.time = 1_799_999;
  await progress();
  assert.throws(() => desk.check(1));
  assert.deepEqual(quest.durations, [1_800_000]);
  await desk.restore();
  assert.equal(quest.state, asleep);
});

test('rolling mode renews on progress and shortens its last timer at 30 minutes', async () => {
  const { quest, desk, progress } = simulatedQuest();
  await desk.start('rolling');
  quest.time = 119_999;
  assert.equal(await progress(), undefined);
  desk.check(230_000); // A launch may span the current five-minute timer.
  for (let i = 1; i <= 12; i++) {
    quest.time = i * 120_000;
    assert.equal(await progress(), 300_000);
    assert.equal(await progress(), undefined);
  }
  quest.time = 1_560_000.25;
  assert.equal(await progress(), 239_999);
  quest.time = 1_799_999;
  assert.equal(await progress(), undefined);
  quest.time = 1_800_000;
  await assert.rejects(progress(), /expired/);
  assert.equal(quest.durations.length, 14);
  await desk.restore();
  assert.equal(quest.state, asleep);
});

test('a stalled, aborted or superseded run cannot renew a timer', async () => {
  for (const failure of ['stalled', 'aborted', 'replaced', 'released', 'expired during read']) {
    const { quest, desk, progress } = simulatedQuest();
    await desk.start('rolling');
    quest.time = failure === 'stalled' ? 300_000 : 120_000;
    if (failure === 'aborted') quest.onRead = () => quest.controller.abort();
    if (failure === 'replaced') quest.state = override;
    if (failure === 'released') quest.state = asleep;
    if (failure === 'expired during read') quest.onRead = () => { quest.time = 300_000; };
    await assert.rejects(progress());
    assert.deepEqual(quest.durations, [300_000]);
    if (failure === 'replaced') {
      await assert.rejects(desk.restore(), /changed/);
      assert.equal(quest.state, override);
    } else await desk.restore();
  }
});

test('one Quest-side timer covers all launches and is released early on cleanup', async () => {
  let time = 100, state = asleep;
  const writes: string[] = [];
  const desk = deskTimer(async command => {
    if (command === 'dumpsys vrpowermanager') return state;
    writes.push(command);
    state = command.endsWith('automation_disable') ? asleep : override;
    return '';
  }, () => time);
  await desk.start();
  await assert.rejects(desk.start());
  time += 290_000;
  desk.check();
  assert.throws(() => desk.check(20_000));
  time += 10_000;
  assert.throws(() => desk.check());
  await desk.restore();
  await desk.restore();
  assert.deepEqual(writes, ['am broadcast --user 0 -a com.oculus.vrpowermanager.prox_close --ei duration 300000',
    'am broadcast --user 0 -a com.oculus.vrpowermanager.automation_disable']);
});

test('desk mode refuses mounted, overridden or unknown states and respects expiry or a newer override', async () => {
  for (const before of ['', override, asleep.replace('STANDBY', 'HEADSET_MOUNTED'), asleep.replace('count: 0', 'count: 1')]) {
    const desk = deskTimer(async command => { assert.equal(command, 'dumpsys vrpowermanager'); return before; });
    await assert.rejects(desk.start(), /unworn/);
    await desk.restore();
  }
  let state = asleep;
  const desk = deskTimer(async command => {
    if (command === 'dumpsys vrpowermanager') return state;
    assert.match(command, /prox_close/);
    return state = override;
  });
  await desk.start();
  state = override.replace('07:25', '07:26') + override;
  await assert.rejects(desk.restore(), /changed/);
  state = asleep;
  await desk.restore();
});

test('a missing or stale timer confirmation aborts launch and still allows cleanup', async () => {
  for (const after of [override.replace('300000', '0'), override]) {
    let state = asleep + override.split('State: HEADSET_MOUNTED')[1];
    const desk = deskTimer(async command => {
      if (command === 'dumpsys vrpowermanager') return state;
      return state = command.endsWith('automation_disable') ? asleep : after;
    });
    await assert.rejects(desk.start(), /did not confirm/);
    await desk.restore();
    assert.equal(state, asleep);
  }
});

test('only a unique enabled Guardian label in the focused position dialog can receive a tap', async () => {
  const title = 'text="Finding position in room" package="com.oculus.guardian"\r\n';
  const button = 'text="Continue without tracking" package="com.oculus.guardian" enabled="true" bounds="[126,529][355,552]"\r\n';
  const labels = title + button + button.replace('Continue without tracking', 'Turn on travel mode').replace('529', '538');
  assert.deepEqual(continueButton(labels), [240, 540]);
  for (const invalid of [button, title, labels + button, labels.replaceAll('com.oculus.guardian', 'other'),
    labels.replace('true', 'false'), labels.replace('529', '600')]) assert.equal(continueButton(invalid), undefined);
  const focus = 'mTopFocusedDisplayId=0\r\nmCurrentFocus=Window{abc u0 com.oculus.guardian/' +
    'com.oculus.vrguardianservice.guardiandialog.GuardianDialogActivity}\r\n';
  const taps: string[] = [];
  const shell = async (command: string) => {
    if (command.startsWith('dumpsys window')) return focus;
    if (command.includes('uiautomator')) return labels;
    taps.push(command);
    return '';
  };
  await assert.rejects(continueWithoutTracking(async () => focus.replace('Id=0', 'Id=2'), () => {}), /focus/);
  await assert.rejects(continueWithoutTracking(shell, () => { throw new Error('cancelled'); }), /cancelled/);
  assert.equal(taps.length, 0);
  await continueWithoutTracking(shell, () => {});
  assert.equal(taps.length, 1);
  assert.match(taps[0], /Window\{abc u0 com\.oculus\.guardian\/.*&&\ninput -d 0 tap 240 540$/);
});
