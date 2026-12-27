import { BoxGeometry, ExtrudeGeometry, Mesh, Shape } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';

// The trigger beside a gunner's grip ([ADR 85](../../docs/adr/85-gunner-stations.md)). It stands on the side of the grip
// rather than in front of it, where the hand would hide it, so the gunner can see what fires. `client/fire-trigger.ts` pulls
// it with the finger and lights it.

/** A trigger that would launch nothing. */
export const triggerPaint = new PaintMaterial({ color: 0x7c2a1f, gloss: 0.6, shadowed: true });

/** Seen from the gunner's seat: a blade hanging from its pivot and hooking back toward the grip, which is on +X. */
const blade = (() => {
  const shape = new Shape();
  shape.moveTo(-0.008, 0.004);
  shape.lineTo(0.007, 0.004);
  shape.quadraticCurveTo(-0.003, -0.022, 0.012, -0.050);
  shape.lineTo(0.005, -0.056);
  shape.quadraticCurveTo(-0.017, -0.028, -0.008, 0.004);
  return new ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -0.006);
})();
const mirrored = blade.clone().rotateY(Math.PI);

/** The trigger for a grip on its +X side, or on its -X side for `side` -1. The origin is its pivot. */
export function trigger(name: string, side: 1 | -1) {
  const mesh = new Mesh(side > 0 ? blade : mirrored, triggerPaint);
  mesh.name = name;
  mesh.userData.moving = true;
  return mesh;
}

/** The pin block a trigger hangs from. */
export const triggerBlock = new BoxGeometry(0.020, 0.012, 0.016);
