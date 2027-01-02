import type { Mesh, Object3D, Vector3 } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { dialReach } from '../scene-assets/recenter-key.ts';
import { handMaterial } from './hand-state.ts';

// What the round RECENTER key of a laser scope shows ([ADR 85](../../docs/adr/85-gunner-stations.md)).

const lit = new PaintMaterial({ color: 0xffd58a, emissive: 0xffb84a, emissiveIntensity: 0.62, shadowed: true });

export class BeamDial {
  private readonly cap: Mesh;
  private readonly resting;
  private readonly line: Object3D;
  private readonly dot: Object3D;

  constructor(model: Object3D) {
    const named = (name: string) => model.getObjectByName(name)!;
    this.cap = named('Scope recenter key') as Mesh;
    this.resting = this.cap.material;
    this.line = named('Scope beam line');
    this.dot = named('Scope beam dot');
  }

  /** Points the dot along `beam`, a direction in the airframe, whose front is -Z and the top of the dial. Without one it is dark. */
  point(beam: Vector3 | undefined) {
    const { line, dot } = this;
    line.visible = dot.visible = beam !== undefined;
    if (!beam) return;
    const x = beam.x * dialReach, y = -beam.z * dialReach;
    dot.position.x = x;
    dot.position.y = y;
    line.rotation.z = Math.atan2(-x, y);
    line.scale.y = Math.max(1e-4, Math.hypot(x, y));
  }

  /** Lights the whole key for a beam that is `lost`, or for a hand that is `near`. */
  light(lost: boolean, near: boolean) { this.cap.material = near ? handMaterial('near', this.resting) : lost ? lit : this.resting; }
}
