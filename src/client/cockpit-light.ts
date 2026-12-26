import { Mesh, type World } from '@iwsdk/core';
import { drawPatterns, interiorMaterial } from '../look/interior-material.ts';
import type { ShadowEdge } from '../look/own-shadow.ts';
import type { CockpitView } from './cockpit.ts';
import { CornerShade, type ShadeJob } from './corner-shade.ts';
import { OwnShadow } from './own-shadow.ts';
import type { AircraftView } from './visuals.ts';

/**
 * The light inside the player's cockpit: the sun's moving shadow, and the darker corners, which are measured again when
 * the player changes aircraft or seat ([ADR 87](../../docs/adr/87-visual-pass.md)).
 */
export class CockpitLight {
  readonly corners = new CornerShade();
  readonly shadow = new OwnShadow();
  private readonly world: World;
  private craft?: AircraftView;
  private parts = -1;
  private job?: ShadeJob;
  private lit = false;

  constructor(world: World) {
    this.world = world;
    drawPatterns(world.renderer);
  }

  set edge(edge: ShadowEdge) { this.shadow.quality = edge; }

  /** Call every frame, with the aircraft the player sits in, or nothing when they look from outside. */
  update(craft?: AircraftView, cockpit?: CockpitView, eye: readonly [number, number, number] = [0, 0, 0]) {
    const { renderer } = this.world;
    if (craft && cockpit) {
      if (craft !== this.craft || cockpit.partsVersion !== this.parts) {
        this.craft = craft;
        this.parts = cockpit.partsVersion;
        const seat = cockpit.seatParts(), parts = [...craft.cabinParts(), ...seat];
        this.shadow.setCasters([...craft.cockpitParts(), ...seat]);
        this.corners.drop(this.job);
        this.job = {
          parts, shaded: parts.filter((part) => part instanceof Mesh && part.material === interiorMaterial), frame: craft.root,
          center: [eye[0], eye[1] - 0.3, eye[2]], radius: 3.2, directions: 40, pace: 2,
        };
        this.corners.add(this.job, true);
      }
      this.shadow.update(renderer, craft.root, cockpit.root, eye);
      this.lit = true;
    } else if (this.lit) {
      this.shadow.clear();
      this.lit = false;
    }
    this.corners.update(renderer);
  }
}
