import { Vector3 } from '@iwsdk/core';
import type { SeatControls, SwitchAction } from './cockpit-actions.ts';

// Seat-local positions of cockpit controls in metres, relative to the eye point.

export const controlLocations = {
  stick: new Vector3(0.25, -0.42, -0.53),
  throttle: new Vector3(-0.31, -0.43, -0.48),
  aim: new Vector3(0.22, -0.38, -0.39),
  recenter: new Vector3(-0.075, -0.31, -0.50),
  assist: new Vector3(-0.23, -0.31, -0.50),
  reset: new Vector3(0.09, -0.31, -0.50),
  drop: new Vector3(0.42, -0.33, -0.47),
  restart: new Vector3(-0.42, -0.34, -0.50),
  mark: new Vector3(-0.32, -0.30, -0.48),
  cycle: new Vector3(-0.15, -0.30, -0.48),
  hold: new Vector3(0.42, -0.47, -0.42),
  zoom: new Vector3(0.02, -0.30, -0.48),
  reach: new Vector3(0.33, -0.39, -0.43),
  'gunner-help': new Vector3(0.39, -0.27, -0.49),
  lobby: new Vector3(0.015, -0.56, -0.29),
  'switch-seat': new Vector3(0.093, -0.56, -0.29),
};
const gunnerRestart = new Vector3(-0.32, -0.44, -0.43);
const gunnerRecenter = new Vector3(-0.15, -0.44, -0.43);
/** The lobby half of the lap tablet when it also offers a seat change. */
const assistedLobby = new Vector3(-0.063, -0.56, -0.29);

export function switchLocation({ capabilities, seatSwitch }: SeatControls, action: SwitchAction) {
  if (action === 'lobby' && seatSwitch.label) return assistedLobby;
  if (capabilities.role === 'observer') {
    if (action === 'restart') return gunnerRestart;
    if (action === 'recenter') return gunnerRecenter;
  }
  return controlLocations[action];
}

/** The powered-nose yoke handle for one hand, moved fore or aft by the Reach setting. */
export function noseGrip(side: 'left' | 'right', reach: number, out: Vector3) {
  return out.set(side === 'left' ? -0.16 : 0.16, -0.36, -0.42 + reach);
}
