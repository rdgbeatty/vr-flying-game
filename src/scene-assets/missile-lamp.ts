import { Shape, ShapeGeometry } from '@iwsdk/core';

/**
 * A missile seen from the side, nose to +X, facing +Z: the lamp that shows one left to fire. The gunner's fittings share
 * it ([ADR 85](../../docs/adr/85-gunner-stations.md)), so a glance says both what is left and how many.
 */
export function missileLamp(length: number) {
  const body = length * 0.095, wing = length * 0.21, tail = length * 0.25;
  const nose = length / 2, back = -length / 2;
  const upper: readonly (readonly [number, number])[] = [
    [nose - length * 0.05, body * 0.45], [nose - length * 0.13, body * 0.82], [nose - length * 0.24, body],
    [length * 0.10, body], [-length * 0.04, wing], [-length * 0.12, wing], [-length * 0.10, body],
    [back + length * 0.20, body], [back + length * 0.07, tail], [back, tail], [back + length * 0.02, body],
  ];
  return silhouette(nose, upper);
}

/** A glide bomb the same way: a fat body tapering to a square tail. */
export function bombLamp(length: number) {
  const upper = ([
    [0.47, 0.08], [0.40, 0.14], [0.28, 0.185], [0.12, 0.20], [-0.05, 0.17], [-0.20, 0.105], [-0.27, 0.075], [-0.33, 0.20], [-0.50, 0.20],
  ] as const).map(([x, y]) => [x * length, y * length] as const);
  return silhouette(length / 2, upper);
}

/** One of the cannon's shells standing up: a case with a rounded nose. */
export function shellLamp(height: number) {
  const half = height * 0.175, shoulder = height * 0.04, tip = height / 2;
  const shape = new Shape();
  shape.moveTo(-half, -tip);
  shape.lineTo(half, -tip);
  shape.lineTo(half, shoulder);
  shape.quadraticCurveTo(half * 0.88, tip * 0.76, 0, tip);
  shape.quadraticCurveTo(-half * 0.88, tip * 0.76, -half, shoulder);
  shape.closePath();
  return new ShapeGeometry(shape, 6);
}

/** A shape with its nose at (`nose`, 0) and the same outline above and below. */
function silhouette(nose: number, upper: readonly (readonly [number, number])[]) {
  const shape = new Shape();
  shape.moveTo(nose, 0);
  for (const [x, y] of upper) shape.lineTo(x, y);
  for (let i = upper.length - 1; i >= 0; i--) shape.lineTo(upper[i][0], -upper[i][1]);
  shape.closePath();
  return new ShapeGeometry(shape);
}
