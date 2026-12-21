import type { Archetype } from './aircraft.ts';
import type { Activity } from './missions/catalog.ts';
import type { UnitKind } from './missions/theater/types.ts';
import type { WeaponId } from './weapons.ts';

export type RunOutcome = 'completed' | 'failed-losses' | 'failed-objective' | 'retried' | 'ended-by-host' |
  'back-to-briefing' | 'room-closed' | 'interrupted';
export type DamageSource = 'flak' | 'enemy-fire' | 'crash' | 'boundary';
export type RunSeat = 'pilot' | 'observer';

export interface RunHeader {
  id: string;
  run: number;
  mission: Activity;
  /** The difficulty of a run recorded before ADR 64 removed Relaxed and Hard. New runs leave it out. */
  intensity?: 'relaxed' | 'standard' | 'hard';
  aircraft: Archetype[];
  players: number;
  startedAt: number;
}

export interface RunWeaponStats {
  aircraft: string;
  role: RunSeat;
  weapon: WeaponId;
  fired: number;
  hits: number;
  kills: number;
}

export interface RunAircraftStats {
  aircraft: string;
  archetype: Archetype;
  groundSeconds: number;
  emptySeconds: Partial<Record<WeaponId, number>>;
  damage: Partial<Record<DamageSource, number>>;
  losses: Partial<Record<DamageSource, number>>;
  services: number;
  rearms: number;
  killsByRole: Partial<Record<RunSeat, Partial<Record<UnitKind | 'target', number>>>>;
}

export interface RunSummary extends RunHeader {
  durationMs: number;
  endedAt: number;
  outcome: RunOutcome;
  objectives: number;
  totalObjectives?: number;
  weapons: RunWeaponStats[];
  craft: RunAircraftStats[];
  traceIncomplete?: true;
}
