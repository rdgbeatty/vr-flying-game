// The Bulwark's gunner alone in the nose (ADR 85), three games at a time: what each hand can reach and catches, which
// fittings are out together, the glide bomb from its station to the target, and the view from the bomb.
import assert from 'node:assert/strict';
import { Euler, Quaternion } from '@iwsdk/core';
import { run, shot, type Exercise } from './gesture-run.ts';
import { board, look, recenterBeam, type Side } from './gunner-seat.ts';
import { distance, offset, type Point } from './xr.ts';

type Seat = Parameters<Parameters<typeof board>[3]>[0];

/** Hauls the glide bomb's station down by the handle on its sill, or puts it away. */
const haul = async ({ xr, release }: Seat, side: Side, down = true) => {
  const lid = await xr.target('grip/sill'), out = side === 'right' ? 1 : -1, way = down ? 1 : -1;
  await xr.grip(side, lid);
  await xr.button(side, 'squeeze', true);
  for (let i = 1; i <= 8; i++) await xr.grip(side, offset(lid, .0275 * i * out * way, .024 * i * way, 0));
  await release(side);
  await xr.frames(30);
};
/** Lifts the Seeker's eye by its handle, up and forward. */
const wake = async ({ xr, release }: Seat, side: Side) => {
  const handle = await xr.target('grip/seeker-handle');
  await xr.grip(side, handle);
  await xr.button(side, 'squeeze', true);
  for (let i = 1; i <= 8; i++) await xr.grip(side, offset(handle, 0, .034 * i, -.022 * i));
  await release(side);
};
const fresh = async ({ game }: Seat) => {
  const before = game.last('aim');
  await game.wait('No fresh aim', () => game.last('aim') !== before);
  return game.last('aim')!;
};
/** Turns the guns to `yaw` by the yoke in a hand, less and less as they get there, and leaves it at rest. */
const turnGuns = async ({ xr, craft }: Seat, side: Side, yoke: Point, yaw: number) => {
  const start = performance.now(), off = () => craft().aim.yaw - yaw;
  while (Math.abs(off()) > .03) {
    assert.ok(performance.now() - start < 20000, `The guns did not turn to ${yaw}, but to ${craft().aim.yaw}`);
    await xr.grip(side, offset(yoke, -Math.sign(off()) * Math.min(.055, .012 + Math.abs(off()) * .07), 0, 0));
  }
  await xr.grip(side, yoke);
};
const flying = ({ game }: Seat) => Boolean(game.latest!.strike?.glides?.length);

/** Whichever way the stick is turned from the seat's front, as the station is. */
const heading = -78 * Math.PI / 180;
/** The way from the seat that the station's picture faces: `ahead` toward it, and `right` along it. */
const round = (right: number, ahead: number): [number, number, number] =>
  [Math.cos(heading) * right - Math.sin(heading) * ahead, 0, -Math.sin(heading) * right - Math.cos(heading) * ahead];
const stationParts = ['grip/visor-left', 'grip/visor-right', 'grip/sill', 'grip/glide-stick', 'trigger/glide-fire'] as const;

