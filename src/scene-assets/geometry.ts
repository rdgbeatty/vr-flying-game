import { BoxGeometry, Mesh, type Material, Object3D } from '@iwsdk/core';

export function box<T extends Material>(parent: Object3D, size: [number, number, number], material: T,
  position: [number, number, number], name = '') {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}
