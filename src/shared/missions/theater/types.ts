import type { Vec3 } from '../../flight-math.ts';
import type { MissionTarget } from '../catalog.ts';

export type UnitKind = 'unarmored' | 'armored' | 'bunker' | 'vehicle' | 'air';
export type GroundHeight = (x: number, z: number) => number;
// Terrain integration point for the practice fixture and its ground behaviors.
export const groundHeight: GroundHeight = () => 0;

export interface Unit extends MissionTarget {
  group: string;
  kind: UnitKind;
  behavior: UnitBehavior;
}

export interface BehaviorOptions {
  hold: { kind: 'hold' };
  route: { kind: 'route'; route: string; speed: number; offset: number };
  orbit: { kind: 'orbit'; center: Vec3; radius: number; speed: number; phase: number };
  approach: { kind: 'approach'; destination: Vec3; speed: number };
}
export type UnitBehavior = BehaviorOptions[keyof BehaviorOptions];
export interface Waypoint { label: string; position: Vec3 }
export interface Zone { center: Vec3; radius: number }
export interface TheaterData {
  units: readonly Unit[];
  groups: Record<string, { site: string }>;
  sites: Record<string, Waypoint>;
  routes: Record<string, readonly Vec3[]>;
  zones: Record<string, Zone>;
  airfields: Record<string, Waypoint>;
  stages: Record<string, { text: string; waypoints: Waypoint[] }>;
  objectives: Record<string, 'primary' | 'secondary'>;
}

/** Unit indices refer to immutable catalog order. Health changes use ordered WebSocket delivery. */
export interface TheaterSnapshot {
  groups: string[];
  health: [index: number, health: number][];
  positions: [index: number, x: number, y: number, z: number][];
  stage: string;
  waypoints: Waypoint[];
  achieved: string[];
  failed: boolean;
}
