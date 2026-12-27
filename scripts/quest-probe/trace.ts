import { CanvasTexture, type World } from '@iwsdk/core';
import type { startGame } from '../../src/client/game.ts';

/**
 * Writes down what every frame did, so late frames can be compared with the rest, and holds the map's pictures back in combat-map.
 * A frame is [interval, wait before the update, update, render, kilobytes of buffers, heap change in kilobytes, work…],
 * in tenths of a millisecond, where each work entry is an index into `names`.
 */
export function frameTrace(world: World, game: Awaited<ReturnType<typeof startGame>>) {
  const gl = world.renderer.getContext(), map = game['map'];
  const names: string[] = [], seen = new Map<string, number>();
  let work: number[] = [], bytes = 0, frames: number[][] = [], last = 0, updateStart = 0, updateEnd = 0, heap = 0, mode = '';
  function note(name: string) {
    let at = seen.get(name);
    if (at === undefined) { at = names.push(name) - 1; seen.set(name, at); }
    if (!work.includes(at)) work.push(at);
  }
  function wrap(name: string, before: (args: unknown[]) => void) {
    const original = Reflect.get(gl, name) as (...args: unknown[]) => unknown;
    Reflect.set(gl, name, (...args: unknown[]) => { before(args); return original.apply(gl, args); });
  }
  for (const name of ['texImage2D', 'texSubImage2D']) wrap(name, (args) => {
    const source = args.at(-1);
    note(source instanceof HTMLCanvasElement ? 'picture: ' + (source === map.canvas ? 'map' : source.width + 'x' + source.height) : 'other texture');
  });
  for (const name of ['bufferData', 'bufferSubData']) wrap(name, (args) => {
    const data = args.find((arg) => ArrayBuffer.isView(arg)) as Uint8Array | undefined;
    bytes += (args[4] ? Number(args[4]) * (data?.BYTES_PER_ELEMENT ?? 1) : data?.byteLength ?? 0) / 1024;
  });
  wrap('linkProgram', () => note('shader'));
  wrap('compressedTexSubImage2D', () => note('other texture'));

  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    note('sound');
    start.apply(this, args);
  };
  const receive = game['session'].receive.bind(game['session']);
  let previousEvent = -1;
  game['session'].receive = (message) => {
    note('state');
    for (const event of 'strike' in message ? message.strike?.events ?? [] : []) if (event.id > previousEvent) { previousEvent = event.id; note('event: ' + event.kind); }
    return receive(message);
  };

  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(CanvasTexture.prototype), 'needsUpdate')!.set!;
  Object.defineProperty(map.texture, 'needsUpdate', {
    set(value) { if (mode !== 'combat-map') setter.call(map.texture, value); },
  });

  const update = game.update.bind(game);
  game.update = (dt) => { updateStart = performance.now(); update(dt); updateEnd = performance.now(); };
  const after = world.scene.onAfterRender.bind(world.scene);
  world.scene.onAfterRender = function (...args) {
    after(...args);
    if (!world.renderer.xr.isPresenting) return;
    const now = performance.now(), used = (Reflect.get(performance, 'memory') as { usedJSHeapSize: number } | undefined)?.usedJSHeapSize ?? 0;
    if (last) {
      frames.push([now - last, updateStart - last, updateEnd - updateStart, now - updateEnd].map((ms) => Math.round(ms * 10))
        .concat(Math.round(bytes), Math.round((used - heap) / 1024), work));
    }
    last = now;
    heap = used;
    bytes = 0;
    work = [];
  };
  return {
    select(next: string) { mode = next; },
    counters() {
      const trace = frames;
      frames = [];
      return { trace, names: names.slice() };
    },
  };
}
