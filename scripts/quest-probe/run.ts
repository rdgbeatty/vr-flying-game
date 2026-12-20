import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs, promisify } from 'node:util';
import type { Browser } from 'playwright';
import { connect, freshTarget, type Page, type Target } from './device.ts';
import { calibration, checkBeat, summarize, type Heartbeat, type Metrics } from './measure.ts';

const { values } = parseArgs({ options: { smoke: { type: 'boolean' }, check: { type: 'boolean' }, serial: { type: 'string' } } });
const smoke = !!values.smoke;
const port = '8721';
const execute = promisify(execFile);
const controller = new AbortController();
const cancel = () => controller.abort();
process.on('SIGINT', cancel);
process.on('SIGTERM', cancel);

function prepare(root: string) {
  mkdirSync(root);
  for (const path of ['src', 'public', 'scripts/quest-probe', 'package.json', 'iwsdk.config.json', 'tsconfig.json']) {
    cpSync(path, join(root, path), { recursive: true });
  }
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir');
  const index = readFileSync('index.html', 'utf8').replace('/src/index.ts', '/scripts/quest-probe/page.ts');
  const config = readFileSync('vite.config.ts', 'utf8').replace('plugins: [',
    "cacheDir: 'probe-cache', plugins: [questProbe(),");
  if (!index.includes('/quest-probe/page.ts') || !config.includes('questProbe()')) throw new Error('Check game entry and Vite configuration');
  writeFileSync(join(root, 'index.html'), index);
  writeFileSync(join(root, 'vite.config.ts'), "import { questProbe } from './scripts/quest-probe/plugin.ts';\n" + config);
}

function workload(iterations: number) {
  return {
    build: crypto.randomUUID(), iterations,
    fragmentShader: `void main() {
      highp vec2 v = gl_FragCoord.xy * 0.001;
      for (int i = 0; i < ${iterations}; ++i) v = sin(v.yx * 1.31 + vec2(0.2, 0.7));
      gl_FragColor = vec4(v, 0.4, 0.025);
    }`,
  };
}

