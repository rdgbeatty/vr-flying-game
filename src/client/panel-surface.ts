import { CanvasTexture, CircleGeometry, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '@iwsdk/core';

export const ink = '#ecf2e7';
export const font = 'system-ui, sans-serif';

/** A canvas-backed face for an instrument or display, `physicalWidth` by `physicalHeight` metres. */
export function surface(width: number, height: number, physicalWidth: number, physicalHeight: number, circular = false, rasterScale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * rasterScale);
  canvas.height = Math.round(height * rasterScale);
  const context = canvas.getContext('2d', { alpha: false })!;
  if (rasterScale !== 1) context.scale(rasterScale, rasterScale);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  const mesh = new Mesh(circular ? new CircleGeometry(physicalWidth / 2, 48) : new PlaneGeometry(physicalWidth, physicalHeight),
    new MeshBasicMaterial({ map: texture, toneMapped: false }));
  return { context, texture, mesh };
}

export function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number,
  color = ink, family = font, weight = 700) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.fillText(value, x, y);
}

/**
 * Centred text that fits `width` pixels: the font shrinks to `minimum` before the browser squeezes the letters, so
 * long lines stay in proportion. Runs only on a redraw.
 */
export function fitText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, width: number, size: number,
  minimum: number, color = ink) {
  ctx.font = `700 ${size}px ${font}`;
  const measured = ctx.measureText(value).width;
  const fitted = measured > width ? Math.max(minimum, Math.floor(size * width / measured)) : size;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = `700 ${fitted}px ${font}`;
  ctx.fillText(value, x, y, width);
}
