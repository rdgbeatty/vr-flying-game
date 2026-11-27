import type { World } from '@iwsdk/core';
import { layouts } from '../../shared/aircraft.ts';
import { supportsActivity } from '../../shared/strike.ts';
import { ImmersiveMenu, type MenuRow } from '../immersive-menu.ts';
import type { ClientSession } from '../session.ts';
import {
  activityLabels, activityOrder, intensityLabels, intensityOrder, layoutOrder, nextOf, offersAssistedCrew, showsIntensity,
  sliders, stepSlider, vrRefreshRates, vrResolutions, withLayout, type CockpitSettings, type LobbyOptions, type Store,
} from '../settings.ts';
import {
  canEndSortie, earningsSummary, gameDirectoryStatus, gameFull, gameLabel, isHost, roomTitle, seatChoices, sortieChoices,
  statusText, unlockChoices, walletText,
} from './lobby-text.ts';

export type MenuPage = 'home' | 'games' | 'join' | 'restore' | 'create' | 'hangar' | 'sandbox' | 'comfort';

export interface ImmersiveLobbyActions {
  copyInvite(): void;
  recenter(): void;
  exitVR(): void;
  /** Lobby navigation changed. Update the game-directory subscription. */
  refresh(): void;
}

const hexDigits = '0123456789ABCDEF';

/** The thumbstick-and-trigger lobby menu shown in VR while the player has no seat. */
export class ImmersiveLobby {
  page: MenuPage = 'home';
  private typedCode = '';
  private dirty = true;
  private readonly menu: ImmersiveMenu;
  private readonly session: ClientSession;
  private readonly options: Store<LobbyOptions>;
  private readonly settings: Store<CockpitSettings>;
  private readonly actions: ImmersiveLobbyActions;

  constructor(world: World, session: ClientSession, options: Store<LobbyOptions>, settings: Store<CockpitSettings>,
    actions: ImmersiveLobbyActions) {
    this.menu = new ImmersiveMenu(world);
    this.session = session;
    this.options = options;
    this.settings = settings;
    this.actions = actions;
  }

  get root() { return this.menu.root; }

  /** Redraw on the next frame. */
  invalidate() { this.dirty = true; }

  /** Ignore a trigger or thumbstick already held when the menu appears. */
  disarm() { this.menu.disarm(); }

  show(page: MenuPage) {
    this.page = page;
    this.dirty = true;
  }

  /** After leaving or losing a room, keep browsing listed games or return home. */
  afterRoomCleared() {
    this.show(this.page === 'games' ? 'games' : 'home');
    this.disarm();
  }

  update(world: World, visible: boolean) {
    if (this.dirty) this.draw();
    this.menu.update(world, visible);
  }

  private open(page: MenuPage) {
    this.show(page);
    this.actions.refresh();
  }

  private draw() {
    this.dirty = false;
    const rows: MenuRow[] = [];
    const action = (label: string, run?: () => void) => rows.push({ label, run });
    const status = statusText(this.session);
    let title = 'Flight Sandbox';
    let detail = status;
    switch (this.page) {
      case 'join':
      case 'restore': {
        const restore = this.page === 'restore';
        title = restore ? 'Restore flight profile' : 'Join a private room';
        detail = status || this.codeEntryDetail(restore ? 64 : 10);
        this.codeEntryRows(rows, restore);
        break;
      }
      case 'games':
        title = 'Join game';
        detail = status || gameDirectoryStatus(this.session);
        this.gamesRows(rows);
        break;
      case 'create':
        title = 'Create game';
        detail = status || walletText(this.session.profile);
        this.createRows(rows);
        break;
      case 'hangar':
        title = 'Spend credits';
        detail = status || walletText(this.session.profile);
        action('Back', () => this.open(this.session.code ? 'home' : 'create'));
        for (const choice of unlockChoices(this.session)) {
          action(choice.label, choice.enabled ? () => this.session.purchase(choice.id) : undefined);
        }
        break;
      case 'sandbox':
        title = 'Sandbox practice';
        this.sandboxRows(rows);
        break;
      case 'comfort':
        title = 'Controls and comfort';
        this.comfortRows(rows);
        break;
      case 'home':
        if (this.session.code) {
          title = 'Room lobby';
          detail = status || (this.session.snapshot ? roomTitle(this.session.snapshot) : this.session.code);
          this.roomRows(rows);
        } else if (this.connected) {
          action('Create game', () => { this.session.setNotice(''); this.open('create'); });
          action('Join game', () => { this.session.setNotice(''); this.open('games'); });
        }
        action('Controls and comfort', () => this.open('comfort'));
        action('Exit VR', () => this.actions.exitVR());
        break;
    }
    this.menu.set(title, detail, rows);
  }

  private get connected() { return this.session.online && !this.session.requestPending; }

  private codeEntryDetail(length: number) {
    return `${this.typedCode.slice(-10) || 'Enter the code'}    ${this.typedCode.length}/${length}`;
  }

  private codeEntryRows(rows: MenuRow[], restore: boolean) {
    const length = restore ? 64 : 10;
    const type = (code: string) => {
      this.typedCode = code;
      this.dirty = true;
      this.session.setNotice('');
    };
    rows.push({ label: 'Back', run: () => this.open(restore ? 'create' : 'games') });
    if (this.typedCode.length === length && this.connected) {
      rows.push({ label: restore ? 'Restore profile' : 'Join room', run: () => {
        if (!restore) return this.session.join(this.typedCode);
        this.session.openProfile(this.typedCode.toLowerCase());
        this.open('create');
      } });
    }
    if (this.typedCode) rows.push({ label: 'Delete last character', run: () => type(this.typedCode.slice(0, -1)) });
    if (this.typedCode.length < length) {
      for (const character of hexDigits) rows.push({ label: character, run: () => type(this.typedCode + character) });
    }
  }

