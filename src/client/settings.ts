import type { ShadowEdge } from '../look/own-shadow.ts';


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
  volume: number;
  ambience: number;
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
  /** Lower the resolution at the edges of the headset view. */
  fixedFoveation: boolean;
  /** How the sun's shadow is drawn inside the player's own cockpit (ADR 87). */
  cockpitShadows: ShadowEdge;
  /** In VR, a powered-turret gunner's seat turns with the turret. Off keeps the seat fixed to the airframe. */
  rideTurret: boolean;
  /** In VR, a powered-turret gunner's view rolls against the aircraft's bank to keep the horizon level. */
  levelHorizon: boolean;
  glideView: 'ride' | 'monitor';
  /** Powered-turret yoke offset in metres: 0 standard, positive near, negative far. */
  yokeReach: number;
  /** In Direct, a fixed-wing pilot's centered stick holds the flight path, as Assist does (ADR 75). */
  flyByWire: boolean;
}

export const defaultCockpitSettings: CockpitSettings = {
  volume: 1, ambience: 0.65,
  mirror: false, sensitivity: 1, seatHeight: 0, largeHud: false, vrResolution: 0.82, vrRefresh: 72,
  fixedFoveation: false, cockpitShadows: 'soft', rideTurret: true, levelHorizon: true, yokeReach: 0, glideView: 'ride', flyByWire: false,
};

export const sliders = {
  sensitivity: { label: 'Control sensitivity', min: 0.55, max: 1.45, step: 0.05, menuStep: 0.15 },
  seatHeight: { label: 'Seat height', min: -0.2, max: 0.2, step: 0.01, menuStep: 0.05 },
} as const;

export const vrResolutions = [
  { value: 0.72, label: 'Performance' }, { value: 0.82, label: 'Balanced' }, { value: 1, label: 'Full resolution' },
] as const;

export const vrRefreshRates = [
  { value: 72, label: '72 Hz' }, { value: 90, label: '90 Hz' }, { value: 0, label: 'Headset default' },
] as const;

export const shadowChoices = [
  { value: 'soft', label: 'Soft', detail: 'Smooth shadow edges' }, { value: 'hard', label: 'Hard', detail: 'Crisp edges · faster' },
  { value: 'off', label: 'Off', detail: 'No moving shadow · fastest' },
] as const satisfies readonly { value: ShadowEdge; label: string; detail: string }[];

export const isShadowEdge = (value: unknown): value is ShadowEdge => shadowChoices.some((choice) => choice.value === value);

/** The VR menu raises a slider by one menu step and wraps to its minimum. */
export function stepSlider(key: keyof typeof sliders, value: number) {
  const { min, max, menuStep } = sliders[key];
  const next = Math.round((value + menuStep) * 100) / 100;
  return next > max ? min : next;
}

/**
 * Where a comfort row applies: every seat, pilots, fixed-wing pilots, powered-turret gunners, or only the next VR
 * entry (lobby only).
 */
export type ComfortScope = 'any' | 'pilot' | 'wing' | 'turret' | 'glide' | 'entry';

interface Choice<T> { readonly value: T; readonly label: string }

/**
 * One comfort setting as every menu shows it: the VR lobby settings page, the crew screen's Comfort page and the
 * desktop Controls and comfort panel all list these rows, so a new setting needs only a field and a row here.
 */
export type ComfortRow = {
  [K in keyof CockpitSettings]: {
    readonly key: K;
    /** Stable id for the menu tile and the desktop control. */
    readonly id: string;
    /** Short name for a VR tile. */
    readonly label: string;
    /** Label for the desktop control. */
    readonly desktop: string;
    readonly scope: ComfortScope;
    /** A toggle or a list of choices, stepped in order. Without choices the row is a slider from `sliders`. */
    readonly choices?: readonly Choice<CockpitSettings[K]>[];
  }
}[keyof CockpitSettings];

const toggle = (on: string, off: string) => [{ value: true, label: on }, { value: false, label: off }] as const;

export const soundRows = [
  { key: 'volume', id: 'volume', label: 'Game volume', desktop: 'Game volume', scope: 'any',
    choices: [100, 75, 50, 25, 0].map(percent => ({ value: percent / 100, label: percent ? `${percent}%` : 'Muted' })) },
  { key: 'ambience', id: 'ambience', label: 'Engine & wind', desktop: 'Engine & wind', scope: 'any',
    choices: [{ value: 0.65, label: 'Balanced' }, { value: 0.3, label: 'Quiet' }, { value: 0, label: 'Off' },
      { value: 1, label: 'Full' }] },
] as const satisfies readonly ComfortRow[];

