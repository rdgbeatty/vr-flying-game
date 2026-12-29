import { identifyRange, realPoints } from '../../../shared/missions/theater/search.ts';
import type { MissionScript } from '../script.ts';

/** Sight lines cost a terrain march each, so identification is checked a few times a second. */
const checkEvery = 6;

const sites = ['town', 'needles', 'run'] as const;

/** Millbridge first; once its real vehicles are gone, the Needles group appears, then the last ones run for North Field. */
export const searchScript: MissionScript = function* (api) {
  const at = api.remember({ site: 0, counted: new Set<number>() });
  for (; at.site < sites.length; at.site++) {
    const site = sites[at.site];
    for (const group of [`${site}-real`, `${site}-decoys`, `${site}-aa`]) api.spawn(group);
    api.stage(site);
    const units = api.members(`${site}-real`);
    while (!units.every(unit => at.counted.has(unit))) {
      for (const unit of units) {
        if (api.tick % checkEvery === 0 && !api.revealed(unit) && api.inSight(unit, identifyRange)) api.reveal(unit);
        if (at.counted.has(unit) || api.unitAlive(unit)) continue;
        at.counted.add(unit);
        // Only an identified kill scores.
        if (api.revealed(unit)) api.score(realPoints);
      }
      if (site === 'run' && api.progress('run-real') >= 1) {
        api.fail();
        return;
      }
      yield;
    }
    api.achieve(site);
  }
};
