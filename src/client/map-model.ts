import type { Orientation, Vec3 } from '../shared/flight-math.ts';
import { maps, type MapDefinition, type MapId, type ServicePoint } from '../shared/maps.ts';
import { mission, type MissionDefinition } from '../shared/missions/catalog.ts';
import { flakGun } from '../shared/missions/theater/damage.ts';
import type { SiteObjective, TheaterData, Unit, UnitKind } from '../shared/missions/theater/types.ts';
import type { Snapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';
import { hollowCoastChart } from '../shared/terrain/hollow-coast-sites.ts';
import type { Obstacle } from '../shared/terrain/index.ts';
import { strikeProgress } from './flight-text.ts';

// What the moving map shows (ADR 38): the static chart of a map, and what a snapshot adds on top of it. Pure, so the
// cockpit screen, the desktop overlay and the tests read the same lists.

type Outline = readonly (readonly [x: number, z: number])[];

interface MapTown { label: string; x: number; z: number; outline: Outline }

interface ChartServicePoint { point: ServicePoint; label: string }

/** Optional geographic layers for the chart. */
export interface MapExtras {
  roads?: readonly Outline[];
  towns?: readonly MapTown[];
  /** Inland water as closed outlines. The sea comes from the terrain's sea level. */
  water?: readonly Outline[];
}

/** Everything about a map that never changes: baked once per map. */
export interface ChartLayers {
  id: MapId;
  label: string;
  /** Half the side of the square the terrain covers, and the sea level outside it. */
  extent: number;
  seaLevel: number;
  heightAt(x: number, z: number): number;
  bounds: MapDefinition['bounds'];
  obstacles: readonly Obstacle[];
  roads: readonly Outline[];
  towns: readonly MapTown[];
  water: readonly Outline[];
  service: readonly ChartServicePoint[];
}

export function chartLayers(id: MapId): ChartLayers {
  const map = maps[id];
  const { terrain } = map;
  const { roads = [], towns = [], water = [] }: MapExtras = id === 'hollow-coast' ? hollowCoastChart : {};
  return {
    id, label: map.label, extent: terrain.extent, seaLevel: terrain.seaLevel, heightAt: (x, z) => terrain.heightAt(x, z),
    bounds: map.bounds, obstacles: map.obstacles, roads, towns, water,
    service: map.servicePoints.map((point) => ({ point, label: `${point.label} · ${point.friendly ? 'REARM' : 'ENEMY'}` })),
  };
}

export function aaRange(unit: Unit): number | undefined {
  return flakGun(unit)?.range;
}

export interface MapPoint { x: number; z: number }
export interface MapWaypoint extends MapPoint {
  label: string;
  y: number;
  objective?: string;
  /** It moves with a vehicle the crew is about to shoot at. */
  onTarget?: true;
}
export interface MapSite extends MapPoint { id: string; label: string; destroyed: boolean }
export interface MapUnit extends MapPoint { kind: UnitKind; alive: boolean; optional: boolean }
/** A column or a friendly asset; `label` replaces CONVOY for an asset such as a fort. */
export interface MapConvoy extends MapPoint { friendly: boolean; label?: string }
export interface MapAircraft extends MapPoint { id: string; heading: number; own: boolean }
export interface MapRing extends MapPoint { radius: number }

/** What one snapshot puts on the map. */
export interface MapContents {
  map: MapId;
  /** The current stage or objective, for the screen's header. */
  objective: string;
  /** The active waypoint, then any further waypoints of the stage. */
  waypoint?: MapWaypoint;
  /** A ready-to-draw line for the objective strip on the glare shield. */
  pilotObjective?: string;
  /**
   * Objective targets the crew must still destroy to complete the mission, across every open primary site, for the
   * always-on count ([ADR 65](../../docs/adr/65-mission-pacing.md)). Undefined where a count would mislead, such as a
   * lead-or-any tally or a defense.
   */
  targetsLeft?: number;
  distinguishUnits?: boolean;
  route: MapWaypoint[];
  sites: MapSite[];
  units: MapUnit[];
  convoys: MapConvoy[];
  rings: MapRing[];
  aircraft: MapAircraft[];
}

/** Heading in radians clockwise from north (−z), with east (+x) at π/2. */
export function headingOf([x, y, z, w]: Orientation) {
  return Math.atan2(-2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
}

/** The bearing and distance from a position to a waypoint, and the turn from the current heading, from −π to π. */
export function waypointBearing(from: Readonly<Vec3> | MapPoint & { y?: number }, heading: number, to: MapPoint,
  out = { bearing: 0, turn: 0, distance: 0 }) {
  const fx = 'x' in from ? from.x : from[0];
  const fz = 'x' in from ? from.z : from[2];
  const dx = to.x - fx, dz = to.z - fz;
  out.bearing = Math.atan2(dx, -dz);
  out.distance = Math.hypot(dx, dz);
  let turn = out.bearing - heading;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  out.turn = turn;
  return out;
}

const tenths: string[] = [];
const kilometres: string[] = [];
const hundreds: string[] = [];
/**
 * A distance as text: tens of metres below 1 km, tenths of a kilometre below 10 km, then kilometres. Each value is
 * formatted once, so redraws do not allocate.
 */
export function distanceLabel(distance: number) {
  if (distance < 995) {
    const index = Math.round(distance / 10);
    return hundreds[index] ??= `${index * 10} M`;
  }
  if (distance < 9950) {
    const index = Math.round(distance / 100);
    return tenths[index] ??= `${(index / 10).toFixed(1)} KM`;
  }
  const index = Math.round(distance / 1000);
  return kilometres[index] ??= `${index} KM`;
}

/** The tracked site a route point was made from. */
function closestSite(tracked: Record<string, { label: string }>, point: { label: string }) {
  for (const id in tracked) if (tracked[id].label === point.label) return id;
  return '';
}

function distanceSquared(a: MapPoint, b: MapPoint) {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

interface SiteProgress {
  objective: SiteObjective;
  remaining: number;
  cleared: boolean;
  open: boolean;
}

export function siteProgress(data: TheaterData, strike: StrikeSnapshot) {
  const state = strike.theater!;
  const sites = new Map<string, SiteProgress>();
  for (const [id, objective] of Object.entries(data.siteObjectives!)) {
    const { achieved, closesAt } = objective;
    const cleared = achieved !== undefined && state.achieved.includes(achieved);
    const open = !cleared && !strike.complete && !state.failed && !(closesAt && state.achieved.includes(closesAt));
    sites.set(id, { objective, remaining: 0, cleared, open });
  }
  // Count live spawned members even when Search has not identified them yet. The map still hides their positions.
  for (let i = 0; i < data.units.length; i++) {
    const { group } = data.units[i];
    const site = sites.get(data.groups[group].site);
    const target = strike.targets[i];
    if (target && target.active !== false && target.health > 0 && site?.objective.groups.includes(group)) site.remaining++;
  }
  for (const site of sites.values()) {
    if (!site.objective.achieved && site.remaining === 0 && site.objective.groups.every(group => state.groups.includes(group))) {
      site.cleared = true;
      site.open = false;
    }
  }
  return sites;
}

/** What the pilot uses for the actions a stage's tip names (ADR 90). */
export interface ControlNames { rudder: string; bomb: string }
const keyboard: ControlNames = { rudder: 'Q and E', bomb: 'press B' };
/** In VR the free hand holds the throttle: the left, or the right with **Stick on left**. */
export const controlNames = (immersive: boolean, mirror: boolean): ControlNames => immersive ?
  { rudder: `${mirror ? 'right' : 'left'} thumbstick`, bomb: 'throttle trigger' } : keyboard;

const groundKind = (definition: MissionDefinition): UnitKind => definition.markerHeight === undefined ? 'air' : 'unarmored';

/** Live objective units at open primary sites, or live targets on a target range (ADR 65). */
export function targetsLeft(strike: StrikeSnapshot, sites?: ReadonlyMap<string, SiteProgress>): number | undefined {
  const definition = mission(strike.activity);
  const theater = strike.theater && definition.theater;
  if (strike.defense || definition.objective === 'range' || definition.endless) return undefined;
  if (theater) {
    if (!sites || theater.stages[strike.theater!.stage]?.tally) return undefined;
    let left = 0;
    for (const site of sites.values()) if (site.open && !site.objective.secondary) left += site.remaining;
    return left;
  }
  let left = 0;
  for (const target of strike.targets) if (target.active !== false && target.health > 0) left++;
  return left;
}

/**
 * Builds the map's lists from snapshots. It remembers which theater sites the crew has seen during a run, so a site
 * stays on the map after its groups leave.
 */
export class MapModel {
  private key = '';
  private readonly known = new Set<string>();

  update(snapshot: Snapshot, ownId?: string, controls = keyboard): MapContents {
    const definition = mission(snapshot.plan.mission);
    const contents: MapContents = {
      map: definition.map, objective: maps[definition.map].label, route: [], sites: [], units: [], convoys: [], rings: [],
      aircraft: snapshot.aircraft.map((craft) => ({ id: craft.id, x: craft.position[0], z: craft.position[2],
        heading: headingOf(craft.orientation), own: craft.id === ownId })),
    };
    const strike = snapshot.strike;
    if (!strike) return contents;
    const key = `${strike.activity}/${strike.run}`;
    if (key !== this.key) {
      this.key = key;
      this.known.clear();
    }
    const active = mission(strike.activity);
    contents.objective = strikeProgress(strike);
    const theater = active.theater;
    const state = strike.theater;
    const stage = state && theater?.stages[state.stage];
    const sites = state && theater?.siteObjectives && siteProgress(theater, strike);
    contents.distinguishUnits = Boolean(sites);
    const left = strike.complete ? undefined : targetsLeft(strike, sites || undefined);
    if (left !== undefined) contents.targetsLeft = left;
    strike.targets.forEach((target, index) => {
      if (target.active === false || target.unmarked) return;
      const unit = theater?.units[index];
      const spec = unit ?? active.targets.find(({ id }) => id === target.id);
      const position = target.position ?? spec?.position;
      if (!position) return;
      const group = unit?.group;
      const site = group === undefined ? undefined : sites?.get(theater!.groups[group].site);
      const counts = group && site?.open && site.objective.groups.includes(group) && (!stage?.tally || stage.tally.group === group);
      contents.units.push({ x: position[0], z: position[2], kind: spec?.kind ?? groundKind(active), alive: target.health > 0,
        optional: Boolean(sites && !counts) });
      const range = unit && target.health > 0 ? aaRange(unit) : undefined;
      if (range) contents.rings.push({ x: position[0], z: position[2], radius: range });
    });
    if (!theater || !state) return contents;
    this.theater(contents, theater, strike, sites);
    // Friendly assets use the friendly convoy marker; a lost one leaves the map.
    if (state.assets && theater.assets) {
      const labels = Object.values(theater.assets);
      state.assets.forEach(([health, x, , z], i) => {
        if (health > 0) contents.convoys.push({ x, z, friendly: true, label: labels[i]?.label.toUpperCase() });
      });
    }
    if (state.failed || strike.complete || snapshot.phase === 'debrief') return contents;
    if (stage?.trackSites && sites) {
      for (const [id, { label, position }] of Object.entries(stage.trackSites)) {
        const site = sites.get(id);
        if (!site?.open || !site.remaining) continue;
        // A group's vehicles are in driving order, so the first one left leads it.
        const lead = stage.followLead && strike.targets.find((target, i) => target.active !== false && target.health > 0 &&
          site.objective.groups.includes(theater.units[i].group));
        const [x, y, z] = (lead && lead.position) ?? position;
        contents.route.push({ label, x, y, z, objective: `${site.objective.noun ?? 'targets'} · ${site.remaining} left`,
          ...(lead ? { onTarget: true as const } : {}) });
      }
      const own = contents.aircraft.find(craft => craft.own);
      if (own) contents.route.sort((a, b) => distanceSquared(own, a) - distanceSquared(own, b));
      const closest = contents.route[0];
      if (closest) {
        // The whole mission's count first, then the closest site's (ADR 65); without a count, the site's own line.
        const remaining = sites.get(closestSite(stage.trackSites, closest))?.remaining;
        const site = left === undefined ? `${closest.label} · ${closest.objective}` :
          remaining === undefined || remaining === left ? `Targets left ${left} · ${closest.label}` :
          `Targets left ${left} · ${closest.label} ${remaining}`;
        contents.pilotObjective = strikeProgress(strike, false, true, site).toUpperCase();
      }
    }
    if (stage?.tip) contents.pilotObjective = stage.tip.replace('{rudder}', controls.rudder).replace('{bomb}', controls.bomb).toUpperCase();
    // Keep the stage's navigation gates, such as the convoy's destination, after the active objective sites.
    const tracked = stage?.trackSites && Object.values(stage.trackSites);
    for (const { label, position: [x, y, z] } of state.waypoints) {
      if (contents.pilotObjective && tracked?.some(point => point.label === label &&
        point.position[0] === x && point.position[1] === y && point.position[2] === z)) continue;
      contents.route.push({ label, x, y, z });
    }
    contents.waypoint = contents.route[0];
    return contents;
  }

  private theater(snapshot: MapContents, data: TheaterData, strike: StrikeSnapshot, sites?: ReadonlyMap<string, SiteProgress>) {
    const { groups } = strike.theater!;
    const { targets } = strike;
    for (const id of groups) this.known.add(data.groups[id].site);
    for (const [id, site] of Object.entries(data.sites)) {
      const objective = sites?.get(id);
      if (!this.known.has(id) && !objective?.cleared) continue;
      let destroyed = objective?.cleared ?? false;
      if (!sites) {
        // The training range still checks every ground target at the site.
        let ground = 0, standing = 0;
        data.units.forEach((unit, index) => {
          if (unit.kind === 'air' || data.groups[unit.group].site !== id || !groups.includes(unit.group)) return;
          ground++;
          if (targets[index].health > 0) standing++;
        });
        destroyed = ground > 0 && standing === 0;
      }
      snapshot.sites.push({ id, label: site.label, x: site.position[0], z: site.position[2], destroyed });
    }
    // A column on a route is a convoy, drawn at its leading live vehicle.
    for (const id of groups) {
      const lead = data.units.findIndex((unit, index) => unit.group === id &&
        (unit.kind === 'vehicle' || unit.model === 'armored-truck') &&
        unit.behavior.kind === 'route' && targets[index].health > 0);
      const position = lead >= 0 ? targets[lead].position : undefined;
      if (position) snapshot.convoys.push({ x: position[0], z: position[2], friendly: false });
    }
  }
}

/** The baked relief of a chart: one RGBA pixel per `metresPerPixel` square, north (−z) at the top. */
export interface Relief {
  pixels: Uint8ClampedArray;
  size: number;
  metresPerPixel: number;
  /** World x and z of the top-left corner. */
  minX: number;
  minZ: number;
}

/** Water at sea level, which is also the map's background past the relief's edge. Deeper water is darker. */
export const openSea = [38, 92, 126] as const;
const deepSea = [20, 58, 86] as const;
/** Elevation bands above sea level in metres, and their colours. */
const bands: readonly (readonly [number, number, number, number])[] = [
  [0, 201, 185, 138], [10, 104, 142, 80], [70, 93, 128, 74], [180, 126, 128, 82], [330, 139, 115, 86], [520, 168, 164, 156],
];
const sunX = -0.5, sunY = 0.7071, sunZ = -0.5;

type ReliefLayers = Pick<ChartLayers, 'extent' | 'seaLevel' | 'heightAt'>;
/** Pixels worked out between pauses. */
const reliefStep = 128;

/** Shades the terrain once, in one go. */
export function bakeRelief(layers: ReliefLayers): Relief {
  const relief = blankRelief(layers), work = shadeRelief(relief, layers);
  while (!work.next().done);
  return relief;
}

/** The relief's size and place, not shaded yet. At most `maxSize` pixels a side, and never finer than `finest` metres a pixel. */
export function blankRelief(layers: ReliefLayers, maxSize = 1536, finest = 4): Relief {
  const half = layers.extent + 256;
  const size = Math.max(256, Math.min(maxSize, Math.ceil(half * 2 / finest)));
  const metresPerPixel = half * 2 / size;
  return { pixels: new Uint8ClampedArray(size * size * 4), size, metresPerPixel, minX: -half, minZ: -half };
}

/**
 * Shades `relief`: colour by height and a hill shade lit from the north-west, sampled from the height function. It pauses
 * often, so a caller can spread the work over many frames.
 */
export function* shadeRelief({ pixels, size, metresPerPixel, minX, minZ }: Relief, layers: ReliefLayers): Generator<void, void> {
  const heights = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    const z = minZ + (row + 0.5) * metresPerPixel;
    for (let col = 0; col < size; col++) {
      heights[row * size + col] = layers.heightAt(minX + (col + 0.5) * metresPerPixel, z);
      if (col % reliefStep === 0) yield;
    }
  }
  const flat = sunY;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const i = row * size + col;
      const height = heights[i] - layers.seaLevel;
      let r: number, g: number, b: number;
      // Water, blended into the land over the first metre so the coast is not stepped when zoomed in.
      const depth = Math.min(1, Math.max(0, -height / 40));
      const seaR = openSea[0] + (deepSea[0] - openSea[0]) * depth;
      const seaG = openSea[1] + (deepSea[1] - openSea[1]) * depth;
      const seaB = openSea[2] + (deepSea[2] - openSea[2]) * depth;
      const land = Math.min(1, Math.max(0, (height - 0.05) / 1.2));
      if (land === 0) {
        r = seaR; g = seaG; b = seaB;
      } else {
        let band = 0;
        while (band < bands.length - 1 && height > bands[band + 1][0]) band++;
        const low = bands[band], high = bands[Math.min(bands.length - 1, band + 1)];
        const t = high === low ? 0 : Math.min(1, (height - low[0]) / (high[0] - low[0]));
        r = low[1] + (high[1] - low[1]) * t;
        g = low[2] + (high[2] - low[2]) * t;
        b = low[3] + (high[3] - low[3]) * t;
        // Hill shade from the slope across neighbouring pixels.
        const west = heights[row * size + Math.max(0, col - 1)], east = heights[row * size + Math.min(size - 1, col + 1)];
        const north = heights[Math.max(0, row - 1) * size + col], south = heights[Math.min(size - 1, row + 1) * size + col];
        const nx = (west - east) / (2 * metresPerPixel), nz = (north - south) / (2 * metresPerPixel);
        const light = (nx * sunX + sunY + nz * sunZ) / Math.hypot(nx, 1, nz);
        const shade = Math.max(0.45, Math.min(1.35, 0.35 + 0.65 * light / flat));
        r = seaR + (r * shade - seaR) * land;
        g = seaG + (g * shade - seaG) * land;
        b = seaB + (b * shade - seaB) * land;
      }
      pixels[i * 4] = r;
      pixels[i * 4 + 1] = g;
      pixels[i * 4 + 2] = b;
      pixels[i * 4 + 3] = 255;
    }
    yield;
  }
}

