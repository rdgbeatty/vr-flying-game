export function terrainSeed(x: number, z: number) {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(start: number, end: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

export function terrainNoise(x: number, z: number, period?: number) {
  const left = Math.floor(x);
  const top = Math.floor(z);
  const sx = smoothstep(0, 1, x - left);
  const sz = smoothstep(0, 1, z - top);
  const sample = (u: number, v: number) => terrainSeed(period ? u % period : u, period ? v % period : v);
  return lerp(
    lerp(sample(left, top), sample(left + 1, top), sx),
    lerp(sample(left, top + 1), sample(left + 1, top + 1), sx),
    sz,
  );
}

/** Ordered stamps transform an absolute height. A negative ridge carves a valley. */
export type Stamp = (x: number, z: number, y: number) => number;
export type Point = readonly [x: number, z: number];

export function hill(x: number, z: number, radius: number, height: number): Stamp {
  return (east, south, y) => y + height * Math.max(0, 1 - ((east-x)**2 + (south-z)**2) / radius**2)**2;
}

/** A level rectangular pad or plateau, with a feathered verge outside its footprint. */
export function pad(x: number, z: number, width: number, length: number, height: number, verge: number): Stamp {
  return (east, south, y) => {
    const outside = Math.max(Math.abs(east-x)-width/2, Math.abs(south-z)-length/2, 0);
    return height + (y-height)*smoothstep(0, verge, outside);
  };
}

/** A ridge or valley along joined cubic Bézier spans (start, two controls, end, two controls, end...). */
export function ridge(points: readonly Point[], radius: number, height: number): Stamp {
  if (points.length < 4 || (points.length-1)%3) throw new Error('A ridge needs joined cubic spans');
  const path: Point[] = [points[0]];
  for (let i = 0; i < points.length-1; i += 3) {
    const [a, b, c, d] = points.slice(i, i+4);
    const length = Math.hypot(b[0]-a[0], b[1]-a[1]) + Math.hypot(c[0]-b[0], c[1]-b[1]) +
      Math.hypot(d[0]-c[0], d[1]-c[1]);
    const steps = Math.max(1, Math.ceil(length / 16));
    for (let j = 1; j <= steps; j++) {
      const t = j/steps, s = 1-t;
      const axis = (k: number) => s**3*a[k] + 3*s*s*t*b[k] + 3*s*t*t*c[k] + t**3*d[k];
      path.push([axis(0), axis(1)]);
    }
  }
  return (x, z, y) => {
    let nearest = radius**2;
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i-1], dx = path[i][0]-ax, dz = path[i][1]-az;
      const t = Math.max(0, Math.min(1, ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz || 1)));
      nearest = Math.min(nearest, (x-ax-t*dx)**2 + (z-az-t*dz)**2);
    }
    return y + height*(1-nearest/radius**2)**2;
  };
}
