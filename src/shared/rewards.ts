import type { Activity } from './strike.ts';

// Mission rewards come in buckets. Each bucket pays credits once per profile and mission, so a replay pays only for
// what beats the profile's earlier runs. The ids below are the durable award ids that enforce this.

/**
 * - `kills`: `credits` for each target destroyed in one run, up to `max` (every target by default). A run pays only
 *   for kills beyond the profile's best run.
 * - `time`: completing in under each threshold pays its credits once.
 * - `clear`: the first completion pays once.
 */
export type RewardBucket =
  | { kind: 'kills'; credits: number; max?: number }
  | { kind: 'kills'; perTarget: Readonly<Record<string, number>> }
  | { kind: 'objective'; amounts: Readonly<Record<string, number>> }
  | { kind: 'time'; thresholds: readonly { seconds: number; credits: number }[] }
  | { kind: 'clear'; credits: number };

export type RewardKind = RewardBucket['kind'];
export const rewardKinds = ['kills', 'time', 'clear', 'objective'] as const satisfies readonly RewardKind[];
export const rewardNames: Record<RewardKind, string> = { kills: 'Kills', time: 'Time', clear: 'First clear', objective: 'Objectives' };

/** Credits one profile earned in one run, by bucket. */
export type RunEarnings = Record<RewardKind, number>;
export const emptyEarnings = (): RunEarnings => ({ kills: 0, time: 0, clear: 0, objective: 0 });

/** One credit payment. `id` is unique per profile once prefixed with the profile, which makes the payment once-only. */
export interface Payout {
  id: string;
  kind: RewardKind;
  credits: number;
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

/** Payments for a completed run: the first clear, which also records the completion, and each time beaten. */
export function completionPayouts(mission: Activity, rewards: readonly RewardBucket[], seconds: number): Payout[] {
  const payouts: Payout[] = [];
  for (const bucket of rewards) {
    if (bucket.kind === 'clear') payouts.push({ id: `${mission}/clear`, kind: 'clear', credits: bucket.credits });
    if (bucket.kind !== 'time') continue;
    for (const { seconds: limit, credits } of bucket.thresholds) {
      if (seconds < limit) payouts.push({ id: `${mission}/time/${limit}`, kind: 'time', credits });
    }
  }
  if (!payouts.some((payout) => payout.kind === 'clear')) payouts.unshift({ id: `${mission}/clear`, kind: 'clear', credits: 0 });
  return payouts;
}

/** A time as m:ss. */
export const formatTime = (seconds: number) => {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
