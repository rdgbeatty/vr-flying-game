import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftDefinitions, archetypes } from '../src/shared/aircraft.ts';
import { layoutAircraft, layouts } from '../src/shared/layouts.ts';
import {
  missionAccepts, missionBlocker, missions, missionTargets, sortieCatalog, spawnPoints, startingRounds,
} from '../src/shared/missions/catalog.ts';
import { activities } from '../src/shared/strike.ts';
import { weapons } from '../src/shared/weapons.ts';

test('missions state requirements, not aircraft', () => {
  assert.equal(missionBlocker('crew', 'trainer'), 'needs a gunner station');
  assert.equal(missionBlocker('defense', 'fortress'), 'needs a bomb mount');
  assert.equal(missionBlocker('defense', 'tandem'), undefined);
  assert.ok(missionAccepts('strike', ['helicopter', 'bomber']), 'different aircraft can fly together');
  assert.equal(missionAccepts('defense', ['bomber', 'bomber']), false, 'the defense objective follows one aircraft');
  assert.equal(missionAccepts('flight', []), false);
  // Every aircraft can fly at least practice and one armed mission.
  for (const archetype of archetypes) {
    assert.ok(missionAccepts('flight', [archetype]));
    assert.ok(activities.some((id) => id !== 'flight' && missionAccepts(id, [archetype])), archetype);
  }
});

test('the original crew presets keep their missions and spawn points', () => {
  for (const [layout, activity] of [['separate', 'strike'], ['shared', 'crew'], ['fortress', 'escort'], ['bomber', 'defense'],
    ['bomber', 'endless'], ['rotary', 'rotor-strike']] as const) {
    assert.ok(missionAccepts(activity, layoutAircraft(layout)), `${layout} ${activity}`);
  }
  assert.deepEqual(spawnPoints('strike', ['trainer', 'trainer']), [[-81, 43, 55], [-45, 43, 55]]);
  assert.deepEqual(spawnPoints('flight', ['trainer', 'trainer']), [[-8, 282, 195], [8, 286, 195]]);
  assert.deepEqual(spawnPoints('flight', ['helicopter']), [[0, 94, 120]]);
  assert.deepEqual(spawnPoints('escort', ['fortress']), [[-75, 62, 145]]);
  assert.equal(Object.keys(layouts).length, 5);
});

test('loadouts, targets and weapons come from their catalogs', () => {
  assert.equal(startingRounds('full', 80), 80);
  assert.equal(startingRounds('unlimited', 80), null);
  assert.equal(startingRounds('none', 80), 0);
  assert.equal(startingRounds(1, 4), 1);
  assert.equal(missionTargets('strike', sortieCatalog.starter.targetCount).length, 2);
  assert.deepEqual(missions.crew.targets.map(({ health }) => health), [48, 48, 120, 120]);
  const tandem = aircraftDefinitions.tandem.crewMounts;
  assert.deepEqual(tandem.order, ['turret', 'pulse', 'glide']);
  assert.equal(tandem.pulse?.travelTicks, weapons.pulse.travelTicks);
  assert.deepEqual(aircraftDefinitions.fortress.crewMounts.order, ['turret', 'burst']);
  assert.equal(aircraftDefinitions.bomber.weaponMounts?.gun.ammo, weapons['fixed-gun'].ammo);
});

test('aircraft carry no mission data', () => {
  for (const definition of Object.values(aircraftDefinitions)) {
    assert.equal('route' in definition, false);
    assert.equal('bounds' in definition, false);
  }
});
