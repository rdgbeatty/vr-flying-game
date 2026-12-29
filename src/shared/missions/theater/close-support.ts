import type { Vec3 } from '../../flight-math.ts';
import { armoredTruck, clear, heavyFlak, hiddenFlak, lightFlak, mobileFlak, road, UnitList } from './places.ts';
import type { AssetAttack, SiteObjective, TheaterData, Waypoint } from './types.ts';

// Close air support (ADR 97): Fort Lowen, at the valley mouth south of Millbridge, stands against four waves, one at a
// time. Each sets out about 2.5 km away once the crew is over the fort or has rearmed: down the Valley Road through the town, down Hook
// Gully or over Kite Pass. A group that reaches the fort shoots at it from 150 m. A beaten wave repairs the fort.

const fort: Vec3 = [-600, 51, 2450];
export const fortWaypoint: Waypoint = { label: 'Fort Lowen', position: [-600, 250, 2450] };
/** The end of each route, inside the attack range of the fort. */
const gates: Record<string, Vec3> = { valley: [-590, 0, 2560], gully: [-500, 0, 2390], pass: [-720, 0, 2470] };

const routes: Record<string, Vec3[]> = {
  valley: [...road('Valley Road', [215, 257], [-635, 2597]), gates.valley],
  gully: [...road('Gully Track', [800, 700], [300, 1250]), ...road('Valley Road', [-10, 1526], [-635, 2597]).slice(0, -2), gates.gully],
  // From just past Kite Pass, so this drive is as long as the others.
  pass: [[-3200, 0, 1727], [-2600, 0, 2000], [-1500, 0, 2350], gates.pass],
};
export const supportRoutes = routes;
const gunRoad = road('Gully Track', [1100, 359], [410, 1130]);

const vehicleAttack: AssetAttack = { asset: 'fort', range: 150, damage: 2, interval: 60 };
const armorAttack: AssetAttack = { asset: 'fort', range: 150, damage: 4, interval: 60 };

export interface SupportWave {
  /** One group per road, its armored trucks in front. */
  groups: readonly (readonly [route: string, vehicles: number, armored: number])[];
  /** Metres from one vehicle to the next. A bomb takes everything within 29 m. */
  gap?: number;
  /** The AA gun that sets up with this wave, and what the crew is told about it. */
  gun?: readonly [group: string, note: string];
}
export type SupportWaves = readonly SupportWave[];
/** Each wave asks for something else (ADR 97). */
export const supportWaves: SupportWaves = [
  // A tight line and no flak: a perfect bomb run.
  { groups: [['valley', 4, 0]] },
  // The gun covers the gully, which suits a guided weapon from outside its reach.
  { groups: [['gully', 3, 1]], gun: ['ridge-gun', 'AA gun on the ridge'] },
  // Too far apart for one bomb.
  { groups: [['pass', 4, 0]], gap: 60, gun: ['west-gun', 'AA gun to the west'] },
  // Two roads at once: the crew chooses, or splits up.
  { groups: [['valley', 2, 1], ['pass', 3, 0]] },
];
/** Veteran (ADR 64): armor leads every group, and the pass opens first. */
export const veteranSupportWaves: SupportWaves = [
  { groups: [['pass', 2, 1]] },
  { groups: [['valley', 2, 2]], gun: ['ridge-gun', 'heavy flak on the ridge'] },
  { groups: [['gully', 2, 2]], gap: 60, gun: ['road-gun', 'mobile AA gun'] },
  { groups: [['pass', 2, 1], ['valley', 2, 1]], gun: ['west-gun', 'hidden AA gun'] },
];
export const waveGroup = (wave: number, route: string) => `w${wave + 1}-${route}`;

