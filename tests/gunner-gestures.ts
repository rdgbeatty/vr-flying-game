// The Bulwark's gunner alone in the nose (ADR 85), in four games at once: what each hand can reach and catches, which
// fittings are out together, the glide bomb from its key to the target, and the view from the bomb.
import assert from 'node:assert/strict';
import { Euler, Quaternion } from '@iwsdk/core';
import { run, shot, type Exercise } from './gesture-run.ts';
import { board, type Side } from './gunner-seat.ts';
import { distance, offset, type Point } from './xr.ts';

type Seat = Parameters<Parameters<typeof board>[3]>[0];

const look = async ({ xr }: Seat, yaw: number, pitch: number) => {
  const { x, y, z, w } = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'));
  await xr.command('set_transform', { device: 'headset', position: xr.head, orientation: { x, y, z, w } });
  await xr.frames(8);
};
/** Takes the key, turns it `radians` clockwise and lets go. */
const turnKey = async ({ xr, release }: Seat, side: Side, radians: number) => {
  await xr.grip(side, await xr.target('grip/arm-key'));
  await xr.button(side, 'squeeze', true);
  await xr.twist(side, radians);
  await xr.frames(15);
  await release(side);
  await xr.frames(20);
  await xr.twist(side, -radians);
};
/** Lifts the Seeker's lid along its arc. */
const liftLid = async ({ xr, release }: Seat, side: Side) => {
  const lid = await xr.target('grip/lid-handle');
  await xr.grip(side, lid);
  await xr.button(side, 'squeeze', true);
  for (let i = 1; i <= 8; i++) {
    const angle = .089 + 2.03 * i / 8;
    await xr.grip(side, offset(lid, 0, .1385 * (Math.sin(angle) - Math.sin(.089)), .1385 * (Math.cos(angle) - Math.cos(.089))));
  }
  await release(side);
};
const fresh = async ({ game }: Seat) => {
  const before = game.last('aim');
  await game.wait('No fresh aim', () => game.last('aim') !== before);
  return game.last('aim')!;
};
/** With the key at ARM and no hand on the yoke, pulls the bomb's stick back until the guns, and so the bomb's line, are level. */
const raise = async ({ xr, craft, game, release }: Seat, side: Side) => {
  const name = (await xr.list()).some((entry) => entry.name === 'grip/bomb-stick') ? 'grip/bomb-stick' : 'grip/glide-stick';
  const stick = await xr.target(name);
  await xr.grip(side, stick);
  await xr.button(side, 'squeeze', true);
  // Back is away from the picture the stick steers.
  await xr.grip(side, name === 'grip/bomb-stick' ? offset(stick, 0, 0, .06) : offset(stick, -.056, 0, .02));
  await game.wait('The stick did not raise the guns', () => craft().aim.pitch > .05);
  await release(side);
};
const flying = ({ game }: Seat) => Boolean(game.latest!.strike?.glides?.length);

