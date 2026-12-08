import type { Vec3 } from '../../flight-math.ts';
import type { Point } from '../../terrain/shapes.ts';
import { around, clear, road, UnitList } from './places.ts';
import type { TheaterData, Waypoint } from './types.ts';

// Search (task 9.8): real vehicles hide among decoys around Millbridge, then the Needles, and the last ones run for North
// Field. A real one is identified once an
// aircraft is within about 600 m with a clear line of sight. Only then is it marked on the map and sights, and only an
// identified kill scores. Decoys look the same and score nothing.

export const identifyRange = 600;
export const realPoints = 25;
const town: Waypoint = { label: 'Millbridge', position: [0, 0, 1400] };
const needles: Waypoint = { label: 'The Needles', position: [-4300, 0, -2950] };

const list = new UnitList();
const real = { hidden: true as const, points: 0 };
/** Decoys are never revealed, so nothing on the map or sights tells them apart until a real vehicle is identified. */
const decoy = { hidden: true as const, points: 0 };
// Millbridge and the valley around it: parked at street corners and out among the farms, and two loops through the
// blocks. Five real ones park and one drives.
const townSpots: Point[] = [[-192, 1272], [-256, 1464], [128, 1656], [320, 1528], [-64, 1144], [192, 1080],
  ...around(0, 1400, 750, 7, 0.4), ...around(0, 1400, 1150, 9, 0.1)];
townSpots.forEach(([x, z], i) => {
  const isReal = i % 4 === 2;
  list.add(isReal ? 'town-real' : 'town-decoys', 'vehicle', clear(x, z, 4), isReal ? real : decoy);
});
const east: Vec3[] = [], west: Vec3[] = [];
for (let lap = 0; lap < 20; lap++) {
  east.push([128, 0, 1272], [256, 0, 1272], [256, 0, 1528], [128, 0, 1528]);
  west.push([-128, 0, 1528], [-256, 0, 1528], [-256, 0, 1272], [-128, 0, 1272]);
}
list.add('town-real', 'vehicle', east[0], { ...real, behavior: { kind: 'route', route: 'east', speed: 5, offset: 0 } });
list.add('town-decoys', 'vehicle', west[0], { ...decoy, behavior: { kind: 'route', route: 'west', speed: 5, offset: 0 } });
// The Needles, once the town is cleared: the rest have scattered across the badlands, among and around the pillars.
const needleSpots = [...around(-4300, -2950, 380, 7, 0.2), ...around(-4300, -2950, 760, 9, 0.5), ...around(-4300, -2950, 1100, 9, 0.9)];
needleSpots.forEach(([x, z], i) => {
  const isReal = i % 5 === 1;
  list.add(isReal ? 'needles-real' : 'needles-decoys', 'vehicle', clear(x, z), isReal ? real : decoy);
});
const pillars: Vec3[] = [[-4180, 0, -3150], [-4480, 0, -2800], [-4050, 0, -2750]];
pillars.forEach((center, i) => list.add(i === 0 ? 'needles-real' : 'needles-decoys', 'vehicle', clear(center[0] + 55, center[2]),
  { ...(i === 0 ? real : decoy), behavior: { kind: 'orbit', center, radius: 55, speed: 6, phase: i } }));
// Last, the survivors run for North Field up the Pass Road, mixed with decoys. One that arrives fails the search.
export const runRoute: Vec3[] = road('Pass Road', [-4300, -2950], [-1900, -4150]);
for (let i = 0; i < 6; i++) {
  list.add(i % 2 ? 'run-decoys' : 'run-real', 'vehicle', runRoute[0], { ...(i % 2 ? decoy : real),
    behavior: { kind: 'route', route: 'run', speed: 8, offset: -i * 22 } });
}
// Light AA: two among the pillars, one on the hill east of town and one at North Field.
for (const [x, z] of [[-4300, -2700], [-4520, -3100], [700, 1500], [-2150, -4000]] as const) {
  list.add(x > 0 ? 'town-aa' : x > -3000 ? 'run-aa' : 'needles-aa', 'armored', clear(x, z), { behavior: { kind: 'aa' } });
}

const northField: Waypoint = { label: 'North Field', position: runRoute[runRoute.length - 1] };

export const searchTheater: TheaterData = {
  units: list.units,
  groups: list.groups({ 'town-real': 'town', 'town-decoys': 'town', 'town-aa': 'town', 'needles-real': 'needles',
    'needles-decoys': 'needles', 'needles-aa': 'needles', 'run-real': 'run', 'run-decoys': 'run', 'run-aa': 'run' }),
  sites: { town, needles, run: { label: 'Pass Road', position: runRoute[Math.floor(runRoute.length / 2)] } },
  siteObjectives: {
    town: { groups: ['town-real'], noun: 'real vehicles', achieved: 'town' },
    needles: { groups: ['needles-real'], noun: 'real vehicles', achieved: 'needles' },
    run: { groups: ['run-real'], noun: 'real vehicles', achieved: 'run' },
  },
  routes: { east, west, run: runRoute },
  zones: {},
  airfields: {},
  stages: {
    town: { text: 'Search Millbridge', waypoints: [town], trackSites: { town } },
    needles: { text: 'Search the Needles', waypoints: [needles], trackSites: { needles } },
    run: { text: 'Stop the run to North Field', waypoints: [northField], trackSites: { run: northField } },
  },
  objectives: { town: 'primary', needles: 'primary', run: 'primary' },
};
