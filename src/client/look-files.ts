import { CompressedTexture, TextureLoader, type Texture, type WebGLRenderer } from '@iwsdk/core';
// The engine's own model loader uses the same class; `@iwsdk/core` does not export it.
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { coastMaps } from '../look/coast-ground.ts';

// The pictures the look needs (ADR 87), from `public/`. Every load retries, because one lost request on a headset's
// Wi-Fi would otherwise leave the map unpainted for the whole session.

const tries = 4;
async function patiently<T>(load: () => Promise<T>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      if (attempt === tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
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
