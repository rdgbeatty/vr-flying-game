import { MeshBasicMaterial, type Mesh } from '@iwsdk/core';
import { triggerPaint } from '../scene-assets/trigger.ts';

const lit = new MeshBasicMaterial({ color: 0xff5134, toneMapped: false });
const buttonOff = new MeshBasicMaterial({ color: 0x5a3a30 });

/**
 * Works a trigger beside a gunner's grip ([ADR 85](../../docs/adr/85-gunner-stations.md)): it swings toward the grip, which
 * is on its +X side for `side` 1, with the finger, and glows while a pull would launch.
 */
export function showTrigger(mesh: Mesh, side: 1 | -1, pulled: boolean, ready: boolean) {
  mesh.rotation.z = pulled ? side * 0.30 : 0;
  mesh.material = ready ? lit : triggerPaint;
}

/** Lights the button on top of a yoke grip while a press would launch a Seeker. */
export function showThumbButton(mesh: Mesh, ready: boolean) { mesh.material = ready ? lit : buttonOff; }
