import type { Vec3 } from '../../flight-math.ts';
import { around, clear, UnitList } from './places.ts';
import type { SiteObjective, TheaterData, Waypoint } from './types.ts';

// Hollow Coast strikes. Task 9.8 put five sites in one Theater strike; the 10.10 interview split it in two so a crew
// finishes each in 10–15 minutes (ADR 65). Theater strike takes the Gorge depot and the Table bunkers, with the
// Millbridge yards as a bonus near the start. North Field raid takes the airfield's apron, with the Needles battery
// as its bonus. Every site is live from the start, and its guns are optional.
// [Layout](../../../../docs/phase-9-theater.md#target-sites) · [ADR 65](../../../../docs/adr/65-mission-pacing.md)

const site = (label: string, x: number, z: number): Waypoint => ({ label, position: [x, 0, z] });
export const strikeSites = {
  depot: site('Gorge depot', 390, -1810),
  table: site('Table bunkers', 1500, -3000),
  airfield: site('North Field', -1900, -4150),
  needles: site('Needles battery', -4300, -2950),
  yards: site('Millbridge yards', 120, 1400),
} as const;
export type StrikeSite = keyof typeof strikeSites;

/** How many objective units each site fields. Its guns come in addition. */
export type StrikeLayout = Record<StrikeSite, number>;
/** The single Theater strike of the 6 December playtest. The pacing test replays it to calibrate its crew model. */
export const playtestLayout: StrikeLayout = { depot: 12, table: 8, airfield: 9, needles: 6, yards: 8 };
/** Sized so a crew like the playtest's finishes each strike in 10–15 minutes (ADR 65, `tests/mission-pacing.test.ts`). */
export const strikeLayout: StrikeLayout = { depot: 8, table: 5, airfield: 8, needles: 5, yards: 4 };

const siteObjectives: Record<StrikeSite, SiteObjective> = {
  depot: { groups: ['depot'], noun: 'depot stores', achieved: 'depot' },
  table: { groups: ['table'], noun: 'bunkers', achieved: 'table' },
  airfield: { groups: ['airfield'], noun: 'aircraft and fuel', achieved: 'airfield' },
  needles: { groups: ['needles'], noun: 'guns and patrols', achieved: 'needles', secondary: true },
  yards: { groups: ['yards'], noun: 'trucks', achieved: 'yards', secondary: true },
};

const yardLoop: Vec3[] = [];
for (let lap = 0; lap < 8; lap++) yardLoop.push([128, 0, 1272], [256, 0, 1272], [256, 0, 1528], [128, 0, 1528]);

function addSite(list: UnitList, id: StrikeSite, count: number) {
  if (id === 'depot') {
    // The depot lies along the Gorge floor, where only a pass along the Gorge keeps it in view. AA covers it from both
    // shoulders. Every fourth store is armored.
    for (let i = 0; i < count; i++) {
      list.add('depot', i % 4 === 3 ? 'armored' : 'unarmored', clear(395 + (i % 2 ? 22 : -22), -1810 + (i - (count - 1) / 2) * 28));
    }
    list.add('depot-aa', 'armored', clear(-60, -1790), { behavior: { kind: 'aa' } });
    list.add('depot-aa', 'armored', clear(850, -1840), { behavior: { kind: 'aa' } });
  } else if (id === 'table') {
    // Bunkers on the Table's top, hidden from anything below its rim. AA on the rim.
    for (const [x, z] of around(1500, -3000, 270, count, 0.3)) list.add('table', 'bunker', clear(x, z));
    for (const [x, z] of around(1500, -3000, 620, 2, 1.1)) list.add('table-aa', 'armored', clear(x, z), { behavior: { kind: 'aa' } });
  } else if (id === 'airfield') {
    // North Field: parked aircraft and fuel on the apron beside the runway, among hangars and revetments.
    for (let i = 0; i < count; i++) {
      const fuel = i % 3 === 2;
      list.add('airfield', fuel ? 'bunker' : 'unarmored', clear(-1900 + (i % 2 ? 75 : -75), -4150 + (i - (count - 1) / 2) * 70),
        fuel ? {} : { model: 'parked' });
    }
    for (const [x, z] of [[-2250, -4150], [-1550, -4150], [-1900, -4620]] as const) {
      list.add('airfield-aa', 'armored', clear(x, z), { behavior: { kind: 'aa' } });
    }
  } else if (id === 'needles') {
    // The Needles battery: guns among the pillars, and a patrol circling one of them.
    for (const [x, z] of around(-4300, -2950, 300, count, 0.5)) list.add('needles', 'armored', clear(x, z));
    const pillar: Vec3 = [-4240, 0, -2880];
    for (let i = 0; i < 2; i++) {
      list.add('needles', 'vehicle', clear(pillar[0] + 60, pillar[2]),
        { behavior: { kind: 'orbit', center: pillar, radius: 60, speed: 7, phase: i * Math.PI } });
    }
  } else {
    // The Millbridge yards: trucks parked at street corners and a column looping the blocks east of the river.
    const parked = [[192, 1336], [256, 1464], [192, 1592], [320, 1272]] as const;
    for (const [x, z] of parked.slice(0, Math.ceil(count / 2))) list.add('yards', 'vehicle', clear(x, z, 4));
    for (let i = 0; i < Math.floor(count / 2); i++) {
      list.add('yards', 'vehicle', yardLoop[0], { behavior: { kind: 'route', route: 'yard-loop', speed: 6, offset: -i * 16 } });
    }
  }
}

/** A strike's data with the sites it fights over: the primaries in waypoint order, then the optional bonus sites. */
export interface StrikeMission extends TheaterData {
  primaries: readonly StrikeSite[];
  secondaries: readonly StrikeSite[];
}

export function strikeStage(left: readonly string[]) { return 'strike-' + left.join('-'); }

/** Builds a strike from its sites. One stage per set of primaries still standing, so the waypoints lead to what is left. */
export function strikeMission(primaries: readonly StrikeSite[], secondaries: readonly StrikeSite[],
  layout: StrikeLayout = strikeLayout): StrikeMission {
  const list = new UnitList();
  const sites = [...primaries, ...secondaries];
  for (const id of sites) addSite(list, id, layout[id]);
  const stages: TheaterData['stages'] = {};
  for (let mask = 1; mask < 1 << primaries.length; mask++) {
    const left = primaries.filter((_, i) => mask & (1 << i));
    stages[strikeStage(left)] = {
      text: primaries.length === 1 ? `Destroy the ${siteObjectives[left[0]].noun} at ${strikeSites[left[0]].label}` :
        `Destroy the primary sites · ${left.length} left`,
      waypoints: left.map(id => strikeSites[id]),
      trackSites: Object.fromEntries(left.map(id => [id, strikeSites[id]])),
    };
  }
  return {
    primaries, secondaries,
    units: list.units,
    groups: list.groups(Object.fromEntries(sites.flatMap(id => [[id, id], [`${id}-aa`, id]]))),
    sites: Object.fromEntries(sites.map(id => [id, strikeSites[id]])),
    siteObjectives: Object.fromEntries(sites.map(id => [id, siteObjectives[id]])),
    routes: sites.includes('yards') ? { 'yard-loop': yardLoop } : {},
    zones: {},
    airfields: {},
    stages,
    objectives: Object.fromEntries(sites.map(id => [id, primaries.includes(id) ? 'primary' : 'secondary'] as const)),
  };
}

export const theaterStrike = strikeMission(['depot', 'table'], ['yards']);
export const northFieldRaid = strikeMission(['airfield'], ['needles']);
