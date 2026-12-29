import { SIM_HZ } from '../../../shared/flight.ts';
import type { FlightState } from '../../../shared/flight-state.ts';
import {
  rimMargin, seenSeconds, sightDistance, slotDistance, slotEnd, slotRim, valleyCheckpoints,
} from '../../../shared/missions/theater/valley-run.ts';
import { until, type MissionApi, type MissionScript } from '../script.ts';

/**
 * True once some aircraft has stayed above the Slot's rim for `seenSeconds`. Call once a tick. An aircraft counts once it
 * has come near the Slot, so a wingman flying back from a checkpoint far away gives nobody up. A restart gives an
 * aircraft a new state, and it is out of sight again.
 */
function lookout(api: MissionApi) {
  const near = new WeakSet<FlightState>();
  let high = 0;
  return () => {
    let above = false;
    for (const { state, health } of api.aircraft) {
      const [x, y, z] = state.position;
      if (slotDistance(x, z) < sightDistance) near.add(state);
      if (health > 0 && near.has(state) && y > slotRim(x, z) + rimMargin) above = true;
    }
    high = above ? high + 1 : 0;
    return high >= seenSeconds * SIM_HZ;
  };
}

export const valleyRunScript: MissionScript = function* (api) {
  const at = api.remember({ step: 'ingress' as 'ingress' | 'run' | 'strike' | 'exfil', bend: 0, spotted: false });
  if (at.step === 'ingress') {
    for (const group of ['relay', 'guards', 'bowl-aa', 'posts', 'pickets']) api.spawn(group);
    api.stage('ingress');
    yield* until(() => api.inZone('mouth'));
    at.step = 'run';
  }
  if (at.step === 'run') {
    const seen = lookout(api);
    for (; at.bend <= valleyCheckpoints && !at.spotted; at.bend++) {
      api.stage(`run-${at.bend}`);
      const zone = at.bend < valleyCheckpoints ? `bend-${at.bend}` : 'bowl';
      yield* until(() => (at.spotted = seen()) || api.inZone(zone));
    }
    at.step = 'strike';
    if (!at.spotted) {
      api.score(40);
      api.achieve('unseen');
      api.stage('strike');
      api.checkpoint(slotEnd);
    } else {
      // Seen: the relay drives off west along the North Road. Letting it reach the end loses the mission.
      api.despawn('relay');
      api.spawn('relay-escape');
      api.stage('escape');
    }
  }
  if (at.step === 'strike') {
    const relay = at.spotted ? 'relay-escape' : 'relay';
    yield* until(() => api.groupDestroyed(relay) || at.spotted && api.progress(relay) >= 1);
    if (!api.groupDestroyed(relay)) {
      api.fail();
      return;
    }
    api.score(50);
    if (api.groupDestroyed('posts')) {
      api.score(30);
      api.achieve('posts');
    }
    api.stage('exfil');
    api.achieve('relay');
    at.step = 'exfil';
  }
  yield* until(() => api.landedIn('home'));
  api.achieve('home');
};
