import {
  defenseCheckpoint, defenseDrones, defenseExit, defenseObjective, defenseTuning, payloadReady,
  type DefenseIntensity, type DefenseSnapshot,
} from '../../shared/missions/defense.ts';
import type { FlightPose } from '../../shared/flight-state.ts';
import { orientationFromEuler, rotateVector, type Vec3 } from '../../shared/flight-math.ts';
import type { Objective, ObjectiveHost, ObjectiveStep, Target } from './objective.ts';

export interface DefenseDroneState {
  position: Vec3;
  health: number;
  active?: boolean;
  nextShot: number;
  wave?: number;
}

/** Fires a defense drone on its difficulty-adjusted cooldown. */
export function fireDefenseDrone(drone: DefenseDroneState, tick: number, { interval, damage }: typeof defenseTuning[DefenseIntensity],
  fire: (from: Vec3, damage: number) => void) {
  if (tick < drone.nextShot) return;
  drone.nextShot = tick + interval;
  fire(drone.position, damage);
}

function nearGate([x, y, z]: Vec3, gate: Vec3) {
  return Math.hypot(x - gate[0], z - gate[2]) <= 78 && Math.abs(y - gate[1]) <= 63;
}

class DefenseSortie {
  readonly state: DefenseSnapshot;
  readonly endless: boolean;
  private age = 0;

  constructor(intensity: DefenseIntensity, endless: boolean) {
    this.endless = endless;
    this.state = { intensity, hull: 100, stage: endless ? 'survive' : 'checkpoint', wave: 0 };
  }

  get failed() { return this.state.stage === 'lost'; }

  release(position: Vec3) {
    if (this.state.stage !== 'payload' || !payloadReady(position)) return false;
    this.state.stage = 'delivery';
    return true;
  }

  delivered() {
    if (this.state.stage === 'delivery') this.state.stage = 'exit';
  }

  damage(amount: number) {
    this.state.hull = Math.max(0, this.state.hull - amount);
    if (this.state.hull === 0) this.state.stage = 'lost';
  }

  fail() { this.damage(this.state.hull); }

  step(pose: FlightPose, drones: DefenseDroneState[], fire: (from: Vec3, damage: number) => void) {
    this.age++;
    if (this.state.stage === 'checkpoint' && nearGate(pose.position, defenseCheckpoint)) this.state.stage = 'payload';
    if (this.state.stage === 'exit' && nearGate(pose.position, defenseExit)) {
      this.state.stage = 'secured';
      return;
    }

    const [fx, , fz] = rotateVector(pose.orientation, 0, 0, -1);
    const heading = orientationFromEuler(0, Math.atan2(-fx, -fz), 0);
    const tuning = defenseTuning[this.state.intensity];
    const cycle = this.endless ? Math.floor(this.age / 480) : 0;
    const cycleTick = this.age - cycle * 480;
    for (let i = 0; i < drones.length; i++) {
      const drone = drones[i];
      const spec = defenseDrones[i];
      const wave = cycle * 2 + spec.wave;
      const spawn = drone.wave !== wave && cycleTick >= spec.spawnTick;
      if (!spawn && (!drone.active || !drone.health)) continue;
      const offset = rotateVector(heading, ...spec.offset);
      const drift = 15 * Math.sin((cycleTick - spec.spawnTick) * 0.033 + i);
      const x = pose.position[0] + offset[0] + drift;
      const y = Math.max(22, pose.position[1] + offset[1] + 4 * Math.sin(this.age * 0.047));
      const z = pose.position[2] + offset[2];
      if (spawn) {
        drone.health = spec.health;
        drone.wave = wave;
        drone.position = [x + offset[0] * 0.50, y + 12, z + offset[2] * 0.52];
        drone.nextShot = this.age + 30 + i * 6;
        drone.active = true;
        this.state.wave = Math.max(this.state.wave, wave);
      }
      drone.position[0] += (x - drone.position[0]) * 0.060;
      drone.position[1] += (y - drone.position[1]) * 0.060;
      drone.position[2] += (z - drone.position[2]) * 0.060;
      fireDefenseDrone(drone, this.age, tuning, fire);
    }
  }
}

const SECURED_POINTS = 200;
const PAYLOAD_POINTS = 150;

/**
 * Defend the lead aircraft from drone waves. The full sortie adds a checkpoint, a payload drop and an exit gate.
 * Endless defense repeats the waves for score.
 */
export class DefenseObjective implements Objective {
  private sortie: DefenseSortie;

  constructor(intensity: DefenseIntensity, endless: boolean) {
    this.sortie = new DefenseSortie(intensity, endless);
  }

  get failed() { return this.sortie.failed; }
  get wave() { return this.sortie.state.wave; }

  /** Drones wait offstage until their wave. */
  prepare(target: Target) {
    target.active = false;
    target.wave = undefined;
  }

  restart() {
    this.sortie = new DefenseSortie(this.sortie.state.intensity, this.sortie.endless);
  }

  step(host: ObjectiveHost, { lead, pilotPresent, finished }: ObjectiveStep) {
    if (!pilotPresent) {
      host.holdDrops();
      return;
    }
    if (!lead || finished) return;
    const stage = this.sortie.state.stage;
    host.stage?.(stage);
    this.sortie.step(lead, host.targets as Target[], (from, damage) => host.fireAtLead(from, damage));
    if (stage !== this.sortie.state.stage) host.stage?.(this.sortie.state.stage);
    if (this.sortie.state.stage === 'secured') {
      host.achieve?.('exit');
      host.addScore(SECURED_POINTS);
      host.complete();
      host.clearDrops();
    }
  }

  destroyed() {}

  release(position: Vec3) {
    return this.sortie.release(position) ? 'payload' as const : false;
  }

  /** Where a released payload lands. */
  get payloadTarget() { return defenseObjective; }

  enemyHit(host: ObjectiveHost, damage: number) {
    this.sortie.damage(damage);
    if (this.sortie.failed) host.clearDrops();
  }

  payloadDelivered(host: ObjectiveHost) {
    this.sortie.delivered();
    host.stage?.(this.sortie.state.stage);
    host.achieve?.('payload');
    host.addScore(PAYLOAD_POINTS);
  }

  leadLost() { this.sortie.fail(); }

  snapshot() { return { defense: { ...this.sortie.state } }; }
}

