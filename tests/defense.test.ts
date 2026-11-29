import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { plan } from './rooms.ts';
import { fromMission, planProblem, readPlan } from '../src/shared/missions/plan.ts';
import { Room } from '../src/server/room.ts';
import type { Award } from '../src/server/profiles.ts';
import { aircraftDefinitions, pitchCommand, yawCommand } from '../src/shared/aircraft.ts';
import { defenseDrones, payloadReady, type DefenseIntensity } from '../src/shared/missions/defense.ts';
import { STEP } from '../src/shared/flight.ts';
import { orientationFromEuler, rotateVector, type Vec3 } from '../src/shared/flight-math.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { tracerSpeed } from '../src/shared/weapons.ts';

/** A gunner aboard without a pilot gets the autopilot, so tests of an empty aircraft leave the gunner seat empty too. */
function sortie(intensity: DefenseIntensity = 'standard', activity: 'defense' | 'endless' = 'defense', awards?: Award[],
  gunnerAboard = true) {
  const room = awards ? new Room('ABCD123456', {
    mode: 'arcade', plan: { ...fromMission(activity), intensity },
    award: (_run, award) => awards.push(award),
  }) : flyingRoom('ABCD123456', 'bomber', activity, intensity);
  if (awards) room.begin();
  const strike = () => room.snapshot().strike!;
  const ship = () => room.snapshot().aircraft[0];
  let seq = 0;
  let previous: (Vec3 | undefined)[] = [];
  const time = () => room.tick * STEP * 1000;
  const send = (id: string, message: Parameters<ReturnType<typeof flyingRoom>['handle']>[1]) => room.handle(id, message, time());
  const claimPilot = () => send('pilot', { v, type: 'claim', seat: 'blue/pilot' });
  for (const id of ['pilot', 'gunner']) {
    room.join(id);
    if (awards) room.setProfile(id, id, { balance: 0, owned: ['bomber'], cleared: {} });
  }
  if (gunnerAboard) send('gunner', { v, type: 'claim', seat: 'blue/observer' });
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      previous = strike().targets.map((entry) => entry.position);
      room.step(time() + STEP * 1000);
    }
  };
  const drop = (id: string) => send(id, { v, type: 'drop', seq: ++seq, generation: ship().generation });
  const command = (action: 'cycle' | 'launch') =>
    send('gunner', { v, type: 'crew', seq: ++seq, generation: ship().generation, action });
  const aim = (target: number, fire = false) => {
    const { orientation, position, generation } = ship();
    const mount = aircraftDefinitions.bomber.aimMount;
    const drone = strike().targets[target].position!;
    const old = previous[target] ?? drone;
    const ticks = Math.hypot(drone[0] - position[0], drone[1] - position[1], drone[2] - position[2]) / (tracerSpeed * STEP);
    const offset = rotateVector(orientation, ...mount.position);
    const [x, y, z, w] = orientation;
    const body = rotateVector([-x, -y, -z, w],
      drone[0] + (drone[0] - old[0]) * ticks - position[0] - offset[0],
      drone[1] + (drone[1] - old[1]) * ticks - position[1] - offset[1],
      drone[2] + (drone[2] - old[2]) * ticks - position[2] - offset[2]);
    const [u, h, d] = rotateVector(orientationFromEuler(0, -mount.heading, 0), ...body);
    send('gunner', { v, type: 'aim', seq: ++seq, generation, fire, command: {
      yaw: yawCommand(mount, Math.atan2(u, -d)), pitch: pitchCommand(mount, Math.atan2(h, Math.hypot(u, d))),
    } });
  };
  return { room, strike, ship, send, claimPilot, step, drop, command, aim, seq: () => ++seq };
}

