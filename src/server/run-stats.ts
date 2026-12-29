import { bankAngle, type Vec3 } from '../shared/flight-math.ts';
import { SIM_HZ } from '../shared/flight.ts';
import { isGrounded } from '../shared/flight-state.ts';
import type { MissionDefinition } from '../shared/missions/catalog.ts';
import type { UnitKind, Waypoint } from '../shared/missions/theater/types.ts';
import { crewWeapons, type WeaponId } from '../shared/weapons.ts';
import type { DamageSource, RunAircraftStats, RunHeader, RunOutcome, RunSeat, RunSummary, RunWeaponStats } from '../shared/run-stats.ts';
import type { Aircraft } from './room.ts';
import { headingOf } from './straight-level.ts';

const flushMs = 30_000;
const maxEvents = 8_192;
const maxSamples = 240;

export interface RunSample {
  ms: number; tick: number; aircraft: string; generation: number;
  x: number; y: number; z: number; speed: number; heading: number; bank: number;
  grounded: boolean; throttle: number; health: number;
  mode: 'pilot' | 'autopilot' | 'hold' | 'recovery' | 'idle';
  site?: string;
}

type EventKind = 'stage' | 'objective' | 'site-enter' | 'site-exit' | 'landed' | 'takeoff' | 'track-start' | 'track-gap' |
  'release' | 'impact' | 'gunfire' | 'kill' | 'threat' | 'damage' | 'loss' | 'service-start' | 'service-end' |
  'empty' | 'ammo-restored' | 'seat' | 'crew-count' | 'asset-damage' | 'line-up' | 'checkpoint' | 'rewind';
type EventDetails = {
  aircraft?: string; id?: string; site?: string; group?: string; target?: string; unit?: UnitKind | 'target'; source?: DamageSource;
  role?: RunSeat; weapon?: WeaponId; shot?: number; position?: Vec3; targetPosition?: Vec3;
  amount?: number; count?: number; hits?: number; durationMs?: number; restored?: Partial<Record<WeaponId, number>>;
  complete?: boolean;
};
export type RunEvent = EventDetails & { ms: number; tick: number; order: number; kind: EventKind };

export interface RunBatch {
  header: RunHeader;
  sequence: number;
  throughMs: number;
  samples: RunSample[];
  events: RunEvent[];
  summary?: RunSummary;
}

type Ammo = { weapon: WeaponId; slot: 'gun' | 'bomb' | typeof crewWeapons[number]; empty: boolean; ticks: number };
type Service = { point: string; position: Vec3; start: number; restored: Partial<Record<WeaponId, number>>; health: number; rearmed: boolean };
type Craft = {
  stats: RunAircraftStats; ammo: Ammo[]; site?: string; generation: number; tracking: boolean; grounded?: boolean;
  service?: Service; groundTicks: number; nextSample: number; cause?: DamageSource;
};

export interface RunShot {
  aircraft: string; role: RunSeat; weapon: WeaponId; shot: number; hit: boolean; gun: boolean; from: Vec3;
}

function ammo(craft: Aircraft): Ammo[] {
  const slots: Ammo[] = [];
  const mounts = craft.config.weaponMounts;
  if (mounts && craft.service.pilotCapacity) {
    for (const slot of ['gun', 'bomb'] as const) {
      if ((craft.service.pilotCapacity[slot] ?? 0) > 0) slots.push({ weapon: mounts[slot].id, slot, empty: false, ticks: 0 });
    }
  }
  for (const slot of crewWeapons) {
    const mount = craft.config.crewMounts?.[slot];
    if (mount && (craft.service.crewCapacity?.[slot] ?? 0) > 0) slots.push({ weapon: mount.id, slot, empty: false, ticks: 0 });
  }
  return slots;
}

const round = (value: number) => Math.round(value * 10) / 10;
const increment = <K extends string>(record: Partial<Record<K, number>>, key: K, amount = 1) => {
  record[key] = (record[key] ?? 0) + amount;
};

/** The room records simulation facts here. The archive drains batches independently of Room.step(). */
export class RunStats {
  readonly header: RunHeader;
  private readonly start: number;
  private readonly startTick: number;
  private readonly sites: [string, Waypoint][];
  private readonly objectiveCount?: number;
  private readonly completed = new Set<string>();
  private readonly craft = new Map<string, Craft>();
  private readonly weapons = new Map<string, RunWeaponStats>();
  private readonly gunfire = new Map<string, RunEvent>();
  private events: RunEvent[] = [];
  private samples: RunSample[] = [];
  private ms = 0;
  private tick = 0;
  private order = 0;
  private sequence = 0;
  private incomplete = false;
  private nextFlush: number;
  private stage?: string;
  summary?: RunSummary;

  constructor(header: RunHeader, definition: MissionDefinition, now: number, tick: number) {
    this.header = header;
    this.start = now;
    this.startTick = tick;
    this.nextFlush = now;
    this.sites = Object.entries(definition.theater?.sites ?? {});
    if (definition.theater) this.objectiveCount = Object.keys(definition.theater.objectives).length;
    else if (definition.objective === 'targets') this.objectiveCount = definition.targets.length;
  }

