import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import { hollowCoastBridges, hollowCoastRoads } from '../../terrain/hollow-coast-sites.ts';
import { armoredTruck, clear, heavyFlak, hiddenFlak, mobileFlak } from './places.ts';
import type { StageTally, TheaterData, Unit, Waypoint } from './types.ts';

const terrain = maps['hollow-coast'].terrain;
const ground = (x: number, z: number): Vec3 => [x, terrain.heightAt(x, z), z];
const road = (name: string) => hollowCoastRoads.find(road => road.name === name)!.points;
const north = road('North Road');
const bypass = road('North Road bypass');
const destination: Waypoint = { label: 'North Field', position: ground(...bypass[bypass.length - 1]) };
const relay: Waypoint = { label: 'Slot relay', position: ground(...north[north.length - 1]) };
const bridge = hollowCoastBridges.find(({ name }) => name === 'North Road')!;
const crossing: Waypoint = { label: 'North Road covered bridge', position: ground(bridge.x, bridge.z) };
const needles: Waypoint = { label: 'The Needles', position: ground(-3690, -3460) };
const northRoad = [...north.slice(5).reverse(), ...bypass].map(([x, z]) => ground(x, z));

export const interdictionKillCount = 8;
export const interdictionLeadCount = 3;
export const interdictionColumns = ['column', 'reserve'] as const;
const column = (group: typeof interdictionColumns[number], count: number, leadHealth: number, truckHealth: number): Unit[] =>
  Array.from({ length: count }, (_, index) => ({
    id: group + '-' + (index + 1), group, kind: 'vehicle', position: relay.position,
    health: index < interdictionLeadCount ? leadHealth : truckHealth, points: 50,
    behavior: { kind: 'route', route: 'north', speed: 13, offset: -index * 35 },
  }));
const units = [...column('column', 20, 230, 85), ...column('reserve', 11, 85, 45)];
for (const [x, z] of [[1170, -3860], [-550, -4180], [-3830, -3380], [-2150, -4450]]) {
  units.push({ id: 'battery-' + units.length, group: 'aa', kind: 'armored', position: ground(x, z),
    health: 42, points: 60, behavior: { kind: 'aa' } });
}

/**
 * Veteran (ADR 64): the lead three of each column are armored trucks, and the columns drive faster. Heavy flak covers the
 * covered bridge, a gun works the road past North Field, and two hide where the road passes the Needles and the river.
 */
const veteranColumn = (group: typeof interdictionColumns[number], count: number, leadHealth: number, truckHealth: number) =>
  column(group, count, leadHealth, truckHealth).map((unit, index): Unit => ({ ...unit,
    ...(index < interdictionLeadCount ? { kind: 'armored', model: armoredTruck.model } : {}),
    behavior: { kind: 'route', route: 'north', speed: 14, offset: -index * 35 } }));
const gunRoad = bypass.slice(0, 7).map(([x, z]) => ground(x, z));
const veteranUnits: Unit[] = [
  ...veteranColumn('column', 18, 215, 85), ...veteranColumn('reserve', 12, 100, 45),
  { id: 'battery-1', group: 'aa', kind: 'armored', position: clear(1250, -4350), ...heavyFlak, points: 60 },
  { id: 'battery-2', group: 'aa', kind: 'armored', position: gunRoad[0], health: 48, ...mobileFlak('gun-road', [0, 0.5, 1]), points: 60 },
  { id: 'battery-3', group: 'aa', kind: 'armored', position: clear(-3830, -3250), health: 48, points: 60, ...hiddenFlak },
  { id: 'battery-4', group: 'aa', kind: 'armored', position: clear(-350, -3700), health: 48, points: 60, ...hiddenFlak },
];

const tally = (group: typeof interdictionColumns[number]): StageTally =>
  ({ group, lead: interdictionLeadCount, any: interdictionKillCount });

const interdiction = (units: Unit[], routes: TheaterData['routes']): TheaterData => ({
  units, routes, sites: { relay, destination, bridge: crossing }, zones: {}, airfields: {},
  groups: { column: { site: 'relay' }, reserve: { site: 'relay' }, aa: { site: 'destination' } },
  siteObjectives: { relay: { groups: interdictionColumns, achieved: 'stopped' } },
  stages: {
    approach: { text: 'Stop the lead three vehicles or any eight before North Field', hud: 'Stop the column',
      tally: tally('column'), waypoints: [relay, crossing, needles, destination] },
    bridge: { text: 'Intercept the column beyond the covered bridge', hud: 'Column past the bridge',
      tally: tally('column'), waypoints: [crossing, needles, destination] },
    needles: { text: 'Stop the column before it reaches North Field', hud: 'Stop it before North Field',
      tally: tally('column'), waypoints: [needles, destination] },
    'reserve-approach': { text: 'A second column left the Slot relay · stop its lead three or any eight',
      hud: 'Stop the second column', tally: tally('reserve'), waypoints: [relay, crossing, needles, destination] },
    'reserve-bridge': { text: 'Intercept the second column beyond the covered bridge', hud: 'Second column past the bridge',
      tally: tally('reserve'), waypoints: [crossing, needles, destination] },
    'reserve-needles': { text: 'Stop the second column before it reaches North Field', hud: 'Stop it before North Field',
      tally: tally('reserve'), waypoints: [needles, destination] },
  },
  objectives: { stopped: 'primary' },
  defeat: 'The Column Got Through',
});

export const interdictionTheater = interdiction(units, { north: northRoad });
export const veteranInterdiction = interdiction(veteranUnits, { north: northRoad, 'gun-road': gunRoad });
