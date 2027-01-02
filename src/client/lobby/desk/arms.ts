import { CylinderGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3, type Group, type Object3D } from '@iwsdk/core';
import { PuffMaterial } from '../../../look/puff-material.ts';
import { aircraftDefinition, muzzlePoint, type Archetype, type Vec3 } from '../../../shared/aircraft.ts';
import { SIM_HZ } from '../../../shared/flight.ts';
import { rocketFlight } from '../../../shared/weapons.ts';
import type { Shot } from '../../audio/mixer.ts';
import { ball, box, drum, flat, fuse, ivory, group, moving, pi } from '../dispatch/parts.ts';
import { sides, type HandInput, type Side } from './hands.ts';
import { stand, type Solids } from './solids.ts';
import type { Thing } from './things.ts';

// A toy aircraft in the hand fires its guns with the trigger, and with A or X whatever the real one's pilot or gunner has
// besides: a bomb, the Kestrel's pair of rockets, or the Portside's cannon (ADR 103). It is play: nothing
// on the desk changes, and nothing is sent. Everything here is in the room, in metres, and nothing allocates per frame.

/** Metres a second. A round leaves this fast, and a falling bomb gains this much each second, slowly enough to watch. */
const pace = 3, gravity = 3.5;
/** A rocket leaves slowly and gains this much each second. */
const leaves = 0.7, thrust = 7;
/** Seconds that a round or a rocket flies, and seconds between two bombs, two pairs of rockets and two cannon shells. */
const lives = 1.6, reload = { bomb: 0.2, rocket: 0.4, cannon: 0.5 };
/** A hand cannot throw a bomb faster than this. */
const thrown = 3;
/** How long a streak is, and how big a bomb's burst gets, in metres, and how long it lasts. */
const streak = 0.036, blast = 0.055, small = 0.04, lasts = 0.55, flash = 0.13;
/** How far off a surface something that strikes it stops, in metres, so that what is drawn there can be seen. */
const skin = 0.002;
/** Half a round's thickness for each metre from the eye, and at the least, because a player sees most of them from behind. */
const thick = 0.0024, least = 0.0018;

/** `own` is the toy that it came out of, which does not stop it. */
interface Shell { left: number; readonly at: Vector3; readonly go: Vector3; own?: Object3D }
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
}
const trigger = (): Trigger => ({ armed: false, wait: 0, reload: 0, pressed: true });

const ahead = new Vector3(0, 0, -1);

