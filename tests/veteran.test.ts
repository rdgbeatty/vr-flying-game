import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StrikeRange } from '../src/server/strike.ts';
import type { AATarget } from '../src/server/mission-runtime/anti-air.ts';
import { unitMotion } from '../src/server/mission-runtime/behaviors.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { SIM_HZ, spawnFlight } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { arcadeMissions } from '../src/shared/missions/plan.ts';
import { aaTuning, flakGun, flakGuns } from '../src/shared/missions/theater/damage.ts';
import { practiceTheater } from '../src/shared/missions/theater/practice.ts';
import type { Unit } from '../src/shared/missions/theater/types.ts';
import type { StrikeSnapshot } from '../src/shared/strike.ts';
import { Terrain } from '../src/shared/terrain/index.ts';
import { extendedReach, gunRange, standardReach, weapons } from '../src/shared/weapons.ts';
import { aaRange, MapModel } from '../src/client/map-model.ts';
import { theaterTargets } from '../src/client/theater-targets.ts';
import { flyingRoom } from './rooms.ts';

// The Veteran enemies and missions (10.9.7 and 10.9.8, [ADR 64](../docs/adr/64-progression-and-economy.md)).

const veterans = arcadeMissions.filter((id) => mission(id).veteran);
const proving = practiceTheater.units.flatMap((unit, index) => unit.group === 'proving' ? [index] : []);
const unitIndex = (pick: (unit: Unit) => boolean) => proving.find((index) => pick(practiceTheater.units[index]))!;
const heavy = unitIndex(({ model }) => model === 'heavy-flak');
const mobile = unitIndex(({ model }) => model === 'mobile-flak');
const hidden = unitIndex((unit) => Boolean(unit.hidden));
const truck = unitIndex(({ model }) => model === 'armored-truck');
const bunker = unitIndex(({ model }) => model === 'hardened-bunker');

/** The practice range on flat ground with only the proving ground's `guns` live, and one hovering aircraft. */
function range(...guns: number[]) {
  const strike = new StrikeRange('runtime-practice', 0, undefined, new Terrain({ extent: 2048, seaLevel: 0, elevation: () => 1 }));
  const config = aircraftDefinitions.helicopter;
  const spawn = { id: 'blue', archetype: 'helicopter' as const, position: [0, 0, 0] as Vec3, heading: 0 };
  const craft: AATarget = { spawn, config, state: spawnFlight(spawn, config), health: 1e6 };
  craft.state.velocity = [0, 0, 0];
  let tick = 0;
  const step = (position: Vec3) => {
    craft.state.position = [...position];
    strike.step(++tick, true, craft.state, 'blue', undefined, [craft]);
  };
  step(practiceTheater.zones.proving.center);
  const targets = strike['targets'];
  targets.forEach((target, index) => { if (!guns.includes(index)) target.health = 0; });
  strike['antiAir']!.shells.length = 0;
  craft.health = 1e6;
  const fired = () => strike.snapshot(null).events.filter(({ kind, tick: at }) => kind === 'aa-fire' && at === tick).length > 0;
  return { strike, craft, targets, step, fired, get tick() { return tick; } };
}

test('heavy flak reaches past the turret and a standard laser missile, but not past the range upgrades', () => {
  const reach = flakGuns.heavy.range;
  assert.ok(reach > gunRange.observer && reach > standardReach.laser && reach < extendedReach.laser);
  assert.equal(aaRange(practiceTheater.units[heavy]), 1100, 'the map draws its own ring');
  for (const [index, distance, fires] of [[heavy, 1050, true], [heavy, 1150, false], [mobile, 650, true], [mobile, 750, false]] as const) {
    const run = range(index);
    const [x, , z] = run.targets[index].position;
    let shot = false;
    for (let i = 0; i < 4 * SIM_HZ; i++) { run.step([x + distance, 60, z]); shot ||= run.fired(); }
    assert.equal(shot, fires, `${practiceTheater.units[index].model} at ${distance} m`);
  }
  // A shell takes the gun's own share of the mission's damage, after a real flight.
  const run = range(heavy);
  const [x, , z] = run.targets[heavy].position;
  for (let i = 0; i < 4 * SIM_HZ && run.craft.health === 1e6; i++) run.step([x + 900, 60, z]);
  assert.equal(1e6 - run.craft.health, aaTuning.standard.damage * flakGuns.heavy.damage);
});

test('mobile AA drives between its stops, and fires only once it has parked', () => {
  const run = range(mobile);
  const target = run.targets[mobile];
  const [x, , z] = target.position;
  const stops = new Set<number>();
  let driving = 0, shots = 0, last = z;
  for (let i = 0; i < 70 * SIM_HZ; i++) {
    run.step([x + 300, 80, z - 100]);
    const moved = target.position[2] !== last;
    if (moved) driving++;
    else stops.add(Math.round(target.position[2]));
    if (run.fired()) { shots++; assert.equal(moved, false, 'no shot on the move'); }
    last = target.position[2];
  }
  assert.ok(driving > 10 * SIM_HZ && shots > 5);
  assert.deepEqual([...stops].sort((a, b) => b - a), [-60, -160, -260], 'it stops at the start, middle and end of its road');
});

