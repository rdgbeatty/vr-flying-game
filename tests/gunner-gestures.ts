// The Bulwark's gunner alone in the nose (ADR 85), in three games at once: what each hand can reach and catches, one
// fitting putting another away, and the glide bomb from its lever to the target.
import assert from 'node:assert/strict';
import { run, shot, type Exercise } from './gesture-run.ts';
import { board, type Side } from './gunner-seat.ts';
import { distance, offset, type Point } from './xr.ts';

/** A full throw of the ARM lever on the right, toward the gunner. */
const throwLever: [number, number, number] = [-.075, -.035, .11];

const hands: Exercise = (page, url, room) => board(page, url, room, async ({ xr, reach, at, rest, release }) => {
  // Every control the nose offers, against a seated reach.
  // The scope's handle is only reported. It is 65.2 cm from the left shoulder, and a hand takes it from 10 cm nearer.
  reach('grip/scope-handle', await xr.target('grip/scope-handle'));
  const intended: Record<string, Side> = { 'grip/yoke-left': 'left', 'grip/yoke-right': 'right', 'grip/lid-handle': 'left',
    'grip/glide-stick': 'right', 'grip/arm-lever': 'right', 'trigger/ride-view': 'left' };
  const seen = await xr.list();
  for (const name of Object.keys(intended)) reach(name, seen.find((entry) => entry.name === name)?.position ?? await xr.target(name), intended[name]);

  // Which control a hand catches as it comes in from each side.
  const ways = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
  const wayNames = ['right', 'left', 'above', 'below', 'behind', 'in front'];
  for (const [name, sides] of [['lid-handle', ['left', 'right']], ['glide-stick', ['right']], ['arm-lever', ['right']]] as const) {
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
      if (name === 'lid-handle') assert.deepEqual(caught, [], 'the lid handle is never mistaken for the yoke');
      await xr.grip(side, rest[side]);
    }
  }
  for (const [name, side] of [['lid-handle', 'left'], ['glide-stick', 'right'], ['arm-lever', 'right']] as const) {
    const centre = await xr.target(`grip/${name}`);
    for (const [far, expected] of [[.105, false], [.095, true]] as const) {
      // Away from the yoke and from each other, which are the other things to catch.
      const from = name === 'arm-lever' ? offset(centre, far * .8, 0, far * .6) : offset(centre, 0, far, 0);
      await xr.grip(side, from);
      await xr.button(side, 'squeeze', true);
      const got = await at(side, 'held');
      if (expected) assert.equal(got, name, `${name} at ${far} m`); else assert.notEqual(got, name, `${name} at ${far} m`);
      await release(side);
    }
  }
  console.log('Grabs passed. Lid handle, glide stick and ARM lever miss at 10.5 cm and catch at 9.5 cm.');

});

const swap: Exercise = (page, url, room) => board(page, url, room, async ({ game, xr, craft, crew, reach, at, rest, pull, release }) => {
  const { wait } = game;
  // One fitting out at a time: lifting the lid makes an armed bomb safe.
  const stick = await xr.target('grip/glide-stick'), lever = await xr.target('grip/arm-lever');
  await pull('right', lever, throwLever);
  await release('right');
  await wait('The room did not select the bomb', () => crew().weapon === 'glide');
  const lid = await xr.target('grip/lid-handle');
  await xr.grip('left', lid);
  await xr.button('left', 'squeeze', true);
  for (let i = 1; i <= 8; i++) {
    const angle = .089 + 2.03 * i / 8;
    await xr.grip('left', offset(lid, 0, .1385 * (Math.sin(angle) - Math.sin(.089)), .1385 * (Math.cos(angle) - Math.cos(.089))));
  }
  await release('left');
  await wait('The lid did not open', () => !!craft().seeker);
  await wait('The bomb was not made safe', () => crew().weapon !== 'glide');
  await xr.frames(20);
  assert.ok(distance(await xr.target('grip/arm-lever'), lever) < .005, 'the lever went back to SAFE');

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
  reach('grip/glide-stick', other, 'left');
  reach('grip/arm-lever', await xr.target('grip/arm-lever'), 'left');
  reach('trigger/ride-view', await xr.target('trigger/ride-view'), 'right');
  await pull('left', await xr.target('grip/arm-lever'), [.075, -.035, .11]);
  await release('left');
  await wait('The mirrored lever did not arm the bomb', () => crew().weapon === 'glide');
  await wait('The scope did not go up', () => !craft().laser);
  await shot(page, 'mirrored');
  console.log('Swap and Stick on left passed.');
});

