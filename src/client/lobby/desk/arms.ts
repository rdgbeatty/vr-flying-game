import { CylinderGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3, type Group, type Object3D } from '@iwsdk/core';
import { PuffMaterial } from '../../../look/puff-material.ts';
import { aircraftDefinition, muzzlePoint, type Archetype, type Vec3 } from '../../../shared/aircraft.ts';
import { SIM_HZ } from '../../../shared/flight.ts';
import type { Shot } from '../../audio/mixer.ts';
import { ball, box, deg, drum, fuse, group, moving, pi } from '../dispatch/parts.ts';
import { chest, deck, rim, top, trayAt } from './bench.ts';
import { sides, type HandInput, type Side } from './hands.ts';
import type { Thing } from './things.ts';

// A toy aircraft in the hand fires its guns with the trigger and drops a bomb with A or X (ADR 102). It is play: nothing
// on the desk changes, and nothing is sent. Everything here is in the room, in metres, and nothing allocates per frame.

/** Metres a second. A round leaves this fast, and a falling bomb gains this much each second, slowly enough to watch. */
const pace = 3, gravity = 3.5;
/** Seconds that a round flies, and seconds between two bombs. */
const lives = 1.6, reload = 0.2;
/** A hand cannot throw a bomb faster than this. */
const thrown = 3;
/** How long a streak is, and how big a bomb's burst gets, in metres, and how long it lasts. */
const streak = 0.036, blast = 0.055, lasts = 0.55, flash = 0.13;
/** Half a round's thickness for each metre from the eye, and at the least, because a player sees most of them from behind. */
const thick = 0.0024, least = 0.0018;
/** What an aircraft without a bomb rack of its own drops one from. */
const belly: Vec3 = [0, -0.6, 0];
/** The hangar's floor, which ends at the doors, and the apron below it. */
const floor = { x: 4.5, z: -2.34 }, apron = -0.94;

/** Whether `p` is inside the desk, the cabinet, the map or the floor. `turn` is the desk's, in radians to the left. */
export function solid({ x, y, z }: Vector3, turn: number) {
  if (y < apron || (y < 0 && Math.abs(x) < floor.x && z > floor.z)) return true;
  const r = Math.hypot(x, z);
  if (r > rim.outer + 0.05 || y > 1.2 || y < top - 0.16) return false;
  let angle = (Math.atan2(x, -z) + turn) / deg;
  angle -= 360 * Math.round((angle - (rim.from + rim.to) / 2) / 360);
  if (y < top && r > rim.inner && r < rim.outer && angle > rim.from && angle < rim.to) return true;
  if (y > top && y < deck.high && r > chest.r && angle > deck.from && angle < deck.to) return true;
  // The map's tray, as it leans.
  const c = Math.cos(turn), s = Math.sin(turn), across = x * c - z * s, up = y - trayAt.y, back = x * s + z * c - trayAt.z;
  const lean = trayAt.lean * deg, high = up * Math.cos(lean) + back * Math.sin(lean), deep = back * Math.cos(lean) - up * Math.sin(lean);
  return high > -0.045 && high < 0.012 && Math.hypot(across / 0.327, deep / 0.22) < 1;
}

interface Shell { left: number; readonly at: Vector3; readonly go: Vector3 }
const shells = (count: number): Shell[] => Array.from({ length: count }, () => ({ left: 0, at: new Vector3(), go: new Vector3() }));
/** The one that has been spent the longest. */
const spare = <T extends { left: number }>(pool: T[]) => pool.reduce((best, next) => (next.left < best.left ? next : best));

/** What one hand does with the toy in it. */
interface Trigger {
  toy?: Thing;
  /** The trigger has been up since the toy was taken, so it is not what holds it. */
  armed: boolean;
  wait: number;
  reload: number;
  pressed: boolean;
  readonly last: Vector3;
  readonly speed: Vector3;
}
const trigger = (): Trigger => ({ armed: false, wait: 0, reload: 0, pressed: true, last: new Vector3(), speed: new Vector3() });

const ahead = new Vector3(0, 0, -1), one = new Vector3(1, 1, 1);

