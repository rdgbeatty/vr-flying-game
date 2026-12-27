import {
  BufferAttribute, ConeGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  OctahedronGeometry, ShaderMaterial, Vector3, type BufferGeometry,
} from '@iwsdk/core';
import { coastMapGlsl, coastMaps } from '../look/coast-ground.ts';
import { lookGlsl } from '../look/light.ts';
import { noiseTexture } from '../look/noise.ts';
import { treeCell, unpackTrees } from '../look/coast-trees.ts';

// Hollow Coast's woods: every tree from `public/coast/trees.bin` in square cells, one draw a cell. A cell shows 15, 8 or 4
// triangles a tree by its distance, and trees thin out and sink away towards the last of them, so none pops. The few
// trees round the eye are drawn again at full detail over their plainer selves, which fit inside.

/** Metres from the eye to a cell at which its trees change detail, and beyond which it is not drawn. */
const middle = 450, distant = 1200, far = 2600;
/** Metres round the eye with full detail, and the most trees that get it. */
const close = 140, closest = 480;
/** The share of trees still standing at a distance: every tree has a number from 0 to 1, and those above this are gone. */
const thinning = 1.0, full = 1.32;

/** A crown without the faces underneath, which nobody sees. */
function crown(shape: BufferGeometry) {
  const geometry = shape.index ? shape.toNonIndexed() : shape, position = geometry.getAttribute('position'), kept: number[] = [];
  for (let i = 0; i < position.count; i += 3) {
    const low = [0, 1, 2].filter((k) => position.getY(i + k) < -0.15).length;
    if (low < 3) for (let k = 0; k < 3; k++) kept.push(position.getX(i + k), position.getY(i + k), position.getZ(i + k));
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(kept), 3));
  // Normals point out from the middle, so a handful of triangles shade like a round crown.
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(kept.map((v) => v * 2)), 3));
  geometry.deleteAttribute('uv');
  geometry.computeBoundingSphere();
  return geometry;
}
const fullCrown = crown(new IcosahedronGeometry(0.5, 1));
const crowns = [new IcosahedronGeometry(0.5, 0), new OctahedronGeometry(0.5, 0), new ConeGeometry(0.62, 0.9, 4, 1, true)].map(crown);

function standOf(geometry: BufferGeometry, place: InstancedBufferAttribute, shape: InstancedBufferAttribute) {
  const stand = new InstancedBufferGeometry();
  stand.setAttribute('position', geometry.getAttribute('position'));
  stand.setAttribute('normal', geometry.getAttribute('normal'));
  stand.setAttribute('place', place);
  stand.setAttribute('shape', shape);
  return stand;
}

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
  float keep = smoothstep(0.0, 0.12, ${full} - away / ${far}.0 * ${thinning.toFixed(2)} - shape.w);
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

interface Stand {
  mesh: Mesh<InstancedBufferGeometry>;
  details: InstancedBufferGeometry[];
  /** Four numbers a tree, in the order of the last of them. */
  place: Float32Array;
  shape: Float32Array;
  x: number; y: number; z: number;
}

export class CoastWoods {
  readonly root = new Group();
  private readonly stands: Stand[] = [];
  private readonly near;
  private readonly gathered = new Vector3(Infinity, 0, 0);

  constructor() {
    this.root.name = 'Woods';
    const place = new InstancedBufferAttribute(new Float32Array(closest * 4), 4).setUsage(DynamicDrawUsage);
    const shape = new InstancedBufferAttribute(new Float32Array(closest * 4), 4).setUsage(DynamicDrawUsage);
    this.near = new Mesh(standOf(fullCrown, place, shape), treeMaterial());
    this.near.name = 'Woods close by';
    this.near.geometry.instanceCount = 0;
    this.near.frustumCulled = false;
    this.near.matrixAutoUpdate = false;
    this.root.add(this.near);
  }

