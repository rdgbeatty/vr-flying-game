import {
  BufferAttribute, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  OctahedronGeometry, ShaderMaterial, type BufferGeometry, type Vector3,
} from '@iwsdk/core';
import { coastMapGlsl, coastMaps } from '../look/coast-ground.ts';
import { lookGlsl } from '../look/light.ts';
import { noiseTexture } from '../look/noise.ts';
import { treeCell, unpackTrees } from '../look/coast-trees.ts';

// Hollow Coast's woods: every tree from `public/coast/trees.bin` in square cells, one draw a cell. A cell shows 80, 20 or
// 8 triangles a tree by its distance, and trees thin out and sink away towards the last of them, so none pops.

/** Metres from the eye to a cell at which its trees change detail, and beyond which it is not drawn. */
const near = 260, middle = 1000, far = 2600;

function crown(geometry: BufferGeometry) {
  // Normals point out from the middle, so a handful of triangles shade like a round crown.
  const position = geometry.getAttribute('position');
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(position.array).map((v) => v * 2), 3));
  geometry.deleteAttribute('uv');
  return geometry;
}
const crowns = [new IcosahedronGeometry(0.5, 1), new IcosahedronGeometry(0.5, 0), new OctahedronGeometry(0.5, 0)].map(crown);

function treeMaterial() {
  const material = new ShaderMaterial({
    uniforms: { uNoise: { value: noiseTexture() }, uLight: coastMaps.light },
    vertexShader: lookGlsl + coastMapGlsl + /* glsl */`
attribute vec4 place;
attribute vec4 shape;
uniform sampler2D uLight;
varying vec3 vColor, vWorld;
varying vec4 vHaze;
varying float vNear;
void main() {
  // shape: height, width, roundness and a number of the tree's own.
  float up = position.y + 0.5, away = length(cameraPosition - place.xyz);
  // Far trees thin out, and the last ones sink into the ground.
  float keep = smoothstep(0.0, 0.12, 1.32 - away / ${far}.0 * 0.86 - shape.w);
  float taper = mix(1.25 * (1.0 - up * 0.85), 1.0, shape.z);
  float turn = shape.w * 40.0, c = cos(turn), s = sin(turn);
  vec3 p = vec3(position.x * taper * shape.y, (0.12 + up * 0.9) * shape.x * keep, position.z * taper * shape.y);
  p.xz = mat2(c, -s, s, c) * p.xz;
  vec3 n = normalize(normal / vec3(shape.y, shape.x, shape.y));
  n.xz = mat2(c, -s, s, c) * n.xz;
  vec4 world = modelMatrix * vec4(place.xyz + p, 1.0);
  vec4 light = textureLod(uLight, coastPlace(place.xz), 0.0);
  vec3 dark = mix(vec3(0.028, 0.078, 0.030), vec3(0.070, 0.150, 0.042), shape.z), pale = mix(vec3(0.070, 0.147, 0.054), vec3(0.212, 0.296, 0.080), shape.z);
  vec3 a = mix(dark, pale, shape.w * shape.w);
  float shade = 0.55 + 0.55 * smoothstep(-0.02, 1.0, up);
  vColor = a * shade * (SUN_COLOR * SUN_SHARE * max(dot(n, SUN) * 0.72 + 0.28, 0.0) * light.b + ambient(n, 0.36 + 0.64 * light.a));
  vHaze = hazeTo(world.xyz, cameraPosition);
  vNear = exp(-away / 260.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(place.xyz + p, 1.0);
}`,
    fragmentShader: lookGlsl + /* glsl */`
uniform sampler2D uNoise;
varying vec3 vColor, vWorld;
varying vec4 vHaze;
varying float vNear;
void main() {
  float leaf = texture2D(uNoise, vec2(vWorld.x * 0.8 + vWorld.z * 0.6, vWorld.y + vWorld.z * 0.3) / 13.0).r - 0.5;
  gl_FragColor = vec4(finish(mix(vColor * (1.0 + leaf * 1.3 * vNear), vHaze.rgb, vHaze.a)), 1.0);
}`,
  });
  material.name = 'Hollow Coast trees';
  return material;
}

interface Stand { mesh: Mesh<InstancedBufferGeometry>; details: InstancedBufferGeometry[]; x: number; y: number; z: number }

export class CoastWoods {
  readonly root = new Group();
  private readonly stands: Stand[] = [];

  constructor() { this.root.name = 'Woods'; }

  /** Plants the trees from the baked file. */
  plant(data: Uint8Array) {
    const material = treeMaterial();
    for (const { x, z, trees } of unpackTrees(data)) {
      const place = new Float32Array(trees.length * 4), shape = new Float32Array(trees.length * 4);
      let low = Infinity, high = -Infinity;
      trees.forEach((tree, i) => {
        low = Math.min(low, tree.y);
        high = Math.max(high, tree.y);

        const seed = Math.abs(Math.sin(tree.x * 12.9898 + tree.z * 78.233) * 43758.5453) % 1;
        place.set([tree.x, tree.y - 0.3, tree.z, 0], i * 4);
        shape.set([tree.height, tree.width, tree.round ? 1 : 0, seed], i * 4);
      });
      const placed = new InstancedBufferAttribute(place, 4), shaped = new InstancedBufferAttribute(shape, 4);
      const details = crowns.map((geometry) => {
        const stand = new InstancedBufferGeometry();
        stand.setAttribute('position', geometry.getAttribute('position'));
        stand.setAttribute('normal', geometry.getAttribute('normal'));
        stand.setAttribute('place', placed);
        stand.setAttribute('shape', shaped);
        stand.instanceCount = trees.length;
        const sphere = geometry.boundingSphere ?? (geometry.computeBoundingSphere(), geometry.boundingSphere!);
        stand.boundingSphere = sphere.clone();
        stand.boundingSphere.center.set(x, (low + high) / 2 + 8, z);
        stand.boundingSphere.radius = Math.hypot(treeCell * Math.SQRT1_2, (high - low) / 2 + 14);
        return stand;
      });
      const mesh = new Mesh(details[2], material);
      mesh.name = `Woods ${x},${z}`;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      this.root.add(mesh);
      this.stands.push({ mesh, details, x, y: (low + high) / 2, z });
    }
  }

  /** Shows the cells within reach of the eye, each at its own detail. Allocation-free. */
  update(eye: Vector3) {
    const half = treeCell / 2;
    for (const stand of this.stands) {
      const dx = Math.max(0, Math.abs(eye.x - stand.x) - half), dz = Math.max(0, Math.abs(eye.z - stand.z) - half);
      const distance = Math.hypot(dx, dz, Math.max(0, Math.abs(eye.y - stand.y) - 60));
      stand.mesh.visible = distance < far;
      if (stand.mesh.visible) stand.mesh.geometry = stand.details[distance < near ? 0 : distance < middle ? 1 : 2];
    }
  }
}
