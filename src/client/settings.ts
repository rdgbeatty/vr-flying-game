import { layouts, type Layout } from '../shared/aircraft.ts';
import { defenseIntensities, type DefenseIntensity } from '../shared/defense.ts';
import { activities, supportsActivity, type Activity } from '../shared/strike.ts';

type Listener<T> = (changed: ReadonlySet<keyof T>) => void;

/** A small observable record. The desktop page and the VR menu both read and write through it. */
export class Store<T extends object> {
  private current: T;
  private readonly listeners = new Set<Listener<T>>();

  constructor(initial: T) {
    this.current = { ...initial };
  }

  get value(): Readonly<T> { return this.current; }

  update(patch: Partial<T>) {
    const changed = new Set<keyof T>();
    for (const key of Object.keys(patch) as (keyof T)[]) {
      if (patch[key] !== undefined && patch[key] !== this.current[key]) changed.add(key);
    }
    if (!changed.size) return;
    this.current = { ...this.current, ...patch };
    for (const listener of this.listeners) listener(changed);
  }

  subscribe(listener: Listener<T>) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}

export interface CockpitSettings {
  /** Stick on the left hand and throttle on the right. */
  mirror: boolean;
  sensitivity: number;
  /** Seat height offset in metres. */
  seatHeight: number;
  largeHud: boolean;
  /** Framebuffer scale applied on the next VR entry. */
  vrResolution: number;
  /** Requested refresh rate in Hz, or 0 for the headset default. */
  vrRefresh: number;
}

export const defaultCockpitSettings: CockpitSettings = {
  mirror: false, sensitivity: 1, seatHeight: 0, largeHud: false, vrResolution: 0.82, vrRefresh: 72,
};

export const sliders = {
  sensitivity: { label: 'Control sensitivity', min: 0.55, max: 1.45, menuStep: 0.15 },
  seatHeight: { label: 'Seat height', min: -0.2, max: 0.2, menuStep: 0.05 },
} as const;

export const vrResolutions = [
  { value: 0.72, label: 'Performance' }, { value: 0.82, label: 'Balanced' }, { value: 1, label: 'Full resolution' },
] as const;

export const vrRefreshRates = [
  { value: 72, label: '72 Hz' }, { value: 90, label: '90 Hz' }, { value: 0, label: 'Headset default' },
] as const;

/** The VR menu raises a slider by one menu step and wraps to its minimum. */
export function stepSlider(key: keyof typeof sliders, value: number) {
  const { min, max, menuStep } = sliders[key];
  const next = Math.round((value + menuStep) * 100) / 100;
  return next > max ? min : next;
}

/** Returns the entry after `current`, wrapping, and skipping entries `allowed` rejects. */
export function nextOf<T>(list: readonly T[], current: T, allowed: (entry: T) => boolean = () => true): T {
  const start = list.indexOf(current);
  for (let step = 1; step <= list.length; step++) {
    const entry = list[(start + step) % list.length];
    if (allowed(entry)) return entry;
  }
  return current;
}

/** Sandbox room choices and the listing choice shared by sandbox and arcade rooms. */
export interface LobbyOptions {
  layout: Layout;
  activity: Activity;
  intensity: DefenseIntensity;
  assistedCrew: boolean;
  /** Show the new game under Join game. */
  listed: boolean;
}

export const defaultLobbyOptions: LobbyOptions = {
  layout: 'separate', activity: 'flight', intensity: 'standard', assistedCrew: false, listed: true,
};

export const layoutOrder = Object.keys(layouts) as Layout[];
export const activityOrder = activities;
export const intensityOrder = defenseIntensities;

export const activityLabels: Record<Activity, string> = {
  flight: 'Flight practice', strike: 'Strike mission', range: 'Free play range', crew: 'Crew training',
  escort: 'Convoy escort', defense: 'Bombing sortie', endless: 'Endless defense', 'rotor-strike': 'Helicopter strike',
};

export const intensityLabels: Record<DefenseIntensity, string> = { relaxed: 'Relaxed', standard: 'Standard', hard: 'Hard' };

export const defaultActivity = (layout: Layout): Activity =>
  layout === 'fortress' ? 'escort' : layout === 'bomber' ? 'defense' : 'flight';

/** Choosing a layout keeps the activity when that layout supports it. */
export function withLayout(options: LobbyOptions, layout: Layout): Partial<LobbyOptions> {
  return { layout, activity: supportsActivity(layout, options.activity) ? options.activity : defaultActivity(layout) };
}

export const showsIntensity = ({ layout }: LobbyOptions) => layout === 'bomber';
export const offersAssistedCrew = ({ layout }: LobbyOptions) => layout !== 'separate';
