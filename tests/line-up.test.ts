import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunStats } from '../src/server/run-stats.ts';
import type { Aircraft } from '../src/server/room.ts';
import { neutralFlight, SIM_HZ, STEP } from '../src/shared/flight.ts';
import { orientationFromEuler, rotateVector } from '../src/shared/flight-math.ts';
import { LINE_UP_INSET, lineUpOffer, lineUpSpot, serviceRunway } from '../src/shared/line-up.ts';
import { maps, type MapDefinition } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { insideRunway, type Runway } from '../src/shared/runway.ts';
import { flyingRoom } from './rooms.ts';

const coast = maps['hollow-coast'];
const runwayNamed = (map: MapDefinition, label: string) => {
  const point = map.servicePoints.find((entry) => entry.label === label);
  assert.ok(point?.kind === 'runway', label);
  return point.runway;
};
const north = 0, south = Math.PI;
/** Ticks the server waits for both crew views to fade before it moves the aircraft. */
const fadeTicks = Math.round(0.3 * SIM_HZ);

/** A Bulwark crew flying Hollow Coast free flight, with the pilot's stick at rest. */
function crewOnTheCoast() {
  const room = flyingRoom('0123456789', 'shared', 'coast-flight');
  for (const [id, seat] of [['pilot', 'blue/pilot'], ['gunner', 'blue/observer']]) {
    room.join(id);
    assert.equal(room.handle(id, { v, type: 'claim', seat }, 0), undefined);
  }
  const aircraft: Aircraft = room['aircraft'].get('blue')!;
  const now = () => room.tick * STEP * 1000;
  function step(throttle: number, count = 1) {
    for (let i = 0; i < count; i++) {
      assert.equal(room.handle('pilot', { v, type: 'flight', generation: aircraft.generation,
        seq: room.tick + 1, command: neutralFlight(throttle) }, now()), undefined);
      room.step(now());
    }
  }
  const request = (player = 'pilot', generation = aircraft.generation) =>
    room.handle(player, { v, type: 'line-up', generation }, now());
  return { room, aircraft, step, request, snapshot: () => room.snapshot().aircraft[0] };
}

/** Stops the aircraft on a runway's centre line at `z`, facing `heading`, at idle. */
function park(aircraft: Aircraft, runway: Runway, z: number, heading: number) {
  const { state, config } = aircraft;
  assert.ok(state.model === 'fixed-wing' && config.model === 'fixed-wing');
  state.position = [runway.x + 6, runway.surface + config.aerodynamics.gearHeight, z];
  state.velocity = [0, 0, 0];
  state.angularVelocity = [0, 0, 0];
  state.orientation = orientationFromEuler(0, heading + 0.2, 0);
  state.power = state.throttle = 0;
  state.aero.onRunway = true;
}

const headingOf = (orientation: Aircraft['state']['orientation']) => {
  const [x, , z] = rotateVector(orientation, 0, 0, -1);
  return Math.atan2(-x, -z);
};

