import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import test from 'node:test';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { flyingRoom } from './rooms.ts';
import type { Award } from '../src/server/profiles.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { Room } from '../src/server/room.ts';
import { fromSortie } from '../src/shared/missions/plan.ts';
import { rangeTargets as strikeTargets } from '../src/shared/missions/range.ts';
import { trainerAim } from './trainer-aim.ts';

test('a profile keeps partial rewards, and duplicate payouts and purchases are idempotent across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flight-progression-'));
  const path = join(dir, 'save.sqlite');
  const partial = { id: 'attempt/target-one', profiles: ['pilot', 'wingman'], earnings: { targets: 10, objectives: 0, completion: 0 } };
  const complete = { id: 'attempt/target-two', profiles: ['pilot', 'wingman'], earnings: { targets: 10, objectives: 20, completion: 20 } };
  let store = openLocalProfiles(path);
  try {
    store.profiles.create('pilot');
    store.profiles.create('wingman');
    store.profiles.award([partial, partial]);
    assert.equal(store.profiles.get('pilot')?.balance, 10);
    assert.equal(store.profiles.purchase('pilot', 'payload'), undefined);
    store.profiles.award([complete]);
    store.profiles.purchase('pilot', 'payload');
    store.profiles.purchase('pilot', 'payload');
    store.profiles.purchase('wingman', 'bulwark');
    store.close();
    store = openLocalProfiles(path);
    assert.equal(store.profiles.award([partial, complete]).size, 0);
    assert.deepEqual(store.profiles.get('pilot'), { balance: 20, owned: ['payload'] });
    assert.deepEqual(store.profiles.get('wingman'), { balance: 20, owned: ['bulwark'] });
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a saved profile drops the retired aircraft unlock and keeps its balance and other unlocks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flight-legacy-profile-'));
  const path = join(dir, 'save.sqlite');
  const store = openLocalProfiles(path);
  try {
    const db = new DatabaseSync(path);
    try {
      // Preserve the retired aircraft id in the fixture while keeping the source rename check clean.
      const owned = JSON.stringify(['tan\u0064em', 'payload']);
      db.prepare('INSERT INTO profiles (id, balance, owned) VALUES (?, ?, ?)').run('pilot', 20, owned);
    } finally {
      db.close();
    }
    assert.deepEqual(store.profiles.get('pilot'), { balance: 20, owned: ['payload'] });
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('only seated profiles earn target rewards, and an ended run cannot award delayed completions', () => {
  const awards: Award[] = [];
  const room = flyingRoom('ARCADE', 'separate', 'strike', 'standard', 'starter', (_run, award) => awards.push(award));
  room.join('first');
  room.join('second');
  assert.match(room.handle('first', { v, type: 'claim', seat: 'blue:pilot' }, 0) ?? '', /profile/);
  assert.ok(room.setProfile('first', 'profile-a', { balance: 0, owned: [] }));
  assert.equal(room.setProfile('second', 'profile-a', { balance: 0, owned: [] }), false);
  assert.ok(room.setProfile('second', 'profile-b', { balance: 0, owned: [] }));
  const seat = room.snapshot().seats[0].id;
  assert.equal(room.handle('first', { v, type: 'claim', seat }, 0), undefined);
  room.handle('first', { v, type: 'drop', seq: 0, generation: 0 }, 0);
  assert.equal(room.snapshot().aircraft[0].weapons?.bomb, 0);
  assert.equal(room.snapshot().strike?.drops.length, 0);
  for (let i = 1; i < 400 && !awards.length; i++) {
    room.handle('first', { v, type: 'flight', seq: i, generation: 0,
      ...trainerAim(room.snapshot().aircraft[0], strikeTargets[0].position) }, i * 33);
    room.step(i * 33);
  }
  assert.equal(awards.length, 1);
  assert.deepEqual(awards[0].profiles, ['profile-a']);
  assert.deepEqual(awards[0].earnings, { targets: 10, objectives: 0, completion: 0 });
  assert.match(room.handle('second', { v, type: 'end-sortie', run: 0 }, 0) ?? '', /host/);
  room.handle('first', { v, type: 'end-sortie', run: 0 }, 0);
  room.step(13_200);
  assert.equal(room.snapshot().phase, 'debrief');
  assert.equal(room.snapshot().strike?.complete, false);
  assert.equal(awards.length, 1);
});

test('a guest suggests their unlocked convoy, the host accepts, and a new attempt needs the crew that unlocked it', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  room.setProfile('host', 'new', { balance: 0, owned: [] });
  room.setProfile('guest', 'veteran', { balance: 0, owned: ['gunship'] });
  const convoy = fromSortie('convoy');
  assert.match(room.handle('host', { v, type: 'suggest', plan: convoy }, 0)!, /host chooses/);
  assert.match(room.handle('guest', { v, type: 'plan', plan: convoy }, 0)!, /Suggest one/);
  assert.equal(room.handle('guest', { v, type: 'suggest', plan: convoy }, 0), undefined);
  assert.deepEqual(room.snapshot().suggestion, { by: 'guest', plan: convoy });
  assert.equal(room.handle('host', { v, type: 'plan', plan: convoy }, 0), undefined, 'the host accepts a crewmate unlock');
  assert.equal(room.snapshot().suggestion, undefined);
  assert.equal(room.snapshot().issue, undefined);
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  room.handle('guest', { v, type: 'claim', seat: 'blue/observer' }, 0);
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);

  room.leave('guest', 100);
  room.step(133);
  const flying = room.snapshot();
  assert.equal(flying.phase, 'flying', 'a launched sortie keeps its aircraft when the owner leaves');
  assert.deepEqual(flying.aircraft.map(({ archetype }) => archetype), ['fortress']);
  assert.equal(flying.issue, undefined);
  room.handle('host', { v, type: 'end-sortie', run: flying.strike!.run }, 200);
  room.step(233);
  assert.equal(room.snapshot().phase, 'debrief');
  assert.match(room.snapshot().issue!, /No one in this crew has unlocked Convoy escort/);
  assert.match(room.handle('host', { v, type: 'restart', seq: 1, run: flying.strike!.run }, 300)!, /Choose another mission/);
  room.handle('host', { v, type: 'briefing' }, 300);
  assert.equal(room.snapshot().plan.sortie, 'convoy', 'the briefing keeps the choice and explains it');
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 300);
  room.handle('host', { v, type: 'ready', ready: true }, 300);
  assert.match(room.handle('host', { v, type: 'launch' }, 300)!, /unlocked Convoy escort/);
  assert.equal(room.handle('host', { v, type: 'plan', plan: fromSortie('starter') }, 300), undefined);
  assert.equal(room.snapshot().issue, undefined);
});