const hands: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, reach, at, rest, release } = seat;
  // Every control the nose offers, against a seated reach.
  // The scope's handle is only reported. It is 65.2 cm from the left shoulder, and a hand takes it from 10 cm nearer.
  reach('grip/scope-handle', await xr.target('grip/scope-handle'));
  for (const [name, side] of [['grip/yoke-left', 'left'], ['grip/yoke-right', 'right'], ['grip/seeker-handle', 'left'], ['grip/sill', 'right'],
    ['grip/visor-left', 'right'], ['grip/visor-right', 'right']] as const) reach(name, await xr.target(name), side);
  await haul(seat, 'right');
  await wake(seat, 'left');
  for (const name of stationParts) reach(name, await xr.target(name), 'right');
  for (const name of ['trigger/seeker-fire', 'trigger/drop-lock', 'grip/seeker-handle']) for (const side of ['left', 'right'] as const) reach(name, await xr.target(name), side);

  // Which control a hand catches as it comes in from each side.
  const ways = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
  const wayNames = ['right', 'left', 'above', 'below', 'behind', 'in front'];
  for (const [target, caughtAs, sides] of [['grip/seeker-handle', 'seeker-handle', ['left', 'right']], ['grip/sill', 'station-handle', ['right']],
    ['grip/glide-stick', 'glide-stick', ['right']], ['grip/visor-left', 'visor', ['right']], ['grip/visor-right', 'visor', ['right']]] as const) {
    const centre = await xr.target(target);
    for (const side of sides) {
      const caught: string[] = [];
      await xr.grip(side, centre);
      const { position } = await xr.command<{ position: Point }>('get_transform', { device: 'controller-' + side });
      for (const [i, [x, y, z]] of ways.entries()) {
        await xr.command('set_transform', { device: 'controller-' + side, position: offset(position, x * .08, y * .08, z * .08) });
        await xr.frames(2);
        const got = await at(side, 'near');
        if (got !== caughtAs) caught.push(`${wayNames[i]}: ${got}`);
      }
      console.log(`${target}, ${side} hand 8 cm out on six sides catches ${caught.length ? 'something else ' + caught.join(', ') : 'it from all six'}`);
      assert.ok(!caught.some((other) => other.includes('aim-grip')), `${target} is never mistaken for the yoke`);
      await xr.grip(side, rest[side]);
    }
  }
  for (const [target, name, side, away] of [['grip/seeker-handle', 'seeker-handle', 'left', [0, 1, 0]], ['grip/glide-stick', 'glide-stick', 'right', [0, .3, .95]],
    ['grip/visor-right', 'visor', 'right', [0, .6, .8]]] as const) {
    const centre = await xr.target(target);
    for (const [far, expected] of [[.105, false], [.095, true]] as const) {
      // Away from the yoke and from each other, which are the other things to catch.
      await xr.grip(side, offset(centre, far * away[0], far * away[1], far * away[2]));
      await xr.button(side, 'squeeze', true);
      const got = await at(side, 'held');
      if (expected) assert.equal(got, name, `${name} at ${far} m`); else assert.notEqual(got, name, `${name} at ${far} m`);
      await release(side);
    }
  }
  console.log('Grabs passed. The Seeker\'s handle, the bomb\'s stick and the visor miss at 10.5 cm and catch at 9.5 cm.');
});

const buttons: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, at, rest } = seat;
  await haul(seat, 'right');
  await wake(seat, 'left');
  // A finger on a button presses that button, with either hand.
  for (const [name, expected, sides] of [['trigger/seeker-fire', 'seeker', ['left', 'right']], ['trigger/drop-lock', 'drop-lock', ['left', 'right']],
    ['trigger/glide-fire', 'glide', ['left', 'right']]] as const) for (const side of sides) {
    const button = await xr.target(name);
    for (const [x, y, z] of [[0, 0, 0], [.015, 0, 0], [-.015, 0, 0], [0, .012, .012], [0, -.006, .02]] as const) {
      await xr.grip(side, offset(button, x, y, z + .045));
      assert.equal(await at(side, 'near'), expected, `${side} hand at ${name} + ${x}, ${y}, ${z}`);
    }
    await xr.grip(side, rest[side]);
  }
  // A hand that rests on the yoke is on nothing else.
  for (const side of ['left', 'right'] as const) {
    await xr.grip(side, await xr.target(`grip/yoke-${side}`));
    assert.equal(await at(side, 'near'), 'aim-grip');
    await xr.grip(side, rest[side]);
  }
  console.log('Buttons passed. Either hand presses the Seeker\'s FIRE and DROP LOCK and the bomb\'s FIRE, and none of its neighbours.');
});

