import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScriptedObjective } from '../src/server/objectives/scripted.ts';
import { StrikeRange } from '../src/server/strike.ts';
import { path } from '../src/server/mission-runtime/behaviors.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { SIM_HZ } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { mission, missionBlocker } from '../src/shared/missions/catalog.ts';
import { escortWaves } from '../src/shared/missions/escort.ts';
import { coastAmbushes, veteranAmbushes } from '../src/shared/missions/theater/coast-escort.ts';
import { interdictionColumns, interdictionLeadCount } from '../src/shared/missions/theater/interdiction.ts';
import { interceptWaves } from '../src/shared/missions/theater/intercept.ts';
import { deliveryTicks, supplyStops } from '../src/shared/missions/theater/supply-run.ts';
import type { StrikeActivity } from '../src/shared/strike.ts';
import { flyingRoom } from './rooms.ts';

function sortie(id: StrikeActivity) {
  const definition = mission(id);
  const rewards: string[] = [];
  const range = new StrikeRange(id, 0,
    { kill() {}, objective: objective => rewards.push(objective), complete: () => rewards.push('clear') });
  const targets = range['targets'];
  const snapshot = () => range.snapshot(null);
  const crew = (archetype: 'trainer' | 'helicopter', position: Vec3) => {
    const room = flyingRoom('0123456789', archetype === 'trainer' ? 'separate' : 'rotary');
    const state = room['aircraft'].get('blue')!.state;
    state.position = [...position];
    state.velocity = [0, 0, 0];
    return { spawn: { id: 'blue', archetype, position, heading: 0 }, config: aircraftDefinitions[archetype], state, health: 100 };
  };
  let tick = 0;
  const step = (pilot?: ReturnType<typeof crew>) => range.step(++tick, true, pilot?.state, pilot?.spawn.id, undefined, pilot ? [pilot] : []);
  const until = (condition: () => boolean, seconds = 21 * 60) => {
    const limit = tick + seconds * SIM_HZ;
    while (!condition() && !range['finished'] && tick < limit) step();
    assert.ok(condition(), `${id} stopped at tick ${tick}`);
  };
  const damage = (index: number, amount: number) => range['damage'](targets[index], amount, 'blue', tick);
  const kill = (index: number) => damage(index, targets[index].health);
  const asset = () => snapshot().theater!.assets![0];
  /** The objective is lost. The crew goes back to a checkpoint (ADR 96), so the snapshot doesn't call the mission failed. */
  const lost = () => range.failed;
  return { definition, targets, range, lost, snapshot, rewards, crew, step, until, damage, kill, asset, elapsed: () => tick / SIM_HZ };
}

for (const id of ['coast-escort', 'escort'] as const) {
  test(`${id} lets the crew destroy each ambush on the approach before it can attack`, () => {
    const { definition, targets, range, snapshot, rewards, until, step, kill, asset, elapsed } = sortie(id);
    const data = definition.theater!;
    for (const group of id === 'escort' ? escortWaves.map(wave => wave.id) : coastAmbushes.map(ambush => ambush.id)) {
      const progress = () => snapshot().theater!.groups.includes(group);
      until(progress);
      const indices = targets.flatMap((_, index) => data.units[index].group === group ? [index] : []);
      const spawnDistance = (index: number) => {
        const [, x, y, z] = asset();
        const [a, b, c] = targets[index].position;
        return Math.hypot(x - a, y - b, z - c);
      };
      if (id === 'coast-escort') assert.ok(spawnDistance(indices[0]) >= 2000 && spawnDistance(indices[0]) <= 4000, group);
      const startingPosition = [...targets[indices[0]].position];
      for (let i = 0; i < 15; i++) step();
      assert.notDeepEqual(targets[indices[0]].position, startingPosition);
      for (const index of indices) {
        assert.ok(spawnDistance(index) > data.units[index].attack!.range, targets[index].definition.id);
        kill(index);
      }
      assert.equal(asset()[0], 100);
    }
    until(() => range['finished']);
    assert.equal(snapshot().complete, true);
    assert.equal(asset()[0], 100);
    assert.ok(!snapshot().events.some(event => event.kind === 'asset-fire'));
    assert.deepEqual(rewards, ['rescued', 'clear']);
    // The convoy's drive sets the time, and has to leave some for the 14-minute challenge.
    if (id === 'coast-escort') assert.ok(elapsed() >= 600 && elapsed() < 840);
  });

  test(`${id} fails when unopposed scouts destroy the convoy`, () => {
    const { range, snapshot, until, asset, lost } = sortie(id);
    until(() => range['finished']);
    assert.equal(asset()[0], 0);
    assert.equal(snapshot().complete, false);
    assert.equal(lost(), true);
  });
}

