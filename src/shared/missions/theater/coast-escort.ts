import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import { hollowCoastRoads } from '../../terrain/hollow-coast-sites.ts';
import { armoredTruck, clear, heavyFlak, hiddenFlak, mobileFlak } from './places.ts';
import type { TheaterData, Unit, Waypoint } from './types.ts';

const terrain = maps['hollow-coast'].terrain;
const ground = (x: number, z: number): Vec3 => [x, terrain.heightAt(x, z), z];
const road = (name: string) => hollowCoastRoads.find(road => road.name === name)!.points.map(([x, z]) => ground(x, z));
const coast = road('Coast Road');
const valley = road('Valley Road');
const pass = road('Pass Road');
const gully = road('Gully Track');

const gull: Waypoint = { label: 'Gull Field', position: ground(-4220, 3280) };
const ferris: Waypoint = { label: 'Camp Ferris', position: ground(-120, -650) };
// Valley Road begins at coast[31]. Follow the bridge and the new airfield link into that junction.
const toCamp = [...valley.slice(0, 110), ferris.position];
const convoy = [gull.position, ...coast.slice(10, 31), ...toCamp];

/**
 * One ambush at a time (ADR 97). Each sets out once the convoy is this far along and the ambush before it is beaten:
 * up behind the convoy, head-on along the coast, out of Hook Gully, and from beyond the camp.
 */
export const coastAmbushes = [
  { id: 'pass', progress: 0.03 },
  { id: 'east', progress: 0.28 },
  { id: 'gully', progress: 0.6 },
  { id: 'gorge', progress: 0.82 },
] as const;

const routes: TheaterData['routes'] = {
  convoy,
  east: [...coast.slice(32, 46).reverse(), ...toCamp],
  pass: [...pass.slice(1, 13).reverse(), ...road('Pass Road link'), ...coast.slice(12, 31), ...toCamp],
  gully: [...gully, ...toCamp.slice(64)],
  gorge: [...valley.slice(109, 144).reverse(), ferris.position],
};
const labels = { east: 'Coastal plain patrol', pass: 'Pass Road patrol', gully: 'Hook Gully patrol', gorge: 'Gorge patrol' };
const speeds = { east: 18, pass: 23, gully: 20, gorge: 19 };
const sites = Object.fromEntries(coastAmbushes.map(({ id }) => [id, { label: labels[id], position: routes[id][0] }]));
const attack = { asset: 'convoy', range: 150, damage: 2, interval: 90 };
const patrol = (id: keyof typeof speeds, index: number) => ({ id: id + '-' + (index + 1), group: id, position: routes[id][0], points: 50,
  behavior: { kind: 'route', route: id, speed: speeds[id], offset: -index * 12 } as const, attack });
const units: Unit[] = coastAmbushes.flatMap(({ id }) =>
  // Three vehicles each: with four, a crew like the playtest's lost the convoy to the last ambush (ADR 65).
  Array.from({ length: 3 }, (_, index): Unit => ({ ...patrol(id, index), kind: 'vehicle', health: 38 })));

/**
 * Veteran (ADR 64): the last two ambushes swap places, and an armored truck leads each one. Guns wait along the road from the
 * start: heavy flak over the plain, one that drives the Gully Track, and one hidden above the Gorge road.
 */
export const veteranAmbushes = [
  { id: 'pass', progress: 0.03 },
  { id: 'east', progress: 0.28 },
  { id: 'gorge', progress: 0.6 },
  { id: 'gully', progress: 0.82 },
] as const;
const gunRoad = [...gully].reverse();
const veteranUnits: Unit[] = [
  ...veteranAmbushes.flatMap(({ id }) => Array.from({ length: 3 }, (_, index): Unit => ({ ...patrol(id, index),
    ...(index ? { kind: 'vehicle', health: 38 } : { kind: 'armored', ...armoredTruck, points: 50 }) }))),
  { id: 'guns-1', group: 'guns', kind: 'armored', position: clear(-1900, 1650), ...heavyFlak },
  { id: 'guns-2', group: 'guns', kind: 'armored', position: gunRoad[0], health: 48, ...mobileFlak('gun-road', [0, 0.4, 0.8]) },
  { id: 'guns-3', group: 'guns', kind: 'armored', position: clear(500, 60), health: 48, points: 15, ...hiddenFlak },
];

const escort = (units: Unit[], routes: TheaterData['routes'], guns: TheaterData['sites']): TheaterData => ({
  units, routes, sites: { ...sites, ...guns },
  siteObjectives: Object.fromEntries(coastAmbushes.map(({ id }) => [id, { groups: [id], noun: 'attack vehicles', repairs: 'convoy' }])),
  groups: Object.fromEntries([...Object.keys(sites), ...Object.keys(guns)].map(id => [id, { site: id }])),
  airfields: { gull }, zones: {},
  assets: { convoy: { label: 'Convoy', position: convoy[0], health: 100, alarm: 500, route: { route: 'convoy', speed: 10 } } },
  stages: {
    escort: { text: 'Escort the convoy to Camp Ferris', hud: 'Escort the convoy', waypoints: [ferris], trackSites: sites,
      followLead: true },
    secure: { text: 'Clear the road into Camp Ferris', waypoints: [ferris], trackSites: sites, followLead: true },
  },
  objectives: { rescued: 'primary' },
  defeat: 'Convoy Lost',
});

export const coastEscortTheater = escort(units, routes, {});
export const veteranCoastEscort = escort(veteranUnits, { ...routes, 'gun-road': gunRoad },
  { guns: { label: 'Roadside guns', position: [-1900, 0, 1650] } });