const swap: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { game, xr, craft, crew, reach, at, rest, pull, release, tap } = seat, { wait } = game;
  // The bomb stays armed whatever else is out, and with the Seeker awake the guns still fire.
  await haul(seat, 'right');
  const stick = await xr.target('grip/glide-stick');
  await wake(seat, 'left');
  await wait('The Seeker did not wake', () => !!craft().seeker);
  const yoke = await xr.target('grip/yoke-left');
  await xr.grip('left', yoke);
  await xr.button('left', 'squeeze', true);
  const rounds = crew().ammo.turret, seekers = crew().ammo.seeker;
  // The yoke is on a target's marker, so the Seeker locks. The lock then holds while the guns swing away and fire.
  await wait('The Seeker did not lock', () => !!craft().seeker?.locked);
  // A screenshot can hold the page up for longer than the room waits for an open Seeker, which starts the lock again.
  await shot(page, 'seeker-locked');
  if (process.env.SHOTS) await xr.frames(20);
  await wait('The Seeker did not lock again', () => !!craft().seeker?.locked);
  const target = craft().seeker!.target, aim = craft().aim.yaw;
  await xr.button('left', 'trigger', true);
  await turnGuns(seat, 'left', yoke, aim + .4);
  await xr.button('left', 'trigger', false);
  await wait('The guns did not fire over the Seeker', () => crew().ammo.turret < rounds);
  assert.deepEqual([craft().seeker?.target, craft().seeker?.locked], [target, true], 'the lock stays while the guns point elsewhere');
  assert.equal(crew().ammo.seeker, seekers, 'the trigger launches no Seeker');
  // DROP LOCK lets go, and FIRE then launches nothing.
  const fire = await xr.target('trigger/seeker-fire'), drop = await xr.target('trigger/drop-lock');
  await xr.grip('right', offset(drop, 0, 0, .045));
  await tap('right');
  await wait('DROP LOCK did not let go', () => !craft().seeker?.locked && !craft().seeker?.target);
  await xr.grip('right', offset(fire, 0, 0, .045));
  await tap('right');
  await xr.frames(20);
  assert.equal(crew().ammo.seeker, seekers, 'FIRE without a lock launches nothing');
  // The turret points at the next one, and the big button launches.
  await turnGuns(seat, 'left', yoke, aim);
  await wait('The Seeker did not lock again', () => !!craft().seeker?.locked);
  await tap('right');
  await wait('FIRE did not launch the Seeker', () => crew().ammo.seeker === seekers - 1);
  // The hand that has the yoke keeps it, and the other launches a bomb.
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  await tap('right');
  await wait('The bomb did not leave with the Seeker awake', () => crew().ammo.glide === 2);
  assert.equal(await at('left', 'held'), 'aim-grip');
  await release('left');
  await release('right');

  // The scope comes down, which shuts the Seeker. Its zoom keys are by the hand that steers it, and the far one is a stretch of
  // 70 cm for the other.
  if (process.env.SHOTS) {
    await look(seat, .5, .35);
    await shot(page, 'scope-folded');
    await look(seat, 0, 0);
  }
  const handle = await xr.target('grip/scope-handle');
  await pull('left', handle, [0, -.55, 0]);
  await release('left');
  await wait('The scope did not come down', () => !!craft().laser);
  await wait('The Seeker did not shut for the scope', () => !craft().seeker);
  await xr.frames(20);
  reach('grip/scope-left', await xr.target('grip/scope-left'), 'left');
  reach('grip/scope-right', await xr.target('grip/scope-right'), 'right');
  for (const key of ['zoom-out', 'zoom-in', 'beam-ahead'] as const) {
    const point = await xr.target(`trigger/${key}`);
    reach(`trigger/${key}`, point, 'left');
    await xr.grip('left', point);
    assert.equal(await at('left', 'near'), key);
  }
  await xr.grip('left', rest.left);

  // The handles show the push (ADR 101): the free one moves as the held one does, and both spring back.
  await look(seat, .5, -.2);
  await shot(page, 'scope-neutral');
  const held = await xr.target('grip/scope-left'), free = await xr.target('grip/scope-right');
  const moved = async () => { const now = await xr.target('grip/scope-right'); return [(now.x - free.x) * 100, (now.y - free.y) * 100] as const; };
  await xr.grip('left', held);
  await xr.button('left', 'squeeze', true);
  assert.equal(await at('left', 'held'), 'scope-grip');
  for (const [name, x, y] of [['down', 0, -.08], ['left', -.08, 0], ['down-left', -.045, -.045], ['nudge', .006, -.006]] as const) {
    await xr.grip('left', offset(held, x, y, 0));
    await xr.frames(24);
    await shot(page, `scope-${name}`);
    const [across, up] = await moved();
    console.log(`A push ${name} moves the free handle ${across.toFixed(1)} cm across and ${up.toFixed(1)} cm up`);
    if (name === 'nudge') assert.ok(Math.hypot(across, up) < .1, 'a push too small to steer shows neutral');
    else assert.ok((y ? up < (x ? -.8 : -2) : Math.abs(up) < 1) && (x ? across < (y ? -.4 : -1.2) : Math.abs(across) < 1), `The free handle does not show a push ${name}`);
  }
  await xr.grip('left', offset(held, -.08, -.08, 0));
  await xr.frames(24);
  await release('left');
  await xr.frames(30);
  assert.ok(Math.hypot(...await moved()) < .1, 'let go of, the handles spring back');
  await recenterBeam(seat, 'left', 'grip/scope-left', [-.08, 0, 0], () => shot(page, 'scope-lost'));
  await shot(page, 'scope-recentred');

  // Stick on left: the same reach, the other way round.
  await page.evaluate(() => {
    const box = [...document.querySelectorAll('label')].find((label) => label.textContent?.includes('Stick on left'))?.querySelector('input');
    (box ?? document.querySelector<HTMLElement>('[data-setting="mirror"]'))!.click();
  });
  await xr.frames(20);
  const other = await xr.target('grip/glide-stick');
  assert.ok(Math.abs(other.x + stick.x - 2 * xr.head.x) < .01, 'the station moves to the left');
  for (const name of stationParts) reach(name, await xr.target(name), 'left');
  await wait('The first bomb did not land', () => !flying(seat) && crew().readyAt.glide <= game.latest!.tick);
  await look(seat, 1.36, -.32);
  await xr.grip('left', await xr.target('trigger/glide-fire'));
  await shot(page, 'mirrored');
  await tap('left');
  await wait('The mirrored FIRE button did not launch', () => crew().ammo.glide === 1);
  console.log('Fittings together and Stick on left passed.');
});

