import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FlightAudio } from '../src/client/audio/flight-audio.ts';
import { loops, shots, type Mix } from '../src/client/audio/mixer.ts';
import { deriveSeat, unseated } from '../src/client/seat-context.ts';
import { savedCockpitSettings } from '../src/client/settings.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { flyingRoom, training } from './rooms.ts';

function recorder() {
  const layers = new Map<string, { level: number; rate: number; pan: number }>();
  const cues: string[] = [];
  const dips: number[] = [];
  const mix: Mix = {
    loop(name, level, rate = 1, pan = 0) { layers.set(name, { level, rate, pan }); },
    play(name, level) { if (level > 0) cues.push(name); },
    duck(seconds) { dips.push(seconds); },
  };
  const audio = new FlightAudio(mix);
  return { audio, layer: (name: string) => layers.get(name)!, cues, dips };
}

test('the flight sound bank contains complete mono PCM samples with headroom and clean loop joins', () => {
  for (const name of [...loops, ...shots]) {
    const file = readFileSync(new URL(`../src/client/audio/${name}.wav`, import.meta.url));
    assert.equal(file.toString('ascii', 8, 12), 'WAVE', name);
    assert.equal(file.readUInt16LE(20), 1);
    assert.equal(file.readUInt16LE(22), 1);
    assert.equal(file.readUInt16LE(34), 16);
    assert.equal(file.readUInt32LE(40), file.length - 44);
    let peak = 0;
    for (let i = 44; i < file.length; i += 2) peak = Math.max(peak, Math.abs(file.readInt16LE(i)));
    assert.ok(peak > 1000 && peak < 30000, name);
    assert.ok(Math.abs(file.readInt16LE(44) - file.readInt16LE(file.length - 2)) < 4000, name);
  }
});

test('steady power recedes, airspeed brings up wind and only the nearby wingman is panned', () => {
  const { audio, layer, cues } = recorder();
  const room = flyingRoom('0123456789', 'separate');
  room.join('a');
  room.handle('a', { type: 'claim', v, seat: 'blue/pilot' }, 0);
  const snapshot = room.snapshot();
  const seat = deriveSeat(snapshot, 'a', undefined);
  const plane = seat.flight!;
  const other = snapshot.aircraft[1];
  other.position = [...plane.position];
  other.position[0] += 15;
  audio.receive(snapshot, seat, unseated, 0, 'seat');
  assert.equal(layer('hangar').level, 0);
  const start = layer('prop'), air = layer('air');
  assert.ok(layer('wingman').pan > 0 && layer('wingman').level > 0);
  for (let i = 1; i <= 100; i++) audio.receive(snapshot, seat, seat, i * 50, 'seat');
  assert.ok(layer('prop').level < start.level * 0.7);
  const before = structuredClone(seat);
  plane.throttle = 1;
  plane.velocity = [0, 0, -80];
  other.position[0] += 200;
  audio.receive(snapshot, seat, before, 5100, 'seat');
  assert.ok(layer('prop').rate > start.rate && layer('air').level > air.level);
  assert.equal(layer('wingman').level, 0);
  plane.aero!.onRunway = true;
  audio.receive(snapshot, seat, before, 6000, 'seat');
  assert.ok(layer('runway').level > 0 && cues.includes('touch'));
  audio.receive(snapshot, seat, seat, 6050, 'seat');
  assert.equal(cues.filter(name => name === 'touch').length, 1);
  audio.rest(true);
  assert.ok(layer('hangar').level > 0);
  assert.equal(layer('prop').level + layer('runway').level + layer('air').level, 0);
});

test('a stall takes priority over critical damage, both dip the mix and repeated snapshots stay quiet', () => {
  const { audio, cues, dips, layer } = recorder();
  const snapshot = training().room.snapshot();
  const seat = deriveSeat(snapshot, 'pilot', undefined);
  const flight = seat.flight!;
  flight.health = 1;
  flight.aero!.stall = 'stalled';
  audio.receive(snapshot, seat, seat, 200, 'seat');
  audio.receive(snapshot, seat, seat, 300, 'seat');
  assert.deepEqual(cues, ['stall']);
  flight.aero!.stall = 'normal';
  audio.receive(snapshot, seat, seat, 510, 'seat');
  audio.receive(snapshot, seat, seat, 3100, 'seat');
  assert.deepEqual(cues, ['stall', 'caution', 'caution']);
  assert.equal(dips.length, 2);
  flight.health = 0;
  audio.receive(snapshot, seat, seat, 5000, 'seat');
  assert.equal(cues.length, 3);
  assert.equal(layer('prop').level + layer('air').level, 0);
});

