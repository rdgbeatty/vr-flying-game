import { MeshBasicMaterial, type Mesh } from '@iwsdk/core';
import { triggerPaint } from '../scene-assets/trigger.ts';

const lit = new MeshBasicMaterial({ color: 0xff5134, toneMapped: false });

/**
 * Works a trigger beside a gunner's grip ([ADR 85](../../docs/adr/85-gunner-stations.md)): it swings toward the grip, which
 * is on its +X side for `side` 1, with the finger, and glows while a pull would launch.
 */
export function showTrigger(mesh: Mesh, side: 1 | -1, pulled: boolean, ready: boolean) {
  mesh.rotation.z = pulled ? side * 0.30 : 0;
  mesh.material = ready ? lit : triggerPaint;
}
