import type { Vec3 } from '../../flight-math.ts';
import { catmull, hollowCoastGround, hollowCoastLandform, slotPoints } from '../../terrain/hollow-coast.ts';
import {
  armoredTruck, around, clear, hardenedBunker, heavyFlak, hiddenFlak, lightFlak, mobileFlak, road, UnitList,
} from './places.ts';
import type { TheaterData, Waypoint, Zone } from './types.ts';

// The valley run (task 9.8): the one mission that punishes flying high (owner decision 4). The crew runs the Slot from
// its mouth to the relay in the bowl at its north end. Above the canyon rim for more than about 3 seconds, the crew is
// seen and the relay starts to drive away; if it escapes, the mission fails. Afterwards the crew flies back down the Slot.

/**
 * The Slot's centre line, and the rim height beside each sample: the lower of the two mesa edges 200 m out. The North
 * Road's side canyon into the bowl is not a gap in the rim.
 */
const centre = catmull(slotPoints, 8);
const rims = centre.map(([x, z], i) => {
  const [ax, az] = centre[Math.max(0, i - 1)], [bx, bz] = centre[Math.min(centre.length - 1, i + 1)];
  const length = Math.hypot(bx - ax, bz - az);
  const nx = -(bz - az) / length * 200, nz = (bx - ax) / length * 200;
  return Math.min(hollowCoastLandform(x + nx, z + nz), hollowCoastLandform(x - nx, z - nz));
});

function nearestSample(x: number, z: number) {
  let best = 0, nearest = Infinity;
  for (let i = 0; i < centre.length; i++) {
    const distance = (centre[i][0] - x) ** 2 + (centre[i][1] - z) ** 2;
    if (distance < nearest) { nearest = distance; best = i; }
  }
  return best;
}

/** The rim height in metres beside the Slot sample nearest (x, z). Allocation-free, for the HUD band. */
export const slotRim = (x: number, z: number) => rims[nearestSample(x, z)];
/** Metres from (x, z) to the Slot's centre line. */
export function slotDistance(x: number, z: number) {
  const [a, b] = centre[nearestSample(x, z)];
  return Math.hypot(a - x, b - z);
}
/** An aircraft that has never come this near the Slot is too far off for the relay to notice. */
export const sightDistance = 600;
/** Seconds above the rim before the relay sees the crew. */
export const seenSeconds = 3;
/** Climbing this far above the rim counts; skimming the edge does not. */
export const rimMargin = 15;

/** Checkpoints at the bends, then the bowl. Each zone sits low in the canyon. */
const bends = [8, 16, 24, 32, 40, 48].map(i => centre[i]);
const checkpoint = ([x, z]: readonly [number, number], label: string): Waypoint =>
  ({ label, position: [x, hollowCoastGround(x, z) + 90, z] });
const checkpoints = bends.map((point, i) => checkpoint(point, `Bend ${i + 1}`));
const bowl: Waypoint = { label: 'Slot relay', position: [3800, 180, -3600] };
const mouth: Waypoint = { label: 'Slot mouth', position: [3050, 170, 2150] };
const home: Waypoint = { label: 'Ridge Strip', position: [1700, 150, 2650] };
export const valleyCheckpoints = checkpoints.length;
/** Where a crew that ran the whole canyon unseen goes back to. */
export const slotEnd: Waypoint = { ...checkpoints[checkpoints.length - 1], label: 'the end of the Slot' };

const escape: Vec3[] = road('North Road', [3800, -3600], [1600, -4120]);
const bowlRoad = road('North Road', [3800, -3600], [2800, -3854]);

function standardUnits() {
  const list = new UnitList();
  // The relay: command trucks in the bowl, with guards and AA. Seen, they drive west along the North Road.
  for (const [x, z] of around(3800, -3600, 40, 3)) list.add('relay', 'vehicle', clear(x, z), { health: 48, points: 20 });
  for (let i = 0; i < 3; i++) {
    list.add('relay-escape', 'vehicle', escape[0], { health: 48, points: 20,
      behavior: { kind: 'route', route: 'escape', speed: 13, offset: -i * 14 } });
  }
  for (const [x, z] of around(3800, -3600, 130, 4, 0.4)) list.add('guards', 'armored', clear(x, z));
  for (const [x, z] of around(3800, -3600, 260, 2, 0.9)) list.add('bowl-aa', 'armored', clear(x, z), lightFlak);
  // Listening posts on the canyon floor at three bends, which only a crew inside the Slot can hit.
  for (const i of [16, 32, 44]) {
    const [x, z] = centre[i];
    for (let k = 0; k < 2; k++) list.add('posts', 'unarmored', clear(x + (k ? 18 : -18), z));
  }
  // Pickets on the mesa above the bends, which can only see the crew once it climbs out.
  for (const i of [12, 28, 44]) {
    const [x, z] = centre[i];
    list.add('pickets', 'armored', clear(x + 260, z), lightFlak);
  }
  return list;
}

