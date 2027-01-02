import type { Mesh, Object3D } from '@iwsdk/core';
import { triggerLit, triggerPaint, triggerRise, type TriggerWord, wordDark, wordLit } from '../scene-assets/trigger.ts';

/** How quickly the finger takes a lever down, and how quickly it stands up, per second. */
const pullRate = 45, riseRate = 14;
/** How often a lever jumps under the finger while guns fire, a second, and how far up, as a share of its rise. */
const chatters = 6, chatter = 0.4;

/**
 * The red lever on top of a grip ([ADR 106](../../docs/adr/106-triggers-stand-up.md)). It stands up and lights while a pull would
 * fire, and the finger pulls it flat.
 */
export class FireTrigger {
  /** From 0, flat, to 1, standing. */
  up = 0;
  private readonly lever: Object3D;
  private readonly red: Mesh;
  private readonly words: readonly { readonly word: TriggerWord; readonly sign: Mesh }[];
  private lit = false;
  private firing = 0;

  constructor(model: Object3D, name: string) {
    this.lever = model.getObjectByName(name)!;
    this.red = this.lever.getObjectByName('Trigger lever') as Mesh;
    const words: { word: TriggerWord; sign: Mesh }[] = [];
    for (const child of this.lever.children) {
      if (child.name.startsWith('Trigger word ')) words.push({ word: child.name.slice(13) as TriggerWord, sign: child as Mesh });
    }
    this.words = words;
  }

  /** `fires` is what its word says, and `automatic` that it goes on firing while it is held. */
  show(dt: number, pulled: boolean, ready: boolean, fires: TriggerWord, automatic = false) {
    this.firing = pulled && ready && automatic ? this.firing + dt : 0;
    const goal = !ready ? 0 : pulled ? chatter / 2 * (1 - Math.cos(this.firing * chatters * Math.PI * 2)) : 1;
    this.up += (goal - this.up) * (1 - Math.exp(-(pulled || !ready ? pullRate : riseRate) * dt));
    this.lever.rotation.x = triggerRise * this.up;
    for (const { word, sign } of this.words) sign.visible = word === fires;
    if (ready === this.lit) return;
    this.lit = ready;
    this.red.material = ready ? triggerLit : triggerPaint;
    for (const { sign } of this.words) sign.material = ready ? wordLit : wordDark;
  }
}
