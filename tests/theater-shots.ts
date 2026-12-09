// Hollow Coast evidence: cockpit screenshots in IWER at chosen poses, plus frame timing against Outer Island.
// Run with the IWSDK dev server up: FLIGHT_URL=https://127.0.0.1:8193/ node --experimental-strip-types tests/theater-shots.ts
// ONLY=name,... retakes some shots; NO_SHOTS or NO_PERF skips a part. It overrides the first aircraft's pose in each
// snapshot the page receives, so the cockpit view goes where each shot needs.
import { setTimeout as delay } from 'node:timers/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { orientationFromEuler } from '../src/shared/flight-math.ts';
import { hollowCoastGround } from '../src/shared/terrain/hollow-coast.ts';
import { maps } from '../src/shared/maps.ts';
import { missionPlace } from '../src/shared/missions/places.ts';
import type { Activity } from '../src/shared/strike.ts';

const origin = process.env.FLIGHT_URL ?? 'https://127.0.0.1:8193/';
const out = process.env.SHOTS ?? 'docs/phase-9-evidence';
const only = process.env.ONLY?.split(',');
const skipPerf = Boolean(process.env.NO_PERF);
const skipShots = Boolean(process.env.NO_SHOTS);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'] });
const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, ignoreHTTPSErrors: true });
const page = await context.newPage();
page.setDefaultTimeout(60_000);
page.on('pageerror', (error) => console.log('pageerror', error.message));
page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') console.log('console', message.type(), message.text().slice(0, 300)); });
await page.addInitScript(() => {
  const property = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage')!;
  Object.defineProperty(WebSocket.prototype, 'onmessage', {
    configurable: true,
    get() { return property.get!.call(this); },
    set(handler: (event: MessageEvent) => void) {
      property.set!.call(this, (event: MessageEvent) => {
        const pose = Reflect.get(window, 'shotPose');
        if (pose && typeof event.data === 'string' && event.data.startsWith('{"type":"snapshot"')) {
          const message = JSON.parse(event.data);
          if (message.aircraft?.[0]) Object.assign(message.aircraft[0], pose);
          handler.call(this, new MessageEvent('message', { data: JSON.stringify(message) }));
          return;
        }
        handler.call(this, event);
      });
    },
  });
});

const button = (name: string) => page.getByRole('button', { name, exact: true });
const tile = (id: string) => page.locator(`[data-tile="${id}"]`);

async function startMission(id: Activity, aircraft = 'trainer') {
  await page.goto(`${origin}?practice`);
  await button('Start practice game').click();
  await tile('mission').click();
  await tile(`place-${missionPlace(id)}`).click();
  await tile(id).click();
  await delay(1000);
  if (await button('Done').isVisible()) await button('Done').click();
  await tile('aircraft').click();
  await tile(aircraft).click();
  await delay(1500);
  await button('Launch').click();
  await page.locator('#telemetry').waitFor();
}

