import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftDefinitions, archetypes } from '../src/shared/aircraft.ts';
import { Room } from '../src/server/room.ts';
import { loadWeapons, StrikeRange } from '../src/server/strike.ts';
import { maps } from '../src/shared/maps.ts';
import { arcadeMissions, fromMission, missionOpen, planProblem, withMission } from '../src/shared/missions/plan.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type ClientMessage } from '../src/shared/protocol.ts';
import { completionPayouts, killPayout } from '../src/shared/rewards.ts';
import type { StrikeActivity } from '../src/shared/strike.ts';
import { orientationFromEuler, type Vec3 } from '../src/shared/flight-math.ts';
import { presets } from './rooms.ts';
import {
  activities, mission, missionAccepts, missionBlocker, missions, spawnPoints, startingRounds, type Activity,
} from '../src/shared/missions/catalog.ts';
import { weapons } from '../src/shared/weapons.ts';

test('missions state requirements, not aircraft', () => {
  for (const id of ['crew', 'defense', 'endless'] as const) {
    assert.equal(missionBlocker(id, 'trainer'), undefined, `a single-seater can fly ${id}`);
  }
  assert.equal(missionBlocker('defense', 'fortress'), 'needs a bomb mount');
  assert.equal(missionBlocker('defense', 'bulwark'), undefined);
  assert.ok(missionAccepts('strike', ['helicopter', 'bomber']), 'different aircraft can fly together');
  assert.equal(missionBlocker('arc-practice', 'trainer'), 'needs the Arc repeater');
  assert.ok(missionAccepts('arc-practice', ['swift']));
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
  assert.deepEqual(bulwark.order, ['turret', 'pulse', 'glide']);
  assert.equal(bulwark.pulse?.travelTicks, weapons.pulse.travelTicks);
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
    ['starter', 'strike', 'rotor-strike', 'outer-strike', 'crew', 'escort', 'defense', 'endless', 'arc-practice',
      'theater-strike', 'valley-run', 'close-support', 'search', 'coast-escort', 'interdiction', 'intercept', 'supply-run']);
  const open = (cleared: Activity[]) => arcadeMissions.filter((id) => missionOpen(id, cleared));
  assert.deepEqual(open([]), ['starter', 'arc-practice']);
  assert.deepEqual(open(['starter']), ['starter', 'strike', 'crew', 'arc-practice']);
  assert.deepEqual(open(['starter', 'strike']),
    ['starter', 'strike', 'rotor-strike', 'outer-strike', 'crew', 'arc-practice', 'theater-strike']);
  assert.deepEqual(open(['starter', 'strike', 'theater-strike']).slice(-7),
    ['theater-strike', 'valley-run', 'close-support', 'search', 'coast-escort', 'interdiction', 'intercept']);
  assert.equal(missionOpen('supply-run', ['rotor-strike']), true);
  assert.deepEqual(open(['starter', 'crew', 'defense']),
    ['starter', 'strike', 'crew', 'escort', 'defense', 'endless', 'arc-practice']);
  assert.equal(missionOpen('range', ['starter']), false);
  assert.match(planProblem(fromMission('flight'), 'arcade')!, /Arcade mission/);
  for (const id of activities) {
    const { after, suited, rewards } = mission(id);
    if (after) assert.ok(arcadeMissions.includes(after), `${id} opens from an Arcade mission`);
    assert.ok(suited.every((archetype) => !missionBlocker(id, archetype)), `${id} suits only aircraft that can fly it`);
    if (id !== 'arc-practice' && arcadeMissions.includes(id)) {
      assert.equal(missionBlocker(id, 'trainer'), id === 'supply-run' ? 'needs a helicopter' : undefined, id);
      assert.ok(rewards.length, `${id} is scored`);
    }
  }
});

test('the catalog keeps mission picker order and accepts the same wire IDs', () => {
  assert.deepEqual(activities, ['flight', 'range', 'coast-flight', 'starter', 'strike', 'rotor-strike', 'outer-strike',
    'crew', 'escort', 'defense', 'endless', 'arc-practice', 'theater-strike', 'valley-run', 'close-support', 'search',
    'coast-escort', 'interdiction', 'intercept', 'supply-run', 'runtime-practice']);
  for (const id of activities) {
    const message = { v, type: 'plan', plan: fromMission(id) } satisfies ClientMessage;
    assert.deepEqual(readClientMessage(JSON.stringify(message)), message);
  }
  assert.equal(readClientMessage(JSON.stringify({ v, type: 'plan', plan: { mission: 'constructor', aircraft: ['trainer'] } })), null);
});

