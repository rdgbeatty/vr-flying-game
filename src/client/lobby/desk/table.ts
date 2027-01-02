import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type CanvasTexture, type Object3D } from '@iwsdk/core';
import type { MapId } from '../../../shared/maps.ts';
import type { Archetype } from '../../../shared/aircraft.ts';
import { mission, type Activity } from '../../../shared/missions/catalog.ts';
import { missionPlace, type PlaceId } from '../../../shared/missions/places.ts';
import { box, brass, drum, fuse, group, matte, moving, pi, ring, slab, texture } from '../dispatch/parts.ts';
import { deskHeight, plate } from '../dispatch/relief-model.ts';
import { relief } from '../dispatch/relief.ts';
import { mapTray } from './bench.ts';
import { paper, roll } from './charts.ts';
import { crewed, green, letters, seats, spot } from './fittings.ts';
import type { Chart, DeskState, Refusal, Site, Toy } from './state.ts';
import { pegGrip, Thing, toyGrip, type Bench, type Pose } from './things.ts';
import { missionToy, peg, places, yellow } from './toys.ts';

// The map on the dispatch desk (ADR 98): a round board with a toy on it for each mission. Another map, laid on it by hand,
// unrolls over the one that is there.

/** The board's half width and half depth. */
export const half = { x: 0.315, z: 0.212 };
const across = half.x / plate.x,
  deep = half.z / plate.z,
  high = 0.8;
const sides: Record<PlaceId, { map: MapId; zoom: number }> = { islands: { map: 'island', zoom: 1.32 }, 'hollow-coast': { map: 'hollow-coast', zoom: 1 } };
/** The crew's toy, and two one-seaters side by side, from wingtip to wingtip. */
const span = 0.15,
  pair = 0.125;
/** Seconds a map takes to unroll. */
const unrolling = 0.75;
/** Seconds to wait for the server before a toy goes back. */
const patience = 1.5;
/** How near a carried toy has to be to a mission: across the board, and above it. */
const near = { across: 0.062, above: 0.17 };

/** How much room a mission's toy needs on the board, from its middle. */
const stand = 0.046;
/** The ground of one region, as wide as the tray. */
export function land(parent: Group, place: PlaceId) {
  const { map, zoom } = sides[place],
    root = relief({
      map,
      zoom,
      sites: (Object.keys(places) as Activity[]).filter((id) => missionPlace(id) === place).map((id) => places[id]!.map((v) => v / zoom) as [number, number]),
      clear: stand / (across * zoom),
    });
  root.position.y = 0.002;
  root.scale.set(across * zoom, high, deep * zoom);
  parent.add(root);
  return root;
}

/** Where a mission's toy stands on the tray. */
export function standing(id: Activity, place: PlaceId, out: Vector3) {
  const { map, zoom } = sides[place],
    [x, z] = places[mission(id).veteran ?? id] ?? [0, 0];
  return out.set(x * across, 0.003 + Math.max(0.012, deskHeight(map, x / zoom, z / zoom)) * high, z * deep);
}

interface Face {
  root: Group;
  ground: Object3D;
  toys: Group;
  key: string;
}

/**
 * The name under the map. It changes as a toy passes over the missions, so it has a small picture of its own: sending the
 * shared one to the graphics chip each time would be a stumble.
 */
class Plate {
  private readonly map: CanvasTexture = texture(704, 102, () => {});
  private stamp = '';

  constructor(parent: Object3D, w: number, d: number, y: number) {
    const face = moving(new Mesh(new PlaneGeometry(w, d), new MeshBasicMaterial({ map: this.map, transparent: true, depthWrite: false })));
    face.rotation.x = -pi / 2;
    face.position.y = y;
    parent.add(face);
  }

  read(text: string, color: string) {
    if (this.stamp === text + color) return;
    this.stamp = text + color;
    const { width: w, height: h } = this.map.image as HTMLCanvasElement, ink = (this.map.image as HTMLCanvasElement).getContext('2d')!;
    ink.clearRect(0, 0, w, h);
    letters(ink, text, w / 2, h * 0.54, h * 0.8, color, w * 0.96);
    this.map.needsUpdate = true;
  }
}

