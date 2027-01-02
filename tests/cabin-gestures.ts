// The gunners of the Kestrel and the Portside alone in their seats (ADR 85), three games at a time: what each hand can reach
// and catches, how each fitting is hauled out and put away, and what fires.
import assert from 'node:assert/strict';
import { run, shot, type Exercise } from './gesture-run.ts';
import { board, look, recenterBeam, type Side } from './gunner-seat.ts';
import { distance, offset } from './xr.ts';

type Seat = Parameters<Parameters<typeof board>[3]>[0];
type Move = readonly [number, number, number];

/** Takes a yellow handle and moves it `by`, in steps, then lets go. */
const haul = async ({ xr, at, release }: Seat, side: Side, name: string, held: string, by: Move, during?: () => Promise<void>) => {
  const from = await xr.target(name);
  await xr.grip(side, from);
  await xr.button(side, 'squeeze', true);
  assert.equal(await at(side, 'held'), held);
  for (let i = 1; i <= 4; i++) {
    await xr.grip(side, offset(from, by[0] * i / 4, by[1] * i / 4, by[2] * i / 4));
    if (i === 2) await during?.();
  }
  await release(side);
  await xr.frames(20);
};
const back = (by: Move): Move => [-by[0], -by[1], -by[2]];
const take = async ({ xr }: Seat, side: Side, name: string) => {
  const point = await xr.target(name);
  await xr.grip(side, point);
  await xr.button(side, 'squeeze', true);
  return point;
};
const mirror = async ({ page, xr }: Seat) => {
  await page.evaluate(() => {
    const box = [...document.querySelectorAll('label')].find((label) => label.textContent?.includes('Stick on left'))?.querySelector('input');
    (box ?? document.querySelector<HTMLElement>('[data-setting="mirror"]'))!.click();
  });
  await xr.frames(20);
};
/** What each hand must reach, against a seated reach. */
const reachAll = async ({ xr, reach }: Seat, parts: readonly (readonly [string, Side])[]) => {
  for (const [name, side] of parts) reach(name, await xr.target(name), side);
};
/** A handle misses a hand `far` out along `way` at 10.5 cm and catches it at 9.5 cm. */
const catches = async ({ xr, at, release }: Seat, side: Side, name: string, held: string, way: Move) => {
  const centre = await xr.target(name);
  for (const [far, expected] of [[.105, false], [.095, true]] as const) {
    await xr.grip(side, offset(centre, far * way[0], far * way[1], far * way[2]));
    await xr.button(side, 'squeeze', true);
    const got = await at(side, 'held');
    if (expected) assert.equal(got, held, `${held} at ${far} m`); else assert.notEqual(got, held, `${held} at ${far} m`);
    await release(side);
    await xr.frames(12);
  }
};

/** Which way the beam points, in the world. */
const beamWay = ({ craft }: Seat) => {
  const [, , , x, y, z] = craft().laser!.ray, length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
};

const scopeUp: Move = [0, .15, -.03], eyeUp: Move = [0, .27, -.17];

const scope: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, names, game, at } = seat, { wait } = game;
  await look(seat, .25, -.45);
  await shot(page, 'kestrel-stowed');
  await reachAll(seat, [['grip/aim', 'right'], ['grip/scope-handle', 'left'], ['grip/seeker-handle', 'left']]);
  await catches(seat, 'left', 'grip/scope-handle', 'scope-handle', [0, .3, .95]);
  // A small pull springs back.
  const flat = await xr.target('grip/scope-handle');
  await haul(seat, 'left', 'grip/scope-handle', 'scope-handle', [0, .04, 0]);
  assert.ok(distance(flat, await xr.target('grip/scope-handle')) < .005, 'a small pull springs back');
  assert.ok(!craft().laser);
  // It rises straight, with no turn to either side.
  await haul(seat, 'left', 'grip/scope-handle', 'scope-handle', scopeUp, async () => {
    const { x } = await xr.target('grip/scope-handle');
    assert.ok(Math.abs(x - flat.x) < .02, `the handle moved ${x - flat.x} m to the side`);
    await shot(page, 'kestrel-half');
  });
  await wait('The scope did not come up', () => !!craft().laser);
  await look(seat, .15, -.30);
  await shot(page, 'kestrel-scope');
  await reachAll(seat, [['grip/scope-left', 'left'], ['grip/scope-right', 'left'], ['trigger/zoom-in', 'left'], ['trigger/zoom-out', 'left'], ['trigger/beam-ahead', 'left'], ['grip/scope-handle', 'left']]);
  for (const key of ['zoom-in', 'zoom-out', 'beam-ahead'] as const) {
    await xr.grip('left', await xr.target(`trigger/${key}`));
    assert.equal(await at('left', 'near'), key);
  }
  // Pushed down it lies in the dash again.
  await haul(seat, 'left', 'grip/scope-handle', 'scope-handle', back(scopeUp));
  await wait('The scope did not go away', () => !craft().laser);
  assert.ok(!(await names()).includes('grip/scope-left'));
  assert.ok(distance(flat, await xr.target('grip/scope-handle')) < .005);
  console.log('Kestrel scope passed. It rises straight out of the dash, and lies down again.');
}, 'helicopter');

