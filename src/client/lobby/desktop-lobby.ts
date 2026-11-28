import type { Archetype } from '../../shared/aircraft.ts';
import { mission } from '../../shared/missions/catalog.ts';
import type { DefenseIntensity } from '../../shared/missions/defense.ts';
import { crewedAircraft, type FlightPlan } from '../../shared/missions/plan.ts';
import type { Sortie } from '../../shared/progression.ts';
import type { Activity } from '../../shared/strike.ts';
import { element } from '../dom.ts';
import type { ClientSession } from '../session.ts';
import type { LobbyOptions, Store } from '../settings.ts';
import {
  aircraftChoices, aircraftEditable, canEndSortie, crewReady, difficultyChoices, earningsSummary, gameDirectoryStatus, gameFull,
  gameLabel, missionBrief, missionChoices, missionRequest, phaseNames, planSummary, roomTitle, seatChoices, selectedMission,
  sharedSummary, suggestionText, unlockChoices, walletText, type LobbyChoice,
} from './lobby-text.ts';

export interface DesktopLobbyActions {
  copyInvite(): void;
  /** Lobby navigation changed. Re-render and update the game-directory subscription. */
  refresh(): void;
}

/** Replaces a select's options only when they change, so an open dropdown is not disturbed. */
function fillSelect(select: HTMLSelectElement, choices: readonly LobbyChoice<string>[], value: string) {
  const current = [...select.options].map((option) => `${option.value}=${option.text}`).join('|');
  const next = choices.map(({ id, label }) => `${id}=${label}`).join('|');
  if (current !== next) {
    select.replaceChildren(...choices.map(({ id, label }) => new Option(label, id)));
  }
  select.value = value;
}

/** The desktop home page, briefing and room lobby in `index.html`. */
export class DesktopLobby {
  /** Showing Join game rather than Create game. */
  joining = false;
  private readonly seatButtons = new Map<string, HTMLButtonElement>();
  private readonly session: ClientSession;
  private readonly options: Store<LobbyOptions>;
  private readonly actions: DesktopLobbyActions;

  constructor(session: ClientSession, options: Store<LobbyOptions>, actions: DesktopLobbyActions) {
    this.session = session;
    this.options = options;
    this.actions = actions;
    this.bindHome();
    this.bindBriefing();
    this.bindRoom();
  }

  private bindHome() {
    const { session, options } = this;
    const showCreate = element<HTMLButtonElement>('show-create');
    const showJoin = element<HTMLButtonElement>('show-join');
    showCreate.onclick = () => this.setJoining(false);
    showJoin.onclick = () => this.setJoining(true);
    showCreate.disabled = showJoin.disabled = false;
    const listing = element<HTMLInputElement>('list-game');
    listing.onchange = () => options.update({ listed: listing.checked });
    element('create-profile').onclick = () => session.openProfile();
    element<HTMLFormElement>('restore-profile').onsubmit = (event) => {
      event.preventDefault();
      const field = element<HTMLInputElement>('restore-code');
      session.openProfile(field.value.toLowerCase());
      field.value = '';
    };
    element('create-arcade').onclick = () => session.create('arcade', options.value.listed);
    element('create-sandbox').onclick = () => session.create('sandbox', options.value.listed);
    const code = element<HTMLInputElement>('room-code');
    code.oninput = () => { session.inviteCode = code.value; };
    element<HTMLFormElement>('join').onsubmit = (event) => {
      event.preventDefault();
      session.inviteCode = code.value;
      session.join(code.value.toUpperCase());
    };
  }

  /**
   * The briefing form. The host's mission choice sends a whole plan; a guest's becomes a suggestion. Either player
   * offers aircraft for the crew positions they may change.
   */
  private bindBriefing() {
    const { session } = this;
    const change = (edit: (plan: FlightPlan) => FlightPlan) => {
      const snapshot = session.snapshot;
      if (!snapshot || !session.hosting) return;
      session.setPlan(edit(snapshot.plan));
    };
    const select = (id: string) => element<HTMLSelectElement>(id);
    select('mission').onchange = () => {
      if (!session.snapshot) return;
      const plan = missionRequest(session, select('mission').value as Activity | Sortie);
      if (session.hosting) {
        if (plan) session.setPlan(plan);
      } else session.suggest(plan ?? null);
    };
    for (const [slot, id] of [[0, 'aircraft-1'], [1, 'aircraft-2']] as const) {
      select(id).onchange = () => {
        const value = select(id).value;
        session.setAircraft(slot, value === 'none' ? null : value as Archetype);
      };
    }
    element('accept-suggestion').onclick = () => {
      const suggestion = session.snapshot?.suggestion;
      if (suggestion && session.hosting) session.setPlan(suggestion.plan);
    };
    element('withdraw-suggestion').onclick = () => session.suggest(null);
    select('intensity').onchange = () => change((plan) => ({ ...plan, intensity: select('intensity').value as DefenseIntensity }));
    const assisted = element<HTMLInputElement>('assisted-crew');
    assisted.onchange = () => change((plan) => {
      const { assistedCrew: _, ...rest } = plan;
      return assisted.checked ? { ...rest, assistedCrew: true } : rest;
    });
    element<HTMLFormElement>('plan').onsubmit = (event) => event.preventDefault();
  }

