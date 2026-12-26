import { aircraftDefinitions, type Archetype } from '../../../shared/aircraft.ts';
import type { MapId } from '../../../shared/maps.ts';
import { activities, mission, missionBlocker, missionsBefore, type Activity } from '../../../shared/missions/catalog.ts';
import { missionPlace, placeIds, places } from '../../../shared/missions/places.ts';
import {
  arcadeAircraft, arcadeMissions, crewedAircraft, defaultPlan, missionOpen, ownsAircraft, samePlan, sharedCrew, withMission,
  type FlightPlan, type RoomMode,
} from '../../../shared/missions/plan.ts';
import { clearedMissions, items } from '../../../shared/progression.ts';
import type { GameListing } from '../../../shared/protocol.ts';
import type { ClientSession } from '../../session.ts';
import type { LobbyOptions, Store } from '../../settings.ts';
import type { LobbyPage } from '../lobby-menu.ts';
import {
  crewItemsSeen, crewReady, gameDirectoryStatus, gameFull, gameName, missionGoal, missionProgress, missionRequest, ownsMission,
  phaseNames, purchaseText, statusText,
} from '../lobby-text.ts';

// Everything the dispatch desk says and does, without any drawing, so its rules run in the Node tests (ADR 89).

export const aircraftRack = ['trainer', 'bulwark', 'helicopter', 'swift', 'fortress', 'bomber'] as const;
/** The map holds three signs, the rack three miniatures and the holder two slips. */
export const signCount = 3, slipCount = 2;

