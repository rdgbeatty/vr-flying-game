import { deliveryTicks, supplyDeadline, supplyStops } from '../../../shared/missions/theater/supply-run.ts';
import { holdFor, type MissionScript } from '../script.ts';

export const supplyRunScript: MissionScript = function* (api) {
  for (const stop of supplyStops) {
    api.stage(stop);
    api.spawn(stop);
    const landing = holdFor(() => api.landedIn(stop), deliveryTicks);
    while (api.tick < supplyDeadline && !landing.next().done) yield;
    if (api.tick >= supplyDeadline) { api.fail(); return; }
    api.achieve(stop);
  }
};
