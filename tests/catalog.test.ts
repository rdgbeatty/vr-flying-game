import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftDefinitions, archetypes } from '../src/shared/aircraft.ts';
import { Room } from '../src/server/room.ts';
import { loadWeapons, StrikeRange } from '../src/server/strike.ts';
import { maps } from '../src/shared/maps.ts';
import { fromSortie, ownedSorties, planProblem, withMission } from '../src/shared/missions/plan.ts';
import { PROTOCOL_VERSION as v, type ClientMessage } from '../src/shared/protocol.ts';
import type { Sortie } from '../src/shared/progression.ts';
import type { StrikeActivity } from '../src/shared/strike.ts';
import { orientationFromEuler, type Vec3 } from '../src/shared/flight-math.ts';
import { presets } from './rooms.ts';
import {
  missionAccepts, missionBlocker, missions, missionTargets, sortieCatalog, spawnPoints, startingRounds,
} from '../src/shared/missions/catalog.ts';
import { activities } from '../src/shared/strike.ts';
import { weapons } from '../src/shared/weapons.ts';

test('missions state requirements, not aircraft', () => {
  assert.equal(missionBlocker('crew', 'trainer'), 'needs a gunner station');
  assert.equal(missionBlocker('defense', 'fortress'), 'needs a bomb mount');
  assert.equal(missionBlocker('defense', 'bulwark'), undefined);
  assert.ok(missionAccepts('strike', ['helicopter', 'bomber']), 'different aircraft can fly together');
  assert.equal(missionBlocker('arc-practice', 'trainer'), 'needs the Arc repeater');
  assert.ok(missionAccepts('arc-practice', ['swift']));
  assert.equal(missionAccepts('defense', ['bomber', 'bomber']), false, 'the defense objective follows one aircraft');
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
  assert.equal(missionTargets('strike', sortieCatalog.starter.targetCount).length, 2);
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

test('each advanced arcade unlock provides compatible equipment and relaunches on the same invite', () => {
  const code = 'ABC1234567';
  const room = new Room(code, { mode: 'arcade' });
  const owned = ['kestrel', 'gunship', 'bomber', 'swift'] as const;
  assert.deepEqual(ownedSorties([]), ['starter']);
  room.join('host');
  room.setProfile('host', 'pilot', { balance: 0, owned: [...owned] });
  const send = (message: Extract<ClientMessage, { type: 'plan' | 'claim' | 'ready' | 'launch' | 'briefing' }>) =>
    assert.equal(room.handle('host', message, 0), undefined);
  const sorties: Sortie[] = ['starter', 'kestrel', 'convoy', 'bomber', 'endless', 'arc-practice', 'outer-strike', 'starter'];
  for (const [run, sortie] of sorties.entries()) {
    const plan = withMission(room.plan, sortie, 'arcade', owned);
    assert.equal(planProblem(plan, 'arcade', owned), undefined);
    if (sortie !== 'starter') assert.ok(planProblem(plan, 'arcade', []));
    assert.deepEqual(plan.aircraft, fromSortie(sortie).aircraft);
    send({ v, type: 'plan', plan });
    send({ v, type: 'claim', seat: 'blue/pilot' });
    send({ v, type: 'ready', ready: true });
    send({ v, type: 'launch' });
    const snapshot = room.snapshot();
    assert.equal(snapshot.code, code);
    assert.equal(snapshot.strike?.run, run);
    if (sortie === 'bomber') assert.equal(snapshot.aircraft[0].weapons?.bomb, 1, 'mission payload comes with the aircraft');
    if (sortie === 'outer-strike') assert.ok(Math.hypot(...snapshot.aircraft[0].velocity) > 60);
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

test('Outer Island armor changes with difficulty and the finite sortie reaches completion', () => {
  const activity = 'outer-strike';
  const kills: [string, boolean][] = [];
  const range = new StrikeRange(activity, 'standard', (id, completed) => kills.push([id, completed]));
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
  assert.deepEqual(kills, [['scout', false], ['shield', false], ['vault', true]]);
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
