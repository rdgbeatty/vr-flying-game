import { deliveryTicks, supplyRunTheater, supplyStops, veteranSupplyStops } from '../../../shared/missions/theater/supply-run.ts';
import { holdFor, type MissionScript } from '../script.ts';

const deliveries = (stops: readonly string[]): MissionScript => function* (api) {
  for (const stop of stops) {
    api.stage(stop);
    if (stop in supplyRunTheater.groups) api.spawn(stop);
    yield* holdFor(() => api.landedIn(stop), deliveryTicks);
    api.achieve(stop);
  }
};

export const supplyRunScript = deliveries(supplyStops);
export const veteranSupplyRunScript = deliveries(veteranSupplyStops);
