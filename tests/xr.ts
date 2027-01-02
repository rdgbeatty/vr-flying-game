import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import type { GetTransformResult, ListTargetsResult, RemoteSessionStatus, SequenceResult, SequenceStep, XRDevice } from 'iwer';

type Side = 'left' | 'right';
export type Point = GetTransformResult['position'];
export const offset = (p: Point, x: number, y: number, z: number) => ({ x: p.x + x, y: p.y + y, z: p.z + z });
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Drive the same IWER commands as the CLI. Read back the poses WebXR delivered to the app. */
export async function enterVR(page: Page, entry = '#enter-vr-lobby') {
  await page.locator(entry).click();
  await page.waitForFunction(() => !!Reflect.get(window, 'IWER_DEVICE')?.activeSession);
  const command = <T = unknown>(method: string, params: Record<string, unknown> = {}) =>
    page.evaluate(({ method, params }) => {
      const device = Reflect.get(window, 'IWER_DEVICE') as XRDevice;
      return device.remote.dispatch(method, params);
    }, { method, params }) as Promise<T>;
  const status = await command<RemoteSessionStatus>('get_session_status');
  assert.ok(status.sessionActive && status.sessionMode === 'immersive-vr' && status.visibilityState === 'visible'
    && status.runtimeKind === 'emulated' && status.enabledFeatures.includes('hand-tracking'), JSON.stringify(status));

  // Wait in immersive frames, including the game's 18-frame calibration on entry.
  const frames = (count = 3) => page.evaluate(async count => {
    const session = Reflect.get(window, 'IWER_DEVICE').activeSession as XRSession;
    for (let i = 0; i < count; i++) await new Promise(resolve => session.requestAnimationFrame(resolve));
  }, count);
  await frames(22);
  const head = (await command<GetTransformResult>('get_transform', { device: 'headset' })).position;
  const list = async () => (await command<ListTargetsResult>('list_targets')).targets;
  const target = async (name: string) => {
    const entries = await list();
    const found = entries.find(entry => entry.name === name);
    assert.ok(found, `Missing ${name}. Available: ${entries.map(e => e.name).join(', ')}`);
    return found.position;
  };
  const mode = async (mode: 'hand' | 'controller') => {
    await command('set_input_mode', { mode });
    await frames();
  };
  const pose = (side: Side, part: 'grip' | 'index-tip') => page.evaluate(async ({ side, part }) => {
    const session = Reflect.get(window, 'IWER_DEVICE').activeSession as XRSession;
    const floor = await session.requestReferenceSpace('local-floor');
    return new Promise<Point>((resolve, reject) => session.requestAnimationFrame((_, frame) => {
      const source = Array.from(session.inputSources).find(s => s.handedness === side && !!s.hand === (part === 'index-tip'));
      const space = part === 'grip' ? source?.gripSpace : source?.hand?.get('index-finger-tip');
      const seen = space && frame.getPose(space, floor);
      if (!seen) return reject(new Error(`No ${side} ${part} pose in the active session`));
      const { x, y, z } = seen.transform.position;
      resolve({ x, y, z });
    }));
  }, { side, part });
  const button = async (side: Side, button: 'trigger' | 'squeeze', pressed: boolean) => {
    const index = button === 'trigger' ? 0 : 1;
    await command('set_gamepad_state', { device: 'controller-' + side, buttons: [{ index, value: Number(pressed) }] });
    await frames();
  };
  /** Presses and lets go of the lower button under the thumb: A on the right and X on the left. The emulator counts it third. */
  const press = async (side: Side) => {
    for (const value of [1, 0]) {
      await command('set_gamepad_state', { device: 'controller-' + side, buttons: [{ index: 3, value }] });
      await frames();
    }
  };
  const aim = async (side: Side, target: Point) => {
    await command('look_at', { device: 'controller-' + side, target });
    await frames();
  };
  const grip = async (side: Side, at: Point) => {
    const device = 'controller-' + side;
    // Moving the controller moves its target ray. Translate by the measured
    // grip error so the profile's ray-to-grip offset cannot skew a boundary test.
    const ray = (await command<GetTransformResult>('get_transform', { device })).position;
    const from = await pose(side, 'grip');
    const position = offset(ray, at.x - from.x, at.y - from.y, at.z - from.z);
    await command('animate_to', { device, position, duration: .2, easing: 'minimum-jerk' });
    await frames();
    const error = distance(await pose(side, 'grip'), at);
    assert.ok(error < .001, `${device} grip missed by ${error} m`);
  };
  /** Turns a controller where it is: `radians` clockwise about the way it points, as a hand turns a key. */
  const twist = async (side: Side, radians: number) => {
    const device = 'controller-' + side;
    const { orientation: { x, y, z, w } } = await command<GetTransformResult>('get_transform', { device });
    const sin = -Math.sin(radians / 2), cos = Math.cos(radians / 2);
    const orientation = { x: x * cos + y * sin, y: y * cos - x * sin, z: z * cos + w * sin, w: w * cos - z * sin };
    await command('animate_to', { device, orientation, duration: .3, easing: 'minimum-jerk' });
    await frames();
  };
  /** Swings a controller at `speed`, in metres a second, for a quarter of a second and lets go of the grip as it moves. In the page, because a command takes longer than a throw. */
  const fling = (side: Side, speed: Point) => page.evaluate(async ({ device, speed }) => {
    const xr = Reflect.get(window, 'IWER_DEVICE') as XRDevice, session = xr.activeSession as unknown as XRSession;
    const frame = () => new Promise<number>(resolve => session.requestAnimationFrame(resolve));
    const { position: from } = await xr.remote.dispatch('get_transform', { device }) as GetTransformResult;
    const start = await frame();
    for (let now = start, i = 0; i < 4 || now - start < 250; i++, now = await frame()) {
      const t = (now - start) / 1000;
      void xr.remote.dispatch('set_transform', { device, position: { x: from.x + speed.x * t, y: from.y + speed.y * t, z: from.z + speed.z * t } });
    }
    await xr.remote.dispatch('set_gamepad_state', { device, buttons: [{ index: 1, value: 0 }] });
  }, { device: 'controller-' + side, speed });
  const hand = async (side: Side, steps: SequenceStep[]) => {
    const result = await command<SequenceResult>('run_sequence',
      { device: 'hand-' + side, body: 'fixed', gaze: 'fixed', steps });
    assert.ok(result.completed, JSON.stringify(result));
    await frames();
    return result;
  };
  return { head, command, frames, list, target, mode, pose, button, press, aim, grip, twist, fling, hand };
}
