import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import { clear, heavyFlak, hiddenFlak, mobileFlak, road } from './places.ts';
import type { TheaterData, Unit, Waypoint } from './types.ts';

const terrain = maps['hollow-coast'].terrain;
const gull: Waypoint = { label: 'Gull Field', position: [-4200, terrain.heightAt(-4200, 3000), 3000] };
export const interceptWaves = ['wave-1', 'wave-2', 'wave-3', 'wave-4'] as const;
export const bomberDamage = 25;
/** Where a crew waits for the next wave after going back to a checkpoint: over the field, facing the raid. */
export const raidWatch: Waypoint = { label: gull.label, position: [gull.position[0], 600, gull.position[2]] };
export const raidNorth: Waypoint = { label: 'Bombers', position: [gull.position[0], 1150, -1800] };

interface Raid {
  /** Where each wave crosses the range, west to east. */
  crossings: readonly number[];
  bombers: number;
  drones: number;
  bomberHealth: number;
  speed: number;
}

function raid({ crossings, bombers, drones, bomberHealth, speed }: Raid) {
  const sites: TheaterData['sites'] = {};
  const routes: TheaterData['routes'] = {};
  const units: Unit[] = [];
  for (const [wave, group] of interceptWaves.entries()) {
    const x = crossings[wave];
    const ingress: Vec3 = [x, 600, -4800];
    sites[group] = { label: 'Bomber wave ' + (wave + 1), position: [x, 1150, -1800] };
    for (let index = 0; index < bombers; index++) {
      const bomber = group + '-bomber-' + (index + 1);
      const offset = (index - (bombers - 1) / 2) * 100;
      const route: Vec3[] = [[ingress[0] + offset, ingress[1], ingress[2]],
        [x + offset, 1150, -2000], [x + offset, 1150, 500], [gull.position[0] + offset, 100, gull.position[2]]];
      routes[bomber] = route;
      units.push({ id: bomber, group: bomber, kind: 'air', model: 'bomber', position: route[0], health: bomberHealth, points: 100,
        behavior: { kind: 'route', route: bomber, speed, offset: -index * 65 } });
    }
    for (let index = 0; index < drones; index++) {
      const drone = group + '-drone-' + (index + 1);
      const base = routes[group + '-bomber-' + (index + 1)];
      const route = base.map(([x, y, z]): Vec3 => [x + 48, y + 20, z - 55]);
      routes[drone] = route;
      units.push({ id: drone, group, kind: 'air', position: route[0], health: 45, points: 55, droneFire: true,
        behavior: { kind: 'route', route: drone, speed, offset: -index * 65 } });
    }
  }
  return { sites, routes, units };
}

export const bomberGroups = (data: TheaterData, wave: typeof interceptWaves[number]) =>
  Object.keys(data.groups).filter(group => group.startsWith(wave + '-bomber-'));

function intercept({ sites, routes, units }: ReturnType<typeof raid>, guns: TheaterData['sites'] = {}): TheaterData {
  const data: TheaterData = {
    units, routes, sites: { ...sites, ...guns }, zones: {}, airfields: { gull },
    groups: Object.fromEntries(units.map(({ group }) => [group, { site: group.startsWith('wave') ? group.slice(0, 6) : group }])),
    assets: { gull: { ...gull, health: 100 } },
    stages: Object.fromEntries(interceptWaves.flatMap((wave, index) => [
      [wave, { text: `Intercept bomber wave ${index + 1}/${interceptWaves.length}`, waypoints: [sites[wave], gull], trackSites: { [wave]: sites[wave] } }],
      [wave + '-clear', { text: index === interceptWaves.length - 1 ? 'Gull Field secured' : 'Watch for the next wave', waypoints: [gull] }],
    ])),
    objectives: Object.fromEntries(interceptWaves.map(id => [id, 'primary'])),
    defeat: 'Gull Field Lost',
  };
  data.siteObjectives = Object.fromEntries(interceptWaves.map(wave => [wave, {
    groups: bomberGroups(data, wave), noun: 'bombers', achieved: wave,
  }]));
  return data;
}

export const interceptTheater = intercept(raid({ crossings: [-5100, -3600, -2450, -4200], bombers: 3, drones: 3, bomberHealth: 32, speed: 59 }));

/**
 * Veteran (ADR 64): four tougher bombers to a wave, so one wave let through loses Gull Field. Guns on the Pass Road side
 * of the range make the crew choose where to meet them: heavy flak beside Kite Pass, one hidden near its south mouth and
 * one driving the road.
 */
const veteranRaid = raid({ crossings: [-2450, -5100, -4200, -3300], bombers: 4, drones: 3, bomberHealth: 48, speed: 61 });
const gunRoad = road('Pass Road', [-3524, 564], [-3500, -1250]);
veteranRaid.routes['gun-road'] = gunRoad;
veteranRaid.units.push(
  { id: 'guns-1', group: 'guns', kind: 'armored', position: clear(-3950, -900), ...heavyFlak },
  { id: 'guns-2', group: 'guns', kind: 'armored', position: gunRoad[0], health: 48, ...mobileFlak('gun-road', [0, 0.4, 0.8]) },
  { id: 'guns-3', group: 'guns', kind: 'armored', position: clear(-4700, 300), health: 48, points: 15, ...hiddenFlak },
);
export const veteranIntercept = intercept(veteranRaid, { guns: { label: 'Kite Pass guns', position: [-3950, 0, -900] } });