const bomb: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { game, xr, crew, craft, names, at, rest, release, tap } = seat, { count, wait } = game;
  const out = async () => (await names()).includes('grip/glide-stick');
  // Put away, nothing launches, and a small pull springs back.
  const launches = count('crew');
  const lid = await xr.target('grip/sill');
  await xr.grip('right', lid);
  await xr.button('right', 'squeeze', true);
  assert.equal(await at('right', 'held'), 'station-handle');
  await xr.grip('right', offset(lid, .05, .03, 0));
  await release('right');
  await xr.frames(30);
  assert.equal(await out(), false, 'a small pull springs back');
  assert.ok(distance(await xr.target('grip/sill'), lid) < .005);
  // The headpiece brings the sill, and a push on it puts both away.
  const away = await xr.target('grip/visor-left');
  await xr.grip('right', away);
  await xr.button('right', 'squeeze', true);
  assert.equal(await at('right', 'held'), 'station-handle');
  for (let i = 1; i <= 8; i++) await xr.grip('right', offset(away, .034 * i, -.030 * i, -.0075 * i));
  await release('right');
  await xr.frames(30);
  assert.equal(await out(), true, 'the headpiece hauls the station down');
  assert.ok(distance(await xr.target('grip/sill'), lid) > .2, 'and the sill opened with it');
  const down = await xr.target('grip/visor-left');
  await xr.grip('right', down);
  await xr.button('right', 'squeeze', true);
  assert.equal(await at('right', 'held'), 'visor');
  for (let i = 1; i <= 8; i++) await xr.grip('right', offset(down, -.034 * i, .030 * i, .0075 * i));
  await release('right');
  await xr.frames(30);
  assert.equal(await out(), false, 'pushed up, it goes away');
  assert.ok(distance(await xr.target('grip/sill'), lid) < .005, 'and the sill shut with it');
  await haul(seat, 'right');
  assert.equal(await out(), true);
  assert.equal(count('crew'), launches, 'nothing has launched');

  // One hand has the yoke all along, with the guns turned off to the side, and FIRE is one press. The bomb leaves along the nose.
  const yoke = await xr.target('grip/yoke-left'), stick = await xr.target('grip/glide-stick'), fire = await xr.target('trigger/glide-fire');
  await xr.grip('left', yoke);
  await xr.button('left', 'squeeze', true);
  await xr.grip('left', offset(yoke, -.055, 0, 0));
  await wait('The turret did not turn', () => craft().aim.yaw < -.4);
  await xr.grip('left', yoke);
  await xr.grip('right', fire);
  assert.equal(await at('right', 'near'), 'glide');
  await shot(page, 'fire');
  await tap('right');
  await wait('FIRE did not launch', () => crew().ammo.glide === 2 && flying(seat));
  assert.equal(count('crew'), launches + 1, 'one press is one launch');
  assert.equal(crew().weapon, 'turret');
  const glide = game.latest!.strike!.glides![0];
  assert.ok(Math.abs(glide.yaw) < .01 && Math.abs(glide.pitch) < .01, `it leaves straight ahead, saw ${glide.yaw}, ${glide.pitch}`);
  assert.equal(await out(), true, 'the gunner stays in the seat');

  // The stick flies the bomb by its picture, while the other hand aims and fires the guns.
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  assert.equal(await at('right', 'held'), 'glide-stick');
  assert.equal(await at('left', 'held'), 'aim-grip', 'both hands are full');
  await xr.grip('right', offset(stick, ...round(0, .05)));
  const dive = (await fresh(seat)).glide!;
  assert.ok(dive.pitch < -.3 && Math.abs(dive.yaw) < .15, `pushed toward the picture it dives, saw ${dive.yaw}, ${dive.pitch}`);
  await xr.grip('right', offset(stick, ...round(.05, 0)));
  const right = (await fresh(seat)).glide!;
  assert.ok(right.yaw > .3 && Math.abs(right.pitch) < .15, `to the right it turns right, saw ${right.yaw}, ${right.pitch}`);
  // Pulled back it levels off, which leaves time for the rest.
  await xr.grip('right', offset(stick, ...round(0, -.05)));
  assert.ok((await fresh(seat)).glide!.pitch > .3, 'pulled back it climbs');
  const rounds = crew().ammo.turret, aim = craft().aim.yaw;
  await xr.button('left', 'trigger', true);
  await xr.grip('left', offset(yoke, .05, 0, 0));
  await wait('The guns did not fire while the bomb flew', () => crew().ammo.turret < rounds && flying(seat));
  await wait('The turret did not turn while the bomb flew', () => craft().aim.yaw > aim + .02);
  await xr.button('left', 'trigger', false);
  await shot(page, 'both-hands');
  await xr.button('right', 'squeeze', false);
  const straight = (await fresh(seat)).glide!;
  assert.ok(!straight.yaw && !straight.pitch, 'let go of, it flies straight');
  assert.ok(flying(seat), 'it is still flying');

  // The button does nothing more to it, and it ends where it hits.
  await xr.grip('right', fire);
  await tap('right');
  await xr.frames(20);
  assert.ok(flying(seat), 'a second press does not set it off');
  assert.equal(crew().ammo.glide, 2);
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  await xr.grip('right', offset(stick, ...round(0, .09)));
  await wait('The bomb did not dive into the ground', () => !flying(seat));
  await release('left');
  await release('right');
  await xr.grip('right', rest.right);
  console.log('Glide bomb passed. Either handle hauls the station, FIRE launches along the nose, and the stick steers while the other hand fires the guns.');
});

