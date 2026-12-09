import type { Vec3 } from '../../flight-math.ts';
import { hollowCoastObstacles, hollowCoastRoads } from '../../terrain/hollow-coast-sites.ts';
import type { Point } from '../../terrain/shapes.ts';
import type { Unit, UnitBehavior, UnitKind } from './types.ts';

// Helpers for placing Hollow Coast mission units: off buildings and pillars, along named roads, and in rings.

/** Whether a ground point lies within `margin` metres of an obstacle's footprint. */
function blocked(x: number, z: number, margin: number) {
  for (const o of hollowCoastObstacles) {
    if (o.kind === 'cylinder' ? Math.hypot(x - o.x, z - o.z) < o.radius + margin :
      Math.abs(x - o.x) < o.width / 2 + margin && Math.abs(z - o.z) < o.length / 2 + margin) return true;
  }
  return false;
}

/** The nearest free ground point, searched outward on a spiral, so a unit never sits inside a building or pillar. */
export function clear(x: number, z: number, margin = 8): Vec3 {
  for (let step = 0; step < 400; step++) {
    const angle = step * 2.39996, distance = 4 * Math.sqrt(step);
    const px = x + Math.cos(angle) * distance, pz = z + Math.sin(angle) * distance;
    if (!blocked(px, pz, margin)) return [Math.round(px), 0, Math.round(pz)];
  }
  throw new Error(`No clear ground near ${x}, ${z}`);
}

/** `count` points evenly around a circle. */
export function around(x: number, z: number, radius: number, count: number, phase = 0): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = phase + i * 2 * Math.PI / count;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius] as const;
  });
}

/** The part of a named road between the vertices nearest two points, in travel order, as ground route points. */
export function road(name: string, from: Point, to: Point): Vec3[] {
  const points = hollowCoastRoads.find(entry => entry.name === name)!.points;
  const nearest = ([x, z]: Point) => {
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.hypot(points[i][0] - x, points[i][1] - z) < Math.hypot(points[best][0] - x, points[best][1] - z)) best = i;
    }
    return best;
  };
  const a = nearest(from), b = nearest(to);
  const slice = a <= b ? points.slice(a, b + 1) : points.slice(b, a + 1).reverse();
  return slice.map(([x, z]) => [x, 0, z]);
}

/** Collects one mission's units in catalog order. */
export class UnitList {
  readonly units: Unit[] = [];

  add(group: string, kind: UnitKind, position: Vec3 | Point, options: { behavior?: UnitBehavior; health?: number;
    points?: number } & Pick<Unit, 'attack' | 'hidden' | 'model'> = {}) {
    const at: Vec3 = position.length === 2 ? [position[0], 0, position[1]] : position;
    const { behavior = { kind: 'hold' }, health = defaultHealth[kind], points = defaultPoints[kind], ...rest } = options;
    this.units.push({ id: `${group}-${this.units.length}`, group, kind, position: at, behavior, health, points, ...rest });
  }

  /** Group ids in first-use order, each placed at `site`. */
  groups(sites: Record<string, string>) {
    return Object.fromEntries([...new Set(this.units.map(unit => unit.group))].map(id => [id, { site: sites[id] }]));
  }
}

/** Two gun hits fell a soft target; bunkers want bombs or a long burst. */
const defaultHealth: Record<UnitKind, number> = { unarmored: 24, vehicle: 30, armored: 48, bunker: 72, air: 24 };
const defaultPoints: Record<UnitKind, number> = { unarmored: 5, vehicle: 6, armored: 10, bunker: 12, air: 8 };
