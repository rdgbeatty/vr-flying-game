import { BackSide, Mesh, MeshBasicMaterial, SphereGeometry, type World } from '@iwsdk/core';
import { clamp } from '../shared/flight-math.ts';
import { noSeatSwitch, seatSwitchOffer, type SeatSwitchOffer } from './seat-context.ts';
import type { ClientSession } from './session.ts';

const FADE_IN_MS = 90;
const FADE_OUT_MS = 180;
const TIMEOUT_MS = 3000;

/**
 * Moving to a vacant seat or accepting a crew swap. In VR the view fades to black before the move is sent
 * and fades back in once the server moves the player. The same fade covers a line-up after service (ADR 61).
 */
export class SeatHandoff {
  offer: SeatSwitchOffer = noSeatSwitch;
  private request?: { from: string; to: string; swap?: number; at: number; sent: boolean };
  private fadeOutAt = -Infinity;
  /** When the server began a line-up, which holds the view dark until the aircraft has moved. */
  private coverAt?: number;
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
    const { seat, alternateSeat, seatSwap } = this.session.seat;
    if (!seat || !alternateSeat || (alternateSeat.occupant && seatSwap?.to !== seat.occupant)) return false;
    this.request = { from: seat.id, to: alternateSeat.id, swap: seatSwap?.id, at: now, sent: false };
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

  /** Fades out while the server lines the aircraft up, and back in once it has moved. */
  cover(active: boolean, now: number) {
    if (active === (this.coverAt !== undefined)) return;
    if (active) this.coverAt = now;
    else {
      this.coverAt = undefined;
      this.fadeOutAt = now;
    }
  }

  reset() {
    this.request = undefined;
    this.coverAt = undefined;
    this.fadeOutAt = -Infinity;
    this.fade.visible = false;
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
    const darkSince = request?.at ?? this.coverAt;
    const seatOpacity = darkSince !== undefined ? clamp((now - darkSince) / FADE_IN_MS, 0, 1)
      : clamp(1 - (now - this.fadeOutAt) / FADE_OUT_MS, 0, 1);
    this.fade.visible = immersive && seatOpacity > 0;
    this.fade.material.opacity = seatOpacity;
    if (request && !request.sent && (!immersive || seatOpacity === 1)) {
      request.sent = true;
      const seq = this.session.nextSequence();
      this.session.send(request.swap === undefined ? { type: 'switch-seat', from: request.from, seat: request.to, seq } :
        { type: 'accept-seat-swap', request: request.swap, seq });
    }
    return timedOut;
  }
}
