import { SIM_HZ } from '../../flight.ts';
import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import { gorgeLandingBench } from '../../terrain/hollow-coast.ts';
import { clear, heavyFlak, hiddenFlak, lightFlak, mobileFlak, road } from './places.ts';
import type { TheaterData, Unit, Waypoint } from './types.ts';

const terrain = maps['hollow-coast'].terrain;
const ground = (x: number, z: number): Vec3 => [x, terrain.heightAt(x, z), z];
const padSeven: Waypoint = { label: 'Pad Seven', position: ground(-750, 950) };
const helipad = (label: string): Waypoint => {
  const pad = maps['hollow-coast'].servicePoints.find(point => point.kind === 'helipad' && point.label === label);
  if (pad?.kind !== 'helipad') throw new Error('Unknown helipad ' + label);
  return { label, position: ground(pad.x, pad.z) };
};
const sites = {
  gorge: { label: 'Gorge bench', position: ground(gorgeLandingBench.x, gorgeLandingBench.z) },
  millbridge: { label: 'East Millbridge field', position: ground(400, 1310) },
  watch: { label: 'Watch Hill', position: ground(-2350, -850) },
  gull: helipad('Gull Field helipad'),
  ridge: helipad('Ridge Strip helipad'),
};
const guardedStops = ['gorge', 'millbridge', 'watch'] as const;
export const supplyStops = [...guardedStops, 'gull', 'ridge'] as const;
export const deliveryTicks = 5 * SIM_HZ;
/** Veteran (ADR 64) visits the same landing zones in another order. */
export const veteranSupplyStops = ['ridge', 'gorge', 'watch', 'gull', 'millbridge'] as const;
export const supplyDeadline = 18 * 60 * SIM_HZ;

const units: Unit[] = [[465, -1410], [810, 1500], [-2650, -1250]].map(([x, z], index) => ({
  id: 'outpost-aa-' + (index + 1), group: guardedStops[index], kind: 'armored', position: ground(x, z),
  health: 28, points: 65, behavior: { kind: 'aa' },
}));

/**
 * Veteran: heavy flak above the Gorge reaches the bench, so it has to go before the crew can land. One gun hides on the
 * way to Watch Hill, and Millbridge has a hidden gun and one that drives the Gully Track.
 */
const gunRoad = road('Gully Track', [915, 570], [410, 1130]);
const gun = (group: string, index: number, position: Vec3): Unit =>
  ({ id: `${group}-aa-${index}`, group, kind: 'armored', position, health: 48, points: 65, behavior: { kind: 'hold' } });
const veteranUnits: Unit[] = [
  { ...gun('gorge', 1, clear(700, -1250)), ...heavyFlak, points: 65 },
  { ...gun('gorge', 2, clear(-150, -1250)), ...lightFlak },
  { ...gun('watch', 1, clear(-2900, -1150)), ...hiddenFlak },
  { ...gun('millbridge', 1, clear(820, 1520)), ...hiddenFlak },
  { ...gun('millbridge', 2, gunRoad[0]), ...mobileFlak('gun-road', [0, 0.5, 1]), points: 65 },
];

const supply = (units: Unit[], routes: TheaterData['routes']): TheaterData => ({
  units, sites, routes, airfields: { padSeven, watch: sites.watch, gull: sites.gull, ridge: sites.ridge },
  groups: Object.fromEntries(guardedStops.map(id => [id, { site: id }])),
  zones: Object.fromEntries(supplyStops.map(id => [id, { center: sites[id].position, radius: 32 }])),
  stages: Object.fromEntries(supplyStops.map(id => [id, {
    text: `Deliver to ${sites[id].label} · hold landing for 5 s`, waypoints: [sites[id]],
  }])),
  siteObjectives: {},
  objectives: Object.fromEntries(supplyStops.map(id => [id, 'primary'])),
});

export const supplyRunTheater = supply(units, {});
export const veteranSupplyRun = supply(veteranUnits, { 'gun-road': gunRoad });
