import { CanvasTexture } from '@iwsdk/core';
import type { InstrumentPanel } from '../../src/client/instruments.ts';
import type { MapDisplay } from '../../src/client/map-display.ts';
import { ink, surface, text } from '../../src/client/panel-surface.ts';

// Recreate the former canvas path in historical comparisons only.
function legacyFace() {
  const face = surface(224, 88, 0.113, 0.044);
  let previous = -1, big = false;
  return {
    ...face,
    paint(value: number, large: boolean) {
      if (previous === value && big === large) return;
      previous = value;
      big = large;
      const ctx = face.context;
      ctx.fillStyle = '#526463';
      ctx.fillRect(0, 0, 224, 88);
      ctx.fillStyle = '#0c171a';
      ctx.fillRect(5, 5, 214, 78);
      text(ctx, String(value), 112, 46, large ? 66 : 55, ink, 'ui-monospace, monospace');
      face.texture.needsUpdate = true;
    },
  };
}

export function displayTest(panel: InstrumentPanel, map: MapDisplay) {
  const readout = panel['altitude']['readout'], speed = panel['speed']['readout'];
  const alt = legacyFace(), air = legacyFace(), texture = alt.texture;
  const atlas = readout.mesh.material, speedAtlas = speed.mesh.material;
  const updateAltitude = readout.update.bind(readout);
  let mode = '', altUploads = 0, speedUploads = 0, changes = 0, last = -1, next = 0;
  texture.onUpdate = () => { altUploads++; };
  air.texture.onUpdate = () => { speedUploads++; };
  const updateSpeed = speed.update.bind(speed);
  speed.update = (value, large) => {
    if (mode.includes('digits')) updateSpeed(value, large);
    else air.paint(value, large);
  };
  readout.update = (value, large) => {
    if (value !== last) { last = value; changes++; }
    if (mode === 'needle') return;
    if (mode === 'atlas' || mode.includes('digits')) { updateAltitude(value, large); return; }
    if (mode === 'upload') { texture.needsUpdate = true; return; }
    alt.paint(value, large);
  };
  // Gate only the readout's texture update. Preserve canvas work and the normal texture setter.
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(CanvasTexture.prototype), 'needsUpdate')!.set!;
  Object.defineProperty(texture, 'needsUpdate', { set(value) { if (mode !== 'paint') setter.call(texture, value); } });
  const update = map.update.bind(map);
  map.update = (now, x, z, q, visible, upload) => {
    if (mode === 'slow-map' && now < next) return false;
    if (mode === 'slow-map') next = now + 500;
    // A due redraw without upload leaves uploadPending for the next visible frame.
    const defer = mode === 'delayed' && now >= map['drawAt'];
    return update(now, x, z, q, visible, upload && !defer);
  };
  const canvas = document.createElement('canvas'), size = map.canvas.width;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const other = document.createElement('canvas');
  other.width = other.height = size;
  const frequent = other.getContext('2d', { alpha: false, willReadFrequently: true })!;
  const transform = ctx.setTransform.bind(ctx);
  ctx.setTransform = ((a: number, b: number, c: number, d: number, e: number, f: number) => {
    const s = canvas.width / size;
    transform(a*s, b*s, c*s, d*s, e*s, f*s);
  }) as typeof ctx.setTransform;
  readout.mesh.material = alt.mesh.material;
  speed.mesh.material = air.mesh.material;
  return {
    select(value: string) {
      mode = value;
      readout.mesh.material = mode === 'atlas' || mode.includes('digits') ? atlas : alt.mesh.material;
      speed.mesh.material = mode.includes('digits') ? speedAtlas : air.mesh.material;
      const useOther = mode === 'frequent';
      Reflect.set(map, 'ink', useOther ? frequent : ctx);
      map.texture.image = useOther ? other : canvas;
      const width = mode === 'half-map' ? size / 2 : size;
      if (canvas.width !== width) {
        map.texture.dispose();
        canvas.width = canvas.height = width;
        map['ink'].scale(width / size, width / size);
      }
    },
    counters: () => ({ altUploads, speedUploads, changes, pixels: canvas.width }),
  };
}
