import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Page } from 'playwright';
import { bankAngle, orientationFromEuler, radians, rotateVector, type Vec3 } from '../src/shared/flight-math.ts';
import { aircraftDefinitions, type AircraftDefinition } from '../src/shared/aircraft.ts';
import { rotorMarkerHeight, rotorTargets } from '../src/shared/missions/rotor-strike.ts';
import { arcPracticeTargets } from '../src/shared/missions/outer-island.ts';
import { rangeMarkerHeight as targetMarkerHeight, rangeTargets as strikeTargets } from '../src/shared/missions/range.ts';
import { tracerSpeed } from '../src/shared/weapons.ts';
import { trainerAim } from './trainer-aim.ts';
import type { AircraftSnapshot, ClientMessage, Snapshot } from '../src/shared/protocol.ts';
import type { DefenseIntensity } from '../src/shared/missions/defense.ts';
import type { Activity } from '../src/shared/strike.ts';
import { plan, type Preset } from './rooms.ts';

const origin = process.env.FLIGHT_TEST_URL ?? 'http://127.0.0.1:8443/';
const softwareGL = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
const browsers = await Promise.all([chromium.launch(softwareGL), chromium.launch(softwareGL)]);
const contexts = await Promise.all(browsers.map((browser) => browser.newContext({
  viewport: { width: 1050, height: 730 },
  // Keep the layout and pointer coordinates while reducing contention between software renderers.
  deviceScaleFactor: 0.75,
})));
const pages = await Promise.all(contexts.map((context) => context.newPage()));
await Promise.all(pages.map((page) => page.addInitScript(() => {
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (payload) {
    const test = Reflect.get(window, 'trainerFlight');
    if (test && typeof payload === 'string' && new URL(this.url).pathname === '/flight') {
      const message = JSON.parse(payload);
      if (message.type === 'flight' && message.weapons?.gun) payload = JSON.stringify({ ...message, ...test });
    }
    return send.call(this, payload);
  };
})));
const errors: string[] = [];
for (const page of pages) page.setDefaultTimeout(12_000);

function trace(page: Page) {
  let snapshot: Snapshot | undefined;
  const history = new Map<number, Snapshot>();
  let lastFlight: Extract<ClientMessage, { type: 'flight' }> | undefined;
  let lastAim: Extract<ClientMessage, { type: 'aim' }> | undefined;
  let lastIdle = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('websocket', (ws) => {
    if (new URL(ws.url()).pathname !== '/flight') return;
    ws.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'snapshot') {
        if (snapshot?.code !== message.code) history.clear();
        snapshot = message;
        history.set(message.tick, message);
        if (history.size > 200) history.delete(history.keys().next().value!);
      }
    });
    ws.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'flight') lastFlight = message;
      if (message.type === 'aim') lastAim = message;
      if (message.type === 'idle') lastIdle = message.seq;
    });
  });
  return { latest: () => snapshot, lastFlight: () => lastFlight, lastAim: () => lastAim, lastIdle: () => lastIdle,
    atTick: (tick: number) => history.get(tick) };
}

async function until<T>(description: string, sample: () => T | undefined | false): Promise<T> {
  const expires = Date.now() + 8000;
  do {
    const value = sample();
    if (value) return value;
    await delay(25);
  } while (Date.now() < expires);
  assert.fail(description);
}

const [a, b] = pages;
const aTrace = trace(a);
const bTrace = trace(b);
const craft = (client: ReturnType<typeof trace>, id: string) => client.latest()?.aircraft.find((item) => item.id === id);
const bank = (aircraft: AircraftSnapshot | undefined) => aircraft ? bankAngle(aircraft.orientation) : 0;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const create = async (layout: Preset, activity: Activity = 'flight', intensity: DefenseIntensity = 'standard',
  join: 'invite' | 'listed' | 'later' = 'invite') => {
  if (join === 'listed') {
    await b.goto(origin);
    await button(b, 'Join game').click();
  }
  await a.goto(origin);
  await a.getByText('Sandbox practice (testing, no credits)', { exact: true }).click();
  await button(a, 'Start sandbox game').click();
  const chosen = plan(layout, activity, intensity);
  await a.getByLabel('Mission', { exact: true }).selectOption(activity);
  await until('Host should see the selected mission', () => aTrace.latest()?.plan.mission === activity);
  await a.getByLabel('Aircraft', { exact: true }).selectOption(chosen.aircraft[0]);
  await until('Host should see the first aircraft', () => aTrace.latest()?.plan.aircraft[0] === chosen.aircraft[0]);
  const second = a.getByLabel('Second aircraft', { exact: true });
  if (await second.isVisible()) await second.selectOption(chosen.aircraft[1] ?? 'none');
  if (chosen.intensity) await a.getByLabel('Drone intensity').selectOption(chosen.intensity);
  await until('The saved briefing should match the flight plan', () => {
    const actual = aTrace.latest()?.plan;
    return actual?.mission === activity && actual.intensity === chosen.intensity &&
      actual.aircraft.length === chosen.aircraft.length && chosen.aircraft.every((id, index) => actual.aircraft[index] === id);
  });
  const invite = a.url();
  if (join === 'listed') {
    const code = new URL(invite).searchParams.get('room');
    assert.ok(code, 'Host should receive an invite');
    await b.locator('#games').getByRole('button', { name: new RegExp(`Game ${code.slice(-4)} · 1/2$`) }).click();
  } else if (join === 'invite') {
    await b.goto(invite);
  }
  if (join !== 'later') await b.getByText('2/2 players', { exact: false }).waitFor();
  return invite;
};

