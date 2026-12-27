import type { Texture } from '@iwsdk/core';

/**
 * Sending a canvas to the graphics chip can cost the Quest a frame, and two in one frame often do (ADR 92). The moving
 * map waits for a frame in which nothing else was sent. The game clears `sent` at the end of each update.
 */
export const pictures = { sent: false };

export function sendPicture(texture: Texture) {
  texture.needsUpdate = true;
  pictures.sent = true;
}