const escorts = [['coast-escort', coastAmbushes], ['veteran-coast-escort', veteranAmbushes]] as const;
const ambushed = (id: (typeof escorts)[number][0]) => {
  const flight = sortie(id), { definition, targets, snapshot, step, until, kill } = flight;
  const out = (group: string) => snapshot().theater!.groups.includes(group);
  return { ...flight, out, sprung: (group: string) => until(() => out(group)),
    saved: () => snapshot().theater!.checkpoint?.[0],
    beat: (group: string) => {
      targets.forEach((_, index) => { if (definition.theater!.units[index].group === group) kill(index); });
      step();
    } };
};

test('Hollow Coast escort sends one ambush at a time, with time to meet each on the road', () => {
  for (const [id, ambushes] of escorts) {
    ambushes.forEach(({ id: group }, number) => {
      const { sprung, beat, until, asset, lost, elapsed, out } = ambushed(id);
      for (const { id: before } of ambushes.slice(0, number)) { sprung(before); beat(before); }
      sprung(group);
      const set = elapsed();
      if (!number) assert.ok(set < 30, `${id}: the first sets out after ${set.toFixed(0)} s`);
      until(() => asset()[0] < 100);
      const warning = elapsed() - set;
      assert.ok(warning > 100, `${id}: ${group} fires after ${warning.toFixed(0)} s`);
      // Left alone, it destroys the convoy, and nothing else joins in.
      until(lost);
      assert.ok(ambushes.slice(number + 1).every((later) => !out(later.id)), `${id}: ${group} is alone on the road`);
    });
  }
});

test('Hollow Coast escort repairs the convoy and saves after each beaten ambush', () => {
  for (const [id, ambushes] of escorts) {
    const { range, snapshot, sprung, beat, until, asset, saved, out, step } = ambushed(id);
    const convoy = range['objective'] as ScriptedObjective;
    let last = -1;
    ambushes.forEach(({ id: group }, number) => {
      sprung(group);
      convoy.damageAsset('convoy', asset()[0] - 70);
      beat(group);
      assert.equal(asset()[0], 100, `${id}: ${group}`);
      assert.ok(saved()! > last, `${id}: a checkpoint after ${group}`);
      last = saved()!;
      assert.equal(range.protectedShare, 0.7, 'the bonus remembers the damage');
      if (number !== 1) return;
      // Hurt again, and then back to the checkpoint: whole, with the later ambushes still to come.
      const back = range.save();
      sprung(ambushes[2].id);
      convoy.damageAsset('convoy', 20);
      back();
      assert.equal(asset()[0], 100);
      assert.ok(!out(ambushes[2].id) && saved() === last);
      // A repair comes only with a beaten ambush.
      convoy.damageAsset('convoy', 10);
      step();
      assert.equal(asset()[0], 90);
    });
    until(() => range['finished']);
    assert.equal(snapshot().complete, true);
  }
});

