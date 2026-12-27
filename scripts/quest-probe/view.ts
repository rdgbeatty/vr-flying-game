import { Group, Mesh, Quaternion, Vector3, type World } from '@iwsdk/core';
import type { startGame } from '../../src/client/game.ts';
import { mergeByMaterial } from '../../src/scene-assets/cabin.ts';
import { orientationFromEuler } from '../../src/shared/flight-math.ts';

type Game = Awaited<ReturnType<typeof startGame>>;

// Keep moving and textured surfaces out of the merge. The instrument faces are
// already parented in the cockpit by the time this test is installed.
function dashboard(game: Game) {
  const shell = game['cockpit']['shell'];
  const batch = new Group(), originals: Mesh[] = [];
  shell.updateWorldMatrix(true, true);
  const local = shell.matrixWorld.clone().invert();
  shell.traverse(obj => {
    if (obj instanceof Mesh && ['Instrument housing', 'Rolled instrument bezel'].includes(obj.name)) {
      const copy = obj.clone(false);
      copy.matrix.multiplyMatrices(local, obj.matrixWorld);
      copy.matrixAutoUpdate = false;
      batch.add(copy);
      originals.push(obj);
    }
  });
  mergeByMaterial(batch);
  shell.add(batch);
  batch.visible = false;
  return (mode: string) => {
    batch.visible = mode === 'batched';
    for (const mesh of originals) mesh.visible = !batch.visible;
  };
}

export function flightView(world: World, game: Game, order: string[]) {
  // A missed XR callback and a busy main thread can both produce a long render
  // interval. Compare an independent window timer and browser task reports.
  let timerGap = 0, taskMs = 0, previousTime = performance.now();
  const tasks = PerformanceObserver.supportedEntryTypes.includes('longtask') ?
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) taskMs = Math.max(taskMs, entry.duration);
    }) : undefined;
  tasks?.observe({ type: 'longtask' });
  const handle = setInterval(() => {
    const now = performance.now();
    timerGap = Math.max(timerGap, now - previousTime);
    previousTime = now;
  }, 10);
  world.renderer.xr.addEventListener('sessionend', () => {
    clearInterval(handle);
    tasks?.disconnect();
  });
  const batch = order.includes('batched') ? dashboard(game) : undefined;
  const view = [...game['views'].values()].find((entry) => entry.root.visible)!;
  const render = view.render.bind(view);
  const rig = game['rig'], place = rig.updateXR.bind(rig);
  let start = 0, turn = false, scan = false, route = '';
  const yaw = new Quaternion(), offset = new Vector3(), axis = new Vector3(0, 1, 0);
  const dir = new Vector3(), inverse = new Quaternion(), projected = new Vector3();
  const target = new Vector3();
  let updateStart = 0, updateEnd = 0, misses = 0, severe = 0, before = 0, work = 0, after = 0;
  const gameUpdate = game.update.bind(game);
  game.update = dt => {
    updateStart = performance.now();
    gameUpdate(dt);
    updateEnd = performance.now();
  };
  let min = 180, max = -180, inView = 0, total = 0, lost = 0, found = 0;
  let previous = false, last = 0, gaps = 0, worst = 0, priorYaw = 0, peak = 0, moving = 0, movingGaps = 0;
  const flat = new Quaternion(), slot = new Quaternion().fromArray(orientationFromEuler(0, -Math.atan2(12, 48), 0));
  view.render = now => {
    render(now);
    if (!route) return;
    const t = (now - start) / 1000;
    const root = view.root;
    root.quaternion.copy(flat);
    if (route === 'slot') {
      root.position.set(3000 + t*12, 147, 300 - t*48);
      root.quaternion.copy(slot);
    } else if (route === 'water') root.position.set(0, 140, 7400 - t*50);
    else root.position.set(-750, route === 'high' ? 1100 : 138, 3200 - t*50);
  };
  rig.updateXR = (input, dt, active, mount, glide) => {
    place(input, dt, active, mount, glide);
    if (!turn && !scan) return;
    const t = (performance.now() - start) / 1000;
    // Smooth out-and-back, or a continuous search to both sides. Rotate the
    // reference space around the seated eye to avoid swinging the eye in an arc.
    const a = scan ? 1.68 * Math.sin(Math.PI * t / 1.2) :
      1.72 * Math.min(1, Math.max(0, 0.5 - Math.cos(Math.PI * 2 * (t % 2) / 2) * 1.2));
    const player = world.player;
    offset.copy(world.camera.position).applyQuaternion(player.quaternion);
    player.position.add(offset);
    player.quaternion.multiply(yaw.setFromAxisAngle(axis, a));
    player.position.sub(offset.copy(world.camera.position).applyQuaternion(player.quaternion));
  };
  // Observe the actual stereo render after Three updates the eye matrices.
  const original = world.scene.onAfterRender.bind(world.scene);
  world.scene.onAfterRender = function (renderer, scene, camera, geometry, material, group) {
    original(renderer, scene, camera, geometry, material, group);
    const eye = world.renderer.xr.getCamera().cameras[0];
    if (!eye || !world.renderer.xr.isPresenting) return;
    const now = performance.now(), dt = now - last;
    dir.set(0, 0, -1).transformDirection(eye.matrixWorld).applyQuaternion(inverse.copy(rig.orientation).invert());
    const angle = Math.atan2(-dir.x, -dir.z) * 180 / Math.PI;
    min = Math.min(min, angle);
    max = Math.max(max, angle);
    if (last && dt > 0) {
      if (dt > worst) {
        worst = dt;
        before = updateStart - last;
        work = updateEnd - updateStart;
        after = now - updateEnd;
      }
      if (dt > 1500 / (world.session?.frameRate ?? 72)) misses++;
      if (dt >= 50) severe++;
      const rate = Math.abs(angle - priorYaw) * 1000 / dt;
      peak = Math.max(peak, rate);
      if (rate > 90) { moving++; if (dt > 20) movingGaps++; }
      if (dt > 20) gaps++;
    }
    last = now;
    priorYaw = angle;
    projected.copy(target).project(eye);
    const visible = Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) <= 1;
    if (visible) { inView++; if (!previous) found++; }
    else if (previous) lost++;
    previous = visible;
    total++;
  };
  return {
    select(mode: string) {
      start = performance.now();
      if (mode.startsWith('combat') || order.includes('combat-turn') && !order.includes('both')) target.set(1500, 365, -3000);
      else target.set(192, 38, 1336);
      turn = mode.includes('turn');
      scan = mode.includes('scan');
      route = ['slot','water','forest','high'].find(key => mode.startsWith(key)) ?? '';
      batch?.(mode);
    },
    counters() {
      const counts = { timerGap: +timerGap.toFixed(1), taskMs: tasks ? taskMs : null, misses, severe, before: +before.toFixed(1), work: +work.toFixed(1), after: +after.toFixed(1),
        min: Math.round(min), max: Math.round(max), peak: Math.round(peak), total, inView, lost, found,
        gaps, worst: +worst.toFixed(1), moving, movingGaps, z: Math.round(view.root.position.z) };
      min = 180; max = -180;
      timerGap = taskMs = misses = severe = 0;
      total = inView = lost = found = gaps = worst = moving = movingGaps = peak = 0;
      return counts;
    },
  };
}