/**
 * Veteran (ADR 64): the relay rides in armored trucks with a hardened bunker beside them, and drives off faster. Heavy flak
 * on the mesa makes climbing out of the Slot far worse than being seen, a gun hides on the canyon floor, and another
 * patrols the road out of the bowl.
 */
function veteranUnits() {
  const list = new UnitList();
  for (const [x, z] of around(3800, -3600, 60, 3, 0.8)) list.add('relay', 'armored', clear(x, z), { ...armoredTruck, points: 20 });
  list.add('relay', 'bunker', clear(3860, -3700, 14), hardenedBunker);
  for (let i = 0; i < 3; i++) {
    list.add('relay-escape', 'armored', escape[0], { ...armoredTruck, points: 20,
      behavior: { kind: 'route', route: 'escape', speed: 15, offset: -i * 16 } });
  }
  for (const [x, z] of around(3800, -3600, 170, 4, 0.1)) list.add('guards', 'armored', clear(x, z), armoredTruck);
  list.add('bowl-aa', 'armored', bowlRoad[0], mobileFlak('bowl-road', [0.15, 0.5, 1]));
  list.add('bowl-aa', 'armored', clear(3980, -3420), hiddenFlak);
  for (const i of [12, 24, 36, 46]) {
    const [x, z] = centre[i];
    for (let k = 0; k < 2; k++) list.add('posts', 'unarmored', clear(x + (k ? 20 : -20), z));
  }
  const [hx, hz] = centre[28], [ax, az] = centre[40];
  list.add('pickets', 'armored', clear(hx + 420, hz), heavyFlak);
  list.add('pickets', 'armored', clear(ax + 14, az + 30), hiddenFlak);
  return list;
}

const zones: Record<string, Zone> = { mouth: { center: mouth.position, radius: 260 }, home: { center: home.position, radius: 400 } };
checkpoints.forEach(({ position }, i) => { zones[`bend-${i}`] = { center: position, radius: 230 }; });
zones.bowl = { center: bowl.position, radius: 320 };

const escapingRelay: Waypoint = { label: 'Relay', position: escape[escape.length - 1] };
const stages: TheaterData['stages'] = {
  ingress: { text: 'Fly to the Slot mouth', waypoints: [mouth] },
  strike: { text: 'Destroy the relay', waypoints: [bowl], trackSites: { relay: bowl } },
  escape: { text: 'Seen! Stop the relay', waypoints: [escapingRelay], trackSites: { relay: escapingRelay } },
  exfil: { text: 'Land at Ridge Strip', waypoints: [home] },
};
checkpoints.forEach((_, i) => {
  stages[`run-${i}`] = { text: `Below the rim · bend ${i + 1}/${checkpoints.length}`,
    waypoints: [...checkpoints.slice(i), bowl] };
});
stages[`run-${checkpoints.length}`] = { text: 'Below the rim to the relay', waypoints: [bowl] };

const valley = (list: UnitList, routes: TheaterData['routes'], trucks: string): TheaterData => ({
  units: list.units,
  groups: list.groups({ relay: 'relay', 'relay-escape': 'relay', guards: 'relay', 'bowl-aa': 'relay', posts: 'slot', pickets: 'slot' }),
  sites: { relay: bowl, slot: { label: 'The Slot', position: [3300, 0, -600] } },
  siteObjectives: {
    relay: { groups: ['relay', 'relay-escape'], noun: trucks, achieved: 'relay' },
    slot: { groups: ['posts'], noun: 'listening posts', achieved: 'posts', secondary: true, closesAt: 'relay' },
  },
  routes,
  zones,
  airfields: {},
  stages,
  objectives: { unseen: 'secondary', posts: 'secondary', relay: 'primary', home: 'primary' },
  defeat: 'The Relay Got Away',
});

export const valleyRun = valley(standardUnits(), { escape }, 'command trucks');
export const veteranValleyRun = valley(veteranUnits(), { escape, 'bowl-road': bowlRoad }, 'trucks and bunker');