test('Hollow Coast escort gives a crew that has fallen behind a pause, and waits for it at the camp', () => {
  for (const [id, ambushes] of escorts) {
    const { range, snapshot, sprung, beat, until, out, elapsed } = ambushed(id);
    const convoy = range['objective'] as ScriptedObjective;
    sprung(ambushes[0].id);
    // The crew shields the convoy but takes the whole drive over the first ambush.
    until(() => { convoy.repairAsset('convoy'); return convoy.assetProgress('convoy') >= 1; });
    for (const [number, { id: group }] of ambushes.entries()) {
      assert.ok(ambushes.slice(number + 1).every((later) => !out(later.id)));
      assert.equal(snapshot().theater!.stage, 'secure');
      beat(group);
      const from = elapsed(), next = ambushes[number + 1];
      if (!next) break;
      sprung(next.id);
      assert.ok(Math.abs(elapsed() - from - 20) < 1, `${id}: ${next.id} after ${(elapsed() - from).toFixed(1)} s`);
    }
    assert.equal(snapshot().complete, true);
  }
});

test('interdiction requires stopping the lead three or destroying eight vehicles in each column', () => {
  for (const kills of [[0, 1, 2], [3, 4, 5, 6, 7, 8, 9, 10]]) {
    const { step, kill, snapshot, rewards, targets } = sortie('interdiction');
    step();
    for (const index of kills) kill(index);
    step();
    assert.equal(snapshot().complete, false);
    assert.equal(snapshot().theater!.stage, 'reserve-approach');
    const reserve = targets.flatMap((target, index) => target.definition.id.startsWith('reserve-') ? [index] : []);
    for (const index of kills) kill(reserve[index]);
    step();
    assert.equal(snapshot().complete, true);
    assert.deepEqual(rewards, ['stopped', 'clear']);
  }
});

test('interdiction fails if the column reaches North Field, via the covered bridge and Needles', () => {
  const { definition, range, snapshot, until, elapsed, lost } = sortie('interdiction');
  const terrain = maps['hollow-coast'].terrain;
  const data = definition.theater!;
  const bridge = data.stages.bridge.waypoints[0].position;
  assert.equal(terrain.obstacleAt([bridge[0], bridge[1] + 2.5, bridge[2]]), undefined);
  assert.ok(terrain.segmentBlocked([bridge[0], bridge[1] + 40, bridge[2]], [bridge[0], bridge[1] + 2.5, bridge[2]]));
  const motion = path(data.routes.north, 13, 0, false);
  const probe: Vec3 = [0, 0, 0];
  for (let tick = 0, distance = 0; distance < 1; tick += 3) {
    distance = motion(tick, probe);
    probe[1] = terrain.heightAt(probe[0], probe[2]) + 2.5;
    assert.equal(terrain.obstacleAt(probe), undefined, probe.join(','));
  }
  until(() => range['finished']);
  assert.equal(lost(), true);
  assert.ok(elapsed() >= 600 && elapsed() <= 1200);
});

test('interdiction also fails if the reserve column reaches North Field', () => {
  const { step, kill, range, until, snapshot, lost } = sortie('interdiction');
  step();
  for (let i = 0; i < interdictionLeadCount; i++) kill(i);
  step();
  until(() => range['finished']);
  assert.equal(snapshot().complete, false);
  assert.equal(lost(), true);
});

test('intercept clears after four waves and escort drones fire on nearby aircraft', () => {
  const { definition, targets, range, crew, step, until, snapshot, kill, asset, rewards, elapsed } = sortie('intercept');
  for (const wave of interceptWaves) {
    until(() => snapshot().theater!.groups.includes(wave));
    const bomberIndices = definition.theater!.units.flatMap((unit, index) => unit.group.startsWith(wave) && unit.model === 'bomber' ? [index] : []);
    if (wave === interceptWaves[0]) {
      const drone = targets.find(target => target.definition.id === wave + '-drone-1')!;
      const [x, y, z] = drone.position;
      const pilot = crew('trainer', [x, y, z - 145]);
      step(pilot);
      assert.ok(snapshot().events.some(event => event.kind === 'incoming' && event.aircraftId === 'blue'));
      for (let tick = 0; tick < 20; tick++) step(pilot);
      assert.ok(pilot.health < 100);
    }
    for (const index of bomberIndices) kill(index);
    step();
    assert.ok(!snapshot().theater!.groups.includes(wave));
  }
  assert.equal(snapshot().complete, true);
  assert.equal(range.failed, false);
  assert.equal(asset()[0], 100);
  assert.deepEqual(rewards, [...interceptWaves, 'clear']);
  assert.ok(elapsed() >= 600 && elapsed() <= 1200);
});