const hands: Exercise = (page, url, room) => board(page, url, room, async ({ xr, reach, at, rest, release }) => {
  // Every control the nose offers, against a seated reach.
  // The scope's handle is only reported. It is 65.2 cm from the left shoulder, and a hand takes it from 10 cm nearer.
  reach('grip/scope-handle', await xr.target('grip/scope-handle'));
  const intended: Record<string, Side> = { 'grip/yoke-left': 'left', 'grip/yoke-right': 'right', 'grip/lid-handle': 'left',
    'grip/glide-stick': 'right', 'grip/arm-key': 'right', 'trigger/glide-fire': 'right', 'grip/optical-link': 'right' };
  const seen = await xr.list();
  for (const name of Object.keys(intended)) reach(name, seen.find((entry) => entry.name === name)?.position ?? await xr.target(name), intended[name]);

  // Which control a hand catches as it comes in from each side.
  const ways = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
  const wayNames = ['right', 'left', 'above', 'below', 'behind', 'in front'];
  for (const [name, sides] of [['lid-handle', ['left', 'right']], ['glide-stick', ['right']], ['arm-key', ['right']], ['optical-link', ['right']]] as const) {
    const centre = await xr.target(`grip/${name}`);
    for (const side of sides) {
      const caught: string[] = [];
      await xr.grip(side, centre);
      const { position } = await xr.command<{ position: Point }>('get_transform', { device: 'controller-' + side });
      for (const [i, [x, y, z]] of ways.entries()) {
        await xr.command('set_transform', { device: 'controller-' + side, position: offset(position, x * .08, y * .08, z * .08) });
        await xr.frames(2);
        const got = await at(side, 'near');
        if (got !== name) caught.push(`${wayNames[i]}: ${got}`);
      }
      console.log(`${name}, ${side} hand 8 cm out on six sides catches ${caught.length ? 'something else ' + caught.join(', ') : 'it from all six'}`);
      if (name === 'lid-handle' || name === 'optical-link') assert.deepEqual(caught, [], `${name} is never mistaken for anything else`);
      else assert.ok(!caught.some((other) => other.includes('aim-grip')), `${name} is never mistaken for the yoke`);
      await xr.grip(side, rest[side]);
    }
  }
  for (const [name, side, away] of [['lid-handle', 'left', [0, 1, 0]], ['glide-stick', 'right', [0, -.6, .8]], ['arm-key', 'right', [-.6, 0, -.8]],
    ['optical-link', 'right', [0, 1, 0]]] as const) {
    const centre = await xr.target(`grip/${name}`);
    for (const [far, expected] of [[.105, false], [.095, true]] as const) {
      // Away from the yoke and from each other, which are the other things to catch.
      const from = offset(centre, far * away[0], far * away[1], far * away[2]);
      await xr.grip(side, from);
      await xr.button(side, 'squeeze', true);
      const got = await at(side, 'held');
      if (expected) assert.equal(got, name, `${name} at ${far} m`); else assert.notEqual(got, name, `${name} at ${far} m`);
      await release(side);
    }
  }
  console.log('Grabs passed. Lid handle, glide stick, key and goggles miss at 10.5 cm and catch at 9.5 cm.');
});

const swap: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { game, xr, craft, crew, reach, at, rest, pull, release, tap } = seat, { wait } = game;
  const stick = await xr.target('grip/glide-stick');
  // The bomb stays armed whatever else is out, and with the lid open the guns still fire.
  await turnKey(seat, 'right', 1.2);
  await liftLid(seat, 'left');
  await wait('The lid did not open', () => !!craft().seeker);
  await xr.grip('left', await xr.target('grip/yoke-left'));
  await xr.button('left', 'squeeze', true);
  const rounds = crew().ammo.turret, seekers = crew().ammo.seeker;
  // The yoke is on a target's marker, so the Seeker locks, and X on the grip launches it.
  await wait('The Seeker did not lock', () => !!craft().seeker?.locked);
  // A screenshot can hold the page up for longer than the room waits for a pointed Seeker, which starts the lock again.
  await shot(page, 'seeker-locked');
  await xr.frames(20);
  await wait('The Seeker did not lock again', () => !!craft().seeker?.locked);
  await xr.press('left');
  await wait('X did not launch the Seeker', () => crew().ammo.seeker === seekers - 1);
  await xr.button('left', 'trigger', true);
  await wait('The guns did not fire over the open lid', () => crew().ammo.turret < rounds);
  await xr.button('left', 'trigger', false);
  assert.equal(crew().ammo.seeker, seekers - 1, 'the trigger launches no Seeker');
  // The hand that has the yoke keeps it, and the other launches a bomb.
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  await tap('right');
  await wait('The bomb did not leave over the open lid', () => crew().ammo.glide === 2);
  assert.equal(await at('left', 'held'), 'aim-grip');
  await release('left');
  await release('right');

  // The scope comes down, which shuts the lid. Its zoom keys are by the hand that steers it, and the far one is a stretch of
  // 70 cm for the other.
  const handle = await xr.target('grip/scope-handle');
  await pull('left', handle, [0, -.55, 0]);
  await release('left');
  await wait('The scope did not come down', () => !!craft().laser);
  await wait('The lid did not shut for the scope', () => !craft().seeker);
  await xr.frames(20);
  reach('grip/scope-left', await xr.target('grip/scope-left'), 'left');
  reach('grip/scope-right', await xr.target('grip/scope-right'), 'right');
  for (const key of ['zoom-out', 'zoom-in'] as const) {
    const point = await xr.target(`trigger/${key}`);
    reach(`trigger/${key}`, point, 'left');
    await xr.grip('left', point);
    assert.equal(await at('left', 'near'), key);
  }
  await xr.grip('left', rest.left);

  // Stick on left: the same reach, the other way round.
  await page.evaluate(() => {
    const box = [...document.querySelectorAll('label')].find((label) => label.textContent?.includes('Stick on left'))?.querySelector('input');
    (box ?? document.querySelector<HTMLElement>('[data-setting="mirror"]'))!.click();
  });
  await xr.frames(20);
  const other = await xr.target('grip/glide-stick');
  assert.ok(Math.abs(other.x + stick.x - 2 * xr.head.x) < .01, 'the console moves to the left');
  for (const name of ['grip/glide-stick', 'grip/arm-key', 'trigger/glide-fire', 'grip/optical-link']) reach(name, await xr.target(name), 'left');
  await wait('The first bomb did not land', () => !flying(seat) && crew().readyAt.glide <= game.latest!.tick);
  await look(seat, 1.15, -.32);
  await xr.grip('left', await xr.target('trigger/glide-fire'));
  await shot(page, 'mirrored');
  await tap('left');
  await wait('The mirrored FIRE button did not launch', () => crew().ammo.glide === 1);
  console.log('Fittings together and Stick on left passed.');
});

