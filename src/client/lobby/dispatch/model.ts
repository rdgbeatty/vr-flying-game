import { aircraftDefinitions, type Archetype } from '../../../shared/aircraft.ts';
import { activities, mission, missionBlocker, missionsBefore, type Activity } from '../../../shared/missions/catalog.ts';
import { arcadeMissions, crewedAircraft, defaultPlan, missionOpen, ownsAircraft, samePlan, sharedCrew, withMission,
  type FlightPlan, type RoomMode } from '../../../shared/missions/plan.ts';
import { clearedMissions } from '../../../shared/progression.ts';
import type { ClientSession } from '../../session.ts';
import { crewItemsSeen, crewReady, gameName, missionRequest } from '../lobby-text.ts';

export const aircraftRack = ['trainer', 'bulwark', 'helicopter', 'swift', 'fortress', 'bomber'] as const;
const first: Activity[] = ['strike', 'starter', 'crew'];
const sheets = (list: readonly Activity[]) => [...first, ...list.filter(id => !first.includes(id))];
const missions = { arcade: sheets(arcadeMissions), sandbox: sheets(activities) };

/** A local draft exists only before a room opens. In the briefing every change waits for the server's snapshot. */
export class DispatchModel {
  private draft: FlightPlan;
  private pending?: FlightPlan;
  private previous?: string;
  private readonly session: ClientSession;
  private readonly mode: RoomMode;
  rack = 0;
  sheet = 0;

  constructor(session: ClientSession, practice: boolean) {
    this.session = session;
    this.mode = practice ? 'sandbox' : 'arcade';
    this.draft = defaultPlan(this.mode);
  }

  get plan() { return this.session.snapshot?.plan ?? this.draft; }
  get plane(): Archetype {
    const { hosting, reservation } = this.session;
    return this.plan.aircraft[!hosting && reservation?.aircraftId === 'orange' ? 1 : 0] ?? this.plan.aircraft[0];
  }
  get sandbox() { return (this.session.snapshot?.mode ?? this.mode) === 'sandbox'; }
  get list() { return missions[this.sandbox ? 'sandbox' : 'arcade']; }
  get signs() {
    const start = 3 * this.sheet;
    return this.list.slice(start, start + 3);
  }
  turn(delta: number) {
    const count = Math.ceil(this.list.length / 3);
    this.sheet = (this.sheet + delta + count) % count;
  }
  unlocked(plane: Archetype) {
    return this.sandbox || ownsAircraft(plane, crewItemsSeen(this.session));
  }
  open(id: Activity) {
    return this.sandbox || missionOpen(id, clearedMissions(this.session.profile)) ||
      Boolean(this.session.snapshot?.crewMissions?.includes(id));
  }
  host(listed: boolean) {
    const s = this.session;
    if (!s.online || s.code || s.requestPending) return;
    this.pending = this.draft;
    s.create(this.mode, listed);
  }
  reset() {
    this.pending = this.previous = undefined;
    this.draft = defaultPlan(this.mode);
  }
  sync() {
    const s = this.session;
    if (this.pending && !s.requestPending && (!s.code || s.snapshot)) {
      const pending = this.pending;
      this.pending = undefined;
      if (s.hosting && s.snapshot?.phase === 'briefing' && !samePlan(s.snapshot.plan, pending)) {
        this.choose(pending.mission, pending.aircraft[0]);
      }
    }
    const next = [s.code, this.plan.mission, this.plane].join('/');
    if (next === this.previous) return;
    this.previous = next;
    this.sheet = Math.max(0, Math.floor(this.list.indexOf(this.plan.mission) / 3));
    this.rack = Math.floor(aircraftRack.indexOf(this.plane) / 3);
  }

  /** An explicit drop sends one plan. Never set the aircraft first on an incompatible old mission. */
  choose(id: Activity, aircraft?: Archetype): string | undefined {
    const s = this.session;
    if (s.requestPending || (s.code && s.snapshot?.phase !== 'briefing')) return 'Waiting for crew';
    if (!this.open(id)) return 'Complete ' + missionsBefore(id).map(m => mission(m).label).join(' or ');
    if (aircraft && !this.unlocked(aircraft)) return 'Unlock ' + aircraftDefinitions[aircraft].name + ' in Hangar';
    if (aircraft && missionBlocker(id, aircraft)) return mission(id).label + ' ' + missionBlocker(id, aircraft);
    if (!s.snapshot) {
      const next = aircraft ? { mission: id, aircraft: [aircraft] } :
        withMission(this.draft, id, this.mode, crewItemsSeen(s));
      if (missionBlocker(id, next.aircraft[0])) return 'Unlock a compatible aircraft';
      this.draft = next;
      return;
    }
    const current = s.snapshot.plan;
    if (id === current.mission && aircraft) {
      if (!s.hosting && (sharedCrew(current) || crewedAircraft(aircraft))) return 'Host chooses shared aircraft';
      if (this.plane !== aircraft) s.setAircraft(aircraft);
      return;
    }
    const request = aircraft ? { mission: id, aircraft: [aircraft] } : missionRequest(s, id);
    if (request && missionBlocker(id, request.aircraft[0])) return 'Unlock a compatible aircraft';
    if (!s.hosting) {
      if (id === current.mission && !s.snapshot.suggestion) return;
      s.suggest(id === current.mission ? null : request ?? null);
    } else if (request && id !== current.mission) s.setPlan(request);
  }

  state(listed: boolean) {
    const s = this.session, snapshot = s.snapshot, seat = s.reservation;
    const hosting = s.hosting, inRoom = Boolean(snapshot);
    const shared = sharedCrew(this.plan);
    const mine = seat ? (shared ? seat.role === 'pilot' : hosting) ? 0 : 1 : -1;
    const launch = Boolean(hosting && snapshot && crewReady(snapshot, s.playerId));
    const role = !seat ? 'Pick seat' : shared && mine === 1 ? this.plan.mission === 'flight' ? 'Observer' : 'Gunner' :
      mine === 0 ? 'Pilot' : 'Wingman';
    const lamps = [0, 1].map(i => {
      const station = snapshot?.seats.find(entry => shared ? (entry.role === 'pilot') === (i === 0) :
        entry.aircraftId === (i === 0 ? 'blue' : 'orange'));
      return { lit: Boolean(station?.ready), name: i === 0 ? 'Pilot' : shared ?
        this.plan.mission === 'flight' ? 'Observer' : 'Gunner' : 'Wingman' };
    });
    return {
      plane: this.plane, mission: this.plan.mission, rack: this.rack, signs: this.signs,
      unlocked: aircraftRack.map(id => this.unlocked(id)), available: this.signs.map(id => this.open(id)),
      hosting, inRoom, launch, mine, lamps, listed: snapshot?.listed ?? listed, sandbox: this.sandbox,
      room: snapshot ? snapshot.listed ? gameName(snapshot.code) : snapshot.code : 'Pick a slip',
      role: snapshot ? (hosting ? 'Host' : 'Guest') + ' • ' + role : 'Host / Join',
      status: !s.online ? 'Connecting' : s.requestPending ? 'Please wait' : !snapshot ? 'Pick a slip' :
        !seat ? 'Pick seat' : hosting ? launch ? 'Turn key' : snapshot.issue ? 'Check plan' : 'Waiting for crew' :
          seat.ready ? 'Ready • tap to undo' : 'Press ' + role,
    };
  }
}
export type DispatchState = ReturnType<DispatchModel['state']>;
