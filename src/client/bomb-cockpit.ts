import {
  CanvasTexture, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3, type World,
} from '@iwsdk/core';
import { bombStick } from '../scene-assets/bomb-cockpit.scene-asset.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { gestureTargets } from './gesture-targets.ts';
import { GlideSet, seatPoint, type GlideHands } from './glide-set.ts';
import { handMaterial, type HandState } from './hand-state.ts';
import type { GlideState, LaunchFacts } from './scope-launch.ts';

// The inside of the glide bomb's nose, which the gunner sees with the optical link's goggles on
// ([ADR 85](../../docs/adr/85-gunner-stations.md)): the console's stick and button, and the goggles' handle over the window.

const upright = new Quaternion();

/** Brackets round the way the bomb flies, for its window and the console's screen. */
export function bombSight() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ink = canvas.getContext('2d')!;
  ink.beginPath();
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    ink.moveTo(256 + x * 56, 256 + y * 34);
    ink.lineTo(256 + x * 56, 256 + y * 55);
    ink.lineTo(256 + x * 35, 256 + y * 55);
  }
  ink.moveTo(247, 256);
  ink.lineTo(265, 256);
  ink.moveTo(256, 247);
  ink.lineTo(256, 265);
  ink.strokeStyle = '#07151e';
  ink.lineWidth = 5;
  ink.stroke();
  ink.strokeStyle = '#d3fff8';
  ink.lineWidth = 2.5;
  ink.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export class BombCockpit {
  /** Its origin is the eye, as a seat's is. */
  readonly root: Object3D;
  /** Where hands take the stick, press the button and take the goggles off, in its frame. */
  readonly grip = new Vector3();
  readonly fire = new Vector3();
  readonly handle = new Vector3();
  private readonly set: GlideSet;
  private readonly stand: Object3D;
  private readonly goggles: Object3D;
  private readonly visor: Mesh;
  private readonly visorMaterial;

  constructor(world: World | undefined, model: Object3D, sight: CanvasTexture) {
    const root = this.root = model;
    root.visible = false;
    this.set = new GlideSet(root, 'Bomb lamp');
    this.stand = root.getObjectByName('Bomb stick stand')!;
    this.visor = root.getObjectByName('Visor handle') as Mesh;
    this.visorMaterial = this.visor.material;
    const still = (node: Object3D) => Boolean(node.userData.lamp || node.userData.moving);
    const visor = this.goggles = root.getObjectByName('Visor')!;
    this.stand.userData.moving = true;
    mergeByMaterial(visor, (node) => node === this.visor || Boolean(node.userData.lamp));
    mergeByMaterial(this.stand, still);
    mergeByMaterial(root, still);
    // Far enough off to sit on the world rather than on the window.
    const far = 60, brackets = new Mesh(new PlaneGeometry(far * 0.9, far * 0.9), new MeshBasicMaterial({
      map: sight, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    }));
    brackets.name = 'Bomb sight';
    brackets.position.z = -far;
    brackets.renderOrder = 980;
    root.add(brackets);
    if (import.meta.env?.DEV) gestureTargets(root, (add) => {
      add('grip/bomb-stick', this.grip);
      add('trigger/bomb-fire', this.fire);
      add('grip/visor', this.handle);
    });
    world?.createTransformEntity(root);
  }

  hide() { this.root.visible = false; }

  /** Puts the cockpit round the eye at `position`. On desktop there are no goggles to take off, so no `handle` for them. */
  show(position: Vector3, orientation: Quaternion, handle: boolean) {
    this.root.visible = true;
    this.goggles.visible = handle;
    this.root.position.copy(position);
    this.root.quaternion.copy(orientation);
  }

  press() { this.set.press(); }

  /** `side` is 1 for a stick in the right hand. */
  update(dt: number, side: 1 | -1, steering: AimCommand, facts: LaunchFacts, state: GlideState, hands: GlideHands, visor: HandState) {
    this.stand.position.x = bombStick[0] * side;
    this.set.steer(steering, 0, upright);
    this.set.show(dt, side, facts, state, hands);
    this.visor.material = handMaterial(visor, this.visorMaterial);
    this.root.updateWorldMatrix(true, false);
    seatPoint(this.root, this.set.grip, this.grip);
    seatPoint(this.root, this.set.button, this.fire);
    seatPoint(this.root, this.visor, this.handle);
  }
}
