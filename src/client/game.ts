import { createSystem, Quaternion, Vector3, type Group, type Object3D, type World } from '@iwsdk/core';
import type { Archetype } from '../shared/aircraft.ts';
import { ROOM_CODE, type AircraftSnapshot, type Snapshot } from '../shared/protocol.ts';
import { aircraftSlots } from '../shared/missions/plan.ts';
import type { CrewPose } from '../shared/crew-pose.ts';
import { mission, standardMission } from '../shared/missions/catalog.ts';
import { maps } from '../shared/maps.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import { SIM_HZ } from '../shared/flight.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import type { GlidePose, StrikeSnapshot } from '../shared/strike.ts';
import { firesRockets, gunRange, type HauledWeapon } from '../shared/weapons.ts';
import {
  aimPitch, aimYaw, fireBlocked, pitchCommand, yawCommand, type AimMount, type AircraftDefinition, type Station,
} from '../shared/aircraft.ts';
import { dropAvailable, switchVisible, type CockpitAction, type ScopeKeyAction, type SeatControls } from './cockpit-actions.ts';
import { CockpitView } from './cockpit.ts';
import { FlightConnection } from './connection.ts';
import { CrewFigure } from './crew-figure.ts';
import { CrewScreen } from './crew-screen.ts';
import { FlightPanel } from './flight-panel.ts';
import { FlightOutcome } from './flight-outcome.ts';
import { flightOutcomeText } from './flight-outcome-text.ts';
import { joinMoments, MissionEnd, missionMoment, MomentBanner, rearmMoment, type Moment } from './mission-moments.ts';
import { challengeLines } from './lobby/lobby-text.ts';
import { gunnerLesson } from './flight-text.ts';
import { GlideView } from './glide-view.ts';
import { ShotPreview } from './shot-preview.ts';
import { GunSight } from './gun-sight.ts';
import { TurretHold } from './turret-hold.ts';
import { LaserView } from './laser-view.ts';
import type { HandState } from './hand-state.ts';
import { DashScope } from './dash-scope.ts';
import { GunshipEye } from './gunship-eye.ts';
import { RoofScope, type LaserScope } from './laser-scope.ts';
import { WindowGun } from './window-gun.ts';
import { SeekerEye } from './seeker-eye.ts';
import { BombCockpit } from './bomb-cockpit.ts';
import { BombStation, type StationHands } from './bomb-station.ts';
import type { BombRange } from './aim-glass.ts';
import { drawPlacards } from './placard-sheet.ts';
import { gestureTargets } from './gesture-targets.ts';
import { bombStationSide, laserScopePlace, type ScopePlacement } from './cockpit-layout.ts';
import type { LaunchFacts } from './scope-launch.ts';
import type { GunTarget } from './gun-aim.ts';
import { trims } from '../look/trims.ts';
import { lookTime } from '../look/water.ts';
import { MapScenery } from './map-scenery.ts';
import { pictures } from './pictures.ts';
import { CockpitLight } from './cockpit-light.ts';
import { FlightPrep } from './flight-prep.ts';
import { defaultShadows } from './headset-model.ts';
import { ImmersiveMenu } from './immersive-menu.ts';
import { ImmersiveMode } from './immersive-mode.ts';
import { MapDisplay } from './map-display.ts';
import { controlNames, MapModel, type MapContents } from './map-model.ts';
import { CockpitInput } from './input.ts';
import { DesktopLobby } from './lobby/desktop-lobby.ts';
import type { Dispatch } from './lobby/desk/dispatch.ts';
import { ImmersiveLobby } from './lobby/immersive-lobby.ts';
import { PlayerRig } from './player-rig.ts';
import { flownForGunner, pilotPresent, type SeatCapabilities, type SeatContext } from './seat-context.ts';
import { placeOnlyShown } from './scene-walk.ts';
import { SeatHandoff } from './seat-handoff.ts';
import { ClientSession } from './session.ts';
import { defaultLobbyOptions, isShadowEdge, savedCockpitSettings, savedKey, savedRows, Store } from './settings.ts';
import { AudioMixer } from './audio/mixer.ts';
import { FlightAudio } from './audio/flight-audio.ts';
import { createStrikeView, type StrikeView } from './strike-view.ts';
import { renderThumbnails } from './thumbnails.ts';
import { createAircraftViews, viewKey } from './visuals.ts';

const SEND_MS = 1000 / 30;
const DISPLAY_MS = 125;
/** How to press the map's YES for a line-up (ADR 61). */
const LINE_UP_HINT_VR = 'HAND ON YES, PULL TRIGGER';
const LINE_UP_HINT_DESKTOP = 'PRESS L';
const flakDirections = ['ahead', 'front right', 'right', 'rear right', 'behind', 'rear left', 'left', 'front left'];

const noTargets: readonly GunTarget[] = [];
const vertical = new Vector3(0, 1, 0);

type AircraftViews = Awaited<ReturnType<typeof createAircraftViews>>;

/** What the gunner's hands work in each aircraft that has it ([ADR 85](../../docs/adr/85-gunner-stations.md)). */
interface Fittings {
  readonly scopes: Partial<Record<Archetype, LaserScope>> & { readonly bulwark: LaserScope };
  readonly eyes: Partial<Record<Archetype, SeekerEye>> & { readonly bulwark: SeekerEye };
  readonly gun: WindowGun;
}
/** How long the room has to answer that the cannon is loaded, or the guns are, before the client asks again, in milliseconds. */
const loadRetry = 400;

export async function startGame(world: World, surface: HTMLElement) {
  const light = new CockpitLight(world);
  const [views, shell, range, gunnerStations, nose, ball, yoke, outerIsland, panelParts, crewmate, hollowCoast,
    bombStation, roofScope, dashScope, gunshipEye, windowGun, yokeSeeker, dashSeeker, bombCockpit] = await Promise.all([
    createAircraftViews(world, light.corners), world.assets.instantiate<Group>('cockpitShell'), createStrikeView(world),
    world.assets.instantiate<Group>('gunnerStations'),
    world.assets.instantiate<Group>('poweredNoseInterior'), world.assets.instantiate<Group>('ballTurretInterior'),
    world.assets.instantiate<Group>('poweredYoke'),
    world.assets.instantiate<Group>('outerIsland'), world.assets.instantiate<Group>('controlPanel'),
    world.assets.instantiate<Group>('crewFigure'), world.assets.instantiate<Group>('hollowCoast'),
    world.assets.instantiate<Group>('bombStation'), world.assets.instantiate<Group>('laserScope'),
    world.assets.instantiate<Group>('dashScope'), world.assets.instantiate<Group>('gunshipEye'),
    world.assets.instantiate<Group>('windowGun'), world.assets.instantiate<Group>('seekerEye'),
    world.assets.instantiate<Group>('seekerEye'), world.assets.instantiate<Group>('bombCockpit'),
  ]);
  drawPlacards();
  const cockpit = new CockpitView(world, shell, gunnerStations, nose, ball, yoke, panelParts);
  const scenery = new MapScenery(world, world.scene.getObjectByName('Island airfield'), outerIsland, hollowCoast);
  placeOnlyShown(hollowCoast.parent!);
  const game = new FlightGame(world, surface, views, cockpit, range, new CrewFigure(crewmate), scenery,
    new LaserView(world), bombStation, bombCockpit, {
      scopes: { bulwark: new RoofScope(world, roofScope), helicopter: new DashScope(world, dashScope), fortress: new GunshipEye(world, gunshipEye) },
      eyes: { bulwark: new SeekerEye(world, yokeSeeker, trims.bulwark), helicopter: new SeekerEye(world, dashSeeker, trims.helicopter) },
      gun: new WindowGun(windowGun),
    }, light);
  world.registerSystem(class FlightSystem extends createSystem({}) {
    update(dt: number) { game.update(Math.min(dt, 0.1)); }
  });
  // Aircraft pictures for the lobby tiles. The lobbies work without them while they render.
  renderThumbnails(world).then((images) => game.setThumbnails(images))
    .catch((error: unknown) => console.warn('Aircraft thumbnails unavailable', error));
  return game;
}

function inviteUrl(code?: string) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  return url;
}

const savedProfile = {
  load: () => localStorage.getItem('flight-profile'),
  save: (code: string) => localStorage.setItem('flight-profile', code),
};

/**
 * Composition root and frame loop. Connects the session, the desktop and VR views, input and the
 * player rig, and sends flight or aim input to the server. Each concern lives in its own module.
 */
