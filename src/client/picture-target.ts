import { SRGBColorSpace, WebGLRenderTarget, type Camera, type Object3D, type World } from '@iwsdk/core';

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

/**
 * Draws the world from `camera` for a cockpit screen, without the objects in `hidden`, 31 at most. The main view's render
 * state is as it was afterwards.
 */
export function drawPicture({ renderer, scene }: World, target: WebGLRenderTarget, camera: Camera, hidden: readonly Object3D[]) {
  const previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace();
  const level = renderer.getActiveMipmapLevel();
  const xr = renderer.xr.enabled;
  const shadows = renderer.shadowMap.autoUpdate;
  let shown = 0;
  for (let i = 0; i < hidden.length; i++) if (hidden[i].visible) {
    shown |= 1 << i;
    hidden[i].visible = false;
  }
  try {
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(previous, face, level);
    renderer.shadowMap.autoUpdate = shadows;
    renderer.xr.enabled = xr;
    for (let i = 0; i < hidden.length; i++) if (shown & 1 << i) hidden[i].visible = true;
  }
}
