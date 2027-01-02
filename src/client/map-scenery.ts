import { Vector3, type Object3D, type World } from '@iwsdk/core';
import { maps, type MapId } from '../shared/maps.ts';
import { createSky, paintSky } from '../look/sky.ts';
import { CoastWoods } from './coast-woods.ts';
import { loadCoast, loadSkyPicture } from './look-files.ts';
import { MapLoadingView } from './map-loading.ts';
import { holdStill } from './scene-walk.ts';
import { createHollowCoastTerrain, type TerrainView } from './terrain-view.ts';

/** Hollow Coast has only light haze (ADR 87), so the far plane covers the expanded flight area. */
const { area, ceiling } = maps['hollow-coast'].bounds;
export const hollowCoastFar = Math.hypot(area.east - area.west, area.south - area.north, ceiling) + 750;
/**
 * A nearer far plane would not help depth precision, which the near plane sets. Raising the near plane from 3.5 to
 * 8 cm in flight over Hollow Coast more than doubles the depth resolution at range; nothing in a cockpit comes that
 * close to the eye. Flights over the training islands use it too. The lobby does not, where a player holds things up to look at them.
 */
export const flightNear = 0.08;
/** Time each frame may spend building terrain tiles in the briefing, before the flight needs them. */
const buildSliceMs = 4;
/** Behind the loading room, which costs almost nothing to draw, a frame can spend most of its time building. */
const loadingSliceMs = 9;
/** A flight waits this long for the painted maps once its terrain is built, then flies over plain ground until they come. */
const patienceMs = 12_000;
/** Frames drawn with the terrain shown behind the loading room, so its buffers and textures reach the GPU first. */
const uploadFrames = 3;

/**
 * Shows the scenery for the planned mission's map, and draws Hollow Coast's terrain at the right detail.
 *
 * Hollow Coast loads in the background during the briefing, which keeps Starter Island around the VR lobby, because
 * the lobby stands inside the Hollow Coast range. If the flight starts first, a loading room covers the view until the
 * tiles are built, the painted maps and trees loaded, the shaders compiled and the first meshes uploaded, so no frame
 * stalls for seconds in the headset. The one sky covers every map.
 */
export class MapScenery {
  private readonly world: World;
  private readonly starter: Object3D | undefined;
  private readonly outer: Object3D;
  private readonly coast: Object3D;
  private readonly near: number;
  private readonly far: number;
  private readonly eye = new Vector3();
  private readonly loading: MapLoadingView;
  private terrain: TerrainView | undefined;
  private readonly woods = new CoastWoods();
  /** Hollow Coast's painted maps and trees: not asked for, on their way, or here (or given up on). */
  private files: 'no' | 'loading' | 'here' = 'no';
  /** When a flight began to wait for them. */
  private waitingSince: number | undefined;
  /** The flight stopped waiting for them. */
  private plain = false;
  private map: MapId | undefined;
  /** The map drawn now, which is the planned map except for Hollow Coast before it is ready to fly. */
  private shown: MapId | undefined | null = null;
  /** Shader compilation for the Hollow Coast meshes: not started, running, or done. */
  private compiled: 'no' | 'running' | 'yes' = 'no';
  /** Frames left to draw the terrain behind the loading room. */
  private uploading = 0;

  constructor(world: World, starter: Object3D | undefined, outer: Object3D, coast: Object3D) {
    this.world = world;
    this.starter = starter;
    this.outer = outer;
    this.coast = coast;
    this.near = world.camera.near;
    this.far = world.camera.far;
    this.loading = new MapLoadingView(world);
    outer.visible = coast.visible = false;
    world.createTransformEntity(outer);
    world.createTransformEntity(coast);
    coast.add(this.woods.root);
    for (const land of [outer, coast]) land.traverse(holdStill);
    const sky = createSky();
    world.createTransformEntity(sky);
    loadSkyPicture().then((picture) => paintSky(sky, picture))
      .catch((error: unknown) => console.warn('Sky picture unavailable', error));
  }