class FlightGame {
  private readonly settings = new Store(savedCockpitSettings(localStorage, defaultShadows(navigator.userAgent)));
  private readonly mixer = new AudioMixer(this.settings.value);
  private readonly audio = new FlightAudio(this.mixer);
  private readonly options = new Store(defaultLobbyOptions);
  private readonly connection: FlightConnection;
  private readonly session: ClientSession;
  private readonly controls: SeatControls;
  private readonly handoff: SeatHandoff;
  private readonly outcome: FlightOutcome;
  /** Kill, site and completion moments in front of the viewer (ADR 65). */
  private readonly banner: MomentBanner;
  private readonly ending = new MissionEnd();
  /** When this client last asked for the hangar, because the server refuses while it is saving credits. */
  private askedHome = -Infinity;
  private lastMoment?: { moment: Moment; at: number };
  private readonly input: CockpitInput;
  private readonly rig: PlayerRig;
  private readonly glideView: GlideView;
  private localGlide?: GlidePose;
  /** Which way a VR gunner looked as they went to watch their bomb hit, to the left of the seat's front. */
  private strikeGaze = 0;
  /** What a hit achieved, until the gunner has seen it. */
  private heldMoment?: Moment;
  private readonly xr: ImmersiveMode;
  private dispatch?: Dispatch;
  private deskAsked = false;
  private readonly desktopLobby: DesktopLobby;
  private readonly immersiveLobby: ImmersiveLobby;
  private readonly lessonMenu = new ImmersiveMenu('Gunner lesson', { width: 0.88, pixels: [1024, 384], overlay: true });
  private readonly panel: FlightPanel;
  private readonly crewScreen: CrewScreen;
  /** The moving map: one canvas for the cockpit screen and the desktop panel or overlay (ADR 38). */
  private readonly map = new MapDisplay();
  private readonly mapModel = new MapModel();
  private mapContents?: MapContents;
  private mapOverlay = false;
  private readonly sight: GunSight;
  /** The gunner's Turret stabiliser (ADR 64). */
  private readonly turretHold = new TurretHold();
  private readonly preview = new ShotPreview();
  private burstPressed = false;
  private sentGun = false;
  private pilotAboard = false;
  private readonly flakDirection = new Vector3();
  private readonly inverseSeat = new Quaternion();
  private sendAt = 0;
  private refreshAt = 0;
  private inputActive = false;
  private returningToLobby = false;
  private lessonStep?: 0 | 1;
  private dismissedOutcomeRun?: number;
  private readonly world: World;
  private readonly views: AircraftViews;
  private readonly cockpit: CockpitView;
  private readonly range: StrikeView;
  private readonly crewmate: CrewFigure;
  private readonly scenery: MapScenery;
  private readonly light: CockpitLight;
  private readonly prep: FlightPrep;
  /**
   * The gunner's fittings ([ADR 85](../../docs/adr/85-gunner-stations.md)): the laser scope and the Seeker of the aircraft they are
   * in, and the Portside's window gun. `pointed` names the guided weapon whose ray goes out with this frame's input.
   */
  private readonly fittings: Fittings;
  private readonly laser: LaserView;
  private scope: LaserScope;
  private eye: SeekerEye;
  private readonly gun: WindowGun;
  /** The gun's handle is where the room has the weapon, so from here on the handle decides. */
  private gunKnown = false;
  private askLoadAt = 0;
  private readonly eyeFacts = { pilot: false, rounds: 0, cooling: false };
  /** The Bulwark's glide bomb, whose station is pulled down beside the gunner, and the bomb's cockpit its visor shows. */
  private readonly station: BombStation;
  private readonly bomb: BombCockpit;
  private readonly bombFacts: LaunchFacts = { pilot: false, rounds: 0, guiding: false, cooling: false };
  private readonly bombHands: StationHands = { handles: ['idle', 'idle', 'idle'], stick: 'idle', seat: 'idle', fire: false, finger: false };
  private readonly bombRange: BombRange = { left: 0, total: 1 };
  private readonly stationTurn = new Quaternion();
  private readonly stationEye = new Vector3();
  /** The room has been asked to select the turret again, for a gunner who puts the headset on with the bomb selected. */
  private askedForGuns = false;
  /** What the pictures on the gunner's screens leave out. The last entry is the aircraft they are in. */
  private readonly unseen: Object3D[];
  private pointed: HauledWeapon | null = null;
  private readonly pointing = new Vector3();