async function main() {
  if (values.check) {
    await connect(values.serial);
    console.log('One authorized Quest selected. No session launched.');
    return;
  }
  const device = smoke ? undefined : await connect(values.serial);
  const directory = mkdtempSync(join(tmpdir(), 'flight-quest-'));
  const root = join(directory, 'app');
  const env = { ...process.env, FLIGHT_DEV_PORT: port, FLIGHT_PROBE_DIR: directory, VITE_FLIGHT_SOCKET_URL: '' };
  async function cli(...args: string[]) {
    try {
      const { stdout } = await execute(resolve('node_modules/.bin/iwsdk'), [...args, '--raw'],
        { cwd: root, env, timeout: args[0] === 'dev' ? 115000 : 12000 });
      const json = JSON.parse(stdout);
      return json.data ?? json;
    } catch (error) {
      // Do not print the short-lived URL returned by pair-headset.
      const output = (error as { stdout?: string }).stdout;
      const reason = output?.startsWith('{') ? JSON.parse(output).error?.message : undefined;
      throw new Error('IWSDK ' + args.slice(0, 2).join(' ') + ' failed. ' + (reason || 'Check local runtime logs.'));
    }
  }
  // On WSL a cold dependency transform can briefly block IWSDK's ownership
  // check. Retry only read-only queries, never a launch or an input command.
  async function query(...args: string[]) {
    for (let attempt = 0; ; attempt++) {
      check();
      try { return await cli(...args); }
      catch (error) {
        if (attempt >= 5) throw error;
        await delay(1500);
      }
    }
  }
  const targets = async (): Promise<Page[]> => (await query('runtime', 'targets')).targets;
  let target: Target | undefined;
  const xr = (action: string, extra = {}) => cli('xr', action, '--input-json', JSON.stringify({ runtimeTarget: target, ...extra }));
  const reportDir = resolve('.iwsdk/diagnostics');
  const path = join(reportDir, 'quest-' + (smoke ? 'smoke-' : 'probe-') + Date.now() + '.json');
  const runs: { build: string; iterations: number; beats: Heartbeat[]; summary?: ReturnType<typeof summarize> }[] = [];
  const metrics: Metrics[] = [];
  let browser: Browser | undefined, reverse = false, started = false, stopTrace: (() => void) | undefined;
  let passed = false;
  const cleanupErrors: string[] = [];
  async function cleanup(action: string, fn: () => Promise<unknown>) {
    try { await fn(); } catch { cleanupErrors.push(action); }
  }
  async function exit() {
    if (!target) return;
    await xr('exit');
    target = undefined;
  }
  const check = () => controller.signal.throwIfAborted();
  try {
    prepare(root);
    console.log('Starting a private IWSDK copy on loopback…');
    started = true;
    await cli('dev', 'up', '--no-open', '--timeout', '90000', ...(smoke ? [] : ['--native-xr-control']));
    check();
    const status = await cli('dev', 'status');
    let base = new URL(status.runtimeUrls.local);
    if (device) {
      base = new URL((await cli('runtime', 'pair-headset', '--input-json', JSON.stringify({ headsetId: device.serial }))).url);
    }
    if (!['127.0.0.1', 'localhost'].includes(base.hostname) || base.port !== port) throw new Error('Unexpected IWSDK origin');
    if (device) {
      await device.forward(port);
      reverse = true;
      stopTrace = device.trace(metrics);
    } else {
      const { chromium } = await import('playwright');
      browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'] });
    }

    for (const [i, iterations] of [1, 32, 1].entries()) {
      check();
      const job = workload(iterations);
      const beats: Heartbeat[] = [];
      const run = { build: job.build, iterations, beats, summary: undefined as ReturnType<typeof summarize> | undefined };
      runs.push(run);
      writeFileSync(join(directory, 'job.json'), JSON.stringify(job));
      const file = join(directory, 'beats.jsonl');
      writeFileSync(file, '');
      const url = new URL(base);
      url.searchParams.set('probe', job.build);
      console.log('Launching', ['A', 'B', 'A repeat'][i], job.build, '(' + iterations + ' shader iterations)');
      const page = await browser?.newPage({ ignoreHTTPSErrors: true });
      if (page) {
        page.on('pageerror', err => console.error(err.message));
        page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text().slice(0, 300)); });
        page.on('response', res => { if (res.status() >= 400) console.warn(res.status(), new URL(res.url()).pathname); });
        await page.goto(url.href);
        await page.locator('#enter-vr-lobby').click({ timeout: 60000 });
      }
      if (device) {
        const before = await targets();
        await device.launch(url);
        const until = Date.now() + 150000;
        while (Date.now() < until) {
          check();
          await delay(1000);
          target ??= freshTarget(await targets(), device.serial, before);
          if (!target) continue;
          const state = await query('xr', 'status', '--input-json', JSON.stringify({ runtimeTarget: target }));
          if (state.sessionActive && state.runtimeKind === 'native' && state.visibilityState === 'visible' &&
              (!state.sessionMode || state.sessionMode === 'immersive-vr')) break;
        }
        if (!target || Date.now() >= until) throw new Error('No visible native session. Check headset permission, USB and Windows localhost access.');
        await xr('set-transform', { device: 'headset', position: { x: 0, y: 1.6, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } });
      }
      console.log('Warming up…');
      await delay(smoke ? 1800 : 6000, undefined, { signal: controller.signal });
      const warmup = readFileSync(file, 'utf8').split('\n').filter(Boolean);
      if (warmup.some(line => JSON.parse(line).error)) throw new Error('Page or shader initialization failed');
      let seen = warmup.length;
      const duration = smoke ? 2000 : i ? 20000 : 120000;
      const deadline = Date.now() + duration + 12000;
      let last = Date.now();
      console.log('Measuring visible frames for', duration / 1000, 'seconds');
      while (true) {
        check();
        const lines = readFileSync(file, 'utf8').split('\n');
        while (seen < lines.length - 1) {
          const beat: Heartbeat = JSON.parse(lines[seen++]);
          checkBeat(beat, job.build, iterations, !!device, beats.at(-1));
          beats.push(beat);
          last = Date.now();
        }
        if (Date.now() - last > 5500 || Date.now() > deadline) throw new Error('No sustained XR heartbeats. Check browser visibility and proximity setting.');
        if (beats.length && beats.at(-1)!.time - beats[0].time >= duration) break;
        await delay(250);
      }
      await exit();
      await page?.close();
      run.summary = summarize(beats, metrics);
      console.log(run.summary);
    }
    passed = true;
  } finally {
    await cleanup('Exit immersive mode in the test tab', exit);
    stopTrace?.();
    if (reverse) await cleanup('Remove the probe reverse on tcp:' + port, () => device!.remove(port));
    await cleanup('Close smoke browser', async () => browser?.close());
    if (started) await cleanup('Stop IWSDK at ' + root, async () => {
      try { await cli('dev', 'down'); }
      catch {
        await delay(3000);
        if ((await cli('dev', 'status')).state.running) await cli('dev', 'down');
      }
    });
    if (!cleanupErrors.length) rmSync(directory, { recursive: true, force: true });
    const signal = smoke ? 'emulation only' : calibration(runs.flatMap(r => r.summary ? [r.summary] : []));
    mkdirSync(reportDir, { recursive: true });
    writeFileSync(path, JSON.stringify({ smoke, completed: passed, signal, cleanupErrors, runs, metrics }, null, 2), { mode: 0o600 });
    console.log(signal, '\nReport:', path);
    if (cleanupErrors.length) {
      console.error('Cleanup required:', cleanupErrors.join(', '));
      process.exitCode = 1;
    }
  }
}

main().catch(error => {
  console.error(controller.signal.aborted ? 'Probe stopped.' : error.message);
  process.exitCode = 1;
});
