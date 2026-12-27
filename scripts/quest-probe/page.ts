import { Mesh, PlaneGeometry, ShaderMaterial, World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { startGame } from '../../src/client/game.ts';
import '../../src/client/style.css';
import type { Heartbeat } from './measure.ts';

const build = new URL(location.href).searchParams.get('probe');
if (build && /^[a-f0-9-]{36}$/.test(build)) {
  const endpoint = '/__probe/' + build;
  const send = (data: Heartbeat | { build: string; error: string }) => fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    signal: AbortSignal.timeout(3000),
  });
  void run(build, endpoint, send).catch(error => {
    console.error(error);
    return send({ build, error: 'Game or shader initialization failed' });
  });
}

async function run(build: string, endpoint: string, send: (b: Heartbeat) => Promise<Response>) {
  const surface = document.getElementById('scene-container')!;
  const world = await World.create(surface, projectOptions);
  const { default: job } = await import(/* @vite-ignore */ endpoint + '.js');
  if (job.build !== build) throw new Error('Wrong workload');
  if (job.profile) {
    const { defaultCockpitSettings } = await import('../../src/client/settings.ts');
    Object.assign(defaultCockpitSettings, job.profile);
  }
  const game = await startGame(world, surface);
  const xr = world.renderer.xr;
  const native = !!Reflect.get(window, 'IWER_NATIVE_OVERRIDE') && /OculusBrowser/i.test(navigator.userAgent);
  let frames = 0, draws = 0, stopped = false, interrupted = false, shaderError = false;
  // A stationary, nearly transparent pass. Keep the result observable so a
  // compiler cannot remove the dependent math in the heavier fragment shader.
  const pass = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: job.fragmentShader, transparent: true, depthTest: false, depthWrite: false,
  }));
  pass.frustumCulled = false;
  pass.renderOrder = 100000;
  pass.visible = false;
  pass.onAfterRender = () => { if (xr.isPresenting) draws++; };
  world.renderer.debug.onShaderError = () => { shaderError = true; };
  if (!job.order) world.scene.add(pass);
  else world.scene.onAfterRender = () => { if (xr.isPresenting) draws++; };
  const trial = job.order ? (await import('./coast.ts')).coastTrial(world, game, job.snapshot, job.order, job.clip) : undefined;
  world.onXRFrame(() => {
    pass.visible = true;
    if (world.session?.visibilityState === 'visible') frames++;
  });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    clearTimeout(deadline);
    pass.removeFromParent();
    pass.geometry.dispose();
    pass.material.dispose();
    if (world.session) world.exitXR();
    // An old test tab can keep the headset's one VR session from the next run.
    setTimeout(() => window.close(), 2000);
  };
  xr.addEventListener('sessionend', stop);
  const deadline = setTimeout(stop, trial ? 360_000 : 240_000);
  let sending = false;
  const timer = setInterval(async () => {
    const session = world.session;
    if (!session || !xr.isPresenting || sending) return;
    const layer = xr.getBaseLayer();
    if (!layer) return;
    const beat: Heartbeat = {
      ...trial?.(), time: Date.now(), build: job.build, iterations: job.iterations, frames, draws, native,
      visible: !interrupted && session.visibilityState === 'visible', hz: session.frameRate ?? null,
      width: 'textureWidth' in layer ? layer.textureWidth : layer.framebufferWidth,
      height: 'textureHeight' in layer ? layer.textureHeight : layer.framebufferHeight,
      error: shaderError ? 'Shader compilation' : undefined,
    };
    frames = draws = 0;
    interrupted = false;
    sending = true;
    try { if (!(await send(beat)).ok) stop(); } catch { stop(); }
    finally { sending = false; }
  }, 1000);
  function watch() {
    world.session?.addEventListener('visibilitychange', () => { interrupted = true; });
  }
  xr.addEventListener('sessionstart', watch);
  watch();
}