test('a bomber that reaches Gull Field damages it once and despawns, and further leaks fail intercept', () => {
  const { definition, range, until, asset, snapshot, lost } = sortie('intercept');
  const terrain = maps[definition.map].terrain;
  for (const points of Object.values(definition.theater!.routes)) {
    points.slice(1).forEach((point, index) => assert.equal(terrain.segmentBlocked(points[index], point), false));
  }
  until(() => asset()[0] === 75);
  assert.ok(!snapshot().theater!.groups.includes('wave-1-bomber-1'));
  until(() => asset()[0] === 25);
  until(() => range['finished']);
  assert.equal(asset()[0], 0);
  assert.equal(lost(), true);
});

test('supply run stages five helicopter deliveries and requires five continuous seconds on the ground', () => {
  assert.equal(missionBlocker('supply-run', 'trainer'), 'needs a helicopter');
  assert.equal(missionBlocker('supply-run', 'helicopter'), undefined);
  const { crew, step, snapshot, definition, rewards, kill, targets } = sortie('supply-run');
  const data = definition.theater!;
  const pilot = crew('helicopter', [0, 1000, 0]);
  assert.equal(pilot.state.model, 'rotary-wing');
  step(pilot);
  const terrain = maps[definition.map].terrain;
  for (const [index, stop] of supplyStops.entries()) {
    assert.equal(snapshot().theater!.stage, stop);
    if (index < targets.length) kill(index); // The gunner clears the local battery before landing.
    const [x, y, z] = data.zones[stop].center;
    assert.equal(y, terrain.heightAt(x, z));
    assert.ok(terrain.normalAt(x, z)[1] > Math.cos(Math.PI / 18), stop);
    pilot.state.position = [x, y + 1.22, z];
    pilot.state.landed = true;
    for (let i = 0; i < deliveryTicks - 1; i++) step(pilot);
    assert.equal(snapshot().theater!.achieved.length, index);
    pilot.state.landed = false;
    step(pilot);
    pilot.state.landed = true;
    for (let i = 0; i < deliveryTicks - 1; i++) step(pilot);
    assert.equal(snapshot().theater!.achieved.length, index, 'lifting off resets the hold');
    step(pilot);
    assert.equal(snapshot().theater!.achieved.length, index + 1);
  }
  assert.equal(snapshot().complete, true);
  assert.deepEqual(rewards, [...supplyStops, 'clear']);
});

test('supply run has no time limit', () => {
  const { step, snapshot, lost } = sortie('supply-run');
  for (let tick = 0; tick <= 30 * 60 * SIM_HZ; tick++) step();
  assert.equal(lost(), false);
  assert.equal(snapshot().theater!.stage, supplyStops[0]);
});

