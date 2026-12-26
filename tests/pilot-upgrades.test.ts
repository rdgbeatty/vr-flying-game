import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { GunAim, type GunTarget } from '../src/client/gun-aim.ts';
import { deriveSeat } from '../src/client/seat-context.ts';
import { crewArsenal, dropLabel, pilotHealth } from '../src/client/flight-text.ts';
import { Room } from '../src/server/room.ts';
import { loadWeapons, StrikeRange } from '../src/server/strike.ts';
import { aircraftDefinitions, archetypes, type Archetype } from '../src/shared/aircraft.ts';
import { neutralFlight, SIM_HZ, STEP } from '../src/shared/flight.ts';
import type { Orientation, Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { missionBlocker, type Activity } from '../src/shared/missions/catalog.ts';
import { rangeTargets } from '../src/shared/missions/range.ts';
import { clearedMissions, items, type Item, type Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v, type ClientMessage } from '../src/shared/protocol.ts';
import { targetBlastDistance, targetHitVolume } from '../src/shared/target-hit-volume.ts';
import { Terrain } from '../src/shared/terrain/index.ts';
import { aircraftFit, fittedAircraft, upgradeBits, type Upgrade } from '../src/shared/upgrades.ts';
import { bombRadius, rocketFlight, weapons } from '../src/shared/weapons.ts';

// What a pilot buys: upgrades for one aircraft each, and the Kestrel's rockets ([ADR 64](../docs/adr/64-progression-and-economy.md)).

const level: Orientation = [0, 0, 0, 1];
const fit = (...upgrades: Upgrade[]) => upgrades.reduce((sum, upgrade) => sum | upgradeBits[upgrade], 0);
const terrain = maps.island.terrain;
const point = (index: number): Vec3 => {
  const [x, , z] = rangeTargets[index].position;
  return [x, terrain.heightAt(x, z) + 2, z];
};

/** The crew range with an aircraft held level and pointed north, `distance` south of target 1 and `up` above its middle. */
function range(archetype: Archetype, upgrades: number, distance: number, up = 0, offset = 0) {
  const strike = new StrikeRange('strike');
  const mounts = fittedAircraft(archetype, upgrades).weaponMounts!;
  const load = loadWeapons(mounts, 'strike');
  const [x, y, z] = point(1);
  const slot = (kind: 'gun' | 'bomb') => ({ position: [x + offset - mounts[kind].position[0], y + up - mounts[kind].position[1],
    z + distance - mounts[kind].position[2]] as Vec3, velocity: [0, 0, 0] as Vec3, orientation: level, throttle: 0.5, assist: true });
  let tick = 0;
  const targets = (strike as unknown as { targets: { position: Vec3; health: number; definition: { kind?: string; health: number } }[] }).targets;
  return {
    strike, load, mounts, targets,
    fire: (kind: 'gun' | 'bomb') => strike.fire(kind, 'blue', slot(kind), mounts, load, tick),
    step: (count = 1) => { for (let i = 0; i < count; i++) strike.step(++tick); },
    health: (index: number) => strike.snapshot(null).targets[index].health,
  };
}

test('each upgrade changes its one number and leaves the aircraft as sold otherwise', () => {
  const swift = fittedAircraft('swift', fit('drum', 'explosive', 'armor'));
  assert.equal(swift.weaponMounts!.gun.ammo, Math.round(weapons.repeater.ammo * 1.5));
  assert.equal(swift.weaponMounts!.gun.radius, 4);
  assert.equal(swift.health, 125);
  const bomber = fittedAircraft('bomber', fit('rack', 'heavy', 'armor'));
  assert.deepEqual([bomber.weaponMounts!.bomb.ammo, bomber.weaponMounts!.bomb.radius, bomber.health], [6, 40, 225]);
  const gunship = fittedAircraft('fortress', fit('engines'));
  assert.ok(gunship.model === 'fixed-wing' && Math.abs(gunship.aerodynamics.maxThrust - 6100 * 1.2) < 1e-6);
  assert.equal(gunship.health, aircraftDefinitions.fortress.health);
  for (const archetype of archetypes) {
    assert.equal(fittedAircraft(archetype), aircraftDefinitions[archetype]);
    assert.equal(fittedAircraft(archetype, 1), fittedAircraft(archetype, 1), 'one object per fit, so frames allocate nothing');
  }
  assert.equal(aircraftDefinitions.swift.weaponMounts.gun.ammo, weapons.repeater.ammo, 'the sold aircraft is untouched');
});

test('an upgrade serves only the aircraft it was bought for', () => {
  const owned: Item[] = ['bulwark-armor', 'swift-drum', 'swift-explosive', 'stabiliser', 'bombs'];
  assert.equal(aircraftFit('bulwark', owned), fit('armor'));
  assert.equal(aircraftFit('swift', owned), fit('drum', 'explosive'));
  assert.equal(aircraftFit('trainer', owned), 0);
  for (const archetype of archetypes) {
    assert.ok(Object.values(items).some((item) => 'fits' in item && item.aircraft === archetype && item.fits === 'armor'),
      `${archetype} can buy Armor plate`);
  }
});

test('explosive rounds hurt what stands within 4 m of each hit and miss', () => {
  const near = (upgrades: number, gap: number, offset = 0) => {
    const { strike, targets, fire, step, health } = range('swift', upgrades, 150, 0, offset);
    // A second hull beside the first, `gap` metres clear of it.
    targets[0].position = [targets[1].position[0] + 7.68 + gap, targets[1].position[1], targets[1].position[2]];
    fire('gun');
    step(12);
    const events = strike.snapshot(null).events.filter(({ blast }) => blast);
    return [health(0), health(1), events.length];
  };
  const full = rangeTargets[0].health;
  assert.deepEqual(near(0, 0), [full, full - 12, 0], 'a plain round hurts what it hits');
  // The round strikes the middle of the first hull, 3.84 m from its side.
  assert.deepEqual(near(fit('explosive'), 0.1), [full - 12, full - 12, 1]);
  assert.deepEqual(near(fit('explosive'), 1), [full, full - 12, 1], 'past 4 m the neighbour is safe');
  // A round down the gap hits the ground beyond, or bursts short: aimed steeply enough it strikes beside the target.
  const miss = range('swift', fit('explosive'), 30);
  const [x, y, z] = point(1);
  const dive: Orientation = [-Math.sin(Math.PI / 4), 0, 0, Math.cos(Math.PI / 4)];
  const muzzle = miss.mounts.gun.position;
  miss.strike.fire('gun', 'blue', { position: [x + 6 - muzzle[0], y + 60, z], velocity: [0, 0, 0], orientation: dive }, miss.mounts,
    miss.load, 0);
  // Straight down, the muzzle's reach ahead of the origin points at the ground: the round lands 6 m right of the target.
  miss.step(8);
  assert.equal(miss.strike.snapshot(null).events.find(({ kind }) => kind === 'impact')?.blast, 4);
  assert.equal(miss.health(1), full - 12, 'a near miss still hurts');
});

test('heavy bombs reach 40 m and the rack carries six', () => {
  const drop = (upgrades: number) => {
    const { strike, load, targets, fire, step, health, mounts } = range('bomber', upgrades, 0, 60);
    targets[1].position[0] += 35;
    fire('bomb');
    step(8 * SIM_HZ);
    return [load.bomb, health(1), mounts.bomb.ammo, strike.snapshot(null).drops.length];
  };
  assert.ok(35 > bombRadius);
  assert.deepEqual(drop(0), [3, rangeTargets[1].health, 4, 0]);
  assert.deepEqual(drop(fit('heavy', 'rack')), [5, 0, 6, 0]);
});

test('rockets leave both pods in a pair, fly straight for 600 m and kill armor', () => {
  const { strike, load, fire, step, health, targets } = range('helicopter', 0, 300);
  assert.equal(load.bomb, 8);
  fire('bomb');
  const [left, right] = strike.snapshot(null).missiles!;
  assert.deepEqual([left.kind, right.kind], ['rocket', 'rocket']);
  assert.ok(Math.abs(Math.abs(left.position[0] - right.position[0]) - 2 * rocketFlight.spread) < 1e-9);
  assert.equal(load.bomb, 6);
  fire('bomb');
  assert.equal(load.bomb, 6, 'the next pair waits for the cooldown');
  strike.cancelCrewShots('blue');
  assert.equal(strike.snapshot(null).missiles?.length, 2, 'a gunner leaving does not take the pilot\'s rockets');
  step(20);
  assert.ok(Math.abs(strike.snapshot(null).missiles![0].position[1] - left.position[1]) < 1e-9, 'no drop');
  step(20);
  assert.equal(health(1), 0, 'a pair kills 48 health');
  const impact = strike.snapshot(null).events.find(({ kind }) => kind === 'impact')!;
  assert.deepEqual([impact.blast, impact.station], [rocketFlight.radius, undefined]);

  for (const [kind, hp, pairs] of [['armored', 48, 1], ['armored', 28, 1], ['bunker', 72, 2]] as const) {
    const shoot = range('helicopter', 0, 200);
    const target = shoot.targets[1];
    target.definition = { ...target.definition, kind, health: hp };
    target.health = hp;
    let fired = 0;
    while (shoot.health(1) && fired < 4) { fired++; shoot.fire('bomb'); shoot.step(40); }
    assert.equal(fired, pairs, `${kind} with ${hp} health`);
  }
  assert.ok(targets.length);

  for (const [distance, hit] of [[596, true], [620, false]] as const) {
    const flat = new StrikeRange('strike', 0, undefined, new Terrain({ extent: 4096, seaLevel: 0, elevation: () => 0 }));
    const mounts = aircraftDefinitions.helicopter.weaponMounts;
    const [x, , z] = rangeTargets[1].position;
    flat.fire('bomb', 'blue', { position: [x - mounts.bomb.position[0], 2 - mounts.bomb.position[1], z + distance - mounts.bomb.position[2]],
      velocity: [0, 0, 0], orientation: level }, mounts, loadWeapons(mounts, 'strike'), 0);
    for (let tick = 1; tick < 4 * SIM_HZ; tick++) flat.step(tick);
    assert.equal(flat.snapshot(null).targets[1].health === 0, hit, `${distance} m`);
    assert.equal(flat.snapshot(null).missiles, undefined);
  }
});

test('the rocket pipper turns green exactly when the pair would hurt a target', () => {
  let agree = 0;
  for (let offset = -14; offset <= 14; offset += 2) {
    for (const up of [-1, 3, 9]) {
      const { strike, targets, fire, step, health, mounts } = range('helicopter', 0, 250, up, offset);
      const [x, y, z] = point(1);
      const from: Vec3 = [x + offset, y + up, z + 250];
      const aims: GunTarget[] = targets.map(({ position }) => ({ volume: targetHitVolume({}, false),
        position: { x: position[0], y: position[1], z: position[2] }, velocity: [0, 0, 0], live: true }));
      const cue = new GunAim().rocket(from, [0, 0, -1], terrain, aims, [0, 0, 0]) === 'target';
      assert.equal(mounts.bomb.id, 'rocket');
      fire('bomb');
      step(3 * SIM_HZ);
      const hurt = targets.some((_, index) => health(index) < rangeTargets[index].health);
      if (cue) assert.ok(hurt, `green at ${offset}, ${up}`);
      if (cue === hurt) agree++;
      assert.equal(strike.snapshot(null).missiles, undefined);
    }
  }
  // The pair is 3.1 m wide, so an outer rocket can clip a target the middle of the pair just misses.
  assert.ok(agree >= 40, `${agree} of 45 agree`);
  const volume = targetHitVolume({}, false);
  assert.equal(targetBlastDistance(volume, [0, 0, 0], [0, 1, 0]), 0);
  assert.ok(Math.abs(targetBlastDistance(volume, [0, 0, 0], [6.84, 1, 0]) - 3) < 1e-9);
});

/** An Arcade Kestrel or Bulwark crew in flight, with each player's items. */
function crew(archetype: 'helicopter' | 'bulwark', mission: Activity, pilotOwns: Item[], gunnerOwns: Item[]) {
  const room = new Room('ABCDE12345', { mode: 'arcade' });
  const profile = (owned: Item[]): Profile => ({ balance: 0, owned, cleared: { 'time-on-target': 60, 'bomb-or-rearm': 90 } });
  const profiles: Record<string, Profile> = { pilot: profile([archetype === 'bulwark' ? 'bulwark' : 'kestrel', ...pilotOwns]), gunner: profile(gunnerOwns) };
  for (const id of ['pilot', 'gunner']) {
    room.join(id);
    room.setProfile(id, id, profiles[id]);
  }
  assert.ok(clearedMissions(profiles.pilot).length);
  assert.equal(room.handle('pilot', { v, type: 'plan', plan: { mission, aircraft: [archetype] } }, 0), undefined);
  room.handle('gunner', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('pilot', { v, type: 'launch' }, 0), undefined);
  let seq = 0;
  const now = () => room.tick * STEP * 1000;
  const state = () => room.snapshot().aircraft[0];
  const send = (id: string, message: ClientMessage) => room.handle(id, message as Parameters<Room['handle']>[1], now());
  const drop = (id = 'pilot') => send(id, { v, type: 'drop', seq: ++seq, generation: state().generation });
  const swap = () => {
    const pilot = room.snapshot().seats.find(({ role }) => role === 'pilot')!.occupant!;
    const other = pilot === 'pilot' ? 'gunner' : 'pilot';
    send(other, { v, type: 'request-seat-swap', seq: ++seq, from: 'blue/observer', seat: 'blue/pilot', peer: pilot });
    send(pilot, { v, type: 'accept-seat-swap', seq: ++seq, request: room.snapshot().seatSwap!.id });
  };
  const seat = (id: string) => deriveSeat(room.snapshot(), id, profiles[id]);
  return { room, state, drop, swap, seat, send, step: () => room.step(now()), fly: () => send('pilot', { v, type: 'flight', seq: ++seq, generation: state().generation, command: neutralFlight(0.5) }) };
}

test('only a pilot who owns Rockets fires them, in every mission that loads the release trigger', () => {
  for (const mission of ['outer-strike', 'rotor-strike'] as Activity[]) {
    const without = crew('helicopter', mission, ['bombs'], ['rockets']);
    assert.equal(without.state().weapons!.bomb, 0, 'Bombs do not fit the Kestrel');
    assert.ok(without.seat('pilot').capabilities.payloadLocked);
    without.drop();
    assert.equal(without.room.snapshot().strike!.missiles, undefined);

    const { room, state, drop, seat } = crew('helicopter', mission, ['rockets'], []);
    assert.equal(state().weapons!.bomb, 8, mission);
    const { capabilities } = seat('pilot');
    assert.deepEqual([capabilities.rockets, capabilities.payloadLocked, dropLabel(capabilities)], [true, false, 'Fire rockets']);
    drop();
    assert.equal(state().weapons!.bomb, 6);
    assert.equal(room.snapshot().strike!.missiles?.length, 2);
    assert.match(crewArsenal(state(), undefined, room.tick, true), /Rockets 6 · Reloading/);
    drop('gunner');
    assert.equal(state().weapons!.bomb, 6);
  }
  assert.equal(missionBlocker('defense', 'helicopter'), 'needs a bomb mount', 'rockets are not the Bombing sortie\'s payload');
});

test('a new pilot\'s upgrades replace the last pilot\'s, and damage and spent rounds carry over', () => {
  const { room, state, swap, seat } = crew('bulwark', 'outer-strike', ['bulwark-armor', 'bombs'], []);
  assert.equal(state().fit, fit('armor'));
  assert.equal(seat('pilot').definition!.health, 150);
  const craft = (room as unknown as { aircraft: Map<string, { health: number; config: { health: number }; weapons: { gun: number } }> }).aircraft.get('blue')!;
  assert.equal(craft.health, 150);
  craft.health = 75;
  craft.weapons.gun = 30;
  swap();
  assert.equal(state().fit, undefined, 'the new pilot owns no plate');
  assert.deepEqual([craft.config.health, craft.health, craft.weapons.gun], [120, 60, 30]);
  assert.equal(state().weapons!.bomb, 0, 'nor bombs');
  swap();
  assert.deepEqual([craft.config.health, craft.health], [150, 75], 'and back');
  assert.equal(pilotHealth({ ...state(), health: 75 }), 'Health 50%');

  const kestrel = crew('helicopter', 'outer-strike', ['kestrel-drum'], []);
  assert.equal(kestrel.state().weapons!.gun, 120);
  kestrel.swap();
  assert.equal(kestrel.state().weapons!.gun, 80, 'an unfired drum leaves with its pilot');
});

test('practice supplies rockets but flies aircraft as sold', () => {
  const room = flyingRoom('ABCDE12345', 'rotary', 'rotor-strike');
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const [state] = room.snapshot().aircraft;
  assert.equal(state.fit, undefined);
  assert.notEqual(state.weapons!.bomb, 0);
});
