import type { Archetype } from '../../../shared/aircraft.ts';
import { SIM_HZ } from '../../../shared/flight.ts';
import { mission, missionBlocker, type Activity } from '../../../shared/missions/catalog.ts';
import { missionPlace, placeIds } from '../../../shared/missions/places.ts';
import {
  arcadeAircraft, arcadeMissions, crewedAircraft, defaultPlan, missionOpen, nextMission, ownsAircraft,
  sharedCrew, withMission, type FlightPlan, type RoomMode,
} from '../../../shared/missions/plan.ts';
import { clearedMissions, items, type Item } from '../../../shared/progression.ts';
import type { GameListing, Snapshot } from '../../../shared/protocol.ts';
import type { ClientSession } from '../../session.ts';
import { crewItemsSeen, gameFull, missionRequest, statusText } from '../lobby-text.ts';
import type { DeskRules, DeskState, Drawer, OtherDesk, Radio, Refusal, Shelf, Toy, Who } from './state.ts';

const planes: Archetype[] = ['trainer', 'swift', 'bulwark', 'helicopter', 'fortress', 'bomber'];
const standard = arcadeMissions.filter(id => !mission(id).veteran);
const maps = new Map(placeIds.map(place => [place, standard.filter(id => missionPlace(id) === place)]));
const veterans = new Map<Activity, Activity>();
for (const id of arcadeMissions) {
  const base = mission(id).veteran;
  if (base) veterans.set(base, id);
}
const veteranIds = [...veterans.values()];
const closedMessage = 'The host closed the game.';
const fittings = new Map<Drawer['holds'], Item[]>();
for (const item of Object.keys(items) as Item[]) {
  const definition = items[item];
  if (definition.kind === 'aircraft') continue;
  const holds = item === 'rockets' ? 'helicopter' : 'aircraft' in definition ? definition.aircraft : definition.kind === 'upgrade' ? 'upgrades' : 'weapons';
  if (!fittings.has(holds)) fittings.set(holds, []);
  fittings.get(holds)!.push(item);
}
const requires: Partial<Record<Item, Item>> = { 'laser-range': 'designator', 'glide-range': 'glide' };

function toy(plane: Archetype, pilot: Who, gunner: Who = 'open'): Toy {
  return { plane, crew: crewedAircraft(plane) ? [pilot, gunner] : [pilot] };
}

export class Rules implements DeskRules {
  private readonly session: ClientSession;
  private readonly mode: RoomMode;
  private draft: FlightPlan;
  private gunner = false;
  private previous?: Snapshot;
  private opening?: { plan: FlightPlan; forward: boolean; waiting?: 'plan' | 'seat' };
  /** What the player asked for, until the server agrees. Snapshots already on their way still show the old answer. */
  private asked?: { ready: boolean; until: number };
  private listing?: boolean;
  private leaving = false;
  private sure = false;
  private closed = false;
  private needle = 0;
  private held?: Archetype;
  private tray?: Item;
  // A purchase replies with a replacement profile or an error.
  private buying?: ClientSession['profile'];
  private chosen = false;
  private sheet = placeIds[0];
  private advanced = false;

  constructor(session: ClientSession, practice: boolean) {
    this.session = session;
    this.mode = practice ? 'sandbox' : 'arcade';
    this.draft = defaultPlan(this.mode);
    this.sync();
  }

  private get practice() { return this.mode === 'sandbox'; }
  private get plan() { return this.session.snapshot?.plan ?? this.draft; }
  private get plane() {
    return this.plan.aircraft[this.session.reservation?.aircraftId === 'orange' ? 1 : 0] ?? this.plan.aircraft[0];
  }
  private get role(): DeskState['role'] {
    const { snapshot, hosting } = this.session;
    if (!snapshot || (!snapshot.listed && snapshot.players === 1)) return 'alone';
    return hosting ? 'host' : 'guest';
  }
  private get busy(): Refusal | undefined {
    const { online, requestPending, code, snapshot } = this.session;
    if (!online) return 'OFFLINE';
    if (requestPending || this.opening || this.listing !== undefined || this.leaving || this.buying ||
      (code && snapshot?.phase !== 'briefing')) return 'WAIT';
  }
  get browsing() { return this.role === 'alone' && !this.busy; }

