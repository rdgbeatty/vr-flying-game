import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { Room } from '../src/server/room.ts';
import type { Award } from '../src/server/profiles.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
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
    store.profiles.purchase('wingman', 'tandem');
    store.close();
    store = openLocalProfiles(path);
    assert.equal(store.profiles.award([partial, complete]).size, 0);
    assert.deepEqual(store.profiles.get('pilot'), { balance: 20, owned: ['payload'] });
    assert.deepEqual(store.profiles.get('wingman'), { balance: 20, owned: ['tandem'] });
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('only seated profiles earn target rewards, and an ended run cannot award delayed completions', () => {
  const awards: Award[] = [];
  const room = new Room('ARCADE', 'separate', 'strike', 'standard', false, 'starter', (_run, award) => awards.push(award));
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
  assert.equal(room.snapshot().sortie?.ended, true);
  assert.equal(room.snapshot().strike?.complete, false);
  assert.equal(awards.length, 1);
});
