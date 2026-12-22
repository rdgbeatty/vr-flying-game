import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import type { Award } from '../src/server/profiles.ts';
import { Room } from '../src/server/room.ts';
import { SIM_HZ, STEP } from '../src/shared/flight.ts';
import { mission, type Activity } from '../src/shared/missions/catalog.ts';
import { arcadeMissions } from '../src/shared/missions/plan.ts';
import type { Archetype } from '../src/shared/aircraft.ts';
import { items, type Item, type Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { challengeMet, challenges, targetGroup, type ChallengeRule, type CompletedRun } from '../src/shared/rewards.ts';
import { challengeBrief, challengeLines, missionProgress } from '../src/client/lobby/lobby-text.ts';

// Challenges (task 10.9.6, [ADR 64](../docs/adr/64-progression-and-economy.md)).

test('every mission that can be completed has two or three challenges, and each names real targets and objectives', () => {
  for (const id of arcadeMissions) {
    const { rewards, targets, theater, objective, endless } = mission(id);
    const list = challenges(rewards);
    if (endless) {
      assert.equal(list.length, 0, 'Endless defense never completes');
      continue;
    }
    assert.ok(list.length === 2 || list.length === 3, `${id} has ${list.length}`);
    assert.equal(new Set(list.map((entry) => entry.id)).size, list.length, id);
    for (const { rule } of list) {
      if (rule.kind === 'targets') {
        for (const group of rule.groups ?? []) assert.ok(targets.some((target) => targetGroup(target) === group), `${id} ${group}`);
      }
      if (rule.kind === 'objectives') {
        for (const name of rule.ids) assert.equal(theater?.objectives[name], 'secondary', `${id} ${name} is optional`);
      }
      if (rule.kind === 'protected') assert.ok(theater?.assets || objective === 'defense', id);
    }
  }
});

test('each rule accepts the run it describes and no other', () => {
  const { targets } = mission('interdiction');
  const guns = targets.filter((target) => targetGroup(target) === 'aa').map(({ id }) => id);
  const run: CompletedRun = { seconds: 100, losses: 0, serviced: false, objectives: new Set(['yards']), destroyed: new Set(guns), protectedShare: 0.75 };
  const met = (rule: ChallengeRule, change: Partial<CompletedRun> = {}) => challengeMet(rule, { ...run, ...change }, targets);
  assert.deepEqual([met({ kind: 'time', seconds: 101 }), met({ kind: 'time', seconds: 100 })], [true, false]);
  assert.deepEqual([met({ kind: 'losses' }), met({ kind: 'losses' }, { losses: 1 })], [true, false]);
  assert.deepEqual([met({ kind: 'service' }), met({ kind: 'service' }, { serviced: true })], [true, false]);
  assert.deepEqual([met({ kind: 'objectives', ids: ['yards'] }), met({ kind: 'objectives', ids: ['yards', 'posts'] })], [true, false]);
  assert.deepEqual([met({ kind: 'targets', groups: ['aa'] }), met({ kind: 'targets', groups: ['aa'] }, { destroyed: new Set(guns.slice(1)) }),
    met({ kind: 'targets' }), met({ kind: 'targets' }, { destroyed: new Set(targets.map(({ id }) => id)) })], [true, false, false, true]);
  assert.deepEqual([met({ kind: 'protected', share: 0.75 }), met({ kind: 'protected', share: 0.8 })], [true, false]);
});

/** A solo scored flight. `finish` completes the mission as it stands, and returns the challenges it paid for. */
function fly(id: Activity, archetype: Archetype) {
  const awards: Award[] = [];
  const room = new Room('ABC1234567', { mode: 'arcade', award: (_run, award) => awards.push(award) });
  room.join('host');
  room.setProfile('host', 'pilot', { balance: 0, owned: Object.keys(items) as Item[], cleared: Object.fromEntries(arcadeMissions.map((entry) => [entry, 60])) });
  assert.equal(room.handle('host', { v, type: 'plan', plan: { mission: id, aircraft: [archetype] } }, 0), undefined);
  if (!room.snapshot().seats[0].occupant) room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  const aircraft = () => [...room['aircraft'].values()][0];
  return {
    room, aircraft,
    step: (count = 1) => { for (let i = 0; i < count; i++) room.step(room.tick * STEP * 1000); },
    destroy: (wanted: (group: string) => boolean) => {
      for (const target of room['strike']!['targets']) {
        if (wanted(targetGroup(target.definition) ?? '')) room['strike']!['damage'](target, 1e4, 'blue', room.tick);
      }
    },
    finish: () => {
      awards.length = 0;
      room['payCompletion']();
      return awards.filter(({ kind }) => kind === 'challenge').map(({ challenge }) => challenge!.split('/')[1]);
    },
  };
}

test('a crash, a reset or a shot-down aircraft loses the no-losses challenge until the next run', () => {
  const island = fly('strike', 'trainer');
  island.step(2);
  assert.ok(island.finish().includes('no-crash'));
  const { state } = island.aircraft();
  island.room.handle('host', { v, type: 'reset' }, 0);
  assert.notEqual(island.aircraft().state, state, 'reset');
  assert.ok(!island.finish().includes('no-crash'), 'a reset counts');

  const crash = fly('strike', 'trainer');
  crash.aircraft().state.position[1] = -20;
  crash.step(2);
  assert.ok(!crash.finish().includes('no-crash'), 'a crash counts');
  crash.room.handle('host', { v, type: 'restart', seq: 1, run: 0 }, 0);
  crash.step(2);
  assert.ok(crash.finish().includes('no-crash'), 'a retry starts clean');

  const coast = fly('theater-strike', 'bulwark');
  coast.step(2);
  assert.deepEqual(coast.finish(), ['no-losses', 'time-720']);
  coast.aircraft().health = 0;
  coast.room['loseAircraft'](coast.aircraft(), 'damage');
  assert.deepEqual(coast.finish(), ['time-720']);
});

test('a stop to rearm loses the no-service challenge, and the landing that ends the mission does not', () => {
  const { room, aircraft, step, finish } = fly('valley-run', 'helicopter');
  step(2);
  assert.ok(finish().includes('no-service'));
  const pad = room['definition'].theater!.zones.home.center;
  const points = [{ kind: 'pad', label: 'Pad', friendly: true, x: pad[0], z: pad[2], size: 40 } as never];
  const park = (seconds: number) => {
    for (let i = 0; i < seconds * SIM_HZ; i++) {
      const { state } = aircraft();
      state.position[0] = pad[0];
      state.position[2] = pad[2];
      room['stepService'](aircraft(), points);
    }
  };
  Object.assign(aircraft().state, { velocity: [0, 0, 0], landed: true });
  park(1);
  assert.ok(aircraft().service.ticks > 0, 'service has begun');
  assert.ok(finish().includes('no-service'), 'one second on the ground is only an arrival');
  park(0.2);
  assert.ok(!finish().includes('no-service'));
});

test('targets, bonus objectives and the health of what the crew defends reach the challenges', () => {
  const raid = fly('north-field-raid', 'bulwark');
  raid.step(2);
  raid.destroy((group) => group !== 'needles');
  assert.ok(!raid.finish().includes('all'));
  const again = fly('north-field-raid', 'bulwark');
  again.step(2);
  again.destroy((group) => group === 'needles');
  again.destroy((group) => group !== 'needles');
  assert.ok(again.finish().includes('all'));

  const strike = fly('theater-strike', 'bulwark');
  strike.step(2);
  strike.destroy((group) => group === 'yards');
  assert.ok(!strike.finish().includes('yards'), 'not before the mission counts the site');
  strike.step(2);
  assert.ok(strike.finish().includes('yards'));

  const fort = fly('close-support', 'bulwark');
  fort.step(2);
  const objective = fort.room['strike']!['objective'] as unknown as { damageAsset(id: string, amount: number): void };
  objective.damageAsset('fort', 80);
  assert.ok(fort.finish().includes('fort'), '80% left is enough');
  objective.damageAsset('fort', 1);
  assert.ok(!fort.finish().includes('fort'));

  const sortie = fly('defense', 'bomber');
  sortie.step(2);
  assert.ok(sortie.finish().includes('hull'));
  sortie.room['strike']!['objective'].enemyHit!(sortie.room['strike']!['host'], 31);
  assert.ok(!sortie.finish().includes('hull'));
});

test('a challenge pays once per profile, and a profile saved before challenges keeps everything', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flight-challenges-'));
  const path = join(dir, 'save.sqlite');
  const award = (challenge: string): Award => ({ id: `pilot/starter/challenge/${challenge}`, profile: 'pilot', kind: 'challenge', credits: 20,
    challenge: `starter/${challenge}` });
  try {
    const old = openLocalProfiles(path);
    old.profiles.create('pilot');
    old.profiles.award([{ id: 'pilot/starter/clear', profile: 'pilot', kind: 'clear', credits: 40, cleared: { mission: 'starter', seconds: 50 } }]);
    old.close();
    const raw = new DatabaseSync(path);
    raw.exec('DROP TABLE challenges');
    raw.close();

    const store = openLocalProfiles(path);
    assert.deepEqual(store.profiles.get('pilot'), { balance: 40, owned: [], cleared: { starter: 50 } });
    assert.equal(store.profiles.award([award('no-crash'), award('time-90')]).paid.length, 2);
    assert.equal(store.profiles.award([award('no-crash')]).paid.length, 0);
    const saved = store.profiles.get('pilot')!;
    assert.equal(saved.balance, 80);
    assert.deepEqual([...saved.challenges!].sort(), ['starter/no-crash', 'starter/time-90']);
    store.close();
  } finally { await rm(dir, { recursive: true }); }
});

