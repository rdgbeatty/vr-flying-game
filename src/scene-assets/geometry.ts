import { BoxGeometry, Mesh, MeshBasicMaterial, Object3D } from '@iwsdk/core';

export function box(parent: Object3D, size: [number, number, number], material: MeshBasicMaterial,
  position: [number, number, number], name = '') {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}