  constructor(world: World, surface: HTMLElement, views: AircraftViews, cockpit: CockpitView, range: StrikeView,
    crewmate: CrewFigure, scenery: MapScenery, laser: LaserView, bombStation: Group, bombCockpit: Group,
    fittings: Fittings, light: CockpitLight) {
    this.world = world;
    this.light = light;
    this.prep = new FlightPrep(world, cockpit, light.shadow,
      (slot, archetype) => views.get(viewKey({ id: aircraftSlots[slot], archetype })));
    this.fittings = fittings;
    this.scope = fittings.scopes.bulwark;
    this.eye = fittings.eyes.bulwark;
    this.gun = fittings.gun;
    this.laser = laser;
    this.views = views;
    this.cockpit = cockpit;
    this.range = range;
    this.crewmate = crewmate;
    this.scenery = scenery;
    this.sight = new GunSight(world);
    this.unseen = [cockpit.root, laser.beam, this.sight.root, this.sight.lead, world.player.head, world.player.head];
    const pictureOff = new URL(location.href).searchParams.get('scope') === 'off';
    for (const scope of Object.values(fittings.scopes)) scope.pictureOff = pictureOff;
    world.createTransformEntity(this.preview.mesh);
    range.onShot = (event) => this.preview.confirm(event);
    range.onEvent = this.audio.event.bind(this.audio);
    this.lessonMenu.root.position.set(0, -0.06, -0.84);
    this.lessonMenu.root.scale.setScalar(0.72);
    cockpit.root.add(this.lessonMenu.root);
    this.connection = new FlightConnection((message) => this.session.receive(message),
      (online) => this.session.connectionChanged(online));
    this.session = new ClientSession(this.connection, savedProfile, {
      changed: () => {
        this.planAhead();
        this.render();
      },
      snapshot: (previous, before) => this.receiveSnapshot(previous, before),
      joined: (code) => {
        this.immersiveLobby.show('home');
        this.desktopLobby.menu.reset();
        history.replaceState(null, '', inviteUrl(code));
      },
      left: () => history.replaceState(null, '', inviteUrl()),
      cleared: (solo) => this.clearRoom(solo),
      rejected: () => {
        this.handoff.finish(performance.now());
        this.returningToLobby = false;
      },
      // Unscored Sandbox flights are for automated tests and are only offered with `?practice` in the URL.
    }, new URL(location.href).searchParams.has('practice') ? 'sandbox' : 'arcade');
    const code = new URL(location.href).searchParams.get('room')?.toUpperCase() ?? '';
    if (ROOM_CODE.test(code)) this.session.inviteCode = code;

    this.handoff = new SeatHandoff(world, this.session);
    this.outcome = new FlightOutcome(world, {
      resume: () => {
        this.dismissedOutcomeRun = this.session.snapshot?.strike?.run;
        this.render();
      },
      retry: () => this.session.restart(),
      next: () => this.session.flyNext(),
      menu: () => {
        this.dismissedOutcomeRun = this.session.snapshot?.strike?.run;
        this.returnToLobby();
      },
    });
    this.banner = new MomentBanner(world.player.head);
    const { session, handoff } = this;
    this.controls = {
      get capabilities() { return session.seat.capabilities; },
      get seatSwitch() { return handoff.offer; },
    };
    this.input = new CockpitInput(surface, this.controls, this.settings,
      () => this.enabled() && !this.xr.active, (action) => this.action(action));
    this.rig = new PlayerRig(world, surface, this.settings);
    this.glideView = new GlideView(world);
    this.bomb = new BombCockpit(world, bombCockpit);
    this.station = new BombStation(bombStation, this.glideView.monitor, this.bomb);
    // What each hand holds, or would take or press where it is.
    if (import.meta.env.DEV) gestureTargets(cockpit.root, (add) => {
      for (const side of ['left', 'right'] as const) {
        const { held, hover, pose, tracked } = this.input.hands[side];
        const at = held ?? hover;
        if (tracked && at) add(`${held ? 'held' : 'near'}/${side}/${at.toLowerCase().replace(' ', '-')}`, pose);
      }
    });
    this.xr = new ImmersiveMode(world, this.settings, {
      started: () => {
        if (!this.session.code && this.desktopLobby.joining) this.immersiveLobby.show('join');
        else if (this.desktopLobby.planning) this.immersiveLobby.show('plan');
        this.immersiveLobby.disarm();
        this.rig.startSession();
        this.suspend();
        this.syncLesson();
        this.render();
      },
      ended: () => {
        this.immersiveLobby.root.visible = false;
        this.suspend();
        this.syncLesson();
        this.render();
      },
      hidden: () => {
        this.mixer.setVisible(false);
        this.suspend();
      },
      entryChanged: () => {
        this.openDesk();
        this.render();
      },
    });
    const refresh = () => this.render();
    this.desktopLobby = new DesktopLobby(this.session, this.options, this.settings,
      { copyInvite: () => this.copyInvite(), refresh });
    this.immersiveLobby = new ImmersiveLobby(world, this.session, this.options, this.settings, {
      copyInvite: () => this.copyInvite(),
      recenter: () => this.rig.requestRecenter(),
      exitVR: () => this.xr.exit(),
      changed: refresh,
    });
    const crewActions = {
      action: (action: CockpitAction) => this.action(action),
      returnToLobby: () => this.returnToLobby(),
      switchSeat: () => this.switchSeat(),
      exiting: () => this.returningToLobby,
    };
    this.panel = new FlightPanel(this.session, this.controls, this.settings, {
      ...crewActions,
      advanceLesson: () => this.advanceLesson(),
      dismissLesson: () => this.dismissLesson(),
    });
    this.crewScreen = new CrewScreen(this.session, this.controls, this.settings, crewActions, this.xr.timing);
    const press = () => this.mixer.play('click', 0.23);
    for (const menu of [this.crewScreen.panel, this.immersiveLobby.panel, this.lessonMenu, this.outcome.panel]) menu.onPress = press;
    const desktopPress = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('button:enabled, summary')) press();
    };
    window.addEventListener('click', desktopPress, true);
    world.addCleanup(() => {
      window.removeEventListener('click', desktopPress, true);
      this.mixer.dispose();
    });
    this.crewScreen.root.visible = true;
    cockpit.screen = this.crewScreen.root;
    cockpit.mapScreen = this.map.screen;
    // `?map=off` hides the cockpit's map screen for a frame-time A/B test on the headsets (ADR 68).
    this.map.screen.visible = new URL(location.href).searchParams.get('map') !== 'off';
    this.xr.mapHidden = !this.map.screen.visible;
    // `?shadows=soft`, `hard` or `off` picks the Cockpit shadows for one visit, for the same kind of test (ADR 87).
    const shadows = new URL(location.href).searchParams.get('shadows');
    if (isShadowEdge(shadows)) this.settings.update({ cockpitShadows: shadows });
    light.edge = this.settings.value.cockpitShadows;
    this.panel.showMap(this.map.canvas, false);
    this.panel.mapTiming = this.map;
    this.input.atScreen = this.crewScreen.near;
    this.input.switchPoints = cockpit.switchPoints;
    this.options.subscribe(refresh);
    this.settings.subscribe((changed) => {
      for (const { key } of savedRows) if (changed.has(key)) {
        this.mixer.settings(this.settings.value);
        localStorage.setItem(savedKey(key), String(this.settings.value[key]));
        this.desktopLobby.render();
      }
      if (changed.has('cockpitShadows')) {
        this.light.edge = this.settings.value.cockpitShadows;
        localStorage.setItem(savedKey('cockpitShadows'), this.settings.value.cockpitShadows);
      }
      if (changed.has('mirror') || changed.has('yokeReach')) this.suspend();
      this.input.noseReach = this.settings.value.yokeReach;
      this.immersiveLobby.invalidate();
      this.crewScreen.invalidate(true);
    });

    window.addEventListener('blur', () => { if (!this.xr.active) this.suspend(); });
    document.addEventListener('visibilitychange', () => {
      this.mixer.setVisible(this.xr.visible);
      if (document.hidden) this.suspend();
    });
    window.addEventListener('pagehide', () => {
      this.mixer.setVisible(false);
      this.suspend();
    });
    this.render();
    this.connection.connect();
  }

  /** Seated input is live while the player has control of their seat. */
  private enabled() {
    return Boolean(this.session.seat.seat && !this.returningToLobby && !this.handoff.pending && this.session.online &&
      !this.outcome.active && this.lessonStep === undefined && this.session.seat.flight?.health !== 0 &&
      (this.xr.active ? this.world.session?.visibilityState === 'visible' : !document.hidden && document.hasFocus()));
  }

  /** Releases held controls and tells the server this player stopped sending input. */
  private suspend() {
    if (this.inputActive && this.session.code) this.session.send({ type: 'idle', seq: this.session.nextSequence() });
    this.inputActive = false;
    this.input.resetTransient();
    this.burstPressed = this.sentGun = false;
    this.preview.clear();
    this.mixer.loop('servo', 0);
  }

  setThumbnails(images: Map<Archetype, HTMLCanvasElement>) {
    this.immersiveLobby.setImages(images);
    this.desktopLobby.setImages(new Map([...images].map(([archetype, canvas]) => [archetype, canvas.toDataURL()])));
    this.render();
  }

  /**
   * Loads the dispatch desk, which is the VR lobby (ADR 98), once this browser is known to have VR. Until then, and if it
   * fails, VR has the full menu. `?desk=off` keeps the menu for one visit.
   */
  private openDesk() {
    const query = new URL(location.href).searchParams;
    if (this.deskAsked || !this.xr.supported || query.get('desk') === 'off') return;
    this.deskAsked = true;
    void import('./lobby/desk/dispatch.ts').then(({ Dispatch }) => {
      this.dispatch = new Dispatch(this.world, this.session,
        { changed: () => this.render(), sound: (name, volume, rate) => this.mixer.play(name, volume, rate) });
      this.immersiveLobby.desk = () => this.dispatch?.toggle();
      this.render();
    }).catch(error => console.error('Could not open the dispatch desk', error));
  }

  /** Refreshes every DOM view and marks the VR menu for redraw. */
  private render() {
    this.syncOutcome();
    this.desktopLobby.render();
    this.dispatch?.render(this.immersiveLobby.menu, this.xr.active);
    this.session.watchGames((this.xr.active ? this.immersiveLobby.menu.browsing : this.desktopLobby.joining) || Boolean(this.dispatch?.browsing));
    this.panel.render();
    this.renderLesson();
    this.xr.renderButtons(Boolean(this.session.seat.seat), this.returningToLobby || this.handoff.pending);
    this.immersiveLobby.invalidate();
    this.crewScreen?.invalidate();
  }

  private get lessonAvailable() {
    return switchVisible(this.controls, 'gunner-help');
  }

  private get lessonKey() {
    return this.xr.active ? 'flight-gunner-lesson-vr' : 'flight-gunner-lesson-desktop';
  }

  /** First use is tracked separately for the two input modes, on this browser. */
  private syncLesson() {
    this.lessonStep = undefined;
    const snapshot = this.session.snapshot;
    if (this.lessonAvailable && snapshot?.mode === 'arcade' && snapshot.phase === 'flying' && !localStorage.getItem(this.lessonKey)) {
      this.startLesson();
    }
  }

  private startLesson() {
    this.suspend();
    this.lessonMenu.set('', '', []);
    this.lessonMenu.disarm();
    this.lessonStep = 0;
  }

  private advanceLesson() {
    if (this.lessonStep === 0) {
      this.lessonStep = 1;
      this.renderLesson();
    } else this.dismissLesson();
  }

  private dismissLesson() {
    if (this.lessonStep === undefined) return;
    localStorage.setItem(this.lessonKey, 'seen');
    this.lessonStep = undefined;
    this.renderLesson();
  }

  private renderLesson() {
    const step = this.outcome.active ? undefined : this.lessonStep;
    const immersive = this.xr.active;
    this.panel.renderLesson(this.controls.capabilities, immersive ? undefined : step);
    this.lessonMenu.root.visible = immersive && step !== undefined;
    if (!immersive || step === undefined) return;
    const lesson = gunnerLesson(step, this.controls.capabilities);
    const rows = [{ label: step === 0 ? 'Next' : 'Resume controls', run: () => this.advanceLesson() }];
    if (step === 0) rows.push({ label: 'Skip lesson', run: () => this.dismissLesson() });
    this.lessonMenu.set(lesson.title, lesson.immersive, rows);
  }

  private async copyInvite() {
    const code = this.session.code;
    if (!code) return;
    const invite = inviteUrl(code).href;
    try {
      await navigator.clipboard.writeText(invite);
      this.session.setNotice('Invite link copied.');
    } catch {
      this.session.setNotice(invite);
    }
  }

  private action(action: CockpitAction) {
    const { seat, flight, station, definition, capabilities } = this.session.seat;
    if (!seat || this.outcome.active || this.lessonStep !== undefined) return;
    this.cockpit.flash(action);
    this.mixer.play('click', 0.3, 0.84);
    switch (action) {
      case 'lobby': return this.returnToLobby();
      case 'switch-seat': return this.switchSeat();
      case 'gunner-help':
        if (!this.lessonAvailable || !this.enabled()) return;
        this.startLesson();
        return this.renderLesson();
      case 'map-mode':
        this.map.cycleMode();
        this.cockpit.mapNorthUp = this.map.northUp;
        return;
      case 'map-range': return this.map.cycleRange();
      case 'map':
        if (this.xr.active) return;
        this.mapOverlay = !this.mapOverlay;
        return this.panel.showMap(this.map.canvas, this.mapOverlay);
      case 'zoom':
        if (capabilities.designator) this.scope.cycleZoom();
        return;
      case 'zoom-in':
      case 'zoom-out':
        this.scope.pressZoom(action);
        return this.mixer.play('switch', 0.26, action === 'zoom-in' ? 1.25 : 1.1);
      case 'beam-ahead':
        this.scope.pressRecenter();
        return this.mixer.play('switch', 0.34, 0.9);
      case 'bomb-stowed':
        this.station.press();
        this.station.refuse();
        return this.mixer.play('switch', 0.37, 0.72);
      case 'recenter':
        this.suspend();
        this.input.recenter();
        if (this.xr.active) this.rig.requestRecenter();
        return;
      case 'view':
        if (this.xr.active || this.localGlide) return;
        this.input.chase = !this.input.chase;
        this.input.recenter();
        return;
      case 'drop-lock':
        if (!this.enabled() || !flight || this.pointed !== 'seeker' || !this.input.seeker) return;
        this.eye.pressDrop();
        this.mixer.play('switch', 0.4, flight.seeker?.locked ? 0.9 : 0.72);
        if (flight.seeker?.locked) this.session.send({ type: 'crew', seq: this.session.nextSequence(), generation: flight.generation, action });
        return;
      case 'cycle':
      case 'launch':
      case 'glide':
      case 'laser':
      case 'seeker':
      case 'hold': {
        const allowed = action === 'hold' ? capabilities.crewPilot || capabilities.rotaryPilot :
          action === 'laser' || action === 'seeker' ? this.pointed === action : capabilities.gunner;
        if (!this.enabled() || !flight || !allowed) return;
        // One bomb flies at a time. On desktop it takes the mouse and the fire key meanwhile.
        if (this.localGlide && (action === 'glide' || !this.xr.active)) return;
        // Beside what the last one hit, there is nothing to launch with.
        if (this.glideView.place === 'strike') return;
        const bomb = action === 'glide' || action === 'launch' && flight.crew?.weapon === 'glide';
        if (bomb) this.station.press();
        if (action === 'seeker') this.eye.press();
        const fitting = action === 'laser' ? this.input.scope && this.scope : action === 'seeker' ? this.input.seeker && this.eye :
          bomb && this.input.bomb ? this.station : null;
        if (action === 'launch' && this.input.windowGun && !this.gun.ready) this.mixer.play('switch', 0.37, 0.72);
        if (fitting && !fitting.ready) {
          fitting.refuse();
          this.mixer.play('switch', 0.37, 0.72);
        }
        const generation = flight.generation;
        if (action !== 'cycle' && action !== 'hold') {
          if (!this.xr.active) this.rig.aimAtPointer(this.input, definition?.aimMount);
          // Fire starts now rather than at the next input tick, so this message carries the view tick too.
          this.session.send({ type: 'aim', seq: this.session.nextSequence(), generation, ...this.aimed(true), view: this.shownTick(flight) });
          this.sentGun = this.input.gun;
        }
        if (action === 'launch' && flight.crew?.weapon === 'burst') this.burstPressed = true;
        this.session.send({ type: 'crew', seq: this.session.nextSequence(), generation, action });
        return;
      }
      case 'line-up':
        // The server fades both crew out, then moves the aircraft to the runway's start (ADR 61).
        if (this.enabled() && flight && this.session.seat.lineUp) {
          this.session.send({ type: 'line-up', generation: flight.generation });
        }
        return;
      case 'drop':
        if (this.enabled() && dropAvailable(this.controls) && flight?.weapons) {
          this.session.send({ type: 'drop', seq: this.session.nextSequence(), generation: flight.generation });
        }
        return;
      case 'restart':
        if (!this.session.snapshot?.strike || !capabilities.host) return;
        this.suspend();
        this.session.restart();
        return;
      default:
        if (station?.input !== 'flight') return;
        if (action === 'reset' && flight?.health !== undefined) return;
        if (action === 'reset') this.suspend();
        this.session.send({ type: action });
    }
  }

  private returnToLobby() {
    const { session } = this;
    if (!session.seat.seat || this.returningToLobby || this.handoff.pending) return;
    this.returningToLobby = true;
    this.suspend();
    this.render();
    // The last one out of a flight in VR ends it, so the desk they come back to is ready for the next.
    if (this.xr.active && session.hosting && session.aloneAboard) session.openBriefing();
    else session.release();
  }

  /**
   * In VR a mission that was lost or ended takes the crew back to the dispatch desk (ADR 99), a moment after it has said so.
   * The host takes everyone. A guest whose host plays in a browser waits longer and goes alone, because a seat given up
   * after the return would be their place in the next flight. A win takes nobody out of the cockpit. Each player leaves
   * when they choose to, and once the last one has, the host's desk is ready for the next flight.
   */
  private headHome(snapshot: Snapshot, now: number) {
    const { until } = this.ending, { hosting, seat } = this.session;
    const stays = snapshot.strike?.complete && (!hosting || snapshot.seats.some(({ occupant }) => occupant));
    const leaves = until === undefined || stays || !this.xr.active ? Infinity :
      snapshot.strike?.complete ? snapshot.tick : hosting ? until : until + 2 * SIM_HZ;
    const fading = snapshot.tick >= leaves - 0.15 * SIM_HZ && snapshot.tick < leaves + 3 * SIM_HZ;
    this.handoff.cover(Boolean(seat.flight && (seat.flight.liningUp || fading)), now);
    if (snapshot.tick < leaves) return;
    if (!hosting) this.returnToLobby();
    else if (now - this.askedHome > 1000) {
      this.askedHome = now;
      this.session.openBriefing();
    }
  }

  private switchSeat() {
    if (!this.enabled() || !this.handoff.offer.available) return;
    const { seat, alternateSeat, seatSwap } = this.session.seat;
    if (seat && alternateSeat?.occupant && !seatSwap) {
      this.session.requestSeatSwap(seat.id, alternateSeat.id, alternateSeat.occupant);
      return;
    }
    if (!this.handoff.begin(performance.now())) return;
    this.suspend();
    this.xr.timing.pause();
    this.render();
  }

  private clearRoom(solo: boolean) {
    this.suspend();
    this.lessonStep = undefined;
    this.dismissedOutcomeRun = undefined;
    this.ending.receive(undefined);
    this.outcome.show(undefined, this.xr.active);
    this.returningToLobby = false;
    this.xr.timing.pause();
    this.handoff.reset();
    this.localGlide = undefined;
    this.mapContents = undefined;
    this.input.flyingGlide = false;
    this.glideView.receive(undefined, 0, 0);
    this.glideView.clear();
    this.glideView.replay.clear();
    this.heldMoment = undefined;
    this.range.receive(undefined, 0, 0);
    this.audio.rest(true);
    this.scenery.show(undefined);
    this.desktopLobby.afterRoomCleared(solo);
    this.cockpit.root.visible = false;
    this.crewmate.hide();
    for (const view of this.views.values()) view.clear();
    this.immersiveLobby.afterRoomCleared(solo);
    if (solo && this.xr.active) this.handoff.reveal(performance.now());
    this.planAhead();
  }

  /** Alone, the next flight's map and aircraft are readied from the player's own plan. In a room they follow its snapshots. */
  private planAhead() {
    const { code, draft, plane } = this.session;
    if (code) return;
    const { map } = mission(draft.mission);
    this.scenery.show(map);
    this.map.setMap(map);
    this.prep.receive(draft, plane);
  }

  private receiveSnapshot(previous: Snapshot | undefined, before: SeatContext) {
    const snapshot = this.session.snapshot!;
    const { seat, flight, definition, capabilities } = this.session.seat;
    const now = performance.now();
    this.pilotAboard = Boolean(flight && pilotPresent(snapshot, flight));
    if (previous?.strike?.run !== snapshot.strike?.run) {
      this.preview.clear();
      this.burstPressed = false;
    }
    const gap = snapshot.tick - (previous?.tick ?? snapshot.tick);
    if (snapshot.plan.mission !== previous?.plan.mission) {
      const planned = mission(snapshot.plan.mission);
      this.scenery.show(planned.map);
      this.map.setMap(planned.map);
    }
    if (snapshot.phase === 'briefing') {
      const chosen = this.session.reservation;
      this.prep.receive(snapshot.plan, chosen && snapshot.plan.aircraft[aircraftSlots.findIndex((slot) => slot === chosen.aircraftId)]);
    }
    if (seat) {
      this.mapContents = this.mapModel.update(snapshot, flight?.id,
        controlNames(this.xr.active, this.settings.value.mirror));
      this.map.receive(this.mapContents);
    } else this.mapContents = undefined;
    this.sight.setTargetsLeft(this.mapContents?.targetsLeft);
    this.handoff.refresh();
    this.ending.receive(snapshot);
    this.headHome(snapshot, now);
    // A flight alone ends there and then.
    if (!this.session.snapshot) return;
    this.crewScreen.invalidate();
    const { replay } = this.glideView;
    const glide = capabilities.gunner ? snapshot.strike?.glides?.find((pose) => pose.aircraftId === flight?.id) : undefined;
    if (glide?.id !== this.localGlide?.id) {
      this.input.flyingGlide = Boolean(glide);
      // The gunner sees what it did, and is back in the seat after that. One that hit nothing just takes its picture with it.
      if (glide) this.endReplay();
      else if (!this.watchHit(previous, now)) this.station.visor.leave();
      // The keys and the mouse change jobs. In VR every hand keeps what it holds.
      if (!this.xr.active) this.input.resetTransient();
      this.panel.render();
    }
    this.localGlide = glide;
    if (glide) replay.record(glide, snapshot.tick);
    const right = this.world.camera.matrixWorld.elements;
    this.audio.rightX = right[0];
    this.audio.rightY = right[1];
    this.audio.rightZ = right[2];
    if (this.outcome.active && snapshot.strike?.complete) this.audio.rest(false);
    else this.audio.receive(snapshot, this.session.seat, before, now, this.glideView.place);
    this.glideView.receive(snapshot.strike, snapshot.tick, now);
    this.receiveMoment(previous, flight, now);
    const wasReady = this.range.dropReady;
    this.range.receive(snapshot.strike && replay.hide(snapshot.strike), snapshot.tick, now, flight, capabilities.gunner, Boolean(glide) || replay.running,
      this.mapContents?.waypoint);
    if (!wasReady && this.range.dropReady && dropAvailable(this.controls)) this.audio.releaseWindow(now);
    // Hide aircraft from an earlier plan or run.
    for (const [key, view] of this.views) {
      if (view.root.visible && !snapshot.aircraft.some((craft) => viewKey(craft) === key)) view.clear();
    }
    for (const craft of snapshot.aircraft) {
      const view = this.views.get(viewKey(craft))!;
      if (gap || !previous || craft.generation !== previous.aircraft.find((entry) => entry.id === craft.id)?.generation) {
        view.receive(craft, snapshot.tick, now);
      }
      view.root.visible = true;
      view.showSight(!craft.crew);
    }
    const seatChanged = before.seat?.id !== seat?.id;
    if (seatChanged || previous?.phase !== snapshot.phase) this.syncLesson();
    if (seatChanged) this.changeSeat(now);
    if (flight && (seatChanged || before.flight?.generation !== flight.generation)) {
      // A new seat or an aircraft reset starts from the server's controls.
      this.suspend();
      this.input.flight.throttle = flight.throttle;
      const mount = definition?.aimMount;
      this.input.aim.yaw = mount ? yawCommand(mount, flight.aim.yaw) : 0;
      this.input.aim.pitch = mount ? pitchCommand(mount, flight.aim.pitch) : 0;
      this.turretHold.release();
      this.scope.hide();
      this.station.leave();
      this.endReplay();
      this.gunKnown = false;
    }
    const hadOutcome = this.outcome.active;
    this.syncOutcome();
    if (hadOutcome !== this.outcome.active) this.renderLesson();
  }

  /**
   * Shows the kill, site or completion moment between two snapshots, and counts the announcement down to the debrief
   * ([ADR 65](../../docs/adr/65-mission-pacing.md)).
   */
  private receiveMoment(previous: Snapshot | undefined, flight: AircraftSnapshot | null | undefined, now: number) {
    const { snapshot } = this.session;
    const strike = snapshot?.strike;
    if (!snapshot || !strike || !flight) {
      this.banner.hide();
      return;
    }
    const moment = missionMoment(previous?.strike, strike) ??
      rearmMoment(previous?.aircraft.find((craft) => craft.id === flight.id), flight, strike);
    if (moment && this.glideView.replay.holding) this.heldMoment = this.heldMoment ? joinMoments(this.heldMoment, moment) : moment;
    else if (moment) this.cheer(moment, now);
    const { until } = this.ending;
    if (strike.complete && until !== undefined) {
      this.banner.countdown(Math.ceil((until - snapshot.tick) / SIM_HZ));
    }
  }

  private cheer(moment: Moment, now: number) {
    const recent = this.lastMoment && now - this.lastMoment.at < 1000 ? this.lastMoment.moment : undefined;
    const shown = joinMoments(recent, moment);
    this.banner.show(shown, now);
    this.lastMoment = { moment: shown, at: now };
    // A site that has just been cheered isn't cheered again for its checkpoint.
    if (shown === moment) {
      this.audio.moment(moment.kind);
      // The replay has a fireball of its own, and a site's would reach the gunner who watches.
      if (!this.glideView.replay.running) this.range.celebrate(moment.kind, moment.position, now);
    }
  }

  /**
   * Starts the replay of the hit that ended the gunner's bomb ([ADR 100](../../docs/adr/100-watch-the-bomb-hit.md)), for one who was in
   * the bomb or has its picture down beside them. Says whether there is one to watch.
   */
  private watchHit(previous: Snapshot | undefined, now: number) {
    const strike = this.session.snapshot?.strike;
    if (!strike || !this.inputActive || this.xr.active && !this.station.linked && !this.station.haul.open) return false;
    return this.glideView.replay.begin(previous?.strike, strike, this.range.gunTargets, maps[mission(strike.activity).map].terrain, now);
  }

  /** The bomb hits, in the gunner's eyes: everything that came of it happens now. */
  private showHit(now: number) {
    const { snapshot, seat: { flight, capabilities } } = this.session, { replay } = this.glideView;
    if (snapshot?.strike) {
      const { x, y, z } = replay.eye;
      this.audio.ear = [x, y, z];
      for (const event of replay.events) this.range.show(event, snapshot.strike, now, flight ?? undefined, capabilities.gunner);
      this.audio.ear = undefined;
    }
    if (this.heldMoment) this.cheer(this.heldMoment, now);
    this.heldMoment = undefined;
  }

  /** Cuts the replay short. What the gunner has not seen of it happens at once. */
  private endReplay() {
    const { replay } = this.glideView, { holding } = replay;
    replay.stop();
    if (holding) this.showHit(performance.now());
  }

  private syncOutcome() {
    const { snapshot, seat, debriefStats } = this.session;
    const strike = snapshot?.strike;
    const { until } = this.ending;
    const notice = snapshot && seat.flight && !this.returningToLobby ?
      flightOutcomeText(snapshot, seat.flight, strike?.run === this.dismissedOutcomeRun, debriefStats?.outcome, until,
        this.xr.active ? until : undefined) :
      undefined;
    if (notice && !this.outcome.active) {
      this.suspend();
      if (notice.kind === 'failed') this.mixer.play('radio', 0.38, 0.61, 0, 0.44);
    }
    if (notice?.kind === 'complete') this.banner.hide();
    const canRetry = (notice?.kind === 'failed' || notice?.kind === 'ended') && seat.capabilities.host && !snapshot?.issue;
    const next = seat.capabilities.host && snapshot?.next ? mission(snapshot.next).label : undefined;
    this.outcome.show(notice, this.xr.active, canRetry, notice && notice.kind !== 'respawn' ? debriefStats : undefined, next,
      notice?.kind === 'complete' ? challengeLines(snapshot, this.session.profile, this.session.earnings) : undefined);
  }

  private changeSeat(now: number) {
    this.handoff.finish(now);
    this.xr.timing.pause();
    this.returningToLobby = false;
    this.suspend();
    this.input.recenter();
    this.input.chase = false;
    this.crewScreen.reset();
    if (this.xr.active) {
      this.immersiveLobby.show('home');
      this.immersiveLobby.disarm();
      this.handoff.reveal(now);
    }
    if (!this.session.seat.seat) {
      this.cockpit.root.visible = false;
      for (const view of this.views.values()) view.showExterior(true);
      this.panel.cursor(false, this.input.pointer);
    }
    this.session.setNotice('');
    this.render();
  }

  update(dt: number) {
    const now = performance.now();
    const report = this.xr.sample(now, this.session.headsetLogging && this.enabled(), this.connection.rtt);
    if (report) this.session.send({ type: 'headset-timing', report });
    const work = this.xr.timing.work;
    const start = work.enabled ? performance.now() : 0;
    this.updateFrame(dt, now);
    pictures.sent = false;
    if (work.enabled) work.cpuUpdate.add(performance.now() - start);
  }

  private updateFrame(dt: number, now: number) {
    // The ripple pattern repeats after 250 seconds.
    lookTime.value = now / 1000 % 250;
    this.mixer.setVisible(this.xr.visible);
    this.connection.service(now);
    if (this.handoff.update(now, this.xr.active)) {
      this.session.setNotice('Seat change timed out. Try again.');
      this.render();
    }
    for (const view of this.views.values()) if (view.root.visible) view.render(now);

    const { flight, station, definition, capabilities, airfieldWarning } = this.session.seat;
    this.scenery.update(Boolean(flight), now);
    // The chart reads the same heights the terrain is built from, so it costs little once that is done.
    if (!this.scenery.building) this.map.prepare(performance.now() + (this.scenery.covered ? 9 : 3));
    const immersive = this.xr.active;
    // In VR the gunner looks out of the bomb with the visor at their face, and on desktop whenever one flies.
    // Either way they see what it hit before they are back in the seat.
    const { replay } = this.glideView, seen = replay.update(now);
    if (seen === 'hit') this.showHit(now);
    else if (seen === 'over') this.station.visor.leave();
    const ride = immersive ? this.station.linked : this.localGlide !== undefined || replay.running && !replay.over;
    const before = this.glideView.place;
    const place = this.glideView.update(now, this.localGlide, !ride ? 'seat' : replay.running ? 'strike' : 'bomb', immersive);
    const glideRide = place !== 'seat';
    if (place === 'strike' && before !== place) this.strikeGaze = immersive ? this.rig.gaze() : 0;
    const desk = this.dispatch?.root.visible && !flight ? this.dispatch : undefined;
    const showLobby = immersive && !flight && !desk;
    if (this.immersiveLobby.root.visible && !showLobby) this.immersiveLobby.disarm();
    this.immersiveLobby.root.visible = showLobby;
    if (!flight || !station || !definition) {
      this.crewmate.hide();
      this.range.render(now);
      this.glideView.clear();
      this.bomb.hide();
      this.sight.hide();
      this.preview.clear();
      this.cockpit.strike.setGunOnTarget(false);
      this.inputActive = false;
      this.light.update();
      if (this.session.briefing) this.prep.update(immersive, desk?.root);
      if (immersive) {
        this.rig.seatInLobby();
        if (desk) this.rig.position.copy(desk.eye);
        this.rig.updateXR(this.input, dt, false, undefined);
        if (desk) desk.update(now, dt, this.rig);
        else this.immersiveLobby.update(this.world, this.world.session?.visibilityState === 'visible');
      } else this.rig.showOrbit();
      return;
    }

    const pilot = capabilities.flies;
    const craft = this.views.get(viewKey(flight))!;
    const mount = definition.aimMount;
    this.rig.seatIn(craft.root, station);
    // Correct the aim for the aircraft's motion first, so the gunner's own input and the riding view start from it.
    const stabilised = capabilities.stabiliser && mount !== undefined && this.inputActive;
    if (stabilised) {
      const { yaw, pitch } = this.turretHold.steady(craft.root, craft.velocity, mount, this.input.aim);
      this.input.setAim(yaw, pitch);
    } else this.turretHold.release();
    // In VR a powered-turret gunner rides the turret, so the view turns with the guns, and the horizon stays
    // level. Each is a comfort setting.
    const turretSeat = immersive && capabilities.poweredTurret && mount !== undefined;
    const { rideTurret, levelHorizon } = this.settings.value;
    const riding = turretSeat && rideTurret;
    this.input.viewRoll = turretSeat && mount && (riding || levelHorizon) ? this.rig.rideTurret(aimYaw(mount, this.input.aim.yaw),
      aimPitch(mount, this.input.aim.pitch), riding, levelHorizon) : 0;
    this.cockpit.root.position.copy(this.rig.position);
    this.cockpit.root.quaternion.copy(this.rig.orientation);
    this.cockpit.root.visible = !glideRide && (immersive || !this.input.chase);
    const seated = this.cockpit.root.visible;
    const ball = capabilities.poweredTurret && definition.gunner?.station === 'ball-turret' && seated;
    for (const view of this.views.values()) {
      const own = view === craft;
      view.showExterior(!own || !seated, own && capabilities.gunner, own && ball, own && seated && !ball);
    }

    const mate = this.session.seat.crewmate;
    const { from, to, alpha } = craft.playback;
    if (mate && seated && from && to) this.crewmate.render(craft.root, definition, mate.station, from, to, alpha);
    else this.crewmate.hide();

    const active = this.enabled();
    if (!active && this.inputActive) this.suspend();
    this.inputActive = active;
    // Menus and results are in the seat, so a gunner who can no longer play is back there too.
    if (!active) {
      this.station.visor.leave();
      this.endReplay();
    }
    if (!this.localGlide && !replay.running && this.station.haul.open && (ride || !glideRide)) this.glideView.hang(craft.root);
    if (place === 'bomb') this.rideBomb(immersive);
    else {
      this.bomb.hide();
      if (place === 'strike') this.watchStrike(immersive);
    }
    const { left, right } = this.input.hands;
    const heldLeft = left.held, heldRight = right.held;
    if (immersive) this.rig.updateXR(this.input, dt, active, definition.aimMount);
    else this.rig.updateDesktop(this.input, dt, active, station, definition.aimMount, glideRide);
    if (active && (left.held && left.held !== heldLeft || right.held && right.held !== heldRight)) {
      this.mixer.play('switch', 0.22, 1.13, left.held !== heldLeft ? -0.24 : 0.24);
    }
    if (this.lessonMenu.root.visible) this.lessonMenu.update(this.world, this.xr.visible);
    if (immersive && this.outcome.active) this.outcome.update(this.xr.visible);
    this.banner.update(now);

    const yaw = mount ? aimYaw(mount, this.input.aim.yaw) : 0;
    const pitch = mount ? aimPitch(mount, this.input.aim.pitch) : 0;
    if (!pilot && mount) craft.aim(yaw, pitch);
    this.range.render(now, craft.playback.view, glideRide ? undefined : this.world.camera);
    this.updateFittings(dt, craft.root, definition, station, capabilities, flight, seated, glideRide, yaw, pitch, now);
    if (glideRide && immersive) this.cockpit.lendGloves(this.input, this.bomb.root);
    if (mate && seated && mate.station.role === 'observer') {
      this.laser.drawMate(craft.root, mate.station, flight.laser, this.world.camera);
    } else this.laser.hideMate();
    // Send a newly held trigger on the preview frame. A crew launch may already have sent it.
    if (this.inputActive && (now >= this.sendAt || this.input.gun && !this.sentGun)) {
      if (this.input.gun && !this.sentGun && (pilot ? flight.weapons?.gun === 0 : flight.crew?.ammo.turret === 0)) {
        this.mixer.play('switch', 0.37, 0.72);
      }
      // A VR player's head and hands go to a crewmate who can see them, but not while riding a bomb.
      const pose = immersive && !glideRide && mate?.tracked ? this.rig.sampleCrewPose(craft.root, station, this.input.hands) : undefined;
      this.sendInput(now, pilot, flight.generation, Boolean(flight.weapons), capabilities.gunner, this.shownTick(flight), pose);
    }

    if (capabilities.poweredTurret && mount) {
      const { aim } = this.input;
      const atStop = (!mount.continuous && Math.abs(aim.yaw) >= 0.98) || Math.abs(aim.pitch) >= 0.98;
      this.cockpit.pointTurret(craft.root, mount, yaw, pitch, riding, fireBlocked(mount, yaw, pitch), atStop);
      const slew = active ? Math.round(this.input.slew * 12) / 12 : 0;
      this.mixer.loop('servo', slew * 0.18, 0.74 + slew * 0.47);
    }
    this.placeSight(craft.root, craft.velocity, definition, capabilities, flight, yaw, pitch, seated);
    if (stabilised) {
      this.turretHold.track(craft.root, craft.velocity, mount, this.input.aim,
        this.sight.root.visible ? this.sight.range : gunRange.observer);
    }
    this.previewShot(now, flight, definition, pilot, yaw, pitch);
    this.burstPressed = false;
    this.cockpit.strike.setGunOnTarget(pilot && this.sight.onTarget);
    const lineUp = active ? this.session.seat.lineUp : undefined;
    this.cockpit.offerLineUp(Boolean(lineUp));
    this.armTriggers(flight, mount, capabilities, yaw, pitch);
    this.cockpit.render(this.input, this.controls, this.settings.value, flight, craft.root.quaternion, craft.root.position.y,
      immersive, now, airfieldWarning ?? '');
    this.light.update(seated ? craft : undefined, this.cockpit, station.eye);
    this.map.offerLineUp(lineUp, this.cockpit.lineUpHovered, immersive ? LINE_UP_HINT_VR : LINE_UP_HINT_DESKTOP, now);
    this.crewScreen.update(this.world, now, immersive && this.xr.visible && !this.outcome.active && this.lessonStep === undefined && seated);
    if (seated && (this.xr.visible || !immersive)) {
      this.unseen[this.unseen.length - 1] = craft.root;
      if (this.input.scope) this.scope.drawPicture(now, this.unseen, craft.root);
      if (this.input.seeker) this.eye.drawPicture(now, this.rig.position, this.unseen);
      if (this.input.bomb) this.glideView.updateMonitor(now, this.localGlide !== undefined || replay.running || this.station.haul.open, this.unseen);
    }
    // In VR the map draws for a seat with a map screen while its face is in view; on desktop it is always in the panel
    // or the overlay (ADR 68).
    const faceInView = this.cockpit.mapShown && this.map.inView(this.world.camera);
    // The displays below may send pictures of their own when they are due.
    this.map.update(now, craft.root.position.x, craft.root.position.z, craft.root.quaternion, faceInView || !immersive,
      faceInView && now < this.refreshAt);
    if (!immersive) this.panel.cursor(!pilot && active && !this.localGlide && !glideRide, this.input.pointer);
    if (now >= this.refreshAt) {
      this.refreshAt = now + DISPLAY_MS;
      this.display(now);
    }
  }

  /** The sight has already selected the barrel, transformed it and clipped its cast this frame. */
  private previewShot(now: number, flight: AircraftSnapshot, definition: AircraftDefinition, pilot: boolean,
    yaw: number, pitch: number) {
    const snapshot = this.session.snapshot;
    const { origin, root } = this.sight;
    const { crew, weapons } = flight;
    this.preview.mesh.visible = false;
    if (!this.inputActive || !root.visible || snapshot?.phase !== 'flying' || snapshot.strike?.complete ||
      !this.pilotAboard || flight.health === 0 || flight.liningUp) return this.preview.discardPending();
    if (pilot && weapons && definition.weaponMounts) {
      return this.preview.render(now, snapshot.tick, origin, root.position, 'gun', this.input.gun, weapons.gun,
        weapons.gunReadyAt, definition.weaponMounts.gun.cooldown);
    } else if (!pilot && crew && (crew.weapon === 'turret' || crew.weapon === 'burst') &&
      definition.aimMount && !fireBlocked(definition.aimMount, yaw, pitch)) {
      const weapon = crew.weapon;
      const slot = definition.crewMounts?.[weapon];
      if (slot) return this.preview.render(now, snapshot.tick, origin, root.position, weapon,
        weapon === 'burst' ? this.burstPressed : this.input.gun, crew.ammo[weapon], crew.readyAt[weapon], slot.cooldown);
    }
    this.preview.discardPending();
  }

  /** Places the gun sight where the seat's gun would strike now, from the aircraft as drawn. */
  private placeSight(aircraft: Group, velocity: Vec3, definition: AircraftDefinition, seat: SeatCapabilities,
    flight: AircraftSnapshot, yaw: number, pitch: number, seated: boolean) {
    const snapshot = this.session.snapshot;
    const strike = snapshot?.strike;
    const gun = seat.flies && seat.armedAircraft && !strike?.defense ? definition.weaponMounts?.gun : undefined;
    const turret = seat.gunner ? definition.aimMount : undefined;
    if (!seated || !strike || !(gun || turret)) {
      this.sight.hide();
      return;
    }
    const terrain = maps[mission(strike.activity).map].terrain;
    const targets = snapshot.phase === 'flying' && flight.health !== 0 ? this.range.gunTargets : undefined;
    if (gun) {
      this.sight.pilot(aircraft, velocity, gun.position, terrain, this.world.camera,
        flight.weapons?.gun === 0 ? undefined : targets);
      const mounts = definition.weaponMounts!;
      if (firesRockets(mounts) && !seat.payloadLocked && flight.weapons?.bomb !== 0) {
        this.sight.rocket(aircraft, mounts.bomb.position, terrain, targets);
      }
    } else if (turret) {
      const crew = flight.crew;
      const ammo = crew?.weapon === 'turret' || crew?.weapon === 'burst' ? this.preview.sightAmmo(crew.weapon, crew.ammo[crew.weapon]) : undefined;
      this.sight.turret(aircraft, velocity, turret, yaw, pitch, ammo, terrain, this.world.camera, targets,
        fireBlocked(turret, yaw, pitch), seat.pipper);
    }
  }

  /** Writes into `pointing` the way the turret's guns point in the world. */
  private pointAlong(aircraft: Object3D, mount: AimMount, yaw: number, pitch: number) {
    const bearing = (mount.heading ?? 0) - yaw;
    const level = Math.cos(pitch);
    this.pointing.set(-Math.sin(bearing) * level, Math.sin(pitch), -Math.cos(bearing) * level).applyQuaternion(aircraft.quaternion);
  }

  /**
   * The server tick of the aircraft pose on screen, sent with every flight and aim message so the server fires
   * guns along the line the player is aiming.
   */
  private shownTick(flight: AircraftSnapshot) {
    return Math.round(this.views.get(viewKey(flight))!.playback.view * 100) / 100;
  }

  /** Whether the guns fire for a crew that is flying: someone flies the aircraft, and the mission goes on. */
  private gunsLive(flight: AircraftSnapshot) {
    const { snapshot } = this.session;
    return snapshot?.phase === 'flying' && !snapshot.strike?.complete && this.pilotAboard && flight.health !== 0 && !flight.liningUp;
  }

  /** Says what the triggers on the stick, the yoke and the aiming grip fire, and whether a pull would ([ADR 106](../../docs/adr/106-triggers-stand-up.md)). */
  private armTriggers(flight: AircraftSnapshot, mount: AimMount | undefined, seat: SeatCapabilities, yaw: number, pitch: number) {
    const { guns } = this.cockpit, { crew, weapons } = flight, cannon = !seat.flies && crew?.weapon === 'burst';
    guns.fires = cannon ? 'cannon' : 'guns';
    guns.ready = this.gunsLive(flight) && (seat.flies ? seat.armedAircraft && weapons !== undefined && weapons.gun !== 0 :
      seat.gunner && crew !== undefined && mount !== undefined && flownForGunner(this.pilotAboard, flight) && !fireBlocked(mount, yaw, pitch) &&
      (cannon ? crew.ammo.burst !== 0 && crew.readyAt.burst <= this.session.snapshot!.tick : crew.weapon === 'turret' && crew.ammo.turret !== 0));
  }

  /** Sends the pilot's flight command or the gunner's aim at the input rate. */
  private sendInput(now: number, pilot: boolean, generation: number, armed: boolean, gunner: boolean, view: number,
    pose?: CrewPose) {
    this.sendAt = now + SEND_MS;
    this.sentGun = this.input.gun;
    const seq = this.session.nextSequence();
    const tracked = pose ? { pose, view } : { view };
    if (pilot) {
      this.session.send({ type: 'flight', seq, generation, command: this.input.flight,
        ...(armed ? { weapons: { gun: this.input.gun, assist: false } } : {}), ...tracked });
    } else this.session.send({ type: 'aim', seq, generation, ...this.aimed(gunner), ...tracked });
  }

  /** What every aim message carries: the turret's aim and trigger, the ray of the laser or the Seeker, and the steering of a bomb in flight. */
  private aimed(gunner: boolean) {
    const { aim, gun, glide } = this.input;
    return { command: aim, ...(gunner ? { fire: gun } : {}),
      ...(this.pointed === 'laser' ? { laser: this.laser.ray } : this.pointed === 'seeker' ? { seeker: this.eye.ray } : {}),
      ...(this.localGlide ? { glide: { id: this.localGlide.id, yaw: glide.yaw, pitch: glide.pitch } } : {}) };
  }

  /**
   * Moves the gunner's fittings ([ADR 85](../../docs/adr/85-gunner-stations.md)), which stay as they are while the gunner looks out
   * of the bomb. In VR the hands haul them out. On desktop L and J do, and they point along the turret's aim.
   */
  private updateFittings(dt: number, aircraft: Group, definition: AircraftDefinition, station: Station, seat: SeatCapabilities,
    flight: AircraftSnapshot, seated: boolean, riding: boolean, yaw: number, pitch: number, now: number) {
    this.pointed = null;
    const snapshot = this.session.snapshot, strike = snapshot?.strike, { archetype, crew } = flight, { input } = this;
    const mirror = this.settings.value.mirror, immersive = this.xr.active;
    const role = (seated || riding) && strike ? seat.role : undefined;
    const scope = this.fittings.scopes[archetype] ?? this.scope, eye = this.fittings.eyes[archetype] ?? this.eye;
    if (scope !== this.scope) {
      this.scope.hide();
      this.scope = scope;
    }
    if (eye !== this.eye) {
      this.eye.hide();
      this.eye = eye;
    }
    const scopePlace = role && seat.designator ? laserScopePlace(archetype, role, mirror) : undefined;
    const bombSide = role && seat.glideAvailable ? bombStationSide(archetype, role, mirror) : undefined;
    const hasEye = Boolean(role && seat.seeker), hasGun = Boolean(role && seat.windowGun);
    input.scope = scopePlace ? scope : null;
    if (!scopePlace) {
      scope.hide();
      this.laser.hideOwn();
    }
    input.seeker = hasEye ? eye : null;
    if (!hasEye) eye.hide();
    input.bomb = bombSide ? this.station : null;
    if (!bombSide) this.station.hide();
    input.windowGun = hasGun && immersive ? this.gun : null;
    if (!hasGun) {
      this.gun.hide();
      this.gunKnown = false;
    }
    this.cockpit.strike.besideScope = !mirror && scope.haul.travel > 0.5;
    if (!snapshot || !strike || !crew || !(bombSide || scopePlace || hasEye || hasGun)) return;
    if (hasGun) this.updateGun(dt, flight, crew, snapshot.tick, yaw, pitch, now, immersive, fireBlocked(definition.aimMount!, yaw, pitch));
    // Along the guns, in the world: where the Seeker points, and a desktop gunner's beam.
    if (definition.aimMount) this.pointAlong(aircraft, definition.aimMount, yaw, pitch);
    const terrain = maps[mission(strike.activity).map].terrain;
    const targets = snapshot.phase === 'flying' && flight.health !== 0 ? this.range.gunTargets : noTargets;
    if (scopePlace) {
      scope.showRounds(flownForGunner(this.pilotAboard, flight), crew.ammo.laser, this.missileFlying(strike, flight.id), crew.readyAt.laser > snapshot.tick);
      this.updateScope(dt, aircraft, station, scopePlace, terrain, targets, seat.reach.laser, immersive);
      if (scope.haul.open && this.inputActive) this.pointed = 'laser';
    }
    if (hasEye) {
      this.updateEye(dt, aircraft, station, flight, crew, snapshot.tick, immersive);
      if (eye.haul.open && this.inputActive) this.pointed = 'seeker';
    }
    if (bombSide) this.updateStation(dt, bombSide, flight, crew, snapshot.tick, seat.reach.glide, terrain, targets, immersive);
  }

  /**
   * The Portside's window gun ([ADR 85](../../docs/adr/85-gunner-stations.md)). In VR the hands swing it by its grips, and its
   * yellow handle loads the cannon. On desktop G loads it, and the handle follows.
   */
  private updateGun(dt: number, flight: AircraftSnapshot, crew: NonNullable<AircraftSnapshot['crew']>, tick: number, yaw: number,
    pitch: number, now: number, immersive: boolean, blocked: boolean) {
    const { gun, input } = this, loaded = crew.weapon === 'burst';
    if (!this.gunKnown) {
      gun.haul.reset(loaded);
      this.gunKnown = true;
    }
    if (!immersive) gun.haul.send(loaded);
    const change = gun.move(dt, this.cockpit.root, yaw, pitch);
    if (change === 'out') this.mixer.play('latch', 0.52, 0.72);
    else if (change) this.mixer.play('latch', 0.34, 1.12);
    if (immersive && this.inputActive && gun.haul.open !== loaded && (change || now >= this.askLoadAt)) {
      this.askLoadAt = now + loadRetry;
      this.session.send({ type: 'crew', seq: this.session.nextSequence(), generation: flight.generation, action: gun.haul.open ? 'cannon' : 'guns' });
    }
    gun.show(crew, tick, this.gunsLive(flight) && flownForGunner(this.pilotAboard, flight), blocked);
    const { left, right } = input.hands;
    gun.showHands(dt, this.handAt('Cocking Handle'), this.handAt('Aim Grip', 'left'), this.handAt('Aim Grip', 'right'),
      this.fingerOn('Aim Grip', left, 'left') || this.fingerOn('Aim Grip', right, 'left'),
      this.fingerOn('Aim Grip', left, 'right') || this.fingerOn('Aim Grip', right, 'right'));
  }

  /**
   * The laser scope ([ADR 85](../../docs/adr/85-gunner-stations.md)). In VR the hands haul it out and steer it, and its beam
   * starts ahead of the aircraft and holds a spot in the world once a hand has steered it. On desktop L takes it out and the mouse aims it with the turret. Only one
   * of the scope and the Seeker is out at a time, so locking it out shuts the Seeker's eye.
   */
  private updateScope(dt: number, aircraft: Group, station: Station, place: ScopePlacement, terrain: Terrain,
    targets: readonly GunTarget[], reach: number, immersive: boolean) {
    const { scope, input } = this;
    if (!immersive) scope.haul.send(input.tool === 'laser');
    const change = scope.move(dt, this.cockpit.root, aircraft, place);
    if (change === 'out') this.mixer.play('latch', 0.49, 0.77);
    else if (change) this.mixer.play('switch', 0.37, 0.8);
    if (change === 'out' && immersive) this.eye.haul.send(false);
    scope.showHands(this.handAt('Scope Handle'), this.handAt('Scope Grip', 'left'), this.handAt('Scope Grip', 'right'));
    if (scope.haul.open) {
      scope.shine(dt, this.laser, aircraft, station, terrain, targets, this.world.camera, reach, immersive ? undefined : this.pointing);
    } else this.laser.hideOwn();
    const { left, right } = input.hands;
    scope.showFingers(dt, this.fingerOn('Scope Grip', left, 'left') || this.fingerOn('Scope Grip', right, 'left'),
      this.fingerOn('Scope Grip', left, 'right') || this.fingerOn('Scope Grip', right, 'right'),
      this.handAtKey('zoom-in'), this.handAtKey('zoom-out'), this.handAtKey('beam-ahead'));
  }

  /** Whether a free hand is at that key of the scope. */
  private handAtKey(key: ScopeKeyAction) {
    const { left, right } = this.input.hands;
    return left.hover === key || right.hover === key;
  }

  /** Whether a hand on that grip of the scope or the window gun has its trigger pulled. */
  private fingerOn(part: 'Scope Grip' | 'Aim Grip', hand: { held: unknown; grip: 'left' | 'right'; trigger: boolean }, grip: 'left' | 'right') {
    return hand.held === part && hand.grip === grip && hand.trigger;
  }

  /**
   * The Seeker ([ADR 85](../../docs/adr/85-gunner-stations.md)). A hand lifts its eye by the yellow handle, or J on desktop.
   * Awake, it looks along the guns, so they aim it, until it has a target. Locking it up puts the scope away.
   */
  private updateEye(dt: number, aircraft: Group, station: Station, flight: AircraftSnapshot,
    crew: NonNullable<AircraftSnapshot['crew']>, tick: number, immersive: boolean) {
    const { eye, input, eyeFacts } = this;
    if (!immersive) eye.haul.send(input.tool === 'seeker');
    const change = eye.move(dt, this.cockpit.seekerMount, this.cockpit.root);
    if (change === 'out') this.mixer.play('latch', 0.44, 1.02);
    else if (change) this.mixer.play('switch', 0.37, 0.95);
    if (change === 'out' && immersive) this.scope.haul.send(false);
    const { left, right } = input.hands;
    eyeFacts.pilot = flownForGunner(this.pilotAboard, flight);
    eyeFacts.rounds = crew.ammo.seeker;
    eyeFacts.cooling = crew.readyAt.seeker > tick;
    eye.show(dt, eyeFacts, flight.seeker, tick, this.pointing, this.range.seekerSight(this.cockpit.root.position));
    eye.showHands(dt, this.handAt('Seeker Handle'), left.hover === 'seeker' || right.hover === 'seeker',
      left.hover === 'drop-lock' || right.hover === 'drop-lock');
    if (eye.haul.open) eye.point(this.cockpit.root, aircraft, station, this.pointing);
  }

  /**
   * The Bulwark's glide bomb station ([ADR 85](../../docs/adr/85-gunner-stations.md)). In VR a hand pulls it down to arm the
   * bomb, and nothing else is put away or stops: the guns, the scope and the Seeker all work meanwhile. On desktop it
   * follows G.
   */
  private updateStation(dt: number, side: 1 | -1, flight: AircraftSnapshot, crew: NonNullable<AircraftSnapshot['crew']>,
    tick: number, reach: number, terrain: Terrain, targets: readonly GunTarget[], immersive: boolean) {
    const { station, input, bombFacts, bombHands, bombRange } = this;
    if (!immersive) station.haul.send(crew.weapon === 'glide' && !input.tool);
    else if (crew.weapon !== 'glide') this.askedForGuns = false;
    else if (!this.askedForGuns && this.inputActive) {
      // In VR the bomb has controls of its own, and the yoke's trigger is always the guns'.
      this.askedForGuns = true;
      this.session.send({ type: 'crew', seq: this.session.nextSequence(), generation: flight.generation, action: 'cycle' });
    }
    const change = station.move(dt, this.cockpit.root, side, input.glide, immersive ? input.eye : undefined);
    if (change === 'out') this.mixer.play('latch', 0.52, 0.66);
    else if (change === 'away') this.mixer.play('switch', 0.4, 0.72);
    else if (change === 'on') this.mixer.play('latch', 0.40, 1.22);
    else if (change === 'off') this.mixer.play('latch', 0.33, 0.95);
    else if (change === 'dark') this.mixer.play('switch', 0.37, 0.72);
    if (change === 'dark') station.refuse();
    const { left, right } = input.hands;
    for (const part of [0, 1, 2] as const) bombHands.handles[part] = this.handleAt(part);
    bombHands.stick = this.handAt('Glide Stick');
    bombHands.seat = this.handAt('Seat Handle');
    bombHands.fire = left.hover === 'glide' || right.hover === 'glide';
    bombHands.finger = left.held === 'Glide Stick' && left.trigger || right.held === 'Glide Stick' && right.trigger;
    bombFacts.pilot = flownForGunner(this.pilotAboard, flight);
    bombFacts.rounds = crew.ammo.glide;
    bombFacts.guiding = this.localGlide !== undefined;
    bombFacts.cooling = crew.readyAt.glide > tick;
    bombRange.total = reach;
    bombRange.left = this.localGlide?.left ?? reach;
    bombRange.point = !this.glideView.replay.running && (station.haul.open || this.localGlide) ? this.glideView.distance(terrain, targets) : undefined;
    station.show(dt, side, bombFacts, bombRange, input.glide, bombHands, this.glideView.replay.running);
  }

  /**
   * Puts the player's view in the bomb. In VR they went in facing the station, so the bomb's nose is that way from their seat, round
   * where their eyes were, and their hands find its stick where the station's is.
   */
  private rideBomb(immersive: boolean) {
    const { rig, glideView, station, stationTurn, stationEye } = this, heading = immersive ? station.heading : 0;
    rig.orientation.copy(glideView.turn).multiply(stationTurn.setFromAxisAngle(vertical, -heading));
    if (immersive) stationEye.copy(station.visor.eye).applyAxisAngle(vertical, heading);
    else stationEye.set(0, 0, 0);
    this.pointing.copy(stationEye).applyQuaternion(rig.orientation);
    rig.position.copy(glideView.eye).sub(this.pointing);
    this.bomb.show(rig.position, rig.orientation, stationEye, heading, immersive);
    this.bomb.steer(glideView.eye.y, glideView.bearing, glideView.climb);
  }

  /** Puts the player beside what their bomb hit, level, with it in front of them whichever way they look in VR. */
  private watchStrike(immersive: boolean) {
    const { rig, glideView: { replay } } = this;
    rig.position.copy(replay.eye);
    if (immersive) rig.orientation.setFromAxisAngle(vertical, replay.heading - this.strikeGaze);
    else rig.orientation.copy(replay.turn);
  }

  /** Whether a hand is on one of the bomb station's handles, or near it. */
  private handleAt(part: number): HandState {
    const { left, right } = this.input.hands;
    const on = (control: unknown) => control === 'Station Handle' || control === 'Visor';
    return left.part === part && on(left.held) || right.part === part && on(right.held) ? 'held' :
      left.part === part && on(left.hover) || right.part === part && on(right.hover) ? 'near' : 'idle';
  }

  /** Whether a hand is on part of a fitting, or near it. For the grips of the scope and the window gun, `grip` says which. */
  private handAt(part: 'Scope Handle' | 'Scope Grip' | 'Seeker Handle' | 'Cocking Handle' | 'Aim Grip' | 'Glide Stick' | 'Seat Handle', grip?: 'left' | 'right'): HandState {
    const { left, right } = this.input.hands;
    const atLeft = !grip || left.grip === grip, atRight = !grip || right.grip === grip;
    return atLeft && left.held === part || atRight && right.held === part ? 'held' :
      atLeft && left.hover === part || atRight && right.hover === part ? 'near' : 'idle';
  }

  /** Whether one of this aircraft's laser missiles is in flight: the designator launches one at a time. */
  private missileFlying(strike: StrikeSnapshot, aircraftId: string) {
    const missiles = strike.missiles;
    if (!missiles) return false;
    for (let i = 0; i < missiles.length; i++) {
      if (missiles[i].aircraftId === aircraftId && missiles[i].kind === 'laser') return true;
    }
    return false;
  }

  private display(now: number) {
    const snapshot = this.session.snapshot!;
    const flight = this.session.seat.flight!;
    const { capabilities } = this.session.seat;
    const present = this.pilotAboard;
    const hit = now < this.range.hitUntil;
    let direction = '';
    if (this.range.flakFrom && now < this.range.flakUntil && flight.health) {
      const source = this.flakDirection.set(...this.range.flakFrom).sub(this.rig.position)
        .applyQuaternion(this.inverseSeat.copy(this.rig.orientation).invert());
      const octant = Math.round(Math.atan2(source.x, -source.z) * 4 / Math.PI);
      direction = flakDirections[(octant + 8) % 8];
    }
    this.cockpit.strike.update(snapshot.strike, flight, snapshot.tick, hit, this.range.dropReady, capabilities, present,
      direction, snapshot.phase === 'debrief', this.mapContents?.pilotObjective,
      this.mapContents?.targetsLeft);
    const craft = this.views.get(viewKey(flight))!.root;
    const { x, y, z, w } = craft.quaternion;
    const heading = Math.atan2(-2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
    this.range.labelWaypoint(this.mapContents?.waypoint, craft.position.x, craft.position.z);
    // The valley run's rim band, while the crew runs the Slot.
    const stage = snapshot.strike && standardMission(snapshot.strike.activity) === 'valley-run' ? snapshot.strike.theater?.stage : undefined;
    this.cockpit.rimBand.update(Boolean(capabilities.flies && this.cockpit.root.visible && stage?.startsWith('run')),
      craft.position.x, craft.position.y, craft.position.z);
    if (this.xr.active) return;
    this.panel.update(flight, present, hit, this.range.dropReady, this.input, this.xr.timing, this.connection.rtt, direction);
    this.panel.showWaypoint(this.mapContents?.waypoint, craft.position.x, craft.position.z, heading, this.map);
  }
}
