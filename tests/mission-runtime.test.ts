import assert from 'node:assert/strict';
import test from 'node:test';
import { ScriptedObjective, type HealthCursor } from '../src/server/objectives/scripted.ts';
import type { ObjectiveHost, Target } from '../src/server/objectives/objective.ts';
import { practiceScript } from '../src/server/mission-runtime/script.ts';
import { practiceTheater as data } from '../src/shared/missions/theater/practice.ts';
import { northFieldRaidScript } from '../src/server/mission-runtime/scripts/theater-strike.ts';
import { northFieldRaid, strikeSites } from '../src/shared/missions/theater/theater-strike.ts';
import { MapModel } from '../src/client/map-model.ts';
import { theaterTargets } from '../src/client/theater-targets.ts';
import { killPayout, objectivePayout, type RewardBucket } from '../src/shared/rewards.ts';
import { openLocalProfiles } from '../src/server/local-profiles.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import type { FlightPose } from '../src/shared/flight-state.ts';
import { maps } from '../src/shared/maps.ts';
import { loadWeapons, StrikeRange } from '../src/server/strike.ts';
import { fromMission, planProblem } from '../src/shared/missions/plan.ts';
import { RoomServer } from '../src/server/room-server.ts';
import { PROTOCOL_VERSION as v, type ClientMessage, type ServerMessage, type Snapshot } from '../src/shared/protocol.ts';
import { Terrain } from '../src/shared/terrain/index.ts';

const activity = 'runtime-practice';
const pose: FlightPose = { position: [0, 42, 180], orientation: [0, 0, 0, 1], velocity: [0, 0, 0], throttle: 0, assist: true };

test('practice timeline replays zone entry, destruction, route progress and a timed wait tick for tick', () => {
  const targets: Target[] = data.units.map(definition => ({ definition, health: definition.health,
    position: [...definition.position], renewAt: 0, nextShot: 0 }));
  let finished = false, score = 0;
  const awards: string[] = [];
  const host: ObjectiveHost = {
    targets, complete: () => { finished = true; }, achieve: id => awards.push(id), addScore: points => { score += points; },
    clearDrops() {}, holdDrops() {}, fireAtLead() {},
  };
  const heightAt = (x: number, z: number) => (x + z) / 100;
  const script = new ScriptedObjective(data, practiceScript, host, { heightAt, segmentBlocked: () => false });
  const run = (start: number) => {
    finished = false;
    score = 0;
    awards.length = 0;
    const history = [];
    let thresholdTick = -1;
    for (let tick = 0; tick < 1000 && !finished; tick++) {
      if (tick === 12) for (const target of targets.slice(0, 2)) target.health = 0;
      script.step(host, { tick: start + tick, lead: pose, wingman: tick === 6 ? { ...pose, position: data.zones.entrance.center } : undefined,
        finished, pilotPresent: true });
      const state = script.snapshot().theater;
      if (tick === 0) {
        assert.equal(state.positions.length, 30);
        assert.equal(state.groups.length, 6);
        script.complete();
        assert.equal(finished, false, 'cannot bypass primary objectives');
      }
      assert.equal(state.stage, tick < 6 ? 'ingress' : tick < 12 ? 'strike' : 'convoy');
      assert.deepEqual(state.waypoints, data.stages[state.stage].waypoints);
      if (tick >= 12) assert.ok(!state.groups.includes('patrol'));
      const truck = targets[50].position;
      assert.equal(truck[1], heightAt(truck[0], truck[2]));
      assert.equal(targets[2].position[1], heightAt(targets[2].position[0], targets[2].position[2]));
      if (tick === 1) {
        assert.equal(targets[50].position[2] - targets[51].position[2], -12);
        assert.ok(targets[70].position[1] > 62, 'air route follows altitude');
      }
      if (thresholdTick < 0 && script.progress('column') >= 0.3) thresholdTick = tick;
      if (finished) assert.equal(tick, thresholdTick + 3);
      history.push(state);
    }
    assert.equal(finished, true);
    assert.equal(score, 25);
    assert.deepEqual(awards, ['bonus', 'relay', 'convoy']);
    return history;
  };
  const first = run(0);
  script.restart();
  assert.deepEqual(run(22000), first);
});

