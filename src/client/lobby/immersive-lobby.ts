import type { World } from '@iwsdk/core';
import type { Archetype } from '../../shared/aircraft.ts';
import { mission } from '../../shared/missions/catalog.ts';
import { crewedAircraft } from '../../shared/missions/plan.ts';
import type { Sortie } from '../../shared/progression.ts';
import type { Activity } from '../../shared/strike.ts';
import { ImmersiveMenu, type MenuRow } from '../immersive-menu.ts';
import type { ClientSession } from '../session.ts';
import {
  nextOf, sliders, stepSlider, vrRefreshRates, vrResolutions,
  type CockpitSettings, type LobbyOptions, type Store,
} from '../settings.ts';
import {
  aircraftChoices, aircraftEditable, canEndSortie, crewReady, difficultyChoices, earningsSummary, gameDirectoryStatus, gameFull,
  gameLabel, missionBrief, missionChoices, missionRequest, phaseNames, planSummary, roomTitle, seatChoices, selectedMission,
  sharedSummary, statusText, suggestionText, unlockChoices, walletText, type LobbyChoice,
} from './lobby-text.ts';

export type MenuPage = 'home' | 'games' | 'join' | 'restore' | 'create' | 'hangar' | 'comfort';

export interface ImmersiveLobbyActions {
  copyInvite(): void;
  recenter(): void;
  exitVR(): void;
  /** Lobby navigation changed. Update the game-directory subscription. */
  refresh(): void;
}

const hexDigits = '0123456789ABCDEF';

