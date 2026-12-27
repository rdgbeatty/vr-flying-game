import { aircraftDefinition, poweredStation, type AircraftDefinition, type SeatRole, type Station } from '../shared/aircraft.ts';
import type { AircraftSnapshot, SeatSnapshot, SeatSwapRequest, Snapshot } from '../shared/protocol.ts';
import type { Item, Profile } from '../shared/progression.ts';
import { armsPilots, mission, suppliesPayload } from '../shared/missions/catalog.ts';
import { showsCrewmate } from '../shared/crew-pose.ts';
import { lineUpOffer } from '../shared/line-up.ts';
import { maps } from '../shared/maps.ts';
import { fittedAircraft, payloadItem } from '../shared/upgrades.ts';
import { firesRockets, gunnerReach, standardReach, type GunnerReach } from '../shared/weapons.ts';
import { airfieldWarning, type AirfieldWarning } from './flight-text.ts';

/**
 * What the local player's seat may do. Derived from server state by `deriveSeat`;
 * input, cockpit and HUD code read it and never set it.
 */
export interface SeatCapabilities {
  readonly role: SeatRole | undefined;
  /** The station flies the aircraft. Otherwise it aims a gun mount. */
  readonly flies: boolean;
  /** A pilot whose mission arms their fixed guns or bombs. */
  readonly armedAircraft: boolean;
  /** No bombs to drop: the mission carries none, or it is scored and this player has not bought Bombs. */
  readonly payloadLocked: boolean;
  /** The release trigger fires the Kestrel's rockets rather than dropping bombs. */
  readonly rockets: boolean;
  /** The pilot of an aircraft with a gunner station. */
  readonly crewPilot: boolean;
  /** An armed pilot whose bomb is the Bomber Defense payload. */
  readonly payloadPilot: boolean;
  readonly rotaryPilot: boolean;
  /** The observer seat of an aircraft with crew weapons. */
  readonly gunner: boolean;
  /** A gunner who has the glide stick, at a station with a glide bomb. As with every tool, Arcade needs it bought. */
  readonly glideAvailable: boolean;
  /**
   * A gunner choosing between two built-in guns, the Portside and Lantern's turret and Burst cannon. In VR only they
   * cycle with A or X; everywhere else the tool in hand is the weapon ([ADR 63](../../docs/adr/63-gunner-tools.md)).
   */
  readonly gunChoice: boolean;
  /** A gunner who has the laser designator, at a station that carries its missiles ([ADR 63](../../docs/adr/63-gunner-tools.md)). */
  readonly designator: boolean;
  /** That designator is the Bulwark nose's pull-down scope rather than a handheld one ([ADR 85](../../docs/adr/85-gunner-stations.md)). */
  readonly laserScope: boolean;
  /** A gunner who has the Seeker, at a station that carries it ([ADR 63](../../docs/adr/63-gunner-tools.md)). */
  readonly seeker: boolean;
  /** That Seeker is the lid on the Bulwark nose's yoke rather than a handheld one ([ADR 85](../../docs/adr/85-gunner-stations.md)). */
  readonly seekerLid: boolean;
  /** The observer seat of a powered turret slewed with the two-handed yoke: the Bulwark nose or the Lantern ball. */
  readonly poweredTurret: boolean;
  /** A gunner with the Portside Gunship's fore-and-aft aiming lever. */
  readonly windowGun: boolean;
  /** A gunner with the Portside Gunship scope. */
  readonly scopeAvailable: boolean;
  /** The gunner's turret holds its point while the aircraft moves ([ADR 64](../../docs/adr/64-progression-and-economy.md)). */
  readonly stabiliser: boolean;
  /** The gunner's sight marks where to aim at a moving target. */
  readonly pipper: boolean;
  /** How far the gunner's guided weapons reach. */
  readonly reach: GunnerReach;
  /** The room host, who may restart the mission. */
  readonly host: boolean;
}

export interface SeatContext {
  readonly seat?: SeatSnapshot;
  /** The other seat in the same aircraft, available for an empty-seat move or a crew swap. */
  readonly alternateSeat?: SeatSnapshot;
  readonly seatSwap?: SeatSwapRequest;
  readonly flight?: AircraftSnapshot;
  readonly airfieldWarning?: AirfieldWarning;
  readonly definition?: AircraftDefinition;
  readonly station?: Station;
  /**
   * The other station in a cabin the crew share, drawn as a figure while someone is in it: the other player, or
   * the Assisted Crew autopilot in an empty pilot seat. `tracked` is set when that seat is a player's, whose VR
   * head and hands the snapshot may carry.
   */
  readonly crewmate?: { readonly station: Station; readonly tracked: boolean };
  /** The runway a flying seat may line up on after service ([ADR 61](../../docs/adr/61-line-up-after-service.md)). */
  readonly lineUp?: string;
  readonly capabilities: SeatCapabilities;
}

export const noCapabilities: SeatCapabilities = Object.freeze({
  role: undefined, flies: false, armedAircraft: false, payloadLocked: false, rockets: false, crewPilot: false, payloadPilot: false,
  rotaryPilot: false, gunner: false, glideAvailable: false, gunChoice: false, designator: false, laserScope: false, seeker: false, seekerLid: false, poweredTurret: false, windowGun: false, scopeAvailable: false,
  stabiliser: false, pipper: false, reach: standardReach, host: false,
});

export const unseated: SeatContext = Object.freeze({ capabilities: noCapabilities });

