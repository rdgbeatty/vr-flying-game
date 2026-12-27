import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, type Page } from 'playwright';
import { bankAngle, clamp, orientationFromEuler, radians, rotateVector, type Vec3 } from '../src/shared/flight-math.ts';
import { aircraftDefinitions, wrapAngle, type AircraftDefinition } from '../src/shared/aircraft.ts';
import { rotorMarkerHeight, rotorTargets } from '../src/shared/missions/rotor-strike.ts';
import { rangeMarkerHeight as targetMarkerHeight, rangeTargets as strikeTargets } from '../src/shared/missions/range.ts';
import { firstStrike } from '../src/shared/missions/lessons.ts';
import { convoyStart, islandEscortTheater } from '../src/shared/missions/escort.ts';
import { maps } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { missionPlace } from '../src/shared/missions/places.ts';
import { items, type Item } from '../src/shared/progression.ts';
import { signSheets, type Action } from '../src/client/lobby/dispatch/model.ts';
import { theaterTargets } from '../src/client/theater-targets.ts';
import { tracerSpeed } from '../src/shared/weapons.ts';
import { trainerAim } from './trainer-aim.ts';
import type { AircraftSnapshot, ClientMessage, Snapshot } from '../src/shared/protocol.ts';
import type { Activity } from '../src/shared/strike.ts';
import { plan, type Preset } from './rooms.ts';

const { values: { scenario } } = parseArgs({ options: { scenario: { type: 'string' } } });
// The scenarios are independent, so they can also run side by side against one server.
const scenarios = { 'separate-aircraft': separateAircraft, 'seat-swap': seatSwapScenario, missions: missionScenarios, arcade: arcadeScenario,
  veteran: veteranScenario, dispatch: dispatchScenario, 'dispatch-vr': dispatchVrScenario };
if (scenario !== undefined && !Object.hasOwn(scenarios, scenario)) {
  throw new Error(`Unknown browser scenario ${JSON.stringify(scenario)}. Use --scenario with one of ${Object.keys(scenarios).join(', ')}.`);
}

const origin = process.env.FLIGHT_TEST_URL ?? 'http://127.0.0.1:8443/';
const softwareGL = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
const browsers = await Promise.all([chromium.launch(softwareGL), chromium.launch(softwareGL)]);
const contexts = await Promise.all(browsers.map((browser) => browser.newContext({
  viewport: { width: 1050, height: 730 },
  // Keep the layout and pointer coordinates while reducing contention between software renderers.
  deviceScaleFactor: 0.25,
})));
const pages = await Promise.all(contexts.map((context) => context.newPage()));
const observe = (page: Page) => page.addInitScript(() => {
  // Observe actual draw calls so a successful hit alone cannot pass the Portside regression.
  const devtools = new EventTarget();
  Reflect.set(window, '__THREE_DEVTOOLS__', devtools);
  devtools.addEventListener('observe', (event) => {
    const renderer = (event as CustomEvent).detail;
    if (!renderer.isWebGLRenderer) return;
    const draw = renderer.renderBufferDirect;
    renderer.renderBufferDirect = function (...args: unknown[]) {
      // The dispatch desk has no elements to click, so its test finds the parts in the drawn scene.
      if ((args[1] as { isScene?: boolean } | null)?.isScene) Reflect.set(window, 'drawn', { camera: args[0], scene: args[1] });
      const mesh = args[4] as { name: string; scale: { y: number }; geometry: { type: string } };
      if (mesh.name === 'Local first light' && Math.abs(mesh.scale.y - 2) < 1e-5) {
        Reflect.set(window, 'nearLaunches', (Reflect.get(window, 'nearLaunches') ?? 0) + 1);
      }
      if (mesh.name === 'Strike effect' && mesh.geometry.type === 'CylinderGeometry' && mesh.scale.y > 0 &&
          (args[3] as { color: { getHex(): number } }).color.getHex() === 0xffcf76) {
        Reflect.set(window, 'drewGoldTracer', true);
      }
      return draw.apply(this, args);
    };
  });
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (payload) {
    const test = Reflect.get(window, 'trainerFlight');
    if (test && typeof payload === 'string' && new URL(this.url).pathname === '/flight') {
      const message = JSON.parse(payload);
      if (message.type === 'flight' && message.weapons?.gun) payload = JSON.stringify({ ...message, ...test });
    }
    return send.call(this, payload);
  };
});
await Promise.all(pages.map(observe));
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
        const previous = snapshot?.code === message.code ? snapshot : undefined;
        if (!previous) history.clear();
        const strike = message.strike as Snapshot['strike'];
        const { theater, map } = mission(strike?.activity ?? message.plan.mission);
        if (strike?.theater && theater && map === 'island') {
          strike.targets = theaterTargets(strike, theater, (x, z) => maps.island.terrain.heightAt(x, z), previous?.strike);
          // The two connections can receive health deltas on different frames. Compare expanded state.
          strike.theater.health = [];
        }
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

// Time limits use the steady clock. Under WSL the wall clock can jump forward by seconds, which cuts a limit short.
async function until<T>(description: string, sample: () => T | undefined | false, ms = 8000): Promise<T> {
  const expires = performance.now() + ms;
  do {
    const value = sample();
    if (value) return value;
    await delay(25);
  } while (performance.now() < expires);
  assert.fail(description);
}

const [a, b] = pages;
const aTrace = trace(a);
const bTrace = trace(b);
const craft = (client: ReturnType<typeof trace>, id: string) => client.latest()?.aircraft.find((item) => item.id === id);
const bank = (aircraft: AircraftSnapshot | undefined) => aircraft ? bankAngle(aircraft.orientation) : 0;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tile = (page: Page, id: string) => page.locator(`[data-tile="${id}"]`);
/** A crew action on the desktop flight panel, drawn from the same menu as the VR crew screen. */
const crew = (page: Page, id: string) => page.locator(`#crew-actions [data-tile="${id}"]`);
const continueFlying = (page: Page) => button(page, 'Continue Flying').click();
const returnToMenu = (page: Page) => button(page, 'Return to Menu').click();
/** Retry asks for a second press before it restarts the mission. */
const retry = async (page: Page) => {
  if (await button(page, 'Continue Flying').isVisible()) await continueFlying(page);
  await crew(page, 'retry').click();
  await crew(page, 'retry').filter({ hasText: 'Confirm retry' }).click();
};
/** Plans a practice game through the briefing tiles: mission, then the host's aircraft. */
const create = async (layout: Preset, activity: Activity = 'flight',
  join: 'invite' | 'listed' | 'later' = 'invite') => {
  if (join === 'listed') {
    await b.goto(origin);
    await button(b, 'Join game').click();
  }
  await a.goto(`${origin}/?practice`);
  await button(a, 'Start practice game').click();
  const chosen = plan(layout, activity);
  await tile(a, 'mission').click();
  await tile(a, `place-${missionPlace(activity)}`).click();
  await tile(a, activity).click();
  await until('Host should see the selected mission', () => aTrace.latest()?.plan.mission === activity);
  await tile(a, 'aircraft').click();
  await tile(a, chosen.aircraft[0]).click();
  await until('The saved briefing should match the flight plan', () => {
    const actual = aTrace.latest()?.plan;
    return actual?.mission === activity && actual.aircraft[0] === chosen.aircraft[0];
  });
  const invite = a.url();
  if (join === 'listed') {
    const code = new URL(invite).searchParams.get('room');
    assert.ok(code, 'Host should receive an invite');
    await b.locator(`[data-tile="game-${code}"]`).click();
  } else if (join === 'invite') {
    await b.goto(invite);
  }
  if (join !== 'later') {
    await b.getByText('2/2 players', { exact: false }).first().waitFor();
    await until('The crew should fly the planned aircraft with both players seated', () => {
      const snapshot = aTrace.latest();
      return snapshot && snapshot.plan.aircraft.join() === chosen.aircraft.join() && snapshot.seats.filter((seat) => seat.occupant).length === 2;
    });
  }
  return invite;
};

