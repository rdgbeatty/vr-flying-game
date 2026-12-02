import { SIM_HZ } from '../flight.ts';
import type { TheaterData, Unit } from './theater/types.ts';
import type { Vec3 } from '../flight-math.ts';

export const escortApproach: Vec3 = [-75, 62, 145];
export const escortDuration = 780;
export const convoyStart: Vec3 = [-235, 0, 105];
export const convoyEnd: Vec3 = [-230, 0, -306];

export const escortRoute: readonly Vec3[] = [
  [-75, 62, -395], [-215, 62, -560], [-530, 62, -395],
  [-560, 62, 180], [-410, 62, 375], [-105, 62, 340],
];

const convoy: Vec3[] = [convoyStart, convoyEnd];
const routes = Object.fromEntries([
  [[-410, 0, 100], [-294, 0, 40], [-252, 0, -75], [-247, 0, -306]],
  [[-406, 0, -5], [-298, 0, -67], [-254, 0, -130], [-246, 0, -304]],
  [[-419, 0, -122], [-305, 0, -138], [-254, 0, -174], [-245, 0, -306]],
].map((route, index) => ['scout-' + (index + 1), route as Vec3[]]));

const units: Unit[] = [54, 72, 84].map((health, index) => {
  const id = 'scout-' + (index + 1);
  return { id, group: 'scouts', position: routes[id][0], health, points: (index + 2) * 50, kind: 'vehicle',
    behavior: { kind: 'route', route: id, speed: 29, offset: 0 },
    attack: { asset: 'convoy', range: 125, damage: 2, interval: 15 } };
});

export const islandEscortTheater: TheaterData = {
  units, routes: { ...routes, convoy }, zones: {}, airfields: {},
  groups: { scouts: { site: 'road' } },
  sites: { road: { label: 'Scout approach', position: routes['scout-1'][0] } },
  assets: { convoy: { label: 'Convoy', health: 100, position: convoyStart,
    route: { route: 'convoy', speed: Math.hypot(convoyStart[0] - convoyEnd[0], convoyStart[2] - convoyEnd[2]) * SIM_HZ / escortDuration } } },
  stages: { escort: { text: 'Protect the convoy along its route', waypoints: [] } },
  objectives: { rescued: 'primary' },
};
