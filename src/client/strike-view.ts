import {
  BufferGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, RingGeometry,
  Sprite, SpriteMaterial, Vector3, type World,
} from '@iwsdk/core';
import { clamp, rotateVector } from '../shared/flight-math.ts';
import { defenseCheckpoint, defenseDrones, defenseExit, defenseObjective, payloadReady } from '../shared/defense.ts';
import { rotorMarkerHeight, rotorTargets } from '../shared/rotor-strike.ts';
import { escortEnemies } from '../shared/escort.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { bombPoint, bombRadius, escortMarkerHeight, strikeMounts, strikeTargets, targetHealth, targetMarkerHeight, tracerSpeed } from '../shared/strike.ts';
import type { StrikeEvent, StrikeSnapshot } from '../shared/strike.ts';

const cueGold = 0xffcf76;
const cueReady = 0x9ff4c4;
const tracer = new CylinderGeometry(0.15, 0.15, 1, 5);
const burst = new IcosahedronGeometry(1, 1);
const markerStem = new CylinderGeometry(0.18, 0.18, 38, 4);
const markerStemMaterial = new MeshBasicMaterial({ color: 0xa69469 });
const up = new Vector3(0, 1, 0);

function marker(width: number, height: number, color: number, rotation = 0) {
  const sprite = new Sprite(new SpriteMaterial({ color, rotation, toneMapped: false }));
  sprite.scale.set(width, height, 1);
  return sprite;
}

function createEffect() {
  const mesh = new Mesh<BufferGeometry, MeshBasicMaterial>(tracer, new MeshBasicMaterial({ toneMapped: false }));
  mesh.visible = false;
  return { mesh, kind: 'gun' as StrikeEvent['kind'], until: 0, duration: 0, id: 0, tick: 0,
    origin: new Vector3(), direction: new Vector3(), distance: 0 };
}

class StrikeAudio {
  private context?: AudioContext;
  private motor?: OscillatorNode;
  private motorGain?: GainNode;
  private motorLevel = 0;

