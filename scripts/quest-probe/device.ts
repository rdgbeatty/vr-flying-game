import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { continueWithoutTracking, deskTimer } from './desk.ts';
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

/** A raw 3DoF sample also occurs while Guardian is still asking for a position. */
export function trackingStatus(log: string, windows: string, choseContinue: boolean) {
  const mode = log.match(/Mode=\w+,\dDoF/g)?.at(-1);
  if (!/Hist\s+#/.test(windows)) return;
  if (windows.includes('GuardianDialogActivity')) {
    if (!choseContinue && mode?.endsWith('3DoF') && log.includes('Images too dark') &&
        log.includes('GUARDIAN_TRACKING_TOO_DARK_CONTINUE')) return 'dark';
    return;
  }
  if (mode?.endsWith('6DoF')) return '6DoF';
  if (choseContinue && mode?.endsWith('3DoF') && log.match(/GetIsIn3DofMode\(\) [01]/g)?.at(-1)?.endsWith('1')) return '3DoF';
}

export async function connect(requested?: string) {
  const adb = process.env.FLIGHT_ADB || await findAdb();
  const run = async (...args: string[]) => (await execute(adb, args, { timeout: 12000 })).stdout;
  const serial = selectQuest(await run('devices', '-l'), requested);
  const device = (...args: string[]) => run('-s', serial, ...args);
  const shell = (command: string) => device('shell', command);
  return {
    serial,
    desk: deskTimer(shell),
    forward: (port: string) => device('reverse', '--no-rebind', 'tcp:' + port, 'tcp:' + port),
    remove: (port: string) => device('reverse', '--remove', 'tcp:' + port),
    // A fresh wake resets the idle timer and the previous wake's rotation-only choice.
    // Quest Browser can lose a launch while Guardian has focus.
    async wake(check: () => void, allow3dof: boolean) {
      const power = await shell('dumpsys vrpowermanager');
      if (!/^Virtual proximity state: CLOSE$/m.test(power)) {
        throw new Error('No proximity override. For an unworn headset use --desk or turn Proximity Sensor off in Developer Hub.');
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        check();
        await device('shell', 'input', 'keyevent', 'KEYCODE_SLEEP');
        await delay(2000);
        const since = (await shell('date +%s.%3N')).trim();
        if (!/^\d+\.\d{3}$/.test(since)) throw new Error('Cannot read the Quest clock.');
        await device('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
        let choseContinue = false;
        for (const until = performance.now() + 45000; performance.now() < until;) {
          await delay(2000);
          check();
          const [log, windows] = await Promise.all([
            shell(`logcat -d -v epoch -T ${since} -s Tracking:V GuardianDialogMgr:I GuardianLifecycleMgr:I | grep -E 'Mode=|Images too dark|GUARDIAN_TRACKING_TOO_DARK_CONTINUE|GetIsIn3DofMode' | tail -60`),
            shell('dumpsys activity activities | sed -n "/Hist/p"'),
          ]);
          const status = trackingStatus(log, windows, choseContinue);
          if (status === '3DoF' || status === '6DoF') return status;
          if (status === 'dark') {
            if (!allow3dof) throw new Error('Quest reports Images too dark. Add light or use --desk --allow-3dof on an unworn headset.');
            console.log('Selecting Continue without tracking for this wake…');
            await continueWithoutTracking(shell, check);
            choseContinue = true;
          }
        }
        if (choseContinue) throw new Error('Quest did not confirm rotation-only mode and a clear dialog. No launch attempted.');
      }
      throw new Error('The headset woke three times and never found its position, so nothing was launched. Pick it up, move it for a few seconds and set it down in a lit room.');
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
