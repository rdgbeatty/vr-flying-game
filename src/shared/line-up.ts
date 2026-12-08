import { rotateVector, type Orientation, type Vec3 } from './flight-math.ts';
import type { MapDefinition } from './maps.ts';
import type { Runway } from './runway.ts';

// Lining up after service (ADR 61). A fixed-wing aircraft that has stopped and finished service on a friendly runway
// may move to that runway's start behind it, keeping the direction it faces, with the brakes on. Client and server
// both read these rules: the client to offer the move, the server to allow it.

/** From the runway's end to the aircraft's reference point, in metres: room for the longest tail on the pavement. */
export const LINE_UP_INSET = 20;
/** Below this ground speed an aircraft counts as stopped, as for service. */
const STOPPED = 3;
/** Within this distance of its start, an aircraft is already lined up and is not offered the move. */
const LINED_UP = 40;

/** What the rules read: an aircraft snapshot, or the server's state with its service readout. */
export interface LineUpFlight {
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly orientation: Orientation;
  /** Only fixed-wing aircraft carry it. */
  readonly aero?: { readonly onRunway: boolean };
  readonly service?: { readonly point: string; readonly percent: number };
  readonly health?: number;
}

const forward: Vec3 = [0, 0, 0];

/** The friendly runway a serviced aircraft stands on, once service is complete. */
export function serviceRunway(map: MapDefinition, service: LineUpFlight['service']): Runway | undefined {
  if (service?.percent !== 100) return undefined;
  for (const point of map.servicePoints) {
    if (point.kind === 'runway' && point.friendly && point.label === service.point) return point.runway;
  }
  return undefined;
}

/** True when the nose points north (−z) or across the runway. Every runway runs north and south. */
const facesNorth = (orientation: Orientation) => rotateVector(orientation, 0, 0, -1, forward)[2] <= 0;
const startZ = (runway: Runway, north: boolean) => runway.z + (north ? 1 : -1) * (runway.length / 2 - LINE_UP_INSET);

/** The start of `runway` behind an aircraft facing along `orientation`, and the heading to take off on. */
export function lineUpSpot(runway: Runway, orientation: Orientation) {
  const north = facesNorth(orientation);
  return { x: runway.x, z: startZ(runway, north), heading: north ? 0 : Math.PI };
}

/**
 * The runway label when the aircraft may line up: grounded on a friendly runway, stopped, serviced and not already
 * at the start behind it. Otherwise undefined.
 */
export function lineUpOffer(map: MapDefinition, flight: LineUpFlight): string | undefined {
  if (!flight.aero?.onRunway || flight.health === 0) return undefined;
  const runway = serviceRunway(map, flight.service);
  const [vx, vy, vz] = flight.velocity;
  if (!runway || Math.hypot(vx, vy, vz) >= STOPPED) return undefined;
  const z = startZ(runway, facesNorth(flight.orientation));
  return Math.hypot(flight.position[0] - runway.x, flight.position[2] - z) > LINED_UP ? flight.service!.point : undefined;
}