export class Table {
  readonly tray: Group;
  /** Where a toy waits after it has been put on the map, until the server agrees. */
  readonly landing: Group;
  private readonly bench: Bench;
  /** The crew's aircraft, a suggestion's ghost, and this player's own pilot in a shared aircraft. */
  private readonly token: Thing;
  private readonly ghost: Thing;
  private readonly pilot: Thing;
  /** The toy aircraft that a hand can take off the map. */
  readonly toys: readonly Thing[];
  private readonly tokenSpot: Group;
  private readonly ghostSpot: Group;
  private body = new Group();
  private chairs: Group[] = [];
  private seat = 0;
  private swell = 0;
  private mine?: Toy;
  /** The wingman's toy beside this player's own. It stays on the map while this player's flies there from the shelf. */
  private wing?: Group;
  private apart = false;
  /** The aircraft that this player's own suggestion has. */
  private suggested?: Archetype;
  /** Which aircraft stood on the map before the last change, and where. */
  private readonly before = [this.nowhere(), this.nowhere()];
  private expected?: { thing: Thing; left: number; done(): void };
  private readonly board: Group;
  private readonly faces = new Map<Chart, Face>();
  private readonly plate: Plate;
  private readonly halo: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly hint: Mesh<BufferGeometry, MeshBasicMaterial>;
  /** The edge lights up while a map is held over it. */
  private readonly rim: Mesh;
  /** The map being laid down, rolled up as far as it has not come yet. */
  private readonly roller: Group;
  /** Where the map that was there is rolled up again. */
  readonly edge: Group;
  private place: PlaceId = 'islands';
  private chart?: Chart;
  private old?: Face;
  private unrolled = 1;
  private sites: readonly Site[] = [];
  private title = '';
  private planned?: Activity;
  private offered?: Activity;
  private reading?: Activity;
  private stood = '';
  private readonly from = new Vector3();

  constructor(bench: Bench) {
    const { ring: desk, rules, act } = bench;
    this.bench = bench;
    this.tray = mapTray(desk, half);
    this.board = moving(group(this.tray));
    const floor = group(this.tray);
    drum(floor, half.x + 0.004, 0.006, 0x1286a8, 0, -0.004, 0, half.x + 0.004, 72).scale.z = half.z / half.x;
    const circle = (color: number) => {
      const mesh = moving(ring(this.board, 0.039, 0.0026, new MeshBasicMaterial({ color })));
      mesh.visible = false;
      return mesh as Mesh<BufferGeometry, MeshBasicMaterial>;
    };
    this.halo = circle(green);
    this.hint = circle(0xffe27a);
    const spots = [0, 1, 2].map(() => {
      const g = moving(group(this.tray));
      g.rotation.set(-0.12, pi + 0.3, 0, 'YXZ');
      return g;
    });
    [this.tokenSpot, this.ghostSpot, this.landing] = spots;
    this.token = new Thing(bench, 'crew', 0.07, toyGrip, this.tokenSpot, {
      moved: (at) => this.hover(at),
      dropped: (at) => this.shift(at, this.token),
      thrown: () => this.point(undefined),
      over: (at) => Boolean(this.over(at)),
      lost: () => this.point(undefined),
    });
    this.ghost = new Thing(bench, 'suggestion', 0.07, toyGrip, this.ghostSpot, {
      moved: (at) => this.hover(at),
      dropped: (at) => {
        const site = this.over(at);
        if (site) return this.shift(at, this.ghost);
        this.leave(at);
        rules.withdraw();
        act();
      },
      lost: () => this.point(undefined),
    });
    this.pilot = new Thing(bench, 'pilot', 0.032, pegGrip, this.tokenSpot, {
      dropped: (at) => {
        const next = this.nearest(at);
        if (next === this.seat) return;
        const refused = rules.sit(next ? 'gunner' : 'pilot');
        if (!refused) this.expected = { thing: this.pilot, left: patience, done() {} };
        act(refused);
        return refused ? undefined : this.chairs[next];
      },
    });
    this.toys = [this.token, this.ghost];
    const me = new Group();
    peg(me, yellow, 0, 0, 0, span * 5.4);
    fuse(me);
    this.pilot.fill(me);

    const front = group(this.tray, 0, 0.012, half.z + 0.024);
    front.rotation.x = 0.3;
    slab(front, 0.25, 0.01, 0.046, 0.009, brass);
    slab(front, 0.242, 0.004, 0.039, 0.006, matte(0x173840), 0, 0.006);
    this.plate = new Plate(front, 0.234, 0.034, 0.0088);

    this.rim = moving(ring(this.tray, half.x + 0.008, 0.0062, new MeshBasicMaterial({ color: green }), 0, 0.005));
    this.rim.scale.y = half.z / half.x;
    this.roller = moving(group(this.tray));
    drum(this.roller, roll.r, 1, paper, 0, 0, 0, roll.r, 20).rotation.x = pi / 2;
    fuse(this.roller);
    this.rim.visible = this.roller.visible = false;
    this.edge = moving(group(this.tray, 0.02 - half.x, 0.03, 0));
  }

