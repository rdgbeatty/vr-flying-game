import type { RunStats } from './run-stats.ts';
import { STEP } from '../shared/flight.ts';
import { isGrounded, type FlightState } from '../shared/flight-state.ts';
import type { ServicePoint } from '../shared/maps.ts';
import { insideRunway } from '../shared/runway.ts';
import type { WeaponReadout } from '../shared/strike.ts';
import { crewWeapons, type CrewReadout } from '../shared/weapons.ts';
import type { Aircraft } from './room.ts';

const serviceTicks = Math.round(10 / STEP);
const pilotWeapons = ['gun', 'bomb'] as const;

export function createService(weapons?: WeaponReadout, crew?: CrewReadout) {
  return { point: undefined as ServicePoint | undefined, ticks: 0,
    pilotCapacity: weapons && { gun: weapons.gun, bomb: weapons.bomb },
    crewCapacity: crew && { ...crew.ammo } };
}

/** Sets what a full service restores after the aircraft is refitted for a new pilot. */
export function refitService(service: ReturnType<typeof createService>, weapons: WeaponReadout | undefined) {
  service.pilotCapacity = weapons && { gun: weapons.gun, bomb: weapons.bomb };
}

const roundsThisTick = (capacity: number, tick: number) =>
  Math.floor(capacity * tick / serviceTicks) - Math.floor(capacity * (tick - 1) / serviceTicks);

function repairAndRearmAircraft(aircraft: Aircraft, stats?: RunStats) {
  const { service: { ticks, pilotCapacity, crewCapacity }, weapons, crew } = aircraft;
  if (weapons && pilotCapacity) {
    for (const weapon of pilotWeapons) {
      const capacity = pilotCapacity[weapon], remaining = weapons[weapon];
      if (capacity !== null && remaining !== null) {
        weapons[weapon] = Math.min(capacity, remaining + roundsThisTick(capacity, ticks));
        if (stats) stats.restore(aircraft.spawn.id, weapons[weapon]! - remaining, aircraft.config.weaponMounts![weapon].id);
      }
    }
  }
  if (crew && crewCapacity) {
    for (const weapon of crewWeapons) {
      const capacity = crewCapacity[weapon];
      const remaining = crew.ammo[weapon];
      crew.ammo[weapon] = Math.min(capacity, remaining + roundsThisTick(capacity, ticks));
      if (stats && crew.ammo[weapon] > remaining) stats.restore(aircraft.spawn.id,
        crew.ammo[weapon] - remaining, aircraft.config.crewMounts![weapon]!.id);
    }
  }
  const capacity = aircraft.config.health;
  const health = aircraft.health;
  aircraft.health = Math.min(capacity, health + roundsThisTick(capacity, ticks));
  stats?.restore(aircraft.spawn.id, aircraft.health - health);
}

function friendlyServicePoint(state: FlightState, points: readonly ServicePoint[]) {
  if (!isGrounded(state) || Math.hypot(...state.velocity) >= 3) return undefined;
  const [x, , z] = state.position;
  for (const point of points) {
    if (!point.friendly) continue;
    if (point.kind === 'runway' ? insideRunway(x, z, point.runway) : state.model === 'rotary-wing' &&
      Math.abs(x - point.x) <= point.size / 2 && Math.abs(z - point.z) <= point.size / 2) return point;
  }
}

/** Returns true on the tick a service completes. */
export function stepService(aircraft: Aircraft, points: readonly ServicePoint[], stats?: RunStats) {
  const { service } = aircraft;
  const point = aircraft.health > 0 ? friendlyServicePoint(aircraft.state, points) : undefined;
  if (point !== service.point) {
    stats?.endService(aircraft.spawn.id, false);
    if (point) stats?.startService(aircraft.spawn.id, point.label, aircraft.state.position);
    service.point = point;
    service.ticks = 0;
  }
  if (point && service.ticks < serviceTicks) {
    service.ticks++;
    repairAndRearmAircraft(aircraft, stats);
    if (service.ticks === serviceTicks) {
      stats?.endService(aircraft.spawn.id, true);
      return true;
    }
  }
  return false;
}

export function serviceReadout(service: Aircraft['service']) {
  if (service.point) return { point: service.point.label, percent: Math.floor(service.ticks * 100 / serviceTicks) };
}