  /** Plants the trees from the baked file. */
  plant(data: Uint8Array) {
    for (const { x, z, trees } of unpackTrees(data)) {
      const place = new Float32Array(trees.length * 4), shape = new Float32Array(trees.length * 4);
      let low = Infinity, high = -Infinity;
      const numbered = trees.map((tree) => ({ tree, seed: Math.abs(Math.sin(tree.x * 12.9898 + tree.z * 78.233) * 43758.5453) % 1 }));
      numbered.sort((a, b) => a.seed - b.seed);
      numbered.forEach(({ tree, seed }, i) => {
        low = Math.min(low, tree.y);
        high = Math.max(high, tree.y);
        place.set([tree.x, tree.y - 0.3, tree.z, 0], i * 4);
        shape.set([tree.height, tree.width, tree.round ? 1 : 0, seed], i * 4);
      });
      const placed = new InstancedBufferAttribute(place, 4), shaped = new InstancedBufferAttribute(shape, 4);
      const details = crowns.map((geometry) => {
        const stand = standOf(geometry, placed, shaped);
        stand.boundingSphere = geometry.boundingSphere!.clone();
        stand.boundingSphere.center.set(x, (low + high) / 2 + 8, z);
        stand.boundingSphere.radius = Math.hypot(treeCell * Math.SQRT1_2, (high - low) / 2 + 14);
        return stand;
      });
      const mesh = new Mesh(details[2], this.near.material);
      mesh.name = `Woods ${x},${z}`;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      this.root.add(mesh);
      this.stands.push({ mesh, details, place, shape, x, y: (low + high) / 2, z });
    }
  }

  /** Shows the cells within reach of the eye, each at its own detail. Allocation-free. */
  update(eye: Vector3) {
    for (const stand of this.stands) {
      const squared = awaySquared(stand, eye), { mesh } = stand;
      mesh.visible = squared < far * far;
      if (!mesh.visible) continue;
      const distance = Math.sqrt(squared);
      mesh.geometry = stand.details[distance < middle ? 0 : distance < distant ? 1 : 2];
      mesh.geometry.instanceCount = standing(stand.shape, full - distance / far * thinning);
    }
    if (eye.distanceToSquared(this.gathered) > 12 * 12) this.gather(eye);
  }

  /** Finds the trees that deserve full detail. */
  private gather(eye: Vector3) {
    if (!this.stands.length) return;
    this.gathered.copy(eye);
    const { geometry } = this.near, place = geometry.getAttribute('place'), shape = geometry.getAttribute('shape');
    let count = 0;
    for (const stand of this.stands) {
      if (awaySquared(stand, eye) > close * close) continue;
      for (let i = 0; i < stand.place.length && count < closest; i += 4) {
        const dx = stand.place[i] - eye.x, dy = stand.place[i + 1] - eye.y, dz = stand.place[i + 2] - eye.z;
        if (dx * dx + dy * dy + dz * dz > close * close) continue;
        for (let k = 0; k < 4; k++) {
          place.array[count * 4 + k] = stand.place[i + k];
          shape.array[count * 4 + k] = stand.shape[i + k];
        }
        count++;
      }
    }
    geometry.instanceCount = count;
    this.near.visible = count > 0;
    if (count) place.needsUpdate = shape.needsUpdate = true;
  }
}

/** The square of the metres from the eye to the nearest edge of a cell, counting height above its trees. */
function awaySquared({ x, y, z }: Stand, eye: Vector3) {
  const half = treeCell / 2;
  const dx = Math.max(0, Math.abs(eye.x - x) - half), dz = Math.max(0, Math.abs(eye.z - z) - half);
  const dy = Math.max(0, Math.abs(eye.y - y) - 60);
  return dx * dx + dy * dy + dz * dz;
}

/** How many of a cell's trees have a number below `limit`. */
function standing(shape: Float32Array, limit: number) {
  let low = 0, high = shape.length / 4;
  while (low < high) {
    const middle = low + high >> 1;
    if (shape[middle * 4 + 3] < limit) low = middle + 1;
    else high = middle;
  }
  return low;
}