  private bindRoom() {
    const { session } = this;
    element('ready').onclick = () => session.setReady(!session.reservation?.ready);
    element('launch').onclick = () => session.launch();
    element('retry').onclick = () => session.restart();
    element('to-briefing').onclick = () => session.openBriefing();
    element('end-mission').onclick = () => session.endSortie();
    element('copy').onclick = () => this.actions.copyInvite();
    element('leave').onclick = () => session.leave();
  }

  private setJoining(joining: boolean) {
    this.joining = joining;
    this.session.setNotice('');
    this.actions.refresh();
  }

  /** Removes the seat buttons of a room the player left. */
  clearSeats() {
    this.seatButtons.clear();
    element('seats').replaceChildren();
  }

  render() {
    const { session, joining } = this;
    const joined = Boolean(session.code);
    const enabled = session.online && !session.requestPending;
    element('status').textContent = session.notice;
    element('lobby').hidden = Boolean(session.seat.seat);
    element('room-entry').hidden = element('game-actions').hidden = joined;
    element('game-visibility').hidden = joined || joining;
    element('sandbox').hidden = joining;
    element('show-create').setAttribute('aria-pressed', String(!joining));
    element('show-join').setAttribute('aria-pressed', String(joining));
    element('room').hidden = !joined;
    for (const button of element('room-entry').querySelectorAll('button')) button.disabled = !enabled;
    element<HTMLInputElement>('list-game').checked = this.options.value.listed;
    const code = element<HTMLInputElement>('room-code');
    if (code.value !== session.inviteCode) code.value = session.inviteCode;
    this.renderArcade();
    this.renderDirectory();
    this.renderRoom();
  }

  private renderArcade() {
    const { session } = this;
    const { snapshot, profile, online } = session;
    const joined = Boolean(session.code);
    element('arcade').hidden = joined ? snapshot?.mode !== 'arcade' : this.joining;
    element('create-profile').hidden = Boolean(profile);
    element<HTMLButtonElement>('create-profile').disabled = !online;
    const createArcade = element<HTMLButtonElement>('create-arcade');
    createArcade.hidden = !profile || joined;
    createArcade.disabled = !online || session.requestPending;
    element<HTMLFormElement>('restore-profile').querySelector('button')!.disabled = !online;
    element('profile-details').hidden = joined && Boolean(profile);
    element('recovery-label').hidden = !profile;
    element<HTMLInputElement>('recovery-code').value = session.recoveryCode;
    element('arcade-wallet').textContent = walletText(profile);
    // Buy unlocks from the home page or the briefing, not mid-flight.
    element('hangar').hidden = !profile || Boolean(session.seat.seat) || (joined && snapshot?.phase !== 'briefing');
    const store = element('unlocks');
    for (const choice of unlockChoices(session)) {
      let button = store.querySelector<HTMLButtonElement>(`button[data-unlock="${choice.id}"]`);
      if (!button) {
        button = document.createElement('button');
        button.dataset.unlock = choice.id;
        button.onclick = () => session.purchase(choice.id);
        store.append(button);
      }
      button.textContent = choice.label;
      button.disabled = !choice.enabled;
    }
    const summary = earningsSummary(snapshot, session.earnings);
    element('lobby-earnings').hidden = summary === undefined;
    if (summary !== undefined) element('lobby-earnings').textContent = summary;
    const progress = element('progress-message');
    progress.hidden = session.progressMessage === null;
    progress.textContent = session.progressMessage ?? '';
  }

  private renderDirectory() {
    const { session } = this;
    const directory = element('game-directory');
    directory.hidden = Boolean(session.code) || !this.joining;
    if (directory.hidden) return;
    element('games-status').textContent = gameDirectoryStatus(session);
    const focused = (document.activeElement as HTMLElement | null)?.dataset.game;
    const buttons = (session.games ?? []).map((game) => {
      const button = document.createElement('button');
      button.dataset.game = game.code;
      button.textContent = gameLabel(game);
      button.disabled = !session.online || session.requestPending || gameFull(game);
      button.onclick = () => session.join(game.code, true);
      return button;
    });
    element('games').replaceChildren(...buttons);
    if (focused) buttons.find((button) => button.dataset.game === focused && !button.disabled)?.focus();
  }

