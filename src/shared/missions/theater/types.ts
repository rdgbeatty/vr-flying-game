import type { Vec3 } from '../../flight-math.ts';
import type { MissionTarget } from '../catalog.ts';
import type { FlakGun } from './damage.ts';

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
  /** Drawn like any unit but left off the map and sights until the script reveals it or, for an AA gun, until it fires. */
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
  /** The crew is warned when an attacker comes within this many metres, and as its health falls. */
  alarm?: number;
  /** Ground assets follow the terrain height along the route. */
  route?: { route: string; speed: number };
}

export interface BehaviorOptions {
  hold: { kind: 'hold' };
  aa: { kind: 'aa'; gun?: FlakGun };
  /**
   * An AA vehicle that drives up and down `route` between firing positions. `stops` are fractions of the route, in
   * order. It waits `hold` seconds at each, and fires only while stopped.
   */
  mobile: { kind: 'mobile'; route: string; speed: number; stops: readonly number[]; hold: number; gun?: FlakGun };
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
  /**
   * How to fly this step, on the pilot's glare shield in place of `hud` and the tracked site's line (ADR 90).
   * `{rudder}` and `{bomb}` become the controls that do it.
   */
  tip?: string;
  tally?: StageTally;
  /**
   * Shown across the view as the stage starts, in place of the banners for its sites. With `checkpoint` it appears only
   * when the mission also saves one, and not when the crew goes back to it.
   */
  banner?: { title: string; detail: string; checkpoint?: true };
  waypoints: Waypoint[];
  /** While these sites have live objective units, guide each aircraft to the closest one. */
  trackSites?: Record<string, Waypoint>;
  /** Guide to each tracked site's leading vehicle instead of a fixed point, because its vehicles drive away from it. */
  followLead?: true;
}
/** Counts destroyed members of `group`: the first `lead` of them, and any `any` of them. */
export interface StageTally { group: string; lead: number; any: number }
/** A site's groups that count toward its objective, independent of other units at the same site. */
export interface SiteObjective {
  groups: readonly string[];
  noun?: string;
  secondary?: true;
  /** If set, the script awards completion. Otherwise all groups at this site must spawn and be destroyed. */
  achieved?: string;
  /** The asset the script repairs once this site is cleared, for the site's banner (ADR 97). */
  repairs?: string;
  /** A bonus that closes when the script awards this other objective. */
  closesAt?: string;
}

export interface TheaterData {
  units: readonly Unit[];
  groups: Record<string, { site: string }>;
  sites: Record<string, Waypoint>;
  /** Presence enables objective and optional unit symbols on the map. */
  siteObjectives?: Record<string, SiteObjective>;
  routes: Record<string, readonly Vec3[]>;
  zones: Record<string, Zone>;
  airfields: Record<string, Waypoint>;
  stages: Record<string, Stage>;
  objectives: Record<string, 'primary' | 'secondary'>;
  assets?: Record<string, Asset>;
  /** Said when the mission is lost without losing the aircraft, such as `Convoy Lost`. */
  defeat?: string;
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
  /** The last checkpoint the mission saved: when, and what the crew calls the place. */
  checkpoint?: [tick: number, label: string];
}
