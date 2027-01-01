// Hands at the dispatch desk (ADR 98): what a seated player can reach, what a hand catches, and that each thing on the desk
// does its work. `CASES=seat,radio` plays only those.
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { reachFrom, run, shot, trace, withFriend, type Exercise } from './gesture-run.ts';
import { gloveTip } from '../src/scene-assets/gloves.ts';
import { distance, enterVR, offset, type Point } from './xr.ts';

type Side = 'left' | 'right';

/** Puts a player at the desk, with the helpers that every case uses. */
async function sit(page: Page, url: string) {
  const game = trace(page);
  await page.goto(url + '&desk');
  const player = await enterVR(page);
  // Looking down at the desk, for the pictures.
  await player.command('set_transform', { device: 'headset', position: player.head, orientation: { x: -.26, y: 0, z: 0, w: .966 } });
  // The cases move a hand in small steps of their own, so it is put at each one rather than sent there over time.
  const from = async (side: Side) => {
    const { position } = await player.command<{ position: Point }>('get_transform', { device: 'controller-' + side }), grip = await player.pose(side, 'grip');
    return offset(position, -grip.x, -grip.y, -grip.z);
  };
  const reachBack = { left: await from('left'), right: await from('right') };
  const grip = async (side: Side, { x, y, z }: Point) => {
    await player.command('set_transform', { device: 'controller-' + side, position: offset(reachBack[side], x, y, z) });
    await player.frames(2);
  };
  /** Waits for things to come to rest. By time and not in frames, which take a tenth of a second without a graphics card. */
  const rest = async (seconds: number) => {
    for (const start = performance.now(); performance.now() - start < seconds * 1000; ) await player.frames(2);
  };
  const xr = { ...player, grip, rest };
  await game.wait('The desk did not appear', () => true);
  for (let i = 0; !(await xr.list()).some(({ name }) => name === 'desk/throttle'); i++) {
    assert.ok(i < 200, 'The desk did not appear');
    await xr.frames(5);
  }
  // The middle of the desk is a little in front of the player's eyes.
  const middle = offset(xr.head, 0, 0, -.043);
  const at = (name: string) => xr.target('desk/' + name);
  const has = async (name: string) => (await xr.list()).some((target) => target.name === 'desk/' + name);
  const take = async (side: Side, from: Point) => {
    await xr.grip(side, from);
    const missed = distance(await xr.pose(side, 'grip'), from);
    assert.ok(missed < .001, `the ${side} grip missed by ${missed} m`);
    await xr.button(side, 'squeeze', true);
  };
  const release = (side: Side) => xr.button(side, 'squeeze', false);
  /** Takes a part and carries it by `x`, `y`, `z`, or to a place, in small steps as an arm would. */
  const pull = async (side: Side, name: string, to: Point | ((from: Point) => Point), steps = 5) => {
    const from = await at(name), end = typeof to === 'function' ? to(from) : to;
    await take(side, from);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await xr.grip(side, { x: from.x + (end.x - from.x) * t, y: from.y + (end.y - from.y) * t, z: from.z + (end.z - from.z) * t });
    }
  };
  /** Turns the desk by its rail, `degrees` to the left as the player sees it. */
  const turn = async (degrees: number) => {
    const hold = await at('rail'), dx = hold.x - middle.x, dz = hold.z - middle.z, r = Math.hypot(dx, dz), start = Math.atan2(-dx, -dz);
    for (let left = degrees; Math.abs(left) > 1; ) {
      // The left hand starts at the left, so it can sweep much further to the right than back past the shoulder.
      const part = Math.sign(left) * Math.min(left > 0 ? 50 : 90, Math.abs(left)) * Math.PI / 180;
      await xr.grip('left', hold);
      await xr.button('left', 'squeeze', true);
      for (let i = 1; i <= 4; i++) await xr.grip('left', { x: middle.x - Math.sin(start + part * i / 4) * r, y: hold.y, z: middle.z - Math.cos(start + part * i / 4) * r });
      await xr.rest(0.7);
      await release('left');
      left -= part * 180 / Math.PI;
    }
    await xr.rest(0.9);
  };
  /** How far something is from the middle of the desk, along the floor. */
  const out = ({ x, z }: Point) => Math.hypot(x - middle.x, z - middle.z);
  return { page, game, xr, at, has, take, release, pull, turn, out, reach: reachFrom(xr.head) };
}
/** The grip that puts the end of the pointing finger at a key, for a level controller. */
const finger = (key: Point): Point => offset(key, -gloveTip[0], -gloveTip[1], -gloveTip[2]);
/** Where the palm is when it holds a toy at `toy`. */
const palm = (toy: Point): Point => offset(toy, 0, 0, .085);

