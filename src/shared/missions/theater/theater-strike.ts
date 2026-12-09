import type { Vec3 } from '../../flight-math.ts';
import { around, clear, UnitList } from './places.ts';
import type { TheaterData, Waypoint } from './types.ts';

// Theater strike (task 9.8): about fifty targets on five Hollow Coast sites. The depot, the Table bunkers and North Field
// are primary; the Needles battery and the Millbridge yards are secondary. One load cannot clear it, so the crew rearms
// at Watch Hill, Pad Seven or Ridge Strip on the way. [Layout](../../../../docs/phase-9-theater.md#target-sites)

const site = (label: string, x: number, z: number): Waypoint => ({ label, position: [x, 0, z] });
export const strikeSites = {
  depot: site('Gorge depot', 390, -1810),
  table: site('Table bunkers', 1500, -3000),
  airfield: site('North Field', -1900, -4150),
  needles: site('Needles battery', -4300, -2950),
  yards: site('Millbridge yards', 120, 1400),
} as const;

const list = new UnitList();
// The depot lies along the Gorge floor, where only a pass along the Gorge keeps it in view. AA covers it from both shoulders.
for (let i = 0; i < 12; i++) {
  list.add('depot', i % 4 === 3 ? 'armored' : 'unarmored', clear(395 + (i % 2 ? 22 : -22), -1810 + (i - 5.5) * 28));
}
list.add('depot-aa', 'armored', clear(-60, -1790), { behavior: { kind: 'aa' } });
list.add('depot-aa', 'armored', clear(850, -1840), { behavior: { kind: 'aa' } });
// Bunkers on the Table's top, hidden from anything below its rim. AA on the rim.
for (const [x, z] of around(1500, -3000, 270, 8, 0.3)) list.add('table', 'bunker', clear(x, z));
for (const [x, z] of around(1500, -3000, 620, 2, 1.1)) list.add('table-aa', 'armored', clear(x, z), { behavior: { kind: 'aa' } });
// North Field: parked aircraft and fuel on the apron beside the runway, among hangars and revetments.
for (let i = 0; i < 9; i++) {
  const fuel = i % 3 === 2;
  list.add('airfield', fuel ? 'bunker' : 'unarmored', clear(-1900 + (i % 2 ? 75 : -75), -4150 + (i - 4) * 70),
    fuel ? {} : { model: 'parked' });
}
for (const [x, z] of [[-2250, -4150], [-1550, -4150], [-1900, -4620]] as const) {
  list.add('airfield-aa', 'armored', clear(x, z), { behavior: { kind: 'aa' } });
}
// The Needles battery: guns among the pillars, and a patrol circling one of them.
for (const [x, z] of around(-4300, -2950, 300, 6, 0.5)) list.add('needles', 'armored', clear(x, z));
const pillar: Vec3 = [-4240, 0, -2880];
for (let i = 0; i < 2; i++) {
  list.add('needles', 'vehicle', clear(pillar[0] + 60, pillar[2]),
    { behavior: { kind: 'orbit', center: pillar, radius: 60, speed: 7, phase: i * Math.PI } });
}
// The Millbridge yards: trucks parked at street corners and a column looping the blocks east of the river.
for (const [x, z] of [[192, 1336], [256, 1464], [192, 1592], [320, 1272]] as const) list.add('yards', 'vehicle', clear(x, z, 4));
const loop: Vec3[] = [];
for (let lap = 0; lap < 8; lap++) loop.push([128, 0, 1272], [256, 0, 1272], [256, 0, 1528], [128, 0, 1528]);
for (let i = 0; i < 4; i++) list.add('yards', 'vehicle', loop[0], { behavior: { kind: 'route', route: 'yard-loop', speed: 6, offset: -i * 16 } });

/** Primary sites in the order the waypoints offer them, nearest the friendly coast first. */
export const strikePrimaries = ['depot', 'table', 'airfield'] as const;
export const strikeSecondaries = ['needles', 'yards'] as const;
/** The groups each objective needs destroyed. Guns are optional. */
export const strikeObjectiveGroups: Record<string, readonly string[]> = {
  depot: ['depot'], table: ['table'], airfield: ['airfield'], needles: ['needles'], yards: ['yards'],
};

/** One stage per set of primaries still standing, so the waypoints always lead to what is left. */
const stages: TheaterData['stages'] = {};
for (let mask = 1; mask < 8; mask++) {
  const left = strikePrimaries.filter((_, i) => mask & (1 << i));
  stages[strikeStage(left)] = {
    text: `Destroy the primary sites · ${left.length} left`,
    waypoints: left.map(id => strikeSites[id]),
    trackSites: Object.fromEntries(left.map(id => [id, strikeSites[id]])),
  };
}

export function strikeStage(left: readonly string[]) { return 'strike-' + left.join('-'); }

export const theaterStrike: TheaterData = {
  units: list.units,
  groups: list.groups({ depot: 'depot', 'depot-aa': 'depot', table: 'table', 'table-aa': 'table', airfield: 'airfield',
    'airfield-aa': 'airfield', needles: 'needles', yards: 'yards' }),
  sites: strikeSites,
  siteObjectives: {
    depot: { groups: strikeObjectiveGroups.depot, noun: 'depot stores', achieved: 'depot' },
    table: { groups: strikeObjectiveGroups.table, noun: 'bunkers', achieved: 'table' },
    airfield: { groups: strikeObjectiveGroups.airfield, noun: 'aircraft and fuel', achieved: 'airfield' },
    needles: { groups: strikeObjectiveGroups.needles, noun: 'guns and patrols', achieved: 'needles', secondary: true },
    yards: { groups: strikeObjectiveGroups.yards, noun: 'trucks', achieved: 'yards', secondary: true },
  },
  routes: { 'yard-loop': loop },
  zones: {},
  airfields: {},
  stages,
  objectives: { depot: 'primary', table: 'primary', airfield: 'primary', needles: 'secondary', yards: 'secondary' },
};
