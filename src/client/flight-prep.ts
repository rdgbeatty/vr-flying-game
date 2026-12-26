import type { Object3D, World } from '@iwsdk/core';
import type { Archetype } from '../shared/aircraft.ts';
import type { FlightPlan } from '../shared/missions/plan.ts';
import type { CockpitView } from './cockpit.ts';
import type { OwnShadow } from './own-shadow.ts';
import type { AircraftView } from './visuals.ts';

/**
 * Readies the planned aircraft while the crew is still in the briefing: the cockpit's trim, the darker corners of the
 * hulls, and every shader the flight will use. Done at launch, the same work froze the first frame and slowed the first
 * seconds ([ADR 87](../../docs/adr/87-visual-pass.md)). One step runs a frame.
 */
export class FlightPrep {
  private readonly world: World;
  private readonly cockpit: CockpitView;
  private readonly shadow: OwnShadow;
  private readonly view: (slot: number, archetype: Archetype) => AircraftView | undefined;
  private planned: readonly Archetype[] = [];
  private own: Archetype | undefined;
  /** Desktop and headset pictures need shaders of their own. */
  private immersive = false;
  private step = 0;
  /** The next compiled shader to look into, once they are all ready. */
  private next = Infinity;

  constructor(world: World, cockpit: CockpitView, shadow: OwnShadow,
    view: (slot: number, archetype: Archetype) => AircraftView | undefined) {
    this.world = world;
    this.cockpit = cockpit;
    this.shadow = shadow;
    this.view = view;
  }

  /** The plan from the latest snapshot, and the aircraft this player sits in. */
  receive(plan: FlightPlan, own: Archetype | undefined) {
    const { aircraft } = plan;
    if (own === this.own && aircraft.length === this.planned.length && aircraft.every((craft, slot) => craft === this.planned[slot])) return;
    this.planned = aircraft;
    this.own = own;
    this.step = 0;
  }

  /** Call every frame of the briefing. `aside` is scenery that will be gone in flight, such as the dispatch desk. */
  update(immersive: boolean, aside?: Object3D) {
    if (immersive !== this.immersive) {
      this.immersive = immersive;
      this.step = 0;
    }
    if (!this.planned.length) return;
    const step = this.step++;
    if (step === 0) {
      this.next = Infinity;
      if (this.own) this.cockpit.wear(this.own);
      this.shadow.ready(this.world.renderer);
    } else if (step === 1) {
      this.planned.forEach((archetype, slot) => this.view(slot, archetype)?.prepare());
    } else if (step === 2) {
      const { renderer, camera, scene } = this.world;
      const parent = aside?.parent;
      aside?.removeFromParent();
      const compiled = renderer.compileAsync(scene, camera);
      if (aside) parent?.add(aside);
      compiled.then(() => { this.next = 0; }, () => undefined);
    } else {
      // The first look into a shader waits for the graphics process, so take one a frame.
      this.world.renderer.info.programs?.[this.next++]?.getUniforms();
    }
  }
}