  private verb() {
    this.sure = this.closed = false;
  }

  private follow(id: Activity) {
    this.sheet = missionPlace(id);
    this.advanced = Boolean(mission(id).veteran);
  }

  sync() {
    const { session, previous } = this;
    const { snapshot, profile, notice, progressMessage, online, code, requestPending } = session;
    this.previous = snapshot;
    if (this.tray && profile?.owned.includes(this.tray)) this.tray = undefined;
    if (!online || progressMessage || notice || profile !== this.buying) this.buying = undefined;
    if (!snapshot || snapshot.players < 2) this.sure = false;
    if (!snapshot || Boolean(snapshot.listed) === this.listing || notice) this.listing = undefined;
    if (!snapshot || notice) this.leaving = false;
    const { asked } = this;
    if (asked && (!snapshot || notice || snapshot.tick > asked.until || Boolean(session.reservation?.ready) === asked.ready)) this.asked = undefined;
    if (!snapshot && previous) {
      this.closed = notice === closedMessage;
      const id = this.draft.mission;
      if (!this.practice && (!missionOpen(id, clearedMissions(profile)) || !ownsAircraft(this.plane, profile?.owned ?? []))) {
        this.draft = defaultPlan(this.mode);
      }
      this.gunner = false;
      this.follow(this.plan.mission);
    }
    if (snapshot && snapshot !== previous) {
      // A departing wingman keeps their own aircraft.
      this.draft = { mission: snapshot.plan.mission, aircraft: [this.plane] };
      if (previous?.plan.mission !== snapshot.plan.mission) this.follow(snapshot.plan.mission);
    }

    // Welcome precedes the first snapshot. The server must also confirm a changed plan before a claim or ready.
    const pending = this.opening;
    if (!pending) return;
    if (!online || (!requestPending && !code) || (pending.waiting && notice)) {
      this.opening = undefined;
      return;
    }
    if (!snapshot) return;
    if (!session.hosting || snapshot.phase !== 'briefing') {
      this.opening = undefined;
      return;
    }

    // A guest can join a listed room before the plan arrives. The room supplies the wingman's aircraft.
    const { plan } = snapshot;
    if (plan.mission !== pending.plan.mission || plan.aircraft[0] !== pending.plan.aircraft[0]) {
      if (!pending.waiting) {
        pending.waiting = 'plan';
        session.setPlan(pending.plan);
      }
      return;
    }
    if (this.gunner && sharedCrew(snapshot.plan) && session.reservation?.role === 'pilot') {
      const seat = snapshot.seats.find(s => s.role === 'observer');
      if (seat && !seat.occupant) {
        if (pending.waiting !== 'seat') {
          pending.waiting = 'seat';
          session.claim(seat.id);
        }
        return;
      }
    }
    this.gunner = false;
    this.opening = undefined;
    if (pending.forward && snapshot.players === 1) this.throttle(true);
  }

  private create(forward: boolean) {
    this.opening = { plan: this.draft, forward };
    this.session.create(this.mode, !forward);
  }

  throttle(forward: boolean): Refusal | undefined {
    this.verb();
    const { session } = this, { snapshot, playerId, reservation } = session;
    if (!forward && this.opening) {
      this.opening.forward = false;
      return;
    }
    // Pulling back must still stop a countdown while another action is in flight.
    if (this.busy && (forward || !snapshot || !session.online)) return this.busy;
    if (!snapshot) {
      if (forward) this.create(true);
      return;
    }
    if (forward && playerId && snapshot.buyers?.includes(playerId)) return 'BUY FIRST';
    if (!reservation || (forward && (snapshot.issue || snapshot.buyers?.length))) return 'WAIT';
    if ((this.asked?.ready ?? Boolean(reservation.ready)) !== forward) {
      this.asked = { ready: forward, until: snapshot.tick + 1.5 * SIM_HZ };
      session.setReady(forward);
    }
  }

  private open(id: Activity, cleared = clearedMissions(this.session.profile)) {
    return this.practice || missionOpen(id, cleared) || Boolean(this.session.snapshot?.crewMissions?.includes(id));
  }