/**
 * A hash of everything a snapshot puts on the map, with positions to the metre and headings to about a third of a
 * degree, so the screen can skip a redraw when nothing it shows has changed ([ADR 68](../../docs/adr/68-pilot-seat-frame-time.md)).
 * Equal contents give equal signatures; a collision only delays a redraw until the next change.
 */
export function contentsSignature(contents: MapContents): number {
  let hash = 0x811c9dc5;
  const mix = (value: number) => { hash = Math.imul(hash ^ (value | 0), 0x01000193); };
  const text = (value: string | undefined) => {
    if (value === undefined) return mix(-1);
    mix(value.length);
    for (let i = 0; i < value.length; i++) mix(value.charCodeAt(i));
  };
  const point = (x: number, z: number) => { mix(Math.round(x)); mix(Math.round(z)); };
  text(contents.map);
  text(contents.objective);
  mix(contents.distinguishUnits ? 1 : 0);
  const { waypoint } = contents;
  mix(waypoint ? contents.route.indexOf(waypoint) : -2);
  if (waypoint && !contents.route.includes(waypoint)) {
    point(waypoint.x, waypoint.z);
    text(waypoint.label);
    text(waypoint.objective);
  }
  mix(contents.route.length);
  for (const entry of contents.route) { point(entry.x, entry.z); text(entry.label); text(entry.objective); }
  mix(contents.sites.length);
  for (const site of contents.sites) { point(site.x, site.z); text(site.label); mix(site.destroyed ? 1 : 0); }
  mix(contents.units.length);
  for (const unit of contents.units) {
    point(unit.x, unit.z);
    text(unit.kind);
    mix((unit.alive ? 1 : 0) | (unit.optional ? 2 : 0));
  }
  mix(contents.convoys.length);
  for (const convoy of contents.convoys) { point(convoy.x, convoy.z); mix(convoy.friendly ? 1 : 0); text(convoy.label); }
  mix(contents.rings.length);
  for (const ring of contents.rings) { point(ring.x, ring.z); mix(Math.round(ring.radius)); }
  mix(contents.aircraft.length);
  for (const craft of contents.aircraft) {
    if (craft.own) { mix(1); continue; }
    point(craft.x, craft.z);
    mix(Math.round(craft.heading * 180));
  }
  return hash >>> 0;
}
