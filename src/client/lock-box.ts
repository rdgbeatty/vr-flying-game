import { CanvasTexture } from '@iwsdk/core';

let texture: CanvasTexture | undefined;

/** Corner brackets for the box round the target a Seeker is on. */
export function lockBoxTexture() {
  if (texture) return texture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ink = canvas.getContext('2d')!;
  ink.strokeStyle = 'white';
  ink.lineWidth = 5;
  ink.beginPath();
  for (const x of [5, 59]) {
    for (const y of [5, 59]) {
      ink.moveTo(x, y === 5 ? 22 : 42);
      ink.lineTo(x, y);
      ink.lineTo(x === 5 ? 22 : 42, y);
    }
  }
  ink.stroke();
  texture = new CanvasTexture(canvas);
  return texture;
}
