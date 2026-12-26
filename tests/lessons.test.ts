import assert from 'node:assert/strict';
import { test } from 'node:test';
import { controlNames } from '../src/client/map-model.ts';
import { Room } from '../src/server/room.ts';
import type { Award } from '../src/server/profiles.ts';
import { STEP } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { mission, spawnPoints, type Activity } from '../src/shared/missions/catalog.ts';
import { arcadeMissions, fromMission } from '../src/shared/missions/plan.ts';
import { aaTuning } from '../src/shared/missions/theater/damage.ts';
import type { Item, Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { airstrip } from '../src/shared/runway.ts';
import { bombRadius } from '../src/shared/weapons.ts';
import { flyingRoom } from './rooms.ts';

// The Islands' training ([ADR 90](../docs/adr/90-islands-training.md)).

const lessons = arcadeMissions.filter((id) => mission(id).lesson);
const island = maps.island.terrain;
const flat = ([x, , z]: Vec3, [u, , w]: Vec3) => Math.hypot(x - u, z - w);

test('every lesson is a short, clear flight over open ground', () => {
  assert.equal(lessons.length, 6);
  for (const id of lessons) {
    const { theater, targets } = mission(id);
    const [spawn] = spawnPoints(id, ['trainer']);
    for (const { id: unit, position: [x, , z], kind, health } of targets) {
      const y = island.heightAt(x, z);
      assert.ok(y >= 0, `${id} ${unit} is on land`);
      for (const [dx, dz] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) {
        assert.equal(island.obstacleAt([x + dx, island.heightAt(x + dx, z + dz) + 1, z + dz]), undefined, `${id} ${unit}`);
      }
      assert.ok(Math.abs(x - airstrip.x) > airstrip.width / 2 + 8 || Math.abs(z - airstrip.z) > airstrip.length / 2 + 8, `${id} ${unit} is off the runway`);
      assert.ok(flat([x, 0, z], spawn) < 1400, `${id} ${unit} is close`);
      if (kind === 'vehicle') assert.equal(health, 12, 'one round from any gun stops a plain truck');
    }
    for (const [index, a] of targets.entries()) for (const b of targets.slice(index + 1)) {
      assert.ok(flat(a.position, b.position) >= 8, `${id} ${a.id} and ${b.id} stand apart`);
    }
    assert.ok(theater!.stages, id);
  }
});

test('a bomb 15 m off the middle still takes a whole tight group', () => {
  for (const id of ['first-bombs', 'bomb-or-rearm'] as const) {
    const { theater, targets } = mission(id);
    for (const [group, { site }] of Object.entries(theater!.groups)) {
      const middle = theater!.sites[site!].position;
      for (const unit of targets.filter((target) => 'group' in target && target.group === group)) {
        assert.ok(flat(unit.position, middle) + 15 <= bombRadius, `${id} ${unit.id}`);
      }
    }
  }
  const groups = (id: Activity) => Object.keys(mission(id).theater!.groups).length;
  assert.equal(groups('first-bombs'), 3, 'one bomb of the Trainer\'s four is spare');
  assert.equal(groups('bomb-or-rearm'), 7, 'more groups than bombs');
});

test('every tip fits the strip, whichever controls the pilot uses', () => {
  for (const id of lessons) {
    for (const [stage, { tip, text }] of Object.entries(mission(id).theater!.stages)) {
      assert.ok(tip && text, `${id} ${stage}`);
      for (const names of [controlNames(false, false), controlNames(true, false), controlNames(true, true)]) {
        const shown = tip.replace(/\{(\w+)\}/g, (_, name: keyof typeof names) => names[name]);
        assert.ok(!/[{}]|undefined/.test(shown) && shown.length <= 32, `${id} ${stage}: ${shown}`);
      }
    }
  }
});

const steps = (room: Room, count: number) => { for (let i = 0; i < count; i++) room.step(room.tick * STEP * 1000); };
/** Destroys the live targets that match, as if a player had shot them. */
function destroy(room: Room, wanted: (id: string) => boolean) {
  const strike = room['strike']!;
  for (const target of strike['targets']) if (wanted(target.definition.id)) strike['damage'](target, 1e4, 'blue', room.tick);
}

test('each lesson completes when its trucks are gone, and pays for them', () => {
  for (const id of lessons) {
    const awards: Award[] = [];
    const room = flyingRoom('ARCADE', 'separate', id, (_run, award) => awards.push(award));
    room.join('pilot');
    room.setProfile('pilot', 'p', { balance: 0, owned: ['bombs'], cleared: Object.fromEntries(lessons.map((entry) => [entry, 60])) });
    room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
    steps(room, 3);
    const trucks = mission(id).targets.map((target) => target.id).filter((target) => !target.startsWith('flak'));
    destroy(room, (target) => target !== trucks[0] && trucks.includes(target));
    steps(room, 3);
    assert.equal(room.snapshot().strike!.complete, false, id);
    destroy(room, (target) => target === trucks[0]);
    steps(room, 3);
    assert.equal(room.snapshot().strike!.complete, true, `${id} does not wait for the flak gun`);
    assert.ok(awards.some(({ kind, cleared }) => kind === 'clear' && cleared?.mission === id));
  }
});

test('the bomb lessons say when the bombs are gone and lead back to the runway', () => {
  const room = flyingRoom('ABCDE12345', 'separate', 'bomb-or-rearm');
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  steps(room, 3);
  const { stages } = mission('bomb-or-rearm').theater!;
  const stage = () => room.snapshot().strike!.theater!.stage;
  assert.equal(stage(), 'bomb');
  const [craft] = room['aircraft'].values();
  craft.weapons!.bomb = 0;
  steps(room, 30);
  assert.equal(stage(), 'choice');
  assert.deepEqual(stages.choice.waypoints.map(({ label }) => label), ['Land to rearm']);
  craft.weapons!.gun = 0;
  steps(room, 30);
  assert.equal(stage(), 'empty');
  craft.weapons!.gun = craft.weapons!.bomb = 1;
  steps(room, 30);
  assert.equal(stage(), 'bomb', 'and rearming brings the first tip back');
});

test('training flak is gentle and never ends the flight', () => {
  const { training, standard } = aaTuning;
  assert.ok(training.damage / training.interval < standard.damage / standard.interval / 2);
  assert.equal(training.lossLimit, Infinity);
  assert.equal(mission('first-flak').targets.filter(({ id }) => id.startsWith('flak')).length, 1, 'one gun');
  const room = flyingRoom('ABCDE12345', 'separate', 'first-flak');
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  for (let loss = 0; loss < 8; loss++) {
    steps(room, 2);
    room['loseAircraft']([...room['aircraft'].values()][0], 'damage');
  }
  steps(room, 2);
  assert.notEqual(room.snapshot().strike!.theater!.failed, true);
  assert.equal(room.snapshot().phase, 'flying');
});

/** A briefing for the bomb lesson, one player a profile. */
function bombLesson(...profiles: Partial<Profile>[]) {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  const ids = ['host', 'guest'].slice(0, profiles.length);
  const profile = (index: number, more: Partial<Profile> = {}): Profile =>
    ({ balance: 0, owned: [], cleared: { 'time-on-target': 100 }, ...profiles[index], ...more });
  ids.forEach((id) => room.join(id));
  ids.forEach((id, index) => assert.ok(room.setProfile(id, id, profile(index))));
  assert.equal(room.handle('host', { v, type: 'plan', plan: { ...fromMission('first-bombs'), aircraft: ['trainer'] } }, 0), undefined);
  for (const id of ids) room.handle(id, { v, type: 'ready', ready: true }, 0);
  const buy = (index: number, item: Item) => room.setProfile(ids[index], ids[index], profile(index, { balance: 0, owned: [item] }));
  return { room, buy, launch: () => room.handle('host', { v, type: 'launch' }, 0), bombs: () => room.snapshot().aircraft.map(({ weapons }) => weapons?.bomb) };
}

test('a pilot who can afford Bombs buys them before the bomb lesson, and one who can\'t borrows a load', () => {
  const rich = bombLesson({ balance: 100 });
  assert.deepEqual(rich.room.snapshot().buyers, ['host']);
  assert.match(rich.launch()!, /Bombs/);
  assert.equal(rich.room.snapshot().phase, 'briefing');
  rich.buy(0, 'bombs');
  assert.equal(rich.room.snapshot().buyers, undefined);
  assert.equal(rich.launch(), undefined);
  assert.deepEqual(rich.bombs(), [4]);

  const poor = bombLesson({ balance: 99 });
  assert.equal(poor.room.snapshot().buyers, undefined);
  assert.equal(poor.launch(), undefined);
  assert.deepEqual(poor.bombs(), [4], 'borrowed');

  const wingman = bombLesson({ balance: 0 }, { balance: 250 });
  assert.deepEqual(wingman.room.snapshot().buyers, ['guest'], 'each pilot buys their own');
  assert.match(wingman.launch()!, /Bombs/);
  wingman.buy(1, 'bombs');
  assert.equal(wingman.launch(), undefined);
  assert.deepEqual(wingman.bombs(), [4, 4]);
});

test('Fly next waits for the purchase as well', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  const profile = (owned: Item[]): Profile => ({ balance: owned.length ? 0 : 300, owned, cleared: { 'first-strike': 60, 'line-up': 60, 'time-on-target': 60 } });
  room.setProfile('host', 'host', profile([]));
  room.handle('host', { v, type: 'plan', plan: { ...fromMission('time-on-target'), aircraft: ['trainer'] } }, 0);
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  steps(room, 2);
  destroy(room, () => true);
  steps(room, 2);
  const { next, strike } = room.snapshot();
  assert.equal(next, 'first-bombs');
  assert.equal(room.handle('host', { v, type: 'fly-next', seq: 1, run: strike!.run }, 0), undefined);
  assert.deepEqual([room.snapshot().phase, room.snapshot().plan.mission, room.snapshot().buyers], ['briefing', 'first-bombs', ['host']]);
  room.setProfile('host', 'host', profile(['bombs']));
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  assert.equal(room.snapshot().phase, 'flying');
});