const launch = async (host: Page, guest?: Page) => {
  await button(host, 'Ready').click();
  if (guest) await button(guest, 'Ready').click();
  await button(host, 'Launch').click();
  await host.locator('#telemetry').waitFor();
  if (guest) await guest.locator('#telemetry').waitFor();
};

const leave = async (page: Page) => {
  const lobby = button(page, 'Lobby');
  if (await lobby.isVisible()) await lobby.click();
  await button(page, 'Leave room').click();
  await button(page, 'Create game').click();
};

async function aimTrainers(targets: (() => number | undefined)[], finished: () => boolean, label: string,
  specs: readonly { position: Vec3 }[] = strikeTargets) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (finished()) return;
    await Promise.all(targets.map(async (target, i) => {
      const index = target();
      const craft = (i ? bTrace : aTrace).latest()?.aircraft[i];
      if (index !== undefined && craft) {
        await pages[i].evaluate((command) => Reflect.set(window, 'trainerFlight', command), trainerAim(craft, specs[index].position));
      }
    }));
    await delay(45);
  }
  assert.fail(label);
}

try {
  await create('separate', 'flight', 'standard', 'listed');
  await button(a, 'Blue · Pilot').click();
  await button(b, 'Orange · Pilot').click();
  await launch(a, b);
  await Promise.all([a.keyboard.down('d'), b.keyboard.down('a')]);
  const pair = await until('Both pilots should bank in opposite directions', () => {
    const blue = craft(aTrace, 'blue');
    const orange = craft(bTrace, 'orange');
    return blue && orange && bank(blue) < -0.14 && bank(orange) > 0.14 ? { blue, orange } : undefined;
  });
  assert.ok(pair.blue.position[2] < 195 && pair.orange.position[2] < 195);
  await a.keyboard.up('d');
  await a.keyboard.press('r');
  const afterReset = await until('Orange should keep banking after only Blue resets', () => {
    const snapshot = bTrace.latest();
    const blue = snapshot?.aircraft.find((state) => state.id === 'blue');
    const orange = snapshot?.aircraft.find((state) => state.id === 'orange');
    return blue?.generation === 1 && orange?.generation === 0 && bank(orange) > 0.14 ? snapshot : undefined;
  });
  const sameReset = await until('Blue should receive the same post-reset tick', () => aTrace.atTick(afterReset.tick));
  assert.deepEqual(sameReset, afterReset);
  await b.keyboard.up('a');
  await b.keyboard.down('d');
  await until('New right roll should reach WebSocket', () => bTrace.lastFlight()?.command.roll === 1);
  await until('Orange should be banking before focus loss', () => bank(craft(aTrace, 'orange')) < -0.14);
  // The headless browser keeps both pages focused, even after switching tabs.
  await b.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
  await until('Focus loss should clear the held input', () => bTrace.lastFlight()?.command.roll === 0);
  await until('The other client should see the aircraft level after blur', () =>
    Math.abs(bank(craft(aTrace, 'orange'))) < 0.035);
  await b.keyboard.up('d');
  await leave(a);
  await leave(b);
  console.log('Separate aircraft: simultaneous flight, isolated reset, focus loss');

  const invite = await create('shared');
  await button(a, 'Pilot').click();
  await button(b, 'Observer').click();
  await launch(a, b);
  await a.keyboard.down('a');
  await b.mouse.move(812, 330);
  const tandem = await until<AircraftSnapshot>('Pilot banking and observer aiming should coexist', () => {
    const state = craft(bTrace, 'blue');
    return state && bank(state) > 0.1 && Math.abs(state.aim.yaw) > 0.15 ? state : undefined;
  });
  await b.mouse.down({ button: 'right' });
  await b.mouse.move(960, 370);
  await b.mouse.up({ button: 'right' });
  await b.keyboard.press('r');
  await delay(350);
  assert.deepEqual(craft(aTrace, 'blue')?.aim, tandem.aim);
  assert.equal(craft(aTrace, 'blue')?.generation, 0);
  assert.ok(bank(craft(aTrace, 'blue')) > 0.1);
  await a.keyboard.up('a');
  await a.keyboard.press('r');
  await until('Both clients should see the reset before the roll', () =>
    craft(aTrace, 'blue')?.generation === 1 && craft(bTrace, 'blue')?.generation === 1);
  await a.keyboard.press('f');
  await until('Direct mode should be visible to the observer', () => craft(bTrace, 'blue')?.assist === false);
  let previousBank = bank(craft(bTrace, 'blue'));
  let totalBank = 0;
  let invertedTick: number | undefined;
  await a.keyboard.down('d');
  await until('The observer should see a continuous full roll', () => {
    const snapshot = bTrace.latest();
    const state = craft(bTrace, 'blue');
    if (!snapshot || !state) return false;
    if (rotateVector(state.orientation, 0, 1, 0)[1] < -0.9) invertedTick ??= snapshot.tick;
    const angle = bank(state);
    const delta = Math.atan2(Math.sin(angle - previousBank), Math.cos(angle - previousBank));
    assert.ok(Math.abs(delta) < Math.PI / 2);
    totalBank += delta;
    previousBank = angle;
    return invertedTick !== undefined && totalBank <= -2 * Math.PI;
  });
  await a.keyboard.up('d');
  assert.notEqual(invertedTick, undefined);
  assert.deepEqual(aTrace.atTick(invertedTick!), bTrace.atTick(invertedTick!));

  await a.keyboard.press('r');
  await until('The aircraft should reset from the rolling attitude', () => craft(aTrace, 'blue')?.generation === 2);
  await a.keyboard.press('f');
  await until('Pilot should be in Direct before the stall demonstration', () => craft(aTrace, 'blue')?.assist === false);
  await a.keyboard.down('s');
  await a.locator('#telemetry').filter({ hasText: /\bSTALL\b/ }).waitFor();
  await until('The observer should see the same stall', () => craft(bTrace, 'blue')?.aero?.stall === 'stalled');
  await a.keyboard.up('s');
  await until('Unloading should clear the stall', () => craft(bTrace, 'blue')?.aero?.stall === 'normal');
  await a.reload();
  await button(a, 'Pilot').waitFor();
  await button(a, 'Pilot').click();
  await a.locator('#telemetry').waitFor();
  await until('Reload should rejoin the same aircraft', () => bTrace.latest()?.players === 2 &&
    bTrace.latest()?.aircraft.length === 1 && Boolean(bTrace.latest()?.seats[0].occupant));
  assert.equal(a.url(), invite);
  await leave(a);
  await leave(b);
  console.log('Shared aircraft: simultaneous aim and flight, independent look, continuous roll, stall cue, refresh/reclaim');

  await create('rotary');
  await button(a, 'Pilot').click();
  await button(b, 'Observer').click();
  await launch(a, b);
  const hovered = await until<AircraftSnapshot>('Helicopter should start in hover', () => craft(bTrace, 'blue'));
  assert.deepEqual(hovered.position, [0, 94, 120]);
  await a.keyboard.down('Shift');
  await until('Collective should make the helicopter climb', () => (craft(bTrace, 'blue')?.position[1] ?? 0) > 96);
  await a.keyboard.up('Shift');
  await Promise.all([a.keyboard.down('e'), a.keyboard.down('w')]);
  await until('Helicopter should yaw and translate', () => {
    const state = craft(bTrace, 'blue');
    return state && rotateVector(state.orientation, 0, 0, -1)[0] > 0.2 && state.position[2] < 117;
  });
  await a.keyboard.up('w');
  await a.keyboard.up('e');
  await a.keyboard.down('Control');
  await until('Lower collective should take the helicopter down', () => (craft(bTrace, 'blue')?.velocity[1] ?? 0) < -1.5);
  await a.keyboard.up('Control');
  console.log('Rotary wing: hover, climb, yaw, translate, descend');

  await leave(a);
  await leave(b);
  await create('separate', 'strike');
  await button(a, 'Blue · Pilot').click();
  await button(b, 'Orange · Pilot').click();
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  await a.keyboard.down('Space');
  await aimTrainers([() => 0], () => bTrace.latest()?.strike?.targets[0].health === 0,
    'Blue should destroy the first west target using its gun');
  await a.keyboard.up('Space');
  await until('Orange should approach its bomb window', () =>
    (craft(bTrace, 'orange')?.position[2] ?? 0) < -145);
  await b.keyboard.press('b');
  await until('A dropped bomb should be visible to the other client', () => aTrace.latest()?.strike?.drops.length === 1);
  await until('The orange bomb should register an impact', () => aTrace.latest()?.strike?.events.some(
    (event) => event.kind === 'impact' && event.aircraftId === 'orange'));
  const strikeDamage = await until('Both pilots should see the ground strike results', () => {
    const snapshot = bTrace.latest();
    return snapshot?.strike?.targets[0].health === 0 && snapshot.strike.targets[1].health === 0 ? snapshot : undefined;
  });
  assert.equal(strikeDamage.strike?.score, 200);
  const match = await until('Host should receive the same damage tick', () => aTrace.atTick(strikeDamage.tick));
  assert.deepEqual(match.strike, strikeDamage.strike);
  await button(a, 'Restart range').click();
  await until('Both clients should see a new strike run', () =>
    aTrace.latest()?.strike?.run === 1 && bTrace.latest()?.strike?.run === 1 && bTrace.latest()?.strike?.score === 0);
  assert.ok(bTrace.latest()?.strike?.targets.every((target) => target.health > 0));
  console.log('Strike: shared gun damage, bomb impact, matched score, host restart');

  await leave(a);
  await leave(b);
  const rangeInvite = await create('separate', 'range', 'standard', 'later');
  await button(a, 'Blue · Pilot').click();
  await launch(a);
  await b.goto(rangeInvite);
  await b.getByText('2/2 players', { exact: false }).waitFor();
  await a.getByText('Gun ∞ · Bomb ∞', { exact: false }).waitFor();
  await a.keyboard.down('Space');
  await aimTrainers([() => 0], () => bTrace.latest()?.strike?.targets[0].health === 0, 'Free play target should break');
  await a.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
  await until('Focus loss should clear the held gun trigger', () => aTrace.lastFlight()?.weapons?.gun === false);
  await a.keyboard.up('Space');
  await until('Free play target should respawn in place', () => bTrace.latest()?.strike?.targets[0].health === 48);
  assert.equal(bTrace.latest()?.strike?.complete, false);
  console.log('Free play: unlimited ammo, focus loss stops firing, respawning targets');
  await leave(a);
  await leave(b);
  await create('shared', 'crew');
  await button(a, 'Pilot').click();
  await button(b, 'Gunner').click();
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  const pointGunner = async ([x, , z]: Vec3, markerHeight: number) => {
    const state = bTrace.latest()!.aircraft[0];
    const definition: AircraftDefinition = aircraftDefinitions[state.archetype];
    const station = definition.stations[1];
    const offset = rotateVector(state.orientation, ...station.eye);
    const [qx, qy, qz, qw] = state.orientation;
    const body = rotateVector([-qx, -qy, -qz, qw],
      x - state.position[0] - offset[0], markerHeight - state.position[1] - offset[1],
      z - state.position[2] - offset[2]);
    const seat = rotateVector(orientationFromEuler(0, -station.heading, 0), ...body);
    const [right, up, back] = rotateVector(orientationFromEuler(0.13, 0, 0), ...seat);
    const { width, height } = b.viewportSize()!;
    const scale = height / (2 * Math.tan(radians(38)) * -back);
    await b.mouse.move(width / 2 + right * scale, height / 2 - up * scale);
  };
  await a.keyboard.press('h');
  await a.getByText(/Heading Hold/, { exact: false }).first().waitFor();
  await until('Heading hold should reach the other station', () => craft(bTrace, 'blue')?.headingHold);
  await pointGunner(strikeTargets[1].position, targetMarkerHeight);
  await Promise.all([a.keyboard.down('Space'), b.keyboard.down('Space'), a.keyboard.down('d')]);
  await until('Both mounts should fire and manual roll should disengage hold', () => {
    const snap = bTrace.latest();
    return snap?.strike?.events.some((e) => e.kind === 'gun' && e.station === 'observer') &&
      snap.strike.events.some((e) => e.kind === 'gun' && !e.station) && !snap.aircraft[0].headingHold &&
      Math.abs(bank(snap.aircraft[0])) > 0.07;
  });
  await Promise.all([a.keyboard.up('Space'), b.keyboard.up('Space'), a.keyboard.up('d')]);
  await button(a, 'Restart range').click();
  await until('Crew restart should resupply both stations', () =>
    bTrace.latest()?.strike?.run === 1 && craft(bTrace, 'blue')?.crew?.ammo.turret === 90);

  for (const [index, style] of [[1, 'pulse'], [0, 'glide'], [2, 'glide'], [3, 'glide']] as const) {
    if (index !== 1) {
      const generation = craft(bTrace, 'blue')!.generation;
      await a.keyboard.press('r');
      await until('Both clients should see the shared reset', () =>
        craft(aTrace, 'blue')?.generation === generation + 1 && craft(bTrace, 'blue')?.generation === generation + 1);
    }
    await pointGunner(strikeTargets[index].position, targetMarkerHeight);
    const target = strikeTargets[index].id;
    await b.keyboard.press('t');
    await until('Both stations should see the designated target', () =>
      craft(aTrace, 'blue')?.crew?.designation === target && craft(bTrace, 'blue')?.crew?.designation === target);
    await b.keyboard.press('g');
    if (style === 'glide') await b.keyboard.press('g');
    await until('The gunner should see weapon selection', () => craft(bTrace, 'blue')?.crew?.weapon === style);
    if (index === 1) await a.keyboard.down('d');
    await b.keyboard.press('Space');
    await until('The pilot should see the guided game shot in flight', () => aTrace.latest()?.strike?.drops.some(
      (drop) => drop.style === style));
    if (index === 1) await a.keyboard.up('d');
    await until('The marked target should be destroyed', () => bTrace.latest()?.strike?.targets[index].health === 0);
  }

  const completedCrew = await until('Both crew stations should complete the mission', () => {
    const snapshot = bTrace.latest();
    return snapshot?.strike?.complete ? snapshot : undefined;
  });
  const pilotCrew = await until('The pilot should receive the same completion snapshot', () => aTrace.atTick(completedCrew.tick));
  assert.deepEqual(pilotCrew.strike, completedCrew.strike);
  assert.equal(completedCrew.strike?.score, 500);
  await button(a, 'Lobby').click();
  await b.getByText('Pilot away', { exact: false }).waitFor();
  await button(b, 'Lobby').click();
  await button(a, 'Gunner').click();
  await button(b, 'Pilot').click();
  await a.getByText('Tandem trainer · Gunner', { exact: true }).waitFor();
  await b.getByText('Tandem trainer · Pilot', { exact: true }).waitFor();
  assert.equal(bTrace.latest()?.aircraft.length, 1);
  console.log('Crew: concurrent pilot and turret fire, heading hold override, shared marking, pulse and glide hits, completion and seat swap');
  await leave(a);
  await leave(b);
  await create('fortress', 'escort');
  await button(a, 'Pilot').click();
  await button(b, 'Gunner').click();
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  await a.keyboard.press('h');
  const convoyMotion = await until('The convoy should move with Route Assist active', () => {
    const snap = bTrace.latest();
    return snap?.aircraft[0].headingHold && (snap.strike?.convoy?.progress ?? 0) > 0.04 ? snap : undefined;
  });
  const pilotMotion = await until('Both clients should receive the same moving-target tick', () =>
    aTrace.atTick(convoyMotion.tick));
  assert.deepEqual(pilotMotion.strike, convoyMotion.strike);
  assert.notDeepEqual(convoyMotion.strike?.targets[0].position, [-316, 0, 105]);

  const movingAim = (index: number): Vec3 => {
    const snapshot = bTrace.latest()!;
    const [x, y, z] = snapshot.strike!.targets[index].position!;
    const origin = snapshot.aircraft[0].position;
    const previous = bTrace.atTick(snapshot.tick - 3) ?? bTrace.atTick(snapshot.tick - 2);
    const old = previous?.strike?.targets[index].position;
    if (!previous || !old) return [x, y, z];
    const scale = Math.hypot(x - origin[0], y - origin[1], z - origin[2]) / tracerSpeed * 30 / (snapshot.tick - previous.tick);
    return [x + (x - old[0]) * scale, y + (y - old[1]) * scale, z + (z - old[2]) * scale];
  };
  const targetHealth = (index: number) => bTrace.latest()?.strike?.targets[index].health;
  const trackWithTurret = async (index: number, point: (index: number) => Promise<void>) => {
    await point(index);
    await b.keyboard.down('Space');
    for (let i = 0; i < 60 && targetHealth(index); i++) {
      await point(index);
      await delay(50);
    }
    await b.keyboard.up('Space');
    assert.equal(targetHealth(index), 0);
  };
  const trackWithBurst = async (index: number, point: (index: number) => Promise<void>) => {
    for (let shot = 0; shot < 3 && targetHealth(index); shot++) {
      await until('The moving target should arrive and the burst cannon should be ready', () => {
        const snap = bTrace.latest();
        return snap?.strike?.targets[index].active !== false && !!snap?.aircraft[0]?.crew &&
          snap.aircraft[0].crew.readyAt.burst <= snap.tick;
      });
      if (!targetHealth(index)) break;
      await point(index);
      await b.keyboard.press('Space');
      await delay(500);
    }
    await until('A burst should disable the tracked moving target', () => targetHealth(index) === 0);
  };
  const pointScout = (index: number) => pointGunner(movingAim(index), 2);
  await trackWithTurret(0, pointScout);
  await b.keyboard.press('g');
  await until('The other station should see the selected burst cannon', () => craft(aTrace, 'blue')?.crew?.weapon === 'burst');
  for (const index of [1, 2]) await trackWithBurst(index, pointScout);
  await a.keyboard.down('d');
  await until('Manual bank input should disengage Route Assist on both clients', () =>
    craft(aTrace, 'blue')?.headingHold === false && craft(bTrace, 'blue')?.headingHold === false);
  await a.keyboard.up('d');
  await a.keyboard.press('h');
  await until('The pilot should be able to reengage Route Assist', () => craft(bTrace, 'blue')?.headingHold);
  await a.getByText('Convoy secured · 600 pts', { exact: true }).waitFor({ timeout: 35_000 });
  const victory = bTrace.latest()!;
  assert.equal(victory.strike?.convoy?.progress, 1);
  const pilotVictory = await until('Both clients should see the same escort victory', () => aTrace.atTick(victory.tick));
  assert.deepEqual(pilotVictory.strike, victory.strike);

  await button(a, 'Restart range').click();
  await until('Escorting again should reset the convoy and enemies', () => bTrace.latest()?.strike?.run === 1);
  await b.getByText('Convoy lost · 0 pts', { exact: true }).waitFor({ timeout: 35_000 });
  const defeat = bTrace.latest()!;
  assert.equal(defeat.strike?.convoy?.failed, true);
  const pilotDefeat = await until('Both clients should see the same escort failure', () => aTrace.atTick(defeat.tick));
  assert.deepEqual(pilotDefeat.strike, defeat.strike);
  console.log('Fortress: shared moving targets, two side weapons, Route Assist override, synchronized rescue and loss');
  await leave(a);
  await leave(b);
  await create('bomber', 'defense');
  await button(b, 'Gunner').click();
  await button(a, 'Pilot').click();
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  await a.keyboard.down('d');
  await until('The pilot should be able to bank the bomber', () => Math.abs(bank(craft(aTrace, 'blue'))) > 0.045);
  await a.keyboard.up('d');
  const damaged = await until('The rear crew should see a drone hull hit', () => {
    const snap = bTrace.latest();
    return snap && (snap.strike?.defense?.hull ?? 100) < 100 ? snap : undefined;
  });
  const pilotDamaged = await until('The pilot should receive the same hull damage tick', () => aTrace.atTick(damaged.tick));
  assert.deepEqual(pilotDamaged.strike, damaged.strike);
  assert.ok(damaged.strike?.events.some((event) => event.kind === 'hull'));
  const pointDrone = (index: number) => {
    const position = movingAim(index);
    return pointGunner(position, position[1]);
  };

  await trackWithTurret(0, pointDrone);
  await b.keyboard.press('g');
  await until('The gunner should select the burst cannon', () => craft(aTrace, 'blue')?.crew?.weapon === 'burst');
  await trackWithBurst(1, pointDrone);
  await a.getByText('Drop payload now', { exact: true }).waitFor();
  await a.keyboard.press('b');
  await until('The gunner should see the payload delivered', () => bTrace.latest()?.strike?.defense?.stage === 'exit');

  for (const index of [2, 3]) {
    await until('The second wave should arrive', () => bTrace.latest()?.strike?.targets[index].active);
    await trackWithBurst(index, pointDrone);
  }
  await a.getByText('Sortie complete · 850 pts', { exact: true }).waitFor({ timeout: 25_000 });
  const victorySortie = await until('The gunner should receive the same sortie victory', () => {
    const snap = bTrace.latest();
    return snap?.strike?.complete ? snap : undefined;
  });
  const pilotSortie = await until('The pilot should receive the sortie victory tick', () => aTrace.atTick(victorySortie.tick));
  assert.deepEqual(pilotSortie.strike, victorySortie.strike);
  assert.equal(victorySortie.strike?.defense?.stage, 'secured');

  await button(a, 'Restart range').click();
  await until('Both crew stations should see a fresh sortie', () =>
    bTrace.latest()?.strike?.run === 1 && craft(bTrace, 'blue')?.weapons?.bomb === 1);
  await b.getByText('Bomber lost · 0 pts', { exact: true }).waitFor({ timeout: 35_000 });
  const lostSortie = bTrace.latest()!;
  const pilotLoss = await until('Both crew stations should see the same sortie loss', () => aTrace.atTick(lostSortie.tick));
  assert.deepEqual(pilotLoss.strike, lostSortie.strike);
  assert.equal(lostSortie.strike?.defense?.hull, 0);
  console.log('Bomber: rear turret and burst, shared hull hits, pilot payload and exit, synchronized loss and retry');

  await leave(a);
  await leave(b);
  await create('bomber', 'endless', 'relaxed');
  await button(b, 'Gunner').click();
  await button(a, 'Pilot').click();
  await launch(a, b);
  await a.getByText('Defend the bomber', { exact: true }).waitFor();
  assert.equal(await button(a, 'Drop payload').isVisible(), false);
  await until('The endless room should start with the chosen intensity and spawn a drone', () => {
    const strike = bTrace.latest()?.strike;
    return strike?.activity === 'endless' && strike.defense?.intensity === 'relaxed' &&
      strike.defense.wave === 1 && strike.targets[0].active;
  });
  console.log('Endless defense: room creation, selected intensity, first wave, and survival cockpit');
  await leave(a);
  await leave(b);
  await create('rotary', 'rotor-strike');
  await button(b, 'Gunner').click();
  await button(a, 'Pilot').click();
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  await a.keyboard.press('h');
  await until('Both stations should see Hover Hold', () =>
    craft(aTrace, 'blue')?.rotaryHold === 'hover' && craft(bTrace, 'blue')?.rotaryHold === 'hover');
  await a.keyboard.down('d');
  await until('Cyclic should move the helicopter and keep Altitude Hold', () => {
    const state = craft(bTrace, 'blue');
    return state?.rotaryHold === 'altitude' && state.position[0] > -230.5 && Math.abs(state.position[1] - 34) < 0.15;
  });
  await a.keyboard.up('d');

  await a.keyboard.press('r');
  await until('Both stations should return to the helicopter approach', () =>
    craft(aTrace, 'blue')?.generation === 1 && craft(bTrace, 'blue')?.generation === 1);
  await a.keyboard.press('h');
  await until('Hover Hold should recapture the approach', () => craft(bTrace, 'blue')?.rotaryHold === 'hover');
  await pointGunner(rotorTargets[1].position, rotorMarkerHeight);
  await b.keyboard.press('t');
  await until('Both helicopter stations should see the mark', () =>
    craft(aTrace, 'blue')?.crew?.designation === 'ridge-2' && craft(bTrace, 'blue')?.crew?.designation === 'ridge-2');
  await b.keyboard.press('g');
  await until('Pulse selection should reach both stations', () => craft(aTrace, 'blue')?.crew?.weapon === 'pulse');
  await a.keyboard.down('Space');
  await b.keyboard.press('Space');
  await until('The pilot gun and guided shot should operate on the shared helicopter together', () => {
    const strike = bTrace.latest()?.strike;
    return strike?.events.some((e) => e.kind === 'gun' && !e.station) &&
      strike.drops.some((drop) => drop.style === 'pulse');
  });
  await a.keyboard.up('Space');
  await until('Pulse should resolve against the marked target', () => bTrace.latest()?.strike?.targets[1].health === 0);
  await b.keyboard.press('g');
  await until('Glide bomb selection should reach the pilot', () => craft(aTrace, 'blue')?.crew?.weapon === 'glide');
  const glideTargets = [0, 2, 3].filter((index) => (bTrace.latest()?.strike?.targets[index].health ?? 0) > 0);
  assert.ok(glideTargets.length > 0);
  for (const index of glideTargets) {
    await until('Glide bomb cooling period should end', () => {
      const snap = bTrace.latest()!;
      return snap.aircraft[0].crew!.readyAt.glide <= snap.tick;
    });
    await pointGunner(rotorTargets[index].position, rotorMarkerHeight);
    await b.keyboard.press('t');
    await until('The pilot should receive the new mark', () => craft(aTrace, 'blue')?.crew?.designation === rotorTargets[index].id);
    await b.keyboard.press('Space');
    await until('Glide bomb should disable the marked target', () => bTrace.latest()?.strike?.targets[index].health === 0);
  }
  await a.getByText('Strike complete · 500 pts', { exact: true }).waitFor();
  const rotorVictory = await until('The gunner should receive the helicopter victory', () => {
    const snap = bTrace.latest();
    return snap?.strike?.complete ? snap : undefined;
  });
  const rotorPilot = await until('Both helicopter stations should see the same victory tick', () => aTrace.atTick(rotorVictory.tick));
  assert.deepEqual(rotorPilot, rotorVictory);
  await button(a, 'Restart range').click();
  await until('Helicopter retry should reset targets, weapons, and the hold', () => {
    const snap = bTrace.latest()!;
    return snap.strike?.run === 1 && snap.strike.score === 0 && !snap.aircraft[0].rotaryHold &&
      snap.aircraft[0].weapons?.gun === 80 && snap.aircraft[0].crew?.ammo.glide === 3;
  });
  console.log('Helicopter strike: hover and altitude hold, concurrent pilot fire and designation, both guided hits, shared victory and retry');
  {
    await Promise.all([leave(a), leave(b)]);
    await Promise.all([button(a, 'Create flight profile').click(), button(b, 'Create flight profile').click()]);
    await Promise.all([a.getByText('Balance · 0 credits').waitFor(), b.getByText('Balance · 0 credits').waitFor()]);
    await button(a, 'Start arcade game').click();
    await a.locator('#briefing').waitFor();
    assert.deepEqual(await a.locator('#mission option').allTextContents(), ['Training strike']);
    const arcadeInvite = a.url();
    await b.goto(arcadeInvite);
    await b.getByText('2/2 players', { exact: false }).waitFor();
    await Promise.all([button(a, 'Blue · Pilot').click(), button(b, 'Orange · Pilot').click()]);
    await launch(a, b);
    assert.equal(await button(a, 'Drop bomb').isVisible(), false);
    await Promise.all([a.keyboard.down('Space'), b.keyboard.down('Space')]);
    await aimTrainers([() => 0, () => 1], () => Boolean(bTrace.latest()?.strike?.complete), 'Both profiles should finish the two-target strike');
    for (const page of pages) {
      await page.getByText('Mission complete · Targets +20 · Objectives +20 · Completion +20', { exact: true }).filter({ visible: true }).waitFor();
      await page.keyboard.up('Space');
    }
    await Promise.all(pages.map((page) => button(page, 'Lobby').click()));
    await a.getByText('Balance · 60 credits').waitFor();
    await b.getByText('Balance · 60 credits').waitFor();
    const firstRun = aTrace.latest()!;
    assert.equal(firstRun.phase, 'debrief');
    await button(a, 'Back to briefing').click();
    await button(a, 'Missions · Second Shift · 40').click();
    await a.getByText('Balance · 20 credits').waitFor();
    await button(b, 'Aircraft · Tandem trainer · 40').click();
    await b.getByText('Balance · 20 credits').waitFor();
    await a.getByLabel('Mission', { exact: true }).selectOption('second-shift');
    await b.locator('#briefing-summary').filter({ hasText: 'Second Shift' }).waitFor();
    assert.ok(await button(a, 'Launch').isDisabled());
    await Promise.all([button(a, 'Blue · Pilot').click(), button(b, 'Orange · Pilot').click()]);
    await launch(a, b);
    const secondRun = await until('Both clients should see the clean Second Shift launch', () => {
      const snapshot = bTrace.latest();
      return snapshot?.phase === 'flying' && snapshot.plan.sortie === 'second-shift' ? snapshot : undefined;
    });
    assert.ok(secondRun.tick > firstRun.tick);
    assert.equal(secondRun.strike?.score, 0);
    assert.equal(secondRun.strike?.targets.length, 4);
    assert.ok(secondRun.strike?.targets.every((target) => target.health > 0));
    assert.deepEqual(secondRun.aircraft.map((aircraft) => aircraft.generation),
      firstRun.aircraft.map((aircraft) => aircraft.generation + 1));
    for (const page of pages) assert.equal(page.url(), arcadeInvite);
    await Promise.all(pages.map((page) => button(page, 'Lobby').click()));
    await button(a, 'Back to briefing').click();
    await a.getByLabel('Mission', { exact: true }).selectOption('starter');
    await b.locator('#briefing-summary').filter({ hasText: 'Training strike' }).waitFor();
    await Promise.all([button(a, 'Blue · Pilot').click(), button(b, 'Orange · Pilot').click()]);
    await launch(a, b);
    await Promise.all(pages.map((page) => page.keyboard.down('Space')));
    await aimTrainers([() => 0, () => 1], () => Boolean(bTrace.latest()?.strike?.complete), 'Training replay should earn another 60 credits');
    for (const page of pages) {
      await page.keyboard.up('Space');
      await page.getByText('Mission complete · Targets +20 · Objectives +20 · Completion +20', { exact: true }).filter({ visible: true }).waitFor();
      await button(page, 'Lobby').click();
    }
    await button(a, 'Back to briefing').click();
    await button(a, 'Aircraft · Swift and Outer Island · 80').click();
    await a.getByText('Balance · 0 credits', { exact: true }).waitFor();
    await a.getByLabel('Mission', { exact: true }).selectOption('arc-practice');
    await b.locator('#briefing-summary').filter({ hasText: 'Outer Island · Swift + Swift' }).waitFor();
    await Promise.all([button(a, 'Blue · Pilot').click(), button(b, 'Orange · Pilot').click()]);
    await launch(a, b);
    await a.getByText('Arc repeater ∞ · Bomb 0', { exact: true }).waitFor();
    const generation = craft(aTrace, 'blue')!.generation;
    await a.keyboard.press('r');
    await until('The practice reset should restore the Swift approach', () => craft(aTrace, 'blue')?.generation === generation + 1);
    await a.keyboard.down('Space');
    await aimTrainers([() => 0], () => bTrace.latest()?.strike?.targets[0].health === 0,
      'The crew should see the Arc repeater break the shield target', arcPracticeTargets);
    await a.keyboard.up('Space');
    await a.getByText('Unscored practice', { exact: true }).filter({ visible: true }).waitFor();
    await Promise.all(pages.map((page) => button(page, 'Lobby').click()));
    await button(a, 'Back to briefing').click();
    await a.getByLabel('Mission', { exact: true }).selectOption('outer-strike');
    await a.getByLabel('Armor difficulty').selectOption('hard');
    await b.locator('#briefing-summary').filter({ hasText: 'Swift + Swift · Hard' }).waitFor();
    await Promise.all([button(a, 'Blue · Pilot').click(), button(b, 'Orange · Pilot').click()]);
    await launch(a, b);
    await b.getByText('Targets 0/3 · Vault sealed · 0 pts', { exact: true }).waitFor();
    assert.equal(bTrace.latest()?.strike?.activity, 'outer-strike');
    await Promise.all(pages.map((page) => button(page, 'Lobby').click()));
    await button(a, 'Back to briefing').click();
    await a.getByLabel('Mission', { exact: true }).selectOption('starter');
    await b.locator('#briefing-summary').filter({ hasText: 'Starter Island · Trainer + Trainer' }).waitFor();
    for (const page of pages) assert.equal(page.url(), arcadeInvite);
    console.log('Outer Island: bought with earned credits, practiced the Arc repeater, changed armor difficulty, and returned to Starter Island on the same invite');
    await Promise.all(pages.map(leave));
    await a.reload();
    await a.getByText('Balance · 0 credits', { exact: true }).waitFor();
    await button(a, 'Missions · Second Shift · Owned').waitFor();
    // The host lacks the Tandem; the guest suggests the sortie they unlocked and the host accepts it.
    await button(a, 'Start arcade game').click();
    await a.locator('#briefing').waitFor();
    await b.goto(a.url());
    await b.getByText('2/2 players', { exact: false }).waitFor();
    await b.getByLabel('Suggest a mission', { exact: true }).selectOption('tandem');
    await b.getByText('Suggested to the host · Tandem crew sortie', { exact: true }).waitFor();
    await a.locator('#suggestion-text').filter({ hasText: 'Your crewmate suggests Tandem crew sortie' }).waitFor();
    await button(a, 'Accept suggestion').click();
    await b.locator('#briefing-summary').filter({ hasText: 'Tandem trainer' }).waitFor();
    await a.getByText('Shared by your crewmate · Tandem crew sortie · Tandem trainer', { exact: true }).waitFor();
    assert.equal(await b.locator('#shared-summary').isVisible(), false, 'the owner sees no shared note');
    await Promise.all([button(b, 'Pilot').click(), button(a, 'Gunner').click()]);
    await launch(a, b);
    await a.getByText('Tandem trainer · Gunner', { exact: true }).waitFor();
    const lesson = a.locator('#gunner-lesson');
    await lesson.getByText('Aim the nose turret').waitFor();
    assert.equal(await b.locator('#gunner-lesson').isVisible(), false);
    await button(a, 'Next').click();
    await lesson.getByText('Fire the nose turret').waitFor();
    await button(a, 'Resume controls').click();
    await a.keyboard.down('Space');
    const firing = await until('Gunner should fire after completing the lesson', () => {
      const aim = aTrace.lastAim();
      return aim?.fire ? aim : undefined;
    });
    await button(a, 'Gunner help').click();
    await lesson.getByText('Aim the nose turret').waitFor();
    const idle = await until('Opening help should release the gunner input', () => aTrace.lastIdle() > firing.seq && aTrace.lastIdle());
    const pilotSequence = bTrace.lastFlight()!.seq;
    await until('The pilot should keep flying while the gunner reads help', () => (bTrace.lastFlight()?.seq ?? 0) > pilotSequence + 2);
    assert.ok(aTrace.lastAim()!.seq < idle, 'Gunner should send no aim or fire while reading');
    await button(a, 'Skip lesson').click();
    await until('Skipping help should resume aim with a neutral trigger', () => {
      const aim = aTrace.lastAim();
      return aim && aim.seq > idle && !aim.fire;
    });
    await a.keyboard.up('Space');
    await a.reload();
    await button(a, 'Gunner').click();
    await button(a, 'Gunner help').waitFor();
    assert.equal(await lesson.isVisible(), false);
    console.log('Tandem lesson: first-use prompts, held-input release, uninterrupted pilot, and persistence on rejoin');
    console.log('Arcade: exact personal rewards, same-invite mission change, clean relaunch, saved unlocks, and a guest-suggested shared aircraft');
    await Promise.all(pages.map(leave));
  }
  assert.deepEqual(errors, []);
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