  private dark = false;
  /** The toys stand up once their map is in place. */
  private risen = 1;

  /** Makes the other maps before they are wanted. */
  prepare() {
    for (const chart of ['islands', 'hollow-coast', 'veteran'] as const) if (!this.faces.has(chart)) this.face(chart).root.visible = false;
  }

  /** A map is coming down. */
  get rolling() { return this.unrolled < 1; }
  /** A map has lain here before the one that is here now. */
  get met() { return Boolean(this.old); }

  /** Whether something at `room` is over the table. */
  under(room: Vector3) {
    this.tray.worldToLocal(this.bench.room.localToWorld(this.from.copy(room)));
    const { x, y, z } = this.from;
    return y > -0.06 && y < 0.3 && Math.hypot(x / half.x, z / half.z) < 1.08;
  }
  offer(over: boolean) { this.rim.visible = over; }

  private stretch(root: Group, left: number, right: number) {
    root.scale.x = Math.max(0.001, (right - left) / (2 * half.x));
    // Narrower from front to back as well, so it stays inside the round tray.
    root.scale.z = Math.sqrt(root.scale.x);
    root.position.x = (left + right) / 2;
  }

  private face(chart: Chart): Face {
    const known = this.faces.get(chart);
    if (known) return known;
    const root = moving(group(this.board)),
      face = { root, toys: moving(group(root)), key: '' };
    // The Veteran map is the same country.
    if (chart === 'veteran') root.add(this.face('hollow-coast').ground.clone());
    const ground = chart === 'veteran' ? root.children.at(-1)! : land(root, chart);
    const made = { ...face, ground };
    this.faces.set(chart, made);
    return made;
  }

  private fill(face: Face, place: PlaceId, sites: readonly Site[]) {
    const key = JSON.stringify(sites.map(({ id, open, done }) => [id, open, done]));
    if (key !== face.key) {
      face.key = key;
      face.toys.clear();
      for (const { id, open, done } of sites) {
        const g = group(face.toys);
        standing(id, place, g.position);
        g.scale.setScalar(1.22);
        drum(g, 0.036, 0.003, !open ? 0xd8ad78 : this.dark ? 0x7a1f1c : 0xe9cf92, 0, -0.0005, 0, 0.036, 28).scale.z = 0.8;
        missionToy(g, id, open);
        if (!done) continue;
        drum(g, 0.001, 0.05, brass, 0.03, 0.025, -0.012);
        box(g, 0.02, 0.011, 0.001, 0xffcd47, 0.04, 0.045, -0.012);
      }
      fuse(face.toys);
    }
  }

