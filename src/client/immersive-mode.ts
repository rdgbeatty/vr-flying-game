import { AnimatedController, type World } from '@iwsdk/core';
import type { HeadsetReport } from '../shared/protocol.ts';
import { element } from './dom.ts';
import { FrameTiming } from './frame-timing.ts';
import { installGestureTargets } from './gesture-targets.ts';
import { headsetModel } from './headset-model.ts';
import type { CockpitSettings, Store } from './settings.ts';

export interface ImmersiveModeEvents {
  started(): void;
  ended(): void;
  /** The headset hid the page, for example for the system menu. */
  hidden(): void;
  /** VR availability or the pending launch changed. */
  entryChanged(): void;
}

/**
 * Entering and leaving VR: the Enter VR buttons, resolution and refresh choices,
 * frame timing, and the headset timing reports sent to the server.
 */
export class ImmersiveMode {
  supported = false;
  active = false;
  readonly timing = new FrameTiming();
  /** Set when the `?map=off` flag hides the moving map's cockpit screen; reported with the timing (ADR 68). */
  mapHidden = false;
  private readonly model = headsetModel(navigator.userAgent);
  private checked = false;
  private launchBlocked = false;
  private entry: 'idle' | 'starting' | 'failed' = 'idle';
  private runtime: HeadsetReport['runtime'] = 'webxr';
  private renderScale: number;
  private reportedRefresh: number | null = null;
  private readonly world: World;
  private readonly settings: Store<CockpitSettings>;
  private readonly events: ImmersiveModeEvents;

  constructor(world: World, settings: Store<CockpitSettings>, events: ImmersiveModeEvents) {
    this.world = world;
    this.settings = settings;
    this.events = events;
    if (import.meta.env.DEV) installGestureTargets(world);
    this.renderScale = settings.value.vrResolution;
    const { renderer } = world;
    const work = this.timing.work;
    const render = renderer.render;
    work.attach(renderer.getContext());
    renderer.render = (scene, camera) => {
      if (!work.enabled) {
        render.call(renderer, scene, camera);
        return;
      }
      if (scene !== world.scene || camera !== world.camera) {
        // Render-target passes, such as the Glide monitor's camera, count toward the frame's draws.
        render.call(renderer, scene, camera);
        work.addPass(renderer.info.render);
        return;
      }
      const gpu = work.beginGpu(renderer.getContext());
      const start = performance.now();
      try { render.call(renderer, scene, camera); }
      finally {
        work.cpuRender.add(performance.now() - start);
        if (gpu) work.endGpu();
        work.addPass(renderer.info.render);
        work.endFrame();
      }
    };
    const resetGpu = () => work.disposeGpu();
    renderer.domElement.addEventListener('webglcontextrestored', resetGpu);
    const applyFoveation = () => renderer.xr.setFoveation(settings.value.fixedFoveation ? 1 : 0);
    applyFoveation();
    const unsubscribe = settings.subscribe((changed) => {
      if (!changed.has('fixedFoveation') && !changed.has('cockpitShadows')) return;
      applyFoveation();
      // Start a fresh measurement window for the new mode.
      this.timing.pause();
    });
    world.addCleanup(() => {
      unsubscribe();
      renderer.render = render;
      work.detach();
      renderer.domElement.removeEventListener('webglcontextrestored', resetGpu);
      resetGpu();
    });
    world.renderer.xr.setFramebufferScaleFactor(this.renderScale);
    // The scene has no lights (ADR 87), and the SDK's own controller materials are black without one.
    AnimatedController.useSimpleMaterial = true;
    for (const hand of ['left', 'right'] as const) {
      world.input.xr.visualAdapters.controller[hand].toggleVisual(false);
      world.input.xr.visualAdapters.hand[hand].toggleVisual(false);
    }
    world.renderer.xr.addEventListener('sessionstart', () => this.start());
    world.renderer.xr.addEventListener('sessionend', () => this.end());
    element('enter-vr').onclick = element('enter-vr-lobby').onclick = () => this.toggle();
    if (window.isSecureContext && navigator.xr) {
      void navigator.xr.isSessionSupported('immersive-vr').then((supported) => { this.supported = supported; })
        .catch(() => {}).finally(() => {
          this.checked = true;
          this.events.entryChanged();
        });
    } else {
      this.checked = true;
    }
    this.timing.reset(60);
  }

  /** The page is drawing: the headset shows it in VR, or the tab is visible on desktop. */
  get visible() {
    return this.active ? this.world.session?.visibilityState === 'visible' : !document.hidden;
  }

