import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Object3D, Quaternion, Vector3, type World } from '@iwsdk/core';
import { PlayerRig } from '../src/client/player-rig.ts';
import type { CockpitInput } from '../src/client/input.ts';
import type { CockpitSettings, Store } from '../src/client/settings.ts';

/** A headset whose pose and tracking state the test sets frame by frame. */
function headset() {
  const listeners = new Set<() => void>();
  const head = { position: new Vector3(), orientation: new Quaternion(), emulated: false };
  const reference = {
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  const frame = {
    getViewerPose: () => ({
      emulatedPosition: head.emulated,
      transform: { position: head.position, orientation: head.orientation },
    }),
  };
  const session = { visibilityState: 'visible' as XRVisibilityState };
  const player = Object.assign(new Object3D(), { head: new Object3D() });
  const world = { player, xrFrame: frame, xrReferenceSpace: reference, session } as unknown as World;
  const settings = { value: { seatHeight: 0 } } as Store<CockpitSettings>;
  const rig = new PlayerRig(world, {} as HTMLElement, settings);
  const input = { resetTransient() {}, eye: new Vector3() } as unknown as CockpitInput;
  rig.seatInLobby();
  return {
    rig, head, session, player,
    reset: () => { for (const listener of listeners) listener(); },
    frames(count: number) { for (let i = 0; i < count; i++) rig.updateXR(input, 1 / 72, false, undefined); },
    /** The tracked head's position in the world. */
    eye: () => head.position.clone().applyQuaternion(player.quaternion).add(player.position),
    /** The tracked head's facing in the world, in radians clockwise from -Z. */
    heading() {
      const forward = new Vector3(0, 0, -1).applyQuaternion(head.orientation).applyQuaternion(player.quaternion);
      return Math.atan2(forward.x, -forward.z);
    },
  };
}

const lobbyEye = new Vector3(0, 1.55, 240.15);
const turned = (yaw: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);

test('entering VR calibrates on settled tracking, not the first frames', () => {
  const vr = headset();
  // The first frames report a stale, untracked pose facing away from the menu.
  vr.head.emulated = true;
  vr.head.orientation.copy(turned(2.5));
  vr.rig.startSession();
  vr.frames(10);
  // Tracking settles with the player facing somewhere else in the room.
  vr.head.emulated = false;
  vr.head.position.set(0.4, 1.2, -0.3);
  vr.head.orientation.copy(turned(-1.1));
  vr.frames(30);
  assert.ok(Math.abs(vr.heading()) < 1e-6, 'the menu is straight ahead');
  assert.ok(vr.eye().distanceTo(lobbyEye) < 1e-6, 'the head is at the lobby eye point');
});

test('calibration waits while the headset hides the session', () => {
  const vr = headset();
  vr.rig.startSession();
  vr.session.visibilityState = 'visible-blurred';
  vr.head.orientation.copy(turned(1));
  vr.frames(40);
  vr.session.visibilityState = 'visible';
  vr.head.orientation.copy(turned(-0.5));
  vr.frames(30);
  assert.ok(Math.abs(vr.heading()) < 1e-6);
});

test('a headset without positional tracking is still calibrated', () => {
  const vr = headset();
  vr.head.emulated = true;
  vr.head.orientation.copy(turned(0.7));
  vr.rig.startSession();
  vr.frames(300);
  assert.ok(Math.abs(vr.heading()) < 1e-6);
});

test('a reset of the headset origin recalibrates', () => {
  const vr = headset();
  vr.rig.startSession();
  vr.frames(30);
  assert.ok(Math.abs(vr.heading()) < 1e-6);
  // The system recenter moves the origin: the same physical head now reports a different pose.
  vr.head.orientation.copy(turned(1.9));
  vr.head.position.set(-0.5, 1.1, 0.6);
  vr.reset();
  vr.frames(2);
  assert.ok(Math.abs(vr.heading()) < 1e-6);
  assert.ok(vr.eye().distanceTo(lobbyEye) < 1e-6);
});
