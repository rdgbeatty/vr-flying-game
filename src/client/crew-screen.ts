import type { World } from '@iwsdk/core';
import { crewScreenSize } from '../scene-assets/control-panel.scene-asset.ts';
import type { SeatControls } from './cockpit-actions.ts';
import { CrewMenu, type CrewMenuActions } from './cockpit-menu.ts';
import type { FrameTiming } from './frame-timing.ts';
import { ImmersiveMenu } from './immersive-menu.ts';
import type { ClientSession } from './session.ts';
import type { CockpitSettings, Store } from './settings.ts';

/** Redraw at most this often while something on the screen changes. */
const REFRESH_MS = 250;

/**
 * The crew screen in the cockpit: the crew menu drawn by the lobby's tile renderer on a screen built into a side
 * console. Touch, thumbstick, A and B work as in the lobby, but only from a controller held at the screen, so the
 * same buttons keep flying the aircraft everywhere else.
 */
export class CrewScreen {
  readonly menu: CrewMenu;
  private readonly panel = new ImmersiveMenu('Crew screen', {
    width: crewScreenSize.width, pixels: crewScreenSize.pixels, nearOnly: true, hint: 'Touch a tile  ·  At the screen: stick, A, B',
  });
  private dirty = true;
  private refreshAt = 0;
  private lastFps = -1;
  private lastSlow = -1;
  private readonly timing: FrameTiming;

  constructor(session: ClientSession, controls: SeatControls, settings: Store<CockpitSettings>, actions: Omit<CrewMenuActions, 'changed'>,
    timing: FrameTiming) {
    this.timing = timing;
    this.menu = new CrewMenu(session, controls, settings, { ...actions, changed: () => this.invalidate(true) },
      { platform: 'vr', timing });
  }

  get root() { return this.panel.root; }

  /** Hands at the screen, whose buttons and sticks the screen takes from the flight controls. */
  get near() { return this.panel.near; }

  /** Redraw soon, or on the next frame for the player's own press. */
  invalidate(now = false) {
    this.dirty = true;
    if (now) this.refreshAt = 0;
  }

  /** A new seat starts on the Mission page with nothing pending. */
  reset() {
    this.menu.reset();
    this.panel.disarm();
    this.dirty = true;
  }

  update(world: World, now: number, active: boolean) {
    const { timing } = this;
    if (this.menu.page === 'performance' && (timing.fps !== this.lastFps || timing.slowFrames !== this.lastSlow)) {
      this.lastFps = timing.fps;
      this.lastSlow = timing.slowFrames;
      this.dirty = true;
    }
    if (this.menu.expire()) this.invalidate(true);
    if (this.dirty && now >= this.refreshAt) {
      this.dirty = false;
      this.refreshAt = now + REFRESH_MS;
      this.panel.show(this.menu.view());
    }
    this.panel.update(world, active);
  }
}