const routeSite = (label: string, point: Vec3): Waypoint => ({ label, position: [point[0], 0, point[2]] });
const roads = { valley: 'Valley Road', gully: 'Hook Gully', pass: 'Pass Road' };
/** The point halfway along a route. */
function halfway(route: readonly Vec3[]): Vec3 {
  const legs = route.slice(1).map(([x, , z], i) => Math.hypot(x - route[i][0], z - route[i][2]));
  let left = legs.reduce((sum, leg) => sum + leg, 0) / 2, i = 0;
  while (left > legs[i]) left -= legs[i++];
  const [a, b] = [route[i], route[i + 1]], t = left / legs[i];
  return [Math.round(a[0] + (b[0] - a[0]) * t), 0, Math.round(a[2] + (b[2] - a[2]) * t)];
}
export const roadWaypoints = Object.fromEntries(Object.entries(roads).map(([route, label]) =>
  [route, routeSite(label, halfway(routes[route]))]));

function support(waves: SupportWaves, veteran: boolean): TheaterData {
  const list = new UnitList();
  const sites: Record<string, string> = {};
  waves.forEach(({ groups, gap = 14 }, wave) => {
    for (const [route, vehicles, armored] of groups) {
      const id = waveGroup(wave, route);
      sites[id] = route;
      for (let i = 0; i < vehicles + armored; i++) {
        const heavy = i < armored;
        list.add(id, heavy ? 'armored' : 'vehicle', routes[route][0], { ...(heavy && veteran ? armoredTruck : {}),
          attack: heavy ? armorAttack : vehicleAttack,
          behavior: { kind: 'route', route, speed: heavy ? 8 : 10, offset: -i * gap } });
      }
    }
  });
  // Each gun sets up with its own wave (`SupportWave.gun`).
  if (veteran) {
    // Heavy flak behind Hook Gully covers the approaches, one gun drives the Gully Track and one hides on the west ridge.
    list.add('ridge-gun', 'armored', clear(1250, 700), heavyFlak);
    list.add('road-gun', 'armored', gunRoad[0], mobileFlak('gun-road', [0, 0.5, 1]));
    list.add('west-gun', 'armored', clear(-1500, 1500), hiddenFlak);
  } else {
    // Guns on the ridges either side of the valley, covering the approaches.
    list.add('ridge-gun', 'armored', clear(620, 1000), lightFlak);
    list.add('west-gun', 'armored', clear(-1500, 1500), lightFlak);
  }
  const guns = waves.flatMap(({ gun }) => gun ? [gun[0]] : []);
  for (const gun of guns) sites[gun] = 'guns';

  const siteObjectives: Record<string, SiteObjective> = Object.fromEntries(Object.keys(roads).map(route =>
    [route, { groups: Object.keys(sites).filter(group => sites[group] === route), noun: 'attack vehicles' }]));
  siteObjectives.guns = { groups: guns, noun: 'guns', secondary: true };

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
      ...Object.fromEntries(waves.map(({ groups, gun }, wave) => [`wave-${wave + 1}`, {
        text: `Wave ${wave + 1}/${waves.length}`,
        waypoints: groups.map(([route]) => roadWaypoints[route]),
        trackSites: roadWaypoints,
        followLead: true as const,
        banner: { title: wave + 1 < waves.length ? `Wave ${wave + 1} of ${waves.length}` : 'Last wave',
          detail: groups.map(([route]) => roads[route as keyof typeof roads]).join(' and ') + (gun ? ` · ${gun[1]}` : '') },
      }])),
      // Between waves. The next one waits for the crew.
      ...Object.fromEntries(waves.slice(1).map((_, wave) => [`rest-${wave + 1}`, {
        text: 'Next wave at the fort',
        hud: `Over the fort for wave ${wave + 2}, or rearm`,
        waypoints: [fortWaypoint],
        banner: { title: `Wave ${wave + 1} beaten`, detail: 'Fort repaired · Checkpoint', checkpoint: true as const },
      }])),
    },
    objectives: { waves: 'primary', fort: 'secondary', guns: 'secondary' },
    assets: { fort: { label: 'Fort Lowen', health: 200, position: fort, alarm: 500 } },
    defeat: 'Fort Lowen Lost',
  };
}

export const closeSupport = support(supportWaves, false);
export const veteranCloseSupport = support(veteranSupportWaves, true);
