import { aircraftDefinitions } from '../shared/aircraft.ts';
import { mission } from '../shared/missions/catalog.ts';
import { formatTime } from '../shared/rewards.ts';
import type { RunOutcome, RunSummary } from '../shared/run-stats.ts';
import { weapons } from '../shared/weapons.ts';

const outcomeLabels: Record<RunOutcome, string> = {
  completed: 'Mission complete', 'failed-losses': 'Aircraft loss limit reached',
  'failed-objective': 'Mission objective failed', retried: 'Retried', 'ended-by-host': 'Ended by the host',
  'back-to-briefing': 'Returned to briefing', 'room-closed': 'Room closed', interrupted: 'Recording interrupted',
};

const cached = new WeakMap<RunSummary, string[]>();

export function runSummaryLines(summary: RunSummary) {
  const existing = cached.get(summary);
  if (existing) return existing;
  const kills = summary.weapons.reduce((count, weapon) => count + weapon.kills, 0);
  const losses = summary.craft.reduce((count, craft) => count +
    Object.values(craft.losses).reduce((sum, value) => sum + value, 0), 0);
  const rearms = summary.craft.reduce((count, craft) => count + craft.rearms, 0);
  const objectives = summary.totalObjectives === undefined ? '' : ` · ${summary.objectives}/${summary.totalObjectives} objectives`;
  const lines = [
    `${outcomeLabels[summary.outcome]} · ${formatTime(summary.durationMs / 1000)}${objectives}`,
    `${kills} kills · ${losses} losses · ${rearms} rearms`,
    ...summary.weapons.map(({ aircraft, role, weapon, hits, fired }) =>
      `${aircraft[0].toUpperCase() + aircraft.slice(1)} ${aircraftDefinitions[summary.craft.find(craft => craft.aircraft === aircraft)?.archetype ?? 'trainer'].name} ${role === 'pilot' ? 'pilot' : 'gunner'} ·
        ${weapons[weapon].label} ${hits}/${fired} (${Math.round(100 * hits / fired)}%)`.replace(/\s+/g, ' ')),
  ];
  cached.set(summary, lines);
  return lines;
}

export function runSummaryText(summary: RunSummary) {
  return [mission(summary.mission).label, ...runSummaryLines(summary), `Run ID ${summary.id}`].join('\n');
}
