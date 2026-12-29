import type { HealthCursor } from './scripted.ts';
import type { Vec3 } from '../../shared/flight-math.ts';
import type { FlightPose, FlightState } from '../../shared/flight-state.ts';
import type { MissionTarget } from '../../shared/missions/catalog.ts';
import type { Waypoint } from '../../shared/missions/theater/types.ts';
import type { StrikeSnapshot, WeaponReadout } from '../../shared/strike.ts';

/** A mission target as the server tracks it. */
export interface Target {
  definition: MissionTarget;
  position: Vec3;
  health: number;
  /** Air targets exist only once their wave arrives. */
  active?: boolean;
  /** Tick at which a destroyed range target returns. */
  renewAt: number;
  nextShot: number;
  wave?: number;
}

export interface EnemyShot { from: Vec3; damage: number }

/** A crewed aircraft as objectives see it. */
export interface CrewAircraft {
  readonly state: FlightState;
  readonly health: number;
  /** The pilot's rounds left. */
  readonly weapons?: WeaponReadout;
}

/** What the shared combat core lets an objective do. */
export interface ObjectiveHost {
  readonly targets: readonly Target[];
  achieve?(id: string): void;
  stage?(id: string): void;
  /** Only on missions with checkpoints. */
  checkpoint?(place: Waypoint, toward?: Waypoint): void;
  assetDamage?(id: string, amount: number, position: Vec3): void;
  addScore(points: number): void;
  /** Completes the mission. */
  complete(): void;
  /** Fires an enemy shot at the lead aircraft. */
  fireAtLead(from: Vec3, damage: number): void;
  /** Fires an AA gun if it is ready and has a target. True when it fired. */
  fireAA?(target: Target, tick: number): boolean | void;
  /** Shows an enemy shot at a friendly asset. The objective has already applied the damage. */
  assetFire?(from: Vec3, to: Vec3): void;
  clearDrops(): void;
  /** Delays every drop in flight by one tick, pausing it. */
  holdDrops(): void;
}

export interface ObjectiveStep {
  tick: number;
  /** The aircraft the objective follows: the first one in the room. */
  lead?: FlightPose;
  wingman?: FlightPose;
  /** Scripted missions: every live, piloted aircraft, in the same order as `lead` and `wingman`. */
  aircraft?: readonly CrewAircraft[];
  /** False when the mission needs a pilot and the lead aircraft has none. */
  pilotPresent: boolean;
  /** The mission is complete, aborted or failed. */
  finished: boolean;
}

/**
 * The rules that make one kind of mission: when it completes or fails, how targets behave,
 * and what extra state it shows. The combat core handles weapons, projectiles and damage.
 */
export interface Objective {
  readonly failed: boolean;
  /** The current wave of an air-defense mission. */
  readonly wave: number;
  /** Health left of what the crew defends, 0 to 1. Missions that defend nothing leave it out. */
  readonly protectedShare?: number;
  restart(): void;
  /** Records the objective as it is now. Calling the result puts it back, for a checkpoint ([ADR 96](../../../docs/adr/96-checkpoints.md)). */
  save?(): () => void;
  /** Sets up a target before the first run and on each restart. */
  prepare?(target: Target): void;
  step(host: ObjectiveHost, step: ObjectiveStep): void;
  /** A target was destroyed. */
  destroyed(host: ObjectiveHost, target: Target, tick: number): void;
  /** For payload missions: whether a bomb may be released here. Released bombs land on `payloadTarget`. */
  release?(position: Vec3): 'payload' | false;
  readonly payloadTarget?: Vec3;
  /** An enemy shot or payload landed. */
  enemyHit?(host: ObjectiveHost, damage: number): void;
  payloadDelivered?(host: ObjectiveHost): void;
  /** The lead aircraft crashed or left the play area. */
  leadLost?(): void;
  snapshot(cursor?: HealthCursor, run?: number): Pick<StrikeSnapshot, 'defense' | 'theater'>;
}