const chunk = <T>(list: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
/** Each sheet of signs stays in one place, so the map under it only changes between places and islands. */
const sheets = (list: readonly Activity[]) =>
  placeIds.flatMap((place) => chunk(list.filter((id) => missionPlace(id) === place), signCount));
export const signSheets = { arcade: sheets(arcadeMissions), sandbox: sheets(activities) };

/** What a player can press. A digit is the sign, miniature, slip or lamp, counted from the left. */
export type Action = `sign-${0 | 1 | 2}` | `bay-${0 | 1 | 2}` | 'slip-0' | 'slip-1' | 'lamp-0' | 'lamp-1' | 'runway' | 'launch' |
  'previous' | 'next' | 'earlier' | 'later' | 'slips-back' | 'slips-on' | 'menu' | 'brief' | 'card' | 'holder' | 'placard';

/** What the desk cannot do itself: open a page of the full lobby menu, or copy the invite link. */
export type Outcome = LobbyPage | 'invite' | undefined;

/** Two printed lines. */
export interface Words { title: string; note: string }
export interface Sign extends Words { id: Activity; open: boolean }
export interface Bay extends Words { plane: Archetype; owned: boolean }
export interface Slip extends Words {
  kind: 'new' | 'crew' | 'game' | 'code' | 'blank';
  detail: string;
  caption: string;
  /** Lifted out of the holder: the slip this player is flying on. */
  taken: boolean;
}
export interface Lamp { name: string; who: 'You' | 'Crew' | 'Open' | ''; lit: boolean }

const digit = (action: Action) => Number(action.slice(-1));
const planeName = (plane: Archetype) => aircraftDefinitions[plane].name;
const noRoom = 'Take a flight slip first';

export class DispatchModel {
  /** A local draft exists only before a room opens. In the briefing every change waits for the server's snapshot. */
  private draft: FlightPlan;
  private pending?: FlightPlan;
  private previous?: string;
  /** The crewmate's seat, pressed once. A second press trades seats. */
  private trade?: string;
  /** The last thing refused was an aircraft to buy, so the plate under the map opens the shop. */
  private shopping = false;
  /** The desk's last answer, and the briefing it was about. It goes once the briefing changes. */
  private said?: { text: string; about: string };
  /** Where the player last pressed, so an answer appears where they are looking. */
  private station: 'slips' | 'map' | 'starter' = 'map';
  private readonly session: ClientSession;
  private readonly options: Store<LobbyOptions>;
  private readonly mode: RoomMode;
  rack = 0;
  sheet = 0;
  /** The holder shows listed flights, which needs the directory subscription. */
  browsing = false;
  private slipPage = 0;

  constructor(session: ClientSession, options: Store<LobbyOptions>, practice: boolean) {
    this.session = session;
    this.options = options;
    this.mode = practice ? 'sandbox' : 'arcade';
    this.draft = defaultPlan(this.mode);
  }

  get plan() { return this.session.snapshot?.plan ?? this.draft; }
  /** The aircraft this player flies: a wingman's own, otherwise the host's. */
  get plane(): Archetype {
    const { hosting, reservation } = this.session;
    return this.plan.aircraft[!hosting && reservation?.aircraftId === 'orange' ? 1 : 0] ?? this.plan.aircraft[0];
  }
  private get sandbox() { return (this.session.snapshot?.mode ?? this.mode) === 'sandbox'; }
  private get sheets() { return signSheets[this.sandbox ? 'sandbox' : 'arcade']; }
  get signs() { return this.sheets[this.sheet] ?? this.sheets[0]; }
  private get gone() { return !this.session.snapshot; }

  turn(delta: number) {
    const count = this.sheets.length;
    this.sheet = (this.sheet + delta + count) % count;
  }

  private unlocked(plane: Archetype) { return this.sandbox || ownsAircraft(plane, crewItemsSeen(this.session)); }
  private open(id: Activity) {
    return this.sandbox || missionOpen(id, clearedMissions(this.session.profile)) ||
      Boolean(this.session.snapshot?.crewMissions?.includes(id));
  }

  /** After leaving or losing the room. */
  reset() {
    this.pending = this.previous = this.trade = undefined;
    this.browsing = this.shopping = false;
    this.draft = defaultPlan(this.mode);
  }

  private get briefing() {
    const { snapshot, code } = this.session;
    return JSON.stringify([code, snapshot?.plan, snapshot?.issue, snapshot?.buyers, snapshot?.suggestion?.plan,
      snapshot?.seats.map(({ occupant, ready }) => [occupant, ready])]);
  }

  /** Call after any change to the session. Turns the signs and the rack to a new plan. */
  sync() {
    const { session, said } = this;
    if (said && said.about !== this.briefing) {
      this.said = undefined;
      if (session.notice === said.text) session.setNotice('');
    }
    if (session.code) this.browsing = false;
    if (this.pending && !session.requestPending && (!session.code || session.snapshot)) {
      const { pending } = this;
      this.pending = undefined;
      if (session.hosting && session.snapshot?.phase === 'briefing' && !samePlan(session.snapshot.plan, pending)) {
        this.choose(pending.mission, pending.aircraft[0]);
      }
    }
    if (this.trade && !session.snapshot?.seats.some((seat) => seat.id === this.trade && seat.occupant && seat.occupant !== session.playerId)) {
      this.trade = undefined;
    }
    const next = [session.code, this.plan.mission, this.plane].join('/');
    if (next === this.previous) return;
    this.previous = next;
    this.sheet = Math.max(0, this.sheets.findIndex((sheet) => sheet.includes(this.plan.mission)));
    this.rack = Math.floor(aircraftRack.indexOf(this.plane) / 3);
  }

  /** Why this player cannot fly the mission, or this aircraft on it. */
  refusal(id: Activity, plane?: Archetype): string | undefined {
    const { session } = this;
    if (!this.open(id)) return `${mission(id).label} opens after ${missionsBefore(id).map((before) => mission(before).label).join(' and ')}`;
    if (plane && !this.unlocked(plane)) {
      const unlock = arcadeAircraft[plane];
      return `${planeName(plane)} · ${unlock ? items[unlock].cost : 0} credits in the Hangar shop`;
    }
    const blocker = plane && missionBlocker(id, plane);
    if (blocker) return `${planeName(plane)} ${blocker}`;
    if (session.snapshot && !session.hosting && plane && id === this.plan.mission && (sharedCrew(this.plan) || crewedAircraft(plane))) {
      return 'The host chooses the shared aircraft';
    }
    return undefined;
  }

  /** One drop sends one plan. Never set the aircraft first on an incompatible old mission. */
  choose(id: Activity, plane?: Archetype): string | undefined {
    const { session } = this;
    this.shopping = Boolean(plane && !this.unlocked(plane));
    if (session.requestPending || (session.code && session.snapshot?.phase !== 'briefing')) return 'Waiting for the server';
    const refused = this.refusal(id, plane);
    if (refused) return refused;
    const { snapshot } = session;
    const needs = 'Hangar shop · this mission needs another aircraft';
    if (!snapshot) {
      const next = plane ? { mission: id, aircraft: [plane] } : withMission(this.draft, id, this.mode, crewItemsSeen(session));
      if (missionBlocker(id, next.aircraft[0])) {
        this.shopping = true;
        return needs;
      }
      this.draft = next;
      return;
    }
    if (id === snapshot.plan.mission && plane) {
      if (this.plane !== plane) session.setAircraft(plane);
      return;
    }
    const request = plane ? { mission: id, aircraft: [plane] } : missionRequest(session, id);
    if (request && missionBlocker(id, request.aircraft[0])) {
      this.shopping = true;
      return needs;
    }
    if (session.hosting) {
      if (request && id !== snapshot.plan.mission) session.setPlan(request);
    } else if (id !== snapshot.plan.mission) session.suggest(request ?? null);
    else if (snapshot.suggestion?.by === session.playerId) session.suggest(null);
  }

  /** What accepting a guest's suggestion would fly. Their aircraft, unless the crew cannot fly it any more. */
  private get offer(): FlightPlan | undefined {
    const { session } = this, suggestion = session.snapshot?.suggestion;
    if (!suggestion) return undefined;
    const { mission: id, aircraft: [plane] } = suggestion.plan;
    if (this.unlocked(plane) && !missionBlocker(id, plane)) return { mission: id, aircraft: [plane] };
    return missionRequest(session, id) ?? suggestion.plan;
  }

  /** The seat each lamp stands for: pilot and gunner, or the two pilots of single-seaters. */
  private seat(lamp: number) {
    const shared = sharedCrew(this.plan);
    return this.session.snapshot?.seats.find((seat) => shared ? (seat.role === 'pilot') === (lamp === 0) :
      seat.aircraftId === (lamp === 0 ? 'blue' : 'orange'));
  }

  private get entries(): (GameListing | 'code' | undefined)[] {
    const games = this.session.games ?? [];
    return games.length ? [...games, 'code'] : [undefined, 'code'];
  }
  private get slipPages() { return Math.ceil(this.entries.length / slipCount); }

  /** Does what a press asks, or explains in the notice why it cannot. `drop` is the sign a miniature was let go over. */
  press(action: Action, drop?: number): Outcome {
    const { session } = this, { snapshot } = session;
    const { trade } = this;
    this.trade = undefined;
    const shop = this.shopping;
    if (action !== 'brief') this.shopping = false;
    this.station = /^(slip|holder)/.test(action) ? 'slips' : /^(lamp|launch|placard)/.test(action) ? 'starter' : 'map';
    session.setNotice('');
    const say = (text: string | undefined) => {
      if (!text) return;
      this.said = { text, about: this.briefing };
      session.setNotice(text);
    };
    switch (action) {
      case 'sign-0': case 'sign-1': case 'sign-2': {
        const id = this.signs[digit(action)];
        if (id) say(this.choose(id));
        return;
      }
      case 'bay-0': case 'bay-1': case 'bay-2': case 'runway': {
        const id = drop === undefined ? this.plan.mission : this.signs[drop];
        if (id) say(this.choose(id, action === 'runway' ? this.plane : aircraftRack[this.rack * 3 + digit(action)]));
        return;
      }
      case 'previous': case 'next': this.rack = 1 - this.rack; return;
      case 'earlier': this.turn(-1); return;
      case 'later': this.turn(1); return;
      case 'slips-back': case 'slips-on':
        this.slipPage = (this.page + (action === 'slips-on' ? 1 : -1) + this.slipPages) % this.slipPages;
        return;
      case 'slip-0': case 'slip-1': return this.takeSlip(digit(action));
      case 'holder':
        if (snapshot) return 'home';
        if (this.browsing) this.browsing = false;
        else this.options.update({ listed: !this.options.value.listed });
        return;
      case 'lamp-0': case 'lamp-1': say(this.pressLamp(digit(action), trade)); return;
      case 'launch': {
        const reason = this.holding();
        if (!reason) session.launch();
        else if (this.mustBuy) return 'hangar';
        else say(reason);
        return;
      }
      case 'placard':
        if (this.mustBuy) return 'hangar';
        return snapshot && sharedCrew(this.plan) && (session.profile || this.sandbox) ? 'seat' : 'home';
      case 'brief':
        if (shop) return 'hangar';
        return snapshot ? 'mission' : undefined;
      case 'card': {
        const { offer } = this;
        if (!offer) return;
        if (session.hosting) session.setPlan(offer);
        else session.suggest(null);
        return;
      }
      case 'menu': return 'home';
    }
  }

  private get page() { return Math.min(this.slipPage, this.slipPages - 1); }

  private takeSlip(slot: number): Outcome {
    const { session } = this;
    if (session.snapshot) return slot === 0 ? 'invite' : 'home';
    if (!session.online || session.code || session.requestPending) return;
    if (this.browsing) {
      const entry = this.entries[this.page * slipCount + slot];
      if (entry === 'code') return 'code';
      if (entry && gameFull(entry)) session.setNotice(`${gameName(entry.code)} is full`);
      else if (entry) session.join(entry.code, true);
      return;
    }
    if (slot === 1) {
      this.browsing = true;
      this.slipPage = 0;
      return;
    }
    this.pending = this.draft;
    session.create(this.mode, this.options.value.listed);
  }

  /** A guest's own lamp is their Ready. Any other lamp is a way into that seat. */
  private pressLamp(lamp: number, trade: string | undefined): string | undefined {
    const { session } = this;
    if (this.gone) return noRoom;
    const seat = this.seat(lamp), mine = session.reservation;
    if (seat && seat === mine) {
      if (session.hosting) return 'Turn the key to launch';
      session.setReady(!mine.ready);
      return;
    }
    if (!sharedCrew(this.plan)) return 'Each pilot flies their own aircraft';
    if (!seat || (!this.sandbox && !session.profile)) return 'Opening your flight profile';
    if (seat.occupant) {
      if (!mine) return 'Your crewmate has that seat';
      if (trade !== seat.id) {
        this.trade = seat.id;
        return 'Press again to trade seats';
      }
    }
    session.claim(seat.id);
  }

  private get mustBuy() {
    const { snapshot, playerId } = this.session;
    return Boolean(playerId && snapshot?.buyers?.includes(playerId));
  }

  /** Why the key will not turn. */
  private holding(): string | undefined {
    const { session } = this, { snapshot } = session;
    if (!snapshot) return noRoom;
    if (snapshot.buyers) return purchaseText(session);
    if (!session.hosting) return 'The host turns the key';
    if (snapshot.issue) return snapshot.issue;
    if (!session.reservation) return 'Choose a seat first';
    return crewReady(snapshot, session.playerId) ? undefined : 'Waiting for your crewmate';
  }

  private slips(): Slip[] {
    const { session } = this, { snapshot } = session;
    const practice = this.sandbox ? 'Practice' : 'Arcade';
    const listing = (listed: boolean) => listed ? 'Listed' : 'Invite only';
    if (snapshot) return [
      { kind: 'new', title: snapshot.listed ? gameName(snapshot.code) : snapshot.code, detail: practice, note: listing(snapshot.listed ?? false),
        caption: 'Copy invite', taken: session.hosting },
      { kind: 'crew', title: 'Crew', detail: session.hosting ? 'Host' : 'Guest', note: `${snapshot.players} of 2 aboard`, caption: 'Briefing',
        taken: !session.hosting },
    ];
    if (!this.browsing) return [
      { kind: 'new', title: 'New flight', detail: practice, note: listing(this.options.value.listed), caption: 'Host game', taken: false },
      { kind: 'crew', title: 'Find crew', detail: 'Listed games', note: 'or invite code', caption: 'Join game', taken: false },
    ];
    return Array.from({ length: slipCount }, (_, slot): Slip => {
      const entry = this.entries[this.page * slipCount + slot];
      if (entry === 'code') return { kind: 'code', title: 'Invite code', detail: 'From your host', note: '', caption: 'Type code', taken: false };
      if (!entry) return { kind: 'blank', title: slot === 0 && session.games ? 'No flights' : '', detail: slot === 0 ? session.games ? 'New ones land here' : 'Looking…' : '',
        note: '', caption: '', taken: false };
      return { kind: 'game', title: gameName(entry.code), detail: mission(entry.plan.mission).label,
        note: `${planeName(entry.plan.aircraft[0])} · ${phaseNames[entry.phase]}`,
        caption: gameFull(entry) ? 'Full' : `Join · ${entry.players} of 2`, taken: false };
    });
  }

  /** The notice, if it answers a press at this station. */
  private answer(station: typeof this.station) { return this.station === station ? statusText(this.session) : ''; }

  private holder(): Words {
    const { session } = this, { snapshot, reservation } = session;
    const answer = this.answer('slips');
    if (answer && !session.requestPending) return { title: answer, note: '' };
    if (this.browsing) {
      const count = session.games?.length ?? 0;
      return { title: 'Back', note: count ? `${count} listed ${count === 1 ? 'flight' : 'flights'}` : gameDirectoryStatus(session).split('.')[0] };
    }
    if (!snapshot) return { title: this.options.value.listed ? 'Listed' : 'Invite only', note: 'Press to change' };
    const lamp = this.lamps().find(({ who }) => who === 'You');
    return { title: snapshot.listed ? gameName(snapshot.code) : snapshot.code,
      note: `${session.hosting ? 'Host' : 'Guest'} · ${reservation && lamp ? lamp.name : 'Pick a seat'}` };
  }

  private lamps(): Lamp[] {
    const { session } = this;
    const shared = sharedCrew(this.plan);
    const second = !shared ? 'Wingman' : this.plan.mission === 'flight' ? 'Observer' : 'Gunner';
    return [0, 1].map((lamp): Lamp => {
      const seat = this.seat(lamp);
      return { name: lamp === 0 ? 'Pilot' : second, lit: Boolean(seat?.ready),
        who: this.gone ? '' : !seat?.occupant ? 'Open' : seat.occupant === session.playerId ? 'You' : 'Crew' };
    });
  }

  private placard(): Words {
    const { session } = this, { snapshot, reservation } = session;
    const note = mission(this.plan.mission).label, answer = this.answer('starter');
    if (answer) return { title: answer, note: '' };
    if (!session.online) return { title: 'Connecting', note };
    if (session.requestPending) return { title: 'Please wait', note };
    if (!snapshot) return { title: 'Take a slip', note };
    if (this.mustBuy) return { title: 'Hangar shop first', note: purchaseText(session)! };
    if (!reservation) return { title: 'Pick a seat', note };
    if (!session.hosting) return { title: reservation.ready ? 'Ready ✓' : 'Press your lamp', note: reservation.ready ? 'Press your lamp to wait' : note };
    if (snapshot.buyers) return { title: 'Crew is shopping', note };
    if (snapshot.issue) return { title: 'Check the plan', note };
    return { title: crewReady(snapshot, session.playerId) ? 'Turn the key' : 'Waiting for crew', note };
  }

  /** The plate under the map: the mission's goal, or what just went wrong. */
  brief(id: Activity = this.plan.mission, refused?: string): Words & { warning: boolean } {
    const place = missionPlace(this.signs[0]);
    const pages = this.sheets.filter((sheet) => missionPlace(sheet[0]) === place);
    const note = `${places[place].label} · ${pages.indexOf(this.signs) + 1} of ${pages.length}`;
    const warning = refused ?? (this.answer('map') || this.session.snapshot?.issue);
    if (warning) return { title: warning, note: this.shopping && !refused ? 'Press for the Hangar shop' : note, warning: true };
    return { title: this.signs.includes(id) ? missionGoal(id) : `Planned · ${mission(id).label}`, note, warning: false };
  }

  private card(): Words | undefined {
    const { session, offer } = this;
    if (!offer) return undefined;
    const title = `${mission(offer.mission).label} · ${planeName(offer.aircraft[0])}`;
    if (session.hosting) return { title, note: 'Your crewmate suggests · press to accept' };
    return session.snapshot!.suggestion!.by === session.playerId ? { title, note: 'You suggested · press to withdraw' } : undefined;
  }

  /** The map on the desk: the planned mission's, unless the signs are turned to another place. */
  mapFor(id: Activity = this.plan.mission): MapId { return mission(this.signs.includes(id) ? id : this.signs[0]).map; }

  state() {
    const { session } = this, { snapshot } = session;
    const suggested = snapshot?.suggestion?.plan.mission;
    return {
      plane: this.plane, mission: this.plan.mission, suggested, map: this.mapFor(), rack: this.rack,
      signs: this.signs.map((id): Sign => {
        const open = this.open(id);
        const progress = this.sandbox ? undefined : missionProgress(session.profile, id);
        return { id, open, title: mission(id).label,
          note: id === suggested ? 'Suggested' : !open ? 'Locked' : !this.sandbox && !ownsMission(session, id) && snapshot ? 'Shared by crew' : progress ?? '' };
      }),
      bays: aircraftRack.slice(this.rack * 3, this.rack * 3 + 3).map((plane): Bay => {
        const owned = this.unlocked(plane), unlock = arcadeAircraft[plane];
        return { plane, owned, title: planeName(plane).split(' ')[0], note: !owned && unlock ? `${items[unlock].cost} credits` :
          crewedAircraft(plane) ? 'Two seats' : 'One seat' };
      }),
      slips: this.slips(), more: this.browsing && this.slipPages > 1, holder: this.holder(), lamps: this.lamps(), placard: this.placard(),
      brief: this.brief(), card: this.card(), key: !snapshot || session.hosting, launch: Boolean(snapshot) && !this.holding(),
    };
  }
}
export type DispatchState = ReturnType<DispatchModel['state']>;
