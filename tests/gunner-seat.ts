// A lone gunner in VR over the Free play range, for the gesture cases of each aircraft's fittings.
import assert from 'node:assert/strict';
import { Euler, Quaternion } from '@iwsdk/core';
import type { Page } from 'playwright';
import type { Room } from '../src/server/room.ts';
import { aircraftDefinitions, type AimMount } from '../src/shared/aircraft.ts';
import { scopeAhead } from '../src/client/scope-aim.ts';
import { rangeMarkerHeight } from '../src/shared/missions/range.ts';
import type { AimCommand } from '../src/shared/protocol.ts';
import { reachFrom, trace } from './gesture-run.ts';
import { enterVR, offset, type Point } from './xr.ts';

export type Side = 'left' | 'right';
interface Craft { state: Record<'position' | 'velocity' | 'angularVelocity' | 'orientation', number[]>; aim: AimCommand; generation: number }

export type Gunner = 'bulwark' | 'helicopter' | 'fortress';
/** Where each aircraft waits from the target its guns are on, with its nose north. The Portside has it off its left side. */
const stand: Partial<Record<Gunner, readonly [number, number, number]>> = { fortress: [240, 75, 20] };

/** Holds the aircraft level over the range, heading north, with the turret on a target's marker, where its lock is. */
function park(room: Room, aircraft: Gunner) {
  const inside = room as unknown as { aircraft: Map<string, Craft>; nextGeneration(id: string): number;
    strike: { targets: { position: number[] }[] } };
  const craft = inside.aircraft.get('blue')!, { position: mount, heading = 0 } = aircraftDefinitions[aircraft].aimMount as AimMount;
  const [tx, , tz] = inside.strike.targets[1].position, away = stand[aircraft];
  const at = away ? [tx + away[0], away[1], tz + away[2]] : [-63, 75, 60];
  const x = tx - at[0] - mount[0], y = rangeMarkerHeight - at[1] - mount[1], z = tz - at[2] - mount[2];
  const pin = () => {
    craft.state.position = [...at];
    craft.state.velocity = [0, 0, -40];
    craft.state.angularVelocity = [0, 0, 0];
    craft.state.orientation = [0, 0, 0, 1];
  };
  pin();
  craft.aim = { yaw: heading + Math.atan2(x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) };
  craft.generation = inside.nextGeneration('blue');
  return setInterval(pin, 4);
}

export type Seat = Awaited<ReturnType<typeof sit>>;

/** Takes the gunner's seat over the Free play range, in VR, with a controller in each hand. */
export async function board(page: Page, url: string, room: () => Room, exercise: (seat: Awaited<ReturnType<typeof sit>>) => Promise<void>,
  aircraft: Gunner = 'bulwark') {
  const game = trace(page), { wait } = game;
  const tile = (id: string) => page.locator(`[data-tile="${id}"]`);
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto(url);
  await press('Practice');
  await tile('mission').click();
  await tile('place-islands').click();
  await tile('crew').click();
  await tile('aircraft').click();
  await tile(aircraft).click();
  await tile('seat').click();
  await tile('blue/observer').click();
  await press('Launch');
  await wait('No flight', () => game.latest?.phase === 'flying' && !!game.latest.strike);
  assert.equal(game.latest!.plan.aircraft[0], aircraft);
  assert.ok(game.latest!.seats.find(({ id }) => id === 'blue/observer')?.occupant, 'the seat was not taken');
  const hold = park(room(), aircraft);
  try {
    await exercise(await sit(page, game));
    assert.deepEqual(game.errors, []);
  } finally {
    clearInterval(hold);
  }
}

/** Turns the gunner's head: `yaw` to the left and `pitch` up, in radians. */
export async function look({ xr }: Pick<Awaited<ReturnType<typeof sit>>, 'xr'>, yaw: number, pitch: number) {
  const { x, y, z, w } = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'));
  await xr.command('set_transform', { device: 'headset', position: xr.head, orientation: { x, y, z, w } });
  await xr.frames(8);
}

/**
 * Steers the beam round behind the aircraft with a `push` to the picture's left, then presses RECENTER with the same hand, and checks that the
 * beam is ahead of the aircraft again and stays there. `picture` is taken while the beam is lost and the key is lit.
 */
export async function recenterBeam({ xr, craft, game, at, tap, release }: Seat, side: Side, grip: string, push: readonly [number, number, number], picture?: () => Promise<void>) {
  // The ray is in the seat's frame, and a seat may look out of the side.
  const { heading } = aircraftDefinitions[game.latest!.plan.aircraft[0]].stations[1];
  const way = () => {
    const [, , , x, y, z] = craft().laser!.ray, length = Math.hypot(x, y, z);
    return { ahead: (z * Math.cos(heading) - x * Math.sin(heading)) / -length, down: -y / length };
  };
  const centred = () => Math.abs(way().down - Math.sin(scopeAhead)) < .01 && Math.abs(way().ahead - Math.cos(scopeAhead)) < .01;
  const from = await xr.target(grip);
  await xr.grip(side, from);
  await xr.button(side, 'squeeze', true);
  await xr.grip(side, offset(from, ...push));
  await game.wait('The beam did not go behind', () => way().ahead < -.3);
  await release(side);
  await xr.frames(10);
  await picture?.();
  await xr.grip(side, await xr.target('trigger/beam-ahead'));
  assert.equal(await at(side, 'near'), 'beam-ahead');
  await tap(side);
  await game.wait('RECENTER did not bring the beam ahead', centred);
  await xr.grip(side, from);
  await xr.frames(30);
  assert.ok(centred(), 'a hand near a grip leaves it there');
  await release(side);
}

async function sit(page: Page, game: ReturnType<typeof trace>) {
  const xr = await enterVR(page, '#enter-vr');
  await xr.mode('controller');
  await xr.frames(30);
  const craft = () => game.latest!.aircraft[0], crew = () => craft().crew!;
  const reach = reachFrom(xr.head);
  const names = async () => (await xr.list()).map(({ name }) => name);
  /** What a hand holds, or would take or press. */
  const at = async (side: Side, how: 'near' | 'held') =>
    (await names()).find((name) => name.startsWith(`${how}/${side}/`))?.split('/')[2] ?? 'nothing';
  const rest = { left: offset(xr.head, -.2, -.65, -.1), right: offset(xr.head, .2, -.65, -.1) };
  /** Moves a hand along a line while it squeezes, as a pull on a lever does. */
  const pull = async (side: Side, from: Point, by: [number, number, number]) => {
    await xr.grip(side, from);
    await xr.button(side, 'squeeze', true);
    await xr.grip(side, offset(from, ...by));
  };
  const release = async (side: Side) => {
    await xr.button(side, 'trigger', false);
    await xr.button(side, 'squeeze', false);
    await xr.grip(side, rest[side]);
  };
  const tap = async (side: Side) => {
    await xr.button(side, 'trigger', true);
    await xr.button(side, 'trigger', false);
  };
  await xr.grip('left', rest.left);
  await xr.grip('right', rest.right);

  return { page, game, xr, craft, crew, reach, names, at, rest, pull, release, tap };
}
