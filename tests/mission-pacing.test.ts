import assert from 'node:assert/strict';
import test from 'node:test';
import { approachSpawn } from '../src/server/aircraft-recovery.ts';
import type { CrewAircraft, ObjectiveHost, Target } from '../src/server/objectives/objective.ts';
import { ScriptedObjective } from '../src/server/objectives/scripted.ts';
import type { MissionScript } from '../src/server/mission-runtime/script.ts';
import { closeSupportScript, veteranCloseSupportScript } from '../src/server/mission-runtime/scripts/close-support.ts';
import { coastEscortScript, veteranCoastEscortScript } from '../src/server/mission-runtime/scripts/coast-escort.ts';
import { interceptScript, veteranInterceptScript } from '../src/server/mission-runtime/scripts/intercept.ts';
import { interdictionScript } from '../src/server/mission-runtime/scripts/interdiction.ts';
import { searchScript } from '../src/server/mission-runtime/scripts/search.ts';
import { supplyRunScript, veteranSupplyRunScript } from '../src/server/mission-runtime/scripts/supply-run.ts';
import {
  northFieldRaidScript, strikeScript, theaterStrikeScript, veteranNorthFieldRaidScript, veteranTheaterStrikeScript,
} from '../src/server/mission-runtime/scripts/theater-strike.ts';
import { valleyRunScript } from '../src/server/mission-runtime/scripts/valley-run.ts';
import { aircraftDefinitions, type Archetype } from '../src/shared/aircraft.ts';
import { SIM_HZ } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import type { FlightState } from '../src/shared/flight-state.ts';
import { maps } from '../src/shared/maps.ts';
import { mission, standardMission, type Activity } from '../src/shared/missions/catalog.ts';
import { flakGun } from '../src/shared/missions/theater/damage.ts';
import { fortWaypoint } from '../src/shared/missions/theater/close-support.ts';
import { interdictionColumns, interdictionLeadCount } from '../src/shared/missions/theater/interdiction.ts';
import { playtestLayout, strikeMission, type StrikeMission } from '../src/shared/missions/theater/theater-strike.ts';
import type { TheaterData, UnitKind } from '../src/shared/missions/theater/types.ts';
import { slotRim } from '../src/shared/missions/theater/valley-run.ts';

// Task 10.10 (ADR 65): how long a Hollow Coast mission takes a crew like the 6 December playtest's. The Phase 9 models
// timed an efficient crew: 6–16 seconds of passes per kill, objectives only, rearming fixed-wing aircraft at helipads
// and no losses. That crew finished Theater strike in 12.5 minutes; the playtest crew's best attempt ran about 30 and
// did not finish. This crew spends `station` times as long on station per kill, shoots everything at a site, gets
// `load` damage from each load, rearms fixed-wing aircraft only on a friendly runway, and loses the aircraft once.

const map = maps['hollow-coast'];
const heightAt = (x: number, z: number) => map.terrain.heightAt(x, z);

/** An efficient crew's seconds of firing passes to destroy each kind (task 9.8). */
const killSeconds: Record<UnitKind, number> = { unarmored: 6, vehicle: 7, armored: 12, bunker: 16, air: 6 };

interface Crew {
  /** Time on station per kill, as a multiple of `killSeconds`: passes to come around and line up the gunner's shots. */
  station: number;
  /** Damage that reaches targets from one load, after misses. */
  load: number;
  /** Seconds on the ground to land, service, line up and take off. */
  ground: number;
}

/**
 * Calibrated on the 6 December export (ADR 65): from 20:58 to 21:28 the crew lost the aircraft twice, cleared the
 * Millbridge yards, the depot, the Table and North Field's guns, rearmed about twice, then tried North Field's runway.
 */
const playtestCrew: Crew = { station: 2.75, load: 640, ground: 120 };

interface Options {
  /** Wanted units, nearest first. Defaults to every unit of the mission. */
  wanted?: (run: Run, i: number) => boolean;
  /** Where to fly with nothing to shoot, such as a search pattern. Defaults to the stage's first waypoint. */
  explore?: (run: Run, position: Vec3) => Vec3 | undefined;
  /** Aircraft lost to AA, each at the first engagement within a live gun's reach. */
  losses?: number;
  /** Hold a landing at each waypoint for this long, for the supply run. */
  landSeconds?: number;
  /**
   * Fought in rounds (ADR 97): the crew lands between waves with less than half a load. Shot down, it goes back to the last
   * checkpoint, over the fort, with the targets and the load of that moment (ADR 96).
   */
  rounds?: { restart: Vec3 };
  /** Stop when this returns true, before the mission's own end. */
  until?: (run: Run) => boolean;
}