test('a hidden gun stays off the map and its ring stays off too until it fires', () => {
  const run = range(hidden);
  const [x, , z] = run.targets[hidden].position;
  const model = new MapModel();
  const base = flyingRoom('0123456789', 'rotary', 'runtime-practice').snapshot();
  const map = () => {
    const strike = { ...run.strike.snapshot(null) } as StrikeSnapshot;
    strike.targets = theaterTargets(strike, practiceTheater, () => 1);
    const contents = model.update({ ...base, strike });
    return { unit: contents.units.some((unit) => unit.x === x && unit.z === z), ring: contents.rings.some((ring) => ring.x === x && ring.z === z) };
  };
  run.step([x + 1200, 60, z]);
  assert.deepEqual(map(), { unit: false, ring: false });
  for (let i = 0; i < SIM_HZ && !run.fired(); i++) run.step([x + 400, 60, z]);
  assert.ok(run.fired());
  assert.deepEqual(map(), { unit: true, ring: true });
  run.strike.restart();
  run.step([0, 60, 400]);
  assert.equal(run.strike.snapshot(null).theater!.revealed, undefined, 'a retry hides it again');
});

test('a hardened bunker takes two of any bomb or missile, and an armored truck takes one laser missile', () => {
  const run = range(truck, bunker);
  const hit = (index: number, damage: number) => {
    run.strike['damage'](run.targets[index], damage, 'blue', run.tick);
    return run.targets[index].health;
  };
  for (const id of ['glide-bomb', 'laser-missile', 'arcade-bomb'] as const) {
    run.targets[bunker].health = practiceTheater.units[bunker].health;
    assert.equal(hit(bunker, weapons[id].damage), 60, id);
    assert.equal(hit(bunker, weapons[id].damage), 0, id);
  }
  assert.equal(hit(truck, weapons['nose-turret'].damage / 2) > 0, true);
  run.targets[truck].health = practiceTheater.units[truck].health;
  assert.equal(hit(truck, weapons['laser-missile'].damage), 0);
});

test('every Veteran mission follows its Standard one with heavier fire, three lives, heavy flak and a mobile or hidden gun', () => {
  assert.equal(veterans.length, 9);
  assert.equal(aaTuning.veteran.lossLimit, 3);
  for (const id of veterans) {
    const { after, veteran, aa, theater, intensity } = mission(id);
    assert.deepEqual([after, aa, intensity], [veteran, 'veteran', 'aa'], id);
    const guns = theater!.units.filter((unit) => flakGun(unit));
    assert.ok(guns.some((unit) => unit.model === 'heavy-flak'), `${id} has heavy flak`);
    assert.ok(guns.some((unit) => unit.hidden || unit.behavior.kind === 'mobile'), `${id} has mobile or hidden AA`);
    assert.notDeepEqual(theater!.units, mission(veteran!).theater!.units, `${id} changes the layout`);
  }
});

test('Veteran guns stand in the open and cannot reach a friendly field, pad or starting point', () => {
  const { terrain, servicePoints } = maps['hollow-coast'];
  const safe: [string, Vec3][] = servicePoints.flatMap((point): [string, Vec3][] => {
    if (!point.friendly) return [];
    if (point.kind === 'helipad') return [[point.label, [point.x, terrain.heightAt(point.x, point.z) + 16, point.z]]];
    const { x, z, surface, length } = point.runway;
    return [[point.label, [x, surface + 2, z]], [`${point.label} approach`, [x, surface + 60, z + length / 2 + 600]]];
  });
  for (const id of veterans) {
    const { theater, spawn } = mission(id);
    const starts: [string, Vec3][] = [['spawn', spawn.position], ['helicopter spawn', spawn.rotaryPosition ?? spawn.position], ...safe];
    for (const unit of theater!.units) {
      const move = unitMotion(unit.behavior, unit, theater!, (x, z) => terrain.heightAt(x, z));
      const gun = flakGun(unit), { behavior } = unit;
      if (behavior.kind !== 'hold' && !gun) continue;
      const places: Vec3[] = [];
      // A mobile gun's parked places: wherever half a second passes without it moving.
      for (let age = 0; age < (behavior.kind === 'mobile' ? 300 * SIM_HZ : 1); age += SIM_HZ / 2) {
        const at: Vec3 = [...unit.position], next: Vec3 = [...unit.position];
        move(age, at);
        move(age + SIM_HZ / 2, next);
        if (behavior.kind !== 'mobile' || at.join() === next.join() && !places.some((place) => place.join() === at.join())) places.push(at);
      }
      if (behavior.kind === 'mobile') assert.equal(places.length, behavior.stops.length, `${id} ${unit.id} parks at each stop`);
      for (const [x, y, z] of places) {
        assert.ok(y > 1, `${id} ${unit.id} is on land`);
        assert.ok(!terrain.segmentBlocked([x, y + 4.4, z], [x, y + 400, z]), `${id} ${unit.id} has open sky above it`);
        if (gun) for (const [name, [a, b, c]] of starts) {
          assert.ok(Math.hypot(a - x, b - y - 4.4, c - z) > gun.range || terrain.segmentBlocked([x, y + 4.4, z], [a, b, c]),
            `${id} ${unit.id} can hit ${name}`);
        }
      }
    }
  }
});

test('the Veteran interdiction and supply run finish by their own rules', () => {
  const strike = new StrikeRange('veteran-interdiction');
  strike.step(1);
  for (const column of ['column', 'reserve']) {
    for (const target of strike['targets']) if (/-[123]$/.test(target.definition.id) && target.definition.id.startsWith(column)) target.health = 0;
    strike.step(2);
    strike.step(3);
  }
  assert.equal(strike.snapshot(null).complete, true, 'the lead three of each column');

  const supply = new StrikeRange('veteran-supply-run');
  supply.step(1);
  assert.equal(supply.snapshot(null).theater!.stage, 'ridge', 'the stops come in another order');
});