const beam: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, crew, game, tap, release, at } = seat, { wait } = game;
  await haul(seat, 'left', 'grip/scope-handle', 'scope-handle', scopeUp);
  await wait('The scope did not come up', () => !!craft().laser);
  await look(seat, .15, -.30);
  // The stick hand keeps the guns while the other steers the beam, and each fires its own.
  const stick = await take(seat, 'right', 'grip/aim'), rounds = crew().ammo.turret, missiles = crew().ammo.laser;
  assert.equal(await at('right', 'held'), 'aim-grip');
  const free = await xr.target('grip/scope-right');
  const grip = await take(seat, 'left', 'grip/scope-left'), before = beamWay(seat);
  assert.equal(await at('left', 'held'), 'scope-grip');
  await xr.grip('left', offset(grip, 0, -.05, 0));
  await wait('The beam did not come down', () => beamWay(seat).y < before.y - .02);
  // The other handle shows the push (ADR 101).
  assert.ok((await xr.target('grip/scope-right')).y < free.y - .012, 'the free handle comes down with the held one');
  await shot(page, 'kestrel-push');
  await xr.grip('left', grip);
  await xr.frames(10);
  const dot = beamWay(seat);
  await xr.button('right', 'trigger', true);
  await xr.grip('right', offset(stick, .04, 0, 0));
  await wait('The guns did not fire over the scope', () => crew().ammo.turret < rounds);
  await xr.button('right', 'trigger', false);
  await tap('left');
  await wait('The scope did not launch', () => crew().ammo.laser === missiles - 1);
  await shot(page, 'kestrel-both-hands');
  await release('left');
  await release('right');
  const now = beamWay(seat);
  assert.ok(Math.hypot(now.x - dot.x, now.y - dot.y, now.z - dot.z) < .01, 'let go of, the beam stays on its spot');
  await recenterBeam(seat, 'left', 'grip/scope-left', [-.08, 0, 0], () => shot(page, 'kestrel-lost'));
  console.log('Kestrel beam passed. One hand steers and launches while the other fires the guns.');
}, 'helicopter');

const seeker: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, crew, game, tap, release, at } = seat, { wait } = game;
  await catches(seat, 'left', 'grip/seeker-handle', 'seeker-handle', [.5, .3, .81]);
  await haul(seat, 'left', 'grip/scope-handle', 'scope-handle', scopeUp);
  await wait('The scope did not come up', () => !!craft().laser);
  // The Seeker puts the scope away.
  await look(seat, .1, -.45);
  await haul(seat, 'left', 'grip/seeker-handle', 'seeker-handle', eyeUp, () => shot(page, 'kestrel-seeker-half'));
  await wait('The Seeker did not wake and shut the scope', () => !!craft().seeker && !craft().laser);
  await reachAll(seat, [['trigger/seeker-fire', 'left'], ['trigger/drop-lock', 'left'], ['grip/seeker-handle', 'left']]);
  await wait('The Seeker did not lock', () => !!craft().seeker?.locked);
  await shot(page, 'kestrel-seeker');
  if (process.env.SHOTS) await xr.frames(20);
  await wait('The Seeker did not lock again', () => !!craft().seeker?.locked);
  // The lock stays while the guns swing away and fire.
  const { target } = craft().seeker!, rounds = crew().ammo.turret, seekers = crew().ammo.seeker, aim = craft().aim.yaw;
  const stick = await take(seat, 'right', 'grip/aim');
  await xr.button('right', 'trigger', true);
  await xr.grip('right', offset(stick, .07, 0, 0));
  await wait('The guns did not swing', () => Math.abs(craft().aim.yaw - aim) > .3);
  await wait('The guns did not fire', () => crew().ammo.turret < rounds);
  await xr.button('right', 'trigger', false);
  assert.deepEqual([craft().seeker?.target, craft().seeker?.locked], [target, true], 'the lock stays while the guns point elsewhere');
  assert.equal(crew().ammo.seeker, seekers, 'the trigger launches no Seeker');
  const fire = await xr.target('trigger/seeker-fire'), drop = await xr.target('trigger/drop-lock');
  await xr.grip('left', offset(fire, 0, 0, .045));
  assert.equal(await at('left', 'near'), 'seeker');
  await tap('left');
  await wait('FIRE did not launch the Seeker', () => crew().ammo.seeker === seekers - 1);
  await xr.grip('left', offset(drop, 0, 0, .045));
  assert.equal(await at('left', 'near'), 'drop-lock');
  await tap('left');
  await wait('DROP LOCK did not let go', () => !craft().seeker?.locked);
  await release('right');
  await xr.grip('left', seat.rest.left);
  // The guns stay where the stick left them, and the eye shuts.
  await haul(seat, 'left', 'grip/seeker-handle', 'seeker-handle', back(eyeUp));
  await wait('The Seeker did not shut', () => !craft().seeker);
  console.log('Kestrel Seeker passed. It shuts the scope, keeps its lock while the guns fire elsewhere, and FIRE and DROP LOCK work.');
}, 'helicopter');

