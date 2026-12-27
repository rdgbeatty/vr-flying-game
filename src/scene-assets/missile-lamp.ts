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
  const shape = new Shape();
  shape.moveTo(nose, 0);
  for (const [x, y] of upper) shape.lineTo(x, y);
  for (let i = upper.length - 1; i >= 0; i--) shape.lineTo(upper[i][0], -upper[i][1]);
  shape.closePath();
  return new ShapeGeometry(shape);
}
