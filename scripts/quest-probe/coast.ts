import { plateTest } from './plates.ts';
import { frameTrace } from './trace.ts';
import { flightView } from './view.ts';
import { displayTest } from './displays.ts';
import { Mesh, Quaternion, type World } from '@iwsdk/core';
import type { startGame } from '../../src/client/game.ts';
import type { Snapshot } from '../../src/shared/protocol.ts';

export function coastTrial(world: World, game: Awaited<ReturnType<typeof startGame>>, snapshot: Snapshot, order: string[], clip?: string[]) {
  const session = game['session'], scenery = game['scenery'], cockpit = game['cockpit'], map = game['map'];
  session.playerId = 'pilot';
  session.code = snapshot.code;
  session.receive(snapshot);
  const terrain = scenery['terrain']!;
  const light = game['light'], craft = [...game['views'].values()].find((entry) => entry.root.visible)!;
  const woods = scenery['coast'].getObjectByName('Woods')!;
  const faces = cockpit.root.getObjectByName('Instrument faces')!;
  const instruments = cockpit['instruments'];
  const view = order.some(m => ['turn', 'combat', 'combat-turn', 'forest', 'both'].includes(m)) ? flightView(world, game, order) : undefined;
  const trace = order.includes('combat-fly') ? frameTrace(world, game) : undefined;
  const update = game.update.bind(game);
  // These orders replay a battle for the combat windows and hold still over Millbridge for the rest.
  const matrix = order.includes('combat') && (order.includes('both') || order.includes('moving-shadow') || order.includes('combat-fly'));
  const plates = order.includes('combat-turn-label') ? plateTest(game) : undefined;
  const displays = order.includes('atlas') || order.includes('digits') ? displayTest(instruments, map) : undefined;
  const draw = instruments.update.bind(instruments);
  const mapUpdate = map.update.bind(map);
  map.update = (now, x, z, orientation, visible, upload) =>
    mapUpdate(now, x, z, orientation, visible && !mode.startsWith('combat-scan-static'), upload && mode !== 'draw-only');
  let mode = 'warmup', index = -1, seconds = 0;
  const near: Mesh[] = [], far: Mesh[] = [];
  const bank = new Quaternion(), pose = new Quaternion();
  const horizon = instruments['attitude']['face'].texture;
  const distances = terrain.distances;
  const medium = { ...distances, tile: 250, block: 550 };
  const coarse = { ...distances, tile: 0, block: 0 };
  let horizonUploads = 0;
  horizon.onUpdate = () => { horizonUploads++; };
  instruments.update = (flight, attitude, altitude, throttle, pilot, large, now, field) => {
    if (mode === 'no-instruments') return;
    // Exercise the real gauges without moving the camera or changing terrain coverage.
    const moving = mode === 'combat-fly' || mode === 'maneuver' || mode === 'maneuver-static';
    if (moving || mode === 'bank') {
      const half = 0.24 * Math.sin(now * 0.0016);
      attitude = pose.copy(attitude).multiply(bank.set(0, 0, Math.sin(half), Math.cos(half)));
    }
    const wave = Math.sin((now - (displays || matrix ? start : 0)) * 0.0008);
    const both = mode.startsWith('both') || mode.startsWith('digits');
    if (both || moving || mode === 'altitude' || mode === 'needle' || mode === 'paint' || mode === 'upload' || mode === 'atlas') altitude += 30 * wave;
    if (displays || matrix && !mode.startsWith('combat')) flight.velocity[2] = both ? -63 - 10 * Math.sin((now - start) * 0.0012) :
      mode === 'airspeed' ? -50 - 22 * wave : 0;
    draw(flight, attitude, altitude, throttle, pilot, large, now, field);
  };
  let replayMs = 0;
  let replayIndex = -1, received = 0, events = 0, previousEvent = -1;
  game.update = dt => {
    if (clip && index >= 0 && (!matrix || mode.startsWith('combat'))) {
      const next = Math.min(clip.length - 1, Math.floor((performance.now() - start) / 50));
      if (next > replayIndex) {
        const began = performance.now();
        replayIndex = next;
        const snap: Snapshot = JSON.parse(clip[next]);
        const shift = index * 480;
        snap.tick += shift;
        const strike = snap.strike!;
        for (const event of strike.events) {
          event.id += index * 10000;
          event.tick += shift;
          if (event.fired !== undefined) event.fired += shift;
          if (event.id > previousEvent) { previousEvent = event.id; events++; }
        }
        if (strike.flak) for (const burst of strike.flak) { burst.start += shift; burst.impact += shift; }
        if (!mode.startsWith('combat')) {
          strike.events.length = 0;
          strike.flak = [];
        }
        session.receive(snap);
        replayMs = Math.max(replayMs, performance.now() - began);
        received++;
      }
    }
    // Stationary replay would otherwise skip every due map redraw.
    map['dirty'] = mode !== 'static-map' && !mode.endsWith('-static');
    // A turning aircraft draws its shadow again every frame.
    if (mode === 'moving-shadow' || mode === 'combat-fly') light.shadow['stale'] = true;
    update(dt);
    const hidden = mode === 'no-near' ? near : mode === 'no-far' ? far : undefined;
    if (hidden) for (const mesh of hidden) mesh.visible = false;
    if (mode === 'no-panel') cockpit['shell'].visible = false;
    if (mode === 'no-cockpit' || mode === 'no-seat') cockpit.root.visible = false;
  };
  let start = 0;
  function switchTo(next: string) {
    start = performance.now();
    replayIndex = -1;
    if (matrix && mode.startsWith('combat') && !next.startsWith('combat')) {
      const reset = structuredClone(snapshot);
      reset.tick = index * 480;
      session.receive(reset);
    }
    view?.select(next);
    plates?.select(next);
    trace?.select(next);
    displays?.select(next);
    mode = next;
    // The cabin belongs to the aircraft, so `no-seat` hides that too.
    craft.root.visible = mode !== 'no-seat';
    light.edge = mode === 'hard-shadow' ? 'hard' : mode === 'no-shadow' ? 'off' : 'soft';
    world.renderer.xr.setFoveation(mode.endsWith('foveated') ? 1 : 0);
    terrain.distances = mode === 'coarse' || mode === 'slot-far' || mode === 'forest-far' ? coarse : mode.endsWith('-mid') ? medium : distances;
    woods.visible = mode !== 'no-woods' && mode !== 'forest-bare';
    faces.visible = mode !== 'no-instruments';
    map.screen.visible = mode !== 'no-map';
  }
  return () => {
    if (!scenery['ready'] || !terrain.root.visible) return { index: -1 };
    if (++seconds >= (index < 0 ? 12 : 15)) {
      if (index < 0) {
        for (const mesh of terrain.root.children) {
          if (mesh instanceof Mesh && mesh.userData.level) (mesh.userData.level <= 3 ? near : far).push(mesh);
        }
      }
      seconds = 0;
      index++;
      if (index < order.length) switchTo(order[index]);
    }
    const { calls, triangles } = world.renderer.info.render;
    const layer = world.renderer.xr.getBaseLayer();
    const replayPeak = +replayMs.toFixed(1);
    replayMs = 0;
    return { index, seconds, mode, replayPeak, calls, triangles, uploads: map.uploads, redraws: map.draws, drawMs: map.drawMs,
      ...view?.counters(), ...plates?.counters(), ...trace?.counters(), received, events, ...displays?.counters(), horizonUploads, levels: terrain.shown(), foveation: layer && Reflect.get(layer, 'fixedFoveation') };
  };
}
