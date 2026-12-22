import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftDefinitions, archetypes, type Archetype } from '../src/shared/aircraft.ts';
import { Room } from '../src/server/room.ts';
import { loadWeapons, StrikeRange } from '../src/server/strike.ts';
import { maps } from '../src/shared/maps.ts';
import { arcadeMissions, fromMission, missionOpen, planProblem } from '../src/shared/missions/plan.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type ClientMessage } from '../src/shared/protocol.ts';
import { completionPayouts, killPayout } from '../src/shared/rewards.ts';
import type { StrikeActivity } from '../src/shared/strike.ts';
import { orientationFromEuler, type Vec3 } from '../src/shared/flight-math.ts';
import { presets } from './rooms.ts';
import {
  activities, mission, missionAccepts, missionBlocker, missions, missionsBefore, spawnPoints, standardMission, startingRounds, type Activity,
} from '../src/shared/missions/catalog.ts';
import { weapons } from '../src/shared/weapons.ts';

/** The Standard Hollow Coast missions, in the picker's order. Each has a Veteran version after them all (ADR 64). */
const coast: Activity[] = ['theater-strike', 'north-field-raid', 'valley-run', 'close-support', 'search', 'coast-escort', 'interdiction',
  'intercept', 'supply-run'];

test('missions state requirements, not aircraft', () => {
  for (const id of ['crew', 'defense', 'endless'] as const) {
    assert.equal(missionBlocker(id, 'trainer'), undefined, `a single-seater can fly ${id}`);
  }
  assert.equal(missionBlocker('defense', 'fortress'), 'needs a bomb mount');
  assert.equal(missionBlocker('defense', 'bulwark'), undefined);
  assert.ok(missionAccepts('strike', ['helicopter', 'bomber']), 'different aircraft can fly together');
  assert.ok(missionAccepts('defense', ['trainer', 'swift']), 'a wingman escorts the lead');
  assert.match(planProblem({ mission: 'defense', aircraft: ['bomber', 'bomber'] }, 'sandbox')!, /two-seater carries the whole crew/);
  assert.deepEqual(spawnPoints('defense', ['trainer', 'trainer']), [[-65, 118, 310], [-65, 118, 350]], 'the wingman starts behind');
  assert.equal(missionAccepts('flight', []), false);
  // Every aircraft can fly at least practice and one armed mission.
  for (const archetype of archetypes) {
    assert.ok(missionAccepts('flight', [archetype]));
    assert.ok(activities.some((id) => id !== 'flight' && missionAccepts(id, [archetype])), archetype);
  }
});

test('the original crews keep their missions and spawn points', () => {
  for (const [layout, activity] of [['separate', 'strike'], ['shared', 'crew'], ['fortress', 'escort'], ['bomber', 'defense'],
    ['bomber', 'endless'], ['rotary', 'rotor-strike']] as const) {
    assert.ok(missionAccepts(activity, presets[layout]), `${layout} ${activity}`);
  }
  assert.deepEqual(spawnPoints('strike', ['trainer', 'trainer']), [[-81, 43, 55], [-45, 43, 55]]);
  assert.deepEqual(spawnPoints('flight', ['trainer', 'trainer']), [[-8, 282, 195], [8, 286, 195]]);
  assert.deepEqual(spawnPoints('flight', ['helicopter']), [[0, 94, 120]]);
  assert.deepEqual(spawnPoints('strike', ['trainer']), [[-81, 43, 55]], 'a lead alone keeps its formation slot');
  assert.deepEqual(spawnPoints('escort', ['fortress']), [[-75, 62, 145]]);
});

test('loadouts, targets and weapons come from their catalogs', () => {
  assert.equal(startingRounds('full', 80), 80);
  assert.equal(startingRounds('unlimited', 80), null);
  assert.equal(startingRounds('none', 80), 0);
  assert.equal(startingRounds(1, 4), 1);
  assert.equal(missions.starter.targets.length, 2);
  assert.deepEqual(missions.starter.targets, missions.strike.targets.slice(0, 2));
  assert.deepEqual(missions.crew.targets.map(({ health }) => health), [48, 48, 120, 120]);
  const bulwark = aircraftDefinitions.bulwark.crewMounts;
  assert.deepEqual(bulwark.order, ['turret', 'glide']);
  assert.equal(bulwark.seeker?.damage, weapons.seeker.damage);
  assert.deepEqual(aircraftDefinitions.fortress.crewMounts.order, ['turret', 'burst']);
  assert.equal(aircraftDefinitions.bomber.weaponMounts?.gun.ammo, weapons['fixed-gun'].ammo);
});

test('aircraft carry no mission data', () => {
  for (const definition of Object.values(aircraftDefinitions)) {
    assert.equal('route' in definition, false);
    assert.equal('bounds' in definition, false);
  }
});

