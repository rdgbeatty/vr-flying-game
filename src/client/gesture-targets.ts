import { Vector3, type Object3D, type World } from '@iwsdk/core';
import type { ResolvedTarget, TargetResolver, XRDevice } from 'iwer';

// The SDK discovers its own interactables. Our canvas tiles, ray boxes and levers
// use custom hit tests. Read their live geometry only when the emulator asks.
type Add = (name: string, at?: Vector3, normal?: Vector3) => void;
type Read = (add: Add) => void;
const readers = new WeakMap<Object3D, Read[]>();

/** Points and outward normals are local to the object. Some objects have several targets. */
export function gestureTargets(node: Object3D, read: Read) {
  const entries = readers.get(node) ?? [];
  entries.push(read);
  readers.set(node, entries);
}

export function installGestureTargets(world: World) {
  const device = Reflect.get(window, 'IWER_DEVICE') as XRDevice | undefined;
  if (!device || Reflect.get(window, 'IWER_NATIVE_OVERRIDE')) return;
  const original = Reflect.get(window, 'FRAMEWORK_MCP_RUNTIME')?.targetResolver as TargetResolver | undefined;
  const targets = () => {
    const result: (ResolvedTarget & { name: string })[] = [];
    if (!world.session) return result;
    world.player.updateWorldMatrix(true, false);
    const toOrigin = world.player.matrixWorld.clone().invert();
    world.scene.traverseVisible(node => {
      const entries = readers.get(node);
      if (!entries) return;
      node.updateWorldMatrix(true, false);
      const matrix = toOrigin.clone().multiply(node.matrixWorld);
      for (const read of entries) read((name, at, normal) => {
        const position = (at?.clone() ?? new Vector3()).applyMatrix4(matrix);
        result.push({ name, position, normal: normal?.clone().transformDirection(matrix) });
      });
    });
    return result;
  };
  device.remote.setTargetResolver({
    list: () => [...targets(), ...original?.list?.() ?? []],
    resolve(target, context) {
      const name = typeof target === 'string' ? target : target.name;
      return targets().find(entry => entry.name === name) ?? original?.resolve(target, context) ?? null;
    },
  });
  world.addCleanup(() => device.remote.setTargetResolver(original ?? null));
}
