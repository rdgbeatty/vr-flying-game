import {
  defenseCheckpoint, defenseDrones, defenseExit, defenseTuning, payloadReady,
  type DefenseIntensity, type DefenseSnapshot,
} from '../shared/defense.ts';
import type { FlightPose } from '../shared/flight-state.ts';
import { orientationFromEuler, rotateVector, type Vec3 } from '../shared/flight-math.ts';

export interface DefenseDroneState {
  position: Vec3;
  health: number;
  active?: boolean;
  nextShot: number;
  wave?: number;
}

function nearGate([x, y, z]: Vec3, gate: Vec3) {
  return Math.hypot(x - gate[0], z - gate[2]) <= 78 && Math.abs(y - gate[1]) <= 63;
}

export class DefenseSortie {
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
    const { interval, damage } = defenseTuning[this.state.intensity];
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
      if (this.age >= drone.nextShot) {
        drone.nextShot = this.age + interval;
        fire(drone.position, damage);
      }
    }
  }
}
