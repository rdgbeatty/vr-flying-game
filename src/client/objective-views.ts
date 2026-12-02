import { Group, Sprite, SpriteMaterial, Vector3 } from '@iwsdk/core';
import { defenseCheckpoint, defenseExit, defenseObjective, payloadReady } from '../shared/missions/defense.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';

// World cues for objectives with their own state: the escorted convoy and the bomber's navigation gates.

export const cueGold = 0xffcf76;
export const cueReady = 0x9ff4c4;
const friendlyTeal = 0x69e2d5;

export function marker(width: number, height: number, color: number, rotation = 0) {
  const sprite = new Sprite(new SpriteMaterial({ color, rotation, toneMapped: false }));
  sprite.scale.set(width, height, 1);
  return sprite;
}

export interface ObjectiveView {
  /** Applies a new snapshot. `fresh` is true for a new run. */
  receive(snapshot: StrikeSnapshot, fresh: boolean, flight: AircraftSnapshot | undefined, observer: boolean): void;
  /** Interpolates between snapshots; `blend` runs from 0 to 1. */
  render(blend: number): void;
  hide(): void;
}

/** The friendly convoy and its marker. */
export class ConvoyView implements ObjectiveView {
  readonly root = new Group();
  private readonly from = new Vector3();
  private readonly to = new Vector3();

  constructor(trucks: Group[], markerHeight: number) {
    this.root.name = 'Friendly convoy';
    this.root.visible = false;
    trucks.forEach((truck, index) => {
      truck.position.set(0, 0, index * 11);
      this.root.add(truck);
    });
    const friendly = marker(7.4, 4.4, friendlyTeal);
    friendly.name = 'Friendly convoy marker';
    friendly.position.set(0, markerHeight, 11);
    this.root.add(friendly);
  }

  receive(snapshot: StrikeSnapshot, fresh: boolean) {
    this.root.visible = Boolean(snapshot.convoy);
    if (!snapshot.convoy) return;
    this.to.set(...snapshot.convoy.position);
    this.from.copy(fresh ? this.to : this.root.position);
    this.root.position.copy(this.from);
  }

  render(blend: number) {
    if (this.root.visible) this.root.position.lerpVectors(this.from, this.to, blend);
  }

  hide() { this.root.visible = false; }
}

/** The bomber's next gate, which turns green when the payload can drop. */
export class DefenseCue implements ObjectiveView {
  readonly root = marker(16, 11, friendlyTeal);
  /** The pilot is inside the payload release window. */
  dropReady = false;

  constructor() {
    this.root.name = 'Sortie navigation marker';
    this.root.visible = false;
  }

  receive(snapshot: StrikeSnapshot, _fresh: boolean, flight: AircraftSnapshot | undefined, observer: boolean) {
    const stage = snapshot.defense?.stage;
    this.root.visible = stage === 'checkpoint' || stage === 'payload' || stage === 'exit';
    if (stage === 'checkpoint') this.root.position.set(...defenseCheckpoint);
    if (stage === 'payload') this.root.position.set(defenseObjective[0], defenseCheckpoint[1], defenseObjective[2]);
    if (stage === 'exit') this.root.position.set(...defenseExit);
    this.dropReady = Boolean(snapshot.defense && flight && !observer && stage === 'payload' && payloadReady(flight.position));
    this.root.material.color.setHex(this.dropReady ? cueReady : friendlyTeal);
  }

  render() {}

  hide() {
    this.root.visible = false;
    this.dropReady = false;
  }
}

const assetMarkerHeight = 22;

/** A teal marker above each friendly theater asset, moving with route assets. Lost assets lose their marker. */
export class AssetCue implements ObjectiveView {
  readonly root = new Group();
  private readonly markers: { sprite: Sprite; from: Vector3; to: Vector3 }[] = [];

  constructor() {
    this.root.name = 'Friendly asset markers';
    this.root.visible = false;
  }

  receive(snapshot: StrikeSnapshot, fresh: boolean) {
    const assets = snapshot.theater?.assets;
    this.root.visible = Boolean(assets?.length);
    if (!assets) return;
    while (this.markers.length < assets.length) {
      const sprite = marker(9, 5.4, friendlyTeal);
      sprite.name = 'Friendly asset marker';
      sprite.visible = false;
      this.root.add(sprite);
      this.markers.push({ sprite, from: new Vector3(), to: new Vector3() });
    }
    for (let i = 0; i < this.markers.length; i++) {
      const { sprite, from, to } = this.markers[i];
      const asset = assets[i];
      const wasVisible = sprite.visible;
      sprite.visible = Boolean(asset && asset[0] > 0);
      if (!asset || !sprite.visible) continue;
      to.set(asset[1], asset[2] + assetMarkerHeight, asset[3]);
      from.copy(fresh || !wasVisible ? to : sprite.position);
      sprite.position.copy(from);
    }
  }

  render(blend: number) {
    if (!this.root.visible) return;
    for (const { sprite, from, to } of this.markers) if (sprite.visible) sprite.position.lerpVectors(from, to, blend);
  }

  hide() { this.root.visible = false; }
}
