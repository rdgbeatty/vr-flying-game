import { Vector3, type Object3D, type World } from '@iwsdk/core';
import type { MapId } from '../shared/maps.ts';
import { woodsCell } from '../scene-assets/hollow-coast.scene-asset.ts';
import { createHollowCoastTerrain, type TerrainView } from './terrain-view.ts';

/**
 * Hollow Coast is drawn without fog (owner decision 18), so the far plane reaches past the whole 14 × 10 km play area
 * from any point in it, at any height up to the 1,500 m ceiling: the diagonal is 17.3 km.
 */
export const hollowCoastFar = 18000;
/**
 * A nearer far plane would not help depth precision, which the near plane sets. Raising the near plane from 3.5 to
 * 8 cm in flight over Hollow Coast more than doubles the depth resolution at range; nothing in a cockpit comes that
 * close to the eye.
 */
export const hollowCoastNear = 0.08;
/** Trees draw only in cells whose centre is this near the eye: the scenery draw distance. */
const woodsDistance = 3200;
/** Time each frame may spend building terrain tiles in the briefing, before the flight needs them. */
const buildSliceMs = 4;

/** Shows the scenery for the planned mission's map, and draws Hollow Coast's terrain at the right detail. */
export class MapScenery {
  private readonly world: World;
  private readonly starter: Object3D | undefined;
  private readonly outer: Object3D;
  private readonly coast: Object3D;
  private readonly near: number;
  private readonly far: number;
  private readonly eye = new Vector3();
  private terrain: TerrainView | undefined;
  private readonly woods: { mesh: Object3D; x: number; z: number }[] = [];
  private map: MapId | undefined;

  constructor(world: World, starter: Object3D | undefined, outer: Object3D, coast: Object3D) {
    this.world = world;
    this.starter = starter;
    this.outer = outer;
    this.coast = coast;
    this.near = world.camera.near;
    this.far = world.camera.far;
    outer.visible = coast.visible = false;
    world.createTransformEntity(outer);
    world.createTransformEntity(coast);
    for (const mesh of coast.getObjectByName('Woods')?.children ?? []) {
      const [x, z] = mesh.name.slice('Woods '.length).split(',').map((cell) => (Number(cell) + 0.5) * woodsCell);
      this.woods.push({ mesh, x, z });
    }
  }

  /** The map to show, or undefined for the lobby's Starter Island. */
  show(map: MapId | undefined) {
    this.map = map;
    if (this.starter) this.starter.visible = !map || map === 'island';
    this.outer.visible = map === 'outer-island';
    const coast = map === 'hollow-coast';
    if (coast && !this.terrain) {
      this.terrain = createHollowCoastTerrain();
      this.terrain.root.visible = false;
      this.world.createTransformEntity(this.terrain.root);
    }
    this.coast.visible = coast;
    if (this.terrain) this.terrain.root.visible = coast && this.terrain.built;
    const camera = this.world.camera;
    camera.near = coast ? hollowCoastNear : this.near;
    camera.far = coast ? hollowCoastFar : this.far;
    camera.updateProjectionMatrix();
  }

  /** Call each frame. While flying, finishes any terrain still unbuilt; in the briefing, builds a slice at a time. */
  update(flying: boolean) {
    const terrain = this.terrain;
    if (this.map !== 'hollow-coast' || !terrain) return;
    if (!terrain.built && terrain.build(flying ? Infinity : performance.now() + buildSliceMs)) terrain.root.visible = true;
    if (!terrain.built) return;
    const eye = this.world.camera.getWorldPosition(this.eye);
    terrain.update(eye);
    for (const { mesh, x, z } of this.woods) mesh.visible = Math.hypot(x - eye.x, z - eye.z) < woodsDistance;
  }
}
