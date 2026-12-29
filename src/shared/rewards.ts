import type { MissionTarget } from './missions/catalog.ts';
import type { Activity } from './strike.ts';

// Mission rewards come in buckets. Each bucket pays credits once per profile and mission, so a replay pays only for
// what beats the profile's earlier runs. The ids below are the durable award ids that enforce this.

/**
 * - `kills`: `credits` for each target destroyed in one run, up to `max` (every target by default). A run pays only
 *   for kills beyond the profile's best run.
 * - `challenge`: completing a run that meets the rule pays once. A mission has two or three (ADR 64).
 * - `clear`: the first completion pays once.
 */
export type RewardBucket =
  | { kind: 'kills'; credits: number; max?: number }
  | { kind: 'kills'; perTarget: Readonly<Record<string, number>> }
  | { kind: 'objective'; amounts: Readonly<Record<string, number>> }
  | ChallengeBucket
  | { kind: 'clear'; credits: number };

/** `id` is part of a durable award id, so changing one pays it again. */
export interface ChallengeBucket { kind: 'challenge'; id: string; label: string; rule: ChallengeRule; credits: number }

/**
 * What a completed run must have done. The whole crew meets a challenge together.
 * - `time`: finished in under `seconds`.
 * - `losses`: no aircraft crashed, was shot down, left the area or was reset.
 * - `service`: no aircraft landed to repair and rearm.
 * - `objectives`: achieved each of these optional objectives.
 * - `targets`: destroyed every target, or every one in these groups.
 * - `protected`: what the crew defends, such as a convoy or the bomber, never had less than this share of its health.
 */
export type ChallengeRule =
  | { kind: 'time'; seconds: number }
  | { kind: 'losses' }
  | { kind: 'service' }
  | { kind: 'objectives'; ids: readonly string[] }
  | { kind: 'targets'; groups?: readonly string[] }
  | { kind: 'protected'; share: number };

/** A completed run, as the challenge rules see it. */
export interface CompletedRun {
  seconds: number;
  losses: number;
  serviced: boolean;
  objectives: ReadonlySet<string>;
  destroyed: ReadonlySet<string>;
  /** The lowest health of what the crew defends, 0 to 1. */
  protectedShare: number;
}

export function challengeMet(rule: ChallengeRule, run: CompletedRun, targets: readonly MissionTarget[]): boolean {
  switch (rule.kind) {
    case 'time': return run.seconds < rule.seconds;
    case 'losses': return run.losses === 0;
    case 'service': return !run.serviced;
    case 'objectives': return rule.ids.every((id) => run.objectives.has(id));
    case 'targets': return targets.every((target) => run.destroyed.has(target.id) ||
      Boolean(rule.groups && !rule.groups.includes(targetGroup(target) ?? '')));
    case 'protected': return run.protectedShare >= rule.share;
  }
}

export const targetGroup = (target: MissionTarget) => 'group' in target ? String(target.group) : undefined;

export const challenges = (rewards: readonly RewardBucket[]) => rewards.filter((bucket) => bucket.kind === 'challenge');

export type RewardKind = RewardBucket['kind'];
export const rewardKinds = ['kills', 'challenge', 'clear', 'objective'] as const satisfies readonly RewardKind[];
export const rewardNames: Record<RewardKind, string> = { kills: 'Kills', challenge: 'Challenges', clear: 'First clear', objective: 'Objectives' };

/** Credits one profile earned in one run, by bucket. */
export type RunEarnings = Record<RewardKind, number>;
export const emptyEarnings = (): RunEarnings => ({ kills: 0, challenge: 0, clear: 0, objective: 0 });

/** One credit payment. `id` is unique per profile once prefixed with the profile, which makes the payment once-only. */
export interface Payout {
  id: string;
  kind: RewardKind;
  credits: number;
  /** The challenge this pays for, e.g. `starter/no-crash`. The profile keeps the list of those done. */
  challenge?: string;
}

/** The payment for a run's `kills`th kill. Kills beyond the bucket's limit pay nothing. */
export function killPayout(mission: Activity, rewards: readonly RewardBucket[], kills: number, targets: number, target?: string): Payout | undefined {
  const bucket = rewards.find((entry) => entry.kind === 'kills');
  if (bucket && 'perTarget' in bucket) {
    const credits = target && bucket.perTarget[target];
    return credits ? { id: `${mission}/kills/${target}`, kind: 'kills', credits } : undefined;
  }
  if (!bucket || kills > (bucket.max ?? targets)) return undefined;
  return { id: `${mission}/kills/${kills}`, kind: 'kills', credits: bucket.credits };
}

export function objectivePayout(mission: Activity, rewards: readonly RewardBucket[], id: string): Payout | undefined {
  const bucket = rewards.find(entry => entry.kind === 'objective');
  const credits = bucket?.amounts[id];
  if (credits !== undefined) return { id: `${mission}/objective/${id}`, kind: 'objective', credits };
}

/** Names a challenge across missions, as a profile lists it. */
export const challengeKey = (mission: Activity, id: string) => `${mission}/${id}`;

/** Payments for a completed run: the first clear, which also records the completion, and each challenge met. */
export function completionPayouts(mission: Activity, rewards: readonly RewardBucket[], run: CompletedRun,
  targets: readonly MissionTarget[]): Payout[] {
  const payouts: Payout[] = [];
  for (const bucket of rewards) {
    if (bucket.kind === 'clear') payouts.push({ id: `${mission}/clear`, kind: 'clear', credits: bucket.credits });
    if (bucket.kind !== 'challenge' || !challengeMet(bucket.rule, run, targets)) continue;
    payouts.push({ id: `${mission}/challenge/${bucket.id}`, kind: 'challenge', credits: bucket.credits,
      challenge: challengeKey(mission, bucket.id) });
  }
  if (!payouts.some((payout) => payout.kind === 'clear')) payouts.unshift({ id: `${mission}/clear`, kind: 'clear', credits: 0 });
  return payouts;
}

/** A time as m:ss. */
export const formatTime = (seconds: number) => {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
