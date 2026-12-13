// Task 10.13 measurement (ADR 68): draw calls, triangles, texture uploads and map redraws per second for each pilot and
// gunner seat in an emulated Quest (IWER), looking ahead and toward the moving map. Run it on two trees to compare a
// change, on separate ports:
//   LABEL=after IWSDK_DEV_OPEN=false IWSDK_GPU=swiftshader node --experimental-strip-types tests/frame-shots.ts
// Options: ONLY=<seat name part>, QUERY='&map=off', WINDOW_MS, FLIGHT_DEV_PORT, KINDS=1 (uploads by source),
// SHOTS=<folder> (a screenshot per pose). It hosts its own dev server and room server and moves the aircraft along a
// fixed line, as the 10.12 driver did.
import { setTimeout as delay } from 'node:timers/promises';
import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { MAX_MESSAGE_BYTES, RoomServer, TIMER_MS } from '../src/server/room-server.ts';
import type { Room } from '../src/server/room.ts';
import { SOCKET_PATH, type Snapshot } from '../src/shared/protocol.ts';
import { orientationFromEuler } from '../src/shared/flight-math.ts';

const port = Number(process.env.FLIGHT_DEV_PORT) || 8213;
const label = process.env.LABEL ?? 'run';
const query = process.env.QUERY ?? '';
const windowMs = Number(process.env.WINDOW_MS) || 8000;
const only = process.env.ONLY;

const rooms = new RoomServer();
const server = await createServer({
  configFile: false,
  root: process.cwd(),
  base: './',
  logLevel: 'warn',
  plugins: [iwsdkDev(), {
    name: 'flight-server',
    configureServer(dev) {
      const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
      dev.httpServer!.on('upgrade', (request, socket, head) => {
        if (request.url === SOCKET_PATH) sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws));
      });
      sockets.on('connection', (socket: WebSocket) => {
        const connection = rooms.connect((message) => { if (socket.readyState === WebSocket.OPEN) socket.send(message); });
        socket.on('close', connection.leave);
        socket.on('message', (raw, binary) => connection.receive(binary ? null : raw.toString()));
      });
      const tick = setInterval(() => rooms.advance(), TIMER_MS);
      dev.httpServer!.once('close', () => clearInterval(tick));
    },
  }],
  server: { host: '127.0.0.1', port, strictPort: true, open: false },
  resolve: { dedupe: ['three', '@pmndrs/uikit', '@pmndrs/uikit-horizon', '@pmndrs/uikit-lucide'] },
  optimizeDeps: { exclude: ['@babylonjs/havok'], esbuildOptions: { target: 'esnext' } },
});
await server.listen();
const origin = `https://127.0.0.1:${port}/`;
console.log('dev server', origin, label);

type V = [number, number, number];
const softwareGL = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'] };
const browser = await chromium.launch(softwareGL);

async function until<T>(name: string, sample: () => T | undefined | false, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = sample();
    if (value) return value;
    await delay(50);
  }
  throw new Error(name);
}

const room = () => [...(rooms as unknown as { rooms: Map<string, Room> }).rooms.values()].at(-1)!;
let hold: ReturnType<typeof setInterval> | undefined;

/** Moves the aircraft north at `speed` m/s, level, from `start`, resetting its state every 4 ms. */
function fly(start: V, speed = 55) {
  if (hold) clearInterval(hold);
  const current = room() as unknown as { aircraft: Map<string, any>; players: Map<string, { flight: unknown }>;
    nextGeneration(id: string): number };
  const aircraft = current.aircraft.get('blue');
  const began = Date.now();
  const pin = () => {
    const t = (Date.now() - began) / 1000;
    const { state } = aircraft;
    state.position = [start[0], start[1], start[2] - speed * t];
    state.velocity = [0, 0, -speed];
    state.angularVelocity = [0, 0, 0];
    state.orientation = orientationFromEuler(0, 0, 0);
    state.throttle = state.power = 0.6;
    aircraft.health = 100;
  };
  pin();
  const occupant = aircraft.pilot?.occupant;
  if (occupant) current.players.get(occupant)!.flight = null;
  aircraft.generation = current.nextGeneration('blue');
  hold = setInterval(pin, 4);
}

