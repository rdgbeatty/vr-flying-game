import type { Vec3 } from './flight-math.ts';

export const crewWeapons = ['turret', 'pulse', 'glide', 'burst'] as const;
export type CrewWeapon = typeof crewWeapons[number];
export const crewWeaponLabels: Record<CrewWeapon, string> = {
  turret: 'Turret', pulse: 'Pulse', glide: 'Glide bomb', burst: 'Burst cannon',
};

export type GuidedWeapon = 'pulse' | 'glide';
export interface CrewMounts {
  order: readonly CrewWeapon[];
  turret: { cooldown: number; ammo: number; damage: number };
  burst?: { cooldown: number; ammo: number; damage: number };
  pulse?: { cooldown: number; ammo: number; damage: number; travelTicks: number };
  glide?: { cooldown: number; ammo: number; damage: number; travelTicks: number };
}

export const crewMounts = {
  order: ['turret', 'pulse', 'glide'],
  turret: { cooldown: 5, ammo: 90, damage: 18 },
  pulse: { cooldown: 40, ammo: 3, damage: 96, travelTicks: 30 },
  glide: { cooldown: 55, ammo: 3, damage: 120, travelTicks: 75 },
} satisfies CrewMounts;

export const fortressMounts = {
  order: ['turret', 'burst'],
  turret: { cooldown: 4, ammo: 100, damage: 15 },
  burst: { cooldown: 28, ammo: 7, damage: 84 },
} satisfies CrewMounts;

export const crewActions = ['mark', 'cycle', 'launch', 'hold'] as const;
export type CrewAction = typeof crewActions[number];

export interface CrewReadout {
  designation: string | null;
  weapon: CrewWeapon;
  ammo: Record<CrewWeapon, number>;
  readyAt: Record<CrewWeapon, number>;
}

export const crewApproach: Vec3 = [-64, 50, 85];