/** The browser's saved key for a setting. */
export const savedKey = (key: keyof CockpitSettings) => `flight-${key}`;

/**
 * A muted game stays muted on the next visit, including during the first menu press. `cockpitShadows` is what suits this
 * headset, for a player who has not chosen.
 */
export function savedCockpitSettings(storage: Pick<Storage, 'getItem'>, cockpitShadows: ShadowEdge = 'soft'): CockpitSettings {
  const settings = { ...defaultCockpitSettings, cockpitShadows };
  const shadows = storage.getItem(savedKey('cockpitShadows'));
  if (isShadowEdge(shadows)) settings.cockpitShadows = shadows;
  for (const row of soundRows) {
    const saved = storage.getItem(savedKey(row.key));
    if (saved !== null && row.choices.some(choice => String(choice.value) === saved)) settings[row.key] = Number(saved);
  }
  return settings;
}

export const comfortRows: readonly ComfortRow[] = [
  ...soundRows,
  { key: 'mirror', id: 'mirror', label: 'Stick on left', desktop: 'Stick on left', scope: 'any', choices: toggle('On', 'Off') },
  { key: 'sensitivity', id: 'sensitivity', label: sliders.sensitivity.label, desktop: sliders.sensitivity.label, scope: 'any' },
  { key: 'seatHeight', id: 'seatHeight', label: sliders.seatHeight.label, desktop: sliders.seatHeight.label, scope: 'any' },
  { key: 'largeHud', id: 'large-hud', label: 'Larger readouts', desktop: 'Larger instrument readouts', scope: 'pilot',
    choices: toggle('On', 'Off') },
  { key: 'flyByWire', id: 'fly-by-wire', label: 'Direct fly-by-wire', desktop: 'Fly-by-wire pitch in Direct',
    scope: 'wing', choices: toggle('On · holds the climb angle', 'Off · trimmed airplane') },
  { key: 'rideTurret', id: 'ride-turret', label: 'Gunner seat turns', desktop: 'VR gunner seat turns with the turret',
    scope: 'turret', choices: toggle('On · rides the turret', 'Off · fixed to the airframe') },
  { key: 'levelHorizon', id: 'level-horizon', label: 'Gunner level horizon', desktop: 'VR gunner view keeps the horizon level',
    scope: 'turret', choices: toggle('On · cancels the bank', 'Off · rolls with the aircraft') },
  { key: 'yokeReach', id: 'yoke-reach', label: 'Yoke reach', desktop: 'VR turret yoke reach', scope: 'turret',
    choices: [{ value: 0, label: 'Standard' }, { value: 0.065, label: 'Near' }, { value: -0.065, label: 'Far' }] },
  { key: 'glideView', id: 'glide-view', label: 'Glide bomb view', desktop: 'VR Glide bomb view', scope: 'glide',
    choices: [{ value: 'ride', label: 'Ride the bomb' }, { value: 'monitor', label: 'Cockpit monitor' }] },
  { key: 'vrResolution', id: 'resolution', label: 'Resolution', desktop: 'VR resolution, applied on entry', scope: 'entry',
    choices: vrResolutions },
  { key: 'vrRefresh', id: 'refresh', label: 'Refresh rate', desktop: 'VR refresh rate, when supported', scope: 'entry',
    choices: vrRefreshRates },
];

/** The current value of a row as a menu shows it. */
export function comfortDetail(row: ComfortRow, settings: Readonly<CockpitSettings>) {
  const value = settings[row.key];
  if (!row.choices) return (value as number).toFixed(2);
  const choice = (row.choices as readonly Choice<unknown>[]).find((entry) => entry.value === value) ?? row.choices[0];
  return row.scope === 'entry' ? `${choice.label} · next entry` : choice.label;
}

/** The change a menu tile makes: the next choice, or a slider raised by one step and wrapped. */
export function comfortStep(row: ComfortRow, settings: Readonly<CockpitSettings>): Partial<CockpitSettings> {
  const value = settings[row.key];
  if (!row.choices) return { [row.key]: stepSlider(row.key as keyof typeof sliders, value as number) };
  const choices = row.choices as readonly Choice<unknown>[];
  const current = choices.find((entry) => entry.value === value) ?? choices[0];
  return { [row.key]: nextOf(choices, current).value };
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

/** Lobby choices kept in the browser between rooms. */
export interface LobbyOptions {
  /** Show new games under Join game. */
  listed: boolean;
}

export const defaultLobbyOptions: LobbyOptions = { listed: true };