  test(plane: Archetype, on: Activity): Refusal | undefined {
    const { snapshot, hosting } = this.session;
    const blocked = this.busy;
    if (blocked) return blocked;
    if (!this.open(on)) return 'LOCKED';
    if (!this.practice && !ownsAircraft(plane, crewItemsSeen(this.session))) return 'NOT YOURS';
    if (missionBlocker(on, plane)) return 'WRONG AIRCRAFT';
    if (snapshot && !hosting && on === this.plan.mission && (sharedCrew(this.plan) || crewedAircraft(plane))) return 'HOST ONLY';
  }

  place(plane: Archetype, on: Activity): Refusal | undefined {
    this.verb();
    const refusal = this.test(plane, on);
    if (refusal) return refusal;
    this.chosen = true;
    const { session } = this, { snapshot } = session;
    const plan = { mission: on, aircraft: [plane] };
    if (!snapshot) {
      this.draft = plan;
      if (!crewedAircraft(plane)) this.gunner = false;
      this.follow(on);
    } else if (on === snapshot.plan.mission) {
      if (plane !== this.plane) session.setAircraft(plane);
    } else if (session.hosting) session.setPlan(plan);
    else session.suggest(plan);
  }

  move(on: Activity): Refusal | undefined {
    const { session } = this, { snapshot } = session;
    const offer = snapshot?.suggestion?.plan;
    if (session.hosting && offer?.mission === on && !this.test(offer.aircraft[0], on)) return this.place(offer.aircraft[0], on);
    const base = !session.hosting && offer ? offer : { mission: this.plan.mission, aircraft: [this.plane] };
    const request = session.hosting ? missionRequest(session, on) :
      withMission(base, on, this.mode, session.profile?.owned ?? [], crewItemsSeen(session));
    return this.place(request?.aircraft[0] ?? this.plane, on);
  }

  withdraw() {
    this.verb();
    if (!this.busy && this.session.playerId && this.session.snapshot?.suggestion?.by === this.session.playerId) {
      this.session.suggest(null);
    }
  }

  hold(plane: Archetype | undefined) { this.verb(); this.held = plane; }

  sit(seat: 'pilot' | 'gunner'): Refusal | undefined {
    this.verb();
    const blocked = this.busy;
    if (blocked) return blocked;
    if (!sharedCrew(this.plan)) return 'WRONG AIRCRAFT';
    const { session } = this;
    if (!session.snapshot) {
      this.gunner = seat === 'gunner';
      return;
    }
    const target = session.snapshot.seats.find(s => s.role === (seat === 'pilot' ? 'pilot' : 'observer'));
    if (!target || (!this.practice && !session.profile)) return 'WAIT';
    if (target !== session.reservation) session.claim(target.id);
  }

  pull() {
    this.verb();
    this.sheet = placeIds[(placeIds.indexOf(this.sheet) + 1) % placeIds.length];
  }

  private switchAvailable(cleared = clearedMissions(this.session.profile)) {
    return this.sheet !== 'islands' && veteranIds.some(id => this.open(id, cleared));
  }

  veteran(on: boolean) {
    this.verb();
    this.advanced = on && this.switchAvailable();
    // The plan goes with the switch where the other version is open, so its toy stays on the map.
    const { mission: id } = this.plan, twin = this.advanced ? veterans.get(id) : mission(id).veteran;
    if (twin && this.role !== 'guest' && this.open(twin)) this.move(twin);
  }

  private toys(): Toy[] {
    const { snapshot, playerId } = this.session;
    if (!snapshot) return [this.gunner ? toy(this.plane, 'open', 'me') : toy(this.plane, 'me')];
    const who = (role: 'pilot' | 'observer', index: number): Who => {
      const id = snapshot.seats.find(s => s.role === role && s.aircraftId === (index ? 'orange' : 'blue'))?.occupant;
      return !id ? 'open' : id === playerId ? 'me' : 'friend';
    };
    return this.plan.aircraft.map((plane, i) => toy(plane, who('pilot', i), who('observer', i)));
  }

