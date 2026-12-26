import type { Vec3 } from '../flight-math.ts';
import { airstrip } from '../runway.ts';
import { lightFlak } from './theater/places.ts';
import type { Stage, TheaterData, Unit, Waypoint } from './theater/types.ts';

// The Islands' training ([ADR 89](../../../docs/adr/89-islands-training.md)): six short missions on Starter Island, flown
// in order, that each add one skill. `server/mission-runtime/scripts/lessons.ts` chooses the stage, and so the tip.
// A tip fits the glare shield at full size: 32 characters.

type Spot = readonly [x: number, z: number];
interface Cluster { id: string; label: string; at: Spot; trucks: readonly Spot[]; armored?: readonly Spot[] }

/** One round from any gun stops a plain truck. */
const truckHealth = 12;
/** Six rounds: four at half damage while the armor holds, then two. */
const armoredHealth = 48;

const ground = ([x, z]: Spot): Vec3 => [x, 0, z];

/** Trucks in clusters, each its own site, with the waypoint on the closest one that still has trucks. */
function lesson(clusters: readonly Cluster[], stages: Record<string, Omit<Stage, 'waypoints'> & { gate?: Waypoint }>,
  guns: readonly Spot[] = []): TheaterData {
  const units: Unit[] = clusters.flatMap(({ id, at: [x, z], trucks, armored = [] }) => [
    ...trucks.map(([dx, dz], index): Unit => ({ id: `${id}-${index + 1}`, group: id, kind: 'vehicle', position: [x + dx, 0, z + dz],
      health: truckHealth, points: 25, behavior: { kind: 'hold' } })),
    ...armored.map(([dx, dz], index): Unit => ({ id: `${id}-armored-${index + 1}`, group: id, kind: 'armored', model: 'armored-truck',
      position: [x + dx, 0, z + dz], health: armoredHealth, points: 75, behavior: { kind: 'hold' } })),
  ]);
  guns.forEach((at, index) => units.push({ id: `flak-${index + 1}`, group: 'guns', kind: 'armored', position: ground(at),
    health: armoredHealth, points: 100, ...lightFlak }));
  const sites = Object.fromEntries(clusters.map(({ id, label, at }) => [id, { label, position: ground(at) }]));
  return {
    units, routes: {}, zones: {}, airfields: {},
    groups: Object.fromEntries([...clusters.map(({ id }) => [id, { site: id }]), ...(guns.length ? [['guns', { site: 'guns' }]] : [])]),
    sites: { ...sites, ...(guns.length ? { guns: { label: 'Flak gun', position: ground(guns[0]) } } : {}) },
    siteObjectives: {
      ...Object.fromEntries(clusters.map(({ id }) => [id, { groups: [id], noun: 'trucks' }])),
      ...(guns.length ? { guns: { groups: ['guns'], noun: 'flak gun', secondary: true as const } } : {}),
    },
    // A stage with a gate leads there instead of to the trucks.
    stages: Object.fromEntries(Object.entries(stages).map(([id, { gate, ...stage }]) =>
      [id, { ...stage, waypoints: gate ? [gate] : [], ...(gate ? {} : { trackSites: sites }) }])),
    objectives: { cleared: 'primary' },
  };
}

/** A loose group about 50 m wide and 40 m deep: too wide for one burst, so the nose has to move between trucks. */
const loose: readonly Spot[] = [[-24, 4], [-12, -14], [-10, 14], [2, -2], [4, 20], [13, -18], [16, 8], [26, -6]];
/** Every truck within 10 m of the middle, so a bomb 19 m off still takes them all. */
const tightSix: readonly Spot[] = [[0, 0], [8, 3], [-8, 3], [5, -7], [-5, -7], [0, 9]];
const tightFive: readonly Spot[] = [[0, 0], [8, 4], [-8, 4], [5, -7], [-5, -7]];

