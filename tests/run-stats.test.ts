import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { openLocalRunArchive } from '../src/server/local-run-archive.ts';
import { exportRuns, missionRunLog, RUN_EXPORT_PATH, RunArchive } from '../src/server/run-archive.ts';
import { Room } from '../src/server/room.ts';
import { stepService } from '../src/server/service.ts';
import { loadCrew, loadWeapons, StrikeRange } from '../src/server/strike.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { SIM_HZ, STEP } from '../src/shared/flight.ts';
import { orientationFromEuler, type Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { strikePrimaries, strikeSites } from '../src/shared/missions/theater/theater-strike.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import type { RunSummary } from '../src/shared/run-stats.ts';
import { Terrain } from '../src/shared/terrain/index.ts';
import { plan } from './rooms.ts';

function setup(t: { after(cleanup: () => void): void }) {
  const summaries: RunSummary[] = [];
  const local = openLocalRunArchive(':memory:', summary => summaries.push(summary));
  t.after(local.close);
  return { archive: local.archive, summaries };
}

const now = (room: Room) => room.tick * STEP * 1000;

test('two-aircraft Theater strike traces an overflight, cross-site kill, partial service, a loss and Retry', (t) => {
  const { archive, summaries } = setup(t);
  const room = new Room('TEST000001', { archive, plan: plan('separate', 'theater-strike') });
  room.join('alpha', 0);
  room.join('wing', 0);
  room.begin(0);
  room.handle('alpha', { type: 'claim', seat: 'blue/pilot', v }, 0);
  room.handle('wing', { type: 'claim', seat: 'orange/pilot', v }, 0);
  const blue = room['aircraft'].get('blue')!;
  const orange = room['aircraft'].get('orange')!;
  const strike = room['strike']!;
  const stats = strike.stats!;
  const at = ([x, , z]: Vec3): Vec3 => [x, maps['hollow-coast'].terrain.heightAt(x, z) + 360, z];
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      room.step(now(room) + STEP * 1000);
      archive.advance(now(room));
    }
  };
  blue.state.position = at(strikeSites.depot.position);
  orange.state.position = at(strikeSites.yards.position);
  step(35);
  blue.state.position = at(strikeSites.table.position);
  step(35);

  const north = strike['targets'].find(target => target.definition.id.startsWith('airfield-aa-'))!;
  const origin = blue.state.position;
  const shot = stats.fire('blue', 'pilot', 'arcade-bomb', 10, origin, false);
  strike['damage'](north, 200, 'blue', room.tick, undefined, undefined, 10, shot);
  const impact = [...north.position] as Vec3;
  stats.impact(shot, impact);
  assert.equal(stats.header.players, 2);

  const field = maps['hollow-coast'].servicePoints.find(point => point.label === 'Gull Field')!;
  assert.equal(field.kind, 'runway');
  assert.equal(orange.state.model, 'fixed-wing');
  if (field.kind !== 'runway' || orange.state.model !== 'fixed-wing') throw Error('Expected fixed-wing service');
  orange.state.position = [field.runway.x, field.runway.surface, field.runway.z];
  orange.state.velocity = [0, 0, 0];
  orange.state.aero.onRunway = true;
  orange.health = 1;
  orange.weapons!.gun = 0;
  room.handle('wing', { v, type: 'idle', seq: 1 }, now(room));
  for (let i = 1; i <= 105; i++) {
    stats.clock(now(room) + i * STEP * 1000, room.tick + i);
    stepService(orange, [field], stats);
  }
  stats.clock(now(room) + 106 * STEP * 1000, room.tick + 106);
  stepService(orange, [], stats);
  const generation = orange.generation;
  room['loseAircraft'](orange, 'crash');
  step(5 * SIM_HZ + 4);
  assert.ok(orange.generation > generation);

  for (const target of strike['targets']) {
    const unit = target.definition as { group?: string };
    if (unit.group && strikePrimaries.includes(unit.group as typeof strikePrimaries[number])) target.health = 0;
  }
  step();
  assert.equal(room.phase, 'debrief');
  assert.equal(summaries[0].outcome, 'completed');
  assert.equal(summaries[0].objectives, 3);
  room.handle('alpha', { v, type: 'restart', seq: 2, run: 0 }, now(room));
  assert.equal(summaries.length, 1, 'Retry preserves a terminal outcome');
  assert.equal(strike.stats!.header.run, 1);
  step(5);
  room.handle('alpha', { v, type: 'restart', seq: 3, run: 1 }, now(room));
  step(5);
  room.close(now(room));
  room.close(now(room));
  archive.close(now(room));
  assert.deepEqual(summaries.map(summary => summary.outcome), ['completed', 'retried', 'room-closed']);
  assert.deepEqual(summaries[1].weapons, [], 'new attempts start with fresh totals');

  const run = archive.store.read(summaries[0].id)!;
  const samples = run.batches.flatMap(batch => batch.samples);
  const events = run.batches.flatMap(batch => batch.events);
  assert.deepEqual(new Set(samples.map(sample => sample.aircraft)), new Set(['blue', 'orange']));
  const visit = events.find(event => event.kind === 'site-enter' && event.site === 'depot')!;
  const kill = events.find(event => event.kind === 'kill')!;
  assert.ok(visit.ms < kill.ms && visit.tick < kill.tick);
  assert.equal(kill.site, 'airfield');
  assert.notDeepEqual(kill.position, kill.targetPosition);
  assert.equal(kill.target, north.definition.id);
  assert.equal(events.filter(event => event.kind === 'stage').length, 1);
  assert.ok(events.some(event => event.kind === 'objective' && event.id === 'airfield' && event.tick > kill.tick));
  const service = events.find(event => event.kind === 'service-end')!;
  assert.equal(service.site, 'Gull Field');
  assert.equal(service.complete, false);
  assert.equal(service.durationMs, 3500);
  assert.ok(service.amount && service.restored?.['fixed-gun']);
  const loss = events.find(event => event.kind === 'loss')!;
  assert.equal(loss.source, 'crash');
  assert.ok(events.some(event => event.kind === 'track-start' && event.aircraft === 'orange' && event.tick > loss.tick));
  assert.ok(Buffer.byteLength(JSON.stringify(missionRunLog(summaries[0]))) < 4096);
  assert.doesNotMatch(JSON.stringify(run), /alpha|wing|TEST000001/);
  if (process.env.FLIGHT_STATS_FIXTURE) writeFileSync(process.env.FLIGHT_STATS_FIXTURE, JSON.stringify(run));
});

