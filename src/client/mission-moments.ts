import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Object3D } from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { SIM_HZ } from '../shared/flight.ts';
import { mission } from '../shared/missions/catalog.ts';
import type { TheaterData } from '../shared/missions/theater/types.ts';
import type { AircraftSnapshot, Snapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';
import { siteProgress, targetsLeft } from './map-model.ts';
import { fitText } from './panel-surface.ts';
import { sendPicture } from './pictures.ts';

// Mission moments ([ADR 65](../../docs/adr/65-mission-pacing.md)): a young crewmate needs to feel progress. Each
// objective kill gets a chime and a banner with the targets left, a site that falls gets a double chime, a banner and a
// fireball, and a completed mission is announced for a few seconds before the debrief opens.

/** How long a mission's end is announced before the debrief opens, or the crew goes back to the hangar. */
export const announceTicks = 5 * SIM_HZ;

/**
 * When the announcement of a mission's end is over. A run is known by its game as well as its number, because every game
 * counts its runs from 0 and its ticks from its own start. By number alone, a first win in a new game waited for the clock
 * of the last one, which was once five minutes.
 */
export class MissionEnd {
  private seen?: { code: string; run: number; until: number };

  /** Call for every snapshot, and with none when the game is left. */
  receive(snapshot: Snapshot | undefined) {
    const { code, strike, tick, phase } = snapshot ?? {};
    if (!code || !strike || phase !== 'debrief') this.seen = undefined;
    else if (this.seen?.code !== code || this.seen.run !== strike.run) this.seen = { code, run: strike.run, until: tick! + announceTicks };
  }

  /** The tick it is over, once this client has seen the run end. */
  get until() { return this.seen?.until; }
}

export type MomentKind = 'kill' | 'bonus' | 'wave' | 'alarm' | 'checkpoint' | 'site' | 'complete';

export interface Moment {
  kind: MomentKind;
  title: string;
  detail: string;
  /** Where the last target fell, for a fireball. */
  position?: Vec3;
}

const andCheckpoint = ' · Checkpoint';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The biggest moment between two snapshots of one run: the mission completing, then a stage that announces itself, then
 * a site falling, then danger to what the crew defends, then an objective kill. Kills of optional guns and decoys pass without a moment.
 */
export function missionMoment(previous: StrikeSnapshot | undefined, strike: StrikeSnapshot | undefined): Moment | undefined {
  if (!previous || !strike || previous.run !== strike.run || previous.activity !== strike.activity) return;
  const definition = mission(strike.activity);
  if (strike.complete && !previous.complete) return { kind: 'complete', title: 'Mission complete', detail: definition.label };
  if (strike.complete || strike.theater?.failed || definition.objective === 'range' || definition.endless) return;
  const data = definition.theater;
  const saved = strike.theater?.checkpoint;
  const reached = saved && saved[0] !== previous.theater?.checkpoint?.[0] ? saved : undefined;
  const banner = strike.theater && data?.stages[strike.theater.stage]?.banner;
  if (banner && previous.theater?.stage !== strike.theater!.stage && (!banner.checkpoint || reached)) {
    return { kind: banner.checkpoint ? 'site' : 'wave', title: banner.title, detail: banner.detail };
  }
  const sites = data?.siteObjectives && strike.theater ? siteProgress(data, strike) : undefined;
  if (data && sites && previous.theater) {
    const before = siteProgress(data, previous);
    for (const [id, site] of sites) {
      if (!site.cleared || before.get(id)?.cleared || banner && !site.objective.secondary) continue;
      let primaries = 0;
      for (const other of sites.values()) if (other.open && !other.objective.secondary) primaries++;
      return { kind: 'site', title: `${data.sites[id]?.label ?? 'Site'} destroyed`,
        position: fallen(previous, strike, site.objective.groups) ?? data.sites[id]?.position,
        detail: (site.objective.secondary ? 'Bonus site cleared' :
          site.objective.repairs ? `${data.assets![site.objective.repairs].label} repaired` : primaries ? `${plural(primaries, 'site', 'sites')} to go` : 'Last site') +
          (reached ? andCheckpoint : '') };
    }
  }
  if (reached) return { kind: 'checkpoint', title: 'Checkpoint', detail: reached[1] };
  const alarm = data && assetAlarm(data, previous, strike);
  if (alarm) return alarm;
  let kills = 0, bonus = false, position: Vec3 | undefined;
  for (let i = 0; i < strike.targets.length; i++) {
    const before = previous.targets[i], after = strike.targets[i];
    if (!before || !after || before.health <= 0 || after.health > 0) continue;
    if (data) {
      const group = data.units[i]?.group;
      const site = group === undefined ? undefined : sites?.get(data.groups[group].site);
      if (!site?.objective.groups.includes(group!)) continue;
      bonus = Boolean(site.objective.secondary);
    }
    kills++;
    position = after.position ?? before.position;
  }
  if (!kills) return;
  const left = targetsLeft(strike, sites);
  return { kind: bonus ? 'bonus' : 'kill', position, title: kills > 1 ? `${kills} targets destroyed` : 'Target destroyed',
    detail: bonus ? 'Bonus target' : left === undefined ? '' : left ? `${left} left` : 'All targets down' };
}

/** Attackers closing on something the crew defends, or its health falling below full or half (ADR 97). */
function assetAlarm(data: TheaterData, previous: StrikeSnapshot, strike: StrikeSnapshot): Moment | undefined {
  const before = previous.theater?.assets, after = strike.theater?.assets;
  if (!data.assets || !before || !after) return;
  let index = 0;
  for (const [id, { label, health, alarm, route }] of Object.entries(data.assets)) {
    const was = before[index], now = after[index++];
    if (!alarm || !was || !now) continue;
    const fell = (share: number) => was[0] >= health * share && now[0] < health * share;
    if (now[0] && fell(1)) return { kind: 'alarm', title: `${label} under fire`,
      detail: route ? 'Attackers in range' : 'Attackers at the gate' };
    if (now[0] && fell(0.5)) return { kind: 'alarm', title: `${label} under fire`, detail: 'Half its health is gone' };
    const close = ({ targets }: StrikeSnapshot, [, x, , z]: readonly number[]) => data.units.some(({ attack, position }, i) => {
      const target = targets[i];
      if (attack?.asset !== id || !target || target.active === false || target.health <= 0) return false;
      const [tx, , tz] = target.position ?? position;
      return Math.hypot(tx - x, tz - z) < alarm;
    });
    if (close(strike, now) && !close(previous, was)) return { kind: 'alarm', title: `${label} in danger`, detail: `Attackers within ${alarm} m` };
  }
  return undefined;
}

/**
 * The mission often saves its checkpoint a tick after the site falls, so the two can arrive in separate snapshots. The
 * site keeps its banner and says both.
 */
export const joinMoments = (shown: Moment | undefined, next: Moment): Moment =>
  shown?.kind === 'site' && next.kind === 'checkpoint' ? { ...shown, detail: shown.detail + andCheckpoint } : next;

/** A full rearm is a checkpoint too ([ADR 96](../../docs/adr/96-checkpoints.md)). */
export function rearmMoment(previous: AircraftSnapshot | undefined, flight: AircraftSnapshot, strike: StrikeSnapshot): Moment | undefined {
  const { service } = flight;
  if (!mission(strike.activity).checkpoints || strike.complete || service?.percent !== 100 || previous?.generation !== flight.generation ||
    previous.service?.point !== service.point || previous.service.percent === 100) return;
  return { kind: 'checkpoint', title: 'Rearmed', detail: `Checkpoint · ${service.point}` };
}

/** Where one of a site's objective units fell between the snapshots. */
function fallen(previous: StrikeSnapshot, strike: StrikeSnapshot, groups: readonly string[]): Vec3 | undefined {
  const { units } = mission(strike.activity).theater!;
  for (let i = 0; i < strike.targets.length; i++) {
    if (!units[i] || !groups.includes(units[i].group)) continue;
    const before = previous.targets[i], after = strike.targets[i];
    if (before && after && before.health > 0 && after.health <= 0) return after.position ?? before.position;
  }
  return undefined;
}

const WIDTH = 1024;
const HEIGHT = 208;
const durations: Record<MomentKind, number> = { kill: 1800, bonus: 1800, wave: 3200, alarm: 3200, checkpoint: 3200, site: 3200, complete: Infinity };
const colors: Record<MomentKind, { title: string; detail: string; edge: string }> = {
  kill: { title: '#fff5e5', detail: '#ffdb91', edge: 'rgba(255, 196, 133, 0.9)' },
  bonus: { title: '#e5fbff', detail: '#9fe6ff', edge: 'rgba(120, 210, 255, 0.9)' },
  wave: { title: '#fff5e5', detail: '#ffdb91', edge: 'rgba(255, 196, 133, 0.9)' },
  alarm: { title: '#ffe9e4', detail: '#ffb9a8', edge: 'rgba(255, 92, 64, 0.95)' },
  checkpoint: { title: '#eafff2', detail: '#bbffdc', edge: 'rgba(120, 255, 180, 0.95)' },
  site: { title: '#eafff2', detail: '#bbffdc', edge: 'rgba(120, 255, 180, 0.95)' },
  complete: { title: '#ffffff', detail: '#bbffdc', edge: 'rgba(120, 255, 180, 1)' },
};

/**
 * The moment's banner, 26° wide and fixed in the view about 11° above the line of sight, above the gun sights and
 * clear of the pilot's head-up alert. It redraws only when a new moment or a new countdown second arrives.
 */
export class MomentBanner {
  private readonly canvas = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  private readonly material: MeshBasicMaterial;
  readonly mesh: Mesh;
  private kind: MomentKind = 'kill';
  private title = '';
  private detail = '';
  private shownAt = 0;

  constructor(head: Object3D) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.context = this.canvas.getContext('2d')!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.material = new MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false,
      toneMapped: false, fog: false });
    this.mesh = new Mesh(new PlaneGeometry(0.6, 0.6 * HEIGHT / WIDTH), this.material);
    this.mesh.name = 'Mission moment';
    this.mesh.renderOrder = 1002;
    this.mesh.frustumCulled = false;
    this.mesh.position.set(0, 0.25, -1.3);
    this.mesh.visible = false;
    head.add(this.mesh);
  }

  get showing() { return this.mesh.visible ? this.kind : undefined; }

  show(moment: Moment, now: number) {
    this.shownAt = now;
    this.draw(moment.kind, moment.title.toUpperCase(), moment.detail.toUpperCase());
  }

  /** The completion banner's countdown in whole seconds, to the debrief or, in VR, to the hangar. */
  countdown(seconds: number, next: 'DEBRIEF' | 'HANGAR') {
    if (this.showing !== 'complete') return;
    this.draw('complete', this.title, seconds > 0 ? `${next} IN ${seconds} S` : next);
  }

  hide() { this.mesh.visible = false; }

  update(now: number) {
    if (!this.mesh.visible) return;
    const remaining = durations[this.kind] - (now - this.shownAt);
    if (remaining <= 0) this.mesh.visible = false;
    else this.material.opacity = Math.min(1, remaining / 400);
  }

  private draw(kind: MomentKind, title: string, detail: string) {
    this.mesh.visible = true;
    this.material.opacity = 1;
    if (kind === this.kind && title === this.title && detail === this.detail) return;
    this.kind = kind;
    this.title = title;
    this.detail = detail;
    const { context } = this;
    const palette = colors[kind];
    context.clearRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = 'rgba(12, 20, 24, 0.78)';
    context.fillRect(8, 8, WIDTH - 16, HEIGHT - 16);
    context.strokeStyle = palette.edge;
    context.lineWidth = 8;
    context.strokeRect(8, 8, WIDTH - 16, HEIGHT - 16);
    const big = kind === 'site' || kind === 'complete';
    fitText(context, title, WIDTH / 2, detail ? 78 : HEIGHT / 2, WIDTH - 64, big ? 84 : 70, 44, palette.title);
    if (detail) fitText(context, detail, WIDTH / 2, 154, WIDTH - 64, 52, 34, palette.detail);
    sendPicture(this.texture);
  }
}
