import { SIM_HZ } from '../../../shared/flight.ts';
import { rimMargin, seenSeconds, slotRim, valleyCheckpoints } from '../../../shared/missions/theater/valley-run.ts';
import { until, type MissionApi, type MissionScript } from '../script.ts';

/** True once some aircraft has stayed above the Slot's rim for `seenSeconds`. Call once a tick. */
function lookout(api: MissionApi) {
  let high = 0;
  return () => {
    let above = false;
    for (const { state, health } of api.aircraft) {
      const [x, y, z] = state.position;
      if (health > 0 && y > slotRim(x, z) + rimMargin) above = true;
    }
    high = above ? high + 1 : 0;
    return high >= seenSeconds * SIM_HZ;
  };
}

export const valleyRunScript: MissionScript = function* (api) {
  for (const group of ['relay', 'guards', 'bowl-aa', 'posts', 'pickets']) api.spawn(group);
  api.stage('ingress');
  yield* until(() => api.inZone('mouth'));
  const seen = lookout(api);
  let spotted = false;
  for (let bend = 0; bend <= valleyCheckpoints && !spotted; bend++) {
    api.stage(`run-${bend}`);
    const zone = bend < valleyCheckpoints ? `bend-${bend}` : 'bowl';
    yield* until(() => (spotted = seen()) || api.inZone(zone));
  }
  if (!spotted) {
    api.score(40);
    api.achieve('unseen');
    api.stage('strike');
    yield* until(() => api.groupDestroyed('relay'));
  } else {
    // Seen: the relay drives off west along the North Road. Letting it reach the end fails the mission.
    api.despawn('relay');
    api.spawn('relay-escape');
    api.stage('escape');
    yield* until(() => api.groupDestroyed('relay-escape') || api.progress('relay-escape') >= 1);
    if (!api.groupDestroyed('relay-escape')) {
      api.fail();
      return;
    }
  }
  api.score(50);
  if (api.groupDestroyed('posts')) {
    api.score(30);
    api.achieve('posts');
  }
  api.achieve('relay');
  api.stage('exfil');
  yield* until(() => api.landedIn('home'));
  api.achieve('home');
};
