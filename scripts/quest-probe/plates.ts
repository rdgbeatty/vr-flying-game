import { CanvasTexture } from '@iwsdk/core';
import type { startGame } from '../../src/client/game.ts';

/** Hold the waypoint label's uploads while leaving the combat animation and canvas painting intact. */
export function plateTest(game: Awaited<ReturnType<typeof startGame>>) {
  const panel = game['cockpit']['instruments'];
  // The glare shield's letters are painted once (ADR 91), so this count should stay still in flight.
  const letters = panel.glareshield['weapons']['display'].mesh.material.map!;
  const waypoint = game['range']['waypointLabel'];
  const label = waypoint['texture'];
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(CanvasTexture.prototype), 'needsUpdate')!.set!;
  let mode = '', gunUploads = 0, labelUploads = 0;
  Object.defineProperty(label, 'needsUpdate', {
    set(value) {
      if (!mode.endsWith('-label')) setter.call(label, value);
    },
  });
  letters.onUpdate = () => gunUploads++;
  label.onUpdate = () => labelUploads++;

  // Compare identical content with each canvas hint. Reuse the canvases for the reverse pass.
  const { canvas: source } = waypoint['context'];
  const site = [false, true].map(willReadFrequently => {
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    return canvas.getContext('2d', { willReadFrequently })!;
  });
  return {
    select(next: string) {
      mode = next;
      const b = site[Number(next.endsWith('-read'))];
      if (b !== waypoint['context']) {
        b.clearRect(0, 0, b.canvas.width, b.canvas.height);
        b.drawImage(waypoint['context'].canvas, 0, 0);
      }
      Reflect.set(waypoint, 'context', b);
      label.image = b.canvas;
    },
    counters: () => ({ gunUploads, labelUploads }),
  };
}