  toggle() {
    if (this.active) this.world.exitXR();
    else if (this.supported && !this.launchBlocked && this.entry !== 'starting') {
      this.renderScale = this.settings.value.vrResolution;
      this.world.renderer.xr.setFramebufferScaleFactor(this.renderScale);
      this.entry = 'starting';
      // Allow the emulator to exercise fingertip input without changing native session permissions.
      const emulator = import.meta.env.DEV && 'IWER_DEVICE' in window && !Reflect.get(window, 'IWER_NATIVE_OVERRIDE');
      this.world.launchXR(emulator ? { features: { handTracking: true } } : undefined);
      this.events.entryChanged();
    }
  }

  exit() { this.world.exitXR(); }

  /** `blocked` covers a pending return to the lobby or seat change. */
  renderButtons(seated: boolean, blocked: boolean) {
    this.launchBlocked = blocked;
    const enter = element<HTMLButtonElement>('enter-vr');
    const lobby = element<HTMLButtonElement>('enter-vr-lobby');
    const disabled = !this.supported || blocked || this.entry === 'starting';
    const label = this.entry === 'starting' ? 'Starting VR…' : this.entry === 'failed' ? 'Retry VR' : 'Enter VR';
    enter.textContent = this.active ? 'Exit VR' : label;
    enter.disabled = disabled || !seated;
    lobby.textContent = label;
    lobby.disabled = disabled || this.active;
    const failure = this.entry === 'failed'
      ? 'VR could not start. Check site permissions and retry. If it keeps failing, fully quit the browser and reopen the game.'
      : '';
    element('vr-status-lobby').textContent = failure;
    element('vr-status').textContent = this.supported || !this.checked ? failure : window.isSecureContext ?
      'Immersive VR is unavailable in this browser.' : 'A trusted HTTPS URL is required for VR on a headset.';
  }

  /** Samples frame timing. Returns a headset report about every 10 seconds when `report` is set. */
  sample(now: number, report: boolean, rttMs: number | null): HeadsetReport | undefined {
    // IWSDK 1.1 logs request failures and returns void. On success sessionstart fires
    // before the SDK clears sessionRequestPending, even for a slow permission prompt.
    if (this.entry === 'starting' && !this.world.sessionRequestPending) {
      this.entry = 'failed';
      this.events.entryChanged();
    }
    const refreshHz = this.active ? this.world.session?.frameRate ?? null : null;
    if (this.active && refreshHz !== this.reportedRefresh) {
      this.reportedRefresh = refreshHz;
      this.timing.reset(refreshHz ?? 72);
    }
    if (!this.visible) {
      this.timing.pause();
      return undefined;
    }
    const frames = this.timing.sample(now, this.active && report);
    if (!frames) return undefined;
    const headset: HeadsetReport = { ...frames, runtime: this.runtime, refreshHz, renderScale: this.renderScale,
      fixedFoveation: this.settings.value.fixedFoveation, cockpitShadows: this.settings.value.cockpitShadows, rttMs };
    if (this.model) headset.model = this.model;
    if (this.mapHidden) headset.mapHidden = true;
    return headset;
  }

  private start() {
    this.entry = 'idle';
    this.active = true;
    const session = this.world.renderer.xr.getSession();
    this.timing.reset(session?.frameRate ?? 72);
    this.reportedRefresh = session?.frameRate ?? null;
    this.runtime = import.meta.env.DEV && 'IWER_DEVICE' in window && !Reflect.get(window, 'IWER_NATIVE_OVERRIDE')
      ? 'emulated' : /OculusBrowser/i.test(navigator.userAgent) ? 'quest' : 'webxr';
    if (session) {
      const requested = this.settings.value.vrRefresh;
      if (requested && session.supportedFrameRates?.includes(requested) && session.updateTargetFrameRate) {
        void session.updateTargetFrameRate(requested).catch(() => {});
      }
      const onVisibilityChange = () => {
        this.timing.pause();
        if (session.visibilityState !== 'visible') this.events.hidden();
      };
      session.addEventListener('visibilitychange', onVisibilityChange);
      session.addEventListener('end', () => session.removeEventListener('visibilitychange', onVisibilityChange), { once: true });
    }
    this.events.started();
  }

  private end() {
    this.active = false;
    this.timing.reset(60);
    this.timing.work.disposeGpu();
    this.events.ended();
  }
}
