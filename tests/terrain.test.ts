import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCrew, loadWeapons, StrikeRange } from '../src/server/strike.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { orientationFromEuler, type Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { airstrip } from '../src/shared/runway.ts';
import { activities, mission } from '../src/shared/missions/catalog.ts';
import { escortApproach, islandEscortTheater } from '../src/shared/missions/escort.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { Terrain } from '../src/shared/terrain/index.ts';
import { bombLanding } from '../src/shared/weapons.ts';
import { flyingRoom } from './rooms.ts';
import { fixtureTerrain as terrain } from './terrain-fixture.ts';

const pose = (position: Vec3, heading = 0) => ({
  position, velocity: [0, 0, 0] as Vec3, orientation: orientationFromEuler(0, heading, 0), assist: true, throttle: 0.5,
});
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

test('height, normal and first contact agree across cells, tile seams, and a grazing bilinear saddle', () => {
  const slope = new Terrain({ extent: 1024, seaLevel: -5, elevation: (x,z) => 100 + x/2 - z/4 });
  for (const x of [-256.01, -256, -255.99, 0, 255.99, 256, 256.01]) {
    const z = 17.3;
    near(slope.heightAt(x,z), 100 + x/2 - z/4);
    const n = slope.normalAt(x,z);
    near(n[0]/n[1], -0.5);
    near(n[2]/n[1], 0.25);
    near(Math.hypot(...n), 1);
  }
  assert.equal(slope.heightAt(3000,-5000), -5);
  const saddle = new Terrain({ extent: 64, seaLevel: 0, elevation: (x,z) => x + z - x*z/8 });
  const hit: Vec3 = [0,0,0];
  assert.ok(saddle.segmentBlocked([0,8,0], [16,8,16], hit));
  near(hit[0], 8);
  assert.equal(saddle.segmentBlocked([0,8.001,0], [16,8.001,16]), false);
  assert.ok(saddle.segmentBlocked([0,0,0], [0,0,0]));
  assert.equal(saddle.segmentBlocked([0,1,0], [0,1,0]), false);
});

test('triangular ridges block at first contact on both diagonals, including a grazing pass', () => {
  // Even vertices sit 16 m above the odd ones. Every diagonal joins two high vertices.
  const roof = new Terrain({ extent: 1024, seaLevel: 0, triangulated: true,
    elevation: (x, z) => (x+z) % 32 === 0 ? 16 : 0 });
  for (const x of [-272, -256, 0, 16]) {
    const even = x % 32 === 0;
    const from: Vec3 = [x, 12, even ? 16 : 0];
    const to: Vec3 = [x+16, 12, even ? 0 : 16];
    const hit: Vec3 = [...to];
    assert.ok(roof.segmentBlocked(from, hit, hit));
    near(hit[0], x+6);
    near(hit[1], roof.heightAt(hit[0], hit[2]));
    const normal = roof.normalAt(hit[0], hit[2]);
    near(normal[0]/normal[1], -1);
    near(normal[2]/normal[1], even ? 1 : -1);
    assert.ok(roof.segmentBlocked(to, from, hit));
    near(hit[0], x+10);
    from[1] = to[1] = 16;
    assert.ok(roof.segmentBlocked(from, to, hit));
    near(hit[0], x+8);
    from[1] = to[1] = 16.001;
    assert.equal(roof.segmentBlocked(from, to), false);
  }
});

test('cylinder, building and thin bridge intersect at the nearest face, including caps and bucket edges', () => {
  const hit: Vec3 = [0,0,0];
  assert.equal(terrain.obstacleAt([40,64,64])?.id, 'pillar');
  assert.equal(terrain.obstacleAt([45,1,69]), undefined);
  assert.ok(terrain.segmentBlocked([0,20,64], [80,20,64], hit));
  near(hit[0], 35);
  assert.ok(terrain.segmentBlocked([45,20,0], [45,20,96], hit));
  near(hit[2], 64);
  assert.ok(terrain.segmentBlocked([40,100,64], [40,-1,64], hit));
  near(hit[1], 64);
  assert.ok(terrain.segmentBlocked([64,20,48], [64,20,-100], hit));
  near(hit[2], 18);
  assert.ok(terrain.segmentBlocked([200,13,-64], [0,13,-64], hit));
  near(hit[0], 129);
  assert.equal(terrain.segmentBlocked([200,11,-64], [120,11,-64]), false);
});

test('a fixed wing entering an island hill and a helicopter entering a tower take the room reset path', () => {
  for (const preset of ['separate', 'rotary'] as const) {
    const room = flyingRoom('0123456789', preset, preset === 'rotary' ? 'outer-strike' : 'flight');
    room.join('pilot');
    room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
    const before = room.snapshot().aircraft[0];
    const state = room['aircraft'].get('blue')!.state;
    if (preset === 'separate') {
      state.position = [-302, 11, -310];
      state.velocity = [0, 0, -44];
    } else {
      state.position = [50, 16, 239];
      state.velocity = [0, 0, -24];
    }
    for (let tick = 1; tick < 30 && room.snapshot().aircraft[0].generation === before.generation; tick++) {
      room.step(tick*1000/30);
    }
    const after = room.snapshot().aircraft[0];
    assert.equal(after.generation, before.generation+1);
    assert.deepEqual(after.position, before.position);
  }
});