const bomb: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { game, xr, crew, craft, names, at, rest, release, tap } = seat, { count, wait } = game;
  // With the key at OFF nothing launches, and a small turn springs back.
  const launches = count('crew'), stick = await xr.target('grip/glide-stick'), fire = await xr.target('trigger/glide-fire');
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  await tap('right');
  await release('right');
  await xr.grip('right', fire);
  assert.equal(await at('right', 'near'), 'glide');
  await tap('right');
  assert.equal(count('crew'), launches, 'at OFF neither FIRE nor the trigger launches');
  await turnKey(seat, 'right', .35);
  await xr.grip('right', fire);
  await tap('right');
  assert.equal(count('crew'), launches, 'a small turn springs back to OFF');
  await turnKey(seat, 'right', 1.2);
  await raise(seat, 'right');

  // One hand has the yoke all along, and FIRE is one press.
  await xr.grip('left', await xr.target('grip/yoke-left'));
  await xr.button('left', 'squeeze', true);
  await xr.grip('right', fire);
  await shot(page, 'fire');
  await tap('right');
  await wait('FIRE did not launch', () => crew().ammo.glide === 2 && flying(seat));
  assert.equal(count('crew'), launches + 1, 'one press is one launch');
  assert.equal(crew().weapon, 'turret');
  assert.ok((await names()).includes('grip/glide-stick'), 'the gunner stays in the seat');

  // The stick flies the bomb by the picture on its screen, while the other hand aims and fires the guns.
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  assert.equal(await at('right', 'held'), 'glide-stick');
  assert.equal(await at('left', 'held'), 'aim-grip', 'both hands are full');
  const toScreen = { x: .94 * .05, z: -.34 * .05 };
  await xr.grip('right', offset(stick, toScreen.x, 0, toScreen.z));
  const dive = (await fresh(seat)).glide!;
  assert.ok(dive.pitch < -.3 && Math.abs(dive.yaw) < .15, `pushed toward the screen it dives, saw ${dive.yaw}, ${dive.pitch}`);
  await xr.grip('right', offset(stick, .34 * .05, 0, .94 * .05));
  const right = (await fresh(seat)).glide!;
  assert.ok(right.yaw > .3 && Math.abs(right.pitch) < .15, `to the right it turns right, saw ${right.yaw}, ${right.pitch}`);
  // Pulled back it levels off, which leaves time for the rest.
  await xr.grip('right', offset(stick, -toScreen.x, 0, -toScreen.z));
  assert.ok((await fresh(seat)).glide!.pitch > .3, 'pulled back it climbs');
  const rounds = crew().ammo.turret, yoke = await xr.target('grip/yoke-left'), aim = craft().aim.yaw;
  await xr.button('left', 'trigger', true);
  await xr.grip('left', offset(yoke, -.05, 0, 0));
  await wait('The guns did not fire while the bomb flew', () => crew().ammo.turret < rounds && flying(seat));
  await wait('The turret did not turn while the bomb flew', () => craft().aim.yaw < aim - .02);
  await xr.button('left', 'trigger', false);
  await shot(page, 'both-hands');
  await xr.button('right', 'squeeze', false);
  const straight = (await fresh(seat)).glide!;
  assert.ok(!straight.yaw && !straight.pitch, 'let go of, it flies straight');
  assert.ok(flying(seat), 'it is still flying');

  // The same button sets it off.
  await xr.grip('right', fire);
  await tap('right');
  await wait('DETONATE did not set the bomb off', () => !flying(seat));
  assert.equal(crew().ammo.glide, 2);
  await release('left');
  await xr.grip('right', rest.right);
  console.log('Glide bomb passed. The key arms, FIRE launches and detonates, and the stick steers while the other hand fires the guns.');
});

