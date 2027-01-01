import {
  BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial,
  Object3D, RingGeometry, Sprite, SpriteMaterial, SRGBColorSpace,
  Vector3, type Camera, type World,
} from '@iwsdk/core';
import { fittedAircraft } from '../shared/upgrades.ts';
import { clamp, rotateVector, type Vec3 } from '../shared/flight-math.ts';
import type { MomentKind } from './mission-moments.ts';
import { SIM_HZ } from '../shared/flight.ts';
import { maps } from '../shared/maps.ts';
import { targetHitVolume } from '../shared/target-hit-volume.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import { mission, missions, type MissionDefinition, type MissionTarget } from '../shared/missions/catalog.ts';
import { armorUp } from '../shared/missions/outer-island.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { airMarkerHeight, type FlakFlight, type StrikeEvent, type StrikeSnapshot } from '../shared/strike.ts';
import { blastRadius, bombHeight, bombLanding, bombRadius, firesRockets, laserFlight, rocketFlight, seekerFlight } from '../shared/weapons.ts';
import { EventCursor, TracerPlayback } from './tracer-playback.ts';
import { GunAim, type GunTarget } from './gun-aim.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { PuffMaterial } from '../look/puff-material.ts';
import { lathe } from '../scene-assets/airframe.ts';
import { joinGeometry } from '../scene-assets/cabin.ts';
import { LockCue, targetWord } from './lock-cue.ts';
import { LockProgress } from './seeker-lock.ts';

const forward = new Vector3(0, 0, -1);
const missileBody = new CylinderGeometry(0.28, 0.28, 3.6, 8).rotateX(Math.PI / 2);
const missileFlame = new CylinderGeometry(0.34, 0.05, 2.4, 8).rotateX(-Math.PI / 2).translate(0, 0, 3);
import { AssetCue, ConvoyView, cueGold, cueReady, DefenseCue, marker } from './objective-views.ts';
import { TheaterView, type UnitModel } from './theater-view.ts';
import { distanceLabel, type MapWaypoint } from './map-model.ts';
import { Lettering, outlinedText } from './lettering.ts';

/** Enough target slots for the mission with the most targets. */
const targetSlots = Math.max(...Object.values(missions).filter(m => m.objective !== 'scripted').map(({ targets }) => targets.length));
const tracer = new CylinderGeometry(0.15, 0.15, 1, 5);
const burst = new IcosahedronGeometry(1, 3);
/** A finned bomb along −z. */
const bombShape = joinGeometry([
  lathe([[0, -1.3], [0.30, -1.05], [0.42, -0.5], [0.40, 0.3], [0.16, 1.15], [0, 1.25]], 14, 16),
  ...[0, 1].map((turn) => new BoxGeometry(1.05, 0.05, 0.55).rotateZ(Math.PI / 4 + turn * Math.PI / 2).translate(0, 0, 1.05)),
].map((part) => part.index ? part.toNonIndexed() : part));
/** An impact's flash, in metres. A weapon with its own blast radius scales from it. */
const standardBurst = 13;
const markerStem = new CylinderGeometry(0.18, 0.18, 38, 4);
const markerStemMaterial = new MeshBasicMaterial({ color: 0xa69469 });
const up = new Vector3(0, 1, 0);
const cyan = 0x80eaff;
/** From here in, a crew lines up its shot. */
const aimingRange = 500;
/** Enemy fire at a friendly asset. */
const labelEdge = '#14101c';
const enemyRed = 0xff6c48;
const noFlak: readonly FlakFlight[] = [];
const waypointMagenta = 0xff7ae8;
/** The waypoint's beam, from the ground up this far, and the ring at the waypoint (ADR 38). */
const beamHeight = 420;
const beamGeometry = new CylinderGeometry(2.2, 2.2, 1, 8, 1, true).translate(0, 0.5, 0);
const gateGeometry = new RingGeometry(28, 33, 40).rotateX(-Math.PI / 2);

/** Two lines on a transparent canvas, outlined so they read against sky and ground (ADR 55). */
export class WaypointLabel {
  private readonly sign = new Lettering(512, 1, 160);
  readonly sprite = new Sprite(outlinedText());
  private label = '';
  private objective?: string;
  private distance = '';

  constructor() {
    this.sprite.geometry = this.sign.mesh.geometry;
    this.sprite.name = 'Waypoint label';
    // A screen-sized sprite like the diamond, above it: waypoints sit near the horizon, just over the glare shield.
    this.sprite.center.set(0.5, 0.3);
  }

