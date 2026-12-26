import type { CockpitSettings } from '../settings.ts';

export const shots = [
  'click', 'switch', 'latch', 'touch', 'gun', 'cannon', 'launch', 'tap', 'damage', 'blast',
  'radio', 'chime', 'caution', 'stall', 'complete',
] as const;
export const loops = ['hangar', 'prop', 'rotor', 'air', 'runway', 'servo', 'track', 'steady'] as const;

export type Shot = typeof shots[number];
type Sample = Shot | typeof loops[number];
type LayerName = typeof loops[number] | 'wingman';
export interface Mix {
  loop(name: LayerName, volume: number, rate?: number, pan?: number): void;
  play(name: Shot, volume: number, rate?: number, pan?: number, delay?: number): void;
  duck(seconds: number): void;
}

// A loop can be set before the browser unlocks audio or while the WAV is still decoding.
// Keep a single source per layer, including through rapid changes of turret direction.
class Layer {
  private source?: AudioBufferSourceNode;
  private level?: GainNode;
  private stereo?: StereoPannerNode;
  private volume = 0;
  private rate = 1;
  private pan = 0;

  attach(context: AudioContext, buffer: AudioBuffer, bus: GainNode) {
    this.source = context.createBufferSource();
    this.source.buffer = buffer;
    this.source.loop = true;
    this.source.playbackRate.value = this.rate;
    this.level = context.createGain();
    this.level.gain.value = 0;
    this.source.connect(this.level);
    this.stereo = context.createStereoPanner();
    this.stereo.pan.value = this.pan;
    this.level.connect(this.stereo).connect(bus);
    this.source.start();
    this.level.gain.setTargetAtTime(this.volume, context.currentTime, 0.12);
  }

  set(volume: number, rate: number, pan: number, smoothing: number) {
    if (this.source && this.level && this.stereo) {
      const now = this.source.context.currentTime;
      if (volume !== this.volume) this.level.gain.setTargetAtTime(volume, now, smoothing);
      if (rate !== this.rate) this.source.playbackRate.setTargetAtTime(rate, now, smoothing);
      if (pan !== this.pan) this.stereo.pan.setTargetAtTime(pan, now, 0.04);
    }
    this.volume = volume;
    this.rate = rate;
    this.pan = pan;
  }
}

/** One mix per game. Transient sounds only start on events. No audio work blocks loading a room. */
export class AudioMixer implements Mix {
  private context?: AudioContext;
  private master?: GainNode;
  private ambience?: GainNode;
  private effects?: GainNode;
  private readonly layers = new Map<LayerName, Layer>();
  private readonly samples = new Map<Sample, AudioBuffer>();
  private readonly last = new Map<Shot, number>();
  private duckUntil = 0;
  private visible = true;
  private volume = 1;
  private background = 1;
  private firstPress = -Infinity;

  constructor(settings: Readonly<CockpitSettings>) {
    this.settings(settings);
    for (const key of loops) this.layers.set(key, new Layer());
    this.layers.set('wingman', new Layer());
    window.addEventListener('pointerdown', this.unlock, true);
    window.addEventListener('keydown', this.unlock, true);
    window.addEventListener('click', this.unlock, true);
  }

  dispose() {
    window.removeEventListener('pointerdown', this.unlock, true);
    window.removeEventListener('keydown', this.unlock, true);
    window.removeEventListener('click', this.unlock, true);
    void this.context?.close().catch(() => {});
  }

  private readonly unlock = () => {
    if (typeof AudioContext === 'undefined') return;
    if (!this.context) {
      let context: AudioContext;
      try { context = new AudioContext(); } catch { return; }
      this.context = context;
      this.master = context.createGain();
      this.master.gain.value = this.visible ? this.volume : 0;
      this.effects = context.createGain();
      this.ambience = context.createGain();
      this.ambience.gain.value = this.background;
      this.ambience.connect(this.effects).connect(this.master);
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 4;
      limiter.ratio.value = 16;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.16;
      this.master.connect(limiter).connect(context.destination);
      for (const name of shots) void this.load(context, name);
      for (const name of loops) void this.load(context, name, this.layers.get(name));
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
  };

  private async load(context: AudioContext, name: Sample, layer?: Layer) {
    try {
      const response = await fetch(new URL(`./${name}.wav`, import.meta.url));
      if (!response.ok) throw new Error(response.statusText);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (context.state === 'closed') return;
      this.samples.set(name, buffer);
      const bus = name === 'track' || name === 'steady' || name === 'servo' ? this.master! : this.ambience!;
      layer?.attach(context, buffer, bus);
      if (name === 'prop') this.layers.get('wingman')!.attach(context, buffer, bus);
      // The first press usually unlocks audio. Give that one click a short loading grace period.
      if (name === 'click' && performance.now() - this.firstPress < 160) this.play('click', 0.23);
    } catch (error) {
      console.warn(`Sound unavailable: ${name}`, error);
    }
  }

  settings({ volume, ambience }: Readonly<CockpitSettings>) {
    this.volume = volume;
    this.background = ambience;
    if (!this.context) return;
    this.master!.gain.setTargetAtTime(this.visible ? volume : 0, this.context.currentTime, 0.015);
    this.ambience!.gain.setTargetAtTime(ambience, this.context.currentTime, 0.06);
  }

  setVisible(visible: boolean) {
    if (visible === this.visible) return;
    this.visible = visible;
    if (this.context) this.master!.gain.setTargetAtTime(visible ? this.volume : 0, this.context.currentTime, 0.025);
  }

  loop(name: LayerName, volume: number, rate = 1, pan = 0) {
    const fast = name === 'servo' || name === 'track' || name === 'steady';
    this.layers.get(name)!.set(volume, rate, pan, fast ? 0.026 : 0.12);
  }

  /** Warnings and confirmations stay clear of the engine and the weapons, even under sustained fire. */
  duck(seconds: number) {
    const context = this.context;
    if (!this.visible || !context || !this.effects) return;
    const now = context.currentTime;
    if (now + seconds <= this.duckUntil) return;
    this.duckUntil = now + seconds;
    const level = this.effects.gain;
    level.cancelScheduledValues(now);
    level.setTargetAtTime(0.36, now, 0.015);
    level.setTargetAtTime(1, this.duckUntil, 0.21);
  }

  play(name: Shot, volume: number, rate = 1, pan = 0, delay = 0) {
    const context = this.context;
    const buffer = this.samples.get(name);
    if (name === 'click' && !buffer) this.firstPress = performance.now();
    if (!this.visible || !this.volume || !buffer || context?.state !== 'running' || volume < 0.005) return;
    const now = context.currentTime;
    // Coalesce bunched packets, paired rocket motors and blast chains. A deliberate delayed second pulse is separate.
    const gap = name === 'blast' ? 0.16 : name === 'caution' ? 0.45 : 0.055;
    if (!delay && now - (this.last.get(name) ?? -1) < gap) return;
    if (!delay) this.last.set(name, now);
    const sound = context.createBufferSource();
    sound.buffer = buffer;
    sound.playbackRate.value = rate;
    const level = context.createGain();
    level.gain.value = volume;
    const stereo = context.createStereoPanner();
    stereo.pan.value = pan;
    const bus = name === 'gun' || name === 'cannon' || name === 'blast' || name === 'launch' ? this.effects! : this.master!;
    sound.connect(level).connect(stereo).connect(bus);
    sound.onended = () => { sound.disconnect(); level.disconnect(); stereo.disconnect(); };
    sound.start(now + delay);
  }
}
