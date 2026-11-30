import type { Orientation, Vec3 } from '../shared/flight-math.ts';
import { maps, type MapDefinition, type MapId } from '../shared/maps.ts';
import { mission, type MissionDefinition } from '../shared/missions/catalog.ts';
import type { TheaterData, Unit, UnitKind } from '../shared/missions/theater/types.ts';
import type { Snapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';
import type { Obstacle } from '../shared/terrain/index.ts';
import { strikeProgress } from './flight-text.ts';

// What the moving map shows (ADR 38): the static chart of a map, and what a snapshot adds on top of it. Pure, so the
// cockpit screen, the desktop overlay and the tests read the same lists.

type Outline = readonly (readonly [x: number, z: number])[];

/** A runway or helipad, in world metres. `heading` is the runway's direction in radians clockwise from north (−z). */
export interface ServicePointInput {
  kind: 'runway' | 'helipad';
  label: string;
  x: number;
  z: number;
  friendly: boolean;
  heading?: number;
  length?: number;
  width?: number;
}

/**
 * Optional chart layers that later Phase 9 tasks add to a `MapDefinition` under these names. Each layer draws as soon
 * as its data exists; until then the map falls back to the terrain's sea level, the runway and the obstacles.
 */
export interface MapExtras {
  /** Task 9.6: road centrelines. */
  roads?: readonly Outline[];
  /** Task 9.6: built-up areas as closed outlines, with a name for the largest. */
  towns?: readonly { label: string; outline: Outline }[];
  /** Task 9.6: inland water (lakes and wide rivers) as closed outlines. The sea comes from the terrain's sea level. */
  water?: readonly Outline[];
  /** Task 9.5: runways and helipads, each friendly or not. Without it the map's one runway is shown. */
  servicePoints?: readonly ServicePointInput[];
}

export interface MapService extends Required<ServicePointInput> {}

/** Everything about a map that never changes: baked once per map. */
export interface ChartLayers {
  id: MapId;
  label: string;
  /** Half the side of the square the terrain covers, and the sea level outside it. */
  extent: number;
  seaLevel: number;
  heightAt(x: number, z: number): number;
  /** The radius past which an aircraft resets. */
  bounds: number;
  obstacles: readonly Obstacle[];
  roads: readonly Outline[];
  towns: readonly { label: string; outline: Outline }[];
  water: readonly Outline[];
  service: readonly MapService[];
}

const runwayService = (map: MapDefinition, label: string): MapService => ({
  kind: 'runway', label, x: map.runway.x, z: map.runway.z, friendly: true, heading: 0,
  length: map.runway.length, width: map.runway.width,
});

export function chartLayers(id: MapId, theater?: TheaterData): ChartLayers {
  const map: MapDefinition & MapExtras = maps[id];
  const { terrain } = map;
  let service: MapService[];
  if (map.servicePoints) {
    service = map.servicePoints.map((point) => ({ heading: 0, length: point.kind === 'runway' ? 500 : 30,
      width: point.kind === 'runway' ? 40 : 30, ...point }));
  } else {
    // A theater's named airfield labels the runway it stands on.
    const home = theater && Object.values(theater.airfields).find(({ position }) =>
      Math.hypot(position[0] - map.runway.x, position[2] - map.runway.z) < map.runway.length);
    service = [runwayService(map, home?.label ?? 'Airstrip')];
  }
  return {
    id, label: map.label, extent: terrain.extent, seaLevel: terrain.seaLevel, heightAt: (x, z) => terrain.heightAt(x, z),
    bounds: map.bounds.radius, obstacles: map.obstacles, roads: map.roads ?? [], towns: map.towns ?? [],
    water: map.water ?? [], service,
  };
}

/** Task 9.4 seam: the range of a unit that fires at aircraft, or undefined. An `aa` behavior carries `range` in metres. */
export function aaRange(unit: Unit): number | undefined {
  const behavior = unit.behavior as { kind: string; range?: number };
  return behavior.kind === 'aa' ? behavior.range ?? 700 : undefined;
}

export interface MapPoint { x: number; z: number }
export interface MapWaypoint extends MapPoint { label: string; y: number }
export interface MapSite extends MapPoint { id: string; label: string; destroyed: boolean }
export interface MapUnit extends MapPoint { kind: UnitKind; alive: boolean; locked: boolean }
export interface MapConvoy extends MapPoint { friendly: boolean }
export interface MapAircraft extends MapPoint { id: string; heading: number; own: boolean }
export interface MapRing extends MapPoint { radius: number }

/** What one snapshot puts on the map. */
export interface MapContents {
  map: MapId;
  /** The current stage or objective, for the screen's header. */
  objective: string;
  /** The active waypoint, then any further waypoints of the stage. */
  waypoint?: MapWaypoint;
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

const groundKind = (definition: MissionDefinition): UnitKind => definition.markerHeight === undefined ? 'air' : 'unarmored';

/**
 * Builds the map's lists from snapshots. It remembers which theater sites the crew has seen during a run, so a site
 * stays on the map after its groups leave.
 */
export class MapModel {
  private key = '';
  private readonly known = new Set<string>();

  update(snapshot: Snapshot, ownId?: string, designation?: string | null): MapContents {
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
    strike.targets.forEach((target, index) => {
      if (target.active === false) return;
      const spec = theater ? theater.units[index] : active.targets.find(({ id }) => id === target.id);
      const position = target.position ?? spec?.position;
      if (!position) return;
      contents.units.push({ x: position[0], z: position[2], kind: spec?.kind ?? groundKind(active), alive: target.health > 0,
        locked: designation === target.id });
      const range = theater && target.health > 0 ? aaRange(theater.units[index]) : undefined;
      if (range) contents.rings.push({ x: position[0], z: position[2], radius: range });
    });
    if (strike.convoy) contents.convoys.push({ x: strike.convoy.position[0], z: strike.convoy.position[2], friendly: true });
    const state = strike.theater;
    if (!theater || !state) return contents;
    this.theater(contents, theater, state.groups, strike.targets);
    // The stage's waypoints, the first of them active. The runtime moves them on with the stage.
    if (state.failed || strike.complete) return contents;
    for (const { label, position } of state.waypoints) contents.route.push({ label, x: position[0], y: position[1], z: position[2] });
    contents.waypoint = contents.route[0];
    return contents;
  }

  private theater(snapshot: MapContents, data: TheaterData, groups: readonly string[], targets: StrikeSnapshot['targets']) {
    for (const id of groups) this.known.add(data.groups[id].site);
    for (const [id, site] of Object.entries(data.sites)) {
      if (!this.known.has(id)) continue;
      // Destroyed once every ground unit of the site's spawned groups is down.
      let ground = 0, standing = 0;
      data.units.forEach((unit, index) => {
        if (unit.kind === 'air' || data.groups[unit.group].site !== id || !groups.includes(unit.group)) return;
        ground++;
        if (targets[index].health > 0) standing++;
      });
      snapshot.sites.push({ id, label: site.label, x: site.position[0], z: site.position[2], destroyed: ground > 0 && standing === 0 });
    }
    // A column on a route is a convoy, drawn at its leading live vehicle.
    for (const id of groups) {
      const lead = data.units.findIndex((unit, index) => unit.group === id && unit.kind === 'vehicle' &&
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

/**
 * Shades the terrain once: colour by height and a hill shade lit from the north-west, sampled from the height function.
 * At most `maxSize` pixels a side, and never finer than `finest` metres a pixel.
 */
export function bakeRelief(layers: Pick<ChartLayers, 'extent' | 'seaLevel' | 'heightAt'>, maxSize = 1536, finest = 4): Relief {
  const half = layers.extent + 256;
  const size = Math.max(256, Math.min(maxSize, Math.ceil(half * 2 / finest)));
  const metresPerPixel = half * 2 / size;
  const minX = -half, minZ = -half;
  const heights = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    const z = minZ + (row + 0.5) * metresPerPixel;
    for (let col = 0; col < size; col++) heights[row * size + col] = layers.heightAt(minX + (col + 0.5) * metresPerPixel, z);
  }
  const pixels = new Uint8ClampedArray(size * size * 4);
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
  }
  return { pixels, size, metresPerPixel, minX, minZ };
}