  private map(toys: Toy[]): DeskState['map'] {
    const { profile, snapshot, playerId } = this.session;
    const cleared = clearedMissions(profile), current = this.plan.mission;
    const veteran = this.switchAvailable(cleared) ? this.advanced : undefined;
    const next = this.chosen ? undefined :
      (cleared.includes(current) && nextMission(current, cleared, crewItemsSeen(this.session))) ||
      arcadeMissions.find(id => !cleared.includes(id) && this.open(id, cleared));
    const offer = snapshot?.suggestion;
    const by: 'me' | 'friend' = offer?.by === playerId ? 'me' : 'friend';
    const sites = maps.get(this.sheet)!.map(base => {
      const id = veteran ? veterans.get(base) ?? base : base;
      return {
        id, open: this.open(id, cleared), done: cleared.includes(id), next: next === id,
        solid: current === id ? toys : undefined,
        ghost: offer?.plan.mission === id ? { toys: [toy(offer.plan.aircraft[0], by)], by } : undefined,
      };
    });
    return { place: this.sheet, more: placeIds.length > 1, veteran, sites, title: mission(current).label };
  }

  private shelf(): Shelf[] {
    const mine = this.session.profile?.owned ?? [], crew = crewItemsSeen(this.session);
    return planes.map(plane => {
      const item = arcadeAircraft[plane];
      return {
        plane, price: item ? items[item].cost : 0,
        from: this.practice || ownsAircraft(plane, mine) ? 'mine' : ownsAircraft(plane, crew) ? 'friend' : 'shop',
      };
    });
  }

  private drawers(shelf: Shelf[]): Drawer[] {
    if (this.practice) return [];
    const { snapshot, playerId, profile } = this.session;
    const needed = playerId && snapshot?.buyers?.includes(playerId) ? mission(this.plan.mission).teaches : undefined;
    const owned = shelf.filter(s => s.from === 'mine').map(s => s.plane);
    return [...owned, 'weapons' as const, 'upgrades' as const].flatMap(holds => {
      const trinkets = fittings.get(holds)?.map(item => ({
        item, owned: Boolean(profile?.owned.includes(item)), price: items[item].cost, needed: needed === item,
      }));
      return trinkets?.length ? [{ holds, trinkets }] : [];
    });
  }

  lay(item: Item | undefined): Refusal | undefined {
    this.verb();
    if (item && (this.practice || this.session.profile?.owned.includes(item))) return 'OWNED';
    this.tray = item;
    // A new player has no profile until they first fly or want to buy.
    if (item) this.session.ensureProfile();
  }

  private payment(): Refusal | undefined {
    const { profile } = this.session, item = this.tray;
    const blocked = this.busy;
    if (blocked) return blocked;
    if (!item || !profile || this.practice || profile.owned.includes(item)) return 'WAIT';
    const definition = items[item];
    const prerequisite = item === 'rockets' ? 'kestrel' :
      'aircraft' in definition ? arcadeAircraft[definition.aircraft] : requires[item];
    if (prerequisite && !profile.owned.includes(prerequisite)) return 'BUY FIRST';
    if (profile.balance < definition.cost) return 'TOO FEW CREDITS';
  }

  crank(): Refusal | undefined {
    this.verb();
    const refusal = this.payment();
    if (refusal) return refusal;
    this.buying = this.session.profile;
    this.session.notice = '';
    this.session.progressMessage = null;
    this.session.purchase(this.tray!);
  }

  tune(at: number) {
    this.verb();
    if (this.role === 'alone') this.needle = Math.max(0, Math.min(99999, Math.round(at)));
  }

  wheel(digit: number, step: 1 | -1) {
    const unit = 10 ** (4 - digit), old = Math.floor(this.needle / unit) % 10;
    this.tune(this.needle + ((old + step + 10) % 10 - old) * unit);
  }

  private games() {
    return (this.session.games ?? []).filter(game => game.mode === this.mode).sort((a, b) => +a.channel - +b.channel);
  }