/** The way into the bomb and out of it. */
const bombView = (seat: Seat) => {
  const { xr, names, at } = seat;
  const inBomb = async () => (await names()).includes('grip/bomb-stick');
  const arrive = async (label: string, expected: boolean) => {
    for (let i = 0; i < 40 && await inBomb() !== expected; i++) await xr.frames();
    assert.equal(await inBomb(), expected, label);
  };
  /** Takes the right side of the visor and pulls it to the face, looking at it. */
  const wear = async () => {
    await look(seat, heading, -.05);
    const handle = await xr.target('grip/visor-right');
    await xr.grip('right', handle);
    await xr.button('right', 'squeeze', true);
    assert.equal(await at('right', 'held'), 'visor');
    for (let i = 1; i <= 4; i++) await xr.grip('right', offset(handle, -.080 * i, .004 * i, .017 * i));
  };
  return { inBomb, arrive, wear };
};

const visor: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { game, xr, crew, names, at, rest, release, tap } = seat, { wait } = game;
  const { inBomb, arrive, wear } = bombView(seat);
  await haul(seat, 'right');
  const home = await xr.target('grip/visor-right');
  await wear();
  await arrive('the visor shows the bomb on its rack', true);
  await release('right');
  await xr.frames(20);
  assert.equal(await inBomb(), true, 'it stays on without a hand');
  assert.ok(!(await names()).includes('grip/yoke-left'), 'the seat is out of reach');

  // Its three controls, in reach of a seated gunner who faces it.
  const shoulder = offset(xr.head, .18 * Math.cos(heading), -.20, -.18 * Math.sin(heading));
  for (const name of ['grip/bomb-stick', 'trigger/bomb-fire', 'grip/seat']) {
    const cm = 100 * distance(await xr.target(name), shoulder);
    console.log(`${name} is ${cm.toFixed(1)} cm from the right shoulder`);
    assert.ok(cm < 65, name);
  }
  await shot(page, 'rack');
  await xr.grip('left', await xr.target('trigger/bomb-fire'));
  await tap('left');
  await wait('FIRE did not launch from the bomb', () => crew().ammo.glide === 2 && flying(seat));
  await xr.grip('left', rest.left);
  const stick = await xr.target('grip/bomb-stick');
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  await xr.grip('right', offset(stick, ...round(0, .06)));
  const dive = (await fresh(seat)).glide!;
  assert.ok(dive.pitch < -.3 && Math.abs(dive.yaw) < .05, `forward dives, saw ${dive.yaw}, ${dive.pitch}`);
  await xr.grip('right', offset(stick, ...round(-.05, 0)));
  assert.ok((await fresh(seat)).glide!.yaw < -.3, 'left turns left');
  await xr.grip('right', offset(stick, ...round(0, -.05)));
  assert.ok((await fresh(seat)).glide!.pitch > .3, 'back climbs');
  await shot(page, 'bomb');

  // A pull on the handle overhead brings the gunner back while the bomb flies on, and the hand on the stick still has it.
  const back = await xr.target('grip/seat');
  await xr.grip('left', back);
  await xr.button('left', 'squeeze', true);
  await xr.grip('left', offset(back, ...round(0, -.04)));
  assert.equal(await inBomb(), true, 'a touch leaves the gunner in the bomb');
  const [x, , z] = round(0, -.08);
  await xr.grip('left', offset(back, x, -.03, z));
  await arrive('a pull brings them back', false);
  assert.ok(flying(seat), 'the bomb flies on');
  assert.equal(await at('right', 'held'), 'glide-stick', 'the stick stays in hand');
  assert.ok((await fresh(seat)).glide!.pitch > .3, 'and still steers');
  await xr.frames(30);
  assert.equal(await inBomb(), false, 'they do not go straight back in');
  await release('left');
  await release('right');
  await xr.frames(60);
  assert.ok(distance(await xr.target('grip/visor-right'), home) < .005, 'and the visor slides home');

  console.log('Visor passed. A pull puts the gunner in the bomb, its stick and FIRE work there, and the handle overhead brings them back.');
});