test('each friendly runway offers its start behind the aircraft once service is complete', () => {
  let runways = 0;
  for (const map of Object.values(maps) as MapDefinition[]) {
    for (const point of map.servicePoints) {
      if (point.kind !== 'runway') continue;
      const { runway, label } = point;
      const service = { point: label, percent: 100 };
      if (!point.friendly) {
        assert.equal(serviceRunway(map, service), undefined, `${label} is an enemy field`);
        continue;
      }
      runways++;
      assert.equal(serviceRunway(map, service), runway);
      assert.equal(serviceRunway(map, { point: label, percent: 99 }), undefined, 'service must be complete');
      for (const heading of [north, south]) {
        const orientation = orientationFromEuler(0, heading + 0.3, 0);
        const spot = lineUpSpot(runway, orientation);
        const end = runway.z + (heading === north ? 1 : -1) * runway.length / 2;
        assert.equal(spot.x, runway.x);
        assert.ok(Math.abs(Math.abs(spot.z - end) - LINE_UP_INSET) < 1e-9, `${label} starts ${LINE_UP_INSET} m in`);
        assert.equal(spot.heading, heading);
        assert.ok(insideRunway(spot.x, spot.z, runway, 2), `${label} start stays on the pavement`);
        const flight = { position: [runway.x, runway.surface, runway.z] as [number, number, number],
          velocity: [0, 0, 0] as [number, number, number], orientation, aero: { onRunway: true }, service };
        assert.equal(lineUpOffer(map, flight), label, `${label} mid-runway`);
        assert.equal(lineUpOffer(map, { ...flight, position: [spot.x, runway.surface, spot.z] }), undefined,
          `${label} is already lined up`);
        assert.equal(lineUpOffer(map, { ...flight, velocity: [0, 0, heading === north ? -3.5 : 3.5] }), undefined,
          `${label} while rolling`);
        assert.equal(lineUpOffer(map, { ...flight, aero: { onRunway: false } }), undefined, `${label} while airborne`);
        assert.equal(lineUpOffer(map, { ...flight, health: 0 }), undefined, `${label} once destroyed`);
        assert.equal(lineUpOffer(map, { ...flight, aero: undefined }), undefined, `${label} for a helicopter`);
      }
    }
  }
  assert.equal(runways, 4, 'Starter Island, Outer Island, Gull Field and Ridge Strip');
});

test('the server reads a line-up request only with a generation', () => {
  assert.deepEqual(readClientMessage(JSON.stringify({ v, type: 'line-up', generation: 3 })), { v, type: 'line-up', generation: 3 });
  assert.equal(readClientMessage(JSON.stringify({ v, type: 'line-up' })), null);
  assert.equal(readClientMessage(JSON.stringify({ v, type: 'line-up', generation: -1 })), null);
});

test('a serviced Bulwark lines up at either end of Gull Field and Ridge Strip and keeps its loadout', () => {
  for (const label of ['Gull Field', 'Ridge Strip']) {
    const runway = runwayNamed(coast, label);
    for (const heading of [north, south]) {
      const { room, aircraft, step, request, snapshot } = crewOnTheCoast();
      const { weapons, crew, config } = aircraft;
      assert.ok(weapons && crew && config.model === 'fixed-wing');
      const pilotLoad = { ...weapons };
      const crewLoad = { ...crew.ammo };
      crew.ammo.turret = crew.ammo.glide = 0;
      aircraft.health = config.health - 2;
      // Stopped a third of the way from the far end, as after a long rollout.
      const far = runway.z + (heading === north ? -1 : 1) * runway.length / 6;
      park(aircraft, runway, far, heading);
      step(0, 10 * SIM_HZ + 2);
      assert.deepEqual(snapshot().service, { point: label, percent: 100 });
      assert.equal(lineUpOffer(coast, snapshot()), label);

      const stats = room['stats'] = new RunStats({ id: 'test', run: 0, mission: 'coast-flight', aircraft: ['bulwark'],
        players: 2, startedAt: 0 }, mission('coast-flight'), 0, room.tick);
      const generation = aircraft.generation;
      assert.equal(request(), undefined);
      assert.equal(snapshot().liningUp, true, 'both crew fade out first');
      assert.equal(request(), undefined, 'a second press while pending changes nothing');
      step(0, fadeTicks - 1);
      assert.equal(aircraft.generation, generation, 'the aircraft waits for the fade');
      assert.equal(snapshot().liningUp, true);
      step(0);
      const after = snapshot();
      assert.equal(after.liningUp, undefined);
      assert.equal(after.generation, generation + 1, 'clients see the jump as a new generation');
      const spot = lineUpSpot(runway, after.orientation);
      assert.ok(Math.abs(after.position[0] - runway.x) < 1e-6);
      assert.ok(Math.abs(after.position[2] - spot.z) < 0.01, `${label} ${heading ? 'south' : 'north'}: at the start`);
      assert.ok(Math.abs(Math.cos(headingOf(after.orientation) - heading) - 1) < 1e-6, 'faces the way it landed');
      assert.equal(after.position[1], runway.surface + config.aerodynamics.gearHeight);
      assert.equal(after.throttle, 0, 'idle, with the brakes on');
      assert.deepEqual(weapons, pilotLoad, 'the pilot keeps the rounds loaded');
      assert.deepEqual(crew.ammo, crewLoad, 'the gunner keeps the rounds loaded');
      assert.equal(aircraft.health, config.health);
      assert.deepEqual(after.service, { point: label, percent: 100 }, 'service stays complete');
      assert.equal(lineUpOffer(coast, after), undefined, 'no second offer at the start');
      assert.deepEqual(stats['events'].filter((event) => event.kind === 'line-up').map(({ aircraft, site }) => [aircraft, site]),
        [['blue', label]], 'run stats record the line-up');

      step(0, 2 * SIM_HZ);
      assert.ok(Math.hypot(...aircraft.state.velocity) < 1e-6, 'the brakes hold at idle');
      assert.ok(Math.abs(aircraft.state.position[2] - spot.z) < 0.01);
    }
  }
});

