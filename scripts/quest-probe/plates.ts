import { CanvasTexture } from '@iwsdk/core';
import type { startGame } from '../../src/client/game.ts';

/** Hold one upload path at a time while leaving the combat animation and canvas painting intact. */
export function plateTest(game: Awaited<ReturnType<typeof startGame>>) {
  const panel = game['cockpit']['instruments'];
  const weapons = panel.glareshield['weapons']['display'];
  const waypoint = game['range']['waypointLabel'];
  const label = waypoint['texture'];
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(CanvasTexture.prototype), 'needsUpdate')!.set!;
  let mode = '', gunUploads = 0, labelUploads = 0;
  function gate(texture: CanvasTexture, key: string) {
    Object.defineProperty(texture, 'needsUpdate', {
      set(value) {
        if (!mode.endsWith(key) && !mode.endsWith('-hold')) setter.call(texture, value);
      },
    });
  }
  gate(weapons.texture, '-gun');
  gate(label, '-label');
  weapons.texture.onUpdate = () => gunUploads++;
  label.onUpdate = () => labelUploads++;

  // Compare identical content with each canvas hint. Reuse the canvases for the reverse pass.
  function pair(context: CanvasRenderingContext2D, alpha: boolean) {
    return [false, true].map(willReadFrequently => {
      const canvas = document.createElement('canvas');
      canvas.width = context.canvas.width;
      canvas.height = context.canvas.height;
      return canvas.getContext('2d', { alpha, willReadFrequently })!;
    });
  }
  const gun = pair(weapons.context, false);
  const site = pair(waypoint['context'], true);
  return {
    select(next: string) {
      mode = next;
      const a = gun[Number(next.endsWith('-read') || next.endsWith('-read-gun-only'))];
      const b = site[Number(next.endsWith('-read'))];
      a.drawImage(weapons.context.canvas, 0, 0);
      if (b !== waypoint['context']) {
        b.clearRect(0, 0, b.canvas.width, b.canvas.height);
        b.drawImage(waypoint['context'].canvas, 0, 0);
      }
      weapons.context = a;
      weapons.texture.image = a.canvas;
      Reflect.set(waypoint, 'context', b);
      label.image = b.canvas;
    },
    counters: () => ({ gunUploads, labelUploads }),
  };
}
