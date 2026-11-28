import type { World } from '@iwsdk/core';
import type { Archetype } from '../../shared/aircraft.ts';
import { ImmersiveMenu } from '../immersive-menu.ts';
import type { ClientSession } from '../session.ts';
import type { CockpitSettings, LobbyOptions, Store } from '../settings.ts';
import { LobbyMenu, type LobbyMenuActions, type LobbyPage } from './lobby-menu.ts';

export type ImmersiveLobbyActions = Required<Pick<LobbyMenuActions, 'copyInvite' | 'recenter' | 'exitVR' | 'changed'>>;

/**
 * The VR lobby: a touch panel in front of the seated player while they have no seat aboard a flying aircraft.
 * It sits within arm's reach, tilted back like a lectern, so a fingertip or controller tip can press its tiles.
 */
export class ImmersiveLobby {
  readonly menu: LobbyMenu;
  private dirty = true;
  private readonly panel = new ImmersiveMenu('Immersive flight lobby');

  constructor(world: World, session: ClientSession, options: Store<LobbyOptions>, settings: Store<CockpitSettings>,
    actions: ImmersiveLobbyActions, practice: boolean) {
    this.menu = new LobbyMenu(session, options, settings, actions, { platform: 'vr', practice });
    // The lobby eye is at (0, 1.55, 240.15): put the panel about half a metre ahead of it and below eye level.
    this.panel.root.position.set(0, 1.33, 239.62);
    this.panel.root.rotation.x = -0.3;
    world.createTransformEntity(this.panel.root);
  }

  get root() { return this.panel.root; }

  get page(): LobbyPage { return this.menu.page; }

  setImages(images: Map<Archetype, CanvasImageSource>) { this.panel.setImages(images); }

  /** Redraw on the next frame. */
  invalidate() { this.dirty = true; }

  /** Ignore a button, stick or fingertip already pressed when the menu appears. */
  disarm() { this.panel.disarm(); }

  show(page: LobbyPage) {
    this.menu.page = page;
    this.dirty = true;
  }

  /** After leaving or losing a room, keep browsing listed games or return home. */
  afterRoomCleared() {
    this.menu.reset(true);
    this.dirty = true;
    this.disarm();
  }

  update(world: World, visible: boolean) {
    if (this.dirty) {
      this.dirty = false;
      this.panel.show(this.menu.view());
    }
    this.panel.update(world, visible);
  }
}
