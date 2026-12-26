import {
  BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix3, Mesh, Object3D, Vector3,
} from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import type { MissionTarget } from '../shared/missions/catalog.ts';
import type { TheaterData, UnitKind } from '../shared/missions/theater/types.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';

/** What draws a unit: its kind's model, or the model it names. */
export type UnitModel = UnitKind | NonNullable<MissionTarget['model']>;

/** Bake the existing colored model parts into one vertex-colored draw per kind. */
export function instanceGeometry(prototype: Group) {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], turn = new Matrix3(), facing = new Vector3();
  prototype.updateMatrixWorld(true);
  const vertex = new Vector3();
  prototype.traverse(part => {
    if (!(part instanceof Mesh)) return;
    const geometry = part.geometry, normal = geometry.getAttribute('normal');
    turn.getNormalMatrix(part.matrixWorld);
    const attribute = geometry.getAttribute('position');
    const color: Color = part.material.color;
    for (let i = 0; i < (geometry.index?.count ?? attribute.count); i++) {
      const corner = geometry.index?.getX(i) ?? i;
      vertex.fromBufferAttribute(attribute, corner).applyMatrix4(part.matrixWorld);
      facing.fromBufferAttribute(normal, corner).applyMatrix3(turn).normalize();
      positions.push(vertex.x, vertex.y, vertex.z);
      normals.push(facing.x, facing.y, facing.z);
      colors.push(color.r, color.g, color.b);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

export class TheaterView {
  readonly root = new Group();
  private readonly placement = new Object3D();
  private readonly batches;
  private readonly slots;
  private readonly live = new Color(0xffffff);
  private readonly wreck = new Color(0x45403c);
  private readonly locked = new Color(0x71ffff);

  constructor(data: TheaterData, prototypes: Record<UnitModel, Group>) {
    this.root.name = 'Theater units';
    const material = new PaintMaterial({ vertexColors: true, gloss: 0.25 });
    const kinds = Object.keys(prototypes) as UnitModel[];
    const byKind = new Map<UnitModel, InstancedMesh>();
    for (const kind of kinds) {
      const capacity = data.units.filter(unit => (unit.model ?? unit.kind) === kind).length;
      if (!capacity) continue;
      const batch = new InstancedMesh(instanceGeometry(prototypes[kind]), material, capacity);
      batch.name = 'Theater ' + kind;
      batch.frustumCulled = false;
      batch.count = 0;
      this.root.add(batch);
      byKind.set(kind, batch);
    }
    this.batches = [...byKind.values()];
    this.slots = data.units.map(({ kind, model, behavior }) => ({ batch: byKind.get(model ?? kind)!, index: -1, from: new Vector3(),
      position: new Vector3(), to: new Vector3(), yaw: 0, moving: behavior.kind !== 'hold' && behavior.kind !== 'aa' }));
  }

  targetPosition(index: number): Vector3 { return this.slots[index].position; }

  dispose() {
    for (const batch of this.batches) { batch.dispose(); batch.geometry.dispose(); }
    (this.batches[0]?.material as PaintMaterial | undefined)?.dispose();
    this.root.removeFromParent();
  }

  receive(snapshot: StrikeSnapshot, fresh: boolean, designation?: string | null) {
    for (const batch of this.batches) batch.count = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const target = snapshot.targets[i];
      const visible = slot.index >= 0;
      slot.index = -1;
      if (!target.active) continue;
      slot.index = slot.batch.count++;
      slot.to.set(...target.position!);
      slot.from.copy(fresh || !visible ? slot.to : slot.position);
      const dx = slot.to.x - slot.from.x, dz = slot.to.z - slot.from.z;
      if (dx * dx + dz * dz > 0.0001) slot.yaw = Math.atan2(-dx, -dz);
      else if (fresh || !visible) slot.yaw = 0;
      slot.batch.setColorAt(slot.index, !target.health ? this.wreck : designation === target.id ? this.locked : this.live);
    }
    for (const batch of this.batches) {
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
      batch.visible = batch.count > 0;
    }
    this.render(0, true);
  }

  render(blend: number, all = false) {
    for (const slot of this.slots) {
      if (slot.index < 0 || (!all && !slot.moving)) continue;
      slot.position.lerpVectors(slot.from, slot.to, blend);
      this.placement.position.copy(slot.position);
      this.placement.rotation.y = slot.yaw;
      this.placement.updateMatrix();
      slot.batch.setMatrixAt(slot.index, this.placement.matrix);
      slot.batch.instanceMatrix.needsUpdate = true;
    }
  }
}
