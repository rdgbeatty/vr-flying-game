import type { AircraftDefinition, Spawn } from '../shared/aircraft.ts';
import { SIM_HZ } from '../shared/flight.ts';
import type { FlightState } from '../shared/flight-state.ts';
import { GRAVITY, type Vec3 } from '../shared/flight-math.ts';
import { boundaryClearance, type MapDefinition } from '../shared/maps.ts';
import { captureStraightLevel, type StraightLevel } from './straight-level.ts';

export function approachSpawn(spawn: Spawn, wreck: Vec3, config: AircraftDefinition, map: MapDefinition): Spawn {
  const rotor = config.model === 'rotary-wing';
  const kind = rotor ? 'helipad' : 'runway';
  let nearest: MapDefinition['servicePoints'][number] | undefined;
  let best = Infinity;
  for (const point of map.servicePoints) {
    if (!point.friendly || point.kind !== kind) continue;
    const { x, z } = point.kind === 'runway' ? point.runway : point;
    const distance = (x - wreck[0]) ** 2 + (z - wreck[2]) ** 2;
    if (distance < best) {
      nearest = point;
      best = distance;
    }
  }
  if (!nearest) return spawn;
  const { terrain } = map;
  if (nearest.kind === 'helipad') {
    const { x, z } = nearest;
    return { ...spawn, position: [x, terrain.heightAt(x, z) + 16, z] };
  }
  const { runway } = nearest;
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
  bounds: MapDefinition['bounds'], tick: number) {
  const [x, y, z] = state.position, [vx, vy, vz] = state.velocity;
  const { area, ceiling, maxEdgeTurnLead = Infinity } = bounds;
  const clearance = boundaryClearance(bounds, x, z);
  const turnTime = config.model === 'fixed-wing' ?
    1 + Math.hypot(vx, vz) / (GRAVITY * Math.tan(config.bankLimit * 0.95)) : 2.5;
  const warningTime = turnTime + 5;
  const projected = boundaryClearance(bounds, x + vx * warningTime, z + vz * warningTime);
  const outbound = area || x * vx + z * vz >= 0;
  // The warning can look farther ahead, but the turn must start within the map's offshore buffer when provided.
  const nearEdge = clearance <= 0 || outbound && clearance <= maxEdgeTurnLead &&
    boundaryClearance(bounds, x + vx * turnTime, z + vz * turnTime) <= 0;
  const nearCeiling = y >= ceiling - 15 || y + Math.max(0, vy) * 2.5 >= ceiling;
  if (craft.recovery) {
    if (clearance > 130 && projected > 0 && y < ceiling - 65 && y + vy * 8 < ceiling) {
      craft.recovery = undefined;
      craft.boundary = undefined;
      craft.warningSince = undefined;
      return;
    }
  } else {
    const warn = projected <= 0 || clearance < 110 || y > ceiling - 65 || y + vy * 8 >= ceiling;
    craft.boundary = warn ? 'warning' : undefined;
    craft.warningSince = warn ? craft.warningSince ?? tick : undefined;
    if (!(nearEdge || nearCeiling) || craft.warningSince === undefined || tick - craft.warningSince < SIM_HZ) return;
    craft.recovery = { ...captureStraightLevel(state), turn: false };
    craft.boundary = 'returning';
  }
  const course = craft.recovery;
  if (nearEdge) course.turn = true;
  if (course.turn) {
    const centreX = area ? (area.west + area.east) / 2 : 0;
    const centreZ = area ? (area.north + area.south) / 2 : 0;
    course.heading = Math.atan2(x - centreX, z - centreZ);
  }
  if (nearCeiling) course.altitude = ceiling - 100;
  if (state.model === 'rotary-wing') {
    course.forwardSpeed = course.turn ? 15 * Math.max(0, Math.cos(course.heading - state.heading)) : 0;
  }
}