/** Takes a toy and lets it go over a mission, or `short` metres nearer to the player. */
async function place({ page, xr, at, take, release }: Awaited<ReturnType<typeof sit>>, name: string, mission: string, short = 0) {
  const toy = palm(await at(name)), site = palm(await at('on ' + mission));
  await take('right', toy);
  await xr.grip('right', offset(site, .08, .16, .1));
  await xr.grip('right', offset(site, 0, .04, short));
  await xr.rest(0.7);
  await shot(page, `desk-${name}-over`);
  await release('right');
  await xr.rest(0.9);
}

/** One toy from the shelf to the map: a miss, a catch, home again, and carried in one hand while the other turns the desk. */
const toy: Exercise = async (page, url) => {
  const { game, xr, at, has, take, release, turn, reach } = await sit(page, url);
  assert.ok(!(await has('pilot')), 'the practice range is on neither map, so there is no toy to take');
  await turn(60);
  await shot(page, 'desk-shelf');
  const toy = await at('bulwark');
  reach('desk/bulwark, in the palm', palm(toy), 'right');
  // The back row is the furthest thing on the desk, and a hand takes it from a little nearer.
  const far = palm(await at('fortress'));
  reach('desk/fortress, in the palm', far);
  reach('desk/fortress, where it is caught', offset(far, 0, 0, .055), 'right');
  for (const [gap, caught] of [[.09, false], [.055, true]] as const) {
    await take('right', offset(toy, 0, gap, .02));
    await xr.grip('right', offset(toy, 0, gap + .12, .1));
    assert.equal(distance(await at('bulwark'), toy) > .05, caught, `a toy from ${gap} m`);
    await release('right');
    await xr.rest(0.8);
  }
  assert.ok(distance(await at('bulwark'), toy) < .003, 'a toy let go in the air goes back to its place');

  await take('right', toy);
  await xr.grip('right', offset(toy, -.1, .12, .1));
  await shot(page, 'desk-carry');
  await turn(-60);
  await xr.grip('right', offset(palm(await at('on first-strike')), 0, .04, 0));
  await xr.rest(0.7);
  await shot(page, 'desk-over');
  await release('right');
  await xr.rest(0.8);
  assert.equal(game.count('plan'), 0, 'nothing is sent while alone at the desk');
  assert.ok(!(await has('bulwark')), 'the toy is on the map and not on the shelf');
  reach('desk/crew, in the palm', palm(await at('crew')), 'right');
  assert.deepEqual(game.errors, []);
  console.log('Toy passed. 9 cm miss, 5.5 cm catch, home again, and a drop on the map after turning the desk under it.');
};

