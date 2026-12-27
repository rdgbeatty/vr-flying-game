type Shell = (command: string) => Promise<string>;

const minute = 60_000;
const maxMinutes = 30;
const defaultMinutes = 5;
const refreshMs = 2 * minute;
export type DeskWindow = number | 'rolling';

export function deskWindow(options: { desk?: boolean; 'desk-minutes'?: string; 'desk-rolling'?: boolean }) {
  const minutes = options['desk-minutes'];
  const rolling = options['desk-rolling'];
  if (!options.desk) {
    if (rolling || minutes !== undefined) throw new Error('--desk-minutes and --desk-rolling require --desk.');
    return;
  }
  if (rolling && minutes !== undefined) throw new Error('Choose either --desk-minutes or --desk-rolling.');
  if (rolling) return 'rolling' as const;
  if (minutes === undefined) return defaultMinutes;
  if (!/^[1-9]\d*$/.test(minutes) || Number(minutes) > maxMinutes) {
    throw new Error('--desk-minutes must be a whole number from 1 to 30.');
  }
  return Number(minutes);
}

export function deskLimitMs(window: DeskWindow) {
  const minutes = window === 'rolling' ? maxMinutes : window;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > maxMinutes) throw new Error('Invalid desk window.');
  return minutes * minute;
}

const power = 'dumpsys vrpowermanager';
const broadcast = 'am broadcast --user 0 -a com.oculus.vrpowermanager.';
const normal = /^Virtual proximity state: DISABLED$/m;
const mounted = /^Virtual proximity state: CLOSE$/m;

// The log is newest first. Keep the time of the request so cleanup won't
// release a newer override, even if another tool used the same duration.
function receipt(state: string) {
  return state.match(/(\d\d:\d\d:\d\d\.\d+) .*received com\.oculus\.vrpowermanager\.prox_close broadcast: duration=(\d+)/);
}

/** The Quest enforces the current override even if the host exits or USB disconnects. */
export function deskTimer(shell: Shell, now = () => performance.now()) {
  let limit = 0, expires = 0, refreshAt = Infinity;
  let started: string | undefined;

  function check(remainingMs = 0) {
    if (!limit) return;
    const time = now();
    if (time >= expires) throw new Error('Quest proximity timer expired. Start a fresh run.');
    if (time + remainingMs >= limit) {
      throw new Error('Insufficient desk time left. Include launch overhead in --desk-minutes, use --desk-rolling or split the run.');
    }
  }

  function verifyOwner(state: string) {
    if (!mounted.test(state) || (started && started !== receipt(state)?.[1])) {
      throw new Error('Quest proximity control changed during the test.');
    }
  }

  async function request(before: string, time: number, durationMs: number) {
    // Zero would request an untimed override. Never send it, even near the overall limit.
    if (!Number.isInteger(durationMs) || durationMs <= 0 || durationMs > maxMinutes * minute) {
      throw new Error('Invalid proximity duration.');
    }
    await shell(broadcast + 'prox_close --ei duration ' + durationMs);
    const after = await shell(power);
    const event = receipt(after);
    if (!mounted.test(after) || !event || Number(event[2]) !== durationMs || event[1] === receipt(before)?.[1]) {
      throw new Error('Quest did not confirm the requested proximity timer. Stopping.');
    }
    started = event[1];
    expires = time + durationMs;
    refreshAt = limit - expires >= 1 ? time + refreshMs : Infinity;
    check();
  }

  return {
    async start(window: DeskWindow = defaultMinutes) {
      const totalMs = deskLimitMs(window);
      const before = await shell(power);
      if (limit || !normal.test(before) || !/^State: (STANDBY|HEADSET_UNMOUNTED)$/m.test(before) ||
          !/^MountWakeLock count: 0$/m.test(before)) {
        throw new Error('Desk mode needs an unworn Quest with normal proximity sensing. Leave Proximity Sensor on and let the headset sleep.');
      }
      const time = now();
      limit = time + totalMs;
      const duration = window === 'rolling' ? defaultMinutes * minute : totalMs;
      await request(before, time, duration);
      return duration;
    },
    check,
    // Called serially at launch milestones and on fresh, validated frame reports.
    // A hung test cannot keep renewing and there is no background job to race cleanup.
    async progress(signal: AbortSignal) {
      signal.throwIfAborted();
      check();
      if (now() < refreshAt) return;
      const before = await shell(power);
      signal.throwIfAborted();
      verifyOwner(before);
      check();
      const time = now();
      const duration = Math.min(defaultMinutes * minute, Math.floor(limit - time));
      await request(before, time, duration);
      return duration;
    },
    async restore() {
      if (!limit) return;
      const state = await shell(power);
      if (normal.test(state)) return;
      verifyOwner(state);
      await shell(broadcast + 'automation_disable');
      if (!normal.test(await shell(power))) throw new Error('Proximity sensing did not resume.');
    },
  };
}

const focus = "dumpsys window | grep -E 'mTopFocusedDisplayId=|mCurrentFocus=Window.*GuardianDialogActivity'";
const guardian = /mCurrentFocus=Window\{([0-9a-f]+) u0 com\.oculus\.guardian\/com\.oculus\.vrguardianservice\.guardiandialog\.GuardianDialogActivity\}/;

// Return only Guardian labels. No screenshots, room imagery or browser contents.
const layout = `set -e
name=$(mktemp /data/local/tmp/flight-quest.XXXXXX)
trap 'rm -f "$name"' EXIT
timeout 7 uiautomator dump "$name" >/dev/null
sed 's/<node /\\n/g' "$name" | grep 'package="com.oculus.guardian"' | grep -E 'text="[^"]+"'`;

/** Use the current label bounds, never a fixed screen coordinate. */
export function continueButton(labels: string) {
  const nodes = labels.split(/\r?\n/).filter(line => line.includes('package="com.oculus.guardian"'));
  if (!nodes.some(line => line.includes('text="Finding position in room"'))) return;
  const matches = nodes.filter(line => line.includes('text="Continue without tracking"') && line.includes('enabled="true"'));
  if (matches.length !== 1) return;
  const box = matches[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!box) return;
  const [left, top, right, bottom] = box.slice(1).map(Number);
  if (left >= right || top >= bottom) return;
  return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)];
}

/** Only the English tracking-loss choice on the primary user's focused Quest dialog. */
export async function continueWithoutTracking(shell: Shell, check: () => void) {
  const window = await shell(focus);
  const id = window.match(guardian)?.[1];
  if (!id || !/mTopFocusedDisplayId=0$/m.test(window)) throw new Error('Guardian does not have focus. No input sent.');
  const point = continueButton(await shell(layout));
  if (!point) throw new Error('Unable to identify Continue without tracking. No input sent.');
  check();
  // Re-check the window identity on the device immediately before the single tap.
  await shell(`dumpsys vrpowermanager | grep '^Virtual proximity state: CLOSE$' >/dev/null || exit 1
windows=$(${focus})
echo "$windows" | grep -q 'mTopFocusedDisplayId=0$' &&
echo "$windows" | grep -Fq 'mCurrentFocus=Window{${id} u0 com.oculus.guardian/' &&
input -d 0 tap ${point.join(' ')}`).catch(() => { throw new Error('Proximity or Guardian focus changed, or input failed. Stopping.'); });
}
