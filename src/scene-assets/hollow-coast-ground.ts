import {
  ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGFormat, UnsignedByteType, Vector2,
  type ShaderMaterial,
} from '@iwsdk/core';
import type { Point } from '../shared/terrain/shapes.ts';
import { hollowCoastArea } from '../shared/terrain/hollow-coast.ts';
import {
  hollowCoastAprons, hollowCoastRiver, hollowCoastRoads, hollowCoastServicePoints,
} from '../shared/terrain/hollow-coast-sites.ts';
import { coastGroundMaterial } from '../look/coast-ground.ts';

// Hollow Coast's ground: a mask that paints roads, paving and the river into the terrain material. Painting them in,
// rather than laying ribbons over the ground, leaves no coplanar surfaces to fight in the depth buffer at 18 km. The
// ground's colours come from the maps `scripts/bake-coast.ts` paints ([ADR 87](../../docs/adr/87-visual-pass.md)).

// --- Road and river mask --------------------------------------------------------------------------------------------

/** The mask's texel spacing in metres, and the area it covers. */
const maskSpacing = 4;
const maskMargin = 72;
const maskOrigin = new Vector2(hollowCoastArea.west - maskMargin, hollowCoastArea.north - maskMargin);
const maskColumns = (hollowCoastArea.east - hollowCoastArea.west + 2 * maskMargin) / maskSpacing;
const maskRows = (hollowCoastArea.south - hollowCoastArea.north + 2 * maskMargin) / maskSpacing;
const maskSize = new Vector2(maskColumns * maskSpacing, maskRows * maskSpacing);
// Each channel stores the signed distance to the painted edge, 8 steps a metre around 128, so edges stay sharp
// between texels.
const encode = (distance: number) => Math.max(0, Math.min(255, Math.round(128 + distance * 8)));
const reach = 15;

function stamp(data: Uint8Array, channel: number, x0: number, z0: number, x1: number, z1: number,
  distance: (x: number, z: number) => number) {
  const c0 = Math.max(0, Math.floor((x0 - reach - maskOrigin.x) / maskSpacing));
  const c1 = Math.min(maskColumns - 1, Math.ceil((x1 + reach - maskOrigin.x) / maskSpacing));
  const r0 = Math.max(0, Math.floor((z0 - reach - maskOrigin.y) / maskSpacing));
  const r1 = Math.min(maskRows - 1, Math.ceil((z1 + reach - maskOrigin.y) / maskSpacing));
  for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
    const value = encode(distance(maskOrigin.x + (col + 0.5) * maskSpacing, maskOrigin.y + (row + 0.5) * maskSpacing));
    const i = (row * maskColumns + col) * 2 + channel;
    if (value < data[i]) data[i] = value;
  }
}

function stampPath(data: Uint8Array, channel: number, points: readonly Point[], half: number | readonly number[]) {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz || 1;
    const start = typeof half === 'number' ? half : half[i - 1], end = typeof half === 'number' ? half : half[i];
    const extent = Math.max(start, end);
    stamp(data, channel, Math.min(ax, bx) - extent, Math.min(az, bz) - extent, Math.max(ax, bx) + extent, Math.max(az, bz) + extent,
      (x, z) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2));
        return Math.hypot(x - ax - t * dx, z - az - t * dz) - (start + t * (end - start));
      });
  }
}

function stampRect(data: Uint8Array, x: number, z: number, width: number, length: number) {
  stamp(data, 0, x - width / 2, z - length / 2, x + width / 2, z + length / 2, (px, pz) => {
    const qx = Math.abs(px - x) - width / 2, qz = Math.abs(pz - z) - length / 2;
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
  });
}

function makeMask() {
  const data = new Uint8Array(maskColumns * maskRows * 2).fill(255);
  stampPath(data, 1, hollowCoastRiver.points, hollowCoastRiver.halfWidths);
  for (const road of hollowCoastRoads) stampPath(data, 0, road.points, road.width / 2);
  for (const apron of hollowCoastAprons) stampRect(data, apron.x, apron.z, apron.width, apron.length);
  // The south hardstand at Gull Field stops short of the strip. Connect its two ends and the tower.
  stampRect(data, -4177, 3064, 30, 18);
  stampRect(data, -4177, 3156, 30, 18);
  stampRect(data, -4140, 3015, 13, 82);
  for (const point of hollowCoastServicePoints) {
    if (point.kind === 'runway') {
      const { x, z, width, length } = point.runway;
      stampRect(data, x, z, width + 6, length + 6);
    } else {
      const radius = point.size / 2 + 4;
      stamp(data, 0, point.x - radius, point.z - radius, point.x + radius, point.z + radius,
        (x, z) => Math.hypot(x - point.x, z - point.z) - radius);
    }
  }
  const texture = new DataTexture(data, maskColumns, maskRows, RGFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

let material: ShaderMaterial | undefined;

/** The one material every Hollow Coast terrain tile and the sea share. */
export function hollowCoastGroundMaterial() {
  return material ??= coastGroundMaterial({
    texture: makeMask(), west: maskOrigin.x, north: maskOrigin.y, width: maskSize.x, length: maskSize.y,
  });
}
