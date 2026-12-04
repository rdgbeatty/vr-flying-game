import type { Vec3 } from '../../flight-math.ts';
import type { MissionTarget } from '../catalog.ts';

export type UnitKind = 'unarmored' | 'armored' | 'bunker' | 'vehicle' | 'air';
export type GroundHeight = (x: number, z: number) => number;

export interface Unit extends MissionTarget {
  group: string;
  kind: UnitKind;
  behavior: UnitBehavior;
  /** Uses the defense drones' fire cadence when a crew is in range. */
  droneFire?: true;
  /** Fires at a friendly asset while alive, spawned, within range and with a clear line of sight. */
  attack?: AssetAttack;
  /** Drawn like any unit but left off the map and sights until the script reveals it. */
  hidden?: true;
}

export interface AssetAttack {
  asset: string;
  /** Metres from the unit to the asset. */
  range: number;
  damage: number;
  /** Ticks between shots. */
  interval: number;
}

/**
 * Something friendly the crew protects, such as an outpost, a convoy or an airfield. Enemies damage it through
 * `Unit.attack` or the script's `damageAsset`; players cannot. A route asset moves once the script calls `moveAsset`.
 */
export interface Asset {
  label: string;
  health: number;
  position: Vec3;
  /** Ground assets follow the terrain height along the route. */
  route?: { route: string; speed: number };
}

export interface BehaviorOptions {
  hold: { kind: 'hold' };
  aa: { kind: 'aa' };
  route: { kind: 'route'; route: string; speed: number; offset: number };
  orbit: { kind: 'orbit'; center: Vec3; radius: number; speed: number; phase: number };
  approach: { kind: 'approach'; destination: Vec3; speed: number };
}
export type UnitBehavior = BehaviorOptions[keyof BehaviorOptions];
export interface Waypoint { label: string; position: Vec3 }
export interface Zone { center: Vec3; radius: number }
/**
 * A step of a theater mission. `text` is the full instruction for the briefing, map and desktop panel; `hud` is a
 * short form for the pilot's glare shield, and `tally` counts the units the crew has stopped in a group (ADR 55).
 */
export interface Stage {
  text: string;
  hud?: string;
  tally?: StageTally;
  waypoints: Waypoint[];
}
/** Counts destroyed members of `group`: the first `lead` of them, and any `any` of them. */
export interface StageTally { group: string; lead: number; any: number }
export interface TheaterData {
  units: readonly Unit[];
  groups: Record<string, { site: string }>;
  sites: Record<string, Waypoint>;
  routes: Record<string, readonly Vec3[]>;
  zones: Record<string, Zone>;
  airfields: Record<string, Waypoint>;
  stages: Record<string, Stage>;
  objectives: Record<string, 'primary' | 'secondary'>;
  assets?: Record<string, Asset>;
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
  /** One entry per `TheaterData.assets` key, in key order. */
  assets?: [health: number, x: number, y: number, z: number][];
  /** Hidden units the crew has found, by unit index. */
  revealed?: number[];
}