function craft(position: Vec3, landed: boolean, rotary: boolean): CrewAircraft {
  return { health: 100, state: { model: rotary ? 'rotary-wing' : 'fixed-wing', landed, aero: { onRunway: landed }, position,
    velocity: [0, 0, 0], orientation: [0, 0, 0, 1], throttle: 0, assist: true } as unknown as FlightState };
}

function harness(data: TheaterData, script: MissionScript) {
  const targets: Target[] = data.units.map(definition => ({ definition, health: definition.health,
    position: [...definition.position], renewAt: 0, nextShot: 0 }));
  const result = { complete: false, achieved: [] as string[], saved: true, checkpoints: 0 };
  const host: ObjectiveHost = { targets, complete: () => { result.complete = true; }, achieve: id => result.achieved.push(id),
    addScore() {}, clearDrops() {}, holdDrops() {}, fireAtLead() {}, fireAA() {}, assetFire() {},
    checkpoint: () => { result.saved = true; result.checkpoints++; } };
  const objective = new ScriptedObjective(data, script, host, map.terrain);
  let tick = 0;
  const step = (aircraft: CrewAircraft[]) => objective.step(host, { tick: ++tick, aircraft, lead: aircraft[0]?.state,
    wingman: undefined, pilotPresent: true, finished: result.complete || objective.failed });
  return { data, objective, targets, result, step, stage: () => objective.snapshot().theater.stage, get tick() { return tick; } };
}
type Run = ReturnType<typeof harness>;

/** The aircraft each mission was timed in (ADR 65). The game itself suggests none (ADR 64). */
const timedIn: Partial<Record<Activity, Archetype>> = {
  'theater-strike': 'bulwark', 'north-field-raid': 'bulwark', 'valley-run': 'swift', 'close-support': 'fortress',
  search: 'helicopter', 'coast-escort': 'fortress', interdiction: 'swift', intercept: 'swift', 'supply-run': 'helicopter',
};

/** Flies the crew through a mission on the real terrain and returns its length in minutes. */
function paced(id: Activity, script: MissionScript, crew: Crew, options: Options = {}, data = mission(id).theater!) {
  const definition = mission(id);
  const run = harness(data, script);
  // At cruise speed.
  const archetype = timedIn[standardMission(id)]!;
  const config = aircraftDefinitions[archetype];
  const rotary = config.model === 'rotary-wing';
  const spawn = { id: 'blue', archetype,
    position: [...(rotary ? definition.spawn.rotaryPosition ?? definition.spawn.position : definition.spawn.position)] as Vec3,
    heading: definition.spawn.heading } as const;
  const position: Vec3 = [...spawn.position];
  const services: Vec3[] = map.servicePoints.flatMap(point => !point.friendly ? [] :
    point.kind === 'runway' ? [[point.runway.x, point.runway.surface, point.runway.z]] :
    rotary ? [[point.x, heightAt(point.x, point.z), point.z]] : []);
  const speed = (config.model === 'fixed-wing' ? config.aerodynamics.cruiseSpeed : 35) / SIM_HZ;
  const wanted = options.wanted ?? (() => true);
  let load = crew.load, dwell = 0, rearm = 0, landing = 0, losses = options.losses ?? 0, lost = 0, rearms = 0, held = 0;
  let engaged = -1, landed = false;
  let back = () => {};
  const distanceTo = (point: Vec3) => Math.hypot(point[0] - position[0], point[2] - position[2]);
  const move = (to: Vec3) => {
    const distance = distanceTo(to);
    if (distance > speed) {
      position[0] += (to[0] - position[0]) / distance * speed;
      position[2] += (to[2] - position[2]) / distance * speed;
    }
    const ground = heightAt(position[0], position[2]);
    position[1] = standardMission(id) === 'valley-run' && run.stage().startsWith('run') ? Math.min(ground + 150, slotRim(position[0], position[2]) - 30) :
      ground + 150;
    return distance;
  };
  const gunNear = () => data.units.some((unit, i) => run.objective.unitAlive(i) &&
    distanceTo(run.targets[i].position) < (flakGun(unit)?.range ?? 0));
  for (let tick = 0; tick < 60 * 60 * SIM_HZ && !run.result.complete && !run.objective.failed && !options.until?.(run); tick++) {
    landed = false;
    if (lost > 0) {
      if (--lost === 0) {
        if (options.rounds) back(); else load = crew.load;
      }
    } else if (rearm > 0) {
      const service = services.reduce((a, b) => distanceTo(a) < distanceTo(b) ? a : b);
      const there = move(service) < 50;
      if (there && --rearm === 0) load = crew.load;
      landed = Boolean(options.rounds && there && rearm);
    } else if (options.rounds && run.stage().startsWith('rest-') && load < crew.load / 2) {
      rearm = crew.ground * SIM_HZ;
      rearms++;
    } else {
      // Keep on the engaged target until it falls, then take the nearest.
      let target = -1, nearest = Infinity;
      if (engaged >= 0 && run.objective.unitAlive(engaged) && wanted(run, engaged)) {
        target = engaged;
        nearest = distanceTo(run.targets[engaged].position);
      } else {
        for (let i = 0; i < data.units.length; i++) {
          if (!run.objective.unitAlive(i) || !wanted(run, i)) continue;
          const distance = distanceTo(run.targets[i].position);
          if (distance < nearest) { nearest = distance; target = i; }
        }
      }
      if (target >= 0) {
        if (target !== engaged) { engaged = target; dwell = 0; }
        // Passes keep the aircraft moving with its target.
        move(run.targets[target].position);
        if (nearest > 450) {
          // Still closing on the target.
        } else if (losses > 0 && gunNear()) {
          // Shot down: respawn on approach to the nearest friendly field with a fresh load, after the 5 s notice.
          losses--;
          const [x, , z] = options.rounds?.restart ?? approachSpawn(spawn, position, config, map).position;
          position[0] = x;
          position[2] = z;
          lost = 5 * SIM_HZ;
        } else if ((dwell += 1 / SIM_HZ) >= killSeconds[data.units[target].kind] * (data.units[target].model === 'hardened-bunker' ? 1.5 : 1) * crew.station) {
          dwell = 0;
          load -= data.units[target].health;
          run.targets[target].health = 0;
          if (load <= 0) { rearm = crew.ground * SIM_HZ; rearms++; }
        }
      } else {
        const point = options.explore?.(run, position) ?? run.objective.snapshot().theater.waypoints[0]?.position;
        if (point && move(point) < 60 && (options.landSeconds !== undefined || run.stage() === 'exfil')) {
          if (++landing >= (options.landSeconds ?? 0) * SIM_HZ) landed = true;
        } else landing = 0;
      }
    }
    const aircraft = craft([...position] as Vec3, landed, rotary);
    if (landed) aircraft.state.position[1] = heightAt(position[0], position[2]);
    if (landed) held++;
    run.step([aircraft]);
    if (run.result.saved) {
      run.result.saved = false;
      const restore = run.objective.save(), targets = run.targets.map(({ health, active }) => ({ health, active })), carried = load;
      back = () => {
        restore();
        run.targets.forEach((target, i) => Object.assign(target, targets[i]));
        load = carried;
        engaged = -1;
      };
    }
  }
  return { complete: run.result.complete, failed: run.objective.failed, minutes: run.tick / SIM_HZ / 60, rearms,
    losses: (options.losses ?? 0) - losses, checkpoints: run.result.checkpoints, kept: run.objective.protectedShare };
}

