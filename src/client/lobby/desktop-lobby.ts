import { supportsActivity, type Layout } from '../../shared/layouts.ts';
import type { DefenseIntensity } from '../../shared/missions/defense.ts';
import type { Sortie, Unlock } from '../../shared/progression.ts';
import type { Activity } from '../../shared/strike.ts';
import { element } from '../dom.ts';
import type { ClientSession } from '../session.ts';
import { offersAssistedCrew, showsIntensity, withLayout, type LobbyOptions, type Store } from '../settings.ts';
import {
  earningsSummary, gameDirectoryStatus, gameLabel, gameFull, roomTitle, seatChoices, sortieChoices, unlockChoices, walletText,
} from './lobby-text.ts';

export interface DesktopLobbyActions {
  copyInvite(): void;
  /** Lobby navigation changed. Re-render and update the game-directory subscription. */
  refresh(): void;
}

/** The desktop home page and room lobby in `index.html`. */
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
    this.bindNavigation();
    this.bindProgression();
    this.bindSandbox();
    this.bindRoom();
  }

  private bindNavigation() {
    const showCreate = element<HTMLButtonElement>('show-create');
    const showJoin = element<HTMLButtonElement>('show-join');
    showCreate.onclick = () => this.setJoining(false);
    showJoin.onclick = () => this.setJoining(true);
    showCreate.disabled = showJoin.disabled = false;
    const listing = element<HTMLInputElement>('list-game');
    listing.onchange = () => this.options.update({ listed: listing.checked });
  }

  private bindProgression() {
    const { session } = this;
    element('create-profile').onclick = () => session.openProfile();
    element<HTMLFormElement>('restore-profile').onsubmit = (event) => {
      event.preventDefault();
      const field = element<HTMLInputElement>('restore-code');
      session.openProfile(field.value.toLowerCase());
      field.value = '';
    };
    for (const button of element('arcade-sorties').querySelectorAll('button')) {
      button.onclick = () => session.createSortie(button.dataset.sortie as Sortie, this.options.value.listed);
    }
  }

  private bindSandbox() {
    const { options } = this;
    const layout = element<HTMLSelectElement>('layout');
    const activity = element<HTMLSelectElement>('activity');
    const intensity = element<HTMLSelectElement>('intensity');
    const assistedCrew = element<HTMLInputElement>('assisted-crew');
    layout.onchange = () => options.update(withLayout(options.value, layout.value as Layout));
    activity.onchange = () => options.update({ activity: activity.value as Activity });
    intensity.onchange = () => options.update({ intensity: intensity.value as DefenseIntensity });
    assistedCrew.onchange = () => options.update({ assistedCrew: assistedCrew.checked });
    element<HTMLFormElement>('create').onsubmit = (event) => {
      event.preventDefault();
      this.session.createSandbox(options.value);
    };
  }

  private bindRoom() {
    const { session } = this;
    const code = element<HTMLInputElement>('room-code');
    code.oninput = () => { session.inviteCode = code.value; };
    element<HTMLFormElement>('join').onsubmit = (event) => {
      event.preventDefault();
      session.inviteCode = code.value;
      session.join(code.value.toUpperCase());
    };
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
    const code = element<HTMLInputElement>('room-code');
    if (code.value !== session.inviteCode) code.value = session.inviteCode;
    this.renderOptions();
    this.renderProgression();
    this.renderDirectory();
    this.renderRoom();
  }

  private renderOptions() {
    const options = this.options.value;
    element<HTMLInputElement>('list-game').checked = options.listed;
    element<HTMLSelectElement>('layout').value = options.layout;
    const activity = element<HTMLSelectElement>('activity');
    for (const option of activity.options) option.disabled = !supportsActivity(options.layout, option.value as Activity);
    activity.value = options.activity;
    const intensity = element<HTMLSelectElement>('intensity');
    intensity.value = options.intensity;
    element('intensity-label').hidden = intensity.hidden = !showsIntensity(options);
    element('assisted-crew-row').hidden = !offersAssistedCrew(options);
    element<HTMLInputElement>('assisted-crew').checked = options.assistedCrew;
  }

  private renderProgression() {
    const { session } = this;
    const { snapshot, profile, online } = session;
    const joined = Boolean(session.code);
    element('arcade').hidden = joined ? Boolean(snapshot && !snapshot.sortie) : this.joining;
    element('create-profile').hidden = Boolean(profile);
    element<HTMLButtonElement>('create-profile').disabled = !online;
    element<HTMLFormElement>('restore-profile').querySelector('button')!.disabled = !online;
    element('profile-details').hidden = joined && Boolean(profile);
    element('recovery-label').hidden = !profile;
    element<HTMLInputElement>('recovery-code').value = session.recoveryCode;
    element('arcade-wallet').textContent = walletText(profile);
    element('arcade-sorties').hidden = !profile || joined;
    const sorties = new Map(sortieChoices(session).map((choice) => [choice.id, choice]));
    for (const button of element('arcade-sorties').querySelectorAll('button')) {
      const choice = sorties.get(button.dataset.sortie as Sortie);
      button.hidden = !choice;
      button.disabled = !choice?.enabled;
    }
    element('hangar').hidden = !profile || Boolean(session.seat.seat);
    const store = element('unlocks');
    for (const choice of unlockChoices(session)) {
      let button = store.querySelector<HTMLButtonElement>(`button[data-unlock="${choice.id}"]`);
      if (!button) {
        button = document.createElement('button');
        button.dataset.unlock = choice.id;
        button.onclick = () => session.purchase(choice.id as Unlock);
        store.append(button);
      }
      button.textContent = choice.label;
      button.disabled = !choice.enabled;
    }
    element('lobby-earnings').hidden = !snapshot?.sortie;
    const summary = earningsSummary(snapshot, session.earnings);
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
    const { snapshot, profile } = this.session;
    if (!snapshot) return;
    element('room-title').textContent = roomTitle(snapshot);
    for (const choice of seatChoices(snapshot, profile)) {
      let button = this.seatButtons.get(choice.id);
      if (!button) {
        button = document.createElement('button');
        this.seatButtons.set(choice.id, button);
        element('seats').append(button);
        button.onclick = () => this.session.claim(choice.id);
      }
      button.textContent = choice.label;
      button.disabled = !choice.enabled;
    }
  }
}
