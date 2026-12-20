import type { Vec3 } from '../../flight-math.ts';
import { maps } from '../../maps.ts';
import { hollowCoastRoads } from '../../terrain/hollow-coast-sites.ts';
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

export const coastAmbushes = [
  { id: 'east', progress: 0.33 },
  { id: 'pass', progress: 0.37 },
  { id: 'gully', progress: 0.74 },
  { id: 'gorge', progress: 0.83 },
] as const;

const routes: TheaterData['routes'] = {
  convoy,
  east: [...coast.slice(32, 41).reverse(), ...toCamp],
  pass: [...pass.slice(1, 9).reverse(), ...road('Pass Road link'), ...coast.slice(12, 31), ...toCamp],
  gully: [...gully, ...toCamp.slice(64)],
  gorge: [...valley.slice(109, 144).reverse(), ferris.position],
};
const sites = Object.fromEntries(coastAmbushes.map(({ id }, index) => [id, {
  label: ['Coastal plain patrol', 'Pass Road patrol', 'Hook Gully patrol', 'Gorge patrol'][index], position: routes[id][0],
}]));
const units: Unit[] = coastAmbushes.flatMap(({ id }, group) =>
  // Three vehicles each: with four, a crew like the playtest's lost the convoy to the last ambush (ADR 65).
  Array.from({ length: 3 }, (_, index): Unit => ({
    id: id + '-' + (index + 1), group: id, kind: 'vehicle', position: routes[id][0], health: 38, points: 50,
    behavior: { kind: 'route', route: id, speed: [18, 23, 20, 19][group], offset: -index * 12 },
    attack: { asset: 'convoy', range: 150, damage: 2, interval: 90 },
  })));

export const coastEscortTheater: TheaterData = {
  units, routes, sites,
  siteObjectives: Object.fromEntries(coastAmbushes.map(({ id }) => [id, { groups: [id], noun: 'attack vehicles' }])),
  groups: Object.fromEntries(coastAmbushes.map(({ id }) => [id, { site: id }])),
  airfields: { gull }, zones: {},
  assets: { convoy: { label: 'Convoy', position: convoy[0], health: 100, route: { route: 'convoy', speed: 10 } } },
  stages: {
    escort: { text: 'Escort the convoy to Camp Ferris', hud: 'Escort the convoy', waypoints: [ferris], trackSites: sites },
    secure: { text: 'Clear the road into Camp Ferris', waypoints: [ferris], trackSites: sites },
  },
  objectives: { rescued: 'primary' },
};
