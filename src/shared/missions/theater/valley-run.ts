import type { Vec3 } from '../../flight-math.ts';
import { catmull, hollowCoastGround, hollowCoastLandform, slotPoints } from '../../terrain/hollow-coast.ts';
import { around, clear, road, UnitList } from './places.ts';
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

/** The rim height in metres beside the Slot sample nearest (x, z). Allocation-free, for the HUD band. */
export function slotRim(x: number, z: number) {
  let best = 0, nearest = Infinity;
  for (let i = 0; i < centre.length; i++) {
    const distance = (centre[i][0] - x) ** 2 + (centre[i][1] - z) ** 2;
    if (distance < nearest) { nearest = distance; best = i; }
  }
  return rims[best];
}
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

const list = new UnitList();
// The relay: command trucks in the bowl, with guards and AA. Seen, they drive west along the North Road.
for (const [x, z] of around(3800, -3600, 40, 3)) list.add('relay', 'vehicle', clear(x, z), { health: 48, points: 20 });
const escape: Vec3[] = road('North Road', [3800, -3600], [1600, -4120]);
for (let i = 0; i < 3; i++) {
  list.add('relay-escape', 'vehicle', escape[0], { health: 48, points: 20,
    behavior: { kind: 'route', route: 'escape', speed: 13, offset: -i * 14 } });
}
for (const [x, z] of around(3800, -3600, 130, 4, 0.4)) list.add('guards', 'armored', clear(x, z));
for (const [x, z] of around(3800, -3600, 260, 2, 0.9)) list.add('bowl-aa', 'armored', clear(x, z), { behavior: { kind: 'aa' } });
// Listening posts on the canyon floor at three bends, which only a crew inside the Slot can hit.
for (const i of [16, 32, 44]) {
  const [x, z] = centre[i];
  for (let k = 0; k < 2; k++) list.add('posts', 'unarmored', clear(x + (k ? 18 : -18), z));
}
// Pickets on the mesa above the bends, which can only see the crew once it climbs out.
for (const i of [12, 28, 44]) {
  const [x, z] = centre[i];
  list.add('pickets', 'armored', clear(x + 260, z), { behavior: { kind: 'aa' } });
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

export const valleyRun: TheaterData = {
  units: list.units,
  groups: list.groups({ relay: 'relay', 'relay-escape': 'relay', guards: 'relay', 'bowl-aa': 'relay', posts: 'slot', pickets: 'slot' }),
  sites: { relay: bowl, slot: { label: 'The Slot', position: [3300, 0, -600] } },
  siteObjectives: {
    relay: { groups: ['relay', 'relay-escape'], noun: 'command trucks', achieved: 'relay' },
    slot: { groups: ['posts'], noun: 'listening posts', achieved: 'posts', secondary: true, closesAt: 'relay' },
  },
  routes: { escape },
  zones,
  airfields: {},
  stages,
  objectives: { unseen: 'secondary', posts: 'secondary', relay: 'primary', home: 'primary' },
};