/** The thumbstick-and-trigger lobby menu shown in VR while the player has no seat aboard an aircraft. */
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
    this.menu = new ImmersiveMenu('Immersive flight lobby');
    this.menu.root.position.set(0, 1.55, 239);
    world.createTransformEntity(this.menu.root);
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
      case 'comfort':
        title = 'Controls and comfort';
        this.comfortRows(rows);
        break;
      case 'home': {
        const snapshot = this.session.snapshot;
        if (this.session.code) {
          title = snapshot ? `${phaseNames[snapshot.phase]} · ${roomTitle(snapshot)}` : 'Room lobby';
          detail = status || (snapshot ? planSummary(snapshot.plan) : this.session.code);
          this.roomRows(rows);
        } else if (this.connected) {
          action('Create game', () => { this.session.setNotice(''); this.open('create'); });
          action('Join game', () => { this.session.setNotice(''); this.open('games'); });
        }
        action('Controls and comfort', () => this.open('comfort'));
        action('Exit VR', () => this.actions.exitVR());
        break;
      }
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

  /** Arcade comes first. Sandbox stays available for testing but earns nothing. */
  private createRows(rows: MenuRow[]) {
    const { session } = this;
    const { listed } = this.options.value;
    rows.push({ label: 'Back', run: () => this.open('home') });
    if (!session.profile) {
      rows.push({ label: 'Create flight profile', run: session.online ? () => session.openProfile() : undefined });
      rows.push({ label: 'Restore flight profile', run: () => { this.typedCode = ''; this.open('restore'); } });
    } else {
      rows.push({ label: 'Start arcade game', run: this.connected ? () => session.create('arcade', listed) : undefined });
      rows.push({ label: `Spend credits · ${session.profile.balance} available`, run: () => this.open('hangar') });
    }
    this.visibilityRow(rows);
    rows.push({ label: 'Sandbox practice · testing, no credits',
      run: this.connected ? () => session.create('sandbox', listed) : undefined });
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

  /**
   * Each plan choice cycles. The host's mission choice sends a whole plan and a guest's becomes a suggestion.
   * Either player offers aircraft for the crew positions they may change; only the host sets difficulty and Assisted Crew.
   */
  private planRows(rows: MenuRow[]) {
    const { session } = this;
    const snapshot = session.snapshot!;
    const { plan } = snapshot;
    const hosting = session.hosting;
    const cycle = <T extends string>(label: string, choices: readonly LobbyChoice<T>[], current: T, apply?: (next: T) => void) => {
      const selected = choices.find(({ id }) => id === current);
      rows.push({ label: `${label} · ${selected?.label ?? 'None'}`, run: apply && choices.length > 1 ? () => {
        apply(nextOf(choices.map(({ id }) => id), current));
      } : undefined });
    };
    cycle<Activity | Sortie>(hosting ? 'Mission' : 'Suggest mission', missionChoices(session), selectedMission(session)!, (next) => {
      const request = missionRequest(session, next);
      if (hosting) {
        if (request) session.setPlan(request);
      } else session.suggest(request ?? null);
    });
    const suggestion = suggestionText(session);
    if (suggestion && snapshot.suggestion) {
      const proposed = snapshot.suggestion.plan;
      rows.push(hosting ? { label: `Accept · ${suggestion}`, run: () => session.setPlan(proposed) } :
        { label: `${suggestion} · Select to withdraw`, run: () => session.suggest(null) });
    }
    const slots = [['Aircraft', 0], ['Second aircraft', 1]] as const;
    for (const [label, slot] of slots) {
      const choices = aircraftChoices(session, slot);
      if (!choices.length) continue;
      cycle<Archetype | 'none'>(label, choices, plan.aircraft[slot] ?? 'none', aircraftEditable(session, slot) ?
        (next) => session.setAircraft(slot, next === 'none' ? null : next) : undefined);
    }
    const difficulty = difficultyChoices(plan);
    if (difficulty.length) {
      cycle(mission(plan.mission).intensity === 'drones' ? 'Drone intensity' : 'Armor difficulty',
        difficulty, plan.intensity ?? 'standard', hosting ? (intensity) => session.setPlan({ ...plan, intensity }) : undefined);
    }
    if (plan.aircraft.some(crewedAircraft)) {
      rows.push({ label: `Assisted Crew · ${plan.assistedCrew ? 'On' : 'Off'}`, run: hosting ? () => {
        const { assistedCrew: _, ...rest } = plan;
        session.setPlan(plan.assistedCrew ? rest : { ...rest, assistedCrew: true });
      } : undefined });
    }
    const shared = sharedSummary(session);
    if (shared) rows.push({ label: shared });
    if (snapshot.issue) rows.push({ label: snapshot.issue });
  }

  private roomRows(rows: MenuRow[]) {
    const { session } = this;
    const { snapshot, profile, playerId } = session;
    if (!snapshot) return;
    const briefing = snapshot.phase === 'briefing';
    const hosting = session.hosting;
    if (briefing) this.planRows(rows);
    if (briefing) {
      for (const label of missionBrief(snapshot.plan)) rows.push({ label });
    }
    for (const choice of seatChoices(snapshot, profile, playerId)) {
      rows.push({ label: choice.label, run: choice.enabled ? () => session.claim(choice.id) : undefined });
    }
    const reservation = session.reservation;
    if (briefing && reservation) {
      rows.push({ label: reservation.ready ? 'Ready ✓ · Select to wait' : 'Ready', run: () => session.setReady(!reservation.ready) });
    }
    if (briefing && hosting) {
      rows.push({ label: crewReady(snapshot) ? 'Launch' : snapshot.issue ? 'Launch · Choose a mission this crew can fly' :
        'Launch · Waiting for every player to be ready',
        run: crewReady(snapshot) ? () => session.launch() : undefined });
    }
    if (snapshot.mode === 'arcade') {
      if (!profile) rows.push({ label: 'Create flight profile', run: session.online ? () => session.openProfile() : undefined });
      else if (briefing) rows.push({ label: `Spend credits · ${profile.balance} available`, run: () => this.open('hangar') });
      const summary = earningsSummary(snapshot, session.earnings);
      if (summary && session.earnings) rows.push({ label: summary });
    }
    if (hosting && !briefing) {
      if (snapshot.strike) {
        rows.push(snapshot.mode === 'arcade' && snapshot.issue ? { label: `Retry · ${snapshot.issue}` } :
          { label: 'Retry', run: () => session.restart() });
      }
      if (canEndSortie(session)) rows.push({ label: 'End mission for crew', run: () => session.endSortie() });
      rows.push({ label: 'Back to briefing', run: () => session.openBriefing() });
    }
    rows.push({ label: snapshot.listed ? 'Copy invite link' : `Copy invite · ${session.code}`, run: () => this.actions.copyInvite() });
    rows.push({ label: 'Leave room', run: () => session.leave() });
  }
}
