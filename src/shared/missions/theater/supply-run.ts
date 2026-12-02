import { SIM_HZ } from '../../flight.ts';
import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import { gorgeLandingBench } from '../../terrain/hollow-coast.ts';
import type { TheaterData, Unit, Waypoint } from './types.ts';

const terrain = maps['hollow-coast'].terrain;
const ground = (x: number, z: number): Vec3 => [x, terrain.heightAt(x, z), z];
const padSeven: Waypoint = { label: 'Pad Seven', position: ground(-750, 950) };
const sites = {
  gorge: { label: 'Gorge bench', position: ground(gorgeLandingBench.x, gorgeLandingBench.z) },
  millbridge: { label: 'East Millbridge field', position: ground(400, 1310) },
  watch: { label: 'Watch Hill', position: ground(-2350, -850) },
};
export const supplyStops = ['gorge', 'millbridge', 'watch'] as const;
export const deliveryTicks = 5 * SIM_HZ;
export const supplyDeadline = 18 * 60 * SIM_HZ;

const units: Unit[] = [[465, -1410], [810, 1500], [-2650, -1250]].map(([x, z], index) => ({
  id: 'outpost-aa-' + (index + 1), group: supplyStops[index], kind: 'armored', position: ground(x, z),
  health: 28, points: 65, behavior: { kind: 'aa' },
}));

export const supplyRunTheater: TheaterData = {
  units, sites, routes: {}, airfields: { padSeven, watch: sites.watch },
  groups: Object.fromEntries(supplyStops.map(id => [id, { site: id }])),
  zones: Object.fromEntries(supplyStops.map(id => [id, { center: sites[id].position, radius: 32 }])),
  stages: Object.fromEntries(supplyStops.map(id => [id, {
    text: `Deliver to ${sites[id].label} · hold landing for 5 s`, waypoints: [sites[id]],
  }])),
  objectives: { gorge: 'primary', millbridge: 'primary', watch: 'primary' },
};
