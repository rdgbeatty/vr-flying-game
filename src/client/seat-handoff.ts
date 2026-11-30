import { BackSide, Mesh, MeshBasicMaterial, SphereGeometry, type World } from '@iwsdk/core';
import { clamp } from '../shared/flight-math.ts';
import { element } from './dom.ts';
import { noSeatSwitch, seatSwitchOffer, type SeatSwitchOffer } from './seat-context.ts';
import type { ClientSession } from './session.ts';

const FADE_IN_MS = 90;
const FADE_OUT_MS = 180;
const TIMEOUT_MS = 3000;

/**
 * Assisted Crew seat changes. In VR the view fades to black before the request is sent
 * and fades back in once the server moves the player.
 */
export class SeatHandoff {
  offer: SeatSwitchOffer = noSeatSwitch;
  private request?: { from: string; to: string; at: number; sent: boolean };
  private fadeOutAt = -Infinity;
  private lossAt = -Infinity;
  private recoveryAt = -Infinity;
  private waitingForRespawn = false;
  private readonly desktopFade = element('aircraft-loss-fade');
  private readonly fade = new Mesh(new SphereGeometry(0.24, 12, 8), new MeshBasicMaterial({
    color: 0x000000, side: BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  private readonly session: ClientSession;

  constructor(world: World, session: ClientSession) {
    this.session = session;
    this.fade.name = 'Seat handoff fade';
    this.fade.renderOrder = 1000;
    this.fade.visible = false;
    world.createTransformEntity(this.fade);
    world.player.head.add(this.fade);
  }

  get pending() { return this.request !== undefined; }

  /** Starts a change to the other seat. Returns false when that seat is unavailable. */
  begin(now: number) {
    const { seat, alternateSeat } = this.session.seat;
    if (!seat || !alternateSeat || alternateSeat.occupant) return false;
    this.request = { from: seat.id, to: alternateSeat.id, at: now, sent: false };
    this.refresh();
    return true;
  }

  /** Ends a pending change and fades the view back in. */
  finish(now: number) {
    if (!this.request) return;
    this.request = undefined;
    this.fadeOutAt = now;
    this.refresh();
  }

  /** Fades in after any seat change in VR. */
  reveal(now: number) { this.fadeOutAt = now; }

  aircraftLoss(now: number, lost: boolean, waiting: boolean) {
    if (lost || waiting && !this.waitingForRespawn) {
      this.lossAt = now;
      this.recoveryAt = waiting ? -Infinity : now + 400;
    } else if (!waiting && this.waitingForRespawn) {
      this.recoveryAt = now;
    }
    this.waitingForRespawn = waiting;
  }

  reset() {
    this.request = undefined;
    this.fadeOutAt = -Infinity;
    this.fade.visible = false;
    this.lossAt = this.recoveryAt = -Infinity;
    this.waitingForRespawn = false;
    this.desktopFade.classList.remove('dark');
    this.refresh();
  }

  /** Recomputes the offer from the session's seat context. */
  refresh() { this.offer = seatSwitchOffer(this.session.seat, this.pending); }

  /** Animates the fade and sends the request once the view is dark. Returns true if the request timed out. */
  update(now: number, immersive: boolean) {
    let timedOut = false;
    if (this.request && now - this.request.at >= TIMEOUT_MS) {
      this.finish(now);
      timedOut = true;
    }
    const request = this.request;
    const seatOpacity = request ? clamp((now - request.at) / FADE_IN_MS, 0, 1)
      : clamp(1 - (now - this.fadeOutAt) / FADE_OUT_MS, 0, 1);
    const lossOpacity = Math.min(clamp((now - this.lossAt) / FADE_IN_MS, 0, 1),
      this.waitingForRespawn ? 1 : clamp(1 - (now - this.recoveryAt) / FADE_OUT_MS, 0, 1));
    const opacity = Math.max(seatOpacity, lossOpacity);
    this.fade.visible = immersive && opacity > 0;
    this.fade.material.opacity = opacity;
    this.desktopFade.classList.toggle('dark', !immersive && (this.waitingForRespawn || now < this.recoveryAt));
    if (request && !request.sent && (!immersive || seatOpacity === 1)) {
      request.sent = true;
      this.session.send({ type: 'switch-seat', from: request.from, seat: request.to, seq: this.session.nextSequence() });
    }
    return timedOut;
  }
}
