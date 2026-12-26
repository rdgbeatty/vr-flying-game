import { SRGBColorSpace, WebGLRenderTarget } from '@iwsdk/core';

/**
 * A picture of the world for a screen in the cockpit or the lobby, in the display's own colours. The world's materials
 * always write those (ADR 87). Three writes them to a headset's target but not to an ordinary one, so this asks for the
 * same treatment, which also lets the picture share the main view's shaders. A shader that shows the picture decodes it
 * with `sRGBTransferEOTF`.
 */
export function pictureTarget(width: number, height: number) {
  const target = new WebGLRenderTarget(width, height);
  target.texture.colorSpace = SRGBColorSpace;
  target.texture.internalFormat = 'RGBA8';
  (target as WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
  return target;
}