export function deriveSeat(snapshot: Snapshot | undefined, playerId: string | undefined, profile: Profile | undefined): SeatContext {
  if (!snapshot) return unseated;
  const chosen = snapshot.seats.find((entry) => entry.occupant === playerId);
  const host = snapshot.host === playerId;
  const planned = mission(snapshot.plan.mission);
  const bombs = planned.loadout.bomb !== 'none';
  // The seat owns its purchases (ADR 64), so only this player's profile counts.
  const owns = (item: Item) => snapshot.mode !== 'arcade' || Boolean(profile?.owned.includes(item));
  // Practice supplies every weapon and tool but flies them without upgrades, as the server does.
  const upgraded = (item: Item) => snapshot.mode === 'arcade' && owns(item);
  const flight = chosen && snapshot.aircraft.find((craft) => craft.id === chosen.aircraftId);
  const mounts = aircraftDefinition(flight?.archetype ?? snapshot.plan.aircraft[0]).weaponMounts;
  const payloadLocked = !bombs || !suppliesPayload(planned) && !owns(payloadItem(mounts));
  // A seat chosen in the briefing has no aircraft yet. The player stays in the lobby until launch.
  if (!chosen || !flight) return { capabilities: { ...noCapabilities, payloadLocked, host } };
  const seat = chosen;
  // The autopilot covers an empty pilot seat, so a crew can always trade seats aboard a two-seater.
  const alternateSeat = snapshot.seats.find((other) => other.aircraftId === seat.aircraftId && other.id !== seat.id);
  const definition = fittedAircraft(flight.archetype, flight.fit);
  const station = definition.stations.find((entry) => entry.role === seat.role);
  const role = seat.role;
  const crewmate = crewmateOf(flight, definition, alternateSeat);
  const armedAircraft = Boolean(flight.weapons && role === 'pilot' && (!snapshot.strike || armsPilots(snapshot.strike.activity)));
  const gunner = Boolean(flight.crew && role === 'observer');
  const flies = station?.input === 'flight';
  const lineUp = flies && snapshot.phase === 'flying' && !flight.liningUp ?
    lineUpOffer(maps[planned.map], flight) : undefined;
  return {
    seat, alternateSeat, seatSwap: snapshot.seatSwap, flight, definition, station,
    ...(crewmate ? { crewmate } : {}), ...(lineUp ? { lineUp } : {}),
    airfieldWarning: airfieldWarning(flight, maps[planned.map]),
    capabilities: {
      role,
      flies,
      armedAircraft,
      payloadLocked,
      rockets: armedAircraft && firesRockets(definition.weaponMounts),
      crewPilot: Boolean(flight.crew && role === 'pilot'),
      payloadPilot: Boolean(armedAircraft && bombs && snapshot.strike?.defense),
      rotaryPilot: definition.model === 'rotary-wing' && role === 'pilot',
      gunner,
      glideAvailable: gunner && Boolean(definition.crewMounts?.glide) && owns('glide'),
      gunChoice: gunner && Boolean(definition.crewMounts?.burst),
      designator: gunner && Boolean(definition.crewMounts?.laser) && owns('designator'),
      laserScope: gunner && definition.gunner?.station === 'powered-nose' && Boolean(definition.crewMounts?.laser) && owns('designator'),
      seeker: gunner && Boolean(definition.crewMounts?.seeker) && owns('seeker'),
      seekerLid: gunner && definition.gunner?.station === 'powered-nose' && Boolean(definition.crewMounts?.seeker) && owns('seeker'),
      poweredTurret: role === 'observer' && poweredStation(definition.gunner?.station),
      windowGun: gunner && definition.gunner?.station === 'port-window',
      scopeAvailable: gunner && Boolean(definition.gunner?.scope),
      stabiliser: gunner && upgraded('stabiliser'),
      pipper: gunner && upgraded('pipper'),
      reach: gunner ? gunnerReach(upgraded('laser-range'), upgraded('glide-range')) : standardReach,
      host,
    },
  };
}

function crewmateOf(flight: AircraftSnapshot, definition: AircraftDefinition, other: SeatSnapshot | undefined) {
  if (!other || !showsCrewmate(flight.archetype)) return undefined;
  const station = definition.stations.find((entry) => entry.role === other.role);
  const autopilot = other.role === 'pilot' && Boolean(flight.autopilot);
  return station && (other.occupant || autopilot) ? { station, tracked: Boolean(other.occupant) } : undefined;
}

/** The seat change offered on the desktop panel and the crew screen. */
export interface SeatSwitchOffer {
  /** Desktop button text, or empty when no seat change is offered. */
  readonly label: string;
  readonly available: boolean;
}

export const noSeatSwitch: SeatSwitchOffer = Object.freeze({ label: '', available: false });

export function seatSwitchOffer({ seat, alternateSeat: target, flight, seatSwap }: SeatContext, pending: boolean): SeatSwitchOffer {
  if (!target) return noSeatSwitch;
  if (pending) return { label: 'Switching…', available: false };
  if (target.occupant) {
    if (seatSwap && seatSwap.by === seat?.occupant) return { label: 'Waiting for crewmate', available: false };
    return { label: seatSwap ? 'Accept seat swap' : 'Ask to swap seats', available: flight?.health !== 0 };
  }
  const label = target.role === 'pilot' ? 'Take controls' : flight?.crew ? 'Switch to gunner' : 'Switch to observer';
  return { label, available: true };
}

/** Whether a pilot is flying, including the Assisted Crew autopilot. */
export function pilotPresent(snapshot: Snapshot, flight: AircraftSnapshot) {
  return Boolean(flight.autopilot) ||
    snapshot.seats.some((seat) => seat.aircraftId === flight.id && seat.role === 'pilot' && seat.occupant);
}

/** Whether the room lets the gunner launch: with a pilot aboard, or with the autopilot flying. It cannot take off. */
export function flownForGunner(present: boolean, flight: AircraftSnapshot) {
  return present && !(flight.autopilot && (flight.landed || flight.aero?.onRunway));
}