  private renderRoom() {
    const { session } = this;
    const { snapshot, profile, playerId } = session;
    if (!snapshot) return;
    const { plan, phase } = snapshot;
    const briefing = phase === 'briefing';
    const hosting = session.hosting;
    element('room-title').textContent = roomTitle(snapshot);
    element('room-phase').textContent = briefing
      ? (hosting ? 'Briefing · Choose the mission and aircraft, take a seat, then launch when everyone is ready.' :
        'Briefing · Suggest a mission or offer your aircraft. The host confirms the mission. Take a seat and select Ready.')
      : `${phaseNames[phase]} · Choose a seat to join the flight.`;
    element('briefing').hidden = !briefing;
    element('briefing-summary').textContent = planSummary(plan);
    const brief = missionBrief(plan).join(' ');
    element('mission-brief').textContent = brief;
    element('mission-brief').hidden = !brief;
    const shared = sharedSummary(session);
    element('shared-summary').hidden = !shared;
    element('shared-summary').textContent = shared ?? '';
    const suggestion = suggestionText(session);
    element('suggestion').hidden = !suggestion;
    element('suggestion-text').textContent = suggestion ?? '';
    element('accept-suggestion').hidden = !hosting;
    element('withdraw-suggestion').hidden = hosting;
    const issue = element('plan-issue');
    issue.hidden = !snapshot.issue || phase === 'flying';
    issue.textContent = snapshot.issue ?? '';
    if (briefing) this.renderPlanForm();

    const seats = seatChoices(snapshot, profile, playerId);
    for (const choice of seats) {
      let button = this.seatButtons.get(choice.id);
      if (!button) {
        button = document.createElement('button');
        this.seatButtons.set(choice.id, button);
        button.onclick = () => session.claim(choice.id);
      }
      button.textContent = choice.label;
      button.disabled = !choice.enabled;
    }
    // Seats follow the plan, so drop buttons for seats that no longer exist.
    for (const [id, button] of this.seatButtons) {
      if (!seats.some((choice) => choice.id === id)) {
        button.remove();
        this.seatButtons.delete(id);
      }
    }
    element('seats').replaceChildren(...seats.map(({ id }) => this.seatButtons.get(id)!));

    const reservation = session.reservation;
    const ready = element<HTMLButtonElement>('ready');
    ready.hidden = !briefing || !reservation;
    ready.textContent = reservation?.ready ? 'Ready ✓' : 'Ready';
    ready.setAttribute('aria-pressed', String(Boolean(reservation?.ready)));
    const launch = element<HTMLButtonElement>('launch');
    launch.hidden = !briefing || !hosting;
    launch.disabled = !crewReady(snapshot);
    const retry = element<HTMLButtonElement>('retry');
    retry.hidden = !hosting || briefing || !snapshot.strike;
    retry.disabled = Boolean(snapshot.mode === 'arcade' && snapshot.issue);
    element('to-briefing').hidden = !hosting || briefing;
    element('end-mission').hidden = !canEndSortie(session);
  }

  private renderPlanForm() {
    const { session } = this;
    const { plan } = session.snapshot!;
    const hosting = session.hosting;
    element('mission-label').textContent = hosting ? 'Mission' : 'Suggest a mission';
    fillSelect(element('mission'), missionChoices(session), selectedMission(session)!);
    fillSelect(element('aircraft-1'), aircraftChoices(session, 0), plan.aircraft[0]);
    element<HTMLSelectElement>('aircraft-1').disabled = !aircraftEditable(session, 0);
    const second = aircraftChoices(session, 1);
    element('aircraft-2-label').hidden = element('aircraft-2').hidden = !second.length;
    if (second.length) fillSelect(element('aircraft-2'), second, plan.aircraft[1] ?? 'none');
    element<HTMLSelectElement>('aircraft-2').disabled = !aircraftEditable(session, 1);
    element<HTMLSelectElement>('intensity').disabled = !hosting;
    element<HTMLInputElement>('assisted-crew').disabled = !hosting;
    const difficulty = difficultyChoices(plan);
    const intensityLabel = element('intensity-label');
    intensityLabel.hidden = element('intensity').hidden = !difficulty.length;
    if (difficulty.length) {
      intensityLabel.textContent = mission(plan.mission).intensity === 'drones' ? 'Drone intensity' : 'Armor difficulty';
      fillSelect(element('intensity'), difficulty, plan.intensity ?? 'standard');
    }
    element('assisted-crew-row').hidden = !plan.aircraft.some(crewedAircraft);
    element<HTMLInputElement>('assisted-crew').checked = Boolean(plan.assistedCrew);
  }
}