  update(waypoint: MapWaypoint | undefined, x: number, z: number) {
    this.sprite.visible = Boolean(waypoint);
    if (!waypoint) return;
    const distance = distanceLabel(Math.hypot(waypoint.x - x, waypoint.z - z));
    if (waypoint.label === this.label && waypoint.objective === this.objective && distance === this.distance) return;
    this.label = waypoint.label;
    this.objective = waypoint.objective;
    this.distance = distance;
    this.sprite.scale.setScalar(this.objective ? 0.32 : 0.26);
    const { sign } = this;
    sign.clear(128);
    sign.line(waypoint.label.toUpperCase(), 256, 36, 496, 44, 44, '#ff9bee', labelEdge);
    sign.line(waypoint.objective ? `${waypoint.objective.toUpperCase()} · ${distance}` : distance, 256, 92, 496, 38, 38, '#f0efd9', labelEdge);
    sign.show();
  }
}

function createEffect() {
  const streak = new MeshBasicMaterial({ toneMapped: false }), flash = new PuffMaterial({ color: 0xff9b50, fire: true });
  const mesh = new Mesh<BufferGeometry, MeshBasicMaterial | PuffMaterial>(tracer, streak);
  mesh.name = 'Strike effect';
  mesh.visible = false;
  return { mesh, streak, flash, own: false, kind: 'gun' as StrikeEvent['kind'], until: 0, duration: 0, blast: 0, id: 0,
    origin: new Vector3(), end: new Vector3(), direction: new Vector3(), playback: new TracerPlayback() };
}

const blastMs = 2400;
export async function createStrikeView(world: World) {
  const [targets, truck, drones, armored, bunkers, bomber, parked, enemies] = await Promise.all([
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('rangeTarget'))),
    world.assets.instantiate<Group>('convoyTruck'),
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('defenseDrone'))),
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('armoredTarget'))),
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('bunkerTarget'))),
    world.assets.instantiate<Group>('enemyBomber'),
    world.assets.instantiate<Group>('parkedAircraft'),
    Promise.all((['heavyFlak', 'mobileFlak', 'armoredTruck', 'hardenedBunker', 'enemyTruck', 'gunTruck'] as const).map((id) => world.assets.instantiate<Group>(id))),
  ]);
  return new StrikeView(world, targets, truck, drones, armored, bunkers, bomber, parked, enemies);
}

