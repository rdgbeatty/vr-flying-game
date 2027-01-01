import { BoxGeometry, Color, Group, IcosahedronGeometry, InstancedMesh, Mesh, Object3D, Vector3 } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { PuffMaterial } from '../look/puff-material.ts';

// The explosion a glide bomb's gunner watches ([ADR 100](../../docs/adr/100-watch-the-bomb-hit.md)). A target that is destroyed
// goes up in a second, larger fireball, with burning pieces and a column of black smoke. A miss only throws up earth.

const ball = new IcosahedronGeometry(1, 3);
const puffs = 16, pieces = 22;
const gravity = 14;
/** How long the second fireball waits for the first, in seconds. */
const secondAt = 0.16;
const soot = 0x2b2a2c, earth = 0x8a7350, ember = 0x3a2a22;
/** The same scatter for every explosion: a number from 0 to 1 for thing `i`. */
const scatter = (i: number, seed: number) => {
  const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const easeOut = (t: number) => 1 - (1 - t) ** 3;

export class StrikeBlast {
  readonly root = new Group();
  private readonly first = new Mesh(ball, new PuffMaterial({ color: 0xffa040, fire: true }));
  private readonly second = new Mesh(ball, new PuffMaterial({ color: 0xff7a26, fire: true }));
  private readonly smoke = new InstancedMesh(new IcosahedronGeometry(1, 2), new PuffMaterial({ color: soot, opacity: 0.9 }), puffs);
  private readonly thrown = new InstancedMesh(new BoxGeometry(1, 0.45, 0.7),
    new PaintMaterial({ color: ember, emissive: 0xff6a1c, emissiveIntensity: 0 }), pieces);
  private readonly place = new Object3D();
  private readonly left = new Color();
  private readonly impact = new Vector3();
  private readonly target = new Vector3();
  private destroyed = false;

  constructor() {
    this.root.name = 'Bomb strike';
    this.root.visible = false;
    for (const mesh of [this.first, this.second, this.smoke, this.thrown]) {
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    this.smoke.renderOrder = 7;
    this.first.renderOrder = this.second.renderOrder = 8;
    for (let i = 0; i < puffs; i++) this.smoke.setColorAt(i, this.left.setScalar(0));
  }

  /** Sets it off at `impact`. `target` is what it destroyed, if anything. */
  light(impact: Vector3, target: Vector3 | undefined) {
    this.impact.copy(impact);
    this.target.copy(target ?? impact);
    this.destroyed = Boolean(target);
    this.smoke.material.color.setHex(target ? soot : earth);
    this.thrown.material.color.setHex(target ? ember : earth);
    this.thrown.material.emissiveIntensity = target ? 1.6 : 0;
  }

  /** Draws it `seconds` after it went off. */
  render(seconds: number) {
    this.root.visible = seconds >= 0;
    if (seconds < 0) return;
    const { destroyed, impact, target } = this;
    this.fire(this.first, impact, seconds, destroyed ? 14 : 10, destroyed ? 0.9 : 0.6);
    this.fire(this.second, target, destroyed ? seconds - secondAt : -1, 25, 1.9);
    this.column(seconds);
    this.scatterPieces(seconds);
  }

  hide() { this.root.visible = false; }

  private fire(mesh: Mesh<IcosahedronGeometry, PuffMaterial>, at: Vector3, seconds: number, radius: number, lasts: number) {
    const age = seconds / lasts;
    mesh.visible = age >= 0 && age < 1;
    if (!mesh.visible) return;
    const size = radius * (0.2 + 0.8 * easeOut(age));
    mesh.scale.setScalar(size);
    mesh.position.copy(at);
    mesh.position.y += size * 0.45 + age * 6;
    mesh.material.setOpacity(1 - age * age);
  }

  private column(seconds: number) {
    const { place, smoke, destroyed, target } = this, lasts = destroyed ? 5.5 : 1.6;
    for (let i = 0; i < puffs; i++) {
      // They leave one after another, so the column stays fed.
      const age = (seconds - (destroyed ? 0.25 + i * 0.09 : 0.02 * i)) / lasts;
      const going = age > 0 && age < 1, turn = scatter(i, 1) * 2 * Math.PI, out = scatter(i, 2);
      const spread = (destroyed ? 9 : 7) * out * easeOut(Math.max(0, age));
      const high = (destroyed ? 52 : 15) * (0.35 + 0.65 * scatter(i, 3)) * easeOut(Math.max(0, age));
      place.position.set(target.x + Math.cos(turn) * spread, target.y + 2 + high, target.z + Math.sin(turn) * spread);
      place.rotation.set(0, turn, 0);
      place.scale.setScalar(going ? (destroyed ? 5 : 2.5) + (destroyed ? 9 : 3) * easeOut(age) : 0);
      place.updateMatrix();
      smoke.setMatrixAt(i, place.matrix);
      smoke.setColorAt(i, this.left.setScalar(going ? 1 - age : 0));
    }
    smoke.instanceMatrix.needsUpdate = true;
    smoke.instanceColor!.needsUpdate = true;
  }

  private scatterPieces(seconds: number) {
    const { place, thrown, destroyed, target } = this;
    for (let i = 0; i < pieces; i++) {
      const turn = scatter(i, 4) * 2 * Math.PI, speed = (destroyed ? 15 : 8) * (0.4 + scatter(i, 5)), lift = (destroyed ? 20 : 13) * (0.5 + 0.6 * scatter(i, 6));
      const height = 1.5 + lift * seconds - gravity * seconds * seconds / 2, flying = height > 0;
      place.position.set(target.x + Math.cos(turn) * speed * seconds, target.y + height, target.z + Math.sin(turn) * speed * seconds);
      place.rotation.set(seconds * (4 + 6 * scatter(i, 7)), turn, seconds * 5);
      place.scale.setScalar(flying ? (destroyed ? 1.5 : 0.8) * (0.5 + scatter(i, 8)) : 0);
      place.updateMatrix();
      thrown.setMatrixAt(i, place.matrix);
    }
    thrown.instanceMatrix.needsUpdate = true;
  }
}
