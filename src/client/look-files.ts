import { CompressedTexture, TextureLoader, type Texture, type WebGLRenderer } from '@iwsdk/core';
// The engine's own model loader uses the same class; `@iwsdk/core` does not export it.
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { coastMaps } from '../look/coast-ground.ts';

// The pictures the look needs (ADR 87), from `public/`. Every load retries, because one lost or stalled request on a
// headset's Wi-Fi would otherwise leave the map unpainted for the whole session.

const tries = 4;
/** A try that takes longer than this has stalled. */
const tryMs = 30_000;

/** Runs `load` until it succeeds, and gives up after `tries`. */
export async function patiently<T>(load: () => Promise<T>, limitMs = tryMs, pauseMs = 600) {
  for (let attempt = 1; ; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([load(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`No answer in ${limitMs / 1000} s`)), limitMs);
      })]);
    } catch (error) {
      if (attempt === tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, pauseMs * attempt));
    } finally {
      clearTimeout(timer);
    }
  }
}

const file = (path: string) => new URL(path, document.baseURI).href;

export function loadSkyPicture(): Promise<Texture> {
  return patiently(() => new TextureLoader().loadAsync(file('look/sky.jpg')));
}

/** Hollow Coast's painted ground, light and cover, sent to the GPU one a frame, and its trees. */
export async function loadCoast(renderer: WebGLRenderer): Promise<Uint8Array> {
  const loader = new KTX2Loader().setTranscoderPath(file('basis/')).detectSupport(renderer);
  try {
    const trees = patiently(async () => {
      const response = await fetch(file('coast/trees.bin'));
      if (!response.ok) throw new Error(`Hollow Coast trees: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    });
    await Promise.all((Object.keys(coastMaps) as (keyof typeof coastMaps)[]).map(async (name) => {
      const texture = await patiently(() => loader.loadAsync(file(`coast/${name}.ktx2`))) as CompressedTexture;
      texture.anisotropy = name === 'ground' ? 4 : 1;
      renderer.initTexture(texture);
      coastMaps[name].value = texture;
    }));
    return await trees;
  } finally {
    loader.dispose();
  }
}