  constructor() {
    const enable = () => {
      if (typeof AudioContext === 'undefined') return;
      this.context ??= new AudioContext();
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', enable);
    window.addEventListener('keydown', enable);
  }

  play(kind: StrikeEvent['kind']) {
    const context = this.context;
    if (context?.state !== 'running') return;
    const sound = context.createOscillator();
    const level = context.createGain();
    const start = context.currentTime;
    const length = kind === 'incoming' || kind === 'hull' ? 0.18 : kind === 'burst' ? 0.23 : kind === 'gun' ? 0.075 : kind === 'impact' ? 0.25 : 0.13;
    const pitch = kind === 'incoming' ? 285 : kind === 'hull' ? 62 : kind === 'burst' ? 86 : kind === 'gun' ? 130 : kind === 'impact' ? 105 :
      kind === 'hit' ? 726 : kind === 'destroyed' ? 550 : 320;
    sound.type = kind === 'hull' || kind === 'burst' ? 'square' : kind === 'gun' || kind === 'impact' ? 'triangle' : 'sine';
    sound.frequency.setValueAtTime(pitch, start);
    sound.frequency.exponentialRampToValueAtTime(kind === 'destroyed' ? 820 : pitch * 0.52, start + length);
    level.gain.setValueAtTime(kind === 'hit' ? 0.045 : 0.085, start);
    level.gain.exponentialRampToValueAtTime(0.001, start + length);
    sound.connect(level).connect(context.destination);
    sound.onended = () => { sound.disconnect(); level.disconnect(); };
    sound.start();
    sound.stop(start + length);
  }

  moveTurret(amount: number) {
    const context = this.context;
    if (context?.state !== 'running') return;
    const level = Math.floor(clamp(amount, 0, 1) * 8) / 8;
    if (level === this.motorLevel) return;
    this.motorLevel = level;
    if (!this.motor) {
      this.motor = context.createOscillator();
      this.motorGain = context.createGain();
      this.motor.type = 'triangle';
      this.motorGain.gain.value = 0;
      this.motor.connect(this.motorGain).connect(context.destination);
      this.motor.start();
    }
    this.motor.frequency.setTargetAtTime(48 + level * 24, context.currentTime, 0.035);
    this.motorGain!.gain.setTargetAtTime(level * 0.025, context.currentTime, 0.06);
  }
}

export async function createStrikeView(world: World) {
  const [targets, trucks, drones] = await Promise.all([
    Promise.all(strikeTargets.map(() => world.assets.instantiate<Group>('rangeTarget'))),
    Promise.all([0, 1, 2].map(() => world.assets.instantiate<Group>('convoyTruck'))),
    Promise.all(defenseDrones.map(() => world.assets.instantiate<Group>('defenseDrone'))),
  ]);
  return new StrikeView(world, targets, trucks, drones);
}

export class StrikeView {
  private readonly root = new Group();
  private readonly effects = Array.from({ length: 24 }, createEffect);
  private readonly bombs = Array.from({ length: 8 }, () =>
    new Mesh(burst, new MeshBasicMaterial({ color: 0xffbc68, toneMapped: false })));
  private readonly dropCue = new Mesh(new RingGeometry(5.5, 7, 24).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: cueGold, side: DoubleSide, toneMapped: false }));
  private readonly targets;
  private readonly defenseCue = marker(16, 11, 0x69e2d5);
  private readonly convoy = new Group();
  private readonly convoyFrom = new Vector3();
  private readonly convoyTo = new Vector3();
  private movePeriod = 50;
  private readonly direction = new Vector3();
  private readonly end = new Vector3();
  private readonly audio = new StrikeAudio();
  private snapshot?: StrikeSnapshot;
  private tick = 0;
  private arrivedAt = 0;
  private lastEvent = 0;
  hitUntil = 0;
  dropReady = false;

  constructor(world: World, models: Group[], trucks: Group[], drones: Group[]) {
    this.root.name = 'Strike training range';
    this.root.visible = false;
    this.dropCue.name = 'Bomb landing cue';
    this.dropCue.visible = false;
    this.targets = strikeTargets.map((definition, index) => {
      const root = new Group();
      root.name = `Range target ${definition.id}`;
      root.position.set(...definition.position);
      const model = models[index];
      const diamond = marker(4.2, 4.2, cueGold, Math.PI / 4);
      // Raise the markers into the windscreen during the default approach.
      diamond.name = 'Objective diamond';
      diamond.position.y = targetMarkerHeight;
      const track = marker(8, 1.25, 0x2c2d26);
      track.name = 'Target health track';
      track.position.y = 43.5;
      const health = marker(7.4, 0.8, cueReady);
      health.position.y = 43.5;
      const stem = new Mesh(markerStem, markerStemMaterial);
      stem.position.y = 24;
      model.name = 'Range robot';
      const wreck = new Mesh(burst, new MeshBasicMaterial({ color: 0x393b36 }));
      wreck.position.y = 1.15;
      wreck.scale.set(3.6, 1.3, 2.6);
      wreck.visible = false;
      const drone = drones[index];
      drone.visible = false;
      root.add(model, drone, diamond, track, health, stem, wreck);
      this.root.add(root);
      return { root, model, drone, wreck, diamond, track, health, stem, from: new Vector3(), to: new Vector3() };
    });
    for (const bomb of this.bombs) {
      bomb.visible = false;
      bomb.scale.set(0.85, 0.85, 0.85);
      this.root.add(bomb);
    }
    for (const effect of this.effects) this.root.add(effect.mesh);
    this.root.add(this.dropCue);
    this.convoy.name = 'Friendly convoy';
    this.convoy.visible = false;
    trucks.forEach((truck, index) => {
      truck.position.set(0, 0, index * 11);
      this.convoy.add(truck);
    });
    const friendly = marker(7.4, 4.4, 0x69e2d5);
    friendly.name = 'Friendly convoy marker';
    friendly.position.set(0, escortMarkerHeight, 11);
    this.convoy.add(friendly);
    this.defenseCue.name = 'Sortie navigation marker';
    this.defenseCue.visible = false;
    this.root.add(this.convoy, this.defenseCue);
    world.createTransformEntity(this.root);
  }

  receive(snapshot: StrikeSnapshot | undefined, tick: number, now: number, flight?: AircraftSnapshot, observer = false, designation?: string | null) {
    this.root.visible = Boolean(snapshot);
    this.dropCue.visible = false;
    this.dropReady = false;
    if (!snapshot) {
      this.snapshot = undefined;
      this.lastEvent = 0;
      this.clearEffects();
      return;
    }
    const fresh = !this.snapshot || this.snapshot.run !== snapshot.run || this.snapshot.activity !== snapshot.activity;
    if (fresh) {
      this.clearEffects();
      if (!this.snapshot) this.lastEvent = snapshot.events.at(-1)?.id ?? 0;
    }
    this.snapshot = snapshot;
    this.tick = tick;
    this.movePeriod = clamp(now - this.arrivedAt, 33, 140);
    this.arrivedAt = now;
    const { defense } = snapshot;
    const rotorStrike = snapshot.activity === 'rotor-strike';
    const definitions = defense ? defenseDrones : snapshot.convoy ? escortEnemies : rotorStrike ? rotorTargets : strikeTargets;
    const markHeight = defense ? 8 : snapshot.convoy ? escortMarkerHeight : rotorStrike ? rotorMarkerHeight : targetMarkerHeight;
    const stage = defense?.stage;
    this.defenseCue.visible = stage === 'checkpoint' || stage === 'payload' || stage === 'exit';
    if (stage === 'checkpoint') this.defenseCue.position.set(...defenseCheckpoint);
    if (stage === 'payload') this.defenseCue.position.set(defenseObjective[0], defenseCheckpoint[1], defenseObjective[2]);
    if (stage === 'exit') this.defenseCue.position.set(...defenseExit);
    if (defense && flight && !observer) {
      this.dropReady = stage === 'payload' && payloadReady(flight.position);
    }
    this.defenseCue.material.color.setHex(this.dropReady ? cueReady : 0x69e2d5);
    this.convoy.visible = Boolean(snapshot.convoy);
    if (snapshot.convoy) {
      this.convoyTo.set(...snapshot.convoy.position);
      this.convoyFrom.copy(fresh ? this.convoyTo : this.convoy.position);
      this.convoy.position.copy(this.convoyFrom);
    }
    for (const [index, target] of this.targets.entries()) {
      const info = snapshot.targets[index];
      const newlyVisible = !target.root.visible || (Boolean(defense) && !target.drone.visible);
      target.root.visible = Boolean(info && info.active !== false);
      if (!info || !target.root.visible) continue;
      const definition = definitions[index];
      const hp = info.health;
      target.root.name = `Range target ${info.id}`;
      target.to.set(...(info.position ?? definition.position));
      target.from.copy(fresh || newlyVisible ? target.to : target.root.position);
      target.root.position.copy(target.from);
      target.diamond.position.y = markHeight;
      target.track.position.y = target.health.position.y = markHeight - 3.5;
      target.stem.position.y = (markHeight + 1) / 2;
      target.stem.scale.y = (markHeight - 9) / 38;
      target.diamond.visible = target.track.visible = target.health.visible = hp > 0;
      target.model.visible = target.stem.visible = !defense && hp > 0;
      target.drone.visible = Boolean(defense) && hp > 0;
      target.wreck.visible = !defense && hp === 0;
      if (defense) {
        this.direction.copy(target.to).sub(target.from);
        if (this.direction.lengthSq() > 0.01) target.drone.rotation.y = Math.atan2(-this.direction.x, -this.direction.z);
      }
      const maximum = targetHealth(snapshot.activity, definition);
      target.health.scale.x = 7.4 * (hp / maximum);
      target.health.material.color.setHex(hp * 2 <= maximum ? cueGold : cueReady);
      const marked = designation === info.id;
      target.diamond.material.color.setHex(marked ? 0x80eaff : cueGold);
      target.diamond.scale.set(marked ? 6.6 : 4.2, marked ? 6.6 : 4.2, 1);
    }
    if (!defense && !observer && !snapshot.complete && flight?.weapons && flight.weapons.bomb !== 0 && flight.weapons.bombReadyAt <= tick) {
      const offset = rotateVector(flight.orientation, ...strikeMounts.bomb.position);
      const point = bombPoint([flight.position[0] + offset[0], flight.position[1] + offset[1], flight.position[2] + offset[2]],
        rotateVector(flight.orientation, 0, 0, -1));
      this.dropReady = strikeTargets.some(({ position }, index) => (snapshot.targets[index]?.health ?? 0) > 0 &&
        Math.hypot(position[0] - point[0], position[2] - point[2]) <= bombRadius);
      this.dropCue.visible = true;
      this.dropCue.position.set(point[0], 0.28, point[2]);
      this.dropCue.material.color.setHex(this.dropReady ? cueReady : cueGold);
    }
    for (const event of snapshot.events) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      if (tick - event.tick > 12) continue;
      if (event.shot) {
        const tracer = this.effects[event.shot % this.effects.length];
        if (tracer.id === event.shot) tracer.mesh.visible = false;
      }
      const own = event.aircraftId === flight?.id && Boolean(event.station) === observer;
      if (event.kind === 'hit' || event.kind === 'destroyed') {
        if (own) this.hitUntil = now + 480;
      }
      if (flight && (own || event.kind === 'impact' || event.kind === 'destroyed' || event.kind === 'hull' || event.kind === 'incoming')) this.audio.play(event.kind);
      if (event.kind === 'drop' || event.kind === 'incoming' || event.kind === 'hull') continue;
      const effect = this.effects[event.id % this.effects.length];
      effect.id = event.id;
      effect.tick = event.tick;
      effect.kind = event.kind;
      effect.duration = event.kind === 'burst' ? 190 : event.kind === 'gun' ? 94 : event.kind === 'hit' ? 230 : 520;
      effect.until = now + effect.duration;
      const { mesh } = effect;
      mesh.visible = true;
      mesh.position.set(...event.position);
      if ((event.kind === 'gun' || event.kind === 'burst') && event.end) {
        mesh.geometry = tracer;
        mesh.material.color.setHex(event.kind === 'burst' ? 0x80eaff : cueGold);
        this.end.set(...event.end);
        effect.origin.copy(mesh.position);
        effect.direction.copy(this.end).sub(mesh.position);
        effect.distance = effect.direction.length();
        effect.direction.normalize();
        const width = event.kind === 'burst' ? 4.4 : 1;
        mesh.scale.set(width, 0, width);
        mesh.quaternion.setFromUnitVectors(up, effect.direction);
      } else {
        mesh.geometry = burst;
        mesh.quaternion.identity();
        mesh.material.color.setHex(event.kind === 'hit' ? cueReady : 0xff9b50);
      }
    }
  }

  private clearEffects() {
    for (const effect of this.effects) effect.mesh.visible = false;
    for (const bomb of this.bombs) bomb.visible = false;
    this.hitUntil = 0;
  }

  slewSound(amount: number) {
    this.audio.moveTurret(amount);
  }

  render(now: number) {
    if (!this.snapshot) return;
    if (this.snapshot.convoy || this.snapshot.defense) {
      const blend = clamp((now - this.arrivedAt) / this.movePeriod, 0, 1);
      this.convoy.position.lerpVectors(this.convoyFrom, this.convoyTo, blend);
      for (const target of this.targets) {
        if (target.root.visible) target.root.position.lerpVectors(target.from, target.to, blend);
      }
    }
    const tick = this.tick + Math.min(3, (now - this.arrivedAt) * 0.03);
    for (let i = 0; i < this.bombs.length; i++) {
      const mesh = this.bombs[i];
      const drop = this.snapshot.drops[i];
      mesh.visible = Boolean(drop && tick < drop.impact);
      if (!mesh.visible) continue;
      const t = clamp((tick - drop.start) / (drop.impact - drop.start), 0, 1);
      const height = drop.style ?
        drop.from[1] + (drop.to[1] - drop.from[1]) * t + (drop.style === 'glide' ? 12 * Math.sin(Math.PI * t) : 0) :
        drop.from[1] * (1 - t * t);
      mesh.material.color.setHex(drop.style === 'enemy' ? 0xff6c48 :
        drop.style === 'pulse' ? 0x80eaff : drop.style === 'glide' ? 0xe3a0ff : 0xffbc68);
      mesh.scale.setScalar(drop.style === 'enemy' ? 1.4 : 0.85);
      mesh.position.set(drop.from[0] + (drop.to[0] - drop.from[0]) * t, height,
        drop.from[2] + (drop.to[2] - drop.from[2]) * t);
    }
    for (const effect of this.effects) {
      if (!effect.mesh.visible) continue;
      if (effect.kind === 'gun' || effect.kind === 'burst') {
        const head = (tick - effect.tick) * tracerSpeed / 30;
        const tail = Math.max(0, head - (effect.kind === 'burst' ? 9 : 5));
        const front = Math.min(effect.distance, head);
        if (tail >= effect.distance) effect.mesh.visible = false;
        else {
          effect.mesh.position.copy(effect.origin).addScaledVector(effect.direction, (tail + front) / 2);
          effect.mesh.scale.y = Math.max(0, front - tail);
        }
      } else if (now >= effect.until) effect.mesh.visible = false;
      else {
        const progress = 1 - (effect.until - now) / effect.duration;
        effect.mesh.scale.setScalar((effect.kind === 'hit' ? 2.6 : 13) * Math.sin(progress * Math.PI));
      }
    }
  }
}