export class Arms {
  private readonly rounds = shells(40);
  private readonly sparks = shells(16);
  private readonly bombs: (Shell & { root: Group; nose: Vector3; side: Side })[];
  private readonly bursts: (Shell & { mesh: Mesh<IcosahedronGeometry, PuffMaterial> })[];
  private readonly streaks = new InstancedMesh(new CylinderGeometry(1, 1, 1, 6).rotateX(pi / 2), new MeshBasicMaterial({ color: 0xffb41f, toneMapped: false }), this.rounds.length);
  private readonly flashes = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ color: 0xffb347, toneMapped: false }), this.sparks.length);
  private readonly hands = { left: trigger(), right: trigger() };
  private readonly room: Object3D;
  private readonly sound: (name: Shot, volume: number, rate?: number) => void;
  /** Frames in which one of each is drawn too small to see, so the first shot is not a stumble. */
  private fresh = 2;
  private readonly inverse = new Matrix4();
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly size = new Vector3();
  private readonly step = new Vector3();
  private readonly way = new Vector3();
  private readonly muzzle = new Vector3();
  private readonly barrel: Vec3 = [0, 0, 0];

  constructor(room: Object3D, sound: (name: Shot, volume: number, rate?: number) => void) {
    this.room = room;
    this.sound = sound;
    for (const mesh of [this.streaks, this.flashes]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      room.add(moving(mesh));
    }
    this.bombs = shells(6).map((shell) => {
      const root = moving(group(room));
      ball(root, 0.0062, 0.0062, 0.0155, 0xf5b921);
      drum(root, 0.0064, 0.0025, 0x24343a, 0, 0, -0.006, 0.0064, 12).rotation.x = pi / 2;
      box(root, 0.0155, 0.0012, 0.008, 0x24343a, 0, 0, 0.0145);
      box(root, 0.0012, 0.0155, 0.008, 0x24343a, 0, 0, 0.0145);
      fuse(root);
      root.visible = false;
      return { ...shell, root, nose: new Vector3(), side: 'right' };
    });
    const puff = new IcosahedronGeometry(1, 2);
    this.bursts = shells(6).map((shell) => {
      const mesh = moving(new Mesh(puff, new PuffMaterial({ color: 0xffa040, fire: true })));
      mesh.visible = false;
      room.add(mesh);
      return { ...shell, mesh };
    });
  }

  /** How many rounds, bombs and bursts there are to see. */
  get flying() {
    const count = (pool: Shell[]) => pool.filter(({ left }) => left > 0).length;
    return { rounds: count(this.rounds), bombs: count(this.bombs), bursts: count(this.bursts) };
  }

  /** Where they are in the room, for the tests. */
  targets(add: (name: string, at: Vector3) => void) {
    for (const [name, pool] of [['round', this.rounds], ['bomb', this.bombs], ['burst', this.bursts]] as const)
      for (const { left, at } of pool) if (left > 0) add(name, at);
  }

  clear() {
    for (const pool of [this.rounds, this.sparks, this.bombs, this.bursts]) for (const shell of pool) shell.left = 0;
    for (const side of sides) this.hands[side].toy = undefined;
  }

  /** `held` is the toy aircraft in each hand, `turn` the desk's, and `eye` the player's in the room. Call once the toys are where the hands have them. */
  update(dt: number, held: Record<Side, Thing | undefined>, input: Record<Side, HandInput>, turn: number, eye: Vector3) {
    this.inverse.copy(this.room.matrixWorld).invert();
    for (const side of sides) this.work(side, held[side], input[side], dt);
    this.fly(dt, turn);
    this.draw(eye);
  }

  private work(side: Side, toy: Thing | undefined, { trigger, grip, release, pulse }: HandInput, dt: number) {
    const hand = this.hands[side], pressed = release && !hand.pressed;
    hand.pressed = release;
    hand.wait = Math.max(0, hand.wait - dt);
    hand.reload = Math.max(0, hand.reload - dt);
    if (toy !== hand.toy) {
      hand.toy = toy;
      hand.armed = false;
      hand.speed.set(0, 0, 0);
      if (toy) hand.last.copy(toy.node.position);
    }
    if (!toy?.plane) return;
    if (dt > 0) hand.speed.lerp(this.step.copy(toy.node.position).sub(hand.last).divideScalar(dt), 1 - Math.exp(-20 * dt));
    hand.last.copy(toy.node.position);
    if (!trigger) hand.armed = true;
    const fires = hand.armed && trigger && grip && !hand.wait, drops = pressed && !hand.reload;
    if (!fires && !drops) return;
    // The model's own space is the aircraft's, in full-size metres, so everything leaves from where the real one's does.
    const craft = toy.node.getObjectByName('Airframe');
    if (!craft) return;
    craft.updateWorldMatrix(true, false);
    this.matrix.multiplyMatrices(this.inverse, craft.matrixWorld);
    if (fires) {
      hand.wait = this.fire(toy.plane, hand.speed);
      pulse(0.22, 18);
    }
    if (drops) {
      hand.reload = reload;
      this.drop(toy.plane, hand.speed, side);
      pulse(0.4, 35);
    }
  }

  /** Fires the pilot's gun, or the gunner's where the pilot has none. Returns the seconds until the next round. */
  private fire(plane: Archetype, speed: Vector3) {
    const { weaponMounts, aimMount, crewMounts } = aircraftDefinition(plane);
    if (weaponMounts) {
      this.shoot(weaponMounts.gun.position, 0, speed);
      this.sound('gun', 0.2, plane === 'swift' ? 1.6 : 1.4);
      return weaponMounts.gun.cooldown / SIM_HZ;
    }
    for (const barrel of [-1, 1]) this.shoot(muzzlePoint(aimMount!, 0, 0, barrel, this.barrel), aimMount!.heading ?? 0, speed);
    this.sound('gun', 0.2, 1.2);
    return crewMounts!.turret.cooldown / SIM_HZ;
  }

  private shoot(from: Readonly<Vec3>, heading: number, speed: Vector3) {
    const round = spare(this.rounds);
    round.left = lives;
    round.at.fromArray(from).applyMatrix4(this.matrix);
    round.go.set(-Math.sin(heading), 0, -Math.cos(heading)).transformDirection(this.matrix).multiplyScalar(pace).add(speed);
    this.spark(round.at);
  }

  /** A flash, at the muzzle and where a round strikes. */
  private spark(at: Vector3) {
    const spark = spare(this.sparks);
    spark.left = flash;
    spark.at.copy(at);
  }

  private drop(plane: Archetype, speed: Vector3, side: Side) {
    const bomb = spare(this.bombs);
    bomb.left = 3;
    bomb.side = side;
    bomb.at.fromArray(aircraftDefinition(plane).weaponMounts?.bomb.position ?? belly).applyMatrix4(this.matrix);
    bomb.go.copy(speed).clampLength(0, thrown);
    bomb.nose.copy(ahead).transformDirection(this.matrix);
    this.sound('latch', 0.34, 1.25);
  }

  /** Moves `shell`, and stops it in the first thing it meets. */
  private travel({ at, go }: Shell, dt: number, turn: number) {
    const steps = Math.max(1, Math.ceil((go.length() * dt) / 0.012));
    this.step.copy(go).multiplyScalar(dt / steps);
    for (let i = 0; i < steps; i++) {
      at.add(this.step);
      if (!solid(at, turn)) continue;
      at.addScaledVector(this.step, -0.5);
      return true;
    }
    return false;
  }

  private fly(dt: number, turn: number) {
    for (const round of this.rounds) {
      if (round.left <= 0) continue;
      round.left -= dt;
      if (!this.travel(round, dt, turn)) continue;
      round.left = 0;
      this.spark(round.at);
      this.sound('tap', 0.09, 1.7);
    }
    for (const spark of this.sparks) spark.left = Math.max(0, spark.left - dt);
    for (const burst of this.bursts) burst.left = Math.max(0, burst.left - dt);
    for (const bomb of this.bombs) {
      if (bomb.left <= 0) continue;
      bomb.left -= dt;
      bomb.go.y -= gravity * dt;
      if (!this.travel(bomb, dt, turn)) continue;
      bomb.left = 0;
      const burst = spare(this.bursts);
      burst.left = lasts;
      burst.at.copy(bomb.at);
      this.sound('blast', 0.3, 1.5);
    }
  }

  private draw(eye: Vector3) {
    const { matrix, size, streaks, flashes, turn, way } = this, fresh = this.fresh > 0;
    if (fresh) this.fresh--;
    let count = 0;
    for (const { left, at, go } of this.rounds) {
      if (left <= 0) continue;
      turn.setFromUnitVectors(ahead, way.copy(go).normalize());
      const wide = Math.max(least, thick * eye.distanceTo(at));
      streaks.setMatrixAt(count++, matrix.compose(this.muzzle.copy(at).addScaledVector(way, streak / 2), turn, size.set(wide, wide, streak)));
    }
    if (fresh && !count) streaks.setMatrixAt(count++, matrix.makeScale(1e-4, 1e-4, 1e-4));
    streaks.count = count;
    streaks.instanceMatrix.needsUpdate = count > 0;
    count = 0;
    for (const { left, at } of this.sparks)
      if (left > 0) flashes.setMatrixAt(count++, matrix.compose(at, turn.identity(), size.setScalar((0.008 * left) / flash)));
    if (fresh && !count) flashes.setMatrixAt(count++, matrix.makeScale(1e-4, 1e-4, 1e-4));
    flashes.count = count;
    flashes.instanceMatrix.needsUpdate = count > 0;
    for (const { left, at, go, nose, root } of this.bombs) {
      root.visible = left > 0 || fresh;
      root.position.copy(at);
      root.scale.copy(one).multiplyScalar(left > 0 ? 1 : 1e-4);
      // Its nose comes round to the way it falls.
      if (left > 0) root.quaternion.setFromUnitVectors(ahead, way.copy(nose).multiplyScalar(0.5).add(go).normalize());
    }
    for (const { left, at, mesh } of this.bursts) {
      const gone = 1 - left / lasts;
      mesh.visible = left > 0 || fresh;
      mesh.position.copy(at);
      mesh.scale.setScalar(left > 0 ? blast * (1 - (1 - gone) ** 3) + 0.004 : 1e-4);
      mesh.material.setOpacity(1 - gone * gone);
    }
  }
}
