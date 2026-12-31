import { Group, Mesh, MeshBasicMaterial, Vector3, type BufferGeometry, type Object3D } from '@iwsdk/core';
import type { MapId } from '../../../shared/maps.ts';
import type { Archetype } from '../../../shared/aircraft.ts';
import { mission, type Activity } from '../../../shared/missions/catalog.ts';
import { placeIds, places as regions, type PlaceId } from '../../../shared/missions/places.ts';
import { box, brass, drum, fuse, group, matte, moving, pi, ring, slab } from '../dispatch/parts.ts';
import type { Sheet } from '../dispatch/print.ts';
import { deskHeight, plate } from '../dispatch/relief-model.ts';
import { Relief } from '../dispatch/relief.ts';
import { mapTray } from './bench.ts';
import { Cap, crewed, glows, green, letters, seats, spot, word } from './fittings.ts';
import { Key, Slide } from './hands.ts';
import type { DeskState, Refusal, Site, Toy } from './state.ts';
import { pegGrip, Thing, toyGrip, type Bench } from './things.ts';
import { missionToy, peg, places, yellow } from './toys.ts';

// The map on the dispatch desk (ADR 98): a round board with a toy on it for each mission. The Islands are on one side
// and Hollow Coast on the other, and a tab at its edge turns it over.

/** The board's half width and half depth. */
export const half = { x: 0.285, z: 0.195 };
const across = half.x / plate.x,
  deep = half.z / plate.z,
  high = 0.8;
const sides: Record<PlaceId, { map: MapId; zoom: number }> = { islands: { map: 'island', zoom: 1.32 }, 'hollow-coast': { map: 'hollow-coast', zoom: 1 } };
/** The crew's toy, and two one-seaters side by side, from wingtip to wingtip. */
const span = 0.15,
  pair = 0.125;
/** Seconds to wait for the server before a toy goes back. */
const patience = 1.5;
/** How near a carried toy has to be to a mission: across the board, and above it. */
const near = { across: 0.062, above: 0.17 };

/** Keeps the part of a relief that lies inside the round tray. */
function crop(root: Object3D, tray: Object3D) {
  const corner = new Vector3();
  root.updateWorldMatrix(true, true);
  tray.updateWorldMatrix(true, false);
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const {
      index,
      attributes: { position },
    } = part.geometry as BufferGeometry;
    if (!index) return;
    const inside = Array.from({ length: position.count }, (_, i) => {
      tray.worldToLocal(part.localToWorld(corner.fromBufferAttribute(position, i)));
      return Math.hypot(corner.x / half.x, corner.z / half.z) < 0.985;
    });
    const kept: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (corners.every((n) => inside[n])) kept.push(...corners);
    }
    part.geometry.setIndex(kept);
  });
}

/** The ground of one region, inside a tray that it is not yet stretched in. */
export function land(parent: Group, tray: Object3D, place: PlaceId) {
  const root = moving(group(parent, 0, 0.002, 0)),
    { map, zoom } = sides[place];
  root.scale.set(across * zoom, high, deep * zoom);
  const relief = new Relief(root);
  relief.show(map);
  relief.runway.visible = false;
  crop(root, tray);
}

/** Where a mission's toy stands on the tray. */
export function standing(id: Activity, place: PlaceId, out: Vector3) {
  const { map, zoom } = sides[place],
    [x, z] = places[mission(id).veteran ?? id] ?? [0, 0];
  return out.set(x * across, 0.003 + Math.max(0.012, deskHeight(map, x / zoom, z / zoom)) * high, z * deep);
}

interface Face {
  root: Group;
  toys: Group;
  key: string;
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
  private readonly tokenSpot: Group;
  private readonly ghostSpot: Group;
  private body = new Group();
  private chairs: Group[] = [];
  private seat = 0;
  private swell = 0;
  private mine?: Toy;
  private expected?: { thing: Thing; left: number; done(): void };
  private readonly board: Group;
  private readonly faces = new Map<PlaceId, Face>();
  private readonly plate: Sheet;
  private readonly halo: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly hint: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly tab: Slide;
  private readonly tabTop: Group;
  private readonly names: Record<PlaceId, Mesh>;
  private readonly switchCap: Cap;
  private readonly switchKey: Key;
  private place: PlaceId = 'islands';
  private sites: readonly Site[] = [];
  private title = '';
  private planned?: Activity;
  private offered?: Activity;
  private reading?: Activity;
  private stood = '';
  private readonly from = new Vector3();

