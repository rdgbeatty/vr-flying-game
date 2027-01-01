import { CylinderGeometry, Mesh, MeshBasicMaterial, Quaternion, Euler, Vector3, type World } from '@iwsdk/core';
import { wrapAngle } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { clamp } from '../shared/flight-math.ts';
import { SIM_HZ } from '../shared/flight.ts';
import type { GlidePose, StrikeEvent, StrikeSnapshot } from '../shared/strike.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import type { GunTarget } from './gun-aim.ts';
import { StrikeBlast } from './strike-blast.ts';

// What a glide bomb's gunner sees when the bomb hits ([ADR 100](../../docs/adr/100-watch-the-bomb-hit.md)): its last second again,
// from a place beside the target, and then the target blowing up or still standing. The room has already settled the hit, so
// until the replay gets there this keeps it out of what the gunner's own view of the world receives.

/** How long the bomb is seen coming in, and how long its end is watched, in milliseconds. */
export const replayLead = 1000;
export const watchKill = 2800;
export const watchMiss = 2000;
/** How much longer its smoke is drawn, while the view goes black. */
const linger = 120;
/** How far from the target the gunner watches, and how high above it, in metres. */
const standoff = 50;
const heights = [14, 26, 48] as const;
/** The ways to watch from, in radians round the target from the way the bomb comes in. From the side, it crosses the view. */
const ways = [70, -70, 50, -50, 95, -95, 125, -125, 25, -25, 155, -155, 0, 180].map((angle) => angle * Math.PI / 180);
/** A target the bomb missed is kept in view from this near, in metres. */
const nearMiss = 48;
const clearance = 5;
const ticksPerMs = SIM_HZ / 1000;
const kept = 48;
const bombSize = 1.8;

const from: Vec3 = [0, 0, 0];
const to: Vec3 = [0, 0, 0];

/**
 * Writes into `out` where to watch `focus` from, for a bomb that comes in from `start` and hits at `impact`: the first place with
 * a clear view of all three, or of the end of it. The bomb's own way in is clear, so that is the last resort.
 */
export function vantage(terrain: Terrain, start: Vector3, impact: Vector3, focus: Vector3, out: Vector3) {
  const back = Math.atan2(start.x - impact.x, start.z - impact.z);
  const sees = (point: Vector3, lift: number) => {
    to[0] = point.x; to[1] = point.y + lift; to[2] = point.z;
    return !terrain.segmentBlocked(from, to);
  };
  for (const whole of [true, false]) for (const height of heights) for (const way of ways) {
    out.set(focus.x + Math.sin(back + way) * standoff, focus.y + height, focus.z + Math.cos(back + way) * standoff);
    out.toArray(from);
    if (from[1] < Math.max(terrain.heightAt(from[0], from[2]), terrain.seaLevel) + clearance || terrain.obstacleAt(from)) continue;
    if (sees(impact, 4) && sees(focus, 4) && (!whole || sees(start, 0))) return out;
  }
  return out.copy(start).add(new Vector3(0, 6, 0));
}

interface Sample { tick: number; x: number; y: number; z: number; yaw: number; pitch: number }
/** What the bomb changed, as it was before. */
type Before = StrikeSnapshot['targets'][number];

export class StrikeReplay {
  /** Where the gunner watches from, and the way to look, with the horizon level. */
  readonly eye = new Vector3();
  readonly turn = new Quaternion();
  /** How far to the left of north the target is, in radians. */
  heading = 0;
  /** It plays. */
  running = false;
  /** The gunner has seen enough, and is on the way back. */
  over = false;
  /** The bomb has not hit yet, as the gunner sees it. */
  holding = false;
  /** The bomb destroyed something. */
  killed = false;
  /** What the room said about the hit, for when the gunner sees it. */
  readonly events: StrikeEvent[] = [];
  private readonly blast = new StrikeBlast();
  private readonly bomb: Mesh;
  private readonly trail = new Mesh(new CylinderGeometry(0.1, 0.34, 20, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 11),
    new MeshBasicMaterial({ color: 0xf4ecff, transparent: true, opacity: 0.35, depthWrite: false }));
  private readonly samples: Sample[] = Array.from({ length: kept }, () => ({ tick: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }));
  private count = 0;
  private flight = 0;
  private shot = 0;
  private readonly before = new Map<string, Before>();
  private readonly impact = new Vector3();
  private readonly start = new Vector3();
  private readonly focus = new Vector3();
  private readonly fallen = new Vector3();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private hitTick = 0;
  private hitAt = 0;
  private endAt = 0;

  /** `model` is the flown bomb, which is drawn larger here. */
  constructor(world: World | undefined, model: Mesh) {
    this.bomb = new Mesh(model.geometry, model.material);
    this.bomb.name = 'Replayed Glide bomb';
    this.bomb.scale.setScalar(bombSize);
    this.bomb.visible = false;
    this.bomb.add(this.trail);
    world?.createTransformEntity(this.bomb);
    world?.createTransformEntity(this.blast.root);
  }

  /** Remembers the last moments of the gunner's bomb. */
  record(pose: GlidePose, tick: number) {
    if (pose.id !== this.flight) {
      this.flight = pose.id;
      this.count = 0;
    }
    if (this.count && this.sample(this.count - 1).tick >= tick) return;
    this.write(tick, pose.position, pose.yaw, pose.pitch);
  }

  private sample(index: number) { return this.samples[index % kept]; }