test('rear gunner and pilot complete a two-wave bombing sortie with shared damage and a single payload', () => {
  const awards: Award[] = [];
  const { room, strike, ship, claimPilot, step, drop, command, aim } = sortie('standard', 'defense', awards);
  claimPilot();
  drop('pilot');
  assert.equal(ship().weapons!.bomb, 1);
  assert.equal(strike().defense!.stage, 'checkpoint');
  step(100);
  assert.equal(strike().defense!.wave, 1);
  assert.ok(strike().defense!.hull < 100);
  assert.ok(strike().events.some(({ kind }) => kind === 'hull'));
  assert.notDeepEqual(strike().targets[0].position, defenseDrones[0].position);

  aim(0);
  for (let i = 0; i < 28 && strike().targets[0].health > 0; i++) {
    aim(0, true);
    step();
  }
  assert.equal(strike().targets[0].health, 0);
  assert.ok(strike().events.some(({ kind, station }) => kind === 'gun' && station === 'observer'));
  command('cycle');
  aim(1);
  command('launch');
  step(12);
  assert.equal(strike().targets[1].health, 0);

  for (let i = 0; i < 350 && !strike().complete; i++) {
    const snapshot = strike();
    assert.notEqual(snapshot.defense!.stage, 'lost');
    if (snapshot.defense!.stage === 'payload' && payloadReady(ship().position)) {
      drop('gunner');
      assert.equal(ship().weapons!.bomb, 1);
      drop('pilot');
      drop('pilot');
      assert.equal(ship().weapons!.bomb, 0);
      assert.equal(strike().drops.filter((shot) => shot.style === 'payload').length, 1);
    }
    const target = snapshot.targets.findIndex((drone) => drone.active && drone.health > 0);
    if (target !== -1 && ship().crew!.readyAt.burst <= room.tick) {
      aim(target);
      command('launch');
    }
    step();
  }
  // The exit lies beyond the waves. Continue at cruise until the exit gate.
  step(250);
  assert.equal(strike().defense!.stage, 'secured');
  assert.equal(strike().defense!.wave, 2);
  assert.equal(strike().complete, true);
  assert.equal(strike().score, 850);
  // Both seated players earn each of the four kills, then the first clear (which records the time) and any time bonus.
  const kills = awards.filter(({ kind }) => kind === 'kills');
  assert.deepEqual(kills.map(({ id }) => id), [1, 2, 3, 4].flatMap((n) => [`pilot/defense/kills/${n}`, `gunner/defense/kills/${n}`]));
  const clears = awards.filter(({ kind }) => kind === 'clear');
  assert.deepEqual(clears.map(({ profile, credits }) => [profile, credits]), [['pilot', 80], ['gunner', 80]]);
  assert.ok(clears.every(({ cleared }) => cleared?.mission === 'defense' && cleared.seconds > 0));
  const seconds = clears[0].cleared!.seconds;
  assert.deepEqual(awards.filter(({ kind }) => kind === 'time').map(({ id }) => id),
    ['pilot', 'gunner'].flatMap((profile) => [60, 40].filter((limit) => seconds < limit).map((limit) => `${profile}/defense/time/${limit}`)));
  assert.equal(room.phase, 'debrief');
  step(150);
  assert.equal(strike().score, 850);
});

test('an undefended sortie fails, pauses on pilot departure, and retries with the chosen intensity', () => {
  const { room, strike, ship, send, claimPilot, step, seq } = sortie('hard', 'defense', undefined, false);
  step(100);
  assert.equal(strike().defense!.wave, 0);
  assert.equal(strike().defense!.stage, 'checkpoint');
  claimPilot();
  step(75);
  assert.ok(strike().drops.some((shot) => shot.style === 'enemy'));
  send('pilot', { v, type: 'release' });
  const before = strike();
  const beforeTick = room.tick;
  step(120);
  assert.deepEqual(strike().defense, before.defense);
  assert.deepEqual(strike().targets, before.targets);
  assert.equal(strike().drops[0].impact - room.tick, before.drops[0].impact - beforeTick);
  claimPilot();
  step(450);
  assert.equal(strike().defense!.stage, 'lost');
  assert.equal(strike().defense!.hull, 0);
  assert.equal(strike().complete, false);
  assert.equal(strike().drops.length, 0);
  send('gunner', { v, type: 'reset' });
  assert.equal(strike().run, 0);
  send('pilot', { v, type: 'restart', seq: seq(), run: 0 });
  assert.equal(strike().run, 1);
  assert.equal(strike().defense!.intensity, 'hard');
  assert.equal(strike().defense!.stage, 'checkpoint');
  assert.equal(strike().defense!.hull, 100);
  assert.equal(ship().weapons!.bomb, 1);
  assert.equal(room.snapshot().aircraft.length, 1);
});

test('sortie intensity is validated and affects unopposed damage', () => {
  assert.equal(planProblem(plan('bomber', 'defense', 'relaxed'), 'sandbox'), undefined);
  assert.equal(readPlan({ ...plan('bomber', 'defense'), intensity: 'unknown' }), null);
  assert.equal(planProblem({ ...plan('fortress', 'escort'), intensity: 'hard' }, 'sandbox'), 'That mission has no difficulty setting.');
  const relaxed = sortie('relaxed');
  const hard = sortie('hard');
  for (const scenario of [relaxed, hard]) { scenario.claimPilot(); scenario.step(180); }
  assert.ok(relaxed.strike().defense!.hull > hard.strike().defense!.hull);
});

test('endless defense repeats waves and replenishes gunner ammo while keeping the score', () => {
  const awards: Award[] = [];
  const { room, strike, ship, claimPilot, step, command, drop, aim } = sortie('relaxed', 'endless', awards);
  claimPilot();
  command('cycle');
  drop('pilot');
  assert.equal(ship().weapons!.bomb, 0);
  for (let elapsed = 0; elapsed < 620; elapsed++) {
    const target = strike().targets.findIndex((drone) => drone.active && drone.health > 0);
    if (target !== -1 && ship().crew!.readyAt.burst <= room.tick) {
      aim(target);
      command('launch');
    }
    step();
  }
  assert.equal(strike().defense!.stage, 'survive');
  assert.equal(strike().defense!.wave, 3);
  assert.equal(strike().score, 700);
  assert.equal(strike().complete, false);
  assert.equal(ship().crew!.ammo.burst, 4);
  // Six kills for each seated player. Endless defense never completes and pays only for kills.
  assert.equal(awards.length, 12);
  assert.equal(new Set(awards.map(({ id }) => id)).size, 12);
  assert.ok(awards.every(({ kind, credits }) => kind === 'kills' && credits === 5));
});
