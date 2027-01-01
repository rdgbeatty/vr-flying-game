import type { Mesh, Object3D } from '@iwsdk/core';
import { barSlide, bowHalf, fullBend, fullTilt } from '../scene-assets/scope-handles.ts';

// Moves a laser scope's handles with the push that steers its beam ([ADR 101](../../docs/adr/101-handles-show-their-push.md)).

/** How quickly the handles follow a push and spring back from it, per second. */
const follow = 28;

/** Rubber clamped at both ends, whose middle moves to a side. The mesh's origin goes with its middle, for the hand that holds it. */
class Bow {
  private readonly mesh: Mesh;
  private readonly middle: number;
  private readonly place;
  private readonly normal;
  private readonly restPlace: Float32Array;
  private readonly restNormal: Float32Array;
  private bent = 0;

  constructor(mesh: Mesh) {
    this.mesh = mesh;
    this.middle = mesh.position.x;
    // Each scope bends its own copy.
    const geometry = mesh.geometry = mesh.geometry.clone();
    this.place = geometry.getAttribute('position');
    this.normal = geometry.getAttribute('normal');
    this.restPlace = Float32Array.from(this.place.array);
    this.restNormal = Float32Array.from(this.normal.array);
    geometry.computeBoundingSphere();
    geometry.boundingSphere!.radius += fullBend;
  }

  bend(metres: number) {
    if (Math.abs(metres - this.bent) < 1e-5) return;
    this.bent = metres;
    const { place, normal, restPlace, restNormal } = this, turn = Math.PI / 2 / bowHalf;
    for (let i = 0; i < place.count; i++) {
      const along = restPlace[i * 3 + 1] * turn;
      place.setX(i, restPlace[i * 3] + metres * (Math.cos(along) - 1));
      // The surface leans by the slope of the curve, and its normal with it.
      normal.setY(i, restNormal[i * 3 + 1] + restNormal[i * 3] * metres * turn * Math.sin(along));
    }
    place.needsUpdate = normal.needsUpdate = true;
    this.mesh.position.x = this.middle + metres;
  }
}

export class ScopeGrips {
  /** How far the handles show the beam steered, -1 to 1: positive is right and up in the picture. */
  readonly lean = { x: 0, y: 0 };
  private readonly sides;

  constructor(model: Object3D) {
    const named = (name: string) => model.getObjectByName(name)!;
    this.sides = (['left', 'right'] as const).map((side) => ({
      way: side === 'left' ? -1 : 1, arm: named(`Scope ${side} arm`), tilt: named(`Scope ${side} bow`), bar: named(`Scope ${side} bar`),
      bow: new Bow(named(`Scope ${side} grip`) as Mesh),
    }));
  }

  /** Follows the steering. Both handles move the same way, because a hand hides the one it holds. */
  update(dt: number, steer: { readonly yaw: number; readonly pitch: number }) {
    const { lean, sides } = this, share = 1 - Math.exp(-follow * dt);
    lean.x += (steer.yaw - lean.x) * share;
    lean.y += (steer.pitch - lean.y) * share;
    if (!steer.yaw && Math.abs(lean.x) < 1e-3) lean.x = 0;
    if (!steer.pitch && Math.abs(lean.y) < 1e-3) lean.y = 0;
    for (const { way, tilt, bow } of sides) {
      tilt.rotation.z = way * lean.y * fullTilt;
      bow.bend(lean.x * fullBend);
    }
  }

  /** Swings the left arm by `angle` and the right one the other way, and slides the crossbar in, `share` of the way put away. */
  stow(share: number, angle: number) {
    for (const { way, arm, bar } of this.sides) {
      arm.rotation.y = -way * share * angle;
      bar.position.x = -way * share * barSlide;
    }
  }

  rest() { this.update(Infinity, { yaw: 0, pitch: 0 }); }
}