test('practice is excluded from Arcade and the abort zone fails the run', () => {
  assert.ok(planProblem(fromMission(activity), 'arcade'));
  const strike = new StrikeRange(activity);
  strike.step(1, true, { ...pose, position: data.zones.abort.center });
  assert.equal(strike.failed, true);
  assert.equal(strike.ended, false);
  strike.restart();
  strike.step(2, true, pose);
  assert.equal(strike.failed, false);
  assert.equal(strike.snapshot(null).theater?.stage, 'ingress');
});

test('theater ground units spawn at terrain height and air units keep their altitude', () => {
  const terrain = new Terrain({ extent: 1024, seaLevel: 0, elevation: (x, z) => 25 + (x + z) / 100 });
  const heightAt = terrain.heightAt.bind(terrain);
  const strike = new StrikeRange(activity, 'standard', 0, undefined, terrain);
  strike.step(1, true, pose);
  const snapshot = strike.snapshot(null);
  const targets = theaterTargets(snapshot, data, heightAt);

  const [movingIndex, x, y, z] = snapshot.theater!.positions.find(([i]) => data.units[i].kind === 'vehicle')!;
  assert.ok(heightAt(x, z) > 0);
  assert.equal(y, heightAt(x, z));
  assert.equal(targets[movingIndex].active, true);
  assert.deepEqual(targets[movingIndex].position, [x, y, z]);

  const [relayX, , relayZ] = data.units[0].position;
  assert.equal(targets[0].active, true);
  assert.deepEqual(targets[0].position, [relayX, heightAt(relayX, relayZ), relayZ]);
  const airIndex = data.units.findIndex(unit => unit.kind === 'air');
  assert.deepEqual(targets[airIndex].position, data.units[airIndex].position);
});

test('static health travels once per connection, survives late join, and resets on retry', () => {
  const strike = new StrikeRange(activity);
  const heightAt = maps.island.terrain.heightAt.bind(maps.island.terrain);
  const cursor: HealthCursor = { health: [] };
  strike.step(1, true, pose);
  const first = strike.snapshot(null, cursor);
  const initial = theaterTargets(first, data, heightAt);
  assert.deepEqual(first.targets, []);
  assert.deepEqual(first.theater!.health, []);
  assert.equal(first.theater!.positions.length, 30);
  assert.equal(initial.filter(t => t.active).length, 81);
  const mount = aircraftDefinitions.trainer.weaponMounts!;
  const ammo = loadWeapons(mount, activity);
  const [x, , z] = data.units[0].position;
  strike.fire('gun', 'blue', { ...pose, position: [x, 2, z + 30] }, mount, ammo, 2);
  for (let tick = 2; tick <= 14; tick++) strike.step(tick, true, pose);
  const hit = strike.snapshot(null, cursor);
  assert.equal(hit.theater!.health.length, 1);
  const hp = hit.theater!.health[0][1];
  assert.ok(hp < data.units[0].health);
  const hitTargets = theaterTargets(hit, data, heightAt, { ...first, targets: initial });
  const late = strike.snapshot(null, { health: [] });
  assert.deepEqual(theaterTargets(late, data, heightAt), hitTargets);
  const next = strike.snapshot(null, cursor);
  assert.deepEqual(next.theater!.health, []);
  assert.equal(theaterTargets(next, data, heightAt, { ...hit, targets: hitTargets })[0].health, hp);
  strike.restart();
  strike.step(200, true, pose);
  const reset = strike.snapshot(null, cursor);
  assert.equal(theaterTargets(reset, data, heightAt, { ...hit, targets: hitTargets })[0].health, data.units[0].health);
});

