import type { StrikeSnapshot } from '../shared/strike.ts';
import type { GroundHeight, TheaterData } from '../shared/missions/theater/types.ts';

/** Expand ordered wire deltas before the cockpit, scope and world receive the snapshot. */
export function theaterTargets(strike: StrikeSnapshot, data: TheaterData, heightAt: GroundHeight, previous?: StrikeSnapshot) {
  const state = strike.theater!;
  const last = previous?.activity === strike.activity && previous.run === strike.run ? previous.targets : undefined;
  const targets: StrikeSnapshot['targets'] = data.units.map((unit, i) => ({
    id: unit.id, health: last?.[i]?.health ?? unit.health, active: state.groups.includes(unit.group),
    position: last?.[i]?.position ?? (unit.kind === 'air' ? unit.position :
      [unit.position[0], heightAt(unit.position[0], unit.position[2]), unit.position[2]]),
  }));
  data.units.forEach((unit, i) => { if (unit.hidden && !state.revealed?.includes(i)) targets[i].unmarked = true; });
  for (const [i, health] of state.health) targets[i].health = health;
  for (const [i, x, y, z] of state.positions) targets[i].position = [x, y, z];
  return targets;
}
