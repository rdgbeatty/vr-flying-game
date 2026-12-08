import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import type { TheaterData, Unit, Waypoint } from './types.ts';

const terrain = maps['hollow-coast'].terrain;
const gull: Waypoint = { label: 'Gull Field', position: [-4200, terrain.heightAt(-4200, 3000), 3000] };
export const interceptWaves = ['wave-1', 'wave-2', 'wave-3', 'wave-4'] as const;
export const bomberDamage = 25;
const sites: TheaterData['sites'] = {};
const routes: TheaterData['routes'] = {};
const units: Unit[] = [];

for (const [wave, group] of interceptWaves.entries()) {
  const x = [-5100, -3600, -2450, -4200][wave];
  const ingress: Vec3 = [x, 600, -4800];
  sites[group] = { label: 'Bomber wave ' + (wave + 1), position: [x, 1150, -1800] };
  for (let index = 0; index < 3; index++) {
    const bomber = group + '-bomber-' + (index + 1);
    const offset = (index - 1) * 100;
    const route: Vec3[] = [[ingress[0] + offset, ingress[1], ingress[2]],
      [x + offset, 1150, -2000], [x + offset, 1150, 500], [gull.position[0] + offset, 100, gull.position[2]]];
    routes[bomber] = route;
    units.push({ id: bomber, group: bomber, kind: 'air', model: 'bomber', position: route[0], health: 32, points: 100,
      behavior: { kind: 'route', route: bomber, speed: 59, offset: -index * 65 } });
  }
  for (let index = 0; index < 3; index++) {
    const drone = group + '-drone-' + (index + 1);
    const base = routes[group + '-bomber-' + (index + 1)];
    const route = base.map(([x, y, z]): Vec3 => [x + 48, y + 20, z - 55]);
    routes[drone] = route;
    units.push({ id: drone, group, kind: 'air', position: route[0], health: 45, points: 55, droneFire: true,
      behavior: { kind: 'route', route: drone, speed: 59, offset: -index * 65 } });
  }
}

export const bomberGroups = (wave: typeof interceptWaves[number]) =>
  [wave + '-bomber-1', wave + '-bomber-2', wave + '-bomber-3'];

export const interceptTheater: TheaterData = {
  units, routes, sites, zones: {}, airfields: { gull },
  groups: Object.fromEntries(units.map(({ group }) => [group, { site: group.slice(0, 6) }])),
  siteObjectives: Object.fromEntries(interceptWaves.map(wave => [wave, {
    groups: bomberGroups(wave), noun: 'bombers', achieved: wave,
  }])),
  assets: { gull: { ...gull, health: 100 } },
  stages: Object.fromEntries(interceptWaves.flatMap((wave, index) => [
    [wave, { text: `Intercept bomber wave ${index + 1}/${interceptWaves.length}`, waypoints: [sites[wave], gull], trackSites: { [wave]: sites[wave] } }],
    [wave + '-clear', { text: index === interceptWaves.length - 1 ? 'Gull Field secured' : 'Watch for the next wave', waypoints: [gull] }],
  ])),
  objectives: Object.fromEntries(interceptWaves.map(id => [id, 'primary'])),
};