async function measure(page: Page, name: string, yawDeg: number, pitchDeg: number) {
  const yaw = yawDeg * Math.PI / 180, pitch = pitchDeg * Math.PI / 180;
  // Yaw about y, then pitch about the turned x axis.
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  const orientation = { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
  await page.evaluate(async (orientation) => {
    const device = Reflect.get(window, 'IWER_DEVICE');
    await device.remote.dispatch('set_transform', { device: 'headset', position: { x: 0, y: 1.6, z: 0 }, orientation });
  }, orientation);
  await delay(2500);
  const before = await page.evaluate(() => ({ ...structuredClone(Reflect.get(window, '__uploads')), frame: Reflect.get(window, '__renderer').info.render.frame, at: performance.now() }));
  const calls: number[] = [], triangles: number[] = [];
  const end = Date.now() + windowMs;
  while (Date.now() < end) {
    const info = await page.evaluate(() => {
      const { render } = Reflect.get(window, '__renderer').info;
      return { calls: render.calls, triangles: render.triangles };
    });
    calls.push(info.calls);
    triangles.push(info.triangles);
    await delay(250);
  }
  const after = await page.evaluate(() => ({ ...structuredClone(Reflect.get(window, '__uploads')), frame: Reflect.get(window, '__renderer').info.render.frame, at: performance.now() }));
  const seconds = (after.at - before.at) / 1000;
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const result = {
    label, name,
    fps: +((after.frame - before.frame) / seconds).toFixed(1),
    calls: median(calls), callsRange: [Math.min(...calls), Math.max(...calls)],
    triangles: median(triangles),
    uploadsPerSecond: +((after.all - before.all) / seconds).toFixed(2),
    canvasUploadsPerSecond: +((after.canvas - before.canvas) / seconds).toFixed(2),
    canvasMegapixelsPerSecond: +((after.pixels - before.pixels) / seconds / 1e6).toFixed(3),
    mapRedrawsPerSecond: +((after.mapDraws - before.mapDraws) / seconds).toFixed(2),
  };
  console.log('RESULT', JSON.stringify(result));
  if (process.env.KINDS) {
    const kinds: Record<string, number> = {};
    for (const [kind, count] of Object.entries(after.kinds as Record<string, number>)) {
      const delta = count - ((before.kinds as Record<string, number>)[kind] ?? 0);
      if (delta) kinds[kind] = delta;
    }
    console.log('KINDS', JSON.stringify(kinds));
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${label}-${name}.jpg`, type: 'jpeg', quality: 80 });
}

const configs = [
  { name: 'island-trainer-pilot', mission: 'range', place: 'islands', aircraft: 'trainer', gunner: false },
  { name: 'island-bulwark-pilot', mission: 'range', place: 'islands', aircraft: 'bulwark', gunner: false },
  { name: 'island-bulwark-gunner', mission: 'range', place: 'islands', aircraft: 'bulwark', gunner: true },
  { name: 'coast-trainer-pilot', mission: 'coast-flight', place: 'hollow-coast', aircraft: 'trainer', gunner: false },
  { name: 'coast-bulwark-pilot', mission: 'coast-flight', place: 'hollow-coast', aircraft: 'bulwark', gunner: false },
  { name: 'coast-bulwark-gunner', mission: 'coast-flight', place: 'hollow-coast', aircraft: 'bulwark', gunner: true },
].filter((config) => !only || config.name.includes(only));

async function run(config: typeof configs[number]) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.on('pageerror', (error) => console.log('pageerror', error.message));
  page.on('console', (message) => { if (message.type() === 'error') console.log('console', message.text()); });
  await page.addInitScript(() => {
    const hook = new EventTarget();
    Reflect.set(window, '__THREE_DEVTOOLS__', hook);
    hook.addEventListener('observe', (event) => {
      const renderer = (event as CustomEvent).detail;
      if (renderer?.isWebGLRenderer) Reflect.set(window, '__renderer', renderer);
    });
    // Count texture uploads, and those from a canvas with their pixels.
    const counts = { all: 0, canvas: 0, pixels: 0, mapDraws: 0, kinds: {} as Record<string, number> };
    // A map redraw places the baked relief canvas on the 512-pixel screen canvas.
    const drawImage = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (this.canvas.width === 512 && this.canvas.height === 512 && args[0] instanceof HTMLCanvasElement) counts.mapDraws++;
      return drawImage.apply(this, args);
    } as typeof CanvasRenderingContext2D.prototype.drawImage;
    Reflect.set(window, '__uploads', counts);
    const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D']) {
      const original = proto[name];
      proto[name] = function (this: unknown, ...args: unknown[]) {
        counts.all++;
        const shape = args.find((arg) => typeof arg === 'object' && arg !== null) as { constructor: { name: string }; width?: number; height?: number } | undefined;
        const kind = `${name}:${shape?.constructor.name ?? 'none'}:${shape?.width ?? args[3]}x${shape?.height ?? args[4]}`;
        counts.kinds[kind] = (counts.kinds[kind] ?? 0) + 1;
        const source = args.find((arg) => arg instanceof HTMLCanvasElement || arg instanceof OffscreenCanvas) as HTMLCanvasElement | undefined;
        if (source) {
          counts.canvas++;
          counts.pixels += source.width * source.height;
        }
        return original.apply(this, args);
      };
    }
  });
  let latest: Snapshot | undefined;
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    const message = JSON.parse(payload.toString());
    if (message.type === 'snapshot') latest = message;
  }));
  const button = (text: string) => page.getByRole('button', { name: text, exact: true });
  const tile = (id: string) => page.locator(`[data-tile="${id}"]`);
  await page.goto(`${origin}?practice${query}`);
  await button('Start practice game').click();
  await tile('mission').click();
  await tile(`place-${config.place}`).click();
  await tile(config.mission).click();
  await until('plan', () => latest?.plan.mission === config.mission);
  if (await button('Done').isVisible()) await button('Done').click();
  await tile('aircraft').click();
  await tile(config.aircraft).click();
  await until('aircraft', () => latest?.plan.aircraft[0] === config.aircraft);
  await button('Launch').and(page.locator(':enabled')).waitFor();
  await button('Launch').click();
  await page.locator('#telemetry').waitFor();
  const first = await until('flying', () => latest?.phase === 'flying' && latest.aircraft[0]);
  if (config.gunner) {
    await page.locator('#crew-actions [data-tile="switch-seat"]').click();
    await until('gunner', () => latest?.seats.find((seat) => seat.role === 'observer')?.occupant);
    await delay(1500);
  }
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
      await Reflect.get(window, 'IWER_DEVICE').remote.dispatch('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 4, value }] });
    }, value);
    await delay(800);
  }
  const [x, y, z] = first.position;
  fly([x, Math.max(y, 150) + 60, z]);
  await delay(3000);
  await measure(page, `${config.name}-ahead`, 0, 0);
  if (!config.gunner) {
    await measure(page, `${config.name}-map-right`, -65, -40);
    await measure(page, `${config.name}-map-left`, 65, -40);
  }
  if (hold) clearInterval(hold);
  await context.close();
}

try {
  for (const config of configs) {
    try { await run(config); } catch (error) { console.log('FAILED', config.name, error); }
  }
} finally {
  if (hold) clearInterval(hold);
  await browser.close();
  await server.close();
  rooms.close();
  process.exit(0);
}