async function enterVR() {
  await page.locator('#enter-vr').click();
  await delay(1500);
  await page.evaluate(async () => {
    const device = Reflect.get(window, 'IWER_DEVICE');
    const canvas = device.devui?.devUICanvas;
    if (canvas) canvas.style.display = 'none';
    device.devui?.dispose?.();
    for (const symbol of Object.getOwnPropertySymbols(device)) {
      const state = device[symbol];
      if (state && typeof state === 'object' && 'devui' in state) state.devui = undefined;
    }
    await device.remote.dispatch('set_transform', { device: 'headset', position: { x: 0, y: 1.6, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } });
  });
  await delay(4000);
  for (const value of [1, 0]) {
    await page.evaluate(async (value) => {
      const device = Reflect.get(window, 'IWER_DEVICE');
      await device.remote.dispatch('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 4, value }] });
    }, value);
    await delay(800);
  }
  await delay(1000);
}

async function exitVR() {
  await page.evaluate(async () => {
    const device = Reflect.get(window, 'IWER_DEVICE');
    await device.activeSession?.end?.();
  });
  await delay(1500);
}

/** Head yaw (left positive) and pitch, in radians. */
async function look(yaw: number, pitch: number) {
  await page.evaluate(async ({ yaw, pitch }) => {
    const device = Reflect.get(window, 'IWER_DEVICE');
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    await device.remote.dispatch('set_transform', { device: 'headset', position: { x: 0, y: 1.6, z: 0 },
      orientation: { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp } });
  }, { yaw, pitch });
}

type Shot = { name: string; x: number; z: number; above?: number; altitude?: number; toward: [number, number]; pitch?: number; headPitch?: number; yaw?: number };
async function pose(shot: Shot) {
  const ground = Math.max(0, hollowCoastGround(shot.x, shot.z));
  const y = shot.altitude ?? ground + (shot.above ?? 100);
  const heading = Math.atan2(-(shot.toward[0] - shot.x), -(shot.toward[1] - shot.z));
  const orientation = orientationFromEuler(shot.pitch ?? 0, heading, 0);
  await page.evaluate((pose) => Reflect.set(window, 'shotPose', pose), { position: [shot.x, y, shot.z], velocity: [0, 0, 0], orientation });
  await look(shot.yaw ?? 0, shot.headPitch ?? 0);
  return y;
}

async function shot(s: Shot) {
  const y = await pose(s);
  await delay(5000);
  await page.screenshot({ path: `${out}/theater-${s.name}.png`, timeout: 180_000 });
  console.log(await page.evaluate(() => {
    const world = Reflect.get(window, 'FRAMEWORK_MCP_RUNTIME').world;
    const p = world.camera.getWorldPosition(new world.camera.position.constructor());
    const xr = world.renderer.xr.isPresenting ? world.renderer.xr.getCamera() : undefined;
    return JSON.stringify({ camera: [p.x, p.y, p.z].map(Math.round), xr: xr && [xr.position.x, xr.position.y, xr.position.z].map(Math.round),
      near: world.camera.near, far: world.camera.far, calls: world.renderer.info.render.calls, triangles: world.renderer.info.render.triangles });
  }));
  console.log('saved', s.name, 'at', s.x, Math.round(y), s.z);
}

/** Frame interval, render CPU time, draw calls and triangles over a few seconds. */
async function measure(label: string) {
  await delay(3000);
  console.log(label, await page.evaluate(() => {
    const world = Reflect.get(window, 'FRAMEWORK_MCP_RUNTIME').world;
    const counts: Record<string, number> = {};
    world.scene.traverseVisible((o: { isMesh?: boolean; name: string; parent?: { name: string } }) => {
      if (!o.isMesh) return;
      const key = o.name.startsWith('Terrain') ? 'terrain tiles' : (o.parent?.name || o.name || '?');
      counts[key] = (counts[key] ?? 0) + 1;
    });
    return JSON.stringify(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12));
  }));
  const result = await page.evaluate(async () => {
    const world = Reflect.get(window, 'FRAMEWORK_MCP_RUNTIME').world;
    const renderer = world.renderer;
    const render = renderer.render;
    const starts: number[] = [], costs: number[] = [];
    let calls = 0, triangles = 0;
    renderer.render = function (...args: unknown[]) {
      const start = performance.now();
      render.apply(this, args);
      costs.push(performance.now() - start);
      starts.push(start);
      calls = Math.max(calls, renderer.info.render.calls);
      triangles = Math.max(triangles, renderer.info.render.triangles);
    };
    await new Promise((resolve) => setTimeout(resolve, 6000));
    renderer.render = render;
    const gaps = starts.slice(1).map((t, i) => t - starts[i]).sort((a, b) => a - b);
    costs.sort((a, b) => a - b);
    const p = (list: number[], q: number) => list[Math.floor((list.length - 1) * q)];
    return { frames: starts.length, frameMs50: p(gaps, 0.5), frameMs95: p(gaps, 0.95), renderMs50: p(costs, 0.5), renderMs95: p(costs, 0.95), calls, triangles };
  });
  const line = `${label}: ${JSON.stringify(result, (_, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v)}`;
  console.log(line);
  return line;
}