  private write(tick: number, [x, y, z]: Vec3, yaw: number, pitch: number) {
    Object.assign(this.sample(this.count++), { tick, x, y, z, yaw, pitch });
  }

  /**
   * Starts at `now` if the recorded bomb hit something in `strike`, and says whether it did. `targets` are where the ones in
   * `previous` stand.
   */
  begin(previous: StrikeSnapshot | undefined, strike: StrikeSnapshot, targets: readonly GunTarget[], terrain: Terrain, now: number) {
    const hit = strike.events.find(({ kind, shot }) => kind === 'impact' && shot === this.flight);
    if (!hit || !this.count || !previous || previous.run !== strike.run) return false;
    const last = this.sample(this.count - 1);
    if (hit.tick > last.tick) this.write(hit.tick, hit.position, last.yaw, last.pitch);
    this.shot = this.flight;
    this.hitTick = hit.tick;
    this.impact.fromArray(hit.position);
    this.events.length = 0;
    for (const event of strike.events) if (event.shot === this.shot) this.events.push(event);
    this.before.clear();
    this.killed = false;
    let nearest = Infinity;
    this.focus.copy(this.impact);
    for (let i = 0; i < strike.targets.length; i++) {
      const was = previous.targets[i], is = strike.targets[i], at = targets[i]?.position;
      if (!was || !at || was.active === false || !was.health) continue;
      if (is.health !== was.health || is.active !== was.active) this.before.set(was.id, was);
      const fell = !is.health, distance = Math.hypot(at.x - this.impact.x, at.y - this.impact.y, at.z - this.impact.z);
      // One that it destroyed comes before one it only reached or missed.
      if (fell && !this.killed) nearest = Infinity;
      if (this.killed && !fell || distance >= nearest || distance > nearMiss) continue;
      nearest = distance;
      this.killed = fell;
      this.fallen.set(at.x, at.y, at.z);
      this.focus.copy(this.fallen).lerp(this.impact, 0.5);
    }
    this.hitAt = now + replayLead;
    this.endAt = this.hitAt + (this.killed ? watchKill : watchMiss);
    this.place(this.hitTick - replayLead * ticksPerMs);
    this.start.copy(this.bomb.position);
    vantage(terrain, this.start, this.impact, this.focus, this.eye);
    const x = this.focus.x - this.eye.x, y = this.focus.y + 6 - this.eye.y, z = this.focus.z - this.eye.z;
    this.heading = Math.atan2(-x, -z);
    this.turn.setFromEuler(this.angles.set(Math.atan2(y, Math.hypot(x, z)), this.heading, 0));
    this.blast.light(this.impact, this.killed ? this.fallen : undefined);
    this.running = this.holding = true;
    this.over = false;
    return true;
  }

  /** What the gunner's view of the world may know of `strike` yet: nothing of the hit until they have seen it. */
  hide(strike: StrikeSnapshot): StrikeSnapshot {
    if (!this.shot || !this.holding && !strike.events.some(({ shot }) => shot === this.shot)) return strike;
    const events = strike.events.filter(({ shot }) => shot !== this.shot);
    if (!this.holding) return { ...strike, events };
    return { ...strike, events, targets: strike.targets.map((target) => {
      const was = this.before.get(target.id);
      return was ? { ...target, health: was.health, active: was.active } : target;
    }) };
  }

  /** Moves the picture on. Says when the bomb hits, and when the gunner has seen enough. */
  update(now: number): 'hit' | 'over' | undefined {
    if (!this.running) return undefined;
    const coming = this.hitAt - now;
    this.bomb.visible = coming > 0;
    if (coming > 0) this.place(this.hitTick - coming * ticksPerMs);
    this.blast.render(-coming / 1000);
    if (coming <= 0 && this.holding) {
      this.holding = false;
      return 'hit';
    }
    if (now >= this.endAt + linger) this.stop();
    if (now < this.endAt || this.over) return undefined;
    this.over = true;
    return 'over';
  }

  /** Puts the bomb where it was at a server tick, fractional. */
  private place(tick: number) {
    let i = Math.max(1, this.count - kept + 1);
    while (i < this.count - 1 && this.sample(i).tick < tick) i++;
    const b = this.sample(Math.min(i, this.count - 1)), a = this.count > 1 ? this.sample(i - 1) : b;
    const share = b.tick > a.tick ? clamp((tick - a.tick) / (b.tick - a.tick), 0, 1) : 1;
    this.bomb.position.set(a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share, a.z + (b.z - a.z) * share);
    this.bomb.rotation.set(a.pitch + (b.pitch - a.pitch) * share, -(a.yaw + wrapAngle(b.yaw - a.yaw) * share), 0, 'YXZ');
  }

  /** Ends it. The gunner's world catches up with the next snapshot. */
  stop() {
    this.running = this.holding = this.bomb.visible = false;
    this.blast.hide();
  }

  /** Forgets the last bomb as well: a new room, run or aircraft. */
  clear() {
    this.stop();
    this.count = this.flight = this.shot = this.events.length = 0;
  }

  /** Shows everything there is for one picture, so its shaders are built before the first hit. */
  warm<T>(draw: () => T) {
    const { bomb, blast: { root } } = this, shown = [bomb.visible, root.visible] as const;
    bomb.visible = root.visible = true;
    try { return draw(); } finally { [bomb.visible, root.visible] = shown; }
  }
}

