import { type BufferGeometry, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, SRGBColorSpace, Texture } from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The signs on the gunner's fittings ([ADR 85](../../docs/adr/85-gunner-stations.md)). They share one sheet, so all the
// signs on a part are one draw. `client/placard-sheet.ts` draws it.

/** Each sign's place on the sheet needs its size in pixels. */
const sizes = {
  hazard: [380, 300], fire: [320, 200], away: [320, 200], 'drop-lock': [440, 84], seeker: [208, 72], 'seeker-cap': [264, 264],
  'bombs-eye': [480, 108], 'glide-bomb': [420, 90], 'glide-bomb-name': [480, 90], badge: [360, 360], seat: [480, 90], maker: [424, 216],
  height: [280, 280], heading: [280, 280], 'heading-mark': [280, 280], horizon: [280, 280], bombs: [318, 404], fuses: [318, 404],
  'trigger-guns': [192, 240], 'trigger-cannon': [192, 240], 'trigger-bomb': [192, 240], 'trigger-fire': [192, 240], blank: [24, 24],
  laser: [276, 90], recenter: [440, 440], guns: [294, 75], 'guns-off': [294, 75], cannon: [336, 75], 'cannon-off': [336, 75],
} as const;
export type Placard = keyof typeof sizes;
interface Place { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

const wide = 1536, gap = 6;
/** Rows of signs, tallest first. */
function pack() {
  const places = {} as Record<Placard, Place>, names = Object.keys(sizes) as Placard[];
  let x = gap, y = gap, row = 0;
  for (const name of names.sort((a, b) => sizes[b][1] - sizes[a][1])) {
    const [width, height] = sizes[name];
    if (x + width + gap > wide) {
      x = gap;
      y += row + gap;
      row = 0;
    }
    places[name] = { x, y, width, height };
    x += width + gap;
    row = Math.max(row, height);
  }
  return { places, height: y + row + gap };
}
const { places, height } = pack();
export const placardPlaces: Readonly<Record<Placard, Place>> = places;
export const placardSheetSize = { width: wide, height } as const;

export const placardSheet = new Texture();
placardSheet.name = 'Gunner placards';
placardSheet.colorSpace = SRGBColorSpace;
placardSheet.anisotropy = 4;

/** Signs painted on, in the light of the cabin, and signs that glow. */
const painted = new PaintMaterial({ map: placardSheet, transparent: true, depthWrite: false, gloss: 0.25, shadowed: true });
const placardLit = new MeshBasicMaterial({ map: placardSheet, toneMapped: false, transparent: true, depthWrite: false, fog: false });

/** Lays a sign over the whole of a shape's own picture. */
export function onSign<T extends BufferGeometry>(geometry: T, sign: Placard) {
  const { x, y, width: w, height: h } = places[sign], uv = geometry.getAttribute('uv');
  // The blank one is for plain parts beside a sign, and any point of it will do.
  const at = (value: number) => sign === 'blank' ? 0.5 : value;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + at(uv.getX(i)) * w) / wide, 1 - (y + (1 - at(uv.getY(i))) * h) / height);
  return geometry;
}

/** A sign that looks along +Z. `name` gives one that glows a material of its own, which the client recolours. */
export function placard(parent: Object3D, sign: Placard, width: number, at: Vec3, { high, lit = false, name = '' }:
  { high?: number; lit?: boolean; name?: string } = {}) {
  const { width: w, height: h } = places[sign], geometry = onSign(new PlaneGeometry(width, high ?? width * h / w), sign);
  const mesh = new Mesh(geometry, name ? placardLit.clone() : lit ? placardLit : painted);
  mesh.name = name;
  mesh.userData.lamp = Boolean(name);
  mesh.position.set(...at);
  mesh.renderOrder = 2;
  parent.add(mesh);
  return mesh;
}
