import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serviceReadout, stepService } from '../src/server/service.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { orientationFromEuler, radians } from '../src/shared/flight-math.ts';
import { maps, starterHelipad, type MapDefinition } from '../src/shared/maps.ts';
import type { Activity } from '../src/shared/strike.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { skidHeight } from '../src/shared/rotary-wing.ts';
import { flyingRoom } from './rooms.ts';

function crewAtControls(preset: 'shared' | 'rotary', activity: Activity = 'strike') {
  const room = flyingRoom('0123456789', preset, activity);
  for (const [id, seat] of [['pilot', 'blue/pilot'], ['gunner', 'blue/observer']]) {
    room.join(id);
    assert.equal(room.handle(id, { v, type: 'claim', seat }, 0), undefined);
  }
  const aircraft = room['aircraft'].get('blue')!;
  function step(throttle: number, count = 1) {
    for (let i = 0; i < count; i++) {
      const now = room.tick * STEP * 1000;
      assert.equal(room.handle('pilot', { v, type: 'flight', generation: aircraft.generation,
        seq: room.tick + 1, command: neutralFlight(throttle) }, now), undefined);
      room.step(now);
    }
  }
  return { aircraft, step, snapshot: () => room.snapshot().aircraft[0] };
}

test('a fixed wing lands, stops, services both stations and takes off again', () => {
  const { aircraft, step, snapshot } = crewAtControls('shared');
  const { state, config, weapons, crew } = aircraft;
  assert.ok(state.model === 'fixed-wing' && config.model === 'fixed-wing' && weapons && crew);
  const { runway } = maps.island;
  const runwayHeight = runway.surface + config.aerodynamics.gearHeight;
  state.position = [runway.x, runwayHeight + 0.03, runway.z + 206];
  state.velocity = [0, -1.25, -23];
  state.orientation = orientationFromEuler(radians(8), 0, 0);
  state.power = 0;
  const pilotCapacity = { ...weapons };
  const crewCapacity = { ...crew.ammo };
  weapons.gun = weapons.bomb = 0;
  crew.ammo.turret = crew.ammo.seeker = crew.ammo.glide = 0;
  crew.weapon = 'glide';

  step(0);
  assert.equal(snapshot().aero?.onRunway, true);
  assert.equal(snapshot().service, undefined);
  step(0, 600);
  assert.equal(Math.hypot(...state.velocity), 0);
  assert.deepEqual(snapshot().service, { point: 'Starter Island runway', percent: 100 });
  assert.deepEqual(weapons, pilotCapacity);
  assert.deepEqual(crew.ammo, crewCapacity);
  assert.equal(crew.weapon, 'glide');

  const generation = aircraft.generation;
  // A hands-off takeoff needs Assist; Direct waits for the pilot to pull.
  state.assist = true;
  step(1, 660);
  assert.equal(aircraft.generation, generation);
  assert.equal(snapshot().aero?.onRunway, false);
  assert.equal(snapshot().service, undefined);
  assert.ok(state.position[1] > runwayHeight + 20);
});

test('a helicopter keeps the ammunition loaded before it lifts off from the pad', () => {
  const { aircraft, step, snapshot } = crewAtControls('rotary');
  const { state, weapons, crew, config } = aircraft;
  assert.ok(state.model === 'rotary-wing' && weapons && crew);
  const { x, z } = starterHelipad;
  const height = maps.island.terrain.heightAt(x, z);
  state.position = [x, height + skidHeight + 0.02, z];
  state.velocity = [0, -1.1, 0];
  const fullGun = weapons.gun!;
  const fullTurret = crew.ammo.turret;
  weapons.gun = weapons.bomb = 0;
  crew.ammo.turret = 0;
  aircraft.health = 1;

  step(0.44, 150);
  assert.equal(snapshot().landed, true);
  assert.deepEqual(snapshot().service, { point: starterHelipad.label, percent: 50 });
  assert.equal(weapons.gun, Math.floor(fullGun / 2));
  assert.equal(crew.ammo.turret, Math.floor(fullTurret / 2));
  assert.equal(aircraft.health, 1 + Math.floor(config.health / 2));
  const partial = snapshot().weapons;

  step(0.68, 60);
  assert.equal(snapshot().landed, undefined);
  assert.equal(snapshot().service, undefined);
  assert.deepEqual(snapshot().weapons, partial);
  assert.equal(crew.ammo.turret, Math.floor(fullTurret / 2));
  assert.equal(aircraft.health, 1 + Math.floor(config.health / 2));
});