/** The pilot is pinched out of a shared aircraft and put in its other seat, and the throttle starts the flight. */
const seat: Exercise = async (page, url) => {
  const player = await sit(page, url), { game, xr, at, take, release, pull, reach } = player;
  reach('desk/throttle', await at('throttle'), 'left');
  await place(player, 'bulwark', 'first-strike');
  const pilot = await at('pilot'), crew = await at('crew');
  await take('left', finger(pilot));
  await xr.grip('left', finger(offset(pilot, 0, .08, 0)));
  await xr.rest(0.7);
  await shot(page, 'desk-pilot');
  // The aircraft swells while its pilot is in the hand.
  await xr.grip('left', finger(offset(await at('on seat 1'), 0, .01, 0)));
  await xr.rest(0.7);
  await shot(page, 'desk-gunner');
  await release('left');
  await xr.rest(0.9);
  assert.ok(distance(await at('crew'), crew) < .003, 'the aircraft stays where it was');
  assert.ok(distance(await at('pilot'), pilot) > .012, 'the pilot has changed seats');

  // Short of halfway the throttle goes back, and past it the crew is ready.
  await pull('left', 'throttle', (from) => offset(from, 0, 0, -.05));
  await release('left');
  await xr.rest(0.7);
  assert.equal(game.count('ready') + game.count('create'), 0, 'a nudge is not ready');
  await pull('left', 'throttle', (from) => offset(from, 0, 0, -.15));
  await release('left');
  await game.wait('The engines should start and the flight begin', () => game.latest?.phase === 'flying');
  assert.equal(game.latest!.plan.aircraft[0], 'bulwark');
  assert.equal(game.latest!.plan.mission, 'first-strike');
  assert.ok(game.latest!.seats.find(({ id }) => id === 'blue/observer')?.occupant, 'the player is the gunner');
  assert.equal(game.count('launch'), 0, 'a throttle launches without a launch key');
  assert.deepEqual(game.errors, []);
  console.log('Seat passed. The pilot into the gunner\'s seat, a nudge, and one start.');
};

/** The other region is drawn across by its tab, and drawn back. */
const region: Exercise = async (page, url) => {
  const player = await sit(page, url), { game, xr, at, has, release, pull, reach } = player;
  reach('desk/turn the map', await at('turn the map'), 'right');
  await place(player, 'trainer', 'first-strike', .15);
  assert.ok(await has('trainer') && !(await has('crew')), 'a toy let go beside a place goes back to the shelf');
  await place(player, 'trainer', 'first-strike');
  assert.ok(await has('crew'));
  for (const [across, shown] of [[-.08, true], [-.36, false], [-.36, true]] as const) {
    await pull('right', 'turn the map', (from) => offset(from, across, .02, 0), 6);
    await release('right');
    await xr.rest(1.5);
    if (!shown) await shot(page, 'desk-coast');
    assert.equal(await has('crew'), shown, `the plan's map after a pull of ${across} m`);
  }
  assert.deepEqual(game.errors, []);
  console.log('Region passed. A short pull goes back, a long one changes the map, and another changes it back.');
};

/** The radio: the dial, the code wheels, HOST by a finger and by a squeeze, and CLOSE. */
const radio: Exercise = async (page, url) => {
  const { game, xr, at, take, release, turn, reach } = await sit(page, url);
  await turn(-89);
  for (const name of ['dial', 'digit-0', 'digit-4', 'host', 'join']) if (name !== 'join') reach('desk/' + name, await at(name), name === 'host' || name === 'dial' ? 'right' : 'left');
  await shot(page, 'desk-radio');

  // The dial follows the wrist, and a hand that slides it.
  const dial = await at('dial');
  await take('right', dial);
  await xr.twist('right', 1.2);
  await release('right');
  await xr.twist('right', -1.2);
  await xr.rest(0.3);
  await shot(page, 'desk-dial');

  // A finger pushes HOST in: hovering does nothing.
  const key = finger(await at('host'));
  await xr.grip('right', offset(key, 0, 0, .05));
  await xr.rest(0.3);
  assert.equal(game.count('create'), 0, 'a hovering finger must not host');
  await xr.grip('right', offset(key, 0, 0, -.004));
  await game.wait('HOST should open a game', () => Boolean(game.latest?.listed));
  assert.match(game.latest!.channel ?? '', /^\d{5}$/);
  await xr.grip('right', offset(key, 0, 0, .06));
  await xr.rest(0.7);
  await shot(page, 'desk-host');
  assert.equal(game.count('create'), 1, 'one push hosts once');
  // Alone, CLOSE needs no second push.
  await take('right', key);
  await release('right');
  await game.wait('CLOSE should close it', () => !game.latest?.listed);
  assert.deepEqual(game.errors, []);
  console.log('Radio passed. The dial by the wrist, a hover, one push, and one squeeze.');
};

/** Pushes a key with the right hand's finger. */
async function push({ xr, at }: Awaited<ReturnType<typeof sit>>, name: string) {
  const key = finger(await at(name));
  for (const back of [.06, .03, -.004, .03, .08]) await xr.grip('right', offset(key, 0, 0, back));
}