/** The guest readies; launching is the host's own ready. */
const launch = async (host: Page, guest?: Page) => {
  if (guest) {
    await button(guest, 'Ready').click();
    await button(host, 'Launch').and(host.locator(':enabled')).waitFor();
  }
  await button(host, 'Launch').click();
  await host.locator('#telemetry').waitFor();
  if (guest) await guest.locator('#telemetry').waitFor();
};

const leave = async (page: Page) => {
  const lobby = crew(page, 'lobby');
  if (await button(page, 'Return to Menu').isVisible()) await returnToMenu(page);
  else if (await lobby.isVisible()) await lobby.click();
  await button(page, 'Leave game').click();
  // Home is the dispatch desk for a page that opted in.
  await tile(page, 'start').or(page.locator('#lobby.dispatch')).locator('visible=true').first().waitFor();
};

async function aimTrainers(targets: (() => number | undefined)[], finished: () => boolean, label: string,
  specs: readonly { position: Vec3 }[] = strikeTargets, attempts = 120) {
  for (let attempt = 0; attempt < attempts; attempt++) {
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

async function separateAircraft() {
  await create('separate', 'flight', 'listed');
  await launch(a, b);
  // Orange flies Assist, whose wings level when the held input clears.
  await b.keyboard.press('f');
  await until('Orange should switch to Assist', () => craft(aTrace, 'orange')?.assist === true);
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
}

async function missionScenarios() {
  const invite = await create('shared');
  await launch(a, b);
  await a.keyboard.down('a');
  await b.mouse.move(812, 330);
  const bulwark = await until<AircraftSnapshot>('Pilot banking and observer aiming should coexist', () => {
    const state = craft(bTrace, 'blue');
    return state && bank(state) > 0.1 && Math.abs(state.aim.yaw) > 0.15 ? state : undefined;
  });
  await b.mouse.down({ button: 'right' });
  await b.mouse.move(960, 370);
  await b.mouse.up({ button: 'right' });
  await b.keyboard.press('r');
  await delay(350);
  assert.deepEqual(craft(aTrace, 'blue')?.aim, bulwark.aim);
  assert.equal(craft(aTrace, 'blue')?.generation, 0);
  assert.ok(bank(craft(aTrace, 'blue')) > 0.1);
  await a.keyboard.up('a');
  await a.keyboard.press('r');
  await until('Both clients should see the reset before the roll', () =>
    craft(aTrace, 'blue')?.generation === 1 && craft(bTrace, 'blue')?.generation === 1);
  // Fixed-wing aircraft start in Direct (ADR 73).
  await until('Direct mode should be visible to the observer', () => craft(bTrace, 'blue')?.assist === false);
  let previousBank = bank(craft(bTrace, 'blue'));
  let totalBank = 0;
  let invertedTick: number | undefined;
  await a.keyboard.down('d');
  await until('The observer should see a continuous full roll', () => {
    const snapshot = bTrace.latest();
    const state = craft(bTrace, 'blue');
    if (!snapshot || !state) return false;
    // The nose drops during the roll, so the aircraft is never exactly upside down. The bank below proves the full circle.
    if (rotateVector(state.orientation, 0, 1, 0)[1] < -0.5) invertedTick ??= snapshot.tick;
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
  await until('Pilot should still be in Direct after the reset', () => craft(aTrace, 'blue')?.assist === false);
  await a.keyboard.down('s');
  await a.locator('#telemetry').filter({ hasText: /\bSTALL\b/ }).waitFor();
  await until('The observer should see the same stall', () => craft(bTrace, 'blue')?.aero?.stall === 'stalled');
  await a.keyboard.up('s');
  await until('Unloading should clear the stall', () => craft(bTrace, 'blue')?.aero?.stall === 'normal');
  await a.reload();
  await button(a, 'Take the pilot seat').click();
  await a.locator('#telemetry').waitFor();
  await until('Reload should rejoin the same aircraft', () => bTrace.latest()?.players === 2 &&
    bTrace.latest()?.aircraft.length === 1 && Boolean(bTrace.latest()?.seats[0].occupant));
  assert.equal(a.url(), invite);
  await leave(a);
  await leave(b);
  console.log('Shared aircraft: simultaneous aim and flight, independent look, continuous roll, stall cue, refresh/reclaim');

  await create('rotary');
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
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  await a.keyboard.down('Space');
  await aimTrainers([() => 0], () => bTrace.latest()?.strike?.targets[0].health === 0,
    'Blue should destroy the first west target using its gun');
  await a.keyboard.up('Space');
  // From about 43 m at 44 m/s the bomb falls for about 4.6 s and lands about 200 m ahead, on east-2 (ADR 62).
  await until('Orange should approach its bomb window', () =>
    (craft(bTrace, 'orange')?.position[2] ?? 0) < -145);
  await b.keyboard.press('b');
  await until('A dropped bomb should be visible to the other client', () => aTrace.latest()?.strike?.drops.length === 1);
  await until('The orange bomb should register an impact', () => aTrace.latest()?.strike?.events.some(
    (event) => event.kind === 'impact' && event.aircraftId === 'orange'));
  const strikeDamage = await until('Both pilots should see the ground strike results', () => {
    const snapshot = bTrace.latest();
    return snapshot?.strike?.targets[0].health === 0 && snapshot.strike.targets[3].health === 0 ? snapshot : undefined;
  });
  assert.equal(strikeDamage.strike?.score, 250);
  const match = await until('Host should receive the same damage tick', () => aTrace.atTick(strikeDamage.tick));
  assert.deepEqual(match.strike, strikeDamage.strike);
  await retry(a);
  await until('Both clients should see a new strike run', () =>
    aTrace.latest()?.strike?.run === 1 && bTrace.latest()?.strike?.run === 1 && bTrace.latest()?.strike?.score === 0);
  assert.ok(bTrace.latest()?.strike?.targets.every((target) => target.health > 0));
  console.log('Strike: shared gun damage, bomb impact, matched score, host restart');

  await leave(a);
  await leave(b);
  const rangeInvite = await create('separate', 'range', 'later');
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
  // Several markers are within the release cone of one another on the approach.
  const clearGunnerLock = async () => {
    const { width, height } = b.viewportSize()!;
    await b.mouse.move(width / 2, height * 0.12);
    await until('The gunner should point above the range and release any held lock', () => {
      const state = craft(bTrace, 'blue');
      return state && state.aim.pitch > 0.25 && state.crew?.designation === null;
    });
  };
  /**
   * The Seeker (ADR 63): J takes it from its clip or opens the Bulwark's lid, the gunner holds it on a target's body, 2 m above the ground,
   * until both crew see the lock, and Space launches it. J then puts it back.
   */
  const seekTarget = async ({ id, position }: { id: string; position: Vec3 }, activity: Activity) => {
    await b.keyboard.press('j');
    await pointGunner(position, maps[mission(activity).map].terrain.heightAt(position[0], position[2]) + 2);
    await until(`Both stations should see the Seeker lock on ${id}`, () =>
      craft(aTrace, 'blue')?.seeker?.locked && craft(bTrace, 'blue')?.seeker?.target === id && craft(bTrace, 'blue')?.seeker?.locked);
    await b.locator('#weapon-status').filter({ hasText: /Seeker \d locked/ }).waitFor();
  };
  const lockGunnerTarget = async ({ id, position }: { id: string; position: Vec3 }, height: number) => {
    await pointGunner(position, height);
    await until(`Both stations should see the automatic lock on ${id}`, () =>
      craft(aTrace, 'blue')?.crew?.designation === id && craft(bTrace, 'blue')?.crew?.designation === id);
  };
  const flyGlide = async ({ id, position }: { id: string; position: Vec3 }) => {
    const launch = await until('The pilot should see the flown Glide', () => aTrace.latest()?.strike?.glides?.[0]);
    const { width, height } = b.viewportSize()!;
    let steered = false;
    let commandSent = false;
    const untilTick = bTrace.latest()!.tick + 330;
    const deadline = performance.now() + 12_000;
    while (bTrace.latest()!.tick < untilTick && performance.now() < deadline) {
      const glide = bTrace.latest()?.strike?.glides?.[0];
      if (!glide) {
        if (commandSent) break;
        await delay(25);
        continue;
      }
      const dx = position[0] - glide.position[0], dz = position[2] - glide.position[2];
      const yawError = wrapAngle(Math.atan2(dx, -dz) - glide.yaw);
      const pitchError = Math.atan2(1 - glide.position[1], Math.hypot(dx, dz)) - glide.pitch;
      // The lock is on a raised marker. Use the mouse flight controls to dive toward the robot itself.
      await b.mouse.move(width * (0.5 + 0.45 * clamp(yawError * 6)), height * (0.5 - 0.45 * clamp(pitchError * 6)));
      const command = bTrace.lastAim();
      commandSent ||= command?.glide === launch.id && Math.abs(command.command.pitch) > 0.05;
      steered ||= glide.turnRate > 0 && Math.abs(glide.pitch - launch.pitch) > radians(1);
      await delay(30);
    }
    assert.ok(commandSent && steered, 'Desktop mouse steering should reach and turn the Glide');
    const result = bTrace.latest()?.strike;
    assert.equal(result?.targets.find((target) => target.id === id)?.health, 0, `A flown Glide should hit ${id}`);
    assert.ok(result?.events.some((event) => event.kind === 'impact' && event.shot === launch.id));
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
  await retry(a);
  await until('Crew restart should resupply both stations', () =>
    bTrace.latest()?.strike?.run === 1 && craft(bTrace, 'blue')?.crew?.ammo.turret === 90);

  // The Seeker flies on by itself while the pilot rolls away.
  await clearGunnerLock();
  await seekTarget(strikeTargets[1], 'crew');
  await a.keyboard.down('d');
  await b.keyboard.press('Space');
  await until('The pilot should see the Seeker in flight', () =>
    aTrace.latest()?.strike?.missiles?.some((missile) => missile.kind === 'seeker'));
  await b.keyboard.press('j');
  await a.keyboard.up('d');
  await until('The locked target should be destroyed', () => bTrace.latest()?.strike?.targets[1].health === 0);
  for (const index of [0, 2, 3]) {
    const generation = craft(bTrace, 'blue')!.generation;
    await a.keyboard.press('r');
    await until('Both clients should see the shared reset', () =>
      craft(aTrace, 'blue')?.generation === generation + 1 && craft(bTrace, 'blue')?.generation === generation + 1);
    await clearGunnerLock();
    await b.keyboard.press('g');
    await until('Both stations should see the glide bomb selected', () =>
      craft(aTrace, 'blue')?.crew?.weapon === 'glide' && craft(bTrace, 'blue')?.crew?.weapon === 'glide');
    await b.locator('#weapon-status').filter({ hasText: 'No lock' }).waitFor();
    await lockGunnerTarget(strikeTargets[index], targetMarkerHeight);
    await b.locator('#weapon-status').filter({ hasText: new RegExp('Lock ' + strikeTargets[index].id, 'i') }).waitFor();
    await b.keyboard.press('Space');
    await flyGlide(strikeTargets[index]);
  }

  const completedCrew = await until('Both crew stations should complete the mission', () => {
    const snapshot = bTrace.latest();
    return snapshot?.strike?.complete ? snapshot : undefined;
  });
  const pilotCrew = await until('The pilot should receive the same completion snapshot', () => aTrace.atTick(completedCrew.tick));
  assert.deepEqual(pilotCrew.strike, completedCrew.strike);
  assert.equal(completedCrew.strike?.score, 500);
  await Promise.all(pages.map((page) => page.getByRole('dialog', { name: 'Mission Complete' }).waitFor()));
  await continueFlying(a);
  assert.equal(await b.getByRole('dialog', { name: 'Mission Complete' }).isVisible(), true);
  await crew(a, 'lobby').click();
  await until('The autopilot should fly while only the gunner is aboard', () => bTrace.latest()?.aircraft[0].autopilot);
  await returnToMenu(b);
  await button(a, 'Take the gunner seat').click();
  await button(b, 'Take the pilot seat').click();
  await a.getByText('Bulwark · Gunner', { exact: true }).waitFor();
  await b.getByText('Bulwark · Pilot', { exact: true }).waitFor();
  assert.equal(bTrace.latest()?.aircraft.length, 1);
  console.log('Crew: concurrent pilot and turret fire, heading hold override, shared auto-lock, Seeker and glide hits, completion and seat swap');
  await leave(a);
  await leave(b);
  await create('fortress', 'escort');
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  await a.keyboard.press('h');
  const convoyMotion = await until('The convoy should move with Route Assist active', () => {
    const snap = bTrace.latest();
    const asset = snap?.strike?.theater?.assets?.[0];
    return snap?.aircraft[0].headingHold && asset && asset[3] < convoyStart[2] - 32 ? snap : undefined;
  });
  const pilotMotion = await until('Both clients should receive the same moving-target tick', () =>
    aTrace.atTick(convoyMotion.tick));
  assert.deepEqual(pilotMotion.strike, convoyMotion.strike);
  assert.notDeepEqual(convoyMotion.strike?.targets[0].position, islandEscortTheater.units[0].position);

  const movingAim = (index: number): Vec3 => {
    const snapshot = bTrace.latest()!;
    const [x, y, z] = snapshot.strike!.targets[index].position!;
    const { position: origin, velocity } = snapshot.aircraft[0];
    // Rounds carry the gunship's velocity, so aim behind the target by the distance it carries them.
    const flight = Math.hypot(x - origin[0], y - origin[1], z - origin[2]) / tracerSpeed;
    const [ax, ay, az] = [x - velocity[0] * flight, y - velocity[1] * flight, z - velocity[2] * flight];
    const previous = bTrace.atTick(snapshot.tick - 3) ?? bTrace.atTick(snapshot.tick - 2);
    const old = previous?.strike?.targets[index].position;
    if (!previous || !old) return [ax, ay, az];
    const scale = flight * 30 / (snapshot.tick - previous.tick);
    return [ax + (x - old[0]) * scale, ay + (y - old[1]) * scale, az + (z - old[2]) * scale];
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
  // The scripted gunner aims from a lagging snapshot, so a burst at 200–270 m can land at the target's edge.
  // Four tries fit in the cannon's seven rounds across both targets.
  const trackWithBurst = async (index: number, point: (index: number) => Promise<void>) => {
    for (let shot = 0; shot < 4 && targetHealth(index); shot++) {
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
  const pointScout = (index: number) => {
    const aim = movingAim(index);
    return pointGunner(aim, aim[1] + 2);
  };
  await b.evaluate(() => {
    Reflect.set(window, 'drewGoldTracer', false);
    Reflect.set(window, 'nearLaunches', 0);
  });
  const inReach = (index: number) => until('A gun truck should come within reach', () => {
    const snap = bTrace.latest(), target = snap?.strike?.targets[index];
    if (!snap || !target?.active || !target.position) return false;
    const [x, , z] = snap.aircraft[0].position;
    return Math.hypot(target.position[0] - x, target.position[2] - z) < 260;
  }, 20_000);
  await inReach(0);
  await trackWithTurret(0, pointScout);
  await b.waitForFunction(() => Reflect.get(window, 'drewGoldTracer') && Reflect.get(window, 'nearLaunches') >= 2, undefined, { timeout: 2000 });
  await b.keyboard.press('g');
  await until('The other station should see the selected burst cannon', () => craft(aTrace, 'blue')?.crew?.weapon === 'burst');
  await trackWithBurst(1, pointScout);
  await a.keyboard.down('d');
  await until('Manual bank input should disengage Route Assist on both clients', () =>
    craft(aTrace, 'blue')?.headingHold === false && craft(bTrace, 'blue')?.headingHold === false);
  await a.keyboard.up('d');
  await a.keyboard.press('h');
  await until('The pilot should be able to reengage Route Assist', () => craft(bTrace, 'blue')?.headingHold);
  // Arrival and loss take the convoy's whole trip, so tests/escort.test.ts covers them.
  await Promise.all(pages.map((page) => page.getByText('Convoy 100% · 200 pts', { exact: false }).filter({ visible: true }).first().waitFor()));
  await retry(a);
  await until('Escorting again should reset the convoy and enemies', () => bTrace.latest()?.strike?.run === 1);
  const reset = bTrace.latest()!.strike!;
  assert.equal(reset.theater?.assets?.[0][0], 100);
  assert.equal(reset.score, 0);
  assert.ok(reset.targets.every(({ health }) => health > 0));
  console.log('Fortress: shared moving targets, two side weapons, Route Assist override, and a clean retry');
  await leave(a);
  await leave(b);
  const soloPortside = await create('fortress', 'escort', 'later');
  await launch(a);
  const portsideGeneration = craft(aTrace, 'blue')!.generation;
  await crew(a, 'switch-seat').click();
  await a.getByText('Portside Gunship · Gunner', { exact: true }).waitFor();
  await until('Assisted Crew should fly while the Portside pilot is on the gun', () => craft(aTrace, 'blue')?.autopilot);
  await crew(a, 'switch-seat').click();
  await a.getByText('Portside Gunship · Pilot', { exact: true }).waitFor();
  assert.equal(a.url(), soloPortside);
  assert.equal(craft(aTrace, 'blue')?.generation, portsideGeneration);
  await leave(a);
  await create('bomber', 'defense');
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  // In Assist the wings level after the bank, which keeps the scripted gunner's drones ahead.
  await a.keyboard.press('f');
  await until('The bomber pilot should switch to Assist', () => craft(aTrace, 'blue')?.assist === true);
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
  await a.getByText('Mission complete · 850 pts', { exact: true }).waitFor({ timeout: 25_000 });
  const victorySortie = await until('The gunner should receive the same sortie victory', () => {
    const snap = bTrace.latest();
    return snap?.strike?.complete ? snap : undefined;
  });
  const pilotSortie = await until('The pilot should receive the sortie victory tick', () => aTrace.atTick(victorySortie.tick));
  assert.deepEqual(pilotSortie.strike, victorySortie.strike);
  assert.equal(victorySortie.strike?.defense?.stage, 'secured');

  await retry(a);
  await until('Both crew stations should see a fresh sortie', () =>
    bTrace.latest()?.strike?.run === 1 && craft(bTrace, 'blue')?.weapons?.bomb === 1);
  await b.getByText('Bomber lost · 0 pts', { exact: true }).waitFor({ timeout: 35_000 });
  const lostSortie = bTrace.latest()!;
  const pilotLoss = await until('Both crew stations should see the same sortie loss', () => aTrace.atTick(lostSortie.tick));
  assert.deepEqual(pilotLoss.strike, lostSortie.strike);
  assert.equal(lostSortie.strike?.defense?.hull, 0);
  console.log('Bomber: ball turret and burst, shared hull hits, pilot payload and exit, synchronized loss and retry');

  await leave(a);
  await leave(b);
  await create('bomber', 'endless');
  await launch(a, b);
  await a.getByText('Defend the bomber', { exact: true }).waitFor();
  assert.equal(await button(a, 'Drop payload').isVisible(), false);
  await until('The endless room should start and spawn a drone', () => {
    const strike = bTrace.latest()?.strike;
    return strike?.activity === 'endless' && strike.defense?.wave === 1 && strike.targets[0].active;
  });
  console.log('Endless defense: room creation, first wave, and survival cockpit');
  await leave(a);
  await leave(b);
  await create('rotary', 'rotor-strike');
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
  await clearGunnerLock();
  await seekTarget(rotorTargets[1], 'rotor-strike');
  await a.keyboard.down('Space');
  await b.keyboard.press('Space');
  await until('The pilot gun and the Seeker should operate on the shared helicopter together', () => {
    const strike = bTrace.latest()?.strike;
    return strike?.events.some((e) => e.kind === 'gun' && !e.station) &&
      strike.missiles?.some((missile) => missile.kind === 'seeker');
  });
  await a.keyboard.up('Space');
  await b.keyboard.press('j');
  await until('The Seeker should resolve against the locked target', () => bTrace.latest()?.strike?.targets[1].health === 0);
  // The glide bomb is the Bulwark's (ADR 63): G keeps the Kestrel on its turret, and Seekers and the turret finish.
  await b.keyboard.press('g');
  await delay(300);
  assert.equal(craft(aTrace, 'blue')?.crew?.weapon, 'turret');
  for (const index of [0, 2]) {
    await until('The Seeker should be ready again', () => {
      const snap = bTrace.latest()!;
      return snap.aircraft[0].crew!.readyAt.seeker <= snap.tick;
    });
    await seekTarget(rotorTargets[index], 'rotor-strike');
    await b.keyboard.press('Space');
    await until('The Seeker should launch', () => bTrace.latest()?.strike?.missiles?.some((missile) => missile.kind === 'seeker'));
    await b.keyboard.press('j');
    await until(`The Seeker should destroy ${rotorTargets[index].id}`, () => bTrace.latest()?.strike?.targets[index].health === 0);
  }
  // Ridge-4 outlasts one Seeker, so the turret takes it.
  const [toughX, , toughZ] = rotorTargets[3].position;
  const toughBody = maps[mission('rotor-strike').map].terrain.heightAt(toughX, toughZ) + 1.5;
  await b.keyboard.down('Space');
  const turretBy = performance.now() + 30_000;
  while ((bTrace.latest()?.strike?.targets[3].health ?? 0) > 0 && performance.now() < turretBy) {
    await pointGunner(rotorTargets[3].position, toughBody);
    await delay(150);
  }
  await b.keyboard.up('Space');
  assert.equal(bTrace.latest()?.strike?.targets[3].health, 0, 'The turret should destroy ridge-4');
  await a.getByText('Strike complete · 500 pts', { exact: true }).waitFor();
  const rotorVictory = await until('The gunner should receive the helicopter victory', () => {
    const snap = bTrace.latest();
    return snap?.strike?.complete ? snap : undefined;
  });
  const rotorPilot = await until('Both helicopter stations should see the same victory tick', () => aTrace.atTick(rotorVictory.tick));
  assert.deepEqual(rotorPilot, rotorVictory);
  await retry(a);
  await until('Helicopter retry should reset targets, weapons, and the hold', () => {
    const snap = bTrace.latest()!;
    return snap.strike?.run === 1 && snap.strike.score === 0 && !snap.aircraft[0].rotaryHold &&
      snap.aircraft[0].weapons?.gun === 80 && snap.aircraft[0].crew?.ammo.seeker === 3;
  });
  console.log('Helicopter strike: hover and altitude hold, concurrent pilot fire and the Seeker, Seekers and the turret clear the range, shared victory and retry');
  await Promise.all([leave(a), leave(b)]);
}

/** Earning, buying and using items. Its purchases need the credits `npm run preview:test` starts profiles with. */
async function arcadeScenario() {
  await Promise.all([a.goto(origin), b.goto(origin)]);
  await button(a, 'Start game').click();
  await tile(a, 'mission').click();
  assert.ok(await tile(a, 'place-hollow-coast').isDisabled(), 'a locked place says what opens it');
  await tile(a, 'place-hollow-coast').getByText('Complete Bomb, gun or rearm to open').waitFor();
  await tile(a, 'place-islands').click();
  assert.ok(await tile(a, 'first-strike').isEnabled());
  assert.ok(await tile(a, 'line-up').isDisabled(), 'locked missions are greyed and say what opens them');
  await tile(a, 'line-up').getByText('Complete First strike to open').waitFor();
  await a.locator('#lobby-back').click();
  await button(a, 'Done').click();
  const arcadeInvite = a.url();
  await b.goto(arcadeInvite);
  await b.getByText('2/2 players', { exact: false }).first().waitFor();
  await until('Wingmen should each fly a trainer', () => aTrace.latest()?.plan.aircraft.join() === 'trainer,trainer');
  await launch(a, b);
  assert.equal(await button(a, 'Drop bomb').isVisible(), false);
  await Promise.all([a.keyboard.down('Space'), b.keyboard.down('Space')]);
  // The lead walks its fire along the line of trucks. The wingman flies straight on.
  const flyFirstStrike = (label: string) => aimTrainers([() => {
    const next = aTrace.latest()?.strike?.targets.findIndex(({ health }) => health > 0) ?? -1;
    return next < 0 ? undefined : next;
  }], () => Boolean(bTrace.latest()?.strike?.complete), label, firstStrike.units, 500);
  await flyFirstStrike('Both profiles should finish First strike');
  // Six kills, both challenges and the first clear.
  const firstPay = 'Mission complete · Kills +30 · Challenges +40 · First clear +30';
  for (const page of pages) {
    await page.getByText(firstPay, { exact: true }).filter({ visible: true }).waitFor();
    await page.keyboard.up('Space');
  }
  await Promise.all(pages.map(returnToMenu));
  const firstRun = aTrace.latest()!;
  assert.equal(firstRun.phase, 'debrief');
  await button(a, 'Back to briefing').click();
  const balance = async (page: Page) => {
    const text = await page.getByText(/^Balance · \d+ credits$/).first().textContent();
    return Number(/\d+/.exec(text ?? '')![0]);
  };
  const buy = async (page: Page, item: Item) => {
    const { cost, seat } = items[item];
    await tile(page, 'hangar').click();
    await tile(page, `shop-${seat === 'crew' ? 'aircraft' : seat}`).click();
    const before = await balance(page);
    assert.ok(before >= cost, `${before} credits cannot buy ${item}. Start the server with npm run preview:test.`);
    await tile(page, item).click();
    await page.getByText(`Balance · ${before - cost} credits`, { exact: true }).waitFor();
    await page.locator('#lobby-back').click();
  };
  await buy(a, 'swift');
  await buy(a, 'designator');
  await buy(b, 'bulwark');
  const chooseMission = async (mission: Activity, title: string) => {
    await tile(a, 'mission').click();
    await tile(a, `place-${missionPlace(mission)}`).click();
    await tile(a, mission).click();
    await b.locator('#title').filter({ hasText: title }).waitFor();
  };
  await tile(a, 'mission').click();
  await tile(a, 'place-islands').getByText('Starter Island and Outer Island · 1 of 9 completed').waitFor();
  await tile(a, 'place-islands').click();
  await tile(a, 'first-strike').getByText(/^\d:\d\d · 2\/2 challenges$/).waitFor();
  await a.locator('#lobby-back').click();
  await button(a, 'Done').click();
  await until('The guest should bring their own trainer, not borrow the host\'s Swift', () =>
    bTrace.latest()?.plan.aircraft.join() === 'trainer,trainer');
  await chooseMission('line-up', 'Line up and kick');
  assert.ok(await button(a, 'Launch').isDisabled(), 'a new mission clears readiness');
  await chooseMission('first-strike', 'First strike');
  await launch(a, b);
  const secondRun = await until('Both clients should see the clean First strike launch', () => {
    const snapshot = bTrace.latest();
    return snapshot?.phase === 'flying' && snapshot.plan.mission === 'first-strike' ? snapshot : undefined;
  });
  assert.ok(secondRun.tick > firstRun.tick);
  assert.equal(secondRun.strike?.score, 0);
  assert.equal(secondRun.strike?.targets.length, 6);
  assert.ok(secondRun.strike?.targets.every((target) => target.health > 0));
  assert.deepEqual(secondRun.aircraft.map((aircraft) => aircraft.generation),
    firstRun.aircraft.map((aircraft) => aircraft.generation + 1));
  for (const page of pages) assert.equal(page.url(), arcadeInvite);
  await Promise.all(pages.map((page) => page.keyboard.down('Space')));
  await flyFirstStrike('First strike should clear again');
  for (const page of pages) {
    await page.keyboard.up('Space');
    await page.getByText('Mission complete · Kills +0 · Challenges +0 · First clear +0', { exact: true }).filter({ visible: true }).waitFor();
  }
  // ADR 65: the host flies the mission First strike opened, with the same trainers and seats.
  const flyNext = button(a, 'Fly next: Line up and kick');
  await flyNext.waitFor();
  assert.equal(await button(b, 'Fly next: Line up and kick').isVisible(), false, 'the host chooses the next mission');
  await flyNext.click();
  const nextRun = await until('Both clients should fly the second lesson next', () => {
    const snapshot = bTrace.latest();
    return snapshot?.phase === 'flying' && snapshot.strike?.activity === 'line-up' && !snapshot.strike.complete ? snapshot : undefined;
  });
  assert.equal(nextRun.plan.aircraft.join(), 'trainer,trainer');
  await until('The pilot should fly the second lesson too', () => aTrace.latest()?.strike?.activity === 'line-up');
  for (const page of pages) await page.getByRole('dialog', { name: 'Mission Complete' }).waitFor({ state: 'hidden' });
  await a.getByText('Turn toward the trucks early', { exact: false }).filter({ visible: true }).first().waitFor();
  await Promise.all(pages.map((page) => crew(page, 'lobby').click()));
  console.log('Arcade progression: first clear, aircraft purchases, a replay pays nothing twice, and Fly next to the second lesson with its tip');
  await button(a, 'Back to briefing').click();
  await tile(a, 'aircraft').click();
  await tile(a, 'swift').click();
  await until('The host flies the Swift and the guest brings their own trainer', () =>
    bTrace.latest()?.plan.aircraft.join() === 'swift,trainer');
  await launch(a, b);
  await a.getByText(/^Repeater ∞ · Bomb \d+$/).filter({ visible: true }).first().waitFor();
  await Promise.all(pages.map((page) => crew(page, 'lobby').click()));
  await button(a, 'Back to briefing').click();
  await chooseMission('first-strike', 'First strike');
  await until('Both pilots keep their aircraft for the next mission', () =>
    bTrace.latest()?.plan.mission === 'first-strike' && bTrace.latest()?.plan.aircraft.join() === 'swift,trainer');
  for (const page of pages) assert.equal(page.url(), arcadeInvite);
  console.log('Swift: bought, flown beside a trainer with its repeater, and kept for the next mission on the same invite');
  await Promise.all(pages.map(leave));
  await a.reload();
  await a.getByText(/^Balance · \d+ credits$/).waitFor();
  await tile(a, 'hangar').click();
  await a.locator('[data-tile="swift"][aria-current="true"]').waitFor();
  await a.locator('#lobby-back').click();
  // The host lacks the Bulwark; the guest suggests the second lesson in theirs and the host accepts it.
  await button(a, 'Start game').click();
  await tile(a, 'mission').waitFor();
  await b.goto(a.url());
  await b.getByText('2/2 players', { exact: false }).first().waitFor();
  await tile(b, 'mission').click();
  await tile(b, 'place-islands').click();
  await tile(b, 'line-up').click();
  await b.getByText('Suggested to the host · Line up and kick', { exact: true }).waitFor();
  await a.getByText('Your crewmate suggests Line up and kick', { exact: false }).waitFor();
  await button(a, 'Accept suggestion').click();
  await b.locator('#title').filter({ hasText: 'Line up and kick' }).waitFor();
  // A mission keeps the crew's aircraft (ADR 64), so the host picks the two-seater.
  await until('Accepting should keep the trainers', () => bTrace.latest()?.plan.mission === 'line-up' &&
    bTrace.latest()?.plan.aircraft.join() === 'trainer,trainer');
  await tile(a, 'aircraft').click();
  await tile(a, 'bulwark').click();
  await a.getByText('Shared by your crewmate · Bulwark', { exact: true }).waitFor();
  assert.equal(await b.getByText('Shared by your crewmate', { exact: false }).count(), 0, 'the owner sees no shared note');
  await until('Both players should be seated aboard the shared two-seater', () =>
    bTrace.latest()?.plan.aircraft.join() === 'bulwark' && bTrace.latest()?.seats.every((seat) => seat.occupant));
  // The host trades seats to try the gunner lesson.
  await tile(a, 'seat').click();
  await tile(a, 'blue/observer').click();
  await until('The crew should trade seats', () => aTrace.latest()?.seats.find((seat) => seat.role === 'observer')?.occupant ===
    aTrace.latest()?.host);
  await launch(a, b);
  await a.getByText('Bulwark · Gunner', { exact: true }).waitFor();
  const lesson = a.locator('#gunner-lesson');
  await lesson.getByText('Aim the turret').waitFor();
  assert.equal(await b.locator('#gunner-lesson').isVisible(), false);
  await button(a, 'Next').click();
  await lesson.getByRole('heading', { name: 'Fire the turret', exact: true }).waitFor();
  await button(a, 'Resume controls').click();
  await a.keyboard.down('Space');
  const firing = await until('Gunner should fire after completing the lesson', () => {
    const aim = aTrace.lastAim();
    return aim?.fire ? aim : undefined;
  });
  await crew(a, 'lesson').click();
  await lesson.getByText('Aim the turret').waitFor();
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
  // The gunner bought only the designator (ADR 64), so it works in the pilot's Bulwark, and J and G do nothing.
  await a.locator('#weapon-status').filter({ hasText: /^Turret \d+ · Ready · Laser 2$/ }).waitFor();
  await a.keyboard.press('j');
  await a.keyboard.press('g');
  await a.keyboard.press('l');
  await until('The pilot should see the beam of the bought designator', () => craft(bTrace, 'blue')?.laser?.ray);
  assert.equal(craft(bTrace, 'blue')?.seeker, undefined);
  assert.equal(craft(bTrace, 'blue')?.crew?.weapon, 'turret');
  await a.keyboard.press('l');
  await until('The beam should clear when the designator is stowed', () => !craft(bTrace, 'blue')?.laser);
  console.log('Hangar shop: a bought designator works from the gunner seat of a crewmate\'s Bulwark, and unowned tools do nothing');
  await a.reload();
  await button(a, 'Take the gunner seat').click();
  await crew(a, 'lesson').waitFor();
  assert.equal(await lesson.isVisible(), false);
  console.log('Bulwark lesson: first-use prompts, held-input release, uninterrupted pilot, and persistence on rejoin');
  console.log('Arcade: exact personal rewards, same-invite mission change, clean relaunch, saved unlocks, and a guest-suggested shared aircraft');
  await Promise.all(pages.map(leave));
}

async function seatSwapScenario() {
  await create('shared', 'crew');
  await launch(a, b);
  const pilot = await until('Host should be in the pilot seat', () => aTrace.latest()?.seats[0].occupant);
  const gunner = await until('Guest should be in the gunner seat', () => bTrace.latest()?.seats[1].occupant);
  const generation = craft(aTrace, 'blue')!.generation;
  await button(b, 'Ask to swap seats').click();
  const waiting = button(b, 'Waiting for crewmate');
  await waiting.waitFor();
  assert.equal(await waiting.isDisabled(), true);
  const accept = button(a, 'Accept seat swap');
  await accept.waitFor();
  assert.deepEqual(aTrace.latest()?.seats.map((seat) => seat.occupant), [pilot, gunner]);
  await accept.click();
  await Promise.all([
    a.getByText('Bulwark · Gunner', { exact: true }).waitFor(),
    b.getByText('Bulwark · Pilot', { exact: true }).waitFor(),
  ]);
  for (const client of [aTrace, bTrace]) {
    assert.deepEqual(client.latest()?.seats.map((seat) => seat.occupant), [gunner, pilot]);
    assert.equal(client.latest()?.seatSwap, undefined);
    assert.equal(craft(client, 'blue')?.generation, generation);
  }
  await leave(a);
  await leave(b);
  console.log('Co-op seat swap: gunner requests, pilot accepts, both clients change roles in the same aircraft');
}

/** One Veteran mission from the place page, with its new kinds of gun seen the same by both pilots (ADR 64). */
async function veteranScenario() {
  await create('separate', 'veteran-north-field-raid');
  await a.getByText('Veteran North Field raid', { exact: false }).first().waitFor();
  await launch(a, b);
  await Promise.all([a.locator('#strike-status').waitFor(), b.locator('#strike-status').waitFor()]);
  const seen = await until('The Veteran groups should arrive', () => {
    const snapshot = bTrace.latest();
    return snapshot?.strike?.theater?.groups.includes('airfield-aa') ? snapshot : undefined;
  });
  assert.equal(seen.strike?.activity, 'veteran-north-field-raid');
  const { units } = mission('veteran-north-field-raid').theater!;
  const mobile = units.findIndex(({ model }) => model === 'mobile-flak');
  const hidden = units.flatMap((unit, index) => unit.hidden ? [index] : []);
  assert.ok(hidden.length && !hidden.some((index) => seen.strike?.theater?.revealed?.includes(index)), 'hidden guns start off the map');
  const place = (snapshot?: Snapshot) => snapshot?.strike?.theater?.positions?.find(([index]) => index === mobile)?.slice(1);
  const start = place(seen);
  assert.ok(start, 'the mobile gun has a position');
  const moved = await until('The mobile gun should drive to its next stop', () => {
    const snapshot = bTrace.latest(), at = place(snapshot);
    return at && Math.hypot(at[0] - start[0], at[2] - start[2]) > 20 ? snapshot : undefined;
  }, 30_000);
  const same = await until('Both pilots should see the same mission', () => aTrace.atTick(moved.tick));
  assert.deepEqual(same.strike, moved.strike);
  await leave(a);
  await leave(b);
  console.log('Veteran: North Field raid launches from the place page, with hidden guns off the map and a moving gun both pilots see');
}

interface Node3D {
  userData: { press?: Partial<Record<Action, [number, number, number]>> };
  name: string; visible: boolean; parent: Node3D | null;
  position: { clone(): Point3D };
  traverse(visit: (node: Node3D) => void): void;
  localToWorld(point: Point3D): Point3D;
  worldToLocal(point: Point3D): Point3D;
}
interface Point3D { x: number; y: number; z: number; set(x: number, y: number, z: number): Point3D; project(camera: Node3D): Point3D }

/** Where a part of the dispatch desk is: on the page, and in the player's own space for an emulated controller. */
const deskPart = (page: Page, action: Action) => page.evaluate((action) => {
  const { camera, scene } = Reflect.get(window, 'drawn') as { camera: Node3D; scene: Node3D };
  let part: Node3D | undefined, player: Node3D | undefined;
  scene.traverse((node) => {
    if (node.userData.press?.[action]) part = node;
    if ('raySpaces' in node) player = node;
  });
  if (!part) throw new Error(`The desk has no ${action}`);
  const at = part.localToWorld(part.position.clone().set(...part.userData.press![action]!));
  const { x, y, z } = player?.worldToLocal(at.set(at.x, at.y, at.z)) ?? at;
  const reach = [x, y, z] as const;
  const page = part.localToWorld(part.position.clone().set(...part.userData.press![action]!)).project(camera);
  return { page: [(page.x + 1) / 2 * innerWidth, (1 - page.y) / 2 * innerHeight] as const, reach };
}, action);
/** One of the desk's three views, on a number key. */
const deskView = async (page: Page, view: '1' | '2' | '3') => {
  await page.keyboard.press(view);
  await delay(300);
};
const deskPress = async (page: Page, action: Action) => {
  await page.mouse.click(...(await deskPart(page, action)).page);
  await delay(150);
};
/** Drags a miniature to a sign, leaving the button down. */
const deskDrag = async (page: Page, from: Action, to: Action) => {
  const [start, end] = [(await deskPart(page, from)).page, (await deskPart(page, to)).page];
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2);
  await page.mouse.move(...end);
};
const deskShown = (page: Page) => page.locator('#lobby.dispatch').waitFor();
const signFor = (activity: Activity) => {
  const sheet = signSheets.sandbox.findIndex((ids) => ids.includes(activity));
  return { turns: sheet, sign: `sign-${signSheets.sandbox[sheet].indexOf(activity)}` as Action };
};

/** The hangar dispatch desk (ADR 89): two players plan, ready and launch by its objects alone. */
async function dispatchScenario() {
  await Promise.all([a.goto(`${origin}/?practice&desk`), b.goto(`${origin}/?desk`)]);
  await Promise.all([deskShown(a), deskShown(b)]);
  await deskView(a, '1');
  await deskPress(a, 'slip-0');
  const host = await until('The left slip should host a game', () => aTrace.latest()?.seats[0].occupant);
  await deskView(a, '2');
  const { turns, sign } = signFor('crew');
  for (let i = 0; i < turns; i++) await deskPress(a, 'later');
  // Let go over nothing: the plan stays.
  await deskDrag(a, 'bay-2', 'menu');
  await a.mouse.up();
  await delay(300);
  assert.equal(aTrace.latest()?.plan.mission, 'flight', 'a miniature dropped off the signs changes nothing');
  await deskDrag(a, 'bay-2', sign);
  await a.mouse.up();
  await until('Dropping the Kestrel on Crew training should plan both', () => {
    const plan = aTrace.latest()?.plan;
    return plan?.mission === 'crew' && plan.aircraft[0] === 'helicopter';
  });

  const code = aTrace.latest()!.code;
  await deskView(b, '1');
  await deskPress(b, 'slip-1');
  await delay(700);
  // The list is oldest or newest first, and other tests share this server, so join by the invite when it is not alone.
  await b.goto(`${origin}/?desk&room=${code}`);
  await deskShown(b);
  const guest = await until('The guest should sit in the second seat', () => bTrace.latest()?.seats[1].occupant);
  assert.notEqual(guest, host);
  await deskView(a, '3');
  await deskPress(a, 'launch');
  await delay(300);
  assert.equal(aTrace.latest()?.phase, 'briefing', 'the key waits for the guest');
  await deskView(b, '3');
  await deskPress(b, 'lamp-1');
  await until('The guest\'s lamp should make them ready', () => aTrace.latest()?.seats[1].ready);
  await deskPress(a, 'launch');
  await Promise.all([a, b].map((page) => page.locator('#telemetry').waitFor()));
  for (const page of [a, b]) {
    assert.equal(await page.locator('#lobby.dispatch').count(), 0);
    const seen = await page.evaluate(() => {
      const found = { desk: false, cockpit: false };
      (Reflect.get(window, 'drawn') as { scene: Node3D }).scene.traverse((node) => {
        let shown = true;
        for (let at: Node3D | null = node; at; at = at.parent) shown &&= at.visible;
        if (node.name === 'Dispatch desk') found.desk = shown;
        if (shown && /cockpit/i.test(node.name)) found.cockpit = true;
      });
      return found;
    });
    assert.deepEqual(seen, { desk: false, cockpit: true });
  }

  await crew(a, 'lobby').click();
  await tile(a, 'briefing').click();
  await until('The host should return the crew to the briefing', () => bTrace.latest()?.phase === 'briefing');
  await Promise.all([deskShown(a), deskShown(b)]);
  assert.deepEqual(aTrace.latest()?.seats.map(({ occupant }) => occupant), [host, guest]);
  // A closed browser frees the guest's lamp, and the host can still fly alone.
  await b.goto('about:blank');
  await until('The desk should show the guest leaving', () => !aTrace.latest()?.seats[1].occupant, 20_000);
  await deskView(a, '3');
  await deskPress(a, 'launch');
  await a.locator('#telemetry').waitFor();
  await leave(a);
  console.log('Dispatch desk: host from the slip, Kestrel dropped on Crew training, guest lamp, launch key, flight, briefing again, and a guest who leaves');
}

/** The same desk by an emulated headset's controllers. IWER stands in for the browser's XR device. */
async function dispatchVrScenario() {
  const page = await contexts[0].newPage(), seen = trace(page);
  page.setDefaultTimeout(15_000);
  await observe(page);
  await page.addInitScript({ content: `${await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')}
    window.headset = new IWER.XRDevice(IWER.metaQuest3);
    window.headset.installRuntime({ forceInstall: true });` });
  await page.goto(`${origin}/?practice&desk`);
  await deskShown(page);
  // A Quest can report VR support but fail to initialize the runtime on entry.
  // Hold that first request open like a permission prompt, then reject it.
  const enter = page.locator('#enter-vr-lobby');
  const status = page.locator('#vr-status-lobby');
  await page.evaluate(() => {
    const xr = navigator.xr!;
    const request = xr.requestSession;
    xr.requestSession = () => new Promise<XRSession>((_, reject) => {
      xr.requestSession = request;
      Reflect.set(window, 'failEntry', () => reject(new DOMException('Session unavailable', 'NotSupportedError')));
    });
  });
  await enter.click();
  assert.equal(await enter.isDisabled(), true);
  assert.equal(await enter.innerText(), 'Starting VR…');
  await page.evaluate(() => Reflect.get(window, 'failEntry')());
  await status.waitFor();
  assert.match(await status.innerText(), /quit the browser/);
  assert.equal(await enter.innerText(), 'Retry VR');
  await page.locator('#desk-toggle').click();
  await page.locator('#lobby:not(.dispatch)').waitFor();
  assert.ok(await status.isVisible());
  await page.locator('#desk-toggle').click();
  await deskShown(page);
  await enter.click();
  await page.waitForFunction(() => Boolean(Reflect.get(window, 'headset').activeSession));
  await status.waitFor({ state: 'hidden' });
  await delay(1500);
  /** Points the right controller at a part and sets its buttons, letting frames pass so each state is seen. */
  const point = async (action: Action, trigger: number) => {
    const { reach } = await deskPart(page, action);
    await page.evaluate(async ({ reach: [x, y, z], trigger }) => {
      const headset = Reflect.get(window, 'headset'), hand = headset.controllers.right;
      const from = [headset.position.x + .12, headset.position.y - .2, headset.position.z - .05];
      hand.position.set(...from);
      const [dx, dy, dz] = [x - from[0], y - from[1], z - from[2]];
      hand.quaternion.set(dy, -dx, 0, Math.hypot(dx, dy, dz) - dz).normalize();
      const frames = async (count: number) => {
        for (let i = 0; i < count; i++) await new Promise((next) => headset.activeSession.requestAnimationFrame(next));
      };
      await frames(3);
      hand.updateButtonValue('trigger', trigger);
      await frames(3);
    }, { reach, trigger });
  };
  const press = async (action: Action) => { await point(action, 0); await point(action, 1); await point(action, 0); };
  await press('slip-0');
  await until('The trigger should host from the slip', () => seen.latest()?.seats[0].occupant);
  const { turns, sign } = signFor('crew');
  for (let i = 0; i < turns; i++) await press('later');
  // Moved and turned in the room, then recentred: the desk is in front of the player again and the aim still lands.
  const ahead = () => page.evaluate(() => {
    const { camera, scene } = Reflect.get(window, 'drawn') as { camera: Node3D; scene: Node3D };
    let plate: Node3D | undefined;
    scene.traverse((node) => { if (node.userData.press?.brief) plate = node; });
    const { x, y, z } = camera.worldToLocal(plate!.localToWorld(plate!.position.clone().set(0, 0, 0)));
    return [x, y, z];
  });
  const away = (from: number[], to: number[]) => Math.hypot(...from.map((value, i) => value - to[i]));
  const before = await ahead();
  await page.evaluate(() => {
    const headset = Reflect.get(window, 'headset');
    headset.position.set(.5, headset.position.y, .4);
    headset.quaternion.set(0, Math.sin(.35), 0, Math.cos(.35));
  });
  await delay(500);
  assert.ok(away(before, await ahead()) > .3, 'walking moves the view, not the desk');
  await page.evaluate(() => Reflect.get(window, 'headset').recenter());
  await delay(1500);
  assert.ok(away(before, await ahead()) < .03, 'recentring puts the desk back in front');
  // B swaps the desk for the full menu.
  await point('brief', 0);
  await page.evaluate(async () => {
    const headset = Reflect.get(window, 'headset');
    headset.controllers.right.updateButtonValue('b-button', 1);
    await new Promise((next) => setTimeout(next, 300));
    headset.controllers.right.updateButtonValue('b-button', 0);
  });
  await page.locator('#lobby:not(.dispatch)').waitFor({ state: 'attached' });
  await page.locator('#desk-toggle').evaluate((element: HTMLElement) => element.click());
  await page.locator('#lobby.dispatch').waitFor({ state: 'attached' });
  await delay(500);
  await point('bay-2', 0);
  await point('bay-2', 1);
  await point(sign, 1);
  await point(sign, 0);
  await until('The trigger should carry the Kestrel to Crew training', () => {
    const plan = seen.latest()?.plan;
    return plan?.mission === 'crew' && plan.aircraft[0] === 'helicopter';
  });
  await press('launch');
  await until('The key should launch', () => seen.latest()?.phase !== 'briefing');
  await page.evaluate(() => Reflect.get(window, 'headset').activeSession.end());
  await page.locator('#telemetry').waitFor();
  assert.equal(await page.locator('#enter-vr').innerText(), 'Enter VR');
  await leave(page);
  await page.close();
  console.log('Dispatch desk in an emulated headset: host, carry a miniature, launch, leave VR');
}

try {
  for (const [name, run] of Object.entries(scenarios)) if (scenario === undefined || scenario === name) await run();
  assert.deepEqual(errors, []);
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