  clock(now: number, tick: number) {
    this.ms = Math.max(this.ms, Math.round(now - this.start));
    this.tick = tick - this.startTick;
  }

  event(kind: EventKind, details: EventDetails) {
    if (this.events.length >= maxEvents) {
      this.incomplete = true;
      return;
    }
    const event: RunEvent = { ms: this.ms, tick: this.tick, order: this.order++, kind, ...details };
    if (details.position) event.position = details.position.map(round) as Vec3;
    if (details.targetPosition) event.targetPosition = details.targetPosition.map(round) as Vec3;
    this.events.push(event);
    return event;
  }

  newAircraft(craft: Aircraft) {
    const { id, archetype } = craft.spawn;
    this.craft.set(id, { stats: { aircraft: id, archetype, groundSeconds: 0, emptySeconds: {}, damage: {}, losses: {},
      services: 0, rearms: 0, killsByRole: {} },
      ammo: ammo(craft), tracking: false, generation: craft.generation, groundTicks: 0, nextSample: this.tick });
  }

  milestone(kind: 'stage' | 'objective', id: string) {
    if (kind === 'stage') {
      if (this.stage === id) return;
      this.stage = id;
    } else {
      if (this.completed.has(id)) return;
      this.completed.add(id);
    }
    this.event(kind, { id });
  }

  fire(aircraft: string, role: RunSeat, weapon: WeaponId, shot: number, position: Vec3, gun: boolean): RunShot {
    this.weapon(aircraft, role, weapon).fired++;
    if (gun) this.gunBucket(aircraft, role, weapon, position, false);
    else this.event('release', { aircraft, role, weapon, shot, position });
    return { aircraft, role, weapon, shot, hit: false, gun, from: position };
  }

  private weapon(aircraft: string, role: RunSeat, weapon: WeaponId) {
    const key = `${aircraft}/${role}/${weapon}`;
    let stats = this.weapons.get(key);
    if (!stats) {
      stats = { aircraft, role, weapon, fired: 0, hits: 0, kills: 0 };
      this.weapons.set(key, stats);
    }
    return stats;
  }

  private gunBucket(aircraft: string, role: RunSeat, weapon: WeaponId, position: Vec3, hit: boolean) {
    const key = `${aircraft}/${role}/${weapon}`;
    let bucket = this.gunfire.get(key);
    if (!bucket || Math.floor(bucket.ms / 1_000) !== Math.floor(this.ms / 1_000)) {
      bucket = this.event('gunfire', { aircraft, role, weapon, position, count: 0, hits: 0 });
      if (!bucket) return;
      this.gunfire.set(key, bucket);
    }
    if (hit) bucket.hits!++;
    else bucket.count!++;
  }

  hit(shot: RunShot, position: Vec3) {
    if (shot.hit) return;
    shot.hit = true;
    this.weapon(shot.aircraft, shot.role, shot.weapon).hits++;
    if (shot.gun) this.gunBucket(shot.aircraft, shot.role, shot.weapon, position, true);
  }

  impact(shot: RunShot, targetPosition: Vec3) {
    const { aircraft, role, weapon, shot: id, hit } = shot;
    this.event('impact', { aircraft, role, weapon, shot: id, position: shot.from, targetPosition, hits: Number(hit) });
  }

  kill(shot: RunShot, target: string, unit: UnitKind | 'target', group: string | undefined, site: string | undefined, targetPosition: Vec3) {
    const { aircraft, role, weapon } = shot;
    this.weapon(aircraft, role, weapon).kills++;
    const stats = this.craft.get(aircraft)?.stats;
    if (stats) increment(stats.killsByRole[role] ??= {}, unit);
    this.event('kill', { aircraft, role, weapon, shot: shot.shot, target, unit, group, site, position: shot.from, targetPosition });
  }

  damage(aircraft: string, amount: number, source: DamageSource, position?: Vec3) {
    const craft = this.craft.get(aircraft);
    if (!craft || amount <= 0) return;
    craft.cause = source;
    increment(craft.stats.damage, source, amount);
    this.event('damage', { aircraft, amount, source, position });
  }

  loss(aircraft: Aircraft, source?: DamageSource) {
    const id = aircraft.spawn.id;
    const craft = this.craft.get(id);
    if (!craft) return;
    const cause = source ?? craft.cause ?? 'enemy-fire';
    increment(craft.stats.losses, cause);
    this.event('loss', { aircraft: id, source: cause, position: aircraft.state.position });
    this.endService(id, false);
    this.trackGap(aircraft);
  }

  trackGap(aircraft: Aircraft) {
    const id = aircraft.spawn.id;
    const craft = this.craft.get(id);
    if (!craft) return;
    if (craft.site) this.event('site-exit', { aircraft: id, site: craft.site });
    if (craft.tracking) this.event('track-gap', { aircraft: id });
    craft.tracking = false;
    craft.grounded = undefined;
    craft.site = undefined;
  }