const again: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { xr, game, crew, names, release, tap } = seat, { wait } = game;
  const { inBomb, arrive, wear } = bombView(seat);
  await haul(seat, 'right');
  const home = await xr.target('grip/visor-right');
  // A push on the visor comes out as well.
  await wear();
  await arrive('a pull goes in', true);
  const held = offset(home, -.32, .016, .068);
  await xr.grip('right', offset(held, .10, 0, -.02));
  await arrive('a push takes it off', false);
  await release('right');
  await xr.frames(60);
  // Leaning in does the same, and leaning back comes out.
  const lean = async (metres: number) => {
    const { x, y, z, w } = new Quaternion().setFromEuler(new Euler(-.05, heading, 0, 'YXZ'));
    await xr.command('set_transform', { device: 'headset', position: offset(xr.head, ...round(0, metres)), orientation: { x, y, z, w } });
    await xr.frames(6);
  };
  await lean(.38);
  await arrive('leaning in goes to the bomb', true);
  await lean(.12);
  await arrive('leaning back comes out', false);
  await lean(0);

  // The picture ends with the bomb.
  await wear();
  await arrive('and once more', true);
  await release('right');
  await xr.grip('right', await xr.target('trigger/bomb-fire'));
  await tap('right');
  await wait('The bomb did not leave', () => crew().ammo.glide === 2 && flying(seat));
  await xr.frames(20);
  assert.equal(await inBomb(), true, 'the picture goes on from the rack to the flight');
  await xr.grip('right', await xr.target('grip/bomb-stick'));
  await xr.button('right', 'squeeze', true);
  const from = await xr.target('grip/bomb-stick');
  await xr.grip('right', offset(from, ...round(0, .09)));
  await wait('The bomb did not come down', () => !flying(seat));
  // First they watch what it did, from outside, where there is nothing to hold or press (ADR 100).
  const landed = performance.now(), inSeat = async () => (await names()).includes('grip/yoke-left');
  await arrive('the bomb is gone', false);
  assert.equal(await inSeat(), false, 'they are not back yet');
  const bombs = crew().ammo.glide;
  await tap('right');
  while (!await inSeat()) {
    assert.ok(performance.now() - landed < 12000, 'they are in the seat again once they have seen it');
    await xr.frames(3);
  }
  assert.ok(performance.now() - landed > 2000, `they had time to see it, not ${Math.round(performance.now() - landed)} ms`);
  assert.equal(crew().ammo.glide, bombs, 'nothing was launched from there');
  console.log('Coming and going passed. A push or a lean back comes out of the bomb, a lean goes in, and after the hit they watch it before they are back.');
});

// Each case draws a whole world on the processor, so more than three at once only slow each other down. `CASES=hands,bomb` plays
// only those.
const cases = { hands, swap, visor, buttons, bomb, again }, chosen = process.env.CASES?.split(',') as (keyof typeof cases)[] | undefined;
const play = chosen?.map((name) => cases[name]) ?? Object.values(cases);
while (play.length) await run(...play.splice(0, 3));