test('a fixed wing lands on Ridge Strip and services there', () => {
  const { aircraft, step, snapshot } = crewAtControls('shared', 'coast-flight');
  const { state, config, generation } = aircraft;
  const ridge = maps['hollow-coast'].servicePoints.find(point => point.label === 'Ridge Strip');
  assert.ok(state.model === 'fixed-wing' && config.model === 'fixed-wing' && ridge?.kind === 'runway');
  const { x, z, surface } = ridge.runway;
  const height = surface + config.aerodynamics.gearHeight;
  state.position = [x, height + 0.03, z + 245];
  state.velocity = [0, -1.25, -23];
  state.orientation = orientationFromEuler(radians(8), 0, 0);
  state.power = 0;
  aircraft.health = config.health - 1;
  step(0);
  assert.equal(snapshot().aero?.onRunway, true);
  assert.equal(state.position[1], height);
  step(0, 600);
  assert.equal(snapshot().generation, generation);
  assert.deepEqual(snapshot().service, { point: 'Ridge Strip', percent: 100 });
  assert.equal(aircraft.health, config.health);
});

test('Ridge Strip stops a taxi overrun at the pavement and a fast overrun counts as a loss', () => {
  const ridge = maps['hollow-coast'].servicePoints.find(point => point.label === 'Ridge Strip');
  assert.ok(ridge?.kind === 'runway');
  const { x, z, width, length, surface } = ridge.runway;
  for (const edge of ['end', 'side']) {
    for (const speed of [5, 20]) {
      const { aircraft, step, snapshot } = crewAtControls('shared', 'theater-strike');
      const { config, state } = aircraft;
      assert.ok(config.model === 'fixed-wing' && state.model === 'fixed-wing');
      const height = surface + config.aerodynamics.gearHeight;
      const atEnd = edge === 'end';
      state.position = atEnd ? [x, height, z - length / 2 + 0.05] : [x + width / 2 - 0.05, height, z];
      state.velocity = atEnd ? [0, 0, -speed] : [speed, 0, 0];
      state.orientation = orientationFromEuler(0, atEnd ? 0 : -Math.PI / 2, 0);
      state.aero.onRunway = true;
      step(0);
      if (speed === 5) {
        assert.equal(snapshot().health, config.health, edge);
        assert.equal(snapshot().aero?.onRunway, true, edge);
        assert.equal(Math.hypot(...state.velocity), 0, edge);
        assert.deepEqual(state.position, atEnd ? [x, height, z - length / 2] : [x + width / 2, height, z], edge);
      } else {
        assert.equal(snapshot().health, 0, edge);
        assert.equal(snapshot().lossCause, 'crash', edge);
      }
    }
  }
});

test('an enemy pad supplies neither ammunition nor progress', () => {
  const { aircraft } = crewAtControls('rotary');
  const { state, weapons } = aircraft;
  assert.ok(state.model === 'rotary-wing' && weapons);
  state.position = [0, skidHeight, 0];
  state.landed = true;
  weapons.gun = weapons.bomb = 0;
  const map: MapDefinition = { ...maps.island,
    servicePoints: [{ kind: 'helipad', label: 'Enemy pad', friendly: false, x: 0, z: 0, size: 24 }] };
  for (let i = 0; i < 300; i++) stepService(aircraft, map.servicePoints);
  assert.equal(weapons.gun, 0);
  assert.equal(weapons.bomb, 0);
  assert.equal(serviceReadout(aircraft.service), undefined);
});
