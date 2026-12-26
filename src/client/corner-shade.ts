import {
  AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DepthFormat, DepthTexture, HalfFloatType, Matrix4, Mesh, NearestFilter,
  type Object3D, OneFactor, OrthographicCamera, PlaneGeometry, Points, RGBAFormat, Scene, ShaderMaterial, UnsignedIntType, Vector3, WebGLRenderTarget,
  type WebGLRenderer,
} from '@iwsdk/core';
import { depthOnly } from './own-shadow.ts';

// Corners and gaps are darker than open places. This measures how much of the sky each corner of a model can see, once,
// on the graphics card: depth pictures from many directions, added up for every corner, then read back into the
// geometry's `closed` attribute. It runs a few directions a frame, so it never holds a frame up.

const picture = 512;
const width = 256;

export interface ShadeJob {
  /** Everything in the way, and where. */
  readonly parts: readonly Mesh[];
  /** The parts to shade. Their geometry needs a `closed` attribute. */
  readonly shaded: readonly Mesh[];
  readonly center: readonly [number, number, number];
  readonly radius: number;
  /** How many directions to look from: more is smoother, and slower. */
  readonly directions: number;
  /** Directions a frame. */
  readonly pace: number;
  /** Work in this object's frame: an aircraft in flight. Without it, the parts stand where they are. */
  readonly frame?: Object3D;
}

const gather = new ShaderMaterial({
  depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendEquation: AddEquation,
  blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
  uniforms: {
    uDepth: { value: null }, uToMap: { value: new Matrix4() }, uToward: { value: new Vector3() }, uFirst: { value: 0 },
    uSky: { value: 1 }, uRows: { value: 1 },
  },
  vertexShader: /* glsl */`
precision highp sampler2D;
uniform sampler2D uDepth;
uniform mat4 uToMap;
uniform vec3 uToward;
uniform int uFirst, uRows;
uniform float uSky;
flat varying vec2 vSeen;
void main() {
  int id = uFirst + gl_VertexID;
  vec3 n = normalize(mat3(modelMatrix) * normal), p = (modelMatrix * vec4(position, 1.0)).xyz + n * 0.012;
  vec3 at = (uToMap * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float facing = dot(n, uToward), depth = textureLod(uDepth, at.xy, 0.0).r;
  bool outside = any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0)));
  float open = outside || at.z - 0.0025 <= depth ? 1.0 : 0.0;
  vSeen = facing > 0.02 ? vec2(facing * open * uSky, facing) : vec2(0.0);
  gl_PointSize = 1.0;
  gl_Position = vec4((float(id % ${width}) + 0.5) / ${width}.0 * 2.0 - 1.0, (float(id / ${width}) + 0.5) / float(uRows) * 2.0 - 1.0, 0.0, 1.0);
}`,
  fragmentShader: 'flat varying vec2 vSeen; void main() { gl_FragColor = vec4(vSeen, 0.0, 1.0); }',
});

const settle = new ShaderMaterial({
  depthTest: false, depthWrite: false, uniforms: { uSum: { value: null } },
  vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */`
uniform highp sampler2D uSum;
void main() {
  highp vec2 s = texelFetch(uSum, ivec2(gl_FragCoord.xy), 0).rg;
  gl_FragColor = vec4(s.g > 0.0 ? 1.0 - s.r / s.g : 0.0);
}`,
});

/** One job under way. */
class Pass {
  readonly scene = new Scene();
  readonly dots = new Scene();
  readonly rows: number;
  readonly sum: WebGLRenderTarget;
  readonly shaded: { geometry: BufferGeometry; first: number; points: Points }[] = [];
  at = 0;