test('real gun, bomb and glide impacts credit the firing seat and count multi-kills once toward accuracy', (t) => {
  const { archive } = setup(t);
  const definition = mission('theater-strike');
  const terrain = new Terrain({ extent: 1024, seaLevel: 0, elevation: () => 0 });
  const strike = new StrikeRange('theater-strike', 'standard', 0, undefined, terrain);
  const stats = strike.stats = archive.create({ id: crypto.randomUUID(), run: 0, mission: 'theater-strike',
    aircraft: ['bulwark'], players: 2, startedAt: Date.now() }, definition, 0, 0)!;
  const { weaponMounts, crewMounts, aimMount } = aircraftDefinitions.bulwark;
  const weapons = loadWeapons(weaponMounts!, 'theater-strike');
  const crew = loadCrew(crewMounts!);
  const pose = { position: [0, 5, 0] as Vec3, velocity: [0, 0, 0] as Vec3,
    orientation: orientationFromEuler(0, 0, 0), throttle: .5, assist: true };
  strike.step(1);
  const targets = strike['targets'];
  for (const target of targets) target.active = false;
  for (const [index, x, z] of [[0, 0, -32], [1, 3, -82], [2, -3, -82], [3, 0, -125]]) {
    Object.assign(targets[index], { active: true, health: 1, position: [x, 0, z] });
  }
  stats.clock(1000, 30);
  strike.fire('gun', 'blue', pose, weaponMounts!, weapons, 30);
  for (let tick = 31; tick < 44; tick++) strike.step(tick);
  assert.equal(targets[0].health, 0);
  // Released at 90 m/s and sinking 3.5 m/s from 5 m, a bomb falls for 0.9 s and lands among the targets 82 m out (ADR 62).
  strike.fire('bomb', 'blue', { ...pose, velocity: [0, -3.5, -90] }, weaponMounts!, weapons, 44);
  assert.doesNotMatch(JSON.stringify(strike.snapshot(null).drops), /"stats"/, 'flight snapshots carry no recording details');
  for (let tick = 45; tick < 81; tick++) strike.step(tick);
  assert.deepEqual(targets.slice(1, 3).map(target => target.health), [0, 0]);
  crew.weapon = 'glide';
  strike.updateLock('blue', pose, aimMount!, { yaw: 0, pitch: 0 }, crewMounts!, crew);
  assert.equal(crew.designation, targets[3].definition.id);
  strike.fireCrew('blue', pose, aimMount!, { yaw: 0, pitch: 0 }, crewMounts!, crew, 82, false);
  const glide = strike['glides'].get('blue')!;
  assert.ok(glide);
  strike['impactGlide'](glide, [0, 1, -125], 100);
  assert.equal(targets[3].health, 0);
  const summary = stats.finish('ended-by-host');
  assert.deepEqual(summary.weapons.map(({ role, weapon, fired, hits, kills }) => [role, weapon, fired, hits, kills]),
    [['pilot', weaponMounts!.gun.id, 1, 1, 1], ['pilot', 'arcade-bomb', 1, 1, 2], ['observer', 'glide-bomb', 1, 1, 1]]);
});