/** Two headsets: one hosts, the other finds the game by its code and joins, they agree on a flight, and two throttles start it. */
const crew: Exercise = (page, url) => withFriend(async (other) => {
  const [host, guest] = await Promise.all([sit(page, url), sit(other, url)]);
  await Promise.all([host.turn(-89), guest.turn(-89)]);
  await push(host, 'host');
  await host.game.wait('HOST should open a game', () => Boolean(host.game.latest?.listed));
  const code = host.game.latest!.channel!;
  // A squeeze on a wheel turns it on by one. Further than that it is rolled, whichever way is shorter.
  const dial = async () => {
    for (const [i, digit] of [...code].entries()) {
      const wheel = finger(await guest.at(`digit-${i}`)), by = +digit > 5 ? +digit - 10 : +digit;
      if (!by) continue;
      await guest.take('right', wheel);
      if (by !== 1) for (const part of [.5, 1]) await guest.xr.grip('right', offset(wheel, 0, by * .015 * part, 0));
      await guest.release('right');
    }
    await guest.xr.rest(0.8);
  };
  await Promise.all([dial(), host.turn(89)]);
  await shot(other, 'desk-found');
  assert.ok(await guest.has('join'), `the code ${code} should find the game`);
  await push(guest, 'join');
  await host.game.wait('JOIN should join', () => host.game.latest?.players === 2);
  await guest.turn(89);
  const toy = palm(await guest.at('bulwark'));
  await guest.take('right', toy);
  await guest.xr.grip('right', offset(toy, -.2, .2, .1));
  await host.game.wait('The host should see the toy in the guest\'s hand', () => Object.values(host.game.latest?.desks ?? {}).some(({ held }) => held === 'bulwark'));
  if (process.env.SHOTS) {
    // The host looks left, at the friend.
    await host.xr.command('set_transform', { device: 'headset', position: host.xr.head, orientation: { x: -.08, y: .5, z: .05, w: .86 } });
    await host.xr.rest(0.5);
    await shot(page, 'desk-friend');
    await host.xr.command('set_transform', { device: 'headset', position: host.xr.head, orientation: { x: -.26, y: 0, z: 0, w: .966 } });
  }
  await guest.release('right');
  await guest.xr.rest(0.8);

  // The guest's toy is a suggestion until the host agrees.
  await place(guest, 'bulwark', 'first-strike');
  await host.game.wait('The host should see the suggestion', () => host.game.latest?.suggestion?.plan.aircraft[0] === 'bulwark');
  assert.notEqual(host.game.latest!.plan.mission, 'first-strike');
  await host.xr.rest(0.5);
  await Promise.all([shot(page, 'desk-ghost-host'), shot(other, 'desk-ghost-guest')]);
  await place(host, 'bulwark', 'first-strike');
  await guest.game.wait('Both should see the plan', () => guest.game.latest?.plan.aircraft[0] === 'bulwark' && guest.game.latest.plan.mission === 'first-strike');
  await guest.xr.rest(0.5);
  await Promise.all([shot(page, 'desk-joined-host'), shot(other, 'desk-joined-guest')]);
  for (const { game } of [host, guest]) assert.equal(Object.keys(game.latest?.desks ?? {}).length, 2, 'each player should see the other at their desk');

  for (const player of [guest, host]) {
    await player.pull('left', 'throttle', (from) => offset(from, 0, 0, -.15));
    await player.release('left');
    if (player === host) break;
    await host.game.wait('The guest should be ready', () => host.game.latest!.seats.some(({ ready }) => ready));
    await host.xr.rest(0.5);
    await shot(page, 'desk-friend-ready');
    assert.equal(host.game.latest!.phase, 'briefing', 'one throttle is not enough for two');
  }
  await host.game.wait('Both throttles should start the flight', () => host.game.latest?.phase === 'flying');
  for (const { game } of [host, guest]) assert.deepEqual(game.errors, []);
  console.log('Crew passed. Hosted, found by its code, joined, a suggestion, one plan, and a start on the second throttle.');
});