const trainer = aircraftDefinitions.trainer;
function fire(position: Vec3, heading: number, craft: 'trainer' | 'swift' = 'trainer') {
  const range = new StrikeRange('range', 0, undefined, terrain);
  const mount = aircraftDefinitions[craft].weaponMounts!;
  range.fire('gun', 'blue', pose(position, heading), mount, loadWeapons(mount, 'range'), 0);
  for (let t = 1; t <= 15; t++) range.step(t);
  return range.snapshot(null);
}

test('gun and Arc rounds hit the near valley wall when crossing and the target when firing along it', () => {
  for (const craft of ['trainer', 'swift'] as const) {
    const across = fire([-240,3,-245], -Math.PI/2, craft);
    const impact = across.events.find(e => e.kind === 'impact');
    assert.equal(impact?.shot, across.events[0].id);
    assert.ok(impact!.position[0] < -150);
    near(impact!.position[1], terrain.heightAt(impact!.position[0],impact!.position[2]));
    assert.equal(across.targets[0].health, 48);
    const along = fire([-81,3,-100], 0, craft);
    assert.ok(along.targets[0].health < 48);
    assert.equal(along.events.filter(e => e.kind === 'impact').length, 0);
  }
});

test('retained lock and release both require a clear sightline to the hull', () => {
  const range = new StrikeRange('crew', 0, undefined, terrain);
  const craft = aircraftDefinitions.bulwark, mounts = craft.crewMounts!;
  const mount = { ...craft.aimMount, position: [0,0,0] as Vec3 };
  const crew = loadCrew(mounts);
  crew.weapon = 'glide';
  const aim = { yaw: 0, pitch: 0 };
  const clear = pose([-81,47,-80]);
  range.updateLock('blue', clear, mount, aim, mounts, crew);
  assert.equal(crew.designation, 'west-1');
  const covered = pose([-240,47,-245], -Math.PI/2);
  range.fireCrew('blue', covered, mount, aim, mounts, crew, 1, false);
  assert.equal(crew.ammo.glide, mounts.glide!.ammo);
  range.updateLock('blue', clear, mount, aim, mounts, crew);
  range.updateLock('blue', covered, mount, aim, mounts, crew);
  assert.equal(crew.designation, null);
});

test('bomb sight and authoritative drop agree on early building impact', () => {
  const from = { ...pose([64,25,64]), velocity: [0,0,-30] as Vec3 }, mount = trainer.weaponMounts!;
  const range = new StrikeRange('range', 0, undefined, terrain);
  range.fire('bomb','blue',from,mount,loadWeapons(mount,'range'),0);
  const [drop] = range.snapshot(null).drops;
  const landing = bombLanding(drop.from, from.velocity, terrain);
  assert.deepEqual(drop.to, landing.to);
  near(drop.to[2], 18);
  // Falling the full 25 m to open ground would take about 67 ticks.
  assert.ok(drop.impact < 60);
  for (let tick = 1; tick <= drop.impact; tick++) range.step(tick);
  assert.deepEqual(range.snapshot(null).events.at(-1)?.position, drop.to);
});

test('all training spawns, ground targets, Route Assist legs and convoy road clear solid terrain', () => {
  for (const activity of activities) {
    const def = mission(activity), { terrain, runway } = maps[def.map];
    for (const spawn of [def.spawn.position, def.spawn.rotaryPosition]) {
      if (spawn) assert.equal(terrain.segmentBlocked(spawn, spawn), false, activity);
    }
    for (const { id, kind, position: [x,y,z] } of def.targets) {
      const ground = terrain.heightAt(x,z);
      const air = kind === 'air' || def.markerHeight === undefined;
      if (air) assert.ok(y > ground);
      else if (!def.theater) near(y, ground);
      assert.equal(terrain.obstacleAt([x,(air ? y : ground)+1,z]), undefined, id);
    }
    if (def.route) {
      let from = escortApproach;
      for (const to of [...def.route,def.route[0]]) {
        assert.equal(terrain.segmentBlocked(from,to), false);
        from = to;
      }
    }
    for (const dx of [-1,1]) for (const dz of [-1,1]) {
      // The ground under each runway corner is level, just below its surface.
      near(terrain.heightAt(runway.x+dx*runway.width/2, runway.z+dz*runway.length/2), runway.surface - airstrip.surface);
    }
  }
  // Wide enough for the convoy and the gun trucks, every 4 m of the way.
  for (const [id, route] of Object.entries(islandEscortTheater.routes)) {
    for (let i = 1; i < route.length; i++) {
      const [ax,, az] = route[i-1], [bx,, bz] = route[i], steps = Math.ceil(Math.hypot(bx-ax, bz-az) / 4);
      for (let s = 0; s <= steps; s++) for (const dx of [-5,0,5]) for (const dz of [-5,0,5]) {
        const x = ax + (bx-ax)*s/steps + dx, z = az + (bz-az)*s/steps + dz, y = maps.island.terrain.heightAt(x,z);
        assert.equal(maps.island.terrain.obstacleAt([x,y+1,z]), undefined, `${id} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
        assert.ok(y >= 0, `${id} stays out of the water at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
    }
  }
});
