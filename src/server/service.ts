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

const roundsThisTick = (capacity: number, tick: number) =>
  Math.floor(capacity * tick / serviceTicks) - Math.floor(capacity * (tick - 1) / serviceTicks);

function repairAndRearmAircraft(aircraft: Aircraft) {
  const { service: { ticks, pilotCapacity, crewCapacity }, weapons, crew } = aircraft;
  if (weapons && pilotCapacity) {
    for (const weapon of pilotWeapons) {
      const capacity = pilotCapacity[weapon], remaining = weapons[weapon];
      if (capacity !== null && remaining !== null) {
        weapons[weapon] = Math.min(capacity, remaining + roundsThisTick(capacity, ticks));
      }
    }
  }
  if (crew && crewCapacity) {
    for (const weapon of crewWeapons) {
      const capacity = crewCapacity[weapon];
      crew.ammo[weapon] = Math.min(capacity, crew.ammo[weapon] + roundsThisTick(capacity, ticks));
    }
  }
  const capacity = aircraft.config.health;
  aircraft.health = Math.min(capacity, aircraft.health + roundsThisTick(capacity, ticks));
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

export function stepService(aircraft: Aircraft, points: readonly ServicePoint[]) {
  const { service } = aircraft;
  const point = aircraft.health > 0 ? friendlyServicePoint(aircraft.state, points) : undefined;
  if (point !== service.point) {
    service.point = point;
    service.ticks = 0;
  }
  if (point && service.ticks < serviceTicks) {
    service.ticks++;
    repairAndRearmAircraft(aircraft);
  }
}

export function serviceReadout(service: Aircraft['service']) {
  if (service.point) return { point: service.point.label, percent: Math.floor(service.ticks * 100 / serviceTicks) };
}