test('a lined-up Bulwark climbs through 15 m before Ridge Strip ends', () => {
  const runway = runwayNamed(coast, 'Ridge Strip');
  const { aircraft, step, request } = crewOnTheCoast();
  park(aircraft, runway, runway.z - 200, north);
  step(0, 10 * SIM_HZ + 2);
  assert.equal(request(), undefined);
  step(0, fadeTicks);
  // A hands-off takeoff needs Assist; Direct waits for the pilot to pull.
  aircraft.state.assist = true;
  const generation = aircraft.generation;
  let liftOff: number | undefined;
  let clear: number | undefined;
  for (let i = 0; i < 40 * SIM_HZ && clear === undefined; i++) {
    step(1);
    const { state } = aircraft;
    if (state.model !== 'fixed-wing') continue;
    if (liftOff === undefined && !state.aero.onRunway) liftOff = state.position[2];
    if (state.position[1] - runway.surface >= 15) clear = state.position[2];
  }
  assert.ok(liftOff !== undefined && clear !== undefined, 'the aircraft lifts off and climbs');
  assert.equal(aircraft.generation, generation, 'without a crash');
  // The aircraft faces north (−z), so the pavement ends at the runway's smaller z.
  assert.ok(clear > runway.z - runway.length / 2, 'through 15 m over the pavement');
});

test('line-up is refused while rolling, before service completes, at an enemy field, from the gunner seat and for an old generation', () => {
  const gull = runwayNamed(coast, 'Gull Field');
  const { aircraft, step, request, snapshot } = crewOnTheCoast();
  park(aircraft, gull, gull.z, north);
  step(0, 5 * SIM_HZ);
  assert.equal(snapshot().service?.percent, 50);
  assert.match(request() ?? '', /service is complete/, 'refused mid-service');
  assert.equal(snapshot().liningUp, undefined);

  step(0, 5 * SIM_HZ + 2);
  assert.equal(request('gunner'), undefined, 'the gunner does not fly');
  assert.equal(snapshot().liningUp, undefined);
  assert.equal(request('pilot', aircraft.generation + 1), undefined, 'a request for another generation is ignored');
  assert.equal(snapshot().liningUp, undefined);

  aircraft.state.velocity = [0, 0, -6];
  assert.match(request() ?? '', /stopped on a friendly runway/, 'refused while rolling');

  const enemy = runwayNamed(coast, 'North Field');
  park(aircraft, enemy, enemy.z + 120, north);
  step(0, 10 * SIM_HZ + 2);
  assert.equal(snapshot().service, undefined, 'an enemy field gives no service');
  assert.match(request() ?? '', /friendly runway/);
  assert.equal(snapshot().liningUp, undefined);
});

test('a pending line-up is dropped if the aircraft rolls away before the fade completes', () => {
  const ridge = runwayNamed(coast, 'Ridge Strip');
  const { aircraft, step, request, snapshot } = crewOnTheCoast();
  park(aircraft, ridge, ridge.z, south);
  step(0, 10 * SIM_HZ + 2);
  assert.equal(request(), undefined);
  const generation = aircraft.generation;
  aircraft.state.velocity = [0, 0, 8];
  step(0, fadeTicks);
  assert.equal(aircraft.generation, generation, 'it stays where it rolled');
  assert.equal(snapshot().liningUp, undefined, 'the views fade back in');
});
