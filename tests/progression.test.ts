import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import test from 'node:test';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { flyingRoom } from './rooms.ts';
import type { Award } from '../src/server/profiles.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type ClientMessage } from '../src/shared/protocol.ts';
import { Room } from '../src/server/room.ts';
import { fromMission, type FlightPlan } from '../src/shared/missions/plan.ts';
import { firstStrike } from '../src/shared/missions/lessons.ts';
import type { Profile } from '../src/shared/progression.ts';
import { trainerAim } from './trainer-aim.ts';

const fresh = (owned: Profile['owned'] = [], cleared: Profile['cleared'] = {}): Profile => ({ balance: 0, owned, cleared });

function withStore(name: string, run: (path: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), name));
  try {
    run(join(dir, 'save.sqlite'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('awards pay once per id across restarts, completions keep the best time, and purchases are idempotent', () => {
  withStore('flight-progression-', (path) => {
    const kill = (profile: string, n: number): Award => ({ id: `${profile}/strike/kills/${n}`, profile, kind: 'kills', credits: 10 });
    const clear = (profile: string, seconds: number): Award =>
      ({ id: `${profile}/strike/clear`, profile, kind: 'clear', credits: 120, cleared: { mission: 'strike', seconds } });
    let store = openLocalProfiles(path);
    try {
      store.profiles.create('pilot');
      store.profiles.create('wingman');
      const first = store.profiles.award([kill('pilot', 1), kill('pilot', 1), kill('wingman', 1)]);
      assert.equal(first.paid.length, 2, 'a repeated id in one batch pays once');
      assert.equal(store.profiles.get('pilot')?.balance, 10);
      assert.equal(store.profiles.purchase('pilot', 'bombs'), undefined);
      store.profiles.award([clear('pilot', 95.5)]);
      store.profiles.purchase('pilot', 'bombs');
      store.profiles.purchase('pilot', 'bombs');
      store.close();
      store = openLocalProfiles(path);
      const replay = store.profiles.award([kill('pilot', 1), clear('pilot', 80), clear('pilot', 120)]);
      assert.deepEqual(replay.paid, [], 'a later run pays nothing it already paid');
      assert.deepEqual(store.profiles.get('pilot'), { balance: 30, owned: ['bombs'], cleared: { strike: 80 } },
        'the best time is kept even when the clear award was already paid');
      assert.deepEqual(store.profiles.get('wingman'), { balance: 10, owned: [], cleared: {} });
    } finally {
      store.close();
    }
  });
});

test('the shop\'s schema erases profiles saved before it, and local tests can start with credits', () => {
  withStore('flight-shop-schema-', (path) => {
    openLocalProfiles(path).close();
    const db = new DatabaseSync(path);
    db.exec('UPDATE profile_schema SET version = 2');
    db.prepare('INSERT INTO profiles (id, balance, owned) VALUES (?, ?, ?)').run('pilot', 200, JSON.stringify(['swift', 'payload']));
    db.close();
    const store = openLocalProfiles(path, 1000);
    try {
      assert.equal(store.profiles.get('pilot'), undefined);
      assert.deepEqual(store.profiles.create('pilot'), { ...fresh(), balance: 1000 });
      assert.deepEqual(store.profiles.get('pilot'), { ...fresh(), balance: 1000 });
    } finally {
      store.close();
    }
  });
});

test('opening a store saved before the mission tree erases every profile', () => {
  withStore('flight-legacy-profile-', (path) => {
    const db = new DatabaseSync(path);
    db.exec('CREATE TABLE profiles (id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, owned TEXT NOT NULL DEFAULT \'[]\')');
    db.exec('CREATE TABLE sortie_awards (id TEXT PRIMARY KEY)');
    db.prepare('INSERT INTO profiles (id, balance, owned) VALUES (?, ?, ?)').run('pilot', 200, JSON.stringify(['swift']));
    db.close();
    let store = openLocalProfiles(path);
    try {
      assert.equal(store.profiles.get('pilot'), undefined, 'old profiles are gone');
      store.profiles.create('pilot');
      store.close();
      store = openLocalProfiles(path);
      assert.deepEqual(store.profiles.get('pilot'), fresh(), 'a current store is kept on reopen');
    } finally {
      store.close();
    }
  });
});

test('only seated profiles earn, each kill count pays once per profile, and an ended run cannot award', () => {
  const awards: Award[] = [];
  const room = flyingRoom('ARCADE', 'separate', 'first-strike', (_run, award) => awards.push(award));
  room.join('first');
  room.join('second');
  assert.match(room.handle('first', { v, type: 'claim', seat: 'blue:pilot' }, 0) ?? '', /profile/);
  assert.ok(room.setProfile('first', 'profile-a', fresh()));
  assert.equal(room.setProfile('second', 'profile-a', fresh()), false);
  assert.ok(room.setProfile('second', 'profile-b', fresh()));
  const seat = room.snapshot().seats[0].id;
  assert.equal(room.handle('first', { v, type: 'claim', seat }, 0), undefined);
  room.handle('first', { v, type: 'drop', seq: 0, generation: 0 }, 0);
  assert.equal(room.snapshot().aircraft[0].weapons?.bomb, 0);
  assert.equal(room.snapshot().strike?.drops.length, 0);
  let seq = 0;
  const firstKill = (start: number) => {
    for (let i = start; i < start + 400 && awards.length === before; i++) {
      room.handle('first', { v, type: 'flight', seq: ++seq, generation: room.snapshot().aircraft[0].generation,
        ...trainerAim(room.snapshot().aircraft[0], firstStrike.units[0].position) }, i * 33);
      room.step(i * 33);
    }
  };
  let before = 0;
  firstKill(1);
  assert.deepEqual(awards, [{ id: 'profile-a/first-strike/kills/1', profile: 'profile-a', kind: 'kills', credits: 5 }],
    'the seated pilot earns; the unseated guest does not');
  room.recordAward(0, awards[0]);
  assert.match(room.handle('second', { v, type: 'end-mission', run: 0 }, 0) ?? '', /host/);
  room.handle('first', { v, type: 'end-mission', run: 0 }, 0);
  room.step(13_200);
  assert.equal(room.snapshot().phase, 'debrief');
  assert.equal(room.snapshot().strike?.complete, false);
  assert.equal(awards.length, 1);
  assert.deepEqual(room.debrief('profile-a'), { run: 0, earnings: { kills: 5, challenge: 0, clear: 0, objective: 0 }, challenges: [] });

  // The retry's first kill carries the same id, so the store pays it only if no earlier run reached one kill.
  room.handle('first', { v, type: 'restart', seq: ++seq, run: 0 }, 13_300);
  before = awards.length;
  firstKill(500);
  assert.equal(awards.at(-1)?.id, 'profile-a/first-strike/kills/1');
  assert.deepEqual(room.debrief('profile-a'), { run: 1, earnings: { kills: 0, challenge: 0, clear: 0, objective: 0 }, challenges: [] },
    'the debrief counts only awards that paid');
});

test('briefing plan commands check membership, phase and profile before command permissions', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  const plan = fromMission('first-strike');
  const commands = [
    { v, type: 'plan', plan },
    { v, type: 'suggest', plan: null },
    { v, type: 'aircraft', archetype: 'trainer' },
  ] as const satisfies readonly ClientMessage[];

  for (const command of commands) assert.equal(room.handle('guest', command, 0), 'Join a room first.');
  room.join('host');
  room.join('guest');
  for (const command of commands) assert.equal(room.handle('guest', command, 0), 'Open a flight profile first.');

  room.setProfile('host', 'new', fresh());
  room.begin();
  assert.equal(room.snapshot().phase, 'flying');
  for (const command of commands) {
    assert.equal(room.handle('guest', command, 0), 'Return to the briefing to change the mission.');
  }
});

test('a guest suggests a mission they opened, the host accepts, and a new attempt needs the crew that opened it', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  room.setProfile('host', 'new', fresh());
  room.setProfile('guest', 'veteran', fresh(['gunship'], { 'first-strike': 50, 'bomb-or-rearm': 80 }));
  assert.deepEqual(room.snapshot().crewMissions, ['first-strike', 'line-up', 'bomb-or-rearm', 'escort', 'theater-strike']);
  const convoy: FlightPlan = { mission: 'escort', aircraft: ['fortress'] };
  assert.match(room.handle('host', { v, type: 'suggest', plan: convoy }, 0)!, /host chooses/);
  assert.match(room.handle('guest', { v, type: 'plan', plan: convoy }, 0)!, /Suggest one/);
  assert.equal(room.handle('guest', { v, type: 'suggest', plan: convoy }, 0), undefined);
  assert.deepEqual(room.snapshot().suggestion, { by: 'guest', plan: convoy });
  assert.equal(room.handle('host', { v, type: 'plan', plan: convoy }, 0), undefined, 'the host accepts a crewmate\'s mission');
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
  assert.equal(flying.phase, 'flying', 'a launched mission keeps its aircraft when the owner leaves');
  assert.deepEqual(flying.aircraft.map(({ archetype }) => archetype), ['fortress']);
  assert.equal(flying.issue, undefined);
  room.handle('host', { v, type: 'end-mission', run: flying.strike!.run }, 200);
  room.step(233);
  assert.equal(room.snapshot().phase, 'debrief');
  assert.match(room.snapshot().issue!, /No one in this crew has completed Bomb, gun or rearm/);
  assert.match(room.handle('host', { v, type: 'restart', seq: 1, run: flying.strike!.run }, 300)!, /Choose another mission/);
  room.handle('host', { v, type: 'briefing' }, 300);
  assert.equal(room.snapshot().plan.mission, 'escort', 'the briefing keeps the choice and explains it');
  assert.deepEqual(room.snapshot().crewMissions, ['first-strike']);
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 300);
  room.handle('host', { v, type: 'ready', ready: true }, 300);
  assert.match(room.handle('host', { v, type: 'launch' }, 300)!, /completed Bomb, gun or rearm/);
  assert.equal(room.handle('host', { v, type: 'plan', plan: fromMission('first-strike') }, 300), undefined);
  assert.equal(room.snapshot().issue, undefined);
});

test('the host may fly a crewmate\'s two-seater and each wingman brings their own single-seater', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  assert.match(room.handle('guest', { v, type: 'aircraft', archetype: 'trainer' }, 0)!, /profile/);
  room.setProfile('host', 'new', fresh());
  room.setProfile('guest', 'veteran', fresh(['swift', 'bulwark']));
  let snapshot = room.snapshot();
  assert.deepEqual(snapshot.plan.aircraft, ['trainer', 'trainer'], 'each player brings a single-seater');
  assert.deepEqual(snapshot.crewAircraft, ['trainer', 'bulwark', 'swift'], 'the crew sees every aircraft it can fly');
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('guest', { v, type: 'aircraft', archetype: 'swift' }, 0), undefined);
  snapshot = room.snapshot();
  assert.deepEqual(snapshot.plan.aircraft, ['trainer', 'swift'], 'two pilots fly different aircraft on one mission');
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