export class StrikeView {
  private readonly root = new Group();
  // Two Swifts fire 20 rounds a second, and a tracer lives up to a second, beside hits and bursts.
  readonly effects = Array.from({ length: 40 }, createEffect);
  private readonly flakSlots = 96;
  private readonly flak = new InstancedMesh(tracer, new MeshBasicMaterial({ color: 0xffae57, toneMapped: false }), this.flakSlots);
  private readonly flakTransform = new Object3D();
  private readonly bombs = Array.from({ length: 8 }, () =>
    new Mesh(bombShape, new PaintMaterial({ color: 0xffbc68, emissive: 0x6a3c10 })));
  /**
   * Missiles in flight (ADR 63): a laser missile's pale body or a Seeker's olive one, each with a hot exhaust, drawn
   * larger than life to read at range. A crew can have a laser missile and three Seekers up at once, beside the
   * Kestrel's three pairs of rockets (ADR 64).
   */
  private readonly missiles = Array.from({ length: 16 }, () => {
    const root = new Group();
    root.name = 'Missile';
    const body = new PaintMaterial({ color: 0xe9ece4 });
    root.add(new Mesh(missileBody, body), new Mesh(missileFlame, new MeshBasicMaterial({ color: 0xffa040, toneMapped: false })));
    root.visible = false;
    return { root, body };
  });
  private readonly missileDirection = new Vector3();
  /** A site's fireball ([ADR 65](../../docs/adr/65-mission-pacing.md)): it swells and fades where the last target fell. */
  private readonly blast = new Mesh(burst, new PuffMaterial({ color: 0xffa040, fire: true }));
  private blastAt = -Infinity;
  private readonly dropCue = new Mesh(new RingGeometry(5.5, 7, 24).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: cueGold, side: DoubleSide, toneMapped: false }));
  private readonly targets;
  readonly gunTargets: GunTarget[] = [];
  /** The active waypoint: a tall beam, a ring at the waypoint and a marker that keeps its size on screen. */
  private readonly waypoint = new Group();
  private readonly waypointBeam = new Mesh(beamGeometry, new MeshBasicMaterial({ color: waypointMagenta, transparent: true,
    opacity: 0.45, depthWrite: false, side: DoubleSide, toneMapped: false }));
  private readonly waypointGate = new Mesh(gateGeometry, new MeshBasicMaterial({ color: waypointMagenta, side: DoubleSide,
    toneMapped: false }));
  private readonly waypointMarker = new Sprite(new SpriteMaterial({ color: waypointMagenta, rotation: Math.PI / 4,
    sizeAttenuation: false, toneMapped: false, depthTest: false, depthWrite: false, transparent: true }));
  /** The waypoint's name and distance over the diamond; both draw over terrain so a far waypoint stays in sight. */
  private readonly waypointLabel = new WaypointLabel();
  private readonly defenseCue = new DefenseCue();
  private readonly assetCue = new AssetCue();
  private readonly convoy: ConvoyView;
  private readonly prototypes: Record<UnitModel, Group>;
  private theater?: TheaterView;
  private convoyIndex = -1;
  private movePeriod = 50;
  private readonly direction = new Vector3();
  private readonly end = new Vector3();
  private snapshot?: StrikeSnapshot;
  private tick = 0;
  private arrivedAt = 0;
  private readonly cursor = new EventCursor();
  shotRevision = 0;
  onShot?: (event: StrikeEvent) => void;
  /** The marks on what a Seeker is on. */
  private readonly lockCue = new LockCue();
  private readonly lockProgress = new LockProgress();
  private lock: AircraftSnapshot['seeker'];
  private lockBuilt = 0;
  private lockOn = -1;
  private lockName = '';
  private observing = false;
  /** Where a Seeker looks on its target, over its feet. */
  private lockHeight = 0;
  private readonly lockSight = { at: new Vector3(), distance: 0, name: '' };
  onEvent?: (event: StrikeEvent, snapshot: StrikeSnapshot, flight: AircraftSnapshot, own: boolean) => void;
  flakFrom?: Vec3;
  flakUntil = 0;
  hitUntil = 0;
  dropReady = false;
  private readonly bombRelease: Vec3 = [0, 0, 0];
  private readonly rocketAim = new GunAim();
  private readonly rocketHeading: Vec3 = [0, 0, 0];
  private readonly bombImpact: Vec3 = [0, 0, 0];

  constructor(world: World, models: Group[], truck: Group, drones: Group[], armoredModels: Group[], bunkerModels: Group[], bomber: Group, parked: Group,
    [heavy, mobile, armoredTruck, hardened, enemyTruck, gunTruck]: Group[]) {
    this.prototypes = { unarmored: models[0].clone(), armored: armoredModels[0].clone(), bunker: bunkerModels[0].clone(),
      vehicle: enemyTruck, air: drones[0].clone(), bomber, parked, 'heavy-flak': heavy, 'mobile-flak': mobile, 'armored-truck': armoredTruck,
      'hardened-bunker': hardened, 'gun-truck': gunTruck };
    this.root.name = 'Strike training range';
    this.root.visible = false;
    this.dropCue.name = 'Bomb landing cue';
    this.dropCue.visible = false;
    this.targets = models.map((model, index) => {
      const root = new Group();
      root.name = `Range target ${index + 1}`;
      const diamond = marker(4.2, 4.2, cueGold, Math.PI / 4);
      // Raise the markers into the windscreen during the default approach.
      diamond.name = 'Objective diamond';
      diamond.position.y = missions.strike.markerHeight;
      const track = marker(8, 1.25, 0x2c2d26);
      track.name = 'Target health track';
      track.position.y = 43.5;
      const health = marker(7.4, 0.8, cueReady);
      health.position.y = 43.5;
      const stem = new Mesh(markerStem, markerStemMaterial);
      stem.position.y = 24;
      model.name = 'Range robot';
      const wreck = new Mesh(new IcosahedronGeometry(1, 1), new PaintMaterial({ color: 0x3a3733, flatShading: true }));
      wreck.position.y = 1.15;
      wreck.scale.set(3.6, 1.3, 2.6);
      wreck.visible = false;
      const drone = drones[index];
      const armored = armoredModels[index];
      const bunker = bunkerModels[index];
      const shield = armored.getObjectByName('Armor indicator')!;
      const shell = bunker.getObjectByName('Armor indicator')!;
      drone.visible = false;
      root.add(model, drone, armored, bunker, diamond, track, health, stem, wreck);
      this.root.add(root);
      return { root, model, drone, armored, bunker, shield, shell, wreck, diamond, track, health, stem,
        from: new Vector3(), to: new Vector3() };
    });
    for (const bomb of this.bombs) {
      bomb.visible = false;
      bomb.scale.set(0.85, 0.85, 0.85);
      this.root.add(bomb);
    }
    for (const missile of this.missiles) this.root.add(missile.root);
    this.blast.name = 'Site fireball';
    this.blast.visible = false;
    this.blast.renderOrder = 8;
    this.root.add(this.blast);
    for (const effect of this.effects) this.root.add(effect.mesh);
    this.flak.name = 'Incoming flak';
    this.flak.count = 0;
    this.flak.frustumCulled = false;
    this.flak.instanceMatrix.setUsage(DynamicDrawUsage);
    this.root.add(this.flak);
    this.root.add(this.dropCue);
    this.waypoint.name = 'Waypoint marker';
    this.waypoint.visible = false;
    this.waypointBeam.name = 'Waypoint beam';
    this.waypointGate.name = 'Waypoint ring';
    this.waypointMarker.name = 'Waypoint diamond';
    this.waypointMarker.scale.set(0.028, 0.028, 1);
    this.waypointMarker.renderOrder = this.waypointLabel.sprite.renderOrder = 10;
    this.waypointMarker.position.y = 30;
    this.waypoint.add(this.waypointBeam, this.waypointGate, this.waypointMarker, this.waypointLabel.sprite);
    this.root.add(this.waypoint);
    this.convoy = new ConvoyView(truck);
    this.root.add(this.convoy.root, this.defenseCue.root, this.assetCue.root, this.lockCue.root);
    world.createTransformEntity(this.root);
  }

  receive(snapshot: StrikeSnapshot | undefined, tick: number, now: number, flight?: AircraftSnapshot, observer = false,
    glide = false, waypoint?: MapWaypoint) {
    this.root.visible = Boolean(snapshot);
    this.dropCue.visible = false;
    this.dropReady = false;
    if (!snapshot) {
      this.theater?.dispose();
      this.theater = undefined;
      this.snapshot = undefined;
      this.gunTargets.length = 0;
      this.clearEffects();
      return;
    }
    const fresh = !this.snapshot || this.snapshot.run !== snapshot.run || this.snapshot.activity !== snapshot.activity;
    if (fresh) this.clearEffects();
    this.cursor.begin(this.snapshot, snapshot);
    const previous = fresh ? undefined : this.snapshot;
    const ticks = tick - this.tick;
    this.snapshot = snapshot;
    this.tick = tick;
    this.movePeriod = clamp(now - this.arrivedAt, 33, 140);
    this.arrivedAt = now;
    const definition = mission(snapshot.activity);
    const terrain = maps[definition.map].terrain;
    const air = definition.markerHeight === undefined;
    const markerHeight = glide ? (air ? 0 : 2) : definition.markerHeight ?? airMarkerHeight;
    if (fresh) {
      this.theater?.dispose();
      this.convoyIndex = Object.keys(definition.theater?.assets ?? {}).indexOf('convoy');
      this.theater = definition.theater ? new TheaterView(definition.theater, this.prototypes) : undefined;
      if (this.theater) this.root.add(this.theater.root);
    }
    this.theater?.receive(snapshot, fresh);
    this.placeWaypoint(waypoint, terrain);
    this.defenseCue.receive(snapshot, fresh, flight, observer);
    this.convoy.receive(snapshot, fresh, this.convoyIndex);
    this.assetCue.receive(snapshot, fresh, this.convoyIndex);
    this.dropReady = this.defenseCue.dropReady;
    for (const [index, target] of this.targets.entries()) {
      const info = snapshot.theater ? undefined : snapshot.targets[index];
      const newlyVisible = !target.root.visible || (air && !target.drone.visible);
      target.root.visible = Boolean(info && info.active !== false);
      if (!info || !target.root.visible) continue;
      const spec = this.targetSpec(snapshot, info.id);
      if (!spec) {
        target.root.visible = false;
        continue;
      }
      const hp = info.health;
      const intact = armorUp(hp, spec.health);
      target.root.name = `Range target ${info.id}`;
      target.to.set(...(info.position ?? spec.position));
      if (!info.position && !air) target.to.y = terrain.heightAt(target.to.x, target.to.z);
      target.from.copy(fresh || newlyVisible ? target.to : target.root.position);
      target.root.position.copy(target.from);
      target.diamond.position.y = markerHeight;
      target.track.position.y = target.health.position.y = glide ? markerHeight + 7 : markerHeight - 3.5;
      target.stem.position.y = (markerHeight + 1) / 2;
      target.stem.scale.y = (markerHeight - 9) / 38;
      target.track.visible = target.health.visible = hp > 0;
      target.stem.visible = !glide && !air && hp > 0;
      target.model.visible = !air && !spec.kind && hp > 0;
      target.armored.visible = spec.kind === 'armored' && hp > 0;
      target.bunker.visible = spec.kind === 'bunker' && hp > 0;
      target.shield.visible = target.shell.visible = intact;
      target.drone.visible = air && hp > 0;
      target.wreck.visible = !air && hp === 0;
      if (air) {
        this.direction.copy(target.to).sub(target.from);
        if (this.direction.lengthSq() > 0.01) target.drone.rotation.y = Math.atan2(-this.direction.x, -this.direction.z);
      }
      target.health.scale.x = 7.4 * (hp / spec.health);
      target.health.material.color.setHex(intact ? (spec.kind === 'armored' ? cyan : cueReady) : cueGold);
      target.diamond.visible = hp > 0;
      target.diamond.material.color.setHex(spec.kind === 'armored' && intact ? cyan : cueGold);
      target.diamond.material.rotation = spec.kind ? 0 : Math.PI / 4;
      target.diamond.scale.x = spec.kind === 'bunker' ? 7.14 : 4.2;
    }
    this.receiveGunTargets(snapshot, definition, previous, ticks);
    this.receiveLock(snapshot, tick, flight, observer, air);
    const mounts = flight && fittedAircraft(flight.archetype, flight.fit).weaponMounts;
    const bombMount = firesRockets(mounts) ? undefined : mounts?.bomb;
    if (flight?.weapons && firesRockets(mounts) && !observer && !snapshot.complete && flight.weapons.bomb !== 0 &&
      flight.weapons.bombReadyAt <= tick) {
      // The sight draws the rockets' pipper every frame; this is the same cast for the plate and the panel.
      const from = rotateVector(flight.orientation, ...mounts!.bomb.position, this.bombRelease);
      for (let axis = 0; axis < 3; axis++) from[axis] += flight.position[axis];
      this.dropReady = this.rocketAim.rocket(from, rotateVector(flight.orientation, 0, 0, -1, this.rocketHeading), terrain,
        this.gunTargets, this.bombImpact) === 'target';
    }
    if (!air && !snapshot.defense && bombMount && !observer && !snapshot.complete && flight?.weapons &&
      flight.weapons.bomb !== 0 && flight.weapons.bombReadyAt <= tick) {
      const offset = rotateVector(flight.orientation, ...bombMount.position);
      const release = this.bombRelease;
      for (let axis = 0; axis < 3; axis++) release[axis] = flight.position[axis] + offset[axis];
      const { to: point, ticks: fall } = bombLanding(release, flight.velocity, terrain, this.bombImpact);
      // Lead moving targets over the bomb's fall, as the gun sights do over a round's flight (ADR 59, ADR 62).
      const seconds = fall / SIM_HZ;
      this.dropReady = snapshot.targets.some(({ id, health, position, active }, index) => {
        if (active === false || !health) return false;
        const spec = this.targetSpec(snapshot, id);
        if (spec?.kind === 'air') return false;
        const [x, , z] = position ?? spec?.position ?? [Infinity, 0, Infinity];
        const velocity = this.gunTargets[index]?.velocity;
        return Math.hypot(x + (velocity?.[0] ?? 0) * seconds - point[0], z + (velocity?.[2] ?? 0) * seconds - point[2]) <=
          blastRadius(bombMount);
      });
      this.dropCue.visible = true;
      this.dropCue.position.set(point[0], point[1] + 0.28, point[2]);
      // Grow the ring with distance so a long level drop still shows it a few degrees across.
      const range = Math.hypot(point[0] - flight.position[0], point[1] - flight.position[1], point[2] - flight.position[2]);
      this.dropCue.scale.setScalar(Math.max(1, range / 160));
      this.dropCue.material.color.setHex(this.dropReady ? cueReady : cueGold);
    }
    this.receiveEvents(snapshot, tick, now, flight, observer);
  }

  private receiveGunTargets(snapshot: StrikeSnapshot, definition: MissionDefinition, previous: StrikeSnapshot | undefined,
    ticks: number) {
    if (!previous) this.gunTargets.length = 0;
    for (let i = 0; i < snapshot.targets.length; i++) {
      const info = snapshot.targets[i];
      let target = this.gunTargets[i];
      if (!target) {
        const position = this.theater?.targetPosition(i) ?? this.targets[i].root.position;
        target = this.gunTargets[i] = {
          position, volume: targetHitVolume(definition.targets[i], definition.markerHeight === undefined),
          velocity: [0, 0, 0], live: false,
        };
      }
      target.live = info.health > 0 && info.active !== false && !info.unmarked;
      const last = previous?.targets[i];
      const from = last?.position, to = info.position;
      const rate = target.live && last?.health && last.active !== false && ticks > 0 ? SIM_HZ / ticks : 0;
      for (let axis = 0; axis < 3; axis++) {
        target.velocity[axis] = rate && from && to ? (to[axis] - from[axis]) * rate : 0;
      }
    }
    this.gunTargets.length = snapshot.targets.length;
  }

  /** Follows the lock of the player's own aircraft, which both crew see. */
  private receiveLock(snapshot: StrikeSnapshot, tick: number, flight: AircraftSnapshot | undefined, observer: boolean, air: boolean) {
    const lock = this.lock = flight?.health === 0 ? undefined : flight?.seeker;
    this.observing = observer;
    this.lockBuilt = this.lockProgress.at(lock, tick);
    this.lockOn = lock?.target ? snapshot.targets.findIndex(({ id }) => id === lock.target) : -1;
    const spec = lock?.target ? this.targetSpec(snapshot, lock.target) : undefined;
    this.lockName = targetWord(spec);
    // The Seeker looks at the body: 2 m up on a ground target, as the room aims it.
    this.lockHeight = air || spec?.kind === 'air' ? 0 : 2;
  }

  /** The target a Seeker is on, how far it is from `from`, and what to call it. */
  seekerSight(from: Vector3) {
    const target = this.lockOn < 0 ? undefined : this.gunTargets[this.lockOn], { lockSight } = this;
    if (!target) return undefined;
    const { x, y, z } = target.position;
    lockSight.at.set(x, y + this.lockHeight, z);
    lockSight.distance = lockSight.at.distanceTo(from);
    lockSight.name = this.lockName;
    return lockSight;
  }

  private receiveEvents(snapshot: StrikeSnapshot, tick: number, now: number, flight: AircraftSnapshot | undefined,
    observer: boolean) {
    for (const event of snapshot.events) {
      if (this.cursor.accept(event, tick)) this.show(event, snapshot, now, flight, observer);
    }
  }

  /** Draws and sounds one event. */
  show(event: StrikeEvent, snapshot: StrikeSnapshot, now: number, flight: AircraftSnapshot | undefined, observer: boolean) {
    if (event.shot) {
      const tracer = this.effects[event.shot % this.effects.length];
      if (tracer.id === event.shot && tracer.mesh.visible && (tracer.kind === 'gun' || tracer.kind === 'burst')) {
        tracer.playback.finish(tracer.origin.distanceTo(this.end.set(...event.position)));
      }
    }
    const own = event.aircraftId === flight?.id && Boolean(event.station) === observer;
    if (event.aircraftId === flight?.id && (event.kind === 'aa-fire' || event.kind === 'aircraft-hit')) {
      this.flakFrom = event.kind === 'aa-fire' ? event.position : event.end;
      this.flakUntil = now + 1750;
    }
    if (event.kind === 'hit' || event.kind === 'destroyed') {
      if (own) this.hitUntil = now + 480;
    }
    if (flight) this.onEvent?.(event, snapshot, flight, own);
    if (event.kind === 'drop' || event.kind === 'incoming' || event.kind === 'hull') return;
    // A burst at our own hit point would fill the cockpit view; the direction cue, tone and health readout cover it.
    if (event.kind === 'aircraft-hit' && event.aircraftId === flight?.id) return;
    const effect = this.effects[event.id % this.effects.length];
    effect.own = own;
    effect.id = event.id;
    effect.kind = event.kind;
    const shot = event.kind === 'gun' || event.kind === 'burst';
    if (own && (shot || event.shot)) this.shotRevision++;
    if (own && shot) this.onShot?.(event);
    const enemyTracer = event.kind === 'asset-fire';
    effect.duration = event.kind === 'aa-fire' ? 210 : event.kind === 'burst' ? 190 : shot ? 94 : enemyTracer ? 160 : event.kind === 'hit' ? 230 : 520;
    effect.until = now + effect.duration;
    effect.blast = event.blast ?? 0;
    const { mesh } = effect;
    mesh.visible = true;
    mesh.position.set(...event.position);
    if ((shot || enemyTracer) && event.end) {
      mesh.geometry = tracer;
      mesh.material = effect.streak;
      mesh.material.color.setHex(enemyTracer ? enemyRed : event.kind === 'gun' ? cueGold : cyan);
      effect.end.set(...event.end);
      effect.origin.copy(mesh.position);
      effect.direction.copy(effect.end).sub(mesh.position);
      effect.playback.launch(event, effect.direction.length());
      effect.direction.normalize();
      const width = event.kind === 'burst' ? 4.4 : enemyTracer ? 2.8 : 1;
      mesh.scale.set(width, 0, width);
      mesh.quaternion.setFromUnitVectors(up, effect.direction);
    } else {
      mesh.geometry = burst;
      mesh.material = effect.flash;
      mesh.quaternion.identity();
      mesh.material.color.setHex(event.kind === 'hit' && !event.blast ? cueReady : event.kind === 'aa-fire' ? 0xffe9ac : 0xff9b50);
    }
  }

  /** Marks the stage's active waypoint. The beam stands on the ground; the ring and marker are at the waypoint's height. */
  private placeWaypoint(point: MapWaypoint | undefined, terrain: Terrain) {
    this.waypoint.visible = Boolean(point);
    if (!point) return;
    const ground = terrain.heightAt(point.x, point.z);
    const height = Math.max(point.y, ground) - ground;
    this.waypoint.position.set(point.x, ground, point.z);
    this.waypointBeam.scale.y = beamHeight;
    this.waypointGate.position.y = height + 0.4;
    this.waypointMarker.position.y = this.waypointLabel.sprite.position.y = Math.max(height, 30);
  }

  /** For a site or the mission, light a fireball where the last target fell. */
  celebrate(kind: MomentKind, position: Vec3 | undefined, now: number) {
    if ((kind !== 'site' && kind !== 'complete') || !position) return;
    this.blast.position.set(position[0], position[1] + 6, position[2]);
    this.blastAt = now;
  }

  private renderBlast(now: number) {
    const age = (now - this.blastAt) / blastMs;
    this.blast.visible = age >= 0 && age < 1;
    if (!this.blast.visible) return;
    this.blast.scale.setScalar(12 + 48 * Math.sqrt(age));
    this.blast.material.setOpacity(0.95 * (1 - age));
    this.blast.material.color.setHex(age < 0.35 ? 0xffd27a : 0xff8a3a);
  }

  labelWaypoint(waypoint: MapWaypoint | undefined, x: number, z: number) {
    // Close in, the beam and ring would hide the truck they stand on. The marker and its label stay above it.
    this.waypointBeam.visible = this.waypointGate.visible =
      !waypoint?.onTarget || Math.hypot(waypoint.x - x, waypoint.z - z) > aimingRange;
    this.waypointLabel.update(waypoint, x, z);
  }

  /** The mission's definition of a target, found by id. */
  private targetSpec(snapshot: StrikeSnapshot, id: string): MissionTarget | undefined {
    return mission(snapshot.activity).targets.find((target) => target.id === id);
  }

  private clearEffects() {
    for (const effect of this.effects) effect.mesh.visible = false;
    for (const bomb of this.bombs) bomb.visible = false;
    for (const missile of this.missiles) missile.root.visible = false;
    this.flak.count = 0;
    this.flakFrom = undefined;
    this.flakUntil = 0;
    this.hitUntil = 0;
  }

  /**
   * `view` is the server tick, possibly fractional, of the aircraft poses being drawn. Gun rounds are timed from
   * the pose they were fired from on that clock, so each stream stays with the gun as drawn.
   */
  /** `camera` is where the player looks from. The marks on a Seeker's target are left out without it. */
  render(now: number, view?: number, camera?: Camera) {
    this.renderBlast(now);
    if (!this.snapshot) return;
    if (this.lock && camera) {
      this.lockCue.show(this.gunTargets, this.lockOn, Boolean(this.lock.locked), this.lockBuilt, this.lockName, this.lockHeight,
        this.observing ? seekerFlight.lock : 0, camera);
    } else this.lockCue.hide();
    const blend = clamp((now - this.arrivedAt) / this.movePeriod, 0, 1);
    this.theater?.render(blend);
    this.assetCue.render(blend);
    this.convoy.render(blend);
    if (this.snapshot.defense) {
      for (const target of this.targets) {
        if (target.root.visible) target.root.position.lerpVectors(target.from, target.to, blend);
      }
    }
    const tick = this.tick + Math.min(3, (now - this.arrivedAt) * 0.03);
    this.renderFlak(tick);
    for (let i = 0; i < this.missiles.length; i++) {
      const { root: missile, body } = this.missiles[i];
      const flight = this.snapshot.missiles?.[i];
      missile.visible = Boolean(flight);
      if (!flight) continue;
      const { kind } = flight;
      body.color.setHex(kind === 'seeker' ? 0x9aa67f : kind === 'rocket' ? 0xc9b98f : 0xe9ece4);
      missile.scale.setScalar(kind === 'rocket' ? 1.5 : 1);
      // Fly on from the snapshot along the missile's heading until the next one arrives.
      const ahead = (kind === 'seeker' ? seekerFlight : kind === 'rocket' ? rocketFlight : laserFlight).speed * (tick - this.tick) / SIM_HZ;
      const direction = this.missileDirection.set(...flight.heading);
      missile.position.set(...flight.position).addScaledVector(direction, ahead);
      missile.quaternion.setFromUnitVectors(forward, direction);
    }
    for (let i = 0; i < this.bombs.length; i++) {
      const mesh = this.bombs[i];
      const drop = this.snapshot.drops[i];
      mesh.visible = Boolean(drop && tick < drop.impact);
      if (!mesh.visible) continue;
      const t = clamp((tick - drop.start) / (drop.impact - drop.start), 0, 1);
      const height = drop.style ?
        drop.from[1] + (drop.to[1] - drop.from[1]) * t :
        bombHeight(drop.from, drop.to, (drop.impact - drop.start) / SIM_HZ, (tick - drop.start) / SIM_HZ);
      mesh.material.color.setHex(drop.style === 'enemy' ? 0xff6c48 : 0xffbc68);
      mesh.scale.setScalar(drop.style === 'enemy' ? 1.5 : 1);
      this.end.set(drop.from[0] + (drop.to[0] - drop.from[0]) * t, height, drop.from[2] + (drop.to[2] - drop.from[2]) * t);
      // Nose along its fall.
      this.direction.subVectors(this.end, mesh.position);
      if (this.direction.lengthSq() > 1e-4 && this.direction.lengthSq() < 400) mesh.quaternion.setFromUnitVectors(forward, this.direction.normalize());
      mesh.position.copy(this.end);
    }
    for (const effect of this.effects) {
      if (!effect.mesh.visible) continue;
      if (effect.kind === 'gun' || effect.kind === 'burst' || effect.kind === 'asset-fire') {
        const line = effect.playback;
        if (!line.sample(tick, view)) effect.mesh.visible = false;
        else {
          effect.mesh.position.copy(effect.origin).addScaledVector(effect.direction, (line.tail + line.front) / 2);
          effect.mesh.scale.y = Math.max(0, line.front - line.tail);
        }
      } else if (now >= effect.until) effect.mesh.visible = false;
      else {
        const progress = 1 - (effect.until - now) / effect.duration;
        const size = effect.blast ? (effect.blast <= standardBurst ? effect.blast : standardBurst * effect.blast / bombRadius) :
          effect.kind === 'aa-fire' ? 3.5 : effect.kind === 'flak-burst' || effect.kind === 'aircraft-hit' ? 6 :
          effect.kind === 'hit' ? 2.6 : standardBurst;
        effect.mesh.scale.setScalar(size * Math.sin(progress * Math.PI));
      }
    }
  }

  private renderFlak(tick: number) {
    const { flak, flakTransform: transform, end, direction } = this;
    flak.count = 0;
    for (const shell of this.snapshot?.flak ?? noFlak) {
      if (flak.count === this.flakSlots) break;
      if (tick >= shell.impact) continue;
      transform.position.set(...shell.from);
      direction.copy(end.set(...shell.to)).sub(transform.position);
      const distance = direction.length();
      direction.normalize();
      const head = distance * clamp((tick - shell.start) / (shell.impact - shell.start), 0, 1);
      const tail = Math.max(0, head - 11);
      transform.position.addScaledVector(direction, (head + tail) / 2);
      transform.quaternion.setFromUnitVectors(up, direction);
      transform.scale.set(4, Math.max(0.15, head - tail), 4);
      transform.updateMatrix();
      flak.setMatrixAt(flak.count++, transform.matrix);
    }
    if (flak.count) flak.instanceMatrix.needsUpdate = true;
  }
}