const groupOf = (data: TheaterData, i: number) => data.units[i].group;

test('the playtest crew model replays the 6 December Theater strike in about 30 minutes', t => {
  const playtest: StrikeMission = strikeMission(['depot', 'table', 'airfield'], ['needles', 'yards'], playtestLayout);
  const killed = new Set(['yards', 'depot', 'depot-aa', 'table', 'table-aa', 'airfield-aa']);
  const replay = paced('theater-strike', strikeScript(playtest), playtestCrew, {
    wanted: (_, i) => killed.has(groupOf(playtest, i)), losses: 2,
    until: run => run.tick > SIM_HZ && run.data.units.every((unit, i) => !killed.has(unit.group) || !run.objective.unitAlive(i)),
  }, playtest);
  // The crew then flew to North Field, landed, and crashed taking off: about a minute and a half.
  const minutes = replay.minutes + 1.5;
  t.diagnostic(`replay ${minutes.toFixed(1)} min, ${replay.rearms} rearms, ${replay.losses} losses`);
  assert.ok(minutes >= 27 && minutes <= 33, `${minutes.toFixed(1)} minutes`);
  assert.ok(replay.rearms >= 1 && replay.rearms <= 3, `${replay.rearms} rearms`);
});

/** A widening spiral around the stage's waypoint, from 250 m out to 1,000 m and back. */
function searchSweep() {
  let angle = 0, stage = '';
  return (run: Run, position: Vec3): Vec3 | undefined => {
    const waypoint = run.objective.snapshot().theater.waypoints[0]?.position;
    if (!waypoint) return undefined;
    if (run.stage() !== stage) { stage = run.stage(); angle = 0; }
    const radius = 250 + 750 * Math.abs(Math.sin(angle / 12));
    const target: Vec3 = [waypoint[0] + Math.cos(angle) * radius, 0, waypoint[2] + Math.sin(angle) * radius];
    if (Math.hypot(target[0] - position[0], target[2] - position[2]) < 120) angle += 0.35;
    return target;
  };
}

