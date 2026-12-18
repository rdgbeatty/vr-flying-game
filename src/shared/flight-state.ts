import type { Orientation, Vec3 } from './flight-math.ts';

export interface FlightCommand {
  pitch: number;
  roll: number;
  yaw: number;
  throttle: number;
  /** The pilot's fly-by-wire setting: in Direct, a centered stick holds the flight path (ADR 75). */
  flyByWire?: true;
}

export interface FlightPose {
  position: Vec3;
  velocity: Vec3;
  orientation: Orientation;
  throttle: number;
  assist: boolean;
}

export interface FixedWingTelemetry {
  angleOfAttack: number;
  sideslip: number;
  loadFactor: number;
  stall: 'normal' | 'approaching' | 'stalled';
  onRunway: boolean;
}

export interface FixedWingState extends FlightPose {
  model: 'fixed-wing';
  /** Pitch, yaw and roll about the body X, Y and Z axes. */
  angularVelocity: Vec3;
  power: number;
  /** The airspeed the automatic trim holds, in metres per second. It stays on the server. */
  trimSpeed: number;
  /** Assist's held flight-path angle in radians while the stick is centered. It stays on the server. */
  pathHold?: number;
  /** The hold's integral correction to the angle of attack, in radians. */
  pathHoldTrim?: number;
  /** Set while the server's autopilot or lost-input recovery flies, which leaves out the flight-path hold. */
  autopilot?: boolean;
  runwayRollTime?: number;
  takeoff?: { surface: number; elapsed: number; rotationPitch: number };
  aero: FixedWingTelemetry;
}

export interface RotaryWingState extends FlightPose {
  model: 'rotary-wing';
  landed: boolean;
  pitch: number;
  bank: number;
  heading: number;
  yawRate: number;
  hold?: { altitude: number; collective: number; anchor?: Vec3 };
}

export type FlightState = FixedWingState | RotaryWingState;

export const isGrounded = (state: FlightState) => state.model === 'fixed-wing' ? state.aero.onRunway : state.landed;
