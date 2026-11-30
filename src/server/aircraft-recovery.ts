import type { AircraftDefinition, Spawn } from '../shared/aircraft.ts';
import { SIM_HZ } from '../shared/flight.ts';
import type { FlightState } from '../shared/flight-state.ts';
import { GRAVITY, type Vec3 } from '../shared/flight-math.ts';
import type { MapDefinition } from '../shared/maps.ts';
import type { Runway } from '../shared/runway.ts';
import { captureStraightLevel, type StraightLevel } from './straight-level.ts';

interface RespawnAirfield { runway: Runway; helipad?: Vec3 }

export function respawnAirfields(map: MapDefinition): readonly RespawnAirfield[] {
  return [{ runway: map.runway, helipad: map.helipad }];
}

export function approachSpawn(spawn: Spawn, wreck: Vec3, config: AircraftDefinition, map: MapDefinition,
  fields = respawnAirfields(map)): Spawn {
  const rotor = config.model === 'rotary-wing';
  const padsAvailable = rotor && fields.some(field => field.helipad);
  const distance = ({ runway, helipad }: RespawnAirfield) => {
    if (padsAvailable && !helipad) return Infinity;
    const x = (rotor ? helipad?.[0] : undefined) ?? runway.x;
    const z = (rotor ? helipad?.[2] : undefined) ?? runway.z;
    return (x - wreck[0]) ** 2 + (z - wreck[2]) ** 2;
  };
  const nearest = fields.reduce((best, field) => distance(field) < distance(best) ? field : best);
  const { runway, helipad } = nearest;
  const { terrain } = map;
  if (rotor) {
    const x = helipad?.[0] ?? runway.x, z = helipad?.[2] ?? runway.z;
    return { ...spawn, position: [x, Math.max(helipad?.[1] ?? runway.surface, terrain.heightAt(x, z)) + 16, z] };
  }
  const side = wreck[2] >= runway.z ? 1 : -1;
  const z = runway.z + side * (runway.length / 2 + 220);
  const y = Math.max(runway.surface, terrain.heightAt(runway.x, z), terrain.heightAt(runway.x, z - side * 110)) + 55;
  return { ...spawn, position: [runway.x, y, z], heading: side === 1 ? 0 : Math.PI };
}

export interface BoundaryRecovery {
  boundary?: 'warning' | 'returning';
  warningSince?: number;
  recovery?: StraightLevel & { turn: boolean };
}

/** Gives a warning before handing the flight controls to Assisted Crew. */
export function updateBoundary(craft: BoundaryRecovery, state: FlightState, config: AircraftDefinition,
  { radius, ceiling }: MapDefinition['bounds'], tick: number) {
  const [x, y, z] = state.position, [vx, vy, vz] = state.velocity;
  const horizontal = Math.hypot(x, z);
  const turnTime = config.model === 'fixed-wing' ?
    1 + Math.hypot(vx, vz) / (GRAVITY * Math.tan(config.bankLimit * 0.95)) : 2.5;
  const warningTime = turnTime + 5;
  const projected = Math.hypot(x + vx * warningTime, z + vz * warningTime);
  const outbound = x * vx + z * vz >= 0;
  const nearEdge = horizontal >= radius || outbound && Math.hypot(x + vx * turnTime, z + vz * turnTime) >= radius;
  const nearCeiling = y >= ceiling - 15 || y + Math.max(0, vy) * 2.5 >= ceiling;
  if (craft.recovery) {
    if (horizontal < radius - 130 && projected < radius && y < ceiling - 65 && y + vy * 8 < ceiling) {
      craft.recovery = undefined;
      craft.boundary = undefined;
      craft.warningSince = undefined;
      return;
    }
  } else {
    const warn = projected >= radius || horizontal > radius - 110 || y > ceiling - 65 || y + vy * 8 >= ceiling;
    craft.boundary = warn ? 'warning' : undefined;
    craft.warningSince = warn ? craft.warningSince ?? tick : undefined;
    if (!(nearEdge || nearCeiling) || craft.warningSince === undefined || tick - craft.warningSince < SIM_HZ) return;
    craft.recovery = { ...captureStraightLevel(state), turn: false };
    craft.boundary = 'returning';
  }
  const course = craft.recovery;
  if (nearEdge) course.turn = true;
  if (course.turn) course.heading = Math.atan2(x, z);
  if (nearCeiling) course.altitude = ceiling - 100;
  if (state.model === 'rotary-wing') {
    course.forwardSpeed = course.turn ? 15 * Math.max(0, Math.cos(course.heading - state.heading)) : 0;
  }
}