  private gamesRows(rows: MenuRow[]) {
    rows.push({ label: 'Back', run: () => this.open('home') });
    for (const game of this.session.games ?? []) {
      rows.push({ id: game.code, label: gameLabel(game),
        run: this.connected && !gameFull(game) ? () => this.session.join(game.code, true) : undefined });
    }
    rows.push({ label: 'Use an invite code', run: () => {
      this.typedCode = '';
      this.session.setNotice('');
      this.open('join');
    } });
  }

  private visibilityRow(rows: MenuRow[]) {
    const { listed } = this.options.value;
    rows.push({ label: `Visibility · ${listed ? 'Listed' : 'Invite only'}`, run: () => this.options.update({ listed: !listed }) });
  }

  private createRows(rows: MenuRow[]) {
    const { session } = this;
    rows.push({ label: 'Back', run: () => this.open('home') });
    this.visibilityRow(rows);
    if (!session.profile) {
      rows.push({ label: 'Create flight profile', run: session.online ? () => session.openProfile() : undefined });
      rows.push({ label: 'Restore flight profile', run: () => { this.typedCode = ''; this.open('restore'); } });
    } else {
      for (const choice of sortieChoices(session)) {
        rows.push({ label: choice.label,
          run: choice.enabled ? () => session.createSortie(choice.id, this.options.value.listed) : undefined });
      }
      rows.push({ label: `Spend credits · ${session.profile.balance} available`, run: () => this.open('hangar') });
    }
    rows.push({ label: 'Sandbox practice', run: () => this.open('sandbox') });
  }

  private sandboxRows(rows: MenuRow[]) {
    const { options } = this;
    const value = options.value;
    rows.push({ label: 'Back', run: () => this.open('create') });
    rows.push({ label: `Aircraft · ${layouts[value.layout].label}`,
      run: () => options.update(withLayout(value, nextOf(layoutOrder, value.layout))) });
    rows.push({ label: `Activity · ${activityLabels[value.activity]}`,
      run: () => options.update({ activity: nextOf(activityOrder, value.activity, (entry) => supportsActivity(value.layout, entry)) }) });
    if (showsIntensity(value)) {
      rows.push({ label: `Drone intensity · ${intensityLabels[value.intensity]}`,
        run: () => options.update({ intensity: nextOf(intensityOrder, value.intensity) }) });
    }
    if (offersAssistedCrew(value)) {
      rows.push({ label: `Assisted Crew · ${value.assistedCrew ? 'On' : 'Off'}`,
        run: () => options.update({ assistedCrew: !value.assistedCrew }) });
    }
    this.visibilityRow(rows);
    if (this.connected) rows.push({ label: 'Start sandbox', run: () => this.session.createSandbox(options.value) });
  }

  private comfortRows(rows: MenuRow[]) {
    const { settings } = this;
    const value = settings.value;
    rows.push({ label: 'Back', run: () => this.open('home') });
    rows.push({ label: 'Pilot · Grip the stick and squeeze trigger to fire' });
    rows.push({ label: 'Gunner · Aim with the amber grip and squeeze trigger' });
    rows.push({ label: 'Lobby · Reach for the lap tablet and squeeze trigger' });
    rows.push({ label: 'Recenter view', run: () => this.actions.recenter() });
    rows.push({ label: `Stick on left · ${value.mirror ? 'On' : 'Off'}`, run: () => settings.update({ mirror: !value.mirror }) });
    rows.push({ label: `Larger readouts · ${value.largeHud ? 'On' : 'Off'}`, run: () => settings.update({ largeHud: !value.largeHud }) });
    const resolution = vrResolutions.find((entry) => entry.value === value.vrResolution) ?? vrResolutions[1];
    rows.push({ label: `Resolution on next entry · ${resolution.label}`,
      run: () => settings.update({ vrResolution: nextOf(vrResolutions, resolution).value }) });
    const refresh = vrRefreshRates.find((entry) => entry.value === value.vrRefresh) ?? vrRefreshRates[0];
    rows.push({ label: `Refresh on next entry · ${refresh.label}`,
      run: () => settings.update({ vrRefresh: nextOf(vrRefreshRates, refresh).value }) });
    for (const key of ['sensitivity', 'seatHeight'] as const) {
      rows.push({ label: `${sliders[key].label} · ${value[key].toFixed(2)}`,
        run: () => settings.update({ [key]: stepSlider(key, value[key]) }) });
    }
  }

  private roomRows(rows: MenuRow[]) {
    const { session } = this;
    const { snapshot, profile } = session;
    if (snapshot) {
      for (const choice of seatChoices(snapshot, profile)) {
        rows.push({ label: choice.label, run: choice.enabled ? () => session.claim(choice.id) : undefined });
      }
    }
    if (snapshot?.sortie) {
      if (!profile) rows.push({ label: 'Create flight profile', run: session.online ? () => session.openProfile() : undefined });
      else rows.push({ label: `Spend credits · ${profile.balance} available`, run: () => this.open('hangar') });
      if (session.earnings) rows.push({ label: earningsSummary(snapshot, session.earnings) ?? '' });
    }
    if (isHost(session)) {
      rows.push({ label: 'Retry sortie', run: () => session.restart() });
      if (canEndSortie(session)) rows.push({ label: 'End sortie for crew', run: () => session.endSortie() });
    }
    rows.push({ label: snapshot?.listed ? 'Copy invite link' : `Copy invite · ${session.code}`, run: () => this.actions.copyInvite() });
    rows.push({ label: 'Leave room', run: () => session.leave() });
  }
}
