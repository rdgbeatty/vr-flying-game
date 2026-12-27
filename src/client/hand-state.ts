import type { Mesh } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';

const highlight = new PaintMaterial({ color: 0xffd186, emissive: 0xaa6519, emissiveIntensity: 0.4 });
const active = new PaintMaterial({ color: 0xeefaf8, emissive: 0x94b1ac, emissiveIntensity: 0.45 });

export type HandState = 'idle' | 'near' | 'held';

/** How a handle, grip or key on a gunner's fitting looks with a hand on it, near it, or away from it, which is `resting`. */
export const handMaterial = (state: HandState, resting: Mesh['material']) =>
  state === 'held' ? active : state === 'near' ? highlight : resting;