  show({ map }: DeskState) {
    const { place, chart, sites } = map,
      face = this.face(chart);
    this.remember(this.before[0], this.token, this.mine?.plane);
    this.remember(this.before[1], this.ghost, this.suggested);
    if (this.chart && chart !== this.chart) {
      // One that is still coming down is there at once.
      this.old = this.face(this.chart);
      this.unrolled = 0;
      this.risen = 0;
    }
    this.chart = chart;
    this.place = place;
    this.sites = sites;
    this.dark = chart === 'veteran';
    for (const other of this.faces.values()) other.root.visible = other === face || (this.rolling && other === this.old);
    this.fill(face, place, sites);
    const next = sites.find((site) => site.next);
    this.hint.visible = Boolean(next);
    if (next) standing(next.id, place, this.hint.position).y += 0.002;
    this.title = map.title;

    // The toys are only made again when what stands on the map has changed.
    const solid = sites.find((site) => site.solid),
      ghost = sites.find((site) => site.ghost);
    this.planned = solid?.id;
    this.offered = ghost?.id;
    const stood = JSON.stringify([solid?.id, solid?.solid, ghost?.id, ghost?.ghost]);
    if (stood !== this.stood) {
      this.stood = stood;
      const landed = this.expected?.thing;
      this.settled();
      this.suggested = ghost?.ghost!.by === 'me' ? ghost.ghost!.toys[0].plane : undefined;
      if (solid) {
        this.build(solid.solid!);
        standing(solid.id, place, this.tokenSpot.position).y += 0.062;
      }
      if (ghost) {
        this.ghost.fill(crewed(ghost.ghost!.toys, span, ghost.ghost!.by));
        this.ghost.plane = ghost.ghost!.toys[0].plane;
        standing(ghost.id, place, this.ghostSpot.position).y += ghost === solid ? 0.125 : 0.062;
      }
      // Whatever a hand has just put down becomes the toy that stands there.
      const next = ghost?.ghost!.by === 'me' ? this.ghost : solid ? this.token : undefined;
      if (landed && landed !== next && landed !== this.pilot) next?.follow(landed, this.landing);
    }
    this.token.node.visible = Boolean(solid);
    this.token.carry.on = Boolean(solid && this.mine);
    this.pilot.node.visible = this.pilot.carry.on = Boolean(solid && this.chairs.length);
    this.ghost.node.visible = Boolean(ghost);
    this.ghost.carry.on = ghost?.ghost!.by === 'me';
    if (!this.expected) {
      this.token.rest(this.tokenSpot);
      this.ghost.rest(this.ghostSpot);
      if (this.chairs.length) this.pilot.rest(this.chairs[this.seat], true);
    }
    this.read(this.reading);
  }

  private nowhere(): { plane?: Archetype } & Pose {
    return { at: new Vector3(), turn: new Quaternion() };
  }
  private remember(was: { plane?: Archetype } & Pose, thing: Thing, plane?: Archetype) {
    was.plane = thing.node.visible ? plane : undefined;
    if (was.plane) thing.pose(was);
  }

  /** Whether the player's own `plane` stands on the map that is on the table, and so not on the shelf. */
  has(plane: Archetype) {
    return (this.planned !== undefined && this.mine?.plane === plane) || this.suggested === plane;
  }
  /** Where `plane` stood on the map until just now. */
  left(plane: Archetype): Pose | undefined {
    return this.before.find((was) => was.plane === plane);
  }
  /** `plane` has left the shelf, where `thing` was, for the map. */
  receive(plane: Archetype, thing: Thing) {
    const crews = this.planned !== undefined && this.mine?.plane === plane;
    (crews ? this.token : this.ghost).follow(thing, this.landing);
    if (!crews || !this.wing) return;
    this.tokenSpot.add(this.wing);
    this.apart = true;
  }
  /** Keeps the crew's toy out of sight, because it is still on the shelf until this map has unrolled. */
  wait() {
    this.token.node.visible = this.token.carry.on = this.pilot.carry.on = false;
  }
  /** Sends `thing`, a toy that has been touched on the shelf, to the planned mission, if that is on this map. */
  call(plane: Archetype, thing: Thing, done: () => void) {
    if (this.planned === undefined || this.rolling || this.mine?.plane === plane) return;
    this.land(this.planned, thing, done);
    thing.rest(this.landing);
  }