/** 1. Point the nose and fire: a line of trucks dead ahead. */
export const firstStrike = lesson([
  { id: 'line', label: 'Truck line', at: [-63, -290], trucks: [[0, 75], [0, 45], [0, 15], [0, -15], [0, -45], [0, -75]] },
], {
  aim: { text: 'Put the nose on the first truck and hold the trigger. One hit stops each truck.', tip: 'Nose on the first truck and fire' },
  walk: { text: 'Ease the nose up to walk your fire along the line', tip: 'Ease up: walk fire down the line' },
  again: { text: 'Turn back for the trucks that are left', tip: 'Turn back for the rest' },
});

/** 2. Turn onto a target off to one side, then move the nose between trucks with the rudder. */
export const lineUp = lesson([{ id: 'cluster', label: 'Truck park', at: [-233, -110], trucks: loose }], {
  turn: { text: 'Turn toward the trucks early, then level the wings before you shoot', tip: 'Turn early, then wings level' },
  kick: { text: 'Kick the nose from truck to truck with the rudder', tip: 'Kick the nose: {rudder}' },
});

/** 3. The same, with trucks that take a steady burst. */
export const timeOnTarget = lesson([
  { id: 'cluster', label: 'Mixed trucks', at: [230, -60], trucks: [loose[0], loose[2], loose[3], loose[5], loose[7]],
    armored: [[-12, -16], [6, 18], [18, 6]] },
], {
  turn: { text: 'The grey trucks are armored and take six hits. Pick one before you dive.', tip: 'Grey is armored: pick one early' },
  hold: { text: 'Hold the ring green on one armored truck until it goes', tip: 'Armor: hold the ring green' },
  sweep: { text: 'The armor is gone. One hit stops each truck that is left.', tip: 'Armor gone: sweep up the rest' },
});

const rearm: Waypoint = { label: 'Land to rearm', position: [airstrip.x, 0, airstrip.z] };
/** For a crew that has dropped every bomb. The runway refills them in ten seconds. */
const bombsGone = {
  choice: { text: 'Bombs gone. Gun down the trucks that are left, or land on the runway to rearm.', tip: 'Bombs gone: gun them or rearm', gate: rearm },
  empty: { text: 'Out of ammunition. Land on the runway and stop to rearm.', tip: 'Out of ammo: land to rearm', gate: rearm },
  guns: { text: 'One hit stops each truck. Kick the nose along the group.', tip: 'One hit each: gun the group' },
};

/** 4. Buy bombs, then put one on each tightly packed group. One bomb is spare. */
export const firstBombs = lesson([
  { id: 'near', label: 'Near group', at: [-63, -200], trucks: tightSix },
  { id: 'far', label: 'Far group', at: [-60, -640], trucks: tightSix },
  { id: 'east', label: 'East group', at: [230, -60], trucks: tightSix },
], {
  dive: { text: 'Dive at the group. One bomb takes them all.', tip: 'Dive at the group' },
  drop: { text: 'Put the ring on the middle of the group, then drop', tip: 'Ring on group, {bomb}' },
  ...bombsGone,
});

/** 5. A few trucks under one flak gun. The gun is optional. */
export const firstFlak = lesson([
  { id: 'west', label: 'West trucks', at: [-120, -610], trucks: [[-13, 4], [0, -5], [13, 6]] },
  { id: 'north', label: 'North trucks', at: [60, -680], trucks: [[-13, -4], [0, 6], [13, -3]] },
], {
  approach: { text: 'Flak aims where you are heading. Keep turning and it misses.', tip: 'Flak aims ahead: keep turning' },
  attack: { text: 'Hit the trucks, then turn away hard. The gun is optional.', tip: 'Hit the trucks, then turn away' },
}, [[-28, -655]]);

/** 6. More groups than bombs: gun the last ones, or land and rearm. */
export const bombOrRearm = lesson(([
  ['Runway group', [-63, -230]], ['South-west group', [-233, 60]], ['West group', [-420, -130]], ['North-west group', [-180, -580]],
  ['North group', [60, -640]], ['North-east group', [230, -430]], ['East group', [230, -60]],
] as const).map(([label, at], index) => ({ id: `group-${index + 1}`, label, at, trucks: tightFive })), {
  bomb: { text: 'Seven groups and four bombs. Spend one bomb on each group.', tip: 'One bomb for each group' },
  ...bombsGone,
});