test('missions open along the tree, and practice missions stay out of Arcade', () => {
  assert.deepEqual(arcadeMissions,
    ['starter', 'strike', 'rotor-strike', 'outer-strike', 'crew', 'escort', 'defense', 'endless',
      ...coast, ...coast.map((id) => `veteran-${id}`)]);
  const open = (cleared: Activity[]) => arcadeMissions.filter((id) => missionOpen(id, cleared));
  assert.deepEqual(open([]), ['starter']);
  assert.deepEqual(open(['starter']), ['starter', 'strike', 'crew']);
  assert.deepEqual(open(['starter', 'strike']),
    ['starter', 'strike', 'rotor-strike', 'outer-strike', 'crew'], 'Hollow Coast needs Crew training too (ADR 64)');
  assert.equal(missionOpen('theater-strike', ['starter', 'crew']), false, 'and Crew training alone is not enough');
  assert.deepEqual(open(['starter', 'strike', 'crew']),
    ['starter', 'strike', 'rotor-strike', 'outer-strike', 'crew', 'escort', 'defense', 'theater-strike']);
  assert.equal(missionOpen('theater-strike', ['starter', 'strike', 'theater-strike']), true, 'a completed mission stays open');
  assert.deepEqual(open(['starter', 'strike', 'crew', 'theater-strike']).slice(-9), [...coast.slice(0, -1), 'veteran-theater-strike']);
  assert.equal(missionOpen('supply-run', ['rotor-strike']), false);
  assert.equal(missionOpen('supply-run', ['rotor-strike', 'crew']), true);
  assert.deepEqual(open(['starter', 'crew', 'defense']),
    ['starter', 'strike', 'crew', 'escort', 'defense', 'endless']);
  assert.equal(missionOpen('range', ['starter']), false);
  assert.match(planProblem(fromMission('flight'), 'arcade')!, /Arcade mission/);
  const gate = (cleared: Activity[]) => planProblem(fromMission('theater-strike'), 'arcade', { owned: [], cleared });
  assert.match(gate(['starter'])!, /completed Island strike or Crew training\./);
  assert.match(gate(['starter', 'strike'])!, /completed Crew training\./, 'names only what is missing');
  assert.equal(gate(['starter', 'strike', 'crew']), undefined);
  for (const id of activities) {
    const { rewards } = mission(id);
    assert.ok(missionsBefore(id).every((before) => arcadeMissions.includes(before)), `${id} opens from Arcade missions`);
    if (arcadeMissions.includes(id)) {
      assert.equal(missionBlocker(id, 'trainer'), standardMission(id) === 'supply-run' ? 'needs a helicopter' : undefined, id);
      assert.ok(rewards.length, `${id} is scored`);
    }
  }
});

test('the catalog keeps mission picker order and accepts the same wire IDs', () => {
  assert.deepEqual(activities, ['flight', 'range', 'coast-flight', 'starter', 'strike', 'rotor-strike', 'outer-strike',
    'crew', 'escort', 'defense', 'endless', ...coast, ...coast.map((id) => `veteran-${id}`), 'runtime-practice']);
  for (const id of activities) {
    const message = { v, type: 'plan', plan: fromMission(id) } satisfies ClientMessage;
    assert.deepEqual(readClientMessage(JSON.stringify(message)), message);
  }
  assert.equal(readClientMessage(JSON.stringify({ v, type: 'plan', plan: { mission: 'constructor', aircraft: ['trainer'] } })), null);
});

test('reward buckets pay kills up to the target count, each challenge met, and a first clear', () => {
  const { rewards } = missions.strike;
  assert.deepEqual(killPayout('strike', rewards, 1, 4), { id: 'strike/kills/1', kind: 'kills', credits: 10 });
  assert.equal(killPayout('strike', rewards, 5, 4), undefined, 'kills beyond every target pay nothing');
  assert.equal(killPayout('endless', missions.endless.rewards, 24, 4)?.credits, 5);
  assert.equal(killPayout('endless', missions.endless.rewards, 25, 4), undefined);
  const ids = (seconds: number, losses = 1) => completionPayouts('strike', rewards, { seconds, losses, serviced: false,
    objectives: new Set(), destroyed: new Set(), protectedShare: 1 }, missions.strike.targets).map(({ id, credits }) => [id, credits]);
  assert.deepEqual(ids(100), [['strike/clear', 60], ['strike/challenge/time-150', 20]]);
  assert.deepEqual(ids(80, 0), [['strike/clear', 60], ['strike/challenge/time-150', 20], ['strike/challenge/time-90', 20],
    ['strike/challenge/no-crash', 20]]);
  assert.deepEqual(ids(150), [['strike/clear', 60]], 'a time is strict');
  assert.deepEqual(completionPayouts('endless', missions.endless.rewards, { seconds: 30, losses: 0, serviced: false,
    objectives: new Set(), destroyed: new Set(), protectedShare: 1 }, []), [{ id: 'endless/clear', kind: 'clear', credits: 0 }],
    'a completion is recorded even without a clear bonus');
});