const bomb: Exercise = (page, url, room) => board(page, url, room, async ({ game, xr, crew, names, at, rest, pull, release, tap }) => {
  const { count, wait } = game;
  // Heavy to arm: a nudge falls back, and a full throw locks.
  assert.equal(crew().weapon, 'turret');
  const launches = count('crew'), stick = await xr.target('grip/glide-stick'), lever = await xr.target('grip/arm-lever');
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  await tap('right');
  assert.equal(count('crew'), launches, 'at SAFE the stick\'s trigger launches nothing');
  await release('right');
  await pull('right', lever, [-.02, 0, .03]);
  await release('right');
  await xr.frames(20);
  assert.ok(distance(await xr.target('grip/arm-lever'), lever) < .005, 'a nudged lever falls back to SAFE');
  assert.equal(crew().weapon, 'turret');
  await shot(page, 'safe');
  await pull('right', lever, throwLever);
  assert.ok(distance(await xr.target('grip/arm-lever'), await xr.pose('right', 'grip')) < .06, 'the lever stays with the hand');
  await release('right');
  await wait('The room did not select the bomb', () => crew().weapon === 'glide');
  const thrown = distance(await xr.target('grip/arm-lever'), lever);
  assert.ok(thrown > .10, `the lever stays at ARM, ${thrown} m away`);

  // The guns are quiet while it is armed, and one hand can still aim.
  const rounds = crew().ammo.turret;
  await xr.grip('left', await xr.target('grip/yoke-left'));
  await xr.button('left', 'squeeze', true);
  assert.equal(await at('left', 'held'), 'aim-grip');
  await xr.button('left', 'trigger', true);
  await xr.frames(20);
  await xr.button('left', 'trigger', false);
  assert.equal(crew().ammo.turret, rounds, 'armed, the yoke fires no guns');
  assert.equal(count('crew'), launches);

  // Light to fire: the stick's trigger, with the lock the yoke holds.
  await wait('No lock on the target', () => !!crew().designation);
  await xr.grip('right', stick);
  await xr.button('right', 'squeeze', true);
  assert.equal(await at('right', 'held'), 'glide-stick');
  await shot(page, 'locked');
  const ride = await xr.target('trigger/ride-view');
  await tap('right');
  await wait('The bomb did not leave', () => crew().ammo.glide === 2 && !!game.latest!.strike?.glides?.length);
  assert.equal(count('crew'), launches + 1, 'one pull is one launch');

  // Riding: the cabin is gone, the hand still has the stick, and it steers by moving.
  const riding = async () => !(await names()).includes('grip/glide-stick');
  const inSeat = async (label: string, expected: boolean) => {
    for (let i = 0; i < 40 && await riding() === expected; i++) await xr.frames();
    assert.equal(await riding(), !expected, label);
  };
  const steered = async () => {
    const before = game.last('aim');
    await wait('No fresh aim', () => game.last('aim') !== before);
    return game.last('aim')!.command;
  };
  await inSeat('a hand on the stick rides the bomb', false);
  await xr.grip('right', offset(stick, .05, 0, 0));
  assert.ok((await steered()).yaw > .3, 'right');
  await xr.grip('right', offset(stick, 0, 0, .05));
  const climb = await steered();
  assert.ok(climb.pitch > .3 && Math.abs(climb.yaw) < .05, `back climbs, saw ${climb.yaw}, ${climb.pitch}`);
  await shot(page, 'riding');
  await xr.grip('right', offset(stick, 0, .02, .02));
  await xr.button('right', 'squeeze', false);
  await inSeat('letting go returns to the seat', true);
  const straight = await steered();
  assert.ok(!straight.yaw && !straight.pitch, 'and the bomb flies straight');
  assert.ok(game.latest!.strike?.glides?.length, 'it is still flying');
  await shot(page, 'let-go');
  await xr.button('right', 'squeeze', true);
  await inSeat('taking the stick again returns to the bomb', false);

  // The free hand flips to SCREEN while the other flies.
  await xr.button('left', 'squeeze', false);
  await xr.grip('left', ride);
  await tap('left');
  await inSeat('SCREEN keeps the gunner in the seat', true);
  assert.equal(await at('right', 'held'), 'glide-stick', 'the stick is still in hand');
  await xr.frames(20);
  await shot(page, 'screen');
  await wait('The bomb did not land', () => !game.latest!.strike?.glides?.length);
  assert.equal(crew().weapon, 'glide', 'the lever is still at ARM');
  await release('right');
  await release('left');
  console.log('Glide bomb passed. A 3.6 cm nudge falls back, a full throw arms, one pull launches, and the stick steers, lets go and retakes.');
});

await run(hands, swap, bomb);
