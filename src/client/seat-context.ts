import { aircraftDefinitions, poweredStation, type AircraftDefinition, type SeatRole, type Station } from '../shared/aircraft.ts';
import type { AircraftSnapshot, SeatSnapshot, Snapshot } from '../shared/protocol.ts';
import type { Profile } from '../shared/progression.ts';
import { armsPilots } from '../shared/missions/catalog.ts';

/**
 * What the local player's seat may do. Derived from server state by `deriveSeat`;
 * input, cockpit and HUD code read it and never set it.
 */
export interface SeatCapabilities {
  readonly role: SeatRole | undefined;
  /** The station flies the aircraft. Otherwise it aims a gun mount. */
  readonly flies: boolean;
  /** A pilot with fixed guns and bombs, except in Endless defense. */
  readonly armedAircraft: boolean;
  /** A scored sortie where this profile has not bought Arcade payload. */
  readonly payloadLocked: boolean;
  /** The pilot of an aircraft with a gunner station. */
  readonly crewPilot: boolean;
  /** An armed pilot whose bomb is the Bomber Defense payload. */
  readonly payloadPilot: boolean;
  readonly rotaryPilot: boolean;
  /** The observer seat of an aircraft with crew weapons. */
  readonly gunner: boolean;
  readonly glideAvailable: boolean;
  /** The observer seat of a powered turret slewed with the two-handed yoke: the Bulwark nose or the Lantern ball. */
  readonly poweredTurret: boolean;
  /** A gunner with the Portside Gunship's fore-and-aft aiming lever. */
  readonly windowGun: boolean;
  /** A gunner with the Portside Gunship scope. */
  readonly scopeAvailable: boolean;
  /** The room host, who may restart the mission. */
  readonly host: boolean;
}

export interface SeatContext {
  readonly seat?: SeatSnapshot;
  /** The other seat in the same aircraft, offered only in Assisted Crew rooms. */
  readonly alternateSeat?: SeatSnapshot;
  readonly flight?: AircraftSnapshot;
  readonly definition?: AircraftDefinition;
  readonly station?: Station;
  readonly capabilities: SeatCapabilities;
}

export const noCapabilities: SeatCapabilities = Object.freeze({
  role: undefined, flies: false, armedAircraft: false, payloadLocked: false, crewPilot: false, payloadPilot: false,
  rotaryPilot: false, gunner: false, glideAvailable: false, poweredTurret: false, windowGun: false, scopeAvailable: false, host: false,
});

export const unseated: SeatContext = Object.freeze({ capabilities: noCapabilities });

export function deriveSeat(snapshot: Snapshot | undefined, playerId: string | undefined, profile: Profile | undefined): SeatContext {
  if (!snapshot) return unseated;
  const chosen = snapshot.seats.find((entry) => entry.occupant === playerId);
  const host = snapshot.host === playerId;
  const payloadLocked = Boolean(snapshot.mode === 'arcade' && snapshot.plan.mission !== 'defense' && !profile?.owned.includes('payload'));
  const flight = chosen && snapshot.aircraft.find((craft) => craft.id === chosen.aircraftId);
  // A seat chosen in the briefing has no aircraft yet. The player stays in the lobby until launch.
  if (!chosen || !flight) return { capabilities: { ...noCapabilities, payloadLocked, host } };
  const seat = chosen;
  // The autopilot covers an empty pilot seat, so a crew can always trade seats aboard a two-seater.
  const alternateSeat = snapshot.seats.find((other) => other.aircraftId === seat.aircraftId && other.id !== seat.id);
  const definition: AircraftDefinition = aircraftDefinitions[flight.archetype];
  const station = definition.stations.find((entry) => entry.role === seat.role);
  const role = seat.role;
  const armedAircraft = Boolean(flight.weapons && role === 'pilot' && (!snapshot.strike || armsPilots(snapshot.strike.activity)));
  const gunner = Boolean(flight.crew && role === 'observer');
  return {
    seat, alternateSeat, flight, definition, station,
    capabilities: {
      role,
      flies: station?.input === 'flight',
      armedAircraft,
      payloadLocked,
      crewPilot: Boolean(flight.crew && role === 'pilot'),
      payloadPilot: Boolean(armedAircraft && snapshot.strike?.defense),
      rotaryPilot: definition.model === 'rotary-wing' && role === 'pilot',
      gunner,
      glideAvailable: gunner && Boolean(definition.crewMounts?.glide),
      poweredTurret: role === 'observer' && poweredStation(definition.gunner?.station),
      windowGun: gunner && definition.gunner?.station === 'port-window',
      scopeAvailable: gunner && Boolean(definition.gunner?.scope),
      host,
    },
  };
}

/** The Assisted Crew seat change offered on the desktop panel and the crew screen. */
export interface SeatSwitchOffer {
  /** Desktop button text, or empty when no seat change is offered. */
  readonly label: string;
  readonly available: boolean;
}

export const noSeatSwitch: SeatSwitchOffer = Object.freeze({ label: '', available: false });

export function seatSwitchOffer({ alternateSeat: target, flight }: SeatContext, pending: boolean): SeatSwitchOffer {
  if (!target) return noSeatSwitch;
  const label = pending ? 'Switching…' : target.occupant ? 'Seat occupied' :
    target.role === 'pilot' ? 'Take controls' : flight?.crew ? 'Switch to gunner' : 'Switch to observer';
  return { label, available: !pending && !target.occupant };
}

/** Whether a pilot is flying, including the Assisted Crew autopilot. */
export function pilotPresent(snapshot: Snapshot, flight: AircraftSnapshot) {
  return Boolean(flight.autopilot) ||
    snapshot.seats.some((seat) => seat.aircraftId === flight.id && seat.role === 'pilot' && seat.occupant);
}