const kestrelLeft: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { craft, game: { wait } } = seat;
  await mirror(seat);
  await reachAll(seat, [['grip/aim', 'left'], ['grip/scope-handle', 'right'], ['grip/seeker-handle', 'right']]);
  await haul(seat, 'right', 'grip/scope-handle', 'scope-handle', scopeUp);
  await wait('The mirrored scope did not come up', () => !!craft().laser);
  await reachAll(seat, [['grip/scope-left', 'right'], ['grip/scope-right', 'right'], ['trigger/zoom-in', 'right'], ['trigger/zoom-out', 'right'], ['trigger/beam-ahead', 'right']]);
  await look(seat, -.15, -.35);
  await shot(page, 'kestrel-mirrored');
  await haul(seat, 'right', 'grip/seeker-handle', 'seeker-handle', eyeUp);
  await wait('The mirrored Seeker did not wake', () => !!craft().seeker && !craft().laser);
  await reachAll(seat, [['trigger/seeker-fire', 'right'], ['trigger/drop-lock', 'right']]);
  console.log('Kestrel with Stick on left passed.');
}, 'helicopter');

const load: Move = [0, 0, .17];
const gun: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, crew, game, release, at } = seat, { wait } = game;
  await look(seat, 0, -.35);
  await shot(page, 'portside-gun');
  await reachAll(seat, [['grip/gun-left', 'left'], ['grip/gun-right', 'right'], ['grip/cocking-handle', 'right']]);
  // One hand swings it, and a second hand joining or leaving moves nothing.
  const right = await take(seat, 'right', 'grip/gun-right'), start = craft().aim.yaw;
  assert.equal(await at('right', 'held'), 'aim-grip');
  await xr.grip('right', offset(right, -.06, 0, 0));
  await wait('One hand did not swing the gun to the right', () => craft().aim.yaw > start + .12);
  await xr.frames(20);
  const settled = craft().aim.yaw;
  await take(seat, 'left', 'grip/gun-left');
  await xr.frames(20);
  assert.ok(Math.abs(craft().aim.yaw - settled) < .02, `the second hand moved it by ${craft().aim.yaw - settled}`);
  await release('right');
  await xr.frames(20);
  assert.ok(Math.abs(craft().aim.yaw - settled) < .02, `letting go moved it by ${craft().aim.yaw - settled}`);
  // Hands up is barrels down. The plate stays clear of where they point.
  const left = await xr.target('grip/gun-left'), level = craft().aim.pitch;
  await xr.grip('left', offset(left, 0, .06, 0));
  await wait('The gun did not tip down', () => craft().aim.pitch < level - .1);
  await xr.frames(20);
  await shot(page, 'portside-down');
  const rounds = crew().ammo.turret;
  await xr.button('left', 'trigger', true);
  await wait('The guns did not fire', () => crew().ammo.turret < rounds);
  await release('left');
  console.log('Portside gun passed. Either hand or both swing it, and nothing jumps as a hand joins or leaves.');
}, 'fortress');

const cannon: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, crew, game, tap, release, at } = seat, { wait } = game;
  await look(seat, 0, -.35);
  await take(seat, 'left', 'grip/gun-left');
  const shells = crew().ammo.burst, aim = craft().aim.yaw;
  // A short pull on the cocking handle does nothing. A full one loads the cannon while the left hand keeps the gun.
  await haul(seat, 'right', 'grip/cocking-handle', 'cocking-handle', [0, 0, .04]);
  assert.equal(crew().weapon, 'turret');
  await haul(seat, 'right', 'grip/cocking-handle', 'cocking-handle', load, () => shot(page, 'portside-cocking'));
  await wait('The cannon did not load', () => crew().weapon === 'burst');
  assert.equal(await at('left', 'held'), 'aim-grip');
  await shot(page, 'portside-cannon');
  const spent = crew().ammo.turret;
  await tap('left');
  await wait('The cannon did not fire', () => crew().ammo.burst === shells - 1);
  assert.equal(crew().ammo.turret, spent, 'the guns are silent');
  // A or X changes nothing here.
  await xr.press('right');
  await xr.frames(20);
  assert.equal(crew().weapon, 'burst');
  await haul(seat, 'right', 'grip/cocking-handle', 'cocking-handle', back(load));
  await wait('The guns did not come back', () => crew().weapon === 'turret');
  await xr.button('left', 'trigger', true);
  await wait('The guns did not fire again', () => crew().ammo.turret < spent);
  await release('left');
  assert.ok(Math.abs(craft().aim.yaw - aim) < .02, `loading moved the gun by ${craft().aim.yaw - aim}`);
  console.log('Portside cannon passed. Hauling the handle back loads it, and pushing it forward brings the guns back.');
}, 'fortress');