  /** The planned mission's map, or undefined for the lobby's Starter Island. Hollow Coast starts loading. */
  show(map: MapId | undefined) {
    this.map = map;
    if (map === 'hollow-coast' && !this.terrain) {
      this.terrain = createHollowCoastTerrain();
      this.terrain.root.visible = false;
      this.world.createTransformEntity(this.terrain.root);
      holdStill(this.terrain.root);
    }
    if (map === 'hollow-coast' && this.files === 'no') {
      this.files = 'loading';
      loadCoast(this.world.renderer).then((trees) => this.woods.plant(trees))
        .catch((error: unknown) => console.warn('Hollow Coast is flying without its painted ground', error))
        .then(() => { this.files = 'here'; });
    }
    // Hollow Coast appears only in flight, once loaded; `update` reveals it.
    this.display(map === 'hollow-coast' ? undefined : map);
    if (!map) this.loading.clear();
  }

  /** Terrain is still being built, which other work on this map's heights should wait for. */
  get building() { return this.map === 'hollow-coast' && !this.terrain?.built; }

  /** The loading room covers the view. */
  get covered() { return this.loading.visible; }

  private get ready() { return Boolean(this.terrain?.built && (this.plain || this.files === 'here') && this.compiled === 'yes' && this.uploading === 0); }

  private display(map: MapId | undefined) {
    if (map === this.shown) return;
    this.shown = map;
    if (this.starter) this.starter.visible = !map || map === 'island';
    this.outer.visible = map === 'outer-island';
    const coast = map === 'hollow-coast';
    this.coast.visible = coast;
    if (this.terrain) this.terrain.root.visible = coast;
    this.world.camera.far = coast ? hollowCoastFar : this.far;
    this.world.camera.updateProjectionMatrix();
  }

  private clip(near: number) {
    const { camera } = this.world;
    if (camera.near === near) return;
    camera.near = near;
    camera.updateProjectionMatrix();
  }

  /** Call each frame. Builds Hollow Coast a slice at a time, and covers the view while a flight waits for it. */
  update(flying: boolean, now: number) {
    this.loading.update(now);
    this.clip(flying ? flightNear : this.near);
    const terrain = this.terrain;
    if (this.map !== 'hollow-coast' || !terrain) {
      this.loading.clear();
      return;
    }
    if (!terrain.built) terrain.build(performance.now() + (flying && this.loading.visible ? loadingSliceMs : buildSliceMs));
    if (!flying) {
      // Back in the briefing: the lobby returns to Starter Island, and the next launch reveals the coast again.
      this.display(undefined);
      this.loading.clear();
      this.waitingSince = undefined;
      return;
    }
    if (!this.ready || this.shown !== 'hollow-coast') {
      this.prepareFlight(terrain, now);
      if (this.shown !== 'hollow-coast') return;
    }
    const eye = this.world.camera.getWorldPosition(this.eye);
    terrain.update(eye);
    this.woods.update(eye);
  }

  /** Launch with Hollow Coast not yet on screen: build, compile, then draw it behind the loading room before revealing. */
  private prepareFlight(terrain: TerrainView, now: number) {
    if (this.ready) {
      // Loaded on an earlier flight: reveal at once.
      this.display('hollow-coast');
      return;
    }
    this.loading.show('Loading Hollow Coast');
    this.loading.progress(terrain.progress * 0.7 + (this.files === 'here' ? 0.2 : 0) + (this.compiled === 'yes' ? 0.05 : 0) +
      (this.compiled === 'yes' ? 0.05 * (uploadFrames - this.uploading) / uploadFrames : 0));
    if (!terrain.built) return;
    if (this.files !== 'here' && !this.plain) {
      this.waitingSince ??= now;
      this.plain = now - this.waitingSince > patienceMs;
      return;
    }
    if (this.compiled === 'no') {
      // Compile without drawing: the meshes stay hidden until their programs are ready.
      this.compiled = 'running';
      const { renderer, camera, scene } = this.world;
      Promise.all([renderer.compileAsync(terrain.root, camera, scene), renderer.compileAsync(this.coast, camera, scene)])
        .catch(() => undefined)
        .then(() => {
          this.compiled = 'yes';
          this.uploading = uploadFrames;
        });
      return;
    }
    if (this.compiled !== 'yes') return;
    this.display('hollow-coast');
    if (this.uploading > 0 && --this.uploading === 0) this.loading.hide(now);
  }
}
