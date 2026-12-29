import type { Vec3 } from '../../flight-math.ts';
import { armoredTruck, clear, heavyFlak, hiddenFlak, lightFlak, mobileFlak, road, UnitList } from './places.ts';
import type { AssetAttack, SiteObjective, TheaterData, Waypoint } from './types.ts';

// Close air support (task 9.8): Fort Lowen, at the valley mouth south of Millbridge, has health. Enemy groups advance on
// it in waves down the Valley Road through the town, down Hook Gully and over Kite Pass. Each route is hidden behind
// ridges until its last bend, where its group appears. A group that reaches the fort shoots at it from 150 m.

const fort: Vec3 = [-600, 51, 2450];
export const fortWaypoint: Waypoint = { label: 'Fort Lowen', position: [-600, 250, 2450] };
/** The end of each route, inside the attack range of the fort. */
const gates: Record<string, Vec3> = { valley: [-590, 0, 2560], gully: [-500, 0, 2390], pass: [-720, 0, 2470] };

const routes: Record<string, Vec3[]> = {
  valley: [...road('Valley Road', [215, 257], [-635, 2597]), gates.valley],
  gully: [...road('Gully Track', [800, 700], [300, 1250]), ...road('Valley Road', [-10, 1526], [-635, 2597]).slice(0, -2), gates.gully],
  pass: [...road('Pass Road', [-3500, 300], [-3700, 1500]), [-2600, 0, 2000], [-1500, 0, 2350], gates.pass],
};
export const supportRoutes = routes;
const gunRoad = road('Gully Track', [1100, 359], [410, 1130]);

const vehicleAttack: AssetAttack = { asset: 'fort', range: 150, damage: 2, interval: 60 };
const armorAttack: AssetAttack = { asset: 'fort', range: 150, damage: 4, interval: 60 };

/** Wave contents: [route, vehicles, armored] per group. */
export type SupportWaves = readonly (readonly [route: string, vehicles: number, armored: number])[][];
export const supportWaves: SupportWaves = [
  // Five waves of 46 vehicles until 10.10, the last on three roads at once. A crew like the playtest's ran dry and lost
  // the fort, so four smaller waves now fit about one load (ADR 65).
  [['valley', 4, 0]],
  [['gully', 3, 1]],
  [['pass', 4, 0]],
  [['valley', 3, 1], ['pass', 3, 0]],
];
/** Veteran (ADR 64): armor leads every group, and the pass opens first. */
export const veteranSupportWaves: SupportWaves = [
  [['pass', 2, 1]],
  [['valley', 2, 2]],
  [['gully', 2, 2]],
  [['pass', 2, 1], ['valley', 2, 1]],
];
export const waveGroup = (wave: number, route: string) => `w${wave + 1}-${route}`;

const routeSite = (label: string, point: Vec3): Waypoint => ({ label, position: [point[0], 0, point[2]] });
const roads = { valley: 'Valley Road', gully: 'Hook Gully', pass: 'Pass Road' };
const roadWaypoints = Object.fromEntries(Object.entries(roads).map(([route, label]) =>
  [route, routeSite(label, routes[route][Math.floor(routes[route].length / 2)])]));

function support(waves: SupportWaves, veteran: boolean): TheaterData {
  const list = new UnitList();
  const sites: Record<string, string> = {};
  waves.forEach((groups, wave) => {
    for (const [route, vehicles, armored] of groups) {
      const id = waveGroup(wave, route);
      sites[id] = route;
      for (let i = 0; i < vehicles + armored; i++) {
        const heavy = i < armored;
        list.add(id, heavy ? 'armored' : 'vehicle', routes[route][0], { ...(heavy && veteran ? armoredTruck : {}),
          attack: heavy ? armorAttack : vehicleAttack,
          behavior: { kind: 'route', route, speed: heavy ? 8 : 10, offset: -i * 14 } });
      }
    }
  });
  if (veteran) {
    // Heavy flak behind Hook Gully covers the approaches, a gun hides on the west ridge and one drives the Gully Track.
    list.add('guns', 'armored', clear(1250, 700), heavyFlak);
    list.add('guns', 'armored', clear(-1500, 1500), hiddenFlak);
    list.add('guns', 'armored', gunRoad[0], mobileFlak('gun-road', [0, 0.5, 1]));
  } else {
    // Guns on the ridges either side of the valley, covering the approaches.
    for (const [x, z] of [[620, 1000], [-1500, 1500]] as const) list.add('guns', 'armored', clear(x, z), lightFlak);
  }
  sites.guns = 'guns';

  const siteObjectives: Record<string, SiteObjective> = Object.fromEntries(Object.keys(roads).map(route =>
    [route, { groups: Object.keys(sites).filter(group => sites[group] === route), noun: 'attack vehicles' }]));
  siteObjectives.guns = { groups: ['guns'], noun: 'guns', achieved: 'guns', secondary: true };

  return {
    units: list.units,
    groups: list.groups(sites),
    sites: {
      ...Object.fromEntries(Object.entries(roads).map(([route, label]) => [route, routeSite(label, routes[route][0])])),
      guns: { label: 'Ridge guns', position: veteran ? [1250, 0, 700] : [620, 0, 1000] },
    },
    siteObjectives,
    routes: veteran ? { ...routes, 'gun-road': gunRoad } : routes,
    zones: { fort: { center: fortWaypoint.position, radius: 600 } },
    airfields: {},
    stages: {
      ingress: { text: 'Fly to Fort Lowen', waypoints: [fortWaypoint] },
      ...Object.fromEntries(waves.map((groups, wave) => [`wave-${wave + 1}`, {
        text: `Wave ${wave + 1}/${waves.length}`,
        waypoints: groups.map(([route]) => roadWaypoints[route]),
        trackSites: roadWaypoints,
      }])),
    },
    objectives: { waves: 'primary', fort: 'secondary', guns: 'secondary' },
    assets: { fort: { label: 'Fort Lowen', health: 400, position: fort } },
    defeat: 'Fort Lowen Lost',
  };
}

export const closeSupport = support(supportWaves, false);
export const veteranCloseSupport = support(veteranSupportWaves, true);