  /** Makes the crew's toy. This player's pilot is a thing of its own in a shared aircraft, and can change seats. */
  private build(toys: readonly Toy[]) {
    const last = this.mine?.plane;
    this.mine = toys.find(({ crew }) => crew.includes('me')) ?? toys[0];
    this.token.plane = this.mine.plane;
    // A hand that holds the crew's toy lets go of it when it becomes another aircraft.
    if (last !== this.mine.plane) this.bench.hands.free(this.token.carry);
    const { plane, crew } = this.mine,
      shared = crew.length > 1 && crew.includes('me');
    this.seat = shared ? crew.indexOf('me') : 0;
    const i = toys.indexOf(this.mine),
      two = toys.length > 1;
    const model = two ? crewed(toys, pair, undefined, i) : crewed(shared ? [{ plane, crew: crew.map((who) => (who === 'me' ? undefined : who)) }] : toys, span);
    this.wing?.removeFromParent();
    this.wing = two ? crewed(toys, pair, undefined, 1 - i) : undefined;
    this.apart = false;
    this.body = moving(new Group());
    this.body.add(model);
    if (this.wing) this.body.add(this.wing);
    this.chairs = shared ? seats[plane].map(([x, y, z]) => moving(group(this.body, x * span, (y - 0.05) * span, z * span))) : [];
    this.token.fill(this.body);
    if (shared) this.pilot.rest(this.chairs[this.seat], true);
  }

  /** The seat nearest to a pilot let go at `room`. */
  private nearest(room: Vector3) {
    let best = 0,
      least = Infinity;
    this.chairs.forEach((chair, i) => {
      const distance = this.bench.room.worldToLocal(chair.getWorldPosition(this.from)).distanceTo(room);
      if (distance < least) {
        least = distance;
        best = i;
      }
    });
    return best;
  }

  /** The crew's toy, or the player's own ghost, is put down. */
  private shift(at: Vector3, thing: Thing) {
    const site = this.leave(at),
      here = thing === this.ghost ? this.offered : this.planned;
    if (!site || site.id === here) return;
    const refused = this.refuses(site) ?? this.bench.rules.move(site.id);
    if (!refused) this.land(site.id, thing);
    this.bench.act(refused);
    return refused ? undefined : this.landing;
  }

  /** A friend's suggestion is taken up with the aircraft that they suggested, whatever is in the hand. */
  private refuses(site: Site, plane = this.mine?.plane): Refusal | undefined {
    return plane && !(site.ghost?.by === 'friend') ? this.bench.rules.test(plane, site.id) : undefined;
  }

  /** Lights the mission under a toy in the hand, and says at once if it cannot go there. */
  hover(at: Vector3, plane?: Archetype) {
    const site = this.over(at),
      refused = site && (plane ? this.bench.rules.test(plane, site.id) : site.id === this.planned ? undefined : this.refuses(site));
    this.point(site, Boolean(refused));
    if (refused) this.bench.warn(refused);
  }
  /** The mission under a toy as the hand lets it go. */
  leave(at: Vector3) {
    this.point(undefined);
    return this.over(at);
  }

  /** Keeps `thing` on a mission until the server agrees, and puts it back if it does not. */
  land(id: Activity, thing: Thing, done = () => {}) {
    standing(id, this.place, this.landing.position).y += 0.062;
    this.expected = { thing, left: patience, done };
  }
  /** Whether `plane` is already the player's aircraft on a mission. Then `thing`, just put down there, becomes that toy. */
  meets(id: Activity, plane: Archetype, thing: Thing) {
    if (id !== this.planned || plane !== this.mine?.plane || this.expected) return false;
    this.token.follow(thing);
    return true;
  }
  /** The aircraft in the player's hand, taken off the map. */
  get holding() {
    return this.toys.find(({ carry }) => carry.carried)?.plane;
  }
  expects(thing: Thing) {
    return this.expected?.thing === thing;
  }
  private settled() {
    const { expected } = this;
    this.expected = undefined;
    expected?.done();
  }