  private siteAt(x: number, z: number, previous?: string) {
    let nearest: string | undefined;
    let best = Infinity;
    for (const [id, { position }] of this.sites) {
      const distance = (x - position[0]) ** 2 + (z - position[2]) ** 2;
      const radius = id === previous ? 285 : 250;
      if (distance <= radius ** 2 && distance < best) {
        nearest = id;
        best = distance;
      }
    }
    return nearest;
  }

  observe(aircraft: Aircraft, mode: RunSample['mode']) {
    const id = aircraft.spawn.id;
    const craft = this.craft.get(id);
    if (!craft) return;
    const { state, generation } = aircraft;
    const grounded = isGrounded(state);
    if (grounded) craft.groundTicks++;
    for (const row of craft.ammo) {
      const { slot } = row;
      const empty = (slot === 'gun' || slot === 'bomb' ? aircraft.weapons?.[slot] : aircraft.crew?.ammo[slot]) === 0;
      if (empty) row.ticks++;
      if (empty !== row.empty) this.event(empty ? 'empty' : 'ammo-restored', { aircraft: id, weapon: row.weapon });
      row.empty = empty;
    }
    if (generation !== craft.generation) this.trackGap(aircraft);
    if (craft.grounded !== undefined && craft.grounded !== grounded) {
      this.event(grounded ? 'landed' : 'takeoff', { aircraft: id, position: state.position });
    }
    craft.grounded = grounded;
    if (craft.tracking && this.tick < craft.nextSample) return;
    if (!craft.tracking) {
      this.event('track-start', { aircraft: id, position: state.position });
      craft.tracking = true;
      craft.generation = generation;
    }
    craft.nextSample = this.tick + SIM_HZ;
    if (this.samples.length >= maxSamples) {
      this.incomplete = true;
      return;
    }
    const [x, y, z] = state.position;
    const site = this.siteAt(x, z, craft.site);
    if (site !== craft.site) {
      if (craft.site) this.event('site-exit', { aircraft: id, site: craft.site, position: state.position });
      if (site) this.event('site-enter', { aircraft: id, site, position: state.position });
      craft.site = site;
    }
    this.samples.push({ ms: this.ms, tick: this.tick, aircraft: id, generation, x: round(x), y: round(y), z: round(z),
      speed: round(Math.hypot(...state.velocity)), heading: round(headingOf(state.orientation) * 180 / Math.PI),
      bank: round(bankAngle(state.orientation) * 180 / Math.PI), grounded, throttle: round(state.throttle),
      health: aircraft.health, site, mode });
  }

  startService(id: string, point: string, position: Vec3) {
    const craft = this.craft.get(id);
    if (!craft) return;
    craft.stats.services++;
    craft.service = { point, position: [...position], start: this.ms, restored: {}, health: 0, rearmed: false };
    this.event('service-start', { aircraft: id, site: point, position });
  }

  restore(id: string, amount: number, weapon?: WeaponId) {
    if (amount <= 0) return;
    const craft = this.craft.get(id);
    const service = craft?.service;
    if (!craft || !service) return;
    if (weapon) {
      increment(service.restored, weapon, amount);
      if (!service.rearmed) craft.stats.rearms++;
      service.rearmed = true;
    } else service.health += amount;
  }

  endService(id: string, complete: boolean) {
    const craft = this.craft.get(id);
    const service = craft?.service;
    if (!craft || !service) return;
    this.event('service-end', { aircraft: id, site: service.point, position: service.position, durationMs: this.ms - service.start,
      restored: service.restored, amount: service.health, complete });
    craft.service = undefined;
  }

  finish(outcome: RunOutcome) {
    if (this.summary) return this.summary;
    for (const [id, craft] of this.craft) {
      this.endService(id, false);
      craft.stats.groundSeconds = round(craft.groundTicks / SIM_HZ);
      for (const row of craft.ammo) if (row.ticks) increment(craft.stats.emptySeconds, row.weapon, round(row.ticks / SIM_HZ));
    }
    this.summary = { ...this.header, outcome, durationMs: this.ms, endedAt: this.header.startedAt + this.ms,
      objectives: this.completed.size, totalObjectives: this.objectiveCount, weapons: [...this.weapons.values()],
      craft: [...this.craft.values()].map(row => row.stats), ...(this.incomplete ? { traceIncomplete: true } : {}) };
    return this.summary;
  }

  batch(now: number): RunBatch | undefined {
    if (!this.summary && now < this.nextFlush && this.events.length < maxEvents / 2) return;
    return { header: this.header, sequence: this.sequence, throughMs: this.ms,
      samples: this.samples, events: this.events, summary: this.summary };
  }

  saved(now: number) {
    this.sequence++;
    this.events = [];
    this.samples = [];
    this.gunfire.clear();
    this.nextFlush = now + flushMs;
  }
}
