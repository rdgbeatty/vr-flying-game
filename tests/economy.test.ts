import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mission, type Activity } from '../src/shared/missions/catalog.ts';
import { arcadeAircraft, arcadeMissions } from '../src/shared/missions/plan.ts';
import { items, type Item, type ItemKind } from '../src/shared/progression.ts';

// The owner's price curve ([ADR 64](../docs/adr/64-progression-and-economy.md)), checked against what the missions pay.
// A brief that adds an item or changes pay must keep this passing.

/** What a crew earns from one pass at a mission: the first clear, its objectives and two thirds of the kills. No challenges. */
function typicalPay(id: Activity) {
  const { rewards, targets } = mission(id);
  let credits = 0;
  for (const bucket of rewards) {
    if (bucket.kind === 'clear') credits += bucket.credits;
    else if (bucket.kind === 'objective') credits += total(Object.values(bucket.amounts));
    else if (bucket.kind === 'kills') {
      credits += ('perTarget' in bucket ? total(Object.values(bucket.perTarget)) : bucket.credits * (bucket.max ?? targets.length)) * 2 / 3;
    }
  }
  return credits;
}

/** Everything a mission can ever pay, challenges included. */
const fullPay = (id: Activity) => total(mission(id).rewards.map((bucket) => bucket.kind === 'objective' ? total(Object.values(bucket.amounts)) :
  bucket.kind !== 'kills' ? bucket.credits : 'perTarget' in bucket ? total(Object.values(bucket.perTarget)) :
  bucket.credits * (bucket.max ?? mission(id).targets.length)));
const standard = arcadeMissions.filter((id) => !mission(id).veteran);

const total = (amounts: readonly number[]) => amounts.reduce((sum, amount) => sum + amount, 0);
/** Credits earned after the first `count` Standard missions, in tree order. */
const earned = (count: number) => total(standard.slice(0, count).map(typicalPay));
const costs = (...kinds: ItemKind[]) => (Object.keys(items) as Item[]).filter((id) => kinds.includes(items[id].kind)).map((id) => items[id].cost);

const upgrades = costs('upgrade').sort((a, b) => a - b);

test('the price curve fits what the Standard missions pay', (t) => {
  const early = earned(2), late = earned(Math.ceil(standard.length * 0.75)), clear = earned(standard.length);
  const aircraft = total(costs('aircraft'));
  const everything = aircraft + total(costs('weapon', 'tool')) + total(upgrades.slice(0, 3));
  t.diagnostic(`earns ${early.toFixed(0)}, ${late.toFixed(0)} and ${clear.toFixed(0)}; aircraft ${aircraft}, all with three upgrades ${everything}`);
  assert.ok(Math.min(...costs('aircraft', 'weapon', 'tool', 'upgrade')) <= early, 'two missions buy the cheapest item');
  assert.ok(aircraft <= late, 'three quarters of the way through, a player can own every aircraft');
  assert.ok(everything <= clear, 'the Standard clear covers all aircraft and weapons and three upgrades');
});

test('85 to 90% of all the credits in the game buys everything in the shop', (t) => {
  const pay = total(arcadeMissions.map(fullPay)), cost = total(costs('aircraft', 'weapon', 'tool', 'upgrade'));
  t.diagnostic(`everything costs ${cost} of ${pay} credits, ${(cost / pay * 100).toFixed(1)}%`);
  assert.ok(cost / pay >= 0.85 && cost / pay <= 0.9);
  assert.ok(total(standard.map(fullPay)) < cost, 'Standard alone cannot buy it all, so Veteran has something to pay for');
});

test('the Bulwark is the cheapest two-seater, and every aircraft but the Trainer is for sale', () => {
  assert.equal(items.bulwark.cost, Math.min(...costs('aircraft')));
  assert.deepEqual(Object.values(arcadeAircraft).filter((item) => item !== null).sort(),
    (Object.keys(items) as Item[]).filter((id) => items[id].kind === 'aircraft').sort());
  assert.equal(arcadeAircraft.trainer, null);
});