  /** Where a toy stands on each mission of this map, and a shared aircraft's seats, for the emulated hands of the tests. */
  targets(add: (name: string, at: Vector3, normal: Vector3) => void) {
    for (const { id } of this.sites)
      add(`desk/on ${id}`, this.bench.ring.worldToLocal(this.tray.localToWorld(standing(id, this.place, new Vector3()))), new Vector3(0, 1, 0));
    add('desk/on map', this.bench.ring.worldToLocal(this.tray.localToWorld(new Vector3(0, 0.03, 0))), new Vector3(0, 1, 0));
    this.chairs.forEach((chair, i) => add(`desk/on seat ${i}`, spot(chair, this.bench.ring), new Vector3(0, 1, 0)));
  }

  /** The mission a toy at `room`, a place in the room, is over. */
  over(room: Vector3): Site | undefined {
    if (this.rolling) return undefined;
    this.tray.worldToLocal(this.bench.room.localToWorld(this.from.copy(room)));
    let found: Site | undefined,
      best = near.across;
    if (this.from.y < -0.03 || this.from.y > near.above) return undefined;
    for (const site of this.sites) {
      const [x, z] = places[mission(site.id).veteran ?? site.id] ?? [9, 9],
        distance = Math.hypot(x * across - this.from.x, z * deep - this.from.z);
      if (distance < best) {
        best = distance;
        found = site;
      }
    }
    return found;
  }

  /** A green ring where the toy can go and a red one where it cannot, and the mission's name on the plate. */
  private point(site: Site | undefined, refused = false) {
    this.halo.visible = Boolean(site);
    if (site) {
      standing(site.id, this.place, this.halo.position).y += 0.003;
      this.halo.material.color.set(refused ? 0xff5a3c : green);
    }
    this.read(site?.id);
  }

  private read(id: Activity | undefined) {
    this.reading = id;
    this.plate.read((id ? mission(id).label : this.title).toUpperCase(), id ? '#ffbc5e' : '#fff0c8');
  }

  /** The new map comes down from the right behind its roll, and the old one is pushed away to the left. */
  private unroll(dt: number) {
    const { old, roller } = this, face = this.face(this.chart!);
    this.unrolled = Math.min(1, this.unrolled + dt / unrolling);
    const t = this.unrolled, seam = half.x * (1 - 2 * t * t * (3 - 2 * t));
    roller.visible = old!.root.visible = this.rolling;
    this.stretch(old!.root, -half.x, this.rolling ? seam : half.x);
    this.stretch(face.root, this.rolling ? seam : -half.x, half.x);
    roller.position.set(seam, 0.03, 0);
    roller.rotation.z = -seam / roll.r;
    // The player's aircraft may have been waiting on the shelf for it.
    if (!this.rolling) this.bench.act();
    roller.scale.z = 2 * half.z * Math.sqrt(Math.max(0.02, 1 - (seam / half.x) ** 2));
  }

  update(now: number, dt: number) {
    if (this.expected && (this.expected.left -= dt) < 0) {
      this.settled();
      this.bench.act();
    }
    if (this.rolling) this.unroll(dt);
    else if (this.risen < 1) this.risen = Math.min(1, this.risen + dt / 0.35);
    const left = 1 - this.risen, flat = Math.max(0.001, 1 - left * left * left);
    this.face(this.chart!).toys.scale.y = flat;
    this.tokenSpot.scale.setScalar(flat);
    this.ghostSpot.scale.setScalar(flat);
    // The aircraft swells while its pilot is in the hand, so the two seats are easy to tell apart.
    this.swell += ((this.pilot.carry.carried ? 1 : 0) - this.swell) * (1 - Math.exp(-12 * dt));
    this.body.scale.setScalar(1 + 1.3 * this.swell);
    this.token.update(dt);
    if (this.apart && (this.token.resting || this.token.carry.carried)) {
      this.apart = false;
      this.body.add(this.wing!);
    }
    this.ghost.update(dt);
    this.pilot.update(dt);
    this.halo.scale.setScalar(flat);
    if (this.hint.visible) this.hint.scale.setScalar(flat * (1 + 0.07 * Math.sin(now / 260)));
  }
}
