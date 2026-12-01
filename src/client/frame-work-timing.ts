import type { FrameCost, HeadsetFrameWork } from '../shared/protocol.ts';

const gpuSampleInterval = 8;

class FrameCosts {
  private readonly values = new Float32Array(9000);
  private count = 0;

  add(ms: number) {
    if (this.count < this.values.length) this.values[this.count++] = ms;
  }

  summary(): FrameCost | null {
    if (!this.count) return null;
    const values = this.values.subarray(0, this.count).sort();
    const round = (ms: number) => Math.round(ms * 100) / 100;
    return {
      samples: this.count,
      p50Ms: round(values[Math.ceil(this.count * 0.50) - 1]),
      p95Ms: round(values[Math.ceil(this.count * 0.95) - 1]),
      peakMs: round(values[this.count - 1]),
    };
  }

  clear() { this.count = 0; }
}

interface GpuTimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export class FrameWorkTiming {
  enabled = false;
  readonly cpuUpdate = new FrameCosts();
  readonly cpuRender = new FrameCosts();
  private readonly gpuRender = new FrameCosts();
  private gl: WebGL2RenderingContext | undefined;
  private gpu: GpuTimerExtension | null | undefined;
  private query: WebGLQuery | null = null;
  private pending = false;
  private pendingInWindow = false;
  private framesUntilQuery = 0;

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
      if (gl.getParameter(gpu.GPU_DISJOINT_EXT)) this.pendingInWindow = false;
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

  summary(): HeadsetFrameWork | undefined {
    const cpuUpdate = this.cpuUpdate.summary();
    const cpuRender = this.cpuRender.summary();
    if (cpuUpdate && cpuRender) return { cpuUpdate, cpuRender, gpuRender: this.gpuRender.summary() };
  }

  clear() {
    this.cpuUpdate.clear();
    this.cpuRender.clear();
    this.gpuRender.clear();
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