test('reward buckets pay kills up to the target count, each time threshold, and a first clear', () => {
  const { rewards } = missions.strike;
  assert.deepEqual(killPayout('strike', rewards, 1, 4), { id: 'strike/kills/1', kind: 'kills', credits: 10 });
  assert.equal(killPayout('strike', rewards, 5, 4), undefined, 'kills beyond every target pay nothing');
  assert.equal(killPayout('arc-practice', missions['arc-practice'].rewards, 1, 2), undefined);
  assert.equal(killPayout('endless', missions.endless.rewards, 24, 4)?.credits, 5);
  assert.equal(killPayout('endless', missions.endless.rewards, 25, 4), undefined);
  assert.deepEqual(completionPayouts('strike', rewards, 100).map(({ id, credits }) => [id, credits]),
    [['strike/time/150', 20], ['strike/clear', 60]]);
  assert.deepEqual(completionPayouts('strike', rewards, 80).map(({ id }) => id), ['strike/time/150', 'strike/time/90', 'strike/clear']);
  assert.deepEqual(completionPayouts('strike', rewards, 150).map(({ id }) => id), ['strike/clear'], 'a threshold is strict');
  assert.deepEqual(completionPayouts('endless', missions.endless.rewards, 30), [{ id: 'endless/clear', kind: 'clear', credits: 0 }],
    'a completion is recorded even without a clear bonus');
});

test('each mission launches on the same invite with its suggested aircraft once the crew has opened it', () => {
  const code = 'ABC1234567';
  const room = new Room(code, { mode: 'arcade' });
  const owned = ['kestrel', 'gunship', 'bomber', 'swift', 'bulwark'] as const;
  const cleared = Object.fromEntries(arcadeMissions.map((id) => [id, 60]));
  room.join('host');
  room.setProfile('host', 'pilot', { balance: 0, owned: [...owned], cleared });
  const send = (message: Extract<ClientMessage, { type: 'plan' | 'claim' | 'ready' | 'launch' | 'briefing' }>) =>
    assert.equal(room.handle('host', message, 0), undefined);
  const flown: Activity[] = ['starter', 'rotor-strike', 'escort', 'defense', 'endless', 'arc-practice', 'outer-strike', 'crew', 'starter'];
  for (const [run, id] of flown.entries()) {
    const plan = withMission(room.plan, id, 'arcade', owned);
    assert.equal(planProblem(plan, 'arcade', { owned, cleared: arcadeMissions }), undefined);
    if (mission(id).after) assert.match(planProblem(plan, 'arcade', { owned, cleared: [] })!, /completed/);
    assert.deepEqual(plan.aircraft, fromMission(id).aircraft);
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

test('Outer Island armor changes with difficulty and the finite mission reaches completion', () => {
  const activity = 'outer-strike';
  const kills: string[] = [];
  const range = new StrikeRange(activity, 'standard', 0, { kill: () => kills.push('kill'), complete: () => kills.push('complete') });
  const hard = new StrikeRange(activity, 'hard');
  const relaxed = new StrikeRange(activity, 'relaxed');
  const [scout, shield, vault] = missions[activity].targets;
  const shotPosition = ({ position: [x, , z] }: typeof shield | typeof scout | typeof vault): Vec3 => [x, 2, z + 38];
  const shieldHealth = (strike: StrikeRange) => strike.snapshot(null).targets[1].health;
  for (const strike of [range, hard, relaxed]) testFire(strike, activity, shotPosition(shield), 'trainer', 1);
  assert.deepEqual([relaxed, range, hard].map(shieldHealth), [67, 70, 72]);
  testFire(hard, activity, shotPosition(shield), 'swift', 1, 20);
  assert.equal(shieldHealth(hard), 52, 'Arc rounds bypass the live shield even on Hard');
  testFire(range, activity, shotPosition(scout), 'swift', 2, 20);
  testFire(range, activity, shotPosition(shield), 'swift', 4, 40);
  testFire(range, activity, shotPosition(vault), 'swift', 6, 80);
  assert.equal(range.snapshot(null).targets[2].health, 60, 'The shell deflects half the incoming gun damage');
  testFire(range, activity, shotPosition(vault), 'swift', 3, 140);
  assert.equal(range.snapshot(null).complete, true);
  assert.deepEqual(kills, ['kill', 'kill', 'kill', 'complete']);
});

test('Arc practice provides unlimited rounds and replenishes its shield target', () => {
  const activity = 'arc-practice';
  const range = new StrikeRange(activity);
  const { position: [x, , z], health } = missions[activity].targets[0];
  const ammo = loadWeapons(aircraftDefinitions.swift.weaponMounts, activity);
  assert.equal(ammo.gun, null);
  assert.equal(ammo.bomb, 0);
  testFire(range, activity, [x, 2, z + 38], 'swift', 4);
  assert.equal(range.snapshot(null).targets[0].health, 0);
  for (let tick = 41; tick <= 130; tick++) range.step(tick);
  assert.equal(range.snapshot(null).targets[0].health, health);
  assert.equal(range.snapshot(null).complete, false);
});