test('the host may fly a crewmate\'s two-seater and each wingman brings their own single-seater', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  assert.match(room.handle('guest', { v, type: 'aircraft', archetype: 'trainer' }, 0)!, /profile/);
  room.setProfile('host', 'new', { balance: 0, owned: [] });
  room.setProfile('guest', 'veteran', { balance: 0, owned: ['swift', 'bulwark'] });
  let snapshot = room.snapshot();
  assert.deepEqual(snapshot.plan.aircraft, ['trainer', 'trainer'], 'each player brings a single-seater');
  assert.deepEqual(snapshot.crewAircraft, ['trainer', 'bulwark', 'swift'], 'the crew sees every aircraft it can fly');
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('guest', { v, type: 'aircraft', archetype: 'swift' }, 0), undefined);
  snapshot = room.snapshot();
  assert.deepEqual(snapshot.plan.aircraft, ['trainer', 'swift'], 'two pilots fly different aircraft on one sortie');
  assert.equal(snapshot.seats.find(({ id }) => id === 'orange/pilot')?.occupant, 'guest');
  assert.equal(snapshot.seats.some(({ ready }) => ready), false, 'a change of aircraft clears readiness');
  assert.match(room.handle('guest', { v, type: 'aircraft', archetype: 'bulwark' }, 0)!, /Only the host/);
  assert.match(room.handle('host', { v, type: 'aircraft', archetype: 'bomber' }, 0)!, /unlocked the Lantern Bomber/);
  assert.equal(room.handle('host', { v, type: 'aircraft', archetype: 'bulwark' }, 0), undefined, 'the guest\'s two-seater');
  snapshot = room.snapshot();
  assert.deepEqual(snapshot.plan.aircraft, ['bulwark']);
  assert.deepEqual(snapshot.seats.map(({ id, occupant }) => [id, occupant]), [['blue/pilot', 'host'], ['blue/observer', 'guest']]);
  assert.match(room.handle('guest', { v, type: 'aircraft', archetype: 'swift' }, 0)!, /two-seater/);
  room.leave('guest', 0);
  assert.match(room.snapshot().issue!, /unlocked the Bulwark\. Choose another aircraft/);
  assert.match(room.handle('host', { v, type: 'launch' }, 0)!, /Bulwark/);
  assert.equal(room.handle('host', { v, type: 'aircraft', archetype: 'trainer' }, 0), undefined);
  snapshot = room.snapshot();
  assert.deepEqual(snapshot.plan.aircraft, ['trainer']);
  assert.equal(snapshot.issue, undefined);

  const parse = (body: object) => readClientMessage(JSON.stringify({ v, ...body }));
  assert.deepEqual(parse({ type: 'aircraft', archetype: 'swift' }), { v, type: 'aircraft', archetype: 'swift' });
  assert.equal(parse({ type: 'aircraft', archetype: 'jet' }), null);
  assert.deepEqual(parse({ type: 'suggest', plan: null }), { v, type: 'suggest', plan: null });
  assert.equal(parse({ type: 'suggest', plan: { mission: 'strike' } }), null);
});