  constructor(readonly job: ShadeJob) {
    const inverse = new Matrix4(), placed = new Matrix4();
    if (job.frame) {
      job.frame.updateWorldMatrix(true, false);
      inverse.copy(job.frame.matrixWorld).invert();
    }
    const flatten = (mesh: Mesh) => {
      mesh.updateWorldMatrix(true, false);
      return placed.multiplyMatrices(inverse, mesh.matrixWorld);
    };
    this.scene.matrixWorldAutoUpdate = this.dots.matrixWorldAutoUpdate = false;
    for (const part of job.parts) {
      const proxy = new Mesh(part.geometry, depthOnly);
      proxy.matrixAutoUpdate = false;
      proxy.frustumCulled = false;
      proxy.matrixWorld.copy(flatten(part));
      this.scene.add(proxy);
    }
    let first = 0;
    for (const part of job.shaded) {
      const dots = new BufferGeometry(), { attributes } = part.geometry;
      dots.setAttribute('position', attributes.position);
      dots.setAttribute('normal', attributes.normal);
      const points = new Points(dots, gather);
      points.matrixAutoUpdate = false;
      points.frustumCulled = false;
      points.matrixWorld.copy(flatten(part));
      this.shaded.push({ geometry: part.geometry, first, points });
      first += attributes.position.count;
    }
    this.rows = Math.max(1, Math.ceil(first / width));
    this.sum = new WebGLRenderTarget(width, this.rows, { type: HalfFloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  }
}

export class CornerShade {
  private readonly depth = new WebGLRenderTarget(picture, picture, { depthTexture: new DepthTexture(picture, picture, UnsignedIntType) });
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly toward = new Vector3();
  private readonly quad = new Mesh(new PlaneGeometry(2, 2), settle);
  private readonly settling = new Scene();
  private readonly waiting: ShadeJob[] = [];
  private pass?: Pass;

  constructor() {
    const texture = this.depth.depthTexture!;
    texture.format = DepthFormat;
    texture.minFilter = texture.magFilter = NearestFilter;
    this.quad.frustumCulled = false;
    this.settling.add(this.quad);
    this.camera.matrixWorldAutoUpdate = false;
  }

  /** `first` puts the job ahead of the others and drops the one it replaces. */
  add(job: ShadeJob, first = false) {
    if (first) this.waiting.unshift(job);
    else this.waiting.push(job);
  }

  drop(job: ShadeJob | undefined) {
    if (!job) return;
    const at = this.waiting.indexOf(job);
    if (at >= 0) this.waiting.splice(at, 1);
    if (this.pass?.job === job) {
      this.pass.sum.dispose();
      this.pass = undefined;
    }
  }

  get busy() { return Boolean(this.pass || this.waiting.length); }

  /** A few directions' work. */
  update(renderer: WebGLRenderer) {
    if (!this.pass) {
      const job = this.waiting.shift();
      if (!job) return;
      this.pass = new Pass(job);
    }
    const { pass } = this, previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled, auto = renderer.autoClear, alpha = renderer.getClearAlpha();
    renderer.xr.enabled = false;
    renderer.autoClear = false;
    renderer.setClearAlpha(0);
    try {
      if (pass.at === 0) {
        renderer.setRenderTarget(pass.sum);
        renderer.clear();
      }
      const { directions, pace } = pass.job;
      for (let i = 0; i < pace && pass.at < directions; i++) this.look(renderer, pass, pass.at++);
      if (pass.at >= directions) {
        this.finish(renderer, pass);
        this.pass = undefined;
      }
    } finally {
      renderer.setRenderTarget(previous, face, level);
      renderer.xr.enabled = xr;
      renderer.autoClear = auto;
      renderer.setClearAlpha(alpha);
    }
  }

  private look(renderer: WebGLRenderer, pass: Pass, k: number) {
    const { camera, toward } = this, { center: [x, y, z], radius, directions } = pass.job;
    const up = 1 - 2 * (k + 0.5) / directions, r = Math.sqrt(1 - up * up), angle = k * 2.399963;
    toward.set(Math.cos(angle) * r, up, Math.sin(angle) * r);
    camera.left = camera.bottom = -radius;
    camera.right = camera.top = radius;
    camera.near = 0;
    camera.far = radius * 4;
    camera.updateProjectionMatrix();
    camera.up.set(0, Math.abs(up) > 0.9 ? 0 : 1, Math.abs(up) > 0.9 ? 1 : 0);
    camera.position.set(x, y, z);
    camera.lookAt(x - toward.x, y - toward.y, z - toward.z);
    camera.position.addScaledVector(toward, radius * 2);
    camera.updateMatrix();
    camera.matrixWorld.copy(camera.matrix);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    renderer.setRenderTarget(this.depth);
    renderer.clear();
    renderer.render(pass.scene, camera);
    const { uniforms } = gather;
    uniforms.uDepth.value = this.depth.depthTexture;
    uniforms.uToMap.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uniforms.uToward.value.copy(toward);
    uniforms.uSky.value = up > -0.15 ? 1 : 0.55;
    uniforms.uRows.value = pass.rows;
    renderer.setRenderTarget(pass.sum);
    for (const { points, first } of pass.shaded) {
      uniforms.uFirst.value = first;
      gather.uniformsNeedUpdate = true;
      pass.dots.clear();
      pass.dots.add(points);
      renderer.render(pass.dots, camera);
    }
  }

  private finish(renderer: WebGLRenderer, pass: Pass) {
    const result = new WebGLRenderTarget(width, pass.rows, { minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
    settle.uniforms.uSum.value = pass.sum.texture;
    renderer.setRenderTarget(result);
    renderer.render(this.settling, this.camera);
    const bytes = new Uint8Array(width * pass.rows * 4);
    void renderer.readRenderTargetPixelsAsync(result, 0, 0, width, pass.rows, bytes).then(() => {
      for (const { geometry, first } of pass.shaded) {
        const closed = geometry.getAttribute('closed') as BufferAttribute | undefined;
        if (!closed) continue;
        for (let i = 0; i < closed.count; i++) closed.setX(i, bytes[(first + i) * 4] / 255);
        closed.needsUpdate = true;
      }
    }).catch((error: unknown) => console.warn('Corner shading unavailable', error)).finally(() => {
      result.dispose();
      pass.sum.dispose();
      for (const { points } of pass.shaded) points.geometry.deleteAttribute('position').deleteAttribute('normal');
    });
  }
}
