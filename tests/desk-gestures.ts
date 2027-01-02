// Hands at the dispatch desk (ADR 98): what a seated player can reach, what a hand catches, and that each thing on the desk
// does its work. `CASES=seat,radio` plays only those.
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { reachFrom, run, shot, snap, trace, withFriend, type Exercise } from './gesture-run.ts';
import { gloveTip } from '../src/scene-assets/gloves.ts';
import { SIM_HZ } from '../src/shared/flight.ts';
import { distance, enterVR, offset, type Point } from './xr.ts';

type Side = 'left' | 'right';

/** Puts a player at the desk, with the helpers that every case uses. */
async function sit(page: Page, url: string) {
  const game = trace(page);
  await page.goto(url);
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
  /** Lets go with a hand that has stopped, since one that moves throws. */
  const release = async (side: Side) => {
    await rest(0.25);
    await xr.button(side, 'squeeze', false);
  };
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
/** Presses a tile of a panel in the cockpit with the tip of a controller, which is where its ray starts. */
async function press({ xr, reach }: Awaited<ReturnType<typeof sit>>, tile: string, side: Side) {
  const at = await xr.target('touch/' + tile);
  reach('touch/' + tile, at, side);
  for (const gap of [.15, .06, .01, .002, .15]) {
    await xr.command('set_transform', { device: 'controller-' + side, position: offset(at, 0, 0, gap) });
    await xr.frames(3);
  }
}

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

/**
 * One toy from the shelf to the map: a miss, a catch, and carried in one hand while the other turns the desk. Then the two
 * ways to change aircraft, by a touch and by hand, and one that was only looked at.
 */
const toy: Exercise = async (page, url) => {
  const { game, xr, at, has, take, release, turn, reach } = await sit(page, url);
  assert.ok(!(await has('pilot')), 'the practice range is on neither map, so there is no toy to take');
  await turn(60);
  await shot(page, 'desk-shelf');
  const toy = await at('bulwark');
  reach('desk/bulwark, in the palm', palm(toy), 'right');
  // Along the shelf, each is as near as the next once the desk is turned to it.
  reach('desk/trainer, in the palm', palm(await at('trainer')), 'left');
  reach('desk/helicopter, in the palm', palm(await at('helicopter')), 'right');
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
  assert.equal(game.count('plan') + game.count('create') + game.count('fly'), 0, 'nothing is sent while alone at the desk');
  assert.ok(await has('crew'), 'the crew\'s toy is on the map');
  assert.ok(!(await has('bulwark')), 'and its stand is empty');
  reach('desk/crew, in the palm', palm(await at('crew')), 'right');

  // Touched on the shelf, another takes its place, and it comes home.
  await turn(60);
  await shot(page, 'desk-empty-stand');
  const site = await at('crew'), swift = await at('swift');
  await take('right', swift);
  await xr.grip('right', offset(swift, 0, .03, 0));
  assert.ok(distance(await at('swift'), swift) < .003, 'it stays on its stand under a hand that only touches it');
  await release('right');
  await shot(page, 'desk-swap');
  await xr.rest(1);
  await shot(page, 'desk-swapped');
  assert.ok(!(await has('swift')) && await has('crew'), 'the one that was touched is on the map');
  assert.ok(distance(await at('bulwark'), toy) < .003, 'and the one that was there is back on its own stand');
  assert.ok(distance(await at('crew'), site) < .003, 'on the same mission');

  // Picked up, looked at and let go, it changes nothing.
  const trainer = await at('trainer');
  await take('right', trainer);
  await xr.grip('right', offset(trainer, -.05, .15, .12));
  await xr.rest(0.5);
  await shot(page, 'desk-look');
  await release('right');
  await xr.rest(0.8);
  assert.ok(distance(await at('trainer'), trainer) < .003, 'it goes back to its stand');
  assert.ok(!(await has('swift')), 'and the one on the map stays there');

  // Carried to the same mission by hand, it takes the other's place.
  await take('right', trainer);
  await xr.grip('right', offset(trainer, -.1, .12, .1));
  await turn(-60);
  await xr.grip('right', offset(palm(await at('on first-strike')), 0, .04, 0));
  await xr.rest(0.7);
  assert.ok(!(await has('swift')), 'nothing changes while it is in the hand');
  await release('right');
  await xr.rest(1);
  await shot(page, 'desk-put');
  assert.ok(await has('swift') && !(await has('trainer')), 'put on the map, it sends the other one home');
  assert.deepEqual(game.errors, []);
  console.log('Toy passed. 9 cm miss, 5.5 cm catch, home again, a drop on the map after turning the desk under it, a swap by a touch and one by hand, and a look that changed nothing.');
};

/** A toy in the hand fires its guns with the trigger, and a bomb, rockets or a cannon with A, and neither changes anything on the desk. */
const guns: Exercise = async (page, url) => {
  const { game, xr, at, has, take, release, turn } = await sit(page, url);
  const seen = async (name: string) => {
    for (let i = 0; !(await has(name)); i++) {
      assert.ok(i < 40, `no ${name} was seen`);
      await xr.frames(1);
    }
  };
  await turn(60);
  const swift = await at('swift');
  await take('right', swift);
  await xr.button('right', 'trigger', true);
  assert.ok(!(await has('round')), 'it does not fire from its stand');
  await xr.button('right', 'trigger', false);
  await xr.grip('right', offset(swift, -.1, .15, .1));
  await turn(-60);
  const map = await at('on map');
  await xr.grip('right', offset(map, .06, .2, .16));
  await xr.rest(0.5);
  assert.ok(!(await has('round')), 'nothing is fired before the trigger');
  await xr.button('right', 'trigger', true);
  await seen('round');
  await xr.rest(0.6);
  await shot(page, 'desk-guns');
  if (process.env.SHOTS) {
    // Seen from the side too.
    const device = 'controller-right', { orientation } = await xr.command<{ orientation: unknown }>('get_transform', { device });
    await xr.command('set_transform', { device, orientation: { x: 0, y: .5, z: 0, w: .866 } });
    await xr.rest(0.6);
    await shot(page, 'desk-guns-aside');
    await xr.command('set_transform', { device, orientation });
  }
  await xr.button('right', 'trigger', false);
  // However slow the computer is, they are gone in the end if no more are fired.
  for (let i = 0; await has('round'); i++) {
    assert.ok(i < 300, 'it stops with the trigger');
    await xr.frames(1);
  }
  assert.ok(distance(await at('swift'), swift) > .1, 'the grip still holds the toy');
  await xr.command('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 3, value: 1 }] });
  await seen('bomb');
  await seen('burst');
  await shot(page, 'desk-burst');
  await xr.command('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 3, value: 0 }] });
  await xr.grip('right', offset(map, .35, .3, .2));
  await release('right');
  await xr.rest(1);
  await turn(60);
  assert.ok(distance(await at('swift'), swift) < .003, 'let go, it goes back to its stand');
  assert.ok(!(await has('round')) && !(await has('bomb')) && !(await has('burst')));
  for (const [kind, shot1] of [['helicopter', 'rocket'], ['fortress', 'round']] as const) {
    const toy = await at(kind);
    await take('right', toy);
    await xr.grip('right', { x: .22, y: toy.y + .22, z: toy.z + .2 });
    await xr.rest(0.5);
    await xr.command('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 3, value: 1 }] });
    await seen(shot1);
    assert.ok(!(await has('bomb')), `${kind} drops no bomb`);
    await seen('burst');
    await xr.command('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 3, value: 0 }] });
    if (process.env.SHOTS) {
      // A picture takes longer than the burst lasts, so it has a shot of its own, across the view.
      const device = 'controller-right', { orientation } = await xr.command<{ orientation: unknown }>('get_transform', { device });
      await xr.command('set_transform', { device, orientation: kind === 'fortress' ? { x: 0, y: -.17, z: 0, w: .985 } : { x: 0, y: .5, z: 0, w: .866 } });
      await xr.rest(0.8);
      await xr.command('set_gamepad_state', { device: 'controller-right', buttons: [{ index: 3, value: 1 }] });
      await snap(page, `desk-${kind}`, `desk/${shot1}`, .03);
      await xr.command('set_gamepad_state', { device, buttons: [{ index: 3, value: 0 }] });
      await xr.command('set_transform', { device, orientation });
    }
    await release('right');
    await xr.rest(1.2);
    assert.ok(distance(await at(kind), toy) < .003);
  }
  assert.deepEqual(game.errors, []);
  console.log('Guns passed. Nothing from the stand, a burst of fire that stops with the trigger, one bomb on the map, rockets, a cannon shell, and the toys back on their stands.');
};

/** A toy let go by a moving hand flies off and comes back to its stand, and one thrown at the desk goes up in smoke and does too. */
const thrown: Exercise = async (page, url) => {
  const { game, xr, at, has, take, turn } = await sit(page, url);
  await turn(60);
  const swift = await at('swift');
  const fling = async (from: Point, speed: Point) => {
    await take('right', swift);
    await xr.grip('right', from);
    await xr.rest(0.4);
    await xr.fling('right', speed);
  };
  /** Follows it until it is back, and says how far from its stand it got. */
  const follow = async (look?: () => Promise<void>) => {
    let far = 0;
    for (let i = 0, still = 0; still < 4; i++) {
      assert.ok(i < 200, 'it did not come back');
      await xr.frames(1);
      const away = distance(await at('swift'), swift);
      if (away > .8 && far <= .8) await look?.();
      far = Math.max(far, away);
      still = away < .003 ? still + 1 : 0;
    }
    return far;
  };
  await fling(offset(swift, .4, .15, .3), { x: -.9, y: .7, z: -2.6 });
  const far = await follow(() => snap(page, 'desk-thrown', 'desk/swift', 0));
  assert.ok(far > 1, `it only went ${far} m`);
  await fling(offset(swift, .2, .65, .12), { x: -1, y: -1.9, z: 0 });
  if (process.env.SHOTS) await snap(page, 'desk-crash', 'desk/burst', .08);
  else for (let i = 0; !(await has('burst')); i++) {
    assert.ok(i < 40, 'thrown at the desk it should burst');
    await xr.frames(1);
  }
  await follow();
  assert.equal(game.count('plan') + game.count('aircraft'), 0);
  assert.deepEqual(game.errors, []);
  console.log(`Thrown passed. ${far.toFixed(1)} m out and back to its stand, and a crash on the desk.`);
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
  assert.equal(game.count('fly'), 0, 'a nudge starts nothing');
  await pull('left', 'throttle', (from) => offset(from, 0, 0, -.15));
  await release('left');
  await game.wait('The engines should start and the flight begin', () => game.latest?.phase === 'flying');
  assert.equal(game.latest!.plan.aircraft[0], 'bulwark');
  assert.equal(game.latest!.plan.mission, 'first-strike');
  assert.ok(game.latest!.seats.find(({ id }) => id === 'blue/observer')?.occupant, 'the player is the gunner');
  assert.equal(game.count('fly'), 1);
  assert.equal(new URL(page.url()).searchParams.get('room'), null, 'alone there is no room');
  assert.deepEqual(game.errors, []);
  console.log('Seat passed. The pilot into the gunner\'s seat, a nudge, and one start.');
};

/** Another map is taken from the bin and laid over the one on the table, and back again. */
const region: Exercise = async (page, url) => {
  const player = await sit(page, url), { game, xr, at, has, take, release, reach } = player;
  reach('desk/chart hollow-coast', await at('chart hollow-coast'), 'right');
  reach('desk/chart veteran', await at('chart veteran'), 'right');
  await place(player, 'trainer', 'first-strike', .15);
  assert.ok(await has('trainer') && !(await has('crew')), 'a toy let go beside a place goes back to the shelf');
  await place(player, 'trainer', 'first-strike');
  assert.ok(await has('crew'));
  assert.ok(!(await has('chart islands')), 'the map on the table is not in the bin');
  // Let go in the air, then laid on the table, and the first map laid on it again.
  for (const [chart, laid, shown] of [['hollow-coast', false, true], ['hollow-coast', true, false], ['islands', true, true]] as const) {
    const from = await at('chart ' + chart), table = await at('on map');
    await take('right', from);
    await xr.grip('right', offset(from, -.03, .12, .06));
    if (laid) {
      await xr.grip('right', offset(table, .08, .12, .02));
      await xr.rest(0.5);
      await shot(page, `desk-over-${chart}`);
    }
    await release('right');
    if (laid) await xr.rest(0.35);
    if (laid) await shot(page, `desk-unroll-${chart}`);
    await xr.rest(1.6);
    await shot(page, `desk-chart-${chart}-${laid}`);
    assert.equal(await has('trainer'), !shown, `the aircraft is on the map or on its stand after ${chart}`);
    assert.equal(await has('crew'), shown, `the plan's map after ${chart} was ${laid ? 'laid down' : 'let go in the air'}`);
    assert.equal(await has('chart ' + chart), !laid, `${chart} in the bin`);
  }
  assert.ok(await has('chart hollow-coast'), 'the map that was covered is in the bin again');
  assert.deepEqual(game.errors, []);
  console.log('Region passed. A map let go in the air goes back to the bin, one laid on the table unrolls, and the first one comes back.');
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
  await game.wait('CLOSE should close it', () => !game.code);
  assert.deepEqual(game.errors, []);
  console.log('Radio passed. The dial by the wrist, a hover, one push, and one squeeze.');
};

/** Pushes a key with the right hand's finger. */
async function push({ xr, at }: Awaited<ReturnType<typeof sit>>, name: string) {
  const key = finger(await at(name));
  for (const back of [.06, .03, -.004, .03, .08]) await xr.grip('right', offset(key, 0, 0, back));
}

/** Two headsets: one hosts, the other finds the game by its code and joins, they agree on a flight, and two throttles start it. */
const crew: Exercise = (page, url, room) => withFriend(async (other) => {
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
  // After the win the host goes back and the guest flies on. Neither choice is made for the other.
  await guest.xr.rest(0.5);
  room()['strike']!['complete'] = true;
  const aboard = () => host.game.latest!.seats.filter(({ occupant }) => occupant).length, asked = async ({ xr }: typeof host) => (await xr.list()).some(({ name }) => name === 'touch/continue');
  for (let i = 0; !(await asked(host)) || !(await asked(guest)); i++) {
    assert.ok(i < 60, 'Both should be asked whether to fly on');
    await Promise.all([host.xr.rest(0.5), guest.xr.rest(0.5)]);
  }
  assert.equal(aboard(), 2, 'nobody has been moved');
  await press(guest, 'continue', 'left');
  await press(host, 'hangar', 'right');
  await host.game.wait('The host should have left the aircraft', () => aboard() === 1);
  await Promise.all([host.xr.rest(1.5), guest.xr.rest(1.5)]);
  await Promise.all([shot(page, 'desk-board'), shot(other, 'desk-flying-on')]);
  assert.ok(await host.has('throttle') && !(await guest.has('throttle')), 'the host is at the desk and the guest in the air');
  assert.equal(host.game.latest!.phase, 'debrief', 'the guest is still flying');
  // When the last one comes back, the next briefing opens by itself.
  await other.evaluate(() => document.querySelector<HTMLElement>('#crew-actions [data-tile="lobby"]')!.click());
  await guest.game.wait('The last one back should open the briefing', () => guest.game.latest?.phase === 'briefing');
  await Promise.all([host.xr.rest(1), guest.xr.rest(1)]);
  await Promise.all([shot(page, 'desk-home-host'), shot(other, 'desk-home-guest')]);
  for (const player of [host, guest]) assert.ok(await player.has('throttle') && await player.has('report'), 'each is at their desk, with the flight\'s card');
  assert.equal(aboard(), 2, 'both have a seat for the next flight');
  for (const { game } of [host, guest]) assert.deepEqual(game.errors, []);
  console.log('Crew passed. Hosted, found by its code, joined, a suggestion, one plan, a start on the second throttle, and one flew on while the other went home.');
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
  await turn(73.5);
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

/** A win, flying on, and the desk with the flight's card when the player chooses it. Then a loss, which goes there by itself. */
const home: Exercise = async (page, url, room) => {
  const player = await sit(page, url.replace('practice', '')), { game, xr, at, has, take, release, pull, reach } = player;
  const launch = async () => {
    await pull('left', 'throttle', (from) => offset(from, 0, 0, -.15));
    await release('left');
    await game.wait('The flight should begin', () => Boolean(game.code) && game.latest?.phase === 'flying');
  };
  await launch();
  await xr.rest(1);
  assert.ok(!(await has('throttle')), 'the desk is not there in the air');
  // The server calls the mission complete, as it does when the last target goes.
  room()['strike']!['complete'] = true;
  await game.wait('The mission should be over', () => game.latest?.phase === 'debrief');
  // By the server's clock, because drawing without a graphics card is too slow to time it from here.
  const over = game.latest!.tick;
  await xr.rest(0.5);
  await shot(page, 'desk-win');
  const since = () => (game.latest!.tick - over) / SIM_HZ;
  for (let i = 0; !(await xr.list()).some(({ name }) => name === 'touch/continue'); i++) {
    assert.ok(i < 60, 'A win should offer to fly on');
    await xr.rest(0.3);
  }
  const waited = since();
  assert.ok(waited > 4.5 && waited < 9, `the choice came after ${waited.toFixed(1)} s`);
  await shot(page, 'desk-choice');
  await press(player, 'continue', 'right');
  const flown = game.count('flight');
  await game.wait('A win should take nobody out of the cockpit', () => since() > waited + 8);
  assert.equal(game.latest!.phase, 'debrief');
  assert.ok(game.count('flight') > flown && !(await xr.list()).some(({ name }) => name === 'touch/continue'), 'the pilot has the controls, and is asked once');
  await shot(page, 'desk-flying-on-alone');
  await page.evaluate(() => document.querySelector<HTMLElement>('#crew-actions [data-tile="lobby"]')!.click());
  await game.wait('The player should come back to the hangar', () => !game.code);
  await xr.rest(1.5);
  await shot(page, 'desk-home');
  assert.ok(await has('throttle'), 'and it is the desk, not a menu');
  const card = await at('report');
  reach('desk/report', card, 'left');
  await take('left', card);
  await xr.grip('left', offset(card, .1, .02, .18));
  await xr.rest(0.8);
  await shot(page, 'desk-report');
  await xr.twist('left', -.9);
  await xr.rest(0.6);
  await shot(page, 'desk-report-back');
  await xr.twist('left', .9);
  await release('left');
  await xr.rest(0.8);
  assert.ok(distance(await at('report'), card) < .003, 'the card goes back to its clip');
  await launch();
  assert.equal(game.count('restart') + game.count('fly-next'), 0, 'the next flight is the throttle\'s work');
  await xr.rest(0.5);
  room()['strike']!.abort();
  await game.wait('The mission should be lost', () => game.latest?.phase === 'debrief');
  const lost = game.latest!.tick;
  await game.wait('A lost mission should go back by itself', () => !game.code);
  const back = (game.latest!.tick - lost) / SIM_HZ;
  assert.ok(back > 4.5 && back < 9, `the hangar came after ${back.toFixed(1)} s`);
  assert.deepEqual(game.errors, []);
  console.log(`Home passed. A win, a choice ${waited.toFixed(1)} s later, flying on, the flight's card front and back, and a lost mission back by itself in ${back.toFixed(1)} s.`);
};

// In rounds, because a computer without a graphics card draws every headset on its processor.
const rounds = [{ crew, menu, radio }, { toy, seat, region }, { till, home, guns }, { thrown }];
const only = process.env.CASES?.split(',');
for (const round of rounds) {
  const cases = Object.entries(round).filter(([name]) => !only || only.includes(name)).map(([, play]) => play);
  if (cases.length) await run(...cases);
}
