import type { Vec3 } from '../../flight-math.ts';
import { clear, road, UnitList } from './places.ts';
import type { AssetAttack, SiteObjective, TheaterData, Waypoint } from './types.ts';

// Close air support (task 9.8): Fort Lowen, at the valley mouth south of Millbridge, has health. Enemy groups advance on
// it in waves down the Valley Road through the town, down Hook Gully and over Kite Pass. Each route is hidden behind
// ridges until its last bend, where its group appears. A group that reaches the fort shoots at it from 150 m.

const fort: Vec3 = [-600, 51, 2450];
const fortWaypoint: Waypoint = { label: 'Fort Lowen', position: [-600, 250, 2450] };
/** The end of each route, inside the attack range of the fort. */
const gates: Record<string, Vec3> = { valley: [-590, 0, 2560], gully: [-500, 0, 2390], pass: [-720, 0, 2470] };

const routes: Record<string, Vec3[]> = {
  valley: [...road('Valley Road', [215, 257], [-635, 2597]), gates.valley],
  gully: [...road('Gully Track', [800, 700], [300, 1250]), ...road('Valley Road', [-10, 1526], [-635, 2597]).slice(0, -2), gates.gully],
  pass: [...road('Pass Road', [-3500, 300], [-3700, 1500]), [-2600, 0, 2000], [-1500, 0, 2350], gates.pass],
};
export const supportRoutes = routes;

const vehicleAttack: AssetAttack = { asset: 'fort', range: 150, damage: 2, interval: 60 };
const armorAttack: AssetAttack = { asset: 'fort', range: 150, damage: 4, interval: 60 };

/** Wave contents: [route, vehicles, armored] per group. */
export const supportWaves: readonly (readonly [route: string, vehicles: number, armored: number])[][] = [
  // Five waves of 46 vehicles until 10.10, the last on three roads at once. A crew like the playtest's ran dry and lost
  // the fort, so four smaller waves now fit about one load (ADR 65).
  [['valley', 4, 0]],
  [['gully', 3, 1]],
  [['pass', 4, 0]],
  [['valley', 3, 1], ['pass', 3, 0]],
];
export const waveGroup = (wave: number, route: string) => `w${wave + 1}-${route}`;

const list = new UnitList();
const sites: Record<string, string> = {};
supportWaves.forEach((groups, wave) => {
  for (const [route, vehicles, armored] of groups) {
    const id = waveGroup(wave, route);
    sites[id] = route;
    for (let i = 0; i < vehicles + armored; i++) {
      const heavy = i < armored;
      list.add(id, heavy ? 'armored' : 'vehicle', routes[route][0], { attack: heavy ? armorAttack : vehicleAttack,
        behavior: { kind: 'route', route, speed: heavy ? 8 : 10, offset: -i * 14 } });
    }
  }
});
// Guns on the ridges either side of the valley, covering the approaches.
for (const [x, z] of [[620, 1000], [-1500, 1500]] as const) list.add('guns', 'armored', clear(x, z), { behavior: { kind: 'aa' } });
sites.guns = 'guns';

const routeSite = (label: string, point: Vec3): Waypoint => ({ label, position: [point[0], 0, point[2]] });
const roads = { valley: 'Valley Road', gully: 'Hook Gully', pass: 'Pass Road' };
const roadWaypoints = Object.fromEntries(Object.entries(roads).map(([route, label]) =>
  [route, routeSite(label, routes[route][Math.floor(routes[route].length / 2)])]));
const siteObjectives: Record<string, SiteObjective> = Object.fromEntries(Object.keys(roads).map(route =>
  [route, { groups: Object.keys(sites).filter(group => sites[group] === route), noun: 'attack vehicles' }]));
siteObjectives.guns = { groups: ['guns'], noun: 'guns', achieved: 'guns', secondary: true };

export const closeSupport: TheaterData = {
  units: list.units,
  groups: list.groups(sites),
  sites: {
    ...Object.fromEntries(Object.entries(roads).map(([route, label]) => [route, routeSite(label, routes[route][0])])),
    guns: { label: 'Ridge guns', position: [620, 0, 1000] },
  },
  siteObjectives,
  routes,
  zones: { fort: { center: fortWaypoint.position, radius: 600 } },
  airfields: {},
  stages: {
    ingress: { text: 'Fly to Fort Lowen', waypoints: [fortWaypoint] },
    ...Object.fromEntries(supportWaves.map((groups, wave) => [`wave-${wave + 1}`, {
      text: `Wave ${wave + 1}/${supportWaves.length}`,
      waypoints: groups.map(([route]) => roadWaypoints[route]),
      trackSites: roadWaypoints,
    }])),
  },
  objectives: { waves: 'primary', fort: 'secondary', guns: 'secondary' },
  assets: { fort: { label: 'Fort Lowen', health: 400, position: fort } },
};
