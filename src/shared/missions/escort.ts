import { SIM_HZ } from '../flight.ts';
import type { TheaterData, Unit } from './theater/types.ts';
import type { Vec3 } from '../flight-math.ts';

// Convoy escort on Starter Island ([ADR 89](../../../docs/adr/89-islands-training.md)): the haulers drive up the west
// side, round the north end of the runway and down to the hangars, and three waves of gun trucks cut them off.

export const escortApproach: Vec3 = [-110, 62, 480];

const convoy: Vec3[] = [
  [-235, 0, 330], [-233, 0, -300], [-170, 0, -395], [-60, 0, -430], [15, 0, -420], [60, 0, -375], [60, 0, -40],
];
export const convoyStart = convoy[0], convoyEnd = convoy[convoy.length - 1];
const convoySpeed = 8;
const convoyLength = convoy.slice(1).reduce((sum, [x, , z], i) => sum + Math.hypot(x - convoy[i][0], z - convoy[i][2]), 0);
/** Ticks the convoy takes from end to end. */
export const escortDuration = Math.ceil(convoyLength / convoySpeed * SIM_HZ);

/**
 * Route Assist's laps, flown to the left so the Portside gunner faces the trucks: once round the west wave, once round
 * the north one, then round the east one until the haulers are home. Timed for the Portside's cruise.
 */
export const escortRoute: readonly Vec3[] = ([
  [-110, 60], [-180, -200], [-400, -300], [-620, -200], [-700, 0], [-620, 210], [-400, 300], [-180, 200], [-60, 0],
  [30, -230], [90, -500], [10, -710], [-200, -790], [-410, -710], [-490, -500], [-410, -290], [-200, -200],
  [0, -70], [170, 30], [380, -60], [460, -260], [380, -460], [170, -550],
  // The haulers are home. One wide lap back to the start.
  [-100, -610], [-350, -560], [-560, -400], [-690, -170], [-690, 90], [-560, 300], [-330, 380], [-150, 270],
] as const).map(([x, z]) => [x, 62, z]);

/**
 * Each wave drives to the road ahead of the convoy, parks, and fires while the haulers pass. `at` is how far along the
 * convoy is when the wave sets out, in metres. A gun truck left alone costs the convoy about a sixth of its health.
 */
const waves = [
  { id: 'west', label: 'West scouts', at: 20, waypoint: [-310, 0, 10], from: [-520, 0, -40],
    stops: [[-312, 28], [-304, -12]] },
  { id: 'north', label: 'North scouts', at: 540, waypoint: [-125, 0, -500], from: [-300, 0, -610],
    stops: [[-150, -496], [-104, -508]] },
  { id: 'east', label: 'East scouts', at: 890, waypoint: [135, 0, -225], from: [330, 0, -430],
    stops: [[132, -262], [140, -225], [134, -188]] },
] as const satisfies readonly { id: string; label: string; at: number; waypoint: Vec3; from: Vec3; stops: readonly (readonly [number, number])[] }[];

/** When each wave sets out, as a share of the convoy's trip. */
export const escortWaves = waves.map(({ id, at }) => ({ id, progress: at / convoyLength }));

const routes: Record<string, Vec3[]> = { convoy };
const units: Unit[] = waves.flatMap(({ id: group, from: [x, y, z], stops }) => stops.map(([sx, sz], index): Unit => {
  const id = `${group}-${index + 1}`;
  // Side by side at the start, so they never drive through each other.
  routes[id] = [[x, y, z + (index - 1) * 14], [sx, 0, sz]];
  return { id, group, kind: 'vehicle', model: 'gun-truck', position: routes[id][0], health: 24, points: 100,
    behavior: { kind: 'route', route: id, speed: 22, offset: 0 },
    attack: { asset: 'convoy', range: 125, damage: 2, interval: 90 } };
}));

const sites = Object.fromEntries(waves.map(({ id, label, waypoint }) => [id, { label, position: waypoint }]));

export const islandEscortTheater: TheaterData = {
  units, routes, sites, zones: {}, airfields: {},
  groups: Object.fromEntries(waves.map(({ id }) => [id, { site: id }])),
  siteObjectives: Object.fromEntries(waves.map(({ id }) => [id, { groups: [id], noun: 'gun trucks' }])),
  assets: { convoy: { label: 'Convoy', health: 100, position: convoyStart, route: { route: 'convoy', speed: convoySpeed } } },
  stages: { escort: { text: 'Protect the convoy on its way to the hangars', hud: 'Stay with the convoy', waypoints: [], trackSites: sites } },
  objectives: { rescued: 'primary' },
};
