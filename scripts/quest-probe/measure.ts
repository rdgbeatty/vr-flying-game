/** Timestamps on both streams come from the headset's wall clock. */
export interface Heartbeat {
  time: number;
  build: string;
  iterations: number;
  frames: number;
  draws: number;
  visible: boolean;
  native: boolean;
  hz: number | null;
  width: number;
  height: number;
  error?: string;
}

export interface Metrics {
  time: number;
  fps?: number;
  refresh?: number;
  appMs?: number;
  stale?: number;
  timewarpMs?: number;
  gpuMHz?: number;
  power?: number;
}

/** Accept only the runtime stats line. In particular CPU&GPU and GPU% aren't App GPU time. */
export function parseMetrics(line: string): Metrics | undefined {
  const stamp = /^\s*(\d{10}\.\d+)\s/.exec(line);
  const fps = /\bVrApi\s*:\s*.*?\bFPS=(\d+)\/(\d+)/.exec(line);
  if (!stamp || !fps) return;
  const read = (pattern: RegExp) => {
    const match = pattern.exec(line);
    if (match) return Number(match[1]);
  };
  return {
    time: Math.round(Number(stamp[1]) * 1000), fps: Number(fps[1]), refresh: Number(fps[2]),
    appMs: read(/\bApp=(\d+(?:\.\d+)?)ms\b/), stale: read(/\bStale=(\d+)\b/),
    timewarpMs: read(/\bTW=(\d+(?:\.\d+)?)ms\b/), gpuMHz: read(/\d+\/(\d+)MHz\b/),
    power: read(/\bPLS=(\d+)\b/),
  };
}

export function checkBeat(b: Heartbeat, build: string, iterations: number, native: boolean, previous?: Heartbeat) {
  if (b.error) throw new Error('Page failed: ' + b.error);
  if (b.build !== build || b.iterations !== iterations || b.native !== native) throw new Error('Unexpected build or runtime');
  if (!b.visible || !(b.frames > 0 && b.draws >= b.frames && b.width > 0 && b.height > 0)) {
    throw new Error('Lost visibility, rendered frames or eye buffer');
  }
  if (previous && (!(b.time > previous.time) || b.time - previous.time > 3000)) throw new Error('Gap in headset heartbeats');
  if (previous && (previous.hz !== b.hz || previous.width !== b.width || previous.height !== b.height)) {
    throw new Error('Refresh or buffer size changed during sampling');
  }
}

function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const i = values.length >> 1;
  return (values[i] + values[values.length - 1 - i]) / 2;
}

export function summarize(beats: Heartbeat[], metrics: Metrics[]) {
  const first = beats[0], last = beats.at(-1)!;
  // Each runtime log covers roughly the preceding second. Omit the boundary.
  const stats = metrics.filter(m => first.time + 1000 <= m.time && m.time <= last.time);
  const positive = stats.flatMap(m => m.appMs && m.appMs > 0 ? [m.appMs] : []);
  const clocks = stats.flatMap(m => m.gpuMHz ? [m.gpuMHz] : []);
  const durationMs = last.time - first.time;
  const frames = beats.slice(1).reduce((sum, b) => sum + b.frames, 0);
  return {
    durationMs, frames, callbackFps: +(frames * 1000 / durationMs).toFixed(1),
    hz: first.hz, width: first.width, height: first.height, runtimeLines: stats.length,
    gpuSamples: positive.length, medianAppMs: median(positive), medianGpuMHz: median(clocks),
    powerLimited: stats.some(m => m.power && m.power > 0),
  };
}

export function calibration(runs: ReturnType<typeof summarize>[]) {
  if (runs.length !== 3) return 'incomplete';
  if (runs.some(r => r.gpuSamples < 5 || r.gpuSamples < r.durationMs / 2000)) return 'insufficient GPU samples';
  if (runs.some(r => r.hz !== runs[0].hz || r.width !== runs[0].width || r.height !== runs[0].height ||
      !r.hz || r.powerLimited || !r.medianGpuMHz || r.medianGpuMHz !== runs[0].medianGpuMHz)) {
    return 'inconclusive under changing or unknown device conditions';
  }
  const [a, b, c] = runs.map(r => r.medianAppMs!);
  const tolerance = Math.max(0.25, (a + c) * 0.075);
  return Math.abs(a - c) <= tolerance && b > Math.max(a, c) + tolerance ?
    'App GPU time responded to the shader and returned near baseline' : 'no clear reversible GPU response';
}

export interface FlightBeat extends Heartbeat {
  index: number;
  seconds: number;
  mode: string;
  calls: number;
  triangles: number;
  uploads: number;
  redraws: number;
  horizonUploads?: number;
  foveation?: number;
  drawMs: number;
}

/** Discard the transition and first three seconds, including any material compilation.
 * The last heartbeat at the start of the next phase is never part of this window. */
export function flightWindows(beats: FlightBeat[], metrics: Metrics[], order: string[]) {
  return order.map((mode, index) => {
    const window = beats.filter(b => b.index === index && b.seconds >= 3);
    const first = window[0], last = window.at(-1)!;
    if (window.length !== 12 || window.some((b, i) => b.mode !== mode || b.seconds !== i + 3)) {
      throw new Error('Incomplete flight window ' + index + ' ' + mode);
    }
    const stats = summarize(window, metrics);
    const stale = metrics.filter(m => m.time >= first.time + 1000 && m.time <= last.time).map(m => m.stale);
    const matched = summarize(window, metrics.filter(m => m.gpuMHz === stats.medianGpuMHz));
    const perSecond = (n: number) => +(n * 1000 / stats.durationMs).toFixed(2);
    const uploads = perSecond(last.uploads - first.uploads);
    return {
      stale: stale.length && stale.every(n => n !== undefined) ? stale.reduce<number>((sum, n) => sum + n!, 0) : null,
      index, mode, ...stats, matchedMs: matched.medianAppMs, matchedSamples: matched.gpuSamples,
      calls: median(window.map(b => b.calls)), triangles: median(window.map(b => b.triangles)),
      foveation: window.every(b => b.foveation === (mode.endsWith('foveated') ? 1 : 0)) ? first.foveation : null,
      uploads, redraws: perSecond(last.redraws - first.redraws),
      drawMs: last.redraws > first.redraws ? median(window.map(b => b.drawMs)) : null,
      horizon: last.horizonUploads === undefined ? null : perSecond(last.horizonUploads - first.horizonUploads!),
    };
  });
}
