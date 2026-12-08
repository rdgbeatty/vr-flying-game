import { aircraftDefinitions, pitchCommand, yawCommand, type Archetype, type Station } from '../src/shared/aircraft.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { rangeMarkerHeight as targetMarkerHeight, rangeTargets as strikeTargets } from '../src/shared/missions/range.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import type { CrewAction } from '../src/shared/weapons.ts';
import { rotateVector, type Orientation, type Vec3 } from '../src/shared/flight-math.ts';
import { quantizeLaser, type LaserRay } from '../src/shared/laser.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import type { DefenseIntensity } from '../src/shared/missions/defense.ts';
import type { FlightPlan } from '../src/shared/missions/plan.ts';
import type { Activity } from '../src/shared/strike.ts';
import type { Award } from '../src/server/profiles.ts';
import { Room } from '../src/server/room.ts';

/** Crews the mode tests fly. Aircraft are always `blue` then `orange`, so seats are `blue/pilot`, `blue/observer` and so on. */
export const presets = {
  separate: ['trainer', 'trainer'],
  shared: ['bulwark'],
  fortress: ['fortress'],
  bomber: ['bomber'],
  rotary: ['helicopter'],
} satisfies Record<string, Archetype[]>;
export type Preset = keyof typeof presets;

const defaultMission = (preset: Preset): Activity => preset === 'fortress' ? 'escort' : preset === 'bomber' ? 'defense' : 'flight';

export function plan(preset: Preset, activity = defaultMission(preset), intensity?: DefenseIntensity): FlightPlan {
  return {
    mission: activity, aircraft: [...presets[preset]],
    ...(mission(activity).intensity ? { intensity: intensity ?? 'standard' } : {}),
  };
}

/**
 * A room that has already launched its plan, so players can claim seats aboard straight away. With `award` it is a
 * scored Arcade room.
 */
export function flyingRoom(code: string, preset: Preset, activity?: Activity, intensity?: DefenseIntensity,
  award?: (run: number, award: Award) => void) {
  const room = new Room(code, { mode: award ? 'arcade' : 'sandbox', plan: plan(preset, activity, intensity), award });
  room.begin();
  return room;
}

/** Where the tests hold a tool: just ahead of and below the gunner's eye, in the seat's frame. */
export const toolLens: Vec3 = [0.05, -0.2, -0.3];

/**
 * A seat-local tool ray, as the client sends for a held designator or Seeker, from `toolLens` toward the world
 * `point`, for an aircraft at `position` and `orientation` and a gunner's `station`.
 */
export function seekerRay(position: Vec3, orientation: Orientation, station: Pick<Station, 'eye' | 'heading'>, point: Vec3): LaserRay {
  const cos = Math.cos(station.heading), sin = Math.sin(station.heading);
  const [lx, ly, lz] = toolLens;
  const offset = rotateVector(orientation, station.eye[0] + cos * lx + sin * lz, station.eye[1] + ly, station.eye[2] - sin * lx + cos * lz);
  const [x, y, z, w] = orientation;
  const [ax, ay, az] = rotateVector([-x, -y, -z, w], point[0] - position[0] - offset[0], point[1] - position[1] - offset[1],
    point[2] - position[2] - offset[2]);
  return quantizeLaser(lx, ly, lz, cos * ax - sin * az, ay, sin * ax + cos * az);
}

/** A Bulwark crew in Crew training: its pilot and gunner, with helpers to send their input and step the room. */
export function training(solo = false) {
  const room = flyingRoom('ABCDE12345', 'shared', 'crew');
  const state = () => room.snapshot().aircraft[0];
  const strike = () => room.snapshot().strike!;
  const time = () => room.tick * STEP * 1000;
  const send = (id: string, message: Parameters<ReturnType<typeof flyingRoom>['handle']>[1]) => room.handle(id, message, time());
  for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
    if (solo && role === 'pilot') continue;
    room.join(id);
    send(id, { v, type: 'claim', seat: 'blue/' + role });
  }
  let seq = 0;
  const gunner = (action: CrewAction, generation = state().generation) =>
    send('gunner', { v, type: 'crew', seq: ++seq, generation, action });
  const pilot = (fire = false, roll = 0) => send('pilot', { v, type: 'flight', seq: ++seq, generation: state().generation,
    command: { ...neutralFlight(0.456), roll }, weapons: { gun: fire, assist: true } });
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) room.step(time() + STEP * 1000);
  };
  const aim = (index: number, fire = false, pitchOffset = 0, tools: { stick?: true } = {}) => {
    const { orientation, position, generation } = state();
    const mount = aircraftDefinitions.bulwark.aimMount;
    const offset = rotateVector(orientation, ...mount.position);
    const point = strikeTargets[index].position;
    const delta: Vec3 = [point[0] - position[0] - offset[0], targetMarkerHeight - position[1] - offset[1],
      point[2] - position[2] - offset[2]];
    const [x, y, z, w] = orientation;
    const [u, h, d] = rotateVector([-x, -y, -z, w], ...delta);
    send('gunner', { v, type: 'aim', seq: ++seq, generation, fire, command: {
      yaw: yawCommand(mount, Math.atan2(u, -d)), pitch: pitchCommand(mount, Math.atan2(h, Math.hypot(u, d)) + pitchOffset),
    }, ...tools });
  };
  return { room, state, strike, send, gunner, pilot, aim, step, next: () => ++seq };
}