test('each mission launches on the same invite in any aircraft once the crew has opened it', () => {
  const code = 'ABC1234567';
  const room = new Room(code, { mode: 'arcade' });
  const owned = ['kestrel', 'gunship', 'bomber', 'swift', 'bulwark'] as const;
  const cleared = Object.fromEntries(arcadeMissions.map((id) => [id, 60]));
  room.join('host');
  room.setProfile('host', 'pilot', { balance: 0, owned: [...owned], cleared });
  const send = (message: Extract<ClientMessage, { type: 'plan' | 'claim' | 'ready' | 'launch' | 'briefing' }>) =>
    assert.equal(room.handle('host', message, 0), undefined);
  const flown: Activity[] = ['starter', 'rotor-strike', 'escort', 'defense', 'endless', 'outer-strike', 'crew', 'starter'];
  const flownIn: Partial<Record<Activity, Archetype>> = {
    'rotor-strike': 'helicopter', escort: 'fortress', defense: 'bomber', endless: 'bomber', 'outer-strike': 'swift', crew: 'bulwark',
  };
  for (const [run, id] of flown.entries()) {
    const plan = { mission: id, aircraft: [flownIn[id] ?? 'trainer' as const] };
    assert.equal(planProblem(plan, 'arcade', { owned, cleared: arcadeMissions }), undefined);
    if (mission(id).after) assert.match(planProblem(plan, 'arcade', { owned, cleared: [] })!, /completed/);
    send({ v, type: 'plan', plan });
    send({ v, type: 'claim', seat: 'blue/pilot' });
    send({ v, type: 'ready', ready: true });
    send({ v, type: 'launch' });
    const snapshot = room.snapshot();
    assert.equal(snapshot.code, code);
    assert.equal(snapshot.strike?.run, run);
    if (id === 'defense') assert.equal(snapshot.aircraft[0].weapons?.bomb, 1, 'mission payload comes with the aircraft');
    if (id === 'outer-strike') assert.ok(Math.hypot(...snapshot.aircraft[0].velocity) > 60);
    send({ v, type: 'briefing' });
  }
  assert.ok(maps['outer-island'].bounds.radius > maps.island.bounds.radius);
});

function testFire(range: StrikeRange, activity: StrikeActivity, point: Vec3, gun: 'trainer' | 'swift', shots: number, start = 0) {
  const mounts = aircraftDefinitions[gun].weaponMounts;
  assert.ok(mounts);
  const ammo = loadWeapons(mounts, activity);
  const pose = { position: point, orientation: orientationFromEuler(0, 0, 0), velocity: [0, 0, 0] as Vec3, throttle: 0, assist: true };
  for (let i = 0; i < shots; i++) {
    const tick = start + i * 10;
    range.fire('gun', 'blue', pose, mounts, ammo, tick);
    for (let step = 1; step <= 10; step++) range.step(tick + step);
  }
}

test('Outer Island armor halves gunfire and the finite mission reaches completion', () => {
  const activity = 'outer-strike';
  const kills: string[] = [];
  const range = new StrikeRange(activity, 0, { kill: () => kills.push('kill'), complete: () => kills.push('complete') });
  const repeater = new StrikeRange(activity);
  const [scout, shield, vault] = missions[activity].targets;
  const shotPosition = ({ position: [x, , z] }: typeof shield | typeof scout | typeof vault): Vec3 => [x, 2, z + 38];
  const shieldHealth = (strike: StrikeRange) => strike.snapshot(null).targets[1].health;
  testFire(range, activity, shotPosition(shield), 'trainer', 1);
  assert.equal(shieldHealth(range), 70);
  testFire(repeater, activity, shotPosition(shield), 'swift', 1, 20);
  assert.equal(shieldHealth(repeater), 70, 'The repeater has no armor exception (ADR 63)');
  testFire(range, activity, shotPosition(scout), 'swift', 4, 20);
  // Six half-damage rounds take the shield to 34, below half health, then three full rounds finish it.
  testFire(range, activity, shotPosition(shield), 'swift', 9, 70);
  testFire(range, activity, shotPosition(vault), 'swift', 10, 170);
  assert.equal(range.snapshot(null).targets[2].health, 60, 'The shell deflects half the incoming gun damage');
  testFire(range, activity, shotPosition(vault), 'swift', 5, 280);
  assert.equal(range.snapshot(null).complete, true);
  assert.deepEqual(kills, ['kill', 'kill', 'kill', 'complete']);
});

test('the Swift\'s repeater fires twice as fast for as long as the standard gun', () => {
  const swift = aircraftDefinitions.swift.weaponMounts!.gun;
  const trainer = aircraftDefinitions.trainer.weaponMounts!.gun;
  assert.equal(swift.id, 'repeater');
  assert.equal(weapons.repeater.label, 'Repeater');
  assert.equal(30 / swift.cooldown, 10, 'ten rounds a second');
  const seconds = ({ ammo, cooldown }: typeof swift) => ammo * cooldown / 30;
  assert.ok(Math.abs(seconds(swift) - seconds(trainer)) < 0.1, 'the same 10.7 s of fire');
  assert.equal(swift.damage, trainer.damage);
});
