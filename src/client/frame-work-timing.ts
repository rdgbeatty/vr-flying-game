import type { FrameCost, FrameCount, GpuTimerStatus, HeadsetFrameWork, HeadsetScene } from '../shared/protocol.ts';

const gpuSampleInterval = 8;
const maxFrames = 9000;

class FrameCosts {
  private readonly values = new Float32Array(maxFrames);
  private count = 0;

  add(value: number) {
    if (this.count < this.values.length) this.values[this.count++] = value;
  }

  get samples() { return this.count; }

  /** The sorted samples, or null when there are none. Sorting reorders the stored values in place. */
  private sorted() {
    return this.count ? this.values.subarray(0, this.count).sort() : null;
  }

  private rank(values: Float32Array, fraction: number) {
    return values[Math.ceil(this.count * fraction) - 1];
  }

  summary(): FrameCost | null {
    const values = this.sorted();
    if (!values) return null;
    const round = (ms: number) => Math.round(ms * 100) / 100;
    return {
      samples: this.count,
      p50Ms: round(this.rank(values, 0.50)),
      p95Ms: round(this.rank(values, 0.95)),
      peakMs: round(values[this.count - 1]),
    };
  }

  counts(): FrameCount | null {
    const values = this.sorted();
    if (!values) return null;
    return {
      p50: Math.round(this.rank(values, 0.50)),
      p95: Math.round(this.rank(values, 0.95)),
      peak: Math.round(values[this.count - 1]),
    };
  }

  clear() { this.count = 0; }
}

interface GpuTimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

type CountedCall = 'texImage2D' | 'texSubImage2D' | 'texImage3D' | 'texSubImage3D' | 'compressedTexImage2D' |
  'compressedTexSubImage2D' | 'copyTexImage2D' | 'copyTexSubImage2D' | 'linkProgram';
const uploadCalls: CountedCall[] = ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D',
  'compressedTexImage2D', 'compressedTexSubImage2D', 'copyTexImage2D', 'copyTexSubImage2D'];

/** What the renderer reports for the pass that just finished. */
export interface RenderPassInfo {
  calls: number;
  triangles: number;
}

export class FrameWorkTiming {
  enabled = false;
  readonly cpuUpdate = new FrameCosts();
  readonly cpuRender = new FrameCosts();
  private readonly gpuRender = new FrameCosts();
  private readonly drawCalls = new FrameCosts();
  private readonly triangles = new FrameCosts();
  private frameCalls = 0;
  private frameTriangles = 0;
  private uploads = 0;
  private programs = 0;
  private gpuDisjoint = 0;
  private gl: WebGL2RenderingContext | undefined;
  private gpu: GpuTimerExtension | null | undefined;
  private query: WebGLQuery | null = null;
  private pending = false;
  private pendingInWindow = false;
  private framesUntilQuery = 0;
  private counted: WebGLRenderingContext | WebGL2RenderingContext | undefined;
  private readonly originals = new Map<CountedCall, unknown>();

  /** Count texture uploads and shader program links on the context. Call `detach` to restore it. */
  attach(context: WebGLRenderingContext | WebGL2RenderingContext) {
    if (this.counted) return;
    this.counted = context;
    const target = context as unknown as Record<CountedCall, (...args: unknown[]) => unknown>;
    for (const name of [...uploadCalls, 'linkProgram'] as CountedCall[]) {
      const original = target[name];
      if (typeof original !== 'function') continue;
      this.originals.set(name, Object.prototype.hasOwnProperty.call(context, name) ? original : undefined);
      const timing = this;
      const upload = name !== 'linkProgram';
      target[name] = function (this: unknown) {
        if (upload) timing.uploads++;
        else timing.programs++;
        // eslint-disable-next-line prefer-rest-params
        return original.apply(this, arguments as unknown as unknown[]);
      };
    }
  }

  detach() {
    const context = this.counted as unknown as Record<string, unknown> | undefined;
    if (!context) return;
    for (const [name, own] of this.originals) {
      if (own === undefined) delete context[name];
      else context[name] = own;
    }
    this.originals.clear();
    this.counted = undefined;
  }

  /** Add one render pass to the current frame's draw calls and triangles. */
  addPass(info: RenderPassInfo) {
    this.frameCalls += info.calls;
    this.frameTriangles += info.triangles;
  }

  /** Close the frame's pass totals. The main view's pass ends the frame. */
  endFrame() {
    this.drawCalls.add(this.frameCalls);
    this.triangles.add(this.frameTriangles);
    this.frameCalls = this.frameTriangles = 0;
  }

  beginGpu(context: WebGLRenderingContext | WebGL2RenderingContext) {
    if (this.gpu === undefined) {
      this.gpu = 'beginQuery' in context ? context.getExtension('EXT_disjoint_timer_query_webgl2') : null;
      if (this.gpu && 'beginQuery' in context) {
        this.gl = context;
        this.query = context.createQuery();
      }
    }
    const { gl, gpu, query } = this;
    if (!gl || !gpu || !query || this.framesUntilQuery-- > 0) return false;
    this.framesUntilQuery = gpuSampleInterval - 1;
    if (this.pending) {
      if (gl.getParameter(gpu.GPU_DISJOINT_EXT)) {
        if (this.pendingInWindow) this.gpuDisjoint++;
        this.pendingInWindow = false;
      }
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return false;
      if (this.pendingInWindow) {
        const ns: number = gl.getQueryParameter(query, gl.QUERY_RESULT);
        if (Number.isFinite(ns) && ns >= 0) this.gpuRender.add(ns / 1e6);
      }
      this.pending = false;
    }
    if (gl.getQuery(gpu.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return false;
    gl.beginQuery(gpu.TIME_ELAPSED_EXT, query);
    return true;
  }

  endGpu() {
    this.gl!.endQuery(this.gpu!.TIME_ELAPSED_EXT);
    this.pending = this.pendingInWindow = true;
  }

  /** Why the window has GPU times or not, once the main view has rendered. */
  private gpuStatus(): GpuTimerStatus | undefined {
    if (this.gpu === undefined) return undefined;
    if (this.gpu === null) return 'unsupported';
    if (this.gpuRender.samples) return 'ok';
    return this.gpuDisjoint ? 'disjoint' : 'pending';
  }

  summary(): HeadsetFrameWork | undefined {
    const cpuUpdate = this.cpuUpdate.summary();
    const cpuRender = this.cpuRender.summary();
    if (!cpuUpdate || !cpuRender) return;
    const work: HeadsetFrameWork = { cpuUpdate, cpuRender, gpuRender: this.gpuRender.summary() };
    const gpuTimer = this.gpuStatus();
    if (gpuTimer) work.gpuTimer = gpuTimer;
    const drawCalls = this.drawCalls.counts();
    const triangles = this.triangles.counts();
    if (drawCalls && triangles) {
      const scene: HeadsetScene = { drawCalls, triangles, textureUploads: this.uploads, programLinks: this.programs };
      work.scene = scene;
    }
    return work;
  }

  clear() {
    this.cpuUpdate.clear();
    this.cpuRender.clear();
    this.gpuRender.clear();
    this.drawCalls.clear();
    this.triangles.clear();
    this.frameCalls = this.frameTriangles = this.uploads = this.programs = this.gpuDisjoint = 0;
    this.pendingInWindow = false;
  }

  disposeGpu() {
    if (this.query) this.gl?.deleteQuery(this.query);
    this.gl = this.gpu = undefined;
    this.query = null;
    this.pending = this.pendingInWindow = false;
    this.framesUntilQuery = 0;
  }
}
