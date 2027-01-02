import type { World } from '@iwsdk/core';
import type { Archetype } from '../../shared/aircraft.ts';
import { ImmersiveMenu } from '../immersive-menu.ts';
import type { ClientSession } from '../session.ts';
import type { CockpitSettings, LobbyOptions, Store } from '../settings.ts';
import { LobbyMenu, type LobbyMenuActions, type LobbyPage } from './lobby-menu.ts';

export type ImmersiveLobbyActions = Required<Pick<LobbyMenuActions, 'copyInvite' | 'recenter' | 'exitVR' | 'changed'>>;

/**
 * The VR lobby sits in front of the seated player outside flight. Controllers point at its tiles from a
 * distance, and players using hand tracking can reach the panel with a fingertip.
 */
export class ImmersiveLobby {
  readonly menu: LobbyMenu;
  private dirty = true;
  desk?: () => void;
  readonly panel = new ImmersiveMenu('Immersive flight lobby', {
    width: 0.64, pixels: [1024, 768], controllerLaser: true,
    hint: 'Point + trigger  ·  Stick + A/X  ·  B/Y: Back',
  });

  constructor(world: World, session: ClientSession, options: Store<LobbyOptions>, settings: Store<CockpitSettings>,
    actions: ImmersiveLobbyActions) {
    this.menu = new LobbyMenu(session, options, settings, actions, 'vr');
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

  /** Ignore a trigger, button, stick or fingertip already pressed when the menu appears. */
  disarm() { this.panel.disarm(); }

  show(page: LobbyPage) {
    this.menu.page = page;
    this.dirty = true;
  }

  /** After leaving or losing a room, keep browsing listed games or return home. */
  afterRoomCleared(solo: boolean) {
    this.menu.reset(true, solo && !this.desk);
    this.dirty = true;
    this.disarm();
  }

  update(world: World, visible: boolean) {
    if (this.dirty) {
      this.dirty = false;
      const view = this.menu.view();
      if (this.desk && (this.page === 'home' || this.page === 'plan') && view.sections[0]?.tiles.some(t => t.id === 'start' || t.id === 'mission')) {
        this.panel.show({ ...view, sections: [{ tiles: [{ id: 'desk', label: 'Dispatch desk', size: 'small', run: this.desk }] }, ...view.sections] });
      } else this.panel.show(view);
    }
    this.panel.update(world, visible);
  }
}
