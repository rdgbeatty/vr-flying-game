import {
  Box3, PerspectiveCamera, Scene, Vector3,
  type Group, type World,
} from '@iwsdk/core';
import { aircraftDefinitions, archetypes, type Archetype } from '../shared/aircraft.ts';
import { pictureTarget } from './picture-target.ts';

const WIDTH = 320;
const HEIGHT = 200;

/**
 * Pictures of every aircraft for the lobby tiles, drawn once at load from the same procedural models the game
 * flies. Each is a front-quarter view on a transparent background. Run before entering VR.
 */
export async function renderThumbnails(world: World): Promise<Map<Archetype, HTMLCanvasElement>> {
  const models = await Promise.all(archetypes.map((archetype) =>
    world.assets.instantiate<Group>(aircraftDefinitions[archetype].liveries[0])));
  const { renderer } = world;
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 400);
  const target = pictureTarget(WIDTH, HEIGHT);
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  const box = new Box3();
  const center = new Vector3();
  const size = new Vector3();
  const previous = renderer.getRenderTarget();
  const xr = renderer.xr.enabled;
  const clearAlpha = renderer.getClearAlpha();
  const images = new Map<Archetype, HTMLCanvasElement>();
  renderer.xr.enabled = false;
  renderer.setRenderTarget(target);
  renderer.setClearAlpha(0);
  try {
    archetypes.forEach((archetype, index) => {
      const model = models[index];
      model.position.set(0, 0, 0);
      model.visible = true;
      scene.add(model);
      box.setFromObject(model).getCenter(center);
      const radius = box.getSize(size).length() / 2;
      // Nose toward -Z: look from ahead, to the left and a little above.
      const distance = radius / Math.sin((camera.fov * Math.PI) / 360) * 0.45;
      camera.position.set(-0.62, 0.42, -0.66).normalize().multiplyScalar(distance).add(center);
      camera.lookAt(center);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, WIDTH, HEIGHT, pixels);
      scene.remove(model);
      const canvas = document.createElement('canvas');
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
      const ink = canvas.getContext('2d')!;
      const image = ink.createImageData(WIDTH, HEIGHT);
      // WebGL rows run bottom to top.
      for (let row = 0; row < HEIGHT; row++) {
        image.data.set(pixels.subarray(row * WIDTH * 4, (row + 1) * WIDTH * 4), (HEIGHT - 1 - row) * WIDTH * 4);
      }
      ink.putImageData(image, 0, 0);
      images.set(archetype, canvas);
    });
  } finally {
    renderer.setRenderTarget(previous);
    renderer.setClearAlpha(clearAlpha);
    renderer.xr.enabled = xr;
    target.dispose();
  }
  return images;
}