export class Arms {
  /** A `big` one is the cannon's, and bursts. */
  private readonly rounds = shells(40).map((shell) => ({ ...shell, big: false }));
  private readonly sparks = shells(56);
  private readonly rockets: (Shell & { root: Group; nose: Vector3 })[];
  private readonly bombs: (Shell & { root: Group; nose: Vector3 })[];
  private readonly bursts: (Shell & { mesh: Mesh<IcosahedronGeometry, PuffMaterial>; size: number })[];
  private readonly streaks = new InstancedMesh(new CylinderGeometry(1, 1, 1, 6).rotateX(pi / 2), new MeshBasicMaterial({ color: 0xffb41f, toneMapped: false }), this.rounds.length);
  private readonly flashes = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ color: 0xffb347, toneMapped: false }), this.sparks.length);
  private readonly hands = { left: trigger(), right: trigger() };
  private readonly room: Object3D;
  private readonly solids: Solids;
  private readonly sound: (name: Shot, volume: number, rate?: number) => void;
  /** Frames in which one of each is drawn too small to see, so the first shot is not a stumble. */
  private fresh = 2;
  private readonly inverse = new Matrix4();
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly scale = new Vector3();
  private readonly step = new Vector3();
  private readonly way = new Vector3();
  private readonly muzzle = new Vector3();
  private readonly barrel: Vec3 = [0, 0, 0];
  /** The toy that is firing, and where it is. */
  private own?: Object3D;
  private readonly middle = new Vector3();

  constructor(room: Object3D, solids: Solids, sound: (name: Shot, volume: number, rate?: number) => void) {
    this.room = room;
    this.solids = solids;
    this.sound = sound;
    for (const mesh of [this.streaks, this.flashes]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      room.add(moving(mesh));
    }
    this.bombs = shells(6).map((shell) => {
      const root = stand(moving(group(room)));
      ball(root, 0.0062, 0.0062, 0.0155, 0xf5b921);
      drum(root, 0.0064, 0.0025, 0x24343a, 0, 0, -0.006, 0.0064, 12).rotation.x = pi / 2;
      box(root, 0.0155, 0.0012, 0.008, 0x24343a, 0, 0, 0.0145);
      box(root, 0.0012, 0.0155, 0.008, 0x24343a, 0, 0, 0.0145);
      fuse(root);
      root.visible = false;
      return { ...shell, root, nose: new Vector3() };
    });
    this.rockets = shells(6).map((shell) => {
      const root = stand(moving(group(room)));
      drum(root, 0.0036, 0.022, ivory, 0, 0, 0, 0.0036, 10).rotation.x = pi / 2;
      drum(root, 0.0037, 0.008, 0xb6301c, 0, 0, -0.0148, 0.0004, 10).rotation.x = -pi / 2;
      box(root, 0.013, 0.0011, 0.006, 0xb6301c, 0, 0, 0.009);
      box(root, 0.0011, 0.013, 0.006, 0xb6301c, 0, 0, 0.009);
      drum(root, 0.0006, 0.016, flat(0xffc34a), 0, 0, 0.019, 0.0034, 8).rotation.x = -pi / 2;
      fuse(root);
      root.visible = false;
      return { ...shell, root, nose: new Vector3() };
    });
    const puff = new IcosahedronGeometry(1, 2);
    this.bursts = shells(6).map((shell) => {
      const mesh = moving(new Mesh(puff, new PuffMaterial({ color: 0xffa040, fire: true })));
      mesh.visible = false;
      room.add(mesh);
      return { ...shell, mesh, size: blast };
    });
  }

  /** How much there is to see of each. */
  get flying() {
    const count = (pool: Shell[]) => pool.filter(({ left }) => left > 0).length;
    return { rounds: count(this.rounds), bombs: count(this.bombs), rockets: count(this.rockets), bursts: count(this.bursts) };
  }

  /** Where they are in the room, for the tests. */
  targets(add: (name: string, at: Vector3) => void) {
    for (const [name, pool] of [['round', this.rounds], ['bomb', this.bombs], ['rocket', this.rockets], ['burst', this.bursts]] as const)
      for (const { left, at } of pool) if (left > 0) add(name, at);
  }

  clear() {
    for (const pool of [this.rounds, this.sparks, this.bombs, this.rockets, this.bursts]) for (const shell of pool) shell.left = 0;
    for (const side of sides) this.hands[side].toy = undefined;
  }

  /** `held` is the toy aircraft in each hand, and `eye` the player's in the room. Call once the toys are where the hands have them. */
  update(dt: number, held: Record<Side, Thing | undefined>, input: Record<Side, HandInput>, eye: Vector3) {
    this.inverse.copy(this.room.matrixWorld).invert();
    for (const side of sides) this.work(side, held[side], input[side], dt);
    this.fly(dt);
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
    }
    if (!toy?.plane) return;
    const { speed } = toy.carry;
    if (!trigger) hand.armed = true;
    const fires = hand.armed && trigger && grip && !hand.wait, drops = pressed && !hand.reload;
    if (!fires && !drops) return;
    // The model's own space is the aircraft's, in full-size metres, so everything leaves from where the real one's does.
    const craft = toy.node.getObjectByName('Airframe');
    if (!craft) return;
    craft.updateWorldMatrix(true, false);
    this.matrix.multiplyMatrices(this.inverse, craft.matrixWorld);
    this.own = toy.node;
    if (fires) {
      hand.wait = this.fire(toy.plane, speed);
      pulse(0.22, 18);
    }
    if (drops) {
      const what = this.release(toy.plane, speed);
      hand.reload = reload[what];
      pulse(what === 'cannon' ? 0.8 : 0.45, what === 'bomb' ? 35 : 60);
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

  private shoot(from: Readonly<Vec3>, heading: number, speed: Vector3, big = false) {
    const round = spare(this.rounds);
    round.big = big;
    round.left = lives;
    this.leave(round, from[0], from[1], from[2]);
    round.go.set(-Math.sin(heading), 0, -Math.cos(heading)).transformDirection(this.matrix).multiplyScalar(pace).add(speed);
    this.spark(round.at);
  }

  /** Puts `shell` at a place on the toy. With the nose through something, it starts on this side of it. */
  private leave(shell: Shell, x: number, y: number, z: number) {
    shell.own = this.own;
    this.middle.setFromMatrixPosition(this.matrix);
    shell.at.set(x, y, z).applyMatrix4(this.matrix);
    const struck = this.solids.hit(this.middle, shell.at, this.own);
    if (struck) shell.at.copy(struck.at).addScaledVector(struck.normal, skin);
  }

  /** A flash, at the muzzle and where a round strikes. */
  private spark(at: Vector3) {
    const spark = spare(this.sparks);
    spark.left = flash;
    spark.at.copy(at);
  }

  /** A fireball, `size` metres from its middle to its edge. */
  boom(at: Vector3, size: number, volume: number) {
    const burst = spare(this.bursts);
    burst.left = lasts;
    burst.size = size;
    burst.at.copy(at);
    this.sound('blast', volume, 1.5);
  }

  /** What A does in this aircraft. */
  private release(plane: Archetype, speed: Vector3): keyof typeof reload {
    const { weaponMounts, aimMount } = aircraftDefinition(plane);
    if (!weaponMounts) {
      this.shoot(muzzlePoint(aimMount!, 0, 0, 0, this.barrel), aimMount!.heading ?? 0, speed, true);
      this.sound('cannon', 0.34, 1.25);
      return 'cannon';
    }
    const { id, position } = weaponMounts.bomb;
    if (id === 'rocket') {
      for (const side of [-1, 1]) {
        const rocket = spare(this.rockets);
        rocket.left = lives;
        this.leave(rocket, position[0] + side * rocketFlight.spread, position[1], position[2]);
        rocket.nose.copy(ahead).transformDirection(this.matrix);
        rocket.go.copy(rocket.nose).multiplyScalar(leaves).add(speed);
      }
      this.sound('launch', 0.3, 1.45);
      return 'rocket';
    }
    const bomb = spare(this.bombs);
    bomb.left = 3;
    this.leave(bomb, position[0], position[1], position[2]);
    bomb.go.copy(speed).clampLength(0, thrown);
    bomb.nose.copy(ahead).transformDirection(this.matrix);
    this.sound('latch', 0.34, 1.25);
    return 'bomb';
  }

  /** Moves `shell`, and stops it at the first thing it meets. */
  private travel({ at, go, own }: Shell, dt: number) {
    const next = this.step.copy(at).addScaledVector(go, dt), struck = this.solids.hit(at, next, own);
    at.copy(struck ? struck.at : next);
    if (struck) at.addScaledVector(struck.normal, skin);
    return Boolean(struck);
  }

  private fly(dt: number) {
    for (const round of this.rounds) {
      if (round.left <= 0) continue;
      round.left -= dt;
      const struck = this.travel(round, dt);
      if (struck) round.left = 0;
      if (round.big && round.left <= 0) this.boom(round.at, small, 0.24);
      else if (struck) {
        this.spark(round.at);
        this.sound('tap', 0.09, 1.7);
      }
    }
    for (const rocket of this.rockets) {
      if (rocket.left <= 0) continue;
      rocket.left -= dt;
      rocket.go.addScaledVector(rocket.nose, thrust * dt);
      this.spark(rocket.at);
      if (this.travel(rocket, dt)) rocket.left = 0;
      if (rocket.left <= 0) this.boom(rocket.at, small, 0.26);
    }
    for (const spark of this.sparks) spark.left = Math.max(0, spark.left - dt);
    for (const burst of this.bursts) burst.left = Math.max(0, burst.left - dt);
    for (const bomb of this.bombs) {
      if (bomb.left <= 0) continue;
      bomb.left -= dt;
      bomb.go.y -= gravity * dt;
      if (!this.travel(bomb, dt)) continue;
      bomb.left = 0;
      this.boom(bomb.at, blast, 0.3);
    }
  }

  private draw(eye: Vector3) {
    const { matrix, scale, streaks, flashes, turn, way } = this, fresh = this.fresh > 0;
    if (fresh) this.fresh--;
    let count = 0;
    for (const { left, at, go, big } of this.rounds) {
      if (left <= 0) continue;
      turn.setFromUnitVectors(ahead, way.copy(go).normalize());
      const wide = Math.max(least, thick * eye.distanceTo(at)) * (big ? 2.2 : 1);
      streaks.setMatrixAt(count++, matrix.compose(this.muzzle.copy(at).addScaledVector(way, streak / 2), turn, scale.set(wide, wide, big ? 1.4 * streak : streak)));
    }
    if (fresh && !count) streaks.setMatrixAt(count++, matrix.makeScale(1e-4, 1e-4, 1e-4));
    streaks.count = count;
    streaks.instanceMatrix.needsUpdate = count > 0;
    count = 0;
    for (const { left, at } of this.sparks)
      if (left > 0) flashes.setMatrixAt(count++, matrix.compose(at, turn.identity(), scale.setScalar((0.008 * left) / flash)));
    if (fresh && !count) flashes.setMatrixAt(count++, matrix.makeScale(1e-4, 1e-4, 1e-4));
    flashes.count = count;
    flashes.instanceMatrix.needsUpdate = count > 0;
    for (const { left, at, go, nose, root } of this.bombs) {
      root.visible = left > 0 || fresh;
      root.position.copy(at);
      root.scale.setScalar(left > 0 ? 1 : 1e-4);
      // Its nose comes round to the way it falls.
      if (left > 0) root.quaternion.setFromUnitVectors(ahead, way.copy(nose).multiplyScalar(0.5).add(go).normalize());
    }
    for (const { left, at, go, root } of this.rockets) {
      root.visible = left > 0 || fresh;
      root.position.copy(at);
      root.scale.setScalar(left > 0 ? 1 : 1e-4);
      if (left > 0) root.quaternion.setFromUnitVectors(ahead, way.copy(go).normalize());
    }
    for (const { left, at, mesh, size } of this.bursts) {
      const gone = 1 - left / lasts;
      mesh.visible = left > 0 || fresh;
      mesh.position.copy(at);
      mesh.scale.setScalar(left > 0 ? size * (1 - (1 - gone) ** 3) + 0.004 : 1e-4);
      mesh.material.setOpacity(1 - gone * gone);
    }
  }
}