test('North Field counts apron targets through health deltas and completion leaves its surviving guns optional', () => {
  const data = northFieldRaid;
  const targets: Target[] = data.units.map(definition => ({ definition, health: definition.health,
    position: [...definition.position], renewAt: 0, nextShot: 0 }));
  let complete = false;
  const host: ObjectiveHost = { targets, complete() { complete = true; }, achieve() {}, addScore() {}, clearDrops() {}, holdDrops() {},
    fireAtLead() {} };
  const objective = new ScriptedObjective(data, northFieldRaidScript, host, { heightAt: () => 0, segmentBlocked: () => false });
  const map = new MapModel();
  const cursor: HealthCursor = { health: [] };
  const [x, , z] = strikeSites.airfield.position;
  const snapshot = { phase: 'flying', plan: fromMission('north-field-raid'),
    aircraft: [{ id: 'blue', position: [x, 300, z], orientation: pose.orientation }] } as Snapshot;
  let previous: Snapshot['strike'];
  let tick = 0;
  const advance = () => {
    objective.step(host, { tick: ++tick, lead: pose, finished: false, pilotPresent: true });
    const strike: NonNullable<Snapshot['strike']> = { activity: 'north-field-raid', owner: null, run: 0, score: 0, complete: false,
      targets: [], drops: [], events: [], ...objective.snapshot(cursor) };
    strike.targets = theaterTargets(strike, data, () => 0, previous);
    previous = strike;
    return map.update({ ...snapshot, strike }, 'blue');
  };
  const apron = targets.filter((_, index) => data.units[index].group === 'airfield');
  const guns = targets.filter((_, index) => data.units[index].group === 'airfield-aa');
  const at = (contents: ReturnType<MapModel['update']>, { position }: Target) =>
    contents.units.find(unit => unit.x === position[0] && unit.z === position[2]);

  const arrival = advance();
  assert.equal(arrival.pilotObjective, 'TARGETS LEFT 8 · NORTH FIELD');
  assert.equal(arrival.targetsLeft, 8, 'the Needles battery is a bonus, so its guns do not count');
  assert.equal(at(arrival, apron[0])?.optional, false);
  assert.equal(at(arrival, guns[0])?.optional, true);
  guns[0].health = guns[1].health = 0;
  assert.equal(advance().waypoint?.objective, 'aircraft and fuel · 8 left');
  for (const target of apron.slice(0, 3)) target.health = 0;
  assert.equal(advance().waypoint?.objective, 'aircraft and fuel · 5 left');
  assert.equal(advance().waypoint?.objective, 'aircraft and fuel · 5 left', 'a missing delta keeps the count');
  for (const target of apron) target.health = 0;
  const cleared = advance();
  assert.equal(cleared.sites.find(site => site.id === 'airfield')?.destroyed, true);
  assert.equal(at(cleared, guns[2])?.alive, true);
  assert.ok(complete, 'the apron is the raid\'s only primary');
  assert.deepEqual(new MapModel().update({ ...snapshot, strike: previous }, 'blue').sites, cleared.sites);
});

test('a blocked transport skips snapshots until it can send again', t => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const rooms = new RoomServer();
  let writable = false;
  const received: ServerMessage[] = [];
  const host = rooms.connect(message => received.push(JSON.parse(message)), false, () => writable);
  const send = (message: ClientMessage) => host.receive(JSON.stringify(message));
  send({ v, type: 'create', mode: 'sandbox' });
  send({ v, type: 'plan', plan: fromMission(activity) });
  send({ v, type: 'claim', seat: 'blue/pilot' });
  send({ v, type: 'ready', ready: true });
  send({ v, type: 'launch' });
  now += 100;
  rooms.advance();
  assert.equal(received.some(entry => entry.type === 'snapshot'), false);
  writable = true;
  now += 100;
  rooms.advance();
  const snapshot = received.find(entry => entry.type === 'snapshot');
  assert.equal(snapshot?.phase, 'flying');
  assert.equal(snapshot?.strike?.theater?.positions.length, 30);
});

test('primary and secondary rewards persist once per profile and mission across replays', () => {
  const rewards: RewardBucket[] = [{ kind: 'objective', amounts: { relay: 9, bonus: 3 } },
    { kind: 'kills', perTarget: { 'relay-0': 2 } }];
  const store = openLocalProfiles(':memory:');
  try {
    for (const profile of ['pilot', 'wing']) store.profiles.create(profile);
    const awards = ['pilot', 'wing'].flatMap(profile => ['relay', 'bonus'].map(id => {
      const payout = objectivePayout(activity, rewards, id)!;
      assert.equal(payout.id, activity + '/objective/' + id);
      return { ...payout, profile, id: profile + '/' + payout.id };
    }));
    assert.equal(store.profiles.award(awards).paid.length, 4);
    assert.equal(store.profiles.award(awards).paid.length, 0);
    assert.equal(store.profiles.get('pilot')?.balance, 12);
    assert.equal(store.profiles.get('wing')?.balance, 12);
    assert.equal(killPayout(activity, rewards, 1, 80, 'relay-0')?.credits, 2);
    assert.equal(killPayout(activity, rewards, 2, 80, 'other'), undefined);
  } finally { store.close(); }
});
