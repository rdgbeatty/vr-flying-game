import {
  BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial,
  Object3D, RingGeometry, Sprite, SpriteMaterial, SRGBColorSpace,
  Vector3, type World,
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
import { criticalHealth, flakGuns } from '../shared/missions/theater/damage.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { airMarkerHeight, type FlakFlight, type StrikeEvent, type StrikeSnapshot } from '../shared/strike.ts';
import { blastRadius, bombHeight, bombLanding, bombRadius, firesRockets, laserFlight, rocketFlight, seekerFlight } from '../shared/weapons.ts';
import { EventCursor, TracerPlayback } from './tracer-playback.ts';
import { GunAim, type GunTarget } from './gun-aim.ts';
import { lockBoxTexture, lockCyan } from './lock-box.ts';

const forward = new Vector3(0, 0, -1);
const missileBody = new CylinderGeometry(0.28, 0.28, 3.6, 8).rotateX(Math.PI / 2);
const missileFlame = new CylinderGeometry(0.34, 0.05, 2.4, 8).rotateX(-Math.PI / 2).translate(0, 0, 3);
import { AssetCue, ConvoyView, cueGold, cueReady, DefenseCue, marker } from './objective-views.ts';
import { lampReady, lampWaiting } from './hand-tool.ts';
import { TheaterView, type UnitModel } from './theater-view.ts';
import { distanceLabel, type MapWaypoint } from './map-model.ts';

/** Enough target slots for the mission with the most targets. */
const targetSlots = Math.max(...Object.values(missions).filter(m => m.objective !== 'scripted').map(({ targets }) => targets.length));
const tracer = new CylinderGeometry(0.15, 0.15, 1, 5);
const burst = new IcosahedronGeometry(1, 1);
/** An impact's flash, in metres. A weapon with its own blast radius scales from it. */
const standardBurst = 13;
const markerStem = new CylinderGeometry(0.18, 0.18, 38, 4);
const markerStemMaterial = new MeshBasicMaterial({ color: 0xa69469 });
const up = new Vector3(0, 1, 0);
const cyan = 0x80eaff;
/** Enemy fire at a friendly asset. */
const enemyRed = 0xff6c48;
const noFlak: readonly FlakFlight[] = [];
const waypointMagenta = 0xff7ae8;
/** The waypoint's beam, from the ground up this far, and the ring at the waypoint (ADR 38). */
const beamHeight = 420;
const beamGeometry = new CylinderGeometry(2.2, 2.2, 1, 8, 1, true).translate(0, 0.5, 0);
const gateGeometry = new RingGeometry(28, 33, 40).rotateX(-Math.PI / 2);

/** Two lines on a transparent canvas, outlined so they read against sky and ground (ADR 55). */
class WaypointLabel {
  private readonly canvas = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  readonly sprite: Sprite;
  private label = '';
  private objective?: string;
  private distance = '';

  constructor() {
    this.canvas.width = 512;
    this.canvas.height = 128;
    this.context = this.canvas.getContext('2d')!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.sprite = new Sprite(new SpriteMaterial({ map: this.texture, sizeAttenuation: false, toneMapped: false,
      depthTest: false, depthWrite: false, transparent: true }));
    this.sprite.name = 'Waypoint label';
    // A screen-sized sprite like the diamond, above it: waypoints sit near the horizon, just over the glare shield.
    this.sprite.scale.set(0.26, 0.065, 1);
    this.sprite.center.set(0.5, -0.3);
  }

  update(waypoint: MapWaypoint | undefined, x: number, z: number) {
    this.sprite.visible = Boolean(waypoint);
    if (!waypoint) return;
    const distance = distanceLabel(Math.hypot(waypoint.x - x, waypoint.z - z));
    if (waypoint.label === this.label && waypoint.objective === this.objective && distance === this.distance) return;
    this.label = waypoint.label;
    this.objective = waypoint.objective;
    this.distance = distance;
    this.sprite.scale.x = this.objective ? 0.32 : 0.26;
    this.sprite.scale.y = this.objective ? 0.08 : 0.065;
    const ctx = this.context;
    ctx.clearRect(0, 0, 512, 128);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(20, 16, 28, 0.85)';
    ctx.font = '700 44px system-ui, sans-serif';
    const label = waypoint.label.toUpperCase();
    ctx.strokeText(label, 256, 36, 496);
    ctx.fillStyle = '#ff9bee';
    ctx.fillText(label, 256, 36, 496);
    ctx.font = '700 38px system-ui, sans-serif';
    const detail = waypoint.objective ? `${waypoint.objective.toUpperCase()} · ${distance}` : distance;
    ctx.strokeText(detail, 256, 92, 496);
    ctx.fillStyle = '#f0efd9';
    ctx.fillText(detail, 256, 92, 496);
    this.texture.needsUpdate = true;
  }
}

function createEffect() {
  const mesh = new Mesh<BufferGeometry, MeshBasicMaterial>(tracer, new MeshBasicMaterial({ toneMapped: false }));
  mesh.name = 'Strike effect';
  mesh.visible = false;
  return { mesh, own: false, kind: 'gun' as StrikeEvent['kind'], until: 0, duration: 0, blast: 0, id: 0,
    origin: new Vector3(), end: new Vector3(), direction: new Vector3(), playback: new TracerPlayback() };
}

/** Notes in hertz: a fourth up for a kill, a major arpeggio for a site, and an arpeggio to the octave for the mission. */
const blastMs = 2400;
const fanfareNotes: Record<MomentKind, readonly number[]> = {
  kill: [660, 880], bonus: [740, 988], site: [523, 659, 784], complete: [523, 659, 784, 1047],
};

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

  play(kind: StrikeEvent['kind'] | 'lock' | 'unlock' | 'critical') {
    const context = this.context;
    if (context?.state !== 'running') return;
    const sound = context.createOscillator();
    const level = context.createGain();
    const start = context.currentTime;
    const gun = kind === 'gun';
    const heavy = kind === 'aa-fire' || kind === 'flak-burst' || kind === 'aircraft-hit';
    const length = kind === 'critical' ? 0.32 : heavy || kind === 'incoming' || kind === 'hull' ? 0.18 :
      kind === 'burst' ? 0.23 : gun ? 0.075 : kind === 'impact' ? 0.25 : 0.13;
    const pitch = kind === 'critical' ? 690 : kind === 'aa-fire' ? 115 : kind === 'flak-burst' ? 83 : kind === 'aircraft-hit' ? 58 :
      kind === 'lock' ? 760 : kind === 'unlock' ? 460 : kind === 'incoming' ? 285 : kind === 'hull' ? 62 : kind === 'burst' ? 86 : kind === 'gun' ? 130 : kind === 'impact' ? 105 :
      kind === 'hit' ? 726 : kind === 'destroyed' ? 550 : 320;
    sound.type = kind === 'hull' || kind === 'burst' ? 'square' : heavy || gun || kind === 'impact' || kind === 'critical' ? 'triangle' : 'sine';
    sound.frequency.setValueAtTime(pitch, start);
    sound.frequency.exponentialRampToValueAtTime(kind === 'lock' ? 1040 : kind === 'destroyed' ? 820 : pitch * 0.52, start + length);
    level.gain.setValueAtTime(kind === 'hit' ? 0.045 : 0.085, start);
    level.gain.exponentialRampToValueAtTime(0.001, start + length);
    sound.connect(level).connect(context.destination);
    sound.onended = () => { sound.disconnect(); level.disconnect(); };
    sound.start();
    sound.stop(start + length);
  }

  /**
   * A rising chime for an objective kill, a three-note fanfare for a site and a longer one for the mission
   * ([ADR 65](../../docs/adr/65-mission-pacing.md)). Built from oscillators only when a moment happens.
   */
  fanfare(kind: MomentKind) {
    const context = this.context;
    if (context?.state !== 'running') return;
    const notes = kind === 'complete' ? fanfareNotes.complete : kind === 'site' ? fanfareNotes.site :
      kind === 'bonus' ? fanfareNotes.bonus : fanfareNotes.kill;
    const step = kind === 'kill' || kind === 'bonus' ? 0.07 : 0.13;
    const start = context.currentTime;
    for (let i = 0; i < notes.length; i++) {
      const sound = context.createOscillator();
      const level = context.createGain();
      const at = start + i * step;
      const last = i === notes.length - 1;
      const length = last ? (kind === 'complete' ? 0.9 : kind === 'site' ? 0.55 : 0.22) : step * 1.4;
      sound.type = kind === 'kill' || kind === 'bonus' ? 'sine' : 'triangle';
      sound.frequency.setValueAtTime(notes[i], at);
      level.gain.setValueAtTime(0.0001, start);
      level.gain.setValueAtTime(kind === 'kill' || kind === 'bonus' ? 0.06 : 0.09, at);
      level.gain.exponentialRampToValueAtTime(0.001, at + length);
      sound.connect(level).connect(context.destination);
      sound.onended = () => { sound.disconnect(); level.disconnect(); };
      sound.start(at);
      sound.stop(at + length);
    }
  }

  /** A heavy fitting locking home: a low thump under a short metal knock. Folding away is lighter. */
  clunk(heavy: boolean) {
    const context = this.context;
    if (context?.state !== 'running') return;
    const start = context.currentTime;
    for (const [type, from, to, volume, length] of [['triangle', heavy ? 92 : 128, 38, heavy ? 0.26 : 0.12, heavy ? 0.20 : 0.11],
      ['square', heavy ? 410 : 540, 170, heavy ? 0.035 : 0.022, 0.045]] as const) {
      const sound = context.createOscillator();
      const level = context.createGain();
      sound.type = type;
      sound.frequency.setValueAtTime(from, start);
      sound.frequency.exponentialRampToValueAtTime(to, start + length);
      level.gain.setValueAtTime(volume, start);
      level.gain.exponentialRampToValueAtTime(0.001, start + length);
      sound.connect(level).connect(context.destination);
      sound.onended = () => { sound.disconnect(); level.disconnect(); };
      sound.start();
      sound.stop(start + length);
    }
  }

  private growlTone?: OscillatorNode;
  private growlGain?: GainNode;
  private growlDepth?: GainNode;
  private growlLevel = -1;

  /**
   * The Seeker's tone ([ADR 63](../../docs/adr/63-gunner-tools.md)): silent with nothing held on a target, a buzzing
   * growl that rises in pitch as `progress` runs from 0 to 1 while it holds one, then a steady higher tone once locked.
   */
  growl(state: 'off' | 'tone' | 'locked', progress: number) {
    const context = this.context;
    if (context?.state !== 'running') return;
    const level = state === 'off' ? -1 : state === 'locked' ? 2 : Math.floor(clamp(progress, 0, 1) * 12) / 12;
    if (level === this.growlLevel) return;
    this.growlLevel = level;
    if (!this.growlTone) {
      this.growlTone = context.createOscillator();
      this.growlTone.type = 'square';
      this.growlGain = context.createGain();
      this.growlGain.gain.value = 0;
      // A low square wave beats the tone's volume, which makes the growl.
      const buzz = context.createOscillator();
      buzz.type = 'square';
      buzz.frequency.value = 22;
      this.growlDepth = context.createGain();
      this.growlDepth.gain.value = 0;
      buzz.connect(this.growlDepth).connect(this.growlGain.gain);
      this.growlTone.connect(this.growlGain).connect(context.destination);
      this.growlTone.start();
      buzz.start();
    }
    const now = context.currentTime;
    this.growlTone.frequency.setTargetAtTime(state === 'locked' ? 1050 : 420 + Math.max(0, level) * 380, now, 0.03);
    this.growlGain!.gain.setTargetAtTime(state === 'off' ? 0 : 0.022, now, 0.02);
    this.growlDepth!.gain.setTargetAtTime(state === 'tone' ? 0.018 : 0, now, 0.02);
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
  const [targets, truck, drones, armored, bunkers, bomber, parked, enemies] = await Promise.all([
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('rangeTarget'))),
    world.assets.instantiate<Group>('convoyTruck'),
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('defenseDrone'))),
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('armoredTarget'))),
    Promise.all(Array.from({ length: targetSlots }, () => world.assets.instantiate<Group>('bunkerTarget'))),
    world.assets.instantiate<Group>('bomber'),
    world.assets.instantiate<Group>('parkedAircraft'),
    Promise.all((['heavyFlak', 'mobileFlak', 'armoredTruck', 'hardenedBunker'] as const).map((id) => world.assets.instantiate<Group>(id))),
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
    new Mesh(burst, new MeshBasicMaterial({ color: 0xffbc68, toneMapped: false })));
  /**
   * Missiles in flight (ADR 63): a laser missile's pale body or a Seeker's olive one, each with a hot exhaust, drawn
   * larger than life to read at range. A crew can have a laser missile and three Seekers up at once, beside the
   * Kestrel's three pairs of rockets (ADR 64).
   */
  private readonly missiles = Array.from({ length: 16 }, () => {
    const root = new Group();
    root.name = 'Missile';
    const body = new MeshBasicMaterial({ color: 0xe9ece4, toneMapped: false });
    root.add(new Mesh(missileBody, body), new Mesh(missileFlame, new MeshBasicMaterial({ color: 0xffa040, toneMapped: false })));
    root.visible = false;
    return { root, body };
  });
  private readonly missileDirection = new Vector3();
  /** A site's fireball ([ADR 65](../../docs/adr/65-mission-pacing.md)): it swells and fades where the last target fell. */
  private readonly blast = new Mesh(burst, new MeshBasicMaterial({ color: 0xffa040, transparent: true, depthWrite: false,
    toneMapped: false }));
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
  private readonly audio = new StrikeAudio();
  private snapshot?: StrikeSnapshot;
  private tick = 0;
  private arrivedAt = 0;
  private readonly cursor = new EventCursor();
  shotRevision = 0;
  onShot?: (event: StrikeEvent) => void;
  private heardLock: string | null = null;
  private growlTarget?: string;
  private growlSince = 0;
  private readonly seekerTone: SpriteMaterial;
  private readonly seekerLocked: SpriteMaterial;
  private warningAt = 0;
  flakFrom?: Vec3;
  flakUntil = 0;
  hitUntil = 0;
  dropReady = false;
  private readonly bombRelease: Vec3 = [0, 0, 0];
  private readonly rocketAim = new GunAim();
  private readonly rocketHeading: Vec3 = [0, 0, 0];
  private readonly bombImpact: Vec3 = [0, 0, 0];

  constructor(world: World, models: Group[], truck: Group, drones: Group[], armoredModels: Group[], bunkerModels: Group[], bomber: Group, parked: Group,
    [heavy, mobile, armoredTruck, hardened]: Group[]) {
    this.prototypes = { unarmored: models[0].clone(), armored: armoredModels[0].clone(), bunker: bunkerModels[0].clone(),
      vehicle: truck.clone(), air: drones[0].clone(), bomber, parked, 'heavy-flak': heavy, 'mobile-flak': mobile, 'armored-truck': armoredTruck,
      'hardened-bunker': hardened };
    this.root.name = 'Strike training range';
    this.root.visible = false;
    this.dropCue.name = 'Bomb landing cue';
    this.dropCue.visible = false;
    const lockMaterial = new SpriteMaterial({ map: lockBoxTexture(), color: lockCyan, toneMapped: false });
    // The Seeker's box frames the target's body: amber while it growls, green once locked. The server only locks a
    // target in clear sight, so skipping the depth test just keeps the target's own hull and the canopy frame off it.
    const seekerMaterial = (color: number) => new SpriteMaterial({ map: lockBoxTexture(), color, toneMapped: false,
      depthTest: false, depthWrite: false, transparent: true });
    this.seekerTone = seekerMaterial(lampWaiting);
    this.seekerLocked = seekerMaterial(lampReady);
    this.targets = models.map((model, index) => {
      const root = new Group();
      root.name = `Range target ${index + 1}`;
      const diamond = marker(4.2, 4.2, cueGold, Math.PI / 4);
      // Raise the markers into the windscreen during the default approach.
      diamond.name = 'Objective diamond';
      const lockBox = new Sprite(lockMaterial);
      lockBox.name = 'Target lock box';
      lockBox.scale.set(13, 13, 1);
      lockBox.visible = false;
      const seekerBox = new Sprite(this.seekerTone);
      seekerBox.name = 'Seeker lock box';
      seekerBox.scale.set(8, 8, 1);
      seekerBox.renderOrder = 9;
      seekerBox.visible = false;
      diamond.position.y = missions.strike.markerHeight;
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
      const armored = armoredModels[index];
      const bunker = bunkerModels[index];
      const shield = armored.getObjectByName('Armor indicator')!;
      const shell = bunker.getObjectByName('Armor indicator')!;
      drone.visible = false;
      root.add(model, drone, armored, bunker, diamond, lockBox, seekerBox, track, health, stem, wreck);
      this.root.add(root);
      return { root, model, drone, armored, bunker, shield, shell, wreck, diamond, lockBox, seekerBox, track, health, stem,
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
    this.root.add(this.convoy.root, this.defenseCue.root, this.assetCue.root);
    world.createTransformEntity(this.root);
  }

  receive(snapshot: StrikeSnapshot | undefined, tick: number, now: number, flight?: AircraftSnapshot, observer = false,
    designation?: string | null, glide = false, waypoint?: MapWaypoint) {
    this.root.visible = Boolean(snapshot);
    this.dropCue.visible = false;
    this.dropReady = false;
    const audibleLock = snapshot && observer ? designation ?? null : null;
    if (this.heardLock !== audibleLock && observer && snapshot) this.audio.play(audibleLock ? 'lock' : 'unlock');
    this.heardLock = audibleLock;
    // The gunner hears the Seeker they hold: a growl that rises over the second it takes to lock.
    const seeker = snapshot && observer ? flight?.seeker : undefined;
    if (seeker?.target !== this.growlTarget) this.growlSince = now;
    this.growlTarget = seeker?.target;
    this.audio.growl(seeker?.locked ? 'locked' : seeker?.target ? 'tone' : 'off',
      (now - this.growlSince) / (seekerFlight.lockTicks / SIM_HZ * 1000));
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
    const critical = flight && flight.health && flight.health < criticalHealth * fittedAircraft(flight.archetype, flight.fit).health;
    if (critical && now >= this.warningAt) {
      this.audio.play('critical');
      this.warningAt = now + 2000;
    } else if (!critical) this.warningAt = 0;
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
    this.theater?.receive(snapshot, fresh, designation);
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
      target.diamond.position.y = target.lockBox.position.y = markerHeight;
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
      target.lockBox.visible = hp > 0 && designation === info.id;
      // The Seeker locks the body: 2 m up on a ground target, as the server aims.
      target.seekerBox.visible = hp > 0 && flight?.seeker?.target === info.id;
      target.seekerBox.material = flight?.seeker?.locked ? this.seekerLocked : this.seekerTone;
      target.seekerBox.position.y = air ? 0 : 2;
      target.diamond.visible = hp > 0 && !target.lockBox.visible;
      target.diamond.material.color.setHex(spec.kind === 'armored' && intact ? cyan : cueGold);
      target.diamond.material.rotation = spec.kind ? 0 : Math.PI / 4;
      target.diamond.scale.x = spec.kind === 'bunker' ? 7.14 : 4.2;
    }
    this.receiveGunTargets(snapshot, definition, previous, ticks);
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
    this.receiveEvents(snapshot.events, tick, now, flight, observer);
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

  private receiveEvents(events: readonly StrikeEvent[], tick: number, now: number, flight: AircraftSnapshot | undefined,
    observer: boolean) {
    for (const event of events) {
      if (!this.cursor.accept(event, tick)) continue;
      if (event.shot) {
        const tracer = this.effects[event.shot % this.effects.length];
        if (tracer.id === event.shot && tracer.mesh.visible && (tracer.kind === 'gun' || tracer.kind === 'burst')) {
          tracer.playback.finish(tracer.origin.distanceTo(this.end.set(...event.position)));
        }
      }
      const own = event.aircraftId === flight?.id && Boolean(event.station) === observer;
      const flak = event.kind === 'aa-fire' || event.kind === 'flak-burst' || event.kind === 'aircraft-hit';
      if (event.aircraftId === flight?.id && (event.kind === 'aa-fire' || event.kind === 'aircraft-hit')) {
        this.flakFrom = event.kind === 'aa-fire' ? event.position : event.end;
        this.flakUntil = now + 1750;
      }
      if (event.kind === 'hit' || event.kind === 'destroyed') {
        if (own) this.hitUntil = now + 480;
      }
      if (flight && (own || event.kind === 'impact' || event.kind === 'destroyed' || event.kind === 'hull' || event.kind === 'incoming' ||
        flak && event.kind !== 'aircraft-hit' && this.end.set(...flight.position).distanceToSquared(this.direction.set(...event.position)) < flakGuns.heavy.range ** 2 ||
        event.kind === 'aircraft-hit' && event.aircraftId === flight.id)) this.audio.play(event.kind);
      if (event.kind === 'drop' || event.kind === 'incoming' || event.kind === 'hull') continue;
      // A burst at our own hit point would fill the cockpit view; the direction cue, tone and health readout cover it.
      if (event.kind === 'aircraft-hit' && event.aircraftId === flight?.id) continue;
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
        mesh.quaternion.identity();
        mesh.material.color.setHex(event.kind === 'hit' && !event.blast ? cueReady : event.kind === 'aa-fire' ? 0xffe9ac : 0xff9b50);
      }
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

  /** Names the active waypoint and its distance from the aircraft at `x`, `z`; redrawn only when the text changes. */
  /** Sounds a mission moment and, for a site or the mission, lights a fireball where the last target fell. */
  celebrate(kind: MomentKind, position: Vec3 | undefined, now: number) {
    this.audio.fanfare(kind);
    if ((kind !== 'site' && kind !== 'complete') || !position) return;
    this.blast.position.set(position[0], position[1] + 6, position[2]);
    this.blastAt = now;
  }

  private renderBlast(now: number) {
    const age = (now - this.blastAt) / blastMs;
    this.blast.visible = age >= 0 && age < 1;
    if (!this.blast.visible) return;
    this.blast.scale.setScalar(12 + 48 * Math.sqrt(age));
    this.blast.material.opacity = 0.9 * (1 - age);
    this.blast.material.color.setHex(age < 0.35 ? 0xffd27a : 0xff8a3a);
  }

  labelWaypoint(waypoint: MapWaypoint | undefined, x: number, z: number) {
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
    this.flakUntil = this.warningAt = 0;
    this.hitUntil = 0;
  }

  /** A cockpit fitting locks into place, or folds away. */
  clunk(heavy: boolean) {
    this.audio.clunk(heavy);
  }

  slewSound(amount: number) {
    this.audio.moveTurret(amount);
  }

  /**
   * `view` is the server tick, possibly fractional, of the aircraft poses being drawn. Gun rounds are timed from
   * the pose they were fired from on that clock, so each stream stays with the gun as drawn.
   */
  render(now: number, view?: number) {
    this.renderBlast(now);
    if (!this.snapshot) return;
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
      mesh.scale.setScalar(drop.style === 'enemy' ? 1.4 : 0.85);
      mesh.position.set(drop.from[0] + (drop.to[0] - drop.from[0]) * t, height,
        drop.from[2] + (drop.to[2] - drop.from[2]) * t);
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
