import { Group, InstancedMesh, Matrix4, Sprite, SpriteMaterial, Vector3 } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { defenseCheckpoint, defenseExit, defenseObjective, payloadReady } from '../shared/missions/defense.ts';
import { maps } from '../shared/maps.ts';
import { mission } from '../shared/missions/catalog.ts';
import { instanceGeometry } from './theater-view.ts';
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

/** A friendly route asset drawn as a column of trucks. */
export class ConvoyView {
  readonly root = new Group();
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly trucks: InstancedMesh;
  private readonly placement = new Matrix4();
  private readonly cue = marker(7.4, 4.4, friendlyTeal);

  constructor(truck: Group) {
    this.root.name = 'Friendly convoy';
    this.root.visible = false;
    this.trucks = new InstancedMesh(instanceGeometry(truck), new PaintMaterial({ vertexColors: true }), 3);
    this.trucks.frustumCulled = false;
    this.cue.name = 'Friendly convoy marker';
    this.root.add(this.trucks, this.cue);
  }

  receive(snapshot: StrikeSnapshot, fresh: boolean, index = -1) {
    const asset = snapshot.theater?.assets?.[index];
    this.root.visible = Boolean(asset?.[0]);
    if (!asset?.[0]) return;
    const definition = mission(snapshot.activity);
    const route = definition.theater!.assets!.convoy.route!.route;
    const [start, next] = definition.theater!.routes[route];
    this.to.set(asset[1], asset[2], asset[3]);
    this.from.copy(fresh ? this.to : this.root.position);
    this.root.position.copy(this.from);
    const dx = fresh ? next[0] - start[0] : this.to.x - this.from.x;
    const dz = fresh ? next[2] - start[2] : this.to.z - this.from.z;
    if (dx * dx + dz * dz > 0.0001) this.trucks.rotation.y = Math.atan2(-dx, -dz);
    const terrain = maps[definition.map].terrain;
    const yaw = this.trucks.rotation.y;
    for (let i = 0; i < this.trucks.count; i++) {
      const spacing = i * 11;
      const x = this.to.x + Math.sin(yaw) * spacing, z = this.to.z + Math.cos(yaw) * spacing;
      this.trucks.setMatrixAt(i, this.placement.makeTranslation(0, terrain.heightAt(x, z) - this.to.y, spacing));
    }
    this.trucks.instanceMatrix.needsUpdate = true;
    this.cue.position.y = snapshot.activity === 'escort' ? 61 : 22;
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
export class AssetCue {
  readonly root = new Group();
  private readonly markers: { sprite: Sprite; from: Vector3; to: Vector3 }[] = [];

  constructor() {
    this.root.name = 'Friendly asset markers';
    this.root.visible = false;
  }

  receive(snapshot: StrikeSnapshot, fresh: boolean, convoyIndex = -1) {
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
      sprite.visible = Boolean(i !== convoyIndex && asset && asset[0] > 0);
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