test('the archive retains interrupted batches, enforces owner export, and expires old runs', async (t) => {
  const { archive } = setup(t);
  const id = crypto.randomUUID();
  const old = crypto.randomUUID();
  const header = { id, run: 0, mission: 'theater-strike' as const, aircraft: ['trainer' as const], players: 1, startedAt: Date.now() };
  const definition = mission(header.mission);
  const stats = archive.create(header, definition, 0, 0)!;
  archive.advance(0);
  stats.clock(19_000, 570);
  stats.milestone('objective', 'table');
  archive.advance(30_000);

  const past = archive.create({ ...header, startedAt: Date.now() - 31 * 86_400_000, id: old }, definition, 31_000, 0)!;
  past.finish('room-closed');
  archive.advance(31_000);
  const restarted = new RunArchive(archive.store, () => assert.fail('Restart must not emit a second event'));
  restarted.advance(31_000);
  assert.equal(restarted.store.read(old), undefined);
  const url = 'https://example.test' + RUN_EXPORT_PATH + '/' + id;
  assert.equal((await exportRuns(new Request(url), 'test-token', restarted.store)).status, 401);
  assert.equal((await exportRuns(new Request(url), undefined, restarted.store)).status, 404);
  const result = await exportRuns(new Request(url, { headers: { Authorization: 'Bearer test-token' } }), 'test-token', restarted.store);
  assert.equal(result.status, 200);
  const run = await result.json() as ReturnType<typeof restarted.store.read>;
  assert.equal(run?.status, 'interrupted');
  assert.equal(run?.throughMs, 19_000);
  assert.equal(run?.batches[0].events[0].id, 'table');
});

test('the mission-run summary stays below 4 KB with populated aircraft and weapon counters', () => {
  const weaponIds = ['fixed-gun', 'arcade-bomb', 'nose-turret', 'seeker', 'glide-bomb', 'burst-cannon'] as const;
  const count = 99_999_999;
  const aircraft = ['blue', 'orange'];
  const units = { air: count, bunker: count, armored: count, unarmored: count, vehicle: count, target: count };
  const summary: RunSummary = {
    id: crypto.randomUUID(), run: count, mission: 'theater-strike', intensity: 'standard', aircraft: ['bulwark', 'bulwark'],
    players: 2, startedAt: Date.now(), endedAt: Date.now(), durationMs: count, outcome: 'failed-objective',
    objectives: 5, totalObjectives: 5, traceIncomplete: true,
    weapons: aircraft.flatMap(aircraft => weaponIds.map((weapon, index) => ({
      aircraft, role: index < 2 ? 'pilot' : 'observer', weapon, fired: count, hits: count, kills: count,
    }))),
    craft: aircraft.map(aircraft => ({
      aircraft, archetype: 'bulwark', groundSeconds: count, emptySeconds: Object.fromEntries(weaponIds.map(weapon => [weapon, count])),
      damage: { 'enemy-fire': count, flak: count, crash: count, boundary: count },
      losses: { 'enemy-fire': count, flak: count, crash: count, boundary: count },
      services: count, rearms: count, killsByRole: { pilot: units, observer: units },
    })),
  };
  assert.ok(Buffer.byteLength(JSON.stringify(missionRunLog(summary))) < 4096);
});
