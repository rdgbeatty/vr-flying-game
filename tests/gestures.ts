// A seated player, from a fingertip launch in the full menu to both pilot controls. The dispatch desk has its own suite.
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { reachFrom, run, shot, trace } from './gesture-run.ts';
import { expoCurve } from '../src/shared/flight.ts';
import { distance, enterVR, offset } from './xr.ts';

/** The stick expo the player has saved, from 0 to 0.7. Run once with EXPO=0.5 after a change to the stick. */
const expo = Number(process.env.EXPO ?? 0);

async function exercise(page: Page, url: string) {
  const game = trace(page), { count, errors, wait } = game;
  await page.addInitScript(value => localStorage.setItem('flight-expo', value), String(expo));
  await page.goto(url);
  const tile = (id: string) => page.locator(`[data-tile="${id}"]`);
  await page.getByRole('button', { name: 'Start practice game', exact: true }).click();
  for (const id of ['mission', 'place-islands', 'range', 'aircraft', 'bulwark']) await tile(id).click();
  await wait('Expected the server to confirm the Bulwark and Free play range',
    () => game.latest?.plan.mission === 'range' && game.latest.plan.aircraft[0] === 'bulwark');
  const xr = await enterVR(page);
  const reach = reachFrom(xr.head);
  await xr.mode('hand');
  const launch = await xr.target('touch/launch');
  reach('touch/launch', launch, 'left');
  // Exercise a real pinch and carry in free space. Select events alone must never press the tile.
  const pinch = await xr.hand('left', [
    { position: offset(launch, 0, 0, .18), anchor: 'grasp', pinch: { value: 1, at: 'arrival' } },
    { position: offset(launch, 0, .08, .18), duration: .25 },
    { pinch: 0, duration: .2 },
  ]);
  assert.ok(pinch.events.some(e => e.type === 'selectstart') && pinch.events.some(e => e.type === 'selectend'),
    JSON.stringify(pinch.events));
  assert.equal(count('launch'), 0, 'pinching in front of the tile should not press it');
  const finger = async (gap: number) => {
    await xr.hand('left', [{ target: 'touch/launch', anchor: 'index-tip', poseId: 'point', offset: { normal: gap } }]);
    const actual = distance(await xr.pose('left', 'index-tip'), launch);
    assert.ok(Math.abs(actual - gap) < .001, `Expected fingertip ${gap} m from Launch, measured ${actual} m`);
  };
  await finger(.06);
  await finger(.010);
  assert.equal(count('launch'), 0, 'hovering must not launch');
  await shot(page, 'hover');
  await finger(.002);
  await wait('Touch should launch', () => game.latest?.phase === 'flying');
  assert.equal(count('launch'), 1);
  console.log('Hand tracking passed. Full menu, pinch in free space, 10 mm hover, 2 mm press and one launch.');

  await xr.mode('controller');
  await wait('No pilot commands', () => !!game.last('flight'));
  const generation = game.latest!.aircraft[0].generation;
  const fresh = async () => {
    const before = game.last('flight');
    await wait('No fresh pilot commands', () => game.last('flight') !== before);
    assert.equal(game.last('flight')!.generation, generation, 'aircraft reset during the cockpit gestures');
    return game.last('flight')!.command;
  };
  const stick = await xr.target('grip/stick');
  reach('grip/stick', stick, 'right');
  const assist = await xr.target('trigger/assist');
  reach('trigger/assist', assist, 'left');
  for (const [height, expected] of [[.09, 0], [.08, 1]] as const) {
    await xr.grip('left', offset(assist, 0, height, 0));
    await xr.button('left', 'trigger', true);
    await xr.button('left', 'trigger', false);
    assert.equal(count('assist'), expected, `ASSIST at ${height} m`);
  }
  for (const gap of [.18, .16]) {
    const start = offset(stick, 0, 0, gap);
    await xr.grip('right', start);
    await xr.button('right', 'squeeze', true);
    // Move inside the radius after the miss. On a hit pull up, since a dive
    // from the low range approach can reset the plane during the throttle test.
    await xr.grip('right', offset(start, .09, 0, gap === .18 ? -.07 : .07));
    const { roll, pitch } = await fresh();
    if (gap === .18) assert.ok(!roll && !pitch, 'squeezing outside and moving inside must not take the stick');
    else {
      const right = expoCurve(.09 / .13, expo), back = expoCurve(.07 / .13, expo);
      assert.ok(Math.abs(roll - right) < .02 && Math.abs(pitch - back) < .02,
        `Expected ${right} right and ${back} back, saw ${roll}, ${pitch}`);
      assert.ok((await xr.target('grip/stick')).x > stick.x + .02, 'the rendered stick should tilt right');
      await shot(page, 'deflection');
      // Two millimetres count too.
      await xr.grip('right', offset(start, .002, 0, .002));
      const small = await fresh();
      assert.ok(Math.abs(small.roll - expoCurve(.002 / .13, expo)) < .004 && Math.abs(small.pitch - expoCurve(.002 / .13, expo)) < .004 &&
        small.roll > 0 && small.pitch > 0, `a tiny movement should reach the aircraft, saw ${small.roll}, ${small.pitch}`);
    }
    await xr.button('right', 'squeeze', false);
    const neutral = await fresh();
    assert.ok(!neutral.roll && !neutral.pitch, 'the released stick should centre');
  }
  const throttle = await xr.target('grip/throttle');
  reach('grip/throttle', throttle, 'left');
  const before = (await fresh()).throttle;
  const direction = before > .5 ? 1 : -1;
  await xr.grip('left', throttle);
  await xr.button('left', 'squeeze', true);
  await xr.grip('left', offset(throttle, 0, 0, direction * .08));
  const power = (await fresh()).throttle;
  assert.ok((before - power) * direction > .25, `Throttle moved from ${before} to ${power}`);
  const moved = await xr.target('grip/throttle');
  assert.ok((moved.z - throttle.z) * direction > .04, 'the throttle handle should move with the left hand');
  await xr.button('left', 'squeeze', false);
  await xr.grip('left', throttle);
  assert.equal((await fresh()).throttle, power, 'the released throttle should stay put');
  assert.ok(distance(moved, await xr.target('grip/throttle')) < .002, 'the released handle should stay put');
  console.log(`Cockpit passed. ASSIST at 9/8 cm, stick at 18/16 cm, move, ${expo * 100}% expo, spring return and throttle retention.`);
  assert.deepEqual(errors, []);
}

await run(exercise);