const screenUp: Move = [.28, .46, .10];
const screen: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, names, game: { wait } } = seat;
  await look(seat, -.6, -.45);
  await shot(page, 'portside-box');
  await reachAll(seat, [['grip/scope-handle', 'right']]);
  await catches(seat, 'right', 'grip/scope-handle', 'scope-handle', [0, .8, .6]);
  const shut = await xr.target('grip/scope-handle');
  await haul(seat, 'right', 'grip/scope-handle', 'scope-handle', screenUp, () => shot(page, 'portside-box-half'));
  await wait('The screen did not come up', () => !!craft().laser);
  await look(seat, -.7, -.22);
  await shot(page, 'portside-eye');
  await reachAll(seat, [['grip/scope-right', 'right'], ['trigger/zoom-in', 'right'], ['trigger/beam-ahead', 'right'], ['grip/scope-handle', 'right']]);
  for (const name of ['grip/scope-left', 'trigger/zoom-out']) seat.reach(name, await xr.target(name));
  await haul(seat, 'right', 'grip/scope-handle', 'scope-handle', back(screenUp));
  await wait('The screen did not go away', () => !craft().laser);
  assert.ok(!(await names()).includes('grip/scope-left'));
  assert.ok(distance(shut, await xr.target('grip/scope-handle')) < .005);
  console.log('Portside screen passed. It comes up out of its box, and goes back.');
}, 'fortress');

const ball: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, crew, game, tap, release, at } = seat, { wait } = game;
  await haul(seat, 'right', 'grip/scope-handle', 'scope-handle', screenUp);
  await wait('The screen did not come up', () => !!craft().laser);
  await look(seat, -.7, -.22);
  // One hand steers the beam while the other holds the gun, and each trigger fires its own.
  const left = await take(seat, 'left', 'grip/gun-left'), rounds = crew().ammo.turret, missiles = crew().ammo.laser;
  const grip = await take(seat, 'right', 'grip/scope-right'), before = beamWay(seat);
  assert.equal(await at('right', 'held'), 'scope-grip');
  await xr.grip('right', offset(grip, 0, -.05, 0));
  await wait('The beam did not come down', () => beamWay(seat).y < before.y - .02);
  await xr.grip('right', grip);
  await xr.button('left', 'trigger', true);
  await xr.grip('left', offset(left, .04, 0, 0));
  await wait('The guns did not fire over the screen', () => crew().ammo.turret < rounds);
  await xr.button('left', 'trigger', false);
  await tap('right');
  await wait('The screen did not launch', () => crew().ammo.laser === missiles - 1);
  await shot(page, 'portside-both-hands');
  await release('left');
  await release('right');
  await recenterBeam(seat, 'right', 'grip/scope-right', [-.029, 0, -.075], () => shot(page, 'portside-lost'));
  console.log('Portside beam passed. One hand steers and launches while the other fires the guns.');
}, 'fortress');

const portsideLeft: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, craft, game: { wait } } = seat;
  await mirror(seat);
  await reachAll(seat, [['grip/scope-handle', 'left']]);
  await look(seat, .6, -.45);
  await shot(page, 'portside-mirrored-box');
  await haul(seat, 'left', 'grip/scope-handle', 'scope-handle', [-screenUp[0], screenUp[1], screenUp[2]]);
  await wait('The mirrored screen did not come up', () => !!craft().laser);
  await reachAll(seat, [['grip/scope-left', 'left'], ['trigger/zoom-out', 'left'], ['trigger/beam-ahead', 'left'], ['grip/scope-handle', 'left']]);
  await shot(page, 'portside-mirrored');
  await haul(seat, 'right', 'grip/cocking-handle', 'cocking-handle', load);
  await wait('The cannon did not load', () => craft().crew!.weapon === 'burst');
  await xr.frames(5);
  console.log('Portside with Stick on left passed.');
}, 'fortress');

// `CASES=gun,screen` plays only those.
const cases = { gun, cannon, screen, scope, beam, seeker, ball, kestrelLeft, portsideLeft }, chosen = process.env.CASES?.split(',') as (keyof typeof cases)[] | undefined;
const play = chosen?.map((name) => cases[name]) ?? Object.values(cases);
while (play.length) await run(...play.splice(0, 3));