const link: Exercise = (page, url, room) => board(page, url, room, async (seat) => {
  const { game, xr, crew, names, at, rest, release, tap } = seat, { wait } = game;
  const inBomb = async () => (await names()).includes('grip/bomb-stick');
  const arrive = async (label: string, expected: boolean) => {
    for (let i = 0; i < 40 && await inBomb() !== expected; i++) await xr.frames();
    assert.equal(await inBomb(), expected, label);
  };
  /** Takes the goggles and brings them to the face. */
  const wear = async () => {
    await xr.grip('right', await xr.target('grip/optical-link'));
    await xr.button('right', 'squeeze', true);
    assert.equal(await at('right', 'held'), 'optical-link');
    await xr.grip('right', offset(xr.head, .06, -.02, -.12));
    await xr.frames(6);
    await xr.button('right', 'squeeze', false);
  };
  const home = await xr.target('grip/optical-link');
  await wear();
  await xr.frames(20);
  assert.equal(await inBomb(), false, 'with the key at OFF they are dark');
  await xr.frames(60);
  assert.ok(distance(await xr.target('grip/optical-link'), home) < .005, 'let go of, they go back to the cradle');
  await turnKey(seat, 'right', 1.2);
  await wear();
  await arrive('the goggles show the bomb on its rack', true);
  await raise(seat, 'right');
  assert.ok(!(await names()).includes('grip/yoke-left'), 'the seat is out of reach');

  // Its three controls, in reach of a seated gunner.
  const shoulder = offset(xr.head, .18, -.20, 0);
  for (const name of ['grip/bomb-stick', 'trigger/bomb-fire', 'grip/visor']) {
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
  await xr.grip('right', offset(stick, 0, 0, -.06));
  const dive = (await fresh(seat)).glide!;
  assert.ok(dive.pitch < -.3 && Math.abs(dive.yaw) < .05, `forward dives, saw ${dive.yaw}, ${dive.pitch}`);
  await xr.grip('right', offset(stick, -.05, 0, 0));
  assert.ok((await fresh(seat)).glide!.yaw < -.3, 'left turns left');
  await xr.grip('right', offset(stick, 0, 0, .05));
  assert.ok((await fresh(seat)).glide!.pitch > .3, 'back climbs');
  await xr.frames(40);
  await shot(page, 'bomb');
  await release('right');

  // A pull on the handle over the window brings the gunner back while the bomb flies on.
  const visor = await xr.target('grip/visor');
  await xr.grip('left', visor);
  await xr.button('left', 'squeeze', true);
  await xr.grip('left', offset(visor, 0, 0, .04));
  assert.equal(await inBomb(), true, 'a touch leaves them on');
  await xr.grip('left', offset(visor, 0, -.02, .10));
  await arrive('a pull takes them off', false);
  assert.ok(flying(seat), 'the bomb flies on');
  await xr.frames(30);
  assert.equal(await inBomb(), false, 'they do not go straight back on');
  await release('left');
  await xr.frames(60);
  assert.ok(distance(await xr.target('grip/optical-link'), home) < .005, 'and they fly home');

  // Back in for the next one, and the picture ends with the bomb.
  await xr.grip('right', await xr.target('trigger/glide-fire'));
  if (flying(seat)) await tap('right');
  await wait('The first bomb is still flying', () => !flying(seat) && crew().readyAt.glide <= game.latest!.tick);
  await wear();
  await arrive('they go on again', true);
  const button = await xr.target('trigger/bomb-fire');
  await xr.grip('right', button);
  await tap('right');
  await wait('The next bomb did not leave', () => crew().ammo.glide === 1 && flying(seat));
  await xr.frames(20);
  assert.equal(await inBomb(), true, 'the picture goes on from the rack to the flight');
  await tap('right');
  await wait('DETONATE did not set the bomb off', () => !flying(seat));
  assert.equal(crew().ammo.glide, 1);
  await arrive('the gunner is in the seat again once it has gone', false);
  console.log('Optical link passed. The goggles go on, launch, steer and come off by the handle, and end with the bomb.');
});

await run(hands, swap, bomb, link);
