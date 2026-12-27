// A seated player, from the dispatch desk through a fingertip launch to both pilot controls.
import assert from 'node:assert/strict';
import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';
import { attachFlightServer } from '../src/server/socket.ts';
import type { ClientMessage, Snapshot } from '../src/shared/protocol.ts';
import { distance, enterVR, offset, type Point } from './xr.ts';

// Aim above the sign. The perpendicular distance from its centre to the beam
// is gap, regardless of the controller's distance from the desk.
function above(from: Point, sign: Point, gap: number) {
  const x = sign.x - from.x, y = sign.y - from.y, z = sign.z - from.z;
  const length = distance(from, sign), horizontal = Math.hypot(x, z);
  const rise = gap / Math.sqrt(length ** 2 - gap ** 2);
  return offset(sign, -rise * y * x / horizontal, rise * horizontal, -rise * y * z / horizontal);
}

async function exercise(page: Page, url: string) {
  const errors: string[] = [];
  const sent = new Map<ClientMessage['type'], number>();
  const count = (type: ClientMessage['type']) => sent.get(type) ?? 0;
  let lastFlight: Extract<ClientMessage, { type: 'flight' }> | undefined;
  let latest: Snapshot | undefined;
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/flight') return;
    socket.on('framesent', ({ payload }) => {
      const message: ClientMessage = JSON.parse(payload.toString());
      sent.set(message.type, count(message.type) + 1);
      if (message.type === 'flight') lastFlight = message;
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'snapshot') latest = message;
    });
  });
  await page.goto(url);
  await page.locator('#lobby.dispatch').waitFor();
  const xr = await enterVR(page);
  const wait = async (label: string, ready: () => boolean) => {
    const start = performance.now();
    while (!ready()) {
      assert.deepEqual(errors, []);
      assert.ok(performance.now() - start < 15000, label);
      await xr.frames();
    }
  };
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  // Compare target centres to an optional seated reach in centimetres.
  const limit = Number(process.env.REACH_CM ?? Infinity);
  assert.ok(limit > 0, 'REACH_CM must be positive');
  const reach = (name: string, position: Point, side?: 'left' | 'right') => {
    const shoulder = (side: number) => offset(xr.head, side * .18, -.20, 0);
    const cm = (from: Point) => (100 * distance(position, from)).toFixed(1);
    console.log(`${name} (cm)  eyes ${cm(xr.head)}  left shoulder ${cm(shoulder(-1))}  right shoulder ${cm(shoulder(1))}`);
    if (side) assert.ok(distance(position, shoulder(side === 'left' ? -1 : 1)) <= limit / 100,
      `${name} is outside the ${limit} cm reach of the ${side} shoulder`);
  };
  for (const { name, position } of await xr.list()) if (name.startsWith('ray/')) reach(name, position);
  const bay = await xr.target('ray/bay-1'), sign = await xr.target('ray/sign-1');
  await xr.aim('left', await xr.target('ray/slip-0'));
  await xr.button('left', 'trigger', true);
  await xr.button('left', 'trigger', false);
  await wait('The left slip did not host', () => latest?.phase === 'briefing');
  const plans = count('plan');
  const carried = async () => (await xr.list()).some(t => t.name.startsWith('carried/'));

  // Characterize the current desk before changing its interaction model.
  await xr.grip('right', bay);
  await xr.button('right', 'squeeze', true);
  await xr.grip('right', offset(bay, 0, .1, -.1));
  assert.equal(await carried(), false, 'a squeeze alone is not a desk drag');
  await xr.button('right', 'squeeze', false);
  const origin = offset(xr.head, .14, -.2, -.1);
  await xr.command('set_transform', { device: 'controller-right', position: origin });
  for (const drop of [false, true]) {
    await xr.aim('right', bay);
    await xr.button('right', 'trigger', true);
    assert.equal(await carried(), false, 'pressing without a drag should leave the aircraft in its bay');
    await xr.grip('right', offset(await xr.pose('right', 'grip'), .1, 0, 0));
    assert.equal(await carried(), false, 'translating the trigger hand without turning does not start a drag');
    await xr.command('set_transform', { device: 'controller-right', position: origin });
    await xr.aim('right', await xr.target('ray/brief'));
    const mid = await xr.target('carried/bulwark');
    await xr.aim('right', above(origin, sign, drop ? .12 : .15));
    const end = await xr.target('carried/bulwark');
    assert.ok(distance(mid, end) > .02, 'the carried miniature should follow the ray');
    assert.equal(count('plan'), plans, 'no plan while held');
    if (drop) await shot('carry');
    await xr.button('right', 'trigger', false);
    assert.equal(await carried(), false, 'release should clear the carried model');
    if (!drop) assert.equal(count('plan'), plans, 'a miss should cancel the drop');
  }
  await wait('Expected the server to confirm the Bulwark and Free play range',
    () => latest?.plan.mission === 'range' && latest.plan.aircraft[0] === 'bulwark');
  assert.equal(count('plan'), plans + 1);
  console.log('Desk passed. Squeeze, straight translation, trigger drag, 15 cm miss, 12 cm drop and one confirmed plan.');

  await xr.mode('hand');
  await page.locator('#lobby:not(.dispatch)').waitFor({ state: 'attached' });
  const launch = await xr.target('touch/launch');
  reach('touch/launch', launch, 'left');
  // Exercise a real pinch and carry in free space. Select events alone must never press the tile.
  const pinch = await xr.hand('left', [
    { position: offset(launch, 0, 0, .18), anchor: 'grasp', pinch: { value: 1, at: 'arrival' } },
    { position: offset(launch, 0, .08, .18), duration: .25 },
    { pinch: 0, duration: .2 },
  ]);
  assert.ok(pinch.events.some(e => e.type === 'selectstart') && pinch.events.some(e => e.type === 'selectend'),
    JSON.stringify(pinch.events));
  assert.equal(count('launch'), 0, 'pinching in front of the tile should not press it');
  const finger = async (gap: number) => {
    await xr.hand('left', [{ target: 'touch/launch', anchor: 'index-tip', poseId: 'point', offset: { normal: gap } }]);
    const actual = distance(await xr.pose('left', 'index-tip'), launch);
    assert.ok(Math.abs(actual - gap) < .001, `Expected fingertip ${gap} m from Launch, measured ${actual} m`);
  };
  await finger(.06);
  await finger(.010);
  assert.equal(count('launch'), 0, 'hovering must not launch');
  await shot('hover');
  await finger(.002);
  await wait('Touch should launch', () => latest?.phase === 'flying');
  assert.equal(count('launch'), 1);
  console.log('Hand tracking passed. Full menu, pinch in free space, 10 mm hover, 2 mm press and one launch.');

  await xr.mode('controller');
  await wait('No pilot commands', () => !!lastFlight);
  const generation = latest!.aircraft[0].generation;
  const fresh = async () => {
    const before = lastFlight;
    await wait('No fresh pilot commands', () => lastFlight !== before);
    assert.equal(lastFlight!.generation, generation, 'aircraft reset during the cockpit gestures');
    return lastFlight!.command;
  };
  const stick = await xr.target('grip/stick');
  reach('grip/stick', stick, 'right');
  const assist = await xr.target('trigger/assist');
  reach('trigger/assist', assist, 'left');
  for (const [height, expected] of [[.09, 0], [.08, 1]] as const) {
    await xr.grip('left', offset(assist, 0, height, 0));
    await xr.button('left', 'trigger', true);
    await xr.button('left', 'trigger', false);
    assert.equal(count('assist'), expected, `ASSIST at ${height} m`);
  }
  for (const gap of [.18, .16]) {
    const start = offset(stick, 0, 0, gap);
    await xr.grip('right', start);
    await xr.button('right', 'squeeze', true);
    // Move inside the radius after the miss. On a hit pull up, since a dive
    // from the low range approach can reset the plane during the throttle test.
    await xr.grip('right', offset(start, .09, 0, gap === .18 ? -.07 : .07));
    const { roll, pitch } = await fresh();
    if (gap === .18) assert.ok(!roll && !pitch, 'squeezing outside and moving inside must not take the stick');
    else {
      assert.ok(roll > .5 && pitch > .35, `Expected right and back, saw ${roll}, ${pitch}`);
      assert.ok((await xr.target('grip/stick')).x > stick.x + .02, 'the rendered stick should tilt right');
      await shot('deflection');
    }
    await xr.button('right', 'squeeze', false);
    const neutral = await fresh();
    assert.ok(!neutral.roll && !neutral.pitch, 'the released stick should centre');
  }
  const throttle = await xr.target('grip/throttle');
  reach('grip/throttle', throttle, 'left');
  const before = (await fresh()).throttle;
  const direction = before > .5 ? 1 : -1;
  await xr.grip('left', throttle);
  await xr.button('left', 'squeeze', true);
  await xr.grip('left', offset(throttle, 0, 0, direction * .08));
  const power = (await fresh()).throttle;
  assert.ok((before - power) * direction > .25, `Throttle moved from ${before} to ${power}`);
  const moved = await xr.target('grip/throttle');
  assert.ok((moved.z - throttle.z) * direction > .04, 'the throttle handle should move with the left hand');
  await xr.button('left', 'squeeze', false);
  await xr.grip('left', throttle);
  assert.equal((await fresh()).throttle, power, 'the released throttle should stay put');
  assert.ok(distance(moved, await xr.target('grip/throttle')) < .002, 'the released handle should stay put');
  console.log('Cockpit passed. ASSIST at 9/8 cm, stick at 18/16 cm, move, spring return and throttle retention.');
  assert.deepEqual(errors, []);
}

// Use IWSDK's dev emulator (CockpitInput rejects estimated poses on native devices).
// No managed window, saved profile or production room server.
process.env.IWSDK_DEV_OPEN = 'false';
process.env.IWSDK_DEV_AI_MODE = 'agent';
const server = await createServer({
  configFile: false, logLevel: 'error',
  plugins: [iwsdkDev({ https: false })],
  server: { host: '127.0.0.1', port: Number(process.env.FLIGHT_DEV_PORT) || 8218, strictPort: true, open: false },
  resolve: { dedupe: ['three', '@pmndrs/uikit', '@pmndrs/uikit-horizon', '@pmndrs/uikit-lucide'] },
  optimizeDeps: { exclude: ['@babylonjs/havok'], esbuildOptions: { target: 'esnext' } },
});
try {
  attachFlightServer(server.httpServer!);
  await server.listen();
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 800 }, deviceScaleFactor: .5 });
    page.setDefaultTimeout(30000);
    // Bound stalled XR frame callbacks as well as Playwright locators.
    const watchdog = setTimeout(() => void page.close(), 150_000);
    try {
      await exercise(page, server.resolvedUrls!.local[0] + '?practice&desk');
    } finally {
      clearTimeout(watchdog);
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
