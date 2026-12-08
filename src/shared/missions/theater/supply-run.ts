import { SIM_HZ } from '../../flight.ts';
import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import { gorgeLandingBench } from '../../terrain/hollow-coast.ts';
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
export const supplyDeadline = 18 * 60 * SIM_HZ;

const units: Unit[] = [[465, -1410], [810, 1500], [-2650, -1250]].map(([x, z], index) => ({
  id: 'outpost-aa-' + (index + 1), group: guardedStops[index], kind: 'armored', position: ground(x, z),
  health: 28, points: 65, behavior: { kind: 'aa' },
}));

export const supplyRunTheater: TheaterData = {
  units, sites, routes: {}, airfields: { padSeven, watch: sites.watch, gull: sites.gull, ridge: sites.ridge },
  groups: Object.fromEntries(guardedStops.map(id => [id, { site: id }])),
  zones: Object.fromEntries(supplyStops.map(id => [id, { center: sites[id].position, radius: 32 }])),
  stages: Object.fromEntries(supplyStops.map(id => [id, {
    text: `Deliver to ${sites[id].label} · hold landing for 5 s`, waypoints: [sites[id]],
  }])),
  siteObjectives: {},
  objectives: Object.fromEntries(supplyStops.map(id => [id, 'primary'])),
};
