import { aircraftDefinitions, type AircraftDefinition, type Archetype } from './aircraft.ts';
import { items, type Item } from './progression.ts';
import { firesRockets, type PilotMounts } from './weapons.ts';

// The pilot's upgrades ([ADR 64](../../docs/adr/64-progression-and-economy.md)). Each is bought for one aircraft, and
// fits that aircraft whenever its owner flies it. `fittedAircraft` gives the definition the upgrades change, which the
// server flies and the client draws gauges and cues from.

/** Each pilot upgrade's bit in an aircraft's `fit`. */
export const upgradeBits = { armor: 1, drum: 2, rack: 4, heavy: 8, explosive: 16, engines: 32 } as const;
export type Upgrade = keyof typeof upgradeBits;

/** How much each upgrade changes. */
export const upgradeEffects = {
  /** Armor plate: health. */
  armor: 1.25,
  /** Ammo drum: gun rounds. */
  drum: 1.5,
  /** Bomb rack: extra bombs. */
  rack: 2,
  /** Heavy bombs: blast radius in metres, from the standard bomb's 29. */
  heavy: 40,
  /** Explosive rounds: each round's burst radius in metres. */
  explosive: 4,
  /** Engines: thrust. */
  engines: 1.2,
} as const;

/** The upgrades these items fit to an aircraft, as the sum of their bits. */
export function aircraftFit(archetype: Archetype, owned: readonly Item[]) {
  let fit = 0;
  for (const id of owned) {
    const item = items[id];
    if ('fits' in item && item.aircraft === archetype) fit |= upgradeBits[item.fits];
  }
  return fit;
}

/** The item a pilot needs before this aircraft's release trigger does anything: Bombs, or Rockets for the Kestrel. */
export const payloadItem = (mounts: PilotMounts | undefined): Item => firesRockets(mounts) ? 'rockets' : 'bombs';

const fitted = new Map<Archetype, Map<number, AircraftDefinition>>();

/** An aircraft with the upgrades in `fit`. The same fit always returns the same object, so it is safe per frame. */
export function fittedAircraft(archetype: Archetype, fit = 0): AircraftDefinition {
  if (!fit) return aircraftDefinitions[archetype];
  let fits = fitted.get(archetype);
  if (!fits) fitted.set(archetype, fits = new Map());
  let definition = fits.get(fit);
  if (!definition) fits.set(fit, definition = build(aircraftDefinitions[archetype], fit));
  return definition;
}

function build(base: AircraftDefinition, fit: number): AircraftDefinition {
  const has = (upgrade: Upgrade) => Boolean(fit & upgradeBits[upgrade]);
  const definition = { ...base };
  if (has('armor')) definition.health = Math.round(base.health * upgradeEffects.armor);
  if (base.weaponMounts) {
    const { gun, bomb } = base.weaponMounts;
    definition.weaponMounts = {
      gun: { ...gun, ...(has('drum') ? { ammo: Math.round(gun.ammo * upgradeEffects.drum) } : {}),
        ...(has('explosive') ? { radius: upgradeEffects.explosive } : {}) },
      bomb: { ...bomb, ...(has('rack') ? { ammo: bomb.ammo + upgradeEffects.rack } : {}),
        ...(has('heavy') ? { radius: upgradeEffects.heavy } : {}) },
    };
  }
  if (has('engines') && definition.model === 'fixed-wing') {
    const { aerodynamics } = definition;
    definition.aerodynamics = { ...aerodynamics, maxThrust: aerodynamics.maxThrust * upgradeEffects.engines };
  }
  return definition;
}