/** Straight-line cruise, firing passes, and time on the ground for a solo crew on Standard. */
function timedRun(id: 'supply-run' | 'interdiction', attackLead = true) {
  const run = sortie(id);
  // The timing model abstracts evasive flying into firing passes, rather than taking live flak while stationary.
  run.range['host'].fireAA = undefined;
  const rotary = id === 'supply-run';
  const pilot = run.crew(rotary ? 'helicopter' : 'trainer', run.definition.spawn.position);
  const terrain = maps[run.definition.map].terrain;
  const position = pilot.state.position;
  const cruise = (rotary ? 35 : 44) / SIM_HZ;
  const loadDamage = 640;
  const servicePoints: Vec3[] = maps['hollow-coast'].servicePoints.flatMap(point =>
    point.friendly && point.kind === 'runway' ? [[point.runway.x, point.runway.surface, point.runway.z]] : []);
  const distanceTo = (point: Vec3) => Math.hypot(point[0] - position[0], point[2] - position[2]);
  const flyTo = (point: Vec3) => {
    const distance = distanceTo(point);
    const fraction = distance > cruise ? cruise / distance : 1;
    position[0] += (point[0] - position[0]) * fraction;
    position[2] += (point[2] - position[2]) * fraction;
    position[1] = terrain.heightAt(position[0], position[2]) + 150;
    return distance <= cruise;
  };
  let load = loadDamage;
  let rearm: { point: Vec3; ticks: number } | undefined;
  let firingTicks = 0, landingTicks = 0;
  let firingTarget: typeof run.targets[number] | undefined;
  let previousStage = '';
  run.step(pilot);
  let missionState = run.snapshot().theater!;
  while (!run.range['finished'] && run.elapsed() < 20 * 60) {
    if (missionState.stage !== previousStage) {
      previousStage = missionState.stage;
      landingTicks = 0;
    }
    if (pilot.state.model === 'rotary-wing') pilot.state.landed = false;
    const column = interdictionColumns.find(group => missionState.groups.includes(group));
    const targets = run.targets.filter(target => target.active && target.health > 0);
    const eligible = rotary ? targets : targets.filter(target => {
      if (!column || !target.definition.id.startsWith(column + '-')) return false;
      const lead = Number(target.definition.id.slice(column.length + 1)) <= interdictionLeadCount;
      return attackLead === lead;
    });
    const target = eligible.reduce<typeof eligible[number] | undefined>((nearest, next) =>
      !nearest || distanceTo(next.position) < distanceTo(nearest.position) ? next : nearest, undefined);
    if (target !== firingTarget) {
      firingTicks = 0;
      firingTarget = target;
    }
    if (rearm) {
      if (flyTo(rearm.point) && --rearm.ticks === 0) {
        load = loadDamage;
        rearm = undefined;
      }
    } else if (target && load === 0) {
      const point = servicePoints.reduce((a, b) => distanceTo(a) < distanceTo(b) ? a : b);
      rearm = { point, ticks: 90 * SIM_HZ };
      firingTicks = 0;
    } else if (target) {
      const damage = Math.min(load, target.health);
      const passTicks = (rotary ? 12 : 7) * SIM_HZ * damage / target.definition.health;
      if (distanceTo(target.position) > 450) flyTo(target.position);
      else if (++firingTicks >= passTicks) {
        load -= damage;
        run.damage(run.targets.indexOf(target), damage);
        firingTicks = 0;
      }
    } else if (pilot.state.model === 'rotary-wing') {
      const point = missionState.waypoints[0].position;
      if (flyTo(point) && ++landingTicks >= 40 * SIM_HZ) {
        position[1] = point[1] + 1.22;
        pilot.state.landed = true;
      }
    }
    const achievements = run.rewards.length;
    run.step(pilot);
    if (run.elapsed() % 1 === 0 || run.rewards.length !== achievements) {
      missionState = run.snapshot().theater!;
    }
  }
  assert.equal(run.snapshot().complete, true, `${id} did not clear in ${run.elapsed()} s (${missionState.stage}, ${position.join(", ")})`);
  return run.elapsed();
}

// ADR 65: a crew like the playtest's takes 10–15 minutes (`tests/mission-pacing.test.ts`); this efficient one is faster.
test('an efficient Kestrel crew completes Supply run in 8 to 15 minutes on Standard', t => {
  const seconds = timedRun('supply-run');
  t.diagnostic(`Supply run ${seconds.toFixed(1)} s`);
  assert.ok(seconds >= 480 && seconds <= 900);
});

test('an efficient crew clears both Interdiction columns in 8 to 15 minutes on Standard', t => {
  for (const attackLead of [true, false]) {
    const seconds = timedRun('interdiction', attackLead);
    t.diagnostic(`Interdiction (${attackLead ? 'lead three' : 'any eight'}) ${seconds.toFixed(1)} s`);
    assert.ok(seconds >= 480 && seconds <= 900);
  }
});