test('the tile counts challenges, the briefing lists them, and the debrief says what each one paid', () => {
  const profile: Profile = { balance: 0, owned: [], cleared: { starter: 72 }, challenges: ['starter/time-90', 'starter/no-crash'] };
  assert.equal(missionProgress(profile, 'starter'), '1:12 · 2/3 challenges');
  assert.equal(missionProgress(profile, 'strike'), 'New · 0/3 challenges');
  assert.equal(missionProgress(profile, 'theater-strike'), 'Complete Island strike and Crew training to open');
  assert.equal(missionProgress({ ...profile, cleared: { escort: 200 } }, 'escort'), 'Completed · 0/3 challenges', 'the convoy sets the time');
  assert.equal(challengeBrief(profile, 'starter'), 'Challenges, 20 credits each · ✓ Under 1:30 · Under 0:45 · ✓ No crash or reset');
  assert.equal(challengeBrief(profile, 'endless'), undefined);

  const { room, step } = fly('starter', 'trainer');
  step(2);
  room.recordAward(0, { id: 'pilot/starter/challenge/no-crash', profile: 'pilot', kind: 'challenge', credits: 20, challenge: 'starter/no-crash' });
  const snapshot = room.snapshot();
  const earnings = { type: 'earnings' as const, room: room.code, ...room.debrief('pilot') };
  assert.deepEqual(earnings.challenges, ['starter/no-crash']);
  assert.deepEqual(challengeLines(snapshot, profile, earnings),
    ['✓ Under 1:30 · done in an earlier run', '○ Under 0:45 · worth 20 credits', '✓ No crash or reset · +20 credits']);
  assert.deepEqual(challengeLines(snapshot, profile, { ...earnings, run: 7 })[2], '✓ No crash or reset · done in an earlier run');
  assert.deepEqual(challengeLines(new Room('ABC1234567').snapshot(), profile, undefined), [], 'practice has none');
});