  constructor(bench: Bench) {
    const { ring: desk, print, hands, rules, act } = bench;
    this.bench = bench;
    this.tray = mapTray(desk, half);
    this.board = moving(group(this.tray));
    const floor = group(this.tray);
    drum(floor, half.x + 0.004, 0.006, 0x183f41, 0, -0.004, 0, half.x + 0.004, 72).scale.z = half.z / half.x;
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
    this.token = new Thing(bench, 'crew', 0.07, toyGrip, this.tokenSpot, { moved: (at) => this.hover(at), dropped: (at) => this.shift(at, this.token) });
    this.ghost = new Thing(bench, 'suggestion', 0.07, toyGrip, this.ghostSpot, {
      moved: (at) => this.hover(at),
      dropped: (at) => {
        const site = this.over(at);
        if (site) return this.shift(at, this.ghost);
        this.leave(at);
        rules.withdraw();
        act();
      },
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
    const me = new Group();
    peg(me, yellow, 0, 0, 0, span * 5.4);
    fuse(me);
    this.pilot.fill(me);

    const front = group(this.tray, 0, 0.012, half.z + 0.024);
    front.rotation.x = 0.3;
    slab(front, 0.25, 0.01, 0.046, 0.009, brass);
    slab(front, 0.242, 0.004, 0.039, 0.006, matte(0x173840), 0, 0.006);
    this.plate = print.sheet(front, 0.234, 0.034, 700, 0, 0.0088, 0);

    // The tab stands at the right of the board, and is drawn over to the left like a page.
    this.tabTop = moving(group(this.tray));
    slab(this.tabTop, 0.036, 0.012, 0.09, 0.008, yellow, 0, 0.006, 0);
    slab(this.tabTop, 0.028, 0.003, 0.08, 0.005, matte(0x173840), 0, 0.0125, 0);
    fuse(this.tabTop);
    const name = (place: PlaceId) => {
      const mesh = word(this.tabTop, regions[place].label.toUpperCase(), 0.078, 0.02, '#ffd35c', 0, 0.0148, 0);
      mesh.rotation.set(-pi / 2, 0, -pi / 2);
      return mesh;
    };
    this.names = { islands: name('islands'), 'hollow-coast': name('hollow-coast') };
    const start = new Vector3(half.x + 0.034, 0.012, 0.03),
      end = new Vector3(0.03 - half.x, 0.012, 0.03);
    this.tab = hands.add(
      new Slide('turn the map', 0.06, spot(this.tray, desk, start.x, start.y, start.z), spot(this.tray, desk, end.x, end.y, end.z), (out) => {
        if (!out) return;
        this.tab.reset();
        rules.pull();
        act();
      }),
    );
    this.tab.glow = glows(this.tabTop);

    const corner = group(this.tray, 0.235, -0.012, 0.178);
    corner.rotation.y = 0.62;
    this.switchCap = new Cap(corner, 0, 0, 0.074, 0.026, ['VETERAN']);
    this.switchKey = hands.add(
      new Key('veteran', 0.074, 0.026, () => {
        rules.veteran(!this.dark);
        act();
      }).settle(group(this.switchCap.root, 0, Cap.high - Key.travel, 0), desk),
    );
    this.switchKey.glow = this.switchCap.glow;
    fuse(this.switchCap.root);
  }

  private dark = false;
  private turning = false;
  /** The toys stand up once their map is in place. */
  private risen = 1;

  /** The other map, made the first time it is wanted. */
  private next() {
    const other = placeIds[(placeIds.indexOf(this.place) + 1) % placeIds.length],
      face = this.face(other);
    // Its toys are not known until it is in place.
    face.toys.visible = false;
    return face.root;
  }
  private stretch(root: Group, left: number, right: number) {
    root.scale.x = Math.max(0.001, (right - left) / (2 * half.x));
    // Narrower from front to back as well, so it stays inside the round tray.
    root.scale.z = Math.sqrt(root.scale.x);
    root.position.x = (left + right) / 2;
  }

  private face(place: PlaceId): Face {
    const known = this.faces.get(place);
    if (known) return known;
    const root = moving(group(this.board)),
      face = { root, toys: moving(group(root)), key: '' };
    land(root, this.tray, place);
    this.faces.set(place, face);
    return face;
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
    const { place, sites } = map,
      face = this.face(place);
    this.place = place;
    this.sites = sites;
    this.dark = Boolean(map.veteran);
    for (const [other, { root }] of this.faces) root.visible = other === place;
    this.fill(face, place, sites);
    if (!face.toys.visible) {
      face.toys.visible = true;
      this.risen = 0;
    }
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
      if (solid) {
        this.build(solid.solid!);
        standing(solid.id, place, this.tokenSpot.position).y += 0.062;
      }
      if (ghost) {
        this.ghost.fill(crewed(ghost.ghost!.toys, span, ghost.ghost!.by));
        standing(ghost.id, place, this.ghostSpot.position).y += ghost === solid ? 0.125 : 0.062;
      }
      // Whatever a hand has just put down becomes the toy that stands there.
      const next = ghost?.ghost!.by === 'me' ? this.ghost : solid ? this.token : undefined;
      if (landed && landed !== next && landed !== this.pilot) next?.follow(landed);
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
    this.names.islands.visible = place !== 'islands';
    this.names['hollow-coast'].visible = place === 'islands';
    this.tab.on = this.tabTop.visible = map.more;
    this.switchCap.root.visible = this.switchKey.on = map.veteran !== undefined;
    this.switchCap.show('VETERAN', 0xff6b4a, this.dark);
    this.read(this.reading);
  }

  /** Makes the crew's toy. This player's pilot is a thing of its own in a shared aircraft, and can change seats. */
  private build(toys: readonly Toy[]) {
    this.mine = toys.find(({ crew }) => crew.includes('me')) ?? toys[0];
    const { plane, crew } = this.mine,
      shared = crew.length > 1 && crew.includes('me');
    this.seat = shared ? crew.indexOf('me') : 0;
    const model = crewed(shared ? [{ plane, crew: crew.map((who) => (who === 'me' ? undefined : who)) }] : toys, toys.length > 1 ? pair : span);
    this.body = moving(new Group());
    this.body.add(model);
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
  /** The aircraft in the player's hand, taken off the map. */
  get holding() {
    return this.token.carry.carried || this.ghost.carry.carried ? this.mine?.plane : undefined;
  }
  expects(thing: Thing) {
    return this.expected?.thing === thing;
  }
  private settled() {
    const { expected } = this;
    this.expected = undefined;
    expected?.done();
  }

  /** Where a toy stands on each mission of this map, for the emulated hands of the tests. */
  targets(add: (name: string, at: Vector3, normal: Vector3) => void) {
    for (const { id } of this.sites)
      add(`desk/on ${id}`, this.bench.ring.worldToLocal(this.tray.localToWorld(standing(id, this.place, new Vector3()))), new Vector3(0, 1, 0));
  }

  /** The mission a toy at `room`, a place in the room, is over. */
  private over(room: Vector3): Site | undefined {
    if (this.tab.travel > 0.02) return undefined;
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
    const text = (id ? mission(id).label : this.title).toUpperCase();
    this.plate.draw(text, (c, w, h) => letters(c, text, w / 2, h * 0.54, h * 0.8, id ? '#ffbc5e' : '#fff0c8', w * 0.96));
  }

  update(now: number, dt: number, travel: number) {
    if (this.expected && (this.expected.left -= dt) < 0) {
      this.settled();
      this.bench.act();
    }
    const turn = this.tab.travel;
    // The next map is drawn across from the right behind its tab, and squeezes this one away to the left.
    const seam = half.x * (1 - 2 * turn),
      next = turn ? this.next() : undefined;
    this.stretch(this.face(this.place).root, -half.x, seam);
    if (next) {
      next.visible = true;
      this.stretch(next, seam, half.x);
    }
    if (!turn && this.turning) for (const [place, { root }] of this.faces) root.visible = place === this.place;
    this.turning = turn > 0;
    if (this.risen < 1) {
      this.risen = Math.min(1, this.risen + dt / 0.35);
      const left = 1 - this.risen;
      this.face(this.place).toys.scale.y = Math.max(0.001, 1 - left * left * left);
    }
    const flat = Math.max(0.001, 1 - turn * 4);
    this.tokenSpot.scale.setScalar(flat);
    this.ghostSpot.scale.setScalar(flat);
    // The aircraft swells while its pilot is in the hand, so the two seats are easy to tell apart.
    this.swell += ((this.pilot.carry.carried ? 1 : 0) - this.swell) * (1 - Math.exp(-12 * dt));
    this.body.scale.setScalar(1 + 1.3 * this.swell);
    this.token.update(dt);
    this.ghost.update(dt);
    this.pilot.update(dt);
    this.tabTop.position.set(half.x + 0.034 - (2 * half.x + 0.004) * turn, 0.006 + Math.min(0.05, turn * 0.4), 0.03);
    this.halo.scale.setScalar(flat);
    if (this.hint.visible) this.hint.scale.setScalar(flat * (1 + 0.07 * Math.sin(now / 260)));
    this.switchCap.press(this.switchKey.depth, travel);
  }
}
