import type { Group, Material } from '@iwsdk/core';
import { box } from './geometry.ts';

// Raised stencil letters for the gunner's handheld tools ([ADR 63](../../docs/adr/63-gunner-tools.md)) and fittings
// ([ADR 85](../../docs/adr/85-gunner-stations.md)), so each names itself instead of needing a help card.

type Stroke = readonly [x1: number, y1: number, x2: number, y2: number];
/** Stencil strokes for each letter in a unit box, x across and y up. */
const letters: Record<string, readonly Stroke[]> = {
  L: [[0, 0, 0, 1], [0, 0, 1, 0]],
  A: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 1, 1, 1], [0, 0.5, 1, 0.5]],
  S: [[0, 1, 1, 1], [0, 0.5, 0, 1], [0, 0.5, 1, 0.5], [1, 0, 1, 0.5], [0, 0, 1, 0]],
  E: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.8, 0.5], [0, 0, 1, 0]],
  R: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 0.5, 1, 1], [0, 0.5, 1, 0.5], [0.35, 0.5, 1, 0]],
  K: [[0, 0, 0, 1], [0, 0.45, 1, 1], [0.3, 0.6, 1, 0]],
  G: [[0, 1, 1, 1], [0, 0, 0, 1], [0, 0, 1, 0], [1, 0, 1, 0.5], [0.5, 0.5, 1, 0.5]],
  I: [[0.5, 0, 0.5, 1], [0.15, 1, 0.85, 1], [0.15, 0, 0.85, 0]],
  D: [[0, 0, 0, 1], [0, 1, 0.65, 1], [0.65, 1, 1, 0.7], [1, 0.7, 1, 0.3], [1, 0.3, 0.65, 0], [0.65, 0, 0, 0]],
  C: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0, 1, 0]],
  F: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.8, 0.5]],
  M: [[0, 0, 0, 1], [0, 1, 0.5, 0.45], [0.5, 0.45, 1, 1], [1, 0, 1, 1]],
  N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]],
  O: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 0, 1, 1], [0, 0, 1, 0]],
  P: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 0.5, 1, 1], [0, 0.5, 1, 0.5]],
  T: [[0.5, 0, 0.5, 1], [0, 1, 1, 1]],
  U: [[0, 0, 0, 1], [0, 0, 1, 0], [1, 0, 1, 1]],
  ' ': [],
};

/**
 * Lays `word` flat at height `top`, read from behind the tool with the tops of the letters toward its front (-Z), as
 * the gunner sees it in their hand. Letters are `width` by `height` with `gap` between, starting at `z`.
 */
export function stencil(parent: Group, word: string, width: number, height: number, gap: number, z: number, top: number,
  ink: Material) {
  const stroke = width * 0.2;
  const start = -(word.length * width + (word.length - 1) * gap) / 2;
  for (let i = 0; i < word.length; i++) {
    const left = start + i * (width + gap);
    for (const [x1, y1, x2, y2] of letters[word[i]]) {
      const ax = left + x1 * width, az = z - y1 * height, bx = left + x2 * width, bz = z - y2 * height;
      const length = Math.hypot(bx - ax, bz - az) + stroke;
      const part = box(parent, [stroke, 0.0012, length], ink, [(ax + bx) / 2, top + 0.0016, (az + bz) / 2]);
      part.rotation.y = Math.atan2(ax - bx, az - bz);
    }
  }
}