const shots: Shot[] = [
  { name: 'slot-canyon', x: 3010, z: 380, above: 70, toward: [3250, -600], headPitch: -0.05 },
  { name: 'long-valley', x: -880, z: 2950, above: 140, toward: [-200, 1600], headPitch: -0.12 },
  { name: 'gorge', x: -114, z: -290, above: 110, toward: [78, -1006], headPitch: -0.05 },
  { name: 'gorge-above', x: -260, z: 300, altitude: 520, toward: [330, -1700], headPitch: -0.25 },
  { name: 'millbridge', x: -330, z: 1960, altitude: 230, toward: [0, 1400], pitch: -0.25 },
  { name: 'needles', x: -3950, z: -2250, altitude: 380, toward: [-4300, -2950], pitch: -0.28 },
  { name: 'gull-field', x: -4200, z: 4100, altitude: 90, toward: [-4200, 3000], pitch: -0.1 },
  { name: 'ridge-strip', x: 1700, z: 3550, altitude: 140, toward: [1700, 2650], pitch: -0.14 },
  { name: 'north-field', x: -1900, z: -3300, altitude: 300, toward: [-1900, -4150], pitch: -0.2 },
  { name: 'pad-seven', x: -750, z: 1260, altitude: 290, toward: [-750, 950], pitch: -0.3 },
  { name: 'watch-hill', x: -2350, z: -480, altitude: 480, toward: [-2350, -850], pitch: -0.3 },
  { name: 'kite-pass-mast', x: -3480, z: -1150, altitude: 360, toward: [-3420, -1700], pitch: -0.05 },
  { name: 'lighthouse', x: 2560, z: 3850, altitude: 90, toward: [2760, 4196], pitch: -0.12 },
  { name: 'range-high-west', x: 4500, z: -600, altitude: 1450, toward: [-7000, -1500], pitch: -0.2 },
  { name: 'range-high-north', x: 1000, z: 4200, altitude: 1450, toward: [-1000, -5000], pitch: -0.2 },
];

if (process.env.DEBUG_SHOTS) shots.splice(0, shots.length, ...JSON.parse(process.env.DEBUG_SHOTS));
const report: string[] = [];
try {
  if (!skipShots) {
    await startMission('coast-flight');
    await enterVR();
    for (const s of shots) if (!only || only.includes(s.name)) await shot(s);
  }
  if (!skipPerf) {
    if (skipShots) {
      await startMission('coast-flight');
      await enterVR();
    }
    await pose({ name: 'valley', x: -114, z: -290, above: 60, toward: [78, -1006] });
    report.push(await measure('Hollow Coast, low in the Gorge'));
    await pose({ name: 'valley-plain', x: -880, z: 2950, above: 60, toward: [-200, 1600] });
    report.push(await measure('Hollow Coast, low in the Long Valley'));
    await pose({ name: 'high', x: 4500, z: -600, altitude: 1450, toward: [-7000, -1500] });
    report.push(await measure('Hollow Coast, high over the range'));
    if (process.env.EXPERIMENT) {
      await pose({ name: 'valley', x: 120, z: -420, above: 60, toward: [330, -1400] });
      await page.evaluate(() => { const world = Reflect.get(window, 'FRAMEWORK_MCP_RUNTIME').world; world.scene.getObjectByName('Woods').visible = false; });
      await measure('Gorge, no trees');
      await page.evaluate(() => { const world = Reflect.get(window, 'FRAMEWORK_MCP_RUNTIME').world; world.scene.getObjectByName('Terrain tiles').visible = false; });
      await measure('Gorge, no trees, no terrain');
      await page.evaluate(() => { const world = Reflect.get(window, 'FRAMEWORK_MCP_RUNTIME').world; world.scene.getObjectByName('Terrain tiles').visible = true;
        world.scene.getObjectByName('Terrain tiles').traverse((o: any) => { if (o.isMesh) { o.userData.material ??= o.material; o.material = o.material.clone(); o.material.onBeforeCompile = () => {}; o.material.customProgramCacheKey = () => 'plain'; o.material.map = null; } });
      });
      await measure('Gorge, no trees, plain terrain material');
      process.exit(0);
    }
    await exitVR();
    await page.evaluate(() => Reflect.deleteProperty(window, 'shotPose'));
    await startMission('outer-strike', 'swift');
    await enterVR();
    const outer = maps['outer-island'].terrain;
    const valley = { x: -150, z: -650 };
    await page.evaluate((pose) => Reflect.set(window, 'shotPose', pose), { position: [valley.x, outer.heightAt(valley.x, valley.z) + 60, valley.z], velocity: [0, 0, 0], orientation: orientationFromEuler(0, 0, 0) });
    report.push(await measure('Outer Island, low over the island'));
    await page.evaluate((pose) => Reflect.set(window, 'shotPose', pose), { position: [0, 800, 600], velocity: [0, 0, 0], orientation: orientationFromEuler(0, 0, 0) });
    report.push(await measure('Outer Island, high over the island'));
    writeFileSync(`${out}/theater-performance.txt`, report.join('\n') + '\n');
  }
} finally {
  await browser.close();
}