/** What the playtest crew engages in each mission, and how. Guns and bonus sites count: they shot everything. */
const standard: [Activity, MissionScript, Options][] = [
  ['theater-strike', theaterStrikeScript, { losses: 1 }],
  ['north-field-raid', northFieldRaidScript, { losses: 1 }],
  ['valley-run', valleyRunScript, { wanted: (run, i) => {
    const group = groupOf(run.data, i), stage = run.stage();
    return stage.startsWith('run') && group === 'posts' || stage === 'strike' && group === 'relay' ||
      stage === 'escape' && group === 'relay-escape';
  } }],
  ['close-support', closeSupportScript, { rounds: { restart: fortWaypoint.position },
    wanted: (run, i) => !groupOf(run.data, i).endsWith('-gun') }],
  ['search', searchScript, { losses: 1, wanted: (run, i) => run.objective.revealed(i), explore: searchSweep() }],
  ['coast-escort', coastEscortScript, {}],
  ['interdiction', interdictionScript, { losses: 1, wanted: (run, i) => {
    const column = interdictionColumns.find(group => run.objective.snapshot().theater.groups.includes(group));
    const id = run.data.units[i].id;
    return Boolean(column && id.startsWith(column + '-') && Number(id.slice(column.length + 1)) <= interdictionLeadCount);
  } }],
  ['intercept', interceptScript, { wanted: (run, i) => run.data.units[i].model === 'bomber' }],
  ['supply-run', supplyRunScript, { landSeconds: 40, wanted: () => false }],
];

/** Each Veteran mission (ADR 64) as its Standard one is flown. Its crew has bought the upgrades but loses the aircraft as often. */
const veteranScripts: Partial<Record<Activity, MissionScript>> = {
  'theater-strike': veteranTheaterStrikeScript, 'north-field-raid': veteranNorthFieldRaidScript,
  'close-support': veteranCloseSupportScript, 'coast-escort': veteranCoastEscortScript, intercept: veteranInterceptScript,
  'supply-run': veteranSupplyRunScript,
};
const veteran = standard.map(([id, script, options]): [Activity, MissionScript, Options] => [`veteran-${id}` as Activity, veteranScripts[id] ?? script,
  id === 'search' ? { ...options, explore: searchSweep() } :
  // The roadside guns are a challenge, and leaving the convoy to hunt them all loses it.
  id === 'coast-escort' ? { wanted: (run, i) => groupOf(run.data, i) !== 'guns' } :
  // The crew has to silence the gun above the bench before it can land there.
  id === 'supply-run' ? { ...options, losses: 1, wanted: (run, i) => run.data.units[i].model === 'heavy-flak' } : options]);
const missions = [...standard, ...veteran];

/** The Valley run is a Swift's dash up the Slot, so it runs a minute short of the owner's 10. */
const shortest: Partial<Record<Activity, number>> = { 'valley-run': 8.5, 'veteran-valley-run': 8.5 };

for (const [id, script, options] of missions) {
  test(`the playtest crew completes ${id} in 10 to 15 minutes`, t => {
    const result = paced(id, script, playtestCrew, options);
    t.diagnostic(`${id}: ${result.minutes.toFixed(1)} min, ${result.rearms} rearms, ${result.losses} losses, complete ${result.complete}`);
    assert.equal(result.complete, true, `${id} completes`);
    assert.ok(result.minutes >= (shortest[id] ?? 10) && result.minutes <= 15, `${id} takes ${result.minutes.toFixed(1)} minutes`);
  });
}

test('in Close air support being shot down costs one wave, not the mission', t => {
  for (const [id, script, options] of missions.filter(([, , { rounds }]) => rounds)) {
    const clean = paced(id, script, playtestCrew, options), shotDown = paced(id, script, playtestCrew, { ...options, losses: 1 });
    t.diagnostic(`${id}: ${clean.minutes.toFixed(1)} min, ${shotDown.minutes.toFixed(1)} min with a loss`);
    assert.ok(shotDown.complete && shotDown.losses === 1, id);
    assert.ok(shotDown.minutes - clean.minutes < 2, id);
  }
});

test('Convoy escort saves after each ambush, for a quick crew and a slow one', t => {
  for (const [id, script, options] of missions.filter(([id]) => standardMission(id) === 'coast-escort')) {
    const beside: Options = { ...options, explore: run => [...run.objective.assetPosition('convoy')] as Vec3 };
    for (const station of [1, playtestCrew.station, 4, 5.5]) {
      const { complete, checkpoints, kept, minutes } = paced(id, script, { ...playtestCrew, station }, beside);
      t.diagnostic(`${id} x${station}: ${minutes.toFixed(1)} min, ${checkpoints} checkpoints, convoy never below ${Math.round(kept * 100)}%`);
      assert.ok(complete && checkpoints === 4, `${id} x${station}`);
      if (station <= playtestCrew.station) assert.ok(kept >= 0.75, `${id} x${station}: a crew that stays with the convoy can earn the challenge`);
    }
  }
});