  private found(games: GameListing[]) {
    if (this.role !== 'alone') return;
    let nearest: GameListing | undefined, best = 1601;
    for (const game of games) {
      const distance = Math.abs(+game.channel - this.needle);
      if (distance < best) {
        nearest = game;
        best = distance;
      }
    }
    return nearest;
  }

  pressHost(): Refusal | undefined {
    const confirmed = this.sure;
    this.verb();
    const blocked = this.busy;
    if (blocked) return blocked;
    const { snapshot } = this.session;
    if (this.role === 'guest') return 'HOST ONLY';
    if (!snapshot) this.create(false);
    else if (snapshot.players > 1 && !confirmed) this.sure = true;
    else {
      this.listing = this.role === 'alone';
      this.session.openGame(this.listing);
    }
  }

  pressJoin(): Refusal | undefined {
    this.verb();
    const blocked = this.busy;
    if (blocked) return blocked;
    if (this.role === 'guest') {
      this.leaving = true;
      this.session.leave();
      return;
    }
    const game = this.found(this.games());
    if (!game) return 'WAIT';
    if (gameFull(game)) return 'FULL';
    this.session.join(game.code, true);
  }

  private radio(toys: Toy[]): Radio {
    const games = this.games(), game = this.found(games);
    const host = this.role === 'host', guest = this.role === 'guest';
    const { snapshot } = this.session;
    const at = +(snapshot?.channel ?? this.needle);
    return {
      mode: guest ? 'in' : host ? snapshot!.players > 1 ? 'full' : 'host' : game ? 'find' : at < 2000 ? 'quiet' : 'search',
      at, code: game?.channel ?? String(at).padStart(5, '0'),
      stations: games.map(g => ({ at: +g.channel, plane: g.plan.aircraft[0], full: gameFull(g) })),
      host: { word: host ? this.sure ? 'SURE?' : 'CLOSE' : 'HOST', on: !guest },
      join: { word: guest ? 'LEAVE' : 'JOIN', on: guest || Boolean(game && !gameFull(game) && this.browsing) },
      card: game && mission(game.plan.mission).label,
      stand: game ? [toy(game.plan.aircraft[0], 'friend')] : host || guest ? toys : undefined,
    };
  }

  private other(radio: Radio, friendReady: boolean, starting: boolean): OtherDesk {
    if (radio.mode === 'full' || radio.mode === 'in') {
      const word = sharedCrew(this.plan) ? this.session.reservation?.role === 'pilot' ? 'GUNNER' : 'PILOT' :
        this.session.hosting ? 'WINGMAN' : 'LEADER';
      return { light: 1, sign: { word: friendReady ? 'READY' : word, tone: friendReady ? 'green' : 'orange' },
        friend: 'here', cable: starting ? 'go' : 'on' };
    }
    if (radio.mode === 'host') {
      return { light: 1, sign: { word: 'OPEN', tone: 'amber' }, friend: 'none', cable: 'reach' };
    }
    if (radio.card && !this.closed) {
      return { light: .6, sign: { word: radio.card.toUpperCase(), tone: 'orange' }, friend: 'ghost', cable: 'off' };
    }
    return { light: 0, sign: { word: this.closed ? 'CLOSED' : 'MULTIPLAYER', tone: 'dark' }, friend: 'none', cable: 'off' };
  }

  state(): DeskState {
    const { snapshot, profile, reservation, playerId } = this.session;
    const toys = this.toys(), radio = this.radio(toys), shelf = this.shelf();
    const friendReady = Boolean(snapshot?.seats.some(s => s.occupant && s.occupant !== playerId && s.ready));
    const starting = Boolean(snapshot?.starting), notice = this.practice ? this.session.notice : statusText(this.session);
    return {
      role: this.role, map: this.map(toys), shelf, drawers: this.drawers(shelf),
      till: { credits: this.practice ? undefined : profile?.balance ?? 0, tray: this.tray,
        price: this.tray && items[this.tray].cost, ready: !this.payment() },
      outside: this.held ?? this.plane,
      throttle: this.opening?.forward ?? this.asked?.ready ?? Boolean(reservation?.ready),
      friendReady, starting, radio, other: this.other(radio, friendReady, starting),
      notice: notice === closedMessage ? '' : notice,
    };
  }
}
