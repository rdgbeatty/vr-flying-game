import { copyRunStats } from '../copy-run-stats.ts';
import type { Archetype } from '../../shared/aircraft.ts';
import { element } from '../dom.ts';
import type { ClientSession } from '../session.ts';
import type { CockpitSettings, LobbyOptions, Store } from '../settings.ts';
import { LobbyMenu, type MenuSection, type MenuTile, type MenuView } from './lobby-menu.ts';

export interface DesktopLobbyActions {
  copyInvite(): void;
  /** Lobby navigation changed. Re-render and update the game-directory subscription. */
  refresh(): void;
}

/** The structure of a view: when it is unchanged, tiles update in place so keyboard focus stays put. */
const structure = (page: string, view: MenuView) => [page, view.entry ?? '', ...view.sections.map((section) =>
  `${section.heading ?? ''}:${section.tiles.map((tile) => `${tile.id}/${tile.size}/${tile.image ?? ''}`).join(',')}`)].join('|');

/** The desktop home page, briefing and room lobby: the shared lobby menu drawn as buttons in `index.html`. */
export class DesktopLobby {
  readonly menu: LobbyMenu;
  private images = new Map<Archetype, string>();
  private layout = '';
  private readonly tiles = new Map<string, HTMLButtonElement>();
  private view?: MenuView;
  private readonly session: ClientSession;

  constructor(session: ClientSession, options: Store<LobbyOptions>, settings: Store<CockpitSettings>,
    actions: DesktopLobbyActions) {
    this.session = session;
    this.menu = new LobbyMenu(session, options, settings, {
      copyInvite: actions.copyInvite, changed: actions.refresh,
      copyStats: async (summary) => {
        if (await copyRunStats(summary)) session.setNotice('Run stats copied.');
      },
    },
      'desktop');
    element('lobby-back').onclick = () => this.view?.back?.();
    const field = element<HTMLInputElement>('code-input');
    field.oninput = () => {
      if (this.view?.entry === 'join') session.inviteCode = field.value;
    };
    element<HTMLFormElement>('code-entry').onsubmit = (event) => {
      event.preventDefault();
      if (this.view?.entry === 'restore') {
        session.restoreProfile(field.value.toLowerCase());
        field.value = '';
        this.menu.open('settings');
      } else {
        session.inviteCode = field.value;
        session.join(field.value.toUpperCase());
      }
    };
  }

  /** Showing the listed-game directory. */
  get joining() { return this.menu.browsing; }

  get planning() { return this.menu.planning; }

  setImages(images: Map<Archetype, string>) {
    this.images = images;
    this.layout = '';
  }

  /** After a flight alone, plan the next one. After leaving or losing a room, keep browsing listed games or return home. */
  afterRoomCleared(solo: boolean) { this.menu.reset(true, solo); }

  render() {
    const { session } = this;
    element('status').textContent = session.notice;
    element('lobby').hidden = Boolean(session.seat.seat);
    const view = this.view = this.menu.view();
    element('title').textContent = view.title;
    element('lobby-back').hidden = !view.back;
    element('lobby-detail').textContent = view.detail;
    element('lobby-notes').replaceChildren(...view.notes.map((note) => {
      const line = document.createElement('p');
      line.textContent = note;
      return line;
    }));
    this.renderEntry(view);
    const layout = structure(this.menu.page, view);
    if (layout !== this.layout) {
      this.layout = layout;
      this.tiles.clear();
      element('lobby-sections').replaceChildren(...view.sections.filter((section) => section.tiles.length)
        .map((section) => this.section(section)));
    }
    for (const section of view.sections) for (const tile of section.tiles) this.fill(this.tiles.get(tile.id)!, tile);
  }

  private renderEntry(view: MenuView) {
    const { session } = this;
    const entry = view.entry;
    const form = element<HTMLFormElement>('code-entry');
    form.hidden = entry !== 'join' && entry !== 'restore';
    const field = element<HTMLInputElement>('code-input');
    const restore = entry === 'restore';
    if (form.dataset.kind !== entry) {
      form.dataset.kind = entry ?? '';
      field.value = '';
      field.type = restore ? 'password' : 'text';
      field.maxLength = restore ? 64 : 10;
      field.pattern = restore ? '[a-fA-F0-9]{64}' : '[a-fA-F0-9]{10}';
      element('code-label').textContent = restore ? 'Recovery code from your other browser' : 'Room code';
      element('code-submit').textContent = restore ? 'Restore profile' : 'Join game';
    }
    if (entry === 'join' && field.value !== session.inviteCode) field.value = session.inviteCode;
    element<HTMLButtonElement>('code-submit').disabled = !session.online || session.requestPending;
    element('recovery-label').hidden = entry !== 'recovery';
    element<HTMLInputElement>('recovery-code').value = entry === 'recovery' ? session.recoveryCode : '';
  }

  private section(section: MenuSection) {
    const group = document.createElement('div');
    group.className = 'tile-section';
    if (section.heading) {
      const heading = document.createElement('h2');
      heading.textContent = section.heading;
      group.append(heading);
    }
    const grid = document.createElement('div');
    grid.className = 'tiles';
    grid.setAttribute('role', 'group');
    if (section.heading) grid.setAttribute('aria-label', section.heading);
    for (const tile of section.tiles) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `tile tile-${tile.size}`;
      button.dataset.tile = tile.id;
      if (tile.image) {
        const picture = document.createElement('img');
        picture.alt = '';
        picture.src = this.images.get(tile.image) ?? '';
        picture.hidden = !this.images.has(tile.image);
        button.append(picture);
      }
      for (const part of ['badge', 'label', 'detail']) {
        const span = document.createElement(part === 'label' ? 'strong' : 'span');
        span.className = `tile-${part}`;
        button.append(span);
      }
      button.onclick = () => this.tileRun(tile.id);
      this.tiles.set(tile.id, button);
      grid.append(button);
    }
    group.append(grid);
    return group;
  }

  /** Runs the tile from the latest view, since its action may have changed since the button was made. */
  private tileRun(id: string) {
    for (const section of this.view?.sections ?? []) section.tiles.find((tile) => tile.id === id)?.run?.();
  }

  private fill(button: HTMLButtonElement, tile: MenuTile) {
    button.setAttribute('aria-label', tile.label);
    if (tile.detail) button.setAttribute('aria-description', tile.detail);
    else button.removeAttribute('aria-description');
    button.disabled = !tile.run;
    button.classList.toggle('primary', Boolean(tile.primary));
    button.classList.toggle('chosen', Boolean(tile.selected));
    if (tile.selected) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
    button.querySelector('.tile-label')!.textContent = tile.label;
    button.querySelector('.tile-detail')!.textContent = tile.detail ?? '';
    const badge = button.querySelector<HTMLElement>('.tile-badge')!;
    badge.textContent = tile.badge ?? '';
    badge.hidden = !tile.badge;
  }
}