/** A card from a drawer to the till, in an Arcade game with credits to spend. */
const till: Exercise = async (page, url) => {
  const { game, xr, at, has, take, release, pull, turn, out, reach } = await sit(page, url.replace('practice', ''));
  await turn(60);
  const shut = await at('drawer trainer');
  reach('desk/drawer trainer', shut, 'right');
  await pull('right', 'drawer trainer', (from) => offset(from, 0, 0, .19));
  await release('right');
  await xr.rest(0.8);
  await shot(page, 'desk-drawer');

  const card = await at('trainer-armor');
  assert.ok(out(card) < out(shut), 'the card comes all the way out of the chest');
  await take('right', card);
  await xr.grip('right', offset(card, 0, .15, -.05));
  await xr.rest(0.8);
  await shot(page, 'desk-card');
  // The wrist turns it over to read the back, and it goes to the till either way up.
  await xr.twist('right', .9);
  await xr.rest(0.6);
  await shot(page, 'desk-card-back');
  await xr.twist('right', -.9);
  // The other hand brings the till round.
  await turn(33.5);
  const tray = await at('on till');
  assert.ok(!(await has('crank')), 'the crank is locked with nothing on the tray');
  await xr.grip('right', offset(tray, 0, 0, .075));
  await xr.rest(0.6);
  await release('right');
  await xr.rest(0.8);
  await shot(page, 'desk-till');
  await game.wait('Laying it on the tray opens a profile for a new pilot', () => game.profile?.balance === 1000);

  // Once round towards the player. The arm leans back a little from upright.
  const knob = await at('crank'), r = .108, lean = .25;
  reach('desk/crank', knob, 'right');
  await take('right', knob);
  for (let i = 1; i <= 12; i++) {
    const angle = lean - i / 12 * 2 * Math.PI;
    await xr.grip('right', offset(knob, 0, r * (Math.cos(angle) - Math.cos(lean)), r * (Math.sin(lean) - Math.sin(angle))));
    if (i === 6) assert.equal(game.count('purchase'), 0, 'half a turn buys nothing');
  }
  await release('right');
  await game.wait('A full turn should buy it', () => Boolean(game.profile?.owned.includes('trainer-armor')));
  assert.equal(game.count('purchase'), 1);
  assert.equal(game.profile!.balance, 900);
  await xr.rest(1);
  await shot(page, 'desk-bought');
  assert.ok(!(await has('crank')), 'the tray is empty again');
  assert.deepEqual(game.errors, []);
  console.log('Till passed. A drawer, a card on the tray in one hand while the other turned the desk, half a turn, and one purchase.');
};

/** The full menu is behind B or Y, and for tracked hands, which have no grip to close. The desk comes back from there. */
const menu: Exercise = async (page, url) => {
  const { game, xr, has } = await sit(page, url);
  const push = async (pressed: boolean) => {
    await xr.command('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 4, value: Number(pressed) }] });
    await xr.rest(0.3);
  };
  await push(true);
  await push(false);
  assert.ok(!(await has('throttle')), 'B opens the full menu');
  await xr.mode('hand');
  await xr.rest(0.5);
  assert.ok(!(await has('throttle')), 'tracked hands stay in the full menu');
  await xr.mode('controller');
  await xr.aim('right', await xr.target('touch/desk'));
  await xr.button('right', 'trigger', true);
  await xr.button('right', 'trigger', false);
  await xr.rest(0.3);
  assert.ok(await has('throttle'), 'the menu has a way back to the desk');
  await xr.mode('hand');
  await xr.rest(0.3);
  assert.ok(!(await has('throttle')), 'putting the controllers down opens the full menu');
  assert.deepEqual(game.errors, []);
  console.log('Menu passed. B to the full menu, its tile back to the desk, and the full menu for tracked hands.');
};

// Two rounds, because a computer without a graphics card draws every headset on its processor.
const rounds = [{ crew, menu, radio }, { toy, seat, region, till }];
const only = process.env.CASES?.split(',');
for (const round of rounds) {
  const cases = Object.entries(round).filter(([name]) => !only || only.includes(name)).map(([, play]) => play);
  if (cases.length) await run(...cases);
}