test('only the gunner hears seeker acquisition and lock, and changing seats or losing the target clears it', () => {
  const { audio, layer } = recorder();
  const snapshot = training().room.snapshot();
  const gunner = deriveSeat(snapshot, 'gunner', undefined);
  const pilot = deriveSeat(snapshot, 'pilot', undefined);
  const flight = gunner.flight!;
  flight.seeker = { target: 'a', ray: [0, 0, 0, 0, 0, -1000] };
  audio.receive(snapshot, gunner, unseated, 0, 'seat');
  const start = layer('track');
  audio.receive(snapshot, gunner, gunner, 800, 'seat');
  assert.ok(start.level > 0 && layer('track').rate > start.rate);
  flight.seeker.locked = true;
  audio.receive(snapshot, gunner, gunner, 1000, 'seat');
  assert.ok(layer('steady').level > 0);
  assert.equal(layer('track').level, 0);
  audio.receive(snapshot, pilot, gunner, 1100, 'seat');
  assert.equal(layer('steady').level, 0);
  flight.seeker = undefined;
  audio.receive(snapshot, gunner, pilot, 1300, 'seat');
  assert.equal(layer('track').level + layer('steady').level, 0);
  audio.receive(snapshot, gunner, gunner, 1700, 'bomb');
  assert.equal(layer('prop').level, 0);
  assert.ok(layer('air').level > 0);
});

test('a rocket has exhaust, a rack release clunks, distant impacts and the wingman taking damage stay quiet', () => {
  const { audio, cues } = recorder();
  const { aircraft, strike } = training().room.snapshot();
  const flight = aircraft[0];
  const event = { id: 1, tick: 5, aircraftId: flight.id, position: flight.position };
  strike!.missiles = [{ id: 1, aircraftId: flight.id, kind: 'rocket', position: flight.position, heading: [0, 0, -1] }];
  audio.event({ ...event, kind: 'drop' }, strike!, flight, true);
  audio.event({ ...event, kind: 'impact', shot: 1 }, strike!, flight, true);
  audio.event({ ...event, kind: 'drop', id: 2 }, strike!, flight, true);
  audio.event({ ...event, kind: 'aircraft-hit', aircraftId: 'orange' }, strike!, flight, false);
  audio.event({ ...event, kind: 'flak-burst', position: [10000, 0, 0] }, strike!, flight, false);
  assert.deepEqual(cues, ['launch', 'blast', 'latch']);
});

test('muting the flight bed persists independently of master volume and stale values are ignored', () => {
  const settings = savedCockpitSettings({ getItem: key => key === 'flight-ambience' ? '0' : '2.1' });
  assert.equal(settings.ambience, 0);
  assert.equal(settings.volume, 1);
});

test('the browser remembers the stick expo, and ignores a value that is not a choice', () => {
  const saved = (value: string) => savedCockpitSettings({ getItem: key => key === 'flight-expo' ? value : null }).expo;
  assert.equal(saved('0.5'), 0.5);
  assert.equal(saved('0.55'), 0);
});

test('the Kestrel uses the rotor layer and the release cue ignores a flickering sight', () => {
  const { audio, layer, cues } = recorder();
  const room = flyingRoom('0123456789', 'rotary', 'flight');
  room.join('a');
  room.handle('a', { type: 'claim', v, seat: 'blue/pilot' }, 0);
  const snapshot = room.snapshot();
  const seat = deriveSeat(snapshot, 'a', undefined);
  audio.receive(snapshot, seat, unseated, 0, 'seat');
  assert.equal(layer('prop').level, 0);
  assert.ok(layer('rotor').level > 0);
  audio.releaseWindow(500);
  audio.releaseWindow(700);
  audio.releaseWindow(2000);
  assert.deepEqual(cues, ['latch', 'radio', 'radio']);
});
