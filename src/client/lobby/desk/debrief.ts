import { mission } from '../../../shared/missions/catalog.ts';
import { challengeKey, challenges, emptyEarnings, formatTime } from '../../../shared/rewards.ts';
import type { RunOutcome, RunSummary } from '../../../shared/run-stats.ts';
import { weapons } from '../../../shared/weapons.ts';
import type { ClientSession } from '../../session.ts';
import type { Report } from './state.ts';

const results: Partial<Record<RunOutcome, Report['result']>> = {
  completed: 'COMPLETE', 'failed-losses': 'FAILED', 'failed-objective': 'FAILED', 'ended-by-host': 'ENDED', 'back-to-briefing': 'ENDED',
};
const sum = (counts: Partial<Record<string, number>>) => Object.values(counts).reduce<number>((total, count) => total + (count ?? 0), 0);

/** What the last flight came to, for the card on the desk (ADR 99). There is none before the first flight, or in the air. */
export function report({ lastRun: run, lastRunRoom, snapshot, earnings, profile, mode }: ClientSession): Report | undefined {
  const result = run && results[run.outcome];
  if (!result || snapshot?.phase === 'flying') return undefined;
  const { label, rewards } = mission(run.mission), scored = mode === 'arcade' && rewards.length > 0;
  const paid = earnings?.room === lastRunRoom && earnings?.run === run.run ? earnings : undefined;
  return {
    id: run.id, mission: label, result,
    credits: scored ? sum(paid?.earnings ?? emptyEarnings()) : undefined,
    marks: scored ? challenges(rewards).map((entry) => {
      const key = challengeKey(run.mission, entry.id);
      return { word: entry.label, done: Boolean(paid?.challenges.includes(key) || profile?.challenges?.includes(key)) };
    }) : [],
    facts: facts(run),
  };
}

function facts(run: RunSummary): Report['facts'] {
  // The crew's rounds together, because two aircraft can carry the same gun.
  const shots = new Map<string, { hits: number; fired: number }>();
  for (const { weapon, hits, fired } of run.weapons) {
    const { label } = weapons[weapon], all = shots.get(label) ?? { hits: 0, fired: 0 };
    shots.set(label, { hits: all.hits + hits, fired: all.fired + fired });
  }
  return [
    ['Time', formatTime(run.durationMs / 1000)],
    ['Targets', String(run.weapons.reduce((total, { kills }) => total + kills, 0))],
    ['Losses', String(run.craft.reduce((total, { losses }) => total + sum(losses), 0))],
    ['Rearms', String(run.craft.reduce((total, { rearms }) => total + rearms, 0))],
    ...[...shots].map(([label, { hits, fired }]) => [label, `${hits} / ${fired}`] as const),
  ];
}
