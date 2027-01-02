// Runs one gesture suite: the development build, a local room and a headless browser, with nothing saved or shared.
import assert from 'node:assert/strict';
import type { ListTargetsResult, XRDevice } from 'iwer';
import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
import { chromium, type Browser, type Page } from 'playwright';
import { createServer } from 'vite';
import { attachFlightServer } from '../src/server/socket.ts';
import type { Room } from '../src/server/room.ts';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { openLocalRunArchive } from '../src/server/local-run-archive.ts';
import type { Profile } from '../src/shared/progression.ts';
import type { ClientMessage, Snapshot } from '../src/shared/protocol.ts';
import { distance, offset, type Point } from './xr.ts';

const traces = new WeakMap<Page, ReturnType<typeof listen>>();
/** What the page sent, and what the server last told it of its flight or room. */
export function trace(page: Page) {
  const known = traces.get(page) ?? listen(page);
  traces.set(page, known);
  return known;
}

function listen(page: Page) {
  const sent = new Map<ClientMessage['type'], number>();
  const last = new Map<ClientMessage['type'], ClientMessage>();
  const errors: string[] = [];
  let latest: Snapshot | undefined, profile: Profile | undefined, code: string | undefined;
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/flight') return;
    socket.on('framesent', ({ payload }) => {
      const message: ClientMessage = JSON.parse(payload.toString());
      sent.set(message.type, (sent.get(message.type) ?? 0) + 1);
      last.set(message.type, message);
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'snapshot') latest = message;
      if (message.type === 'welcome') code = message.code;
      if (message.type === 'left') code = undefined;
      if (message.profile) profile = message.profile;
    });
  });
  return {
    errors,
    /** The last snapshot, which stays when a flight is over. */
    get latest() { return latest; },
    /** The flight or room the player is in now, as the server calls it. */
    get code() { return code; },
    /** The player's saved progress. A new player starts with 1,000 credits here. */
    get profile() { return profile; },
    count: (type: ClientMessage['type']) => sent.get(type) ?? 0,
    last: <T extends ClientMessage['type']>(type: T) => last.get(type) as Extract<ClientMessage, { type: T }> | undefined,
    async wait(label: string, ready: () => boolean) {
      const start = performance.now();
      while (!ready()) {
        assert.deepEqual(errors, []);
        assert.ok(performance.now() - start < 15000, label);
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    },
  };
}

export const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** A picture `after` seconds after the target `of` is there, with the game held still while it is taken. For something too quick for `shot`. */
export const snap = async (page: Page, name: string, of: string, after: number) => {
  if (!process.env.SHOTS) return;
  await page.evaluate(async ({ of, after }) => {
    const device = Reflect.get(window, 'IWER_DEVICE') as XRDevice, session = device.activeSession as unknown as XRSession;
    const frame = () => new Promise(resolve => session.requestAnimationFrame(resolve));
    for (let i = 0; i < 60; i++) {
      await frame();
      const { targets } = await device.remote.dispatch('list_targets', {}) as ListTargetsResult;
      if (targets.some(({ name }) => name === of)) break;
    }
    // The engine's clock. It goes on drawing, and nothing moves.
    const now = performance.now() + 1000 * after;
    performance.now = () => now;
    for (let i = 0; i < 3; i++) await frame();
  }, { of, after });
  await shot(page, name);
  await page.evaluate(() => { Reflect.deleteProperty(performance, 'now'); });
};

/** Compares target centres to a seated reach of `REACH_CM` centimetres from the shoulder on `side`. */
export function reachFrom(head: Point) {
  const limit = Number(process.env.REACH_CM ?? Infinity);
  assert.ok(limit > 0, 'REACH_CM must be positive');
  return (name: string, position: Point, side?: 'left' | 'right') => {
    const shoulder = (side: number) => offset(head, side * .18, -.20, 0);
    const cm = (from: Point) => (100 * distance(position, from)).toFixed(1);
    console.log(`${name} (cm)  eyes ${cm(head)}  left shoulder ${cm(shoulder(-1))}  right shoulder ${cm(shoulder(1))}`);
    if (side) assert.ok(distance(position, shoulder(side === 'left' ? -1 : 1)) <= limit / 100,
      `${name} is outside the ${limit} cm reach of the ${side} shoulder`);
  };
}

/** A browser that draws without a graphics card. Two players need two, because each has a single thread that draws. */
const browse = () => chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const open = (browser: Browser) => browser.newPage({ viewport: { width: 900, height: 800 }, deviceScaleFactor: Number(process.env.SHOT_SCALE) || .5 });
/** Plays with a second player, in a browser of their own. */
export async function withFriend(play: (page: Page) => Promise<void>) {
  const browser = await browse();
  try { await play(await open(browser)); } finally { await browser.close(); }
}

/** One player's game. `room` reads it on the server, for a case that has to hold its aircraft still. */
export type Exercise = (page: Page, url: string, room: () => Room) => Promise<void>;

/** Plays the exercises at the same time, each in its own browser and room. */
export async function run(...exercises: Exercise[]) {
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
  const store = openLocalProfiles(':memory:', 1000), runs = openLocalRunArchive(':memory:', () => {});
  try {
    const { rooms } = attachFlightServer(server.httpServer!, undefined, undefined, store.profiles, runs.archive);
    await server.listen();
    const results = await Promise.allSettled(exercises.map(async (exercise, index) => {
      const browser = await browse();
      try {
        const page = await open(browser), game = trace(page);
        page.setDefaultTimeout(30000);
        // Bound stalled XR frame callbacks as well as Playwright locators. Two headsets with pictures take over three minutes.
        const watchdog = setTimeout(() => void page.close(), 300_000);
        try {
          await exercise(page, server.resolvedUrls!.local[0] + '?practice',
            () => rooms.playing().find(({ code }) => code === game.code)!);
        } catch (error) {
          await shot(page, `failure-${index + 1}`).catch(() => {});
          throw error;
        } finally {
          clearTimeout(watchdog);
        }
      } finally {
        await browser.close();
      }
    }));
    const failures = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);
    if (failures.length) throw failures.length > 1 ? new AggregateError(failures, 'Several gesture cases failed') : failures[0];
  } finally {
    await server.close();
    store.close();
    runs.close();
  }
}
