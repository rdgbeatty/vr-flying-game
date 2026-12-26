import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { parseMetrics, type Metrics } from './measure.ts';

const execute = promisify(execFile);

export function selectQuest(list: string, requested?: string) {
  const devices = list.split(/\r?\n/).filter(line => /\sdevice\s/.test(line));
  const entry = requested ? devices.find(line => line.split(/\s+/)[0] === requested) :
    devices.length === 1 ? devices[0] : undefined;
  if (!entry || !/\bmodel:(?:Meta_)?Quest(?:\b|_)/i.test(entry)) {
    throw new Error('Connect and authorize one Quest via USB. For several devices specify --serial <Quest serial>.');
  }
  return entry.split(/\s+/)[0];
}

export interface Target {
  deviceClass: string;
  headsetId: string;
  pageId: string;
  tabGeneration: number;
  sessionId?: string;
}
interface Page extends Target {
  role: string;
  commandReady: boolean;
  runtimeTarget: Target;
}

export function freshTarget(pages: Page[], serial: string, before: Page[]) {
  const available = pages.filter(p => p.deviceClass === 'physical' && p.headsetId === serial && p.role === 'app' &&
    p.commandReady && !before.some(old => old.headsetId === serial && old.pageId === p.pageId && old.tabGeneration >= p.tabGeneration));
  if (available.length > 1) throw new Error('Multiple new Quest pages. Close the duplicate tabs and retry.');
  return available[0]?.runtimeTarget;
}

async function findAdb() {
  const candidates = ['adb.exe', 'adb'];
  if (process.env.WSL_DISTRO_NAME) {
    const { stdout } = await execute('cmd.exe', ['/d', '/c', 'echo %LOCALAPPDATA%']);
    const local = (await execute('wslpath', ['-u', stdout.trim()])).stdout.trim();
    for (const root of [local + '/Programs', '/mnt/c/Program Files']) {
      for (const name of ['Meta VR Developer Hub', 'Meta Quest Developer Hub', 'Oculus Developer Hub']) {
        candidates.unshift(root + '/' + name + '/resources/bin/adb.exe');
      }
    }
    candidates.push(local + '/Android/Sdk/platform-tools/adb.exe');
  }
  for (const name of candidates) {
    if (name.includes('/') && !existsSync(name)) continue;
    try {
      await execute(name, ['version'], { timeout: 5000 });
      return name;
    } catch { /* Try another installation. */ }
  }
  throw new Error('ADB unavailable. Install Meta VR Developer Hub or point FLIGHT_ADB at its resources/bin/adb.exe.');
}

export async function connect(requested?: string) {
  const adb = process.env.FLIGHT_ADB || await findAdb();
  const run = async (...args: string[]) => (await execute(adb, args, { timeout: 12000 })).stdout;
  const serial = selectQuest(await run('devices', '-l'), requested);
  const device = (...args: string[]) => run('-s', serial, ...args);
  return {
    serial,
    forward: (port: string) => device('reverse', '--no-rebind', 'tcp:' + port, 'tcp:' + port),
    remove: (port: string) => device('reverse', '--remove', 'tcp:' + port),
    /**
     * The headset calls itself idle 60 seconds after it wakes or is last moved, and an idle headset never starts VR.
     * Sleeping and waking it restarts that minute, so a headset on a desk can launch.
     */
    async wake() {
      await device('shell', 'input', 'keyevent', 'KEYCODE_SLEEP');
      await delay(2000);
      await device('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
      await delay(3000);
    },
    launch: (url: URL) => device('shell', 'am', 'broadcast',
      '-n', 'com.oculus.vrshell/.ShellControlBroadcastReceiver', '-a', 'com.oculus.vrshell.intent.action.LAUNCH',
      '-d', 'apk://com.oculus.browser', '-e', 'uri', 'ovrweb://vr?uri=' + encodeURIComponent(url.href))
      .catch(() => { throw new Error('Quest Browser launch failed. Check ADB and USB authorization.'); }),
    trace(metrics: Metrics[]) {
      const child = spawn(adb, ['-s', serial, 'logcat', '-v', 'epoch', '-T', '1', '-s', 'VrApi'],
        { stdio: ['ignore', 'pipe', 'ignore'] });
      child.on('error', () => console.warn('Unable to stream VrApi metrics.'));
      createInterface({ input: child.stdout }).on('line', line => {
        const m = parseMetrics(line);
        if (m) metrics.push(m);
      });
      return () => child.kill();
    },
  };
}

export type { Page };
