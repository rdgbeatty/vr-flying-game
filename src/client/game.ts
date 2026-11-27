import { BackSide, createSystem, Euler, Group, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3, type World } from '@iwsdk/core';
import { aircraftDefinitions, layouts, type AircraftDefinition, type Layout, type Station } from '../shared/aircraft.ts';
import { clamp, KNOTS_PER_MPS, rotateVector } from '../shared/flight-math.ts';
import { PROTOCOL_VERSION, ROOM_CODE } from '../shared/protocol.ts';
import { emptyEarnings, unlocks, type Profile, type Sortie, type Unlock } from '../shared/progression.ts';
import type { AircraftSnapshot, GameListing, HeadsetReport, SeatSnapshot, ServerMessage, Snapshot } from '../shared/protocol.ts';
import { FlightConnection } from './connection.ts';
import { CockpitInput, cockpitSwitches, type CockpitAction } from './input.ts';
import { CockpitView } from './cockpit.ts';
import { FrameTiming } from './frame-timing.ts';
import { createAircraftViews } from './visuals.ts';
import { createStrikeView, type StrikeView } from './strike-view.ts';
import { crewArsenal, defenseCue, strikeProgress } from './strike-panel.ts';
import type { DefenseIntensity } from '../shared/defense.ts';
import { supportsActivity, type Activity } from '../shared/strike.ts';
import { ImmersiveMenu, type MenuRow } from './immersive-menu.ts';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const formatted = (number: number) => number.toFixed(2);
const SEND_MS = 1000 / 30;
const DEFAULT_VR_SCALE = 0.82;
const SEAT_FADE_IN_MS = 90;
const SEAT_FADE_OUT_MS = 180;
const vertical = new Vector3(0, 1, 0);
const orbit = new Vector3(305, 225, 570);

const activityNames: Record<Exclude<Activity, 'flight'>, string> = {
  strike: 'Strike mission', range: 'Free play range', crew: 'Crew training', escort: 'Convoy escort',
  defense: 'Bombing sortie', endless: 'Endless defense', 'rotor-strike': 'Helicopter strike',
};
const sortieNames: Record<Sortie, string> = { starter: 'Training strike', 'second-shift': 'Second Shift', tandem: 'Tandem crew sortie' };
const activityTitle = (layout: Layout, activity: Activity, sortie?: Sortie) =>
  sortie ? sortieNames[sortie] : activity === 'flight' ? layouts[layout].label : activityNames[activity];
const gameName = (code: string) => `Game ${code.slice(-4)}`;
const gameLabel = (game: GameListing) =>
  `${activityTitle(game.layout, game.activity, game.sortie)} · ${gameName(game.code)} · ${game.players}/2`;

export async function startGame(world: World, surface: HTMLElement) {
  const [views, shell, range, helicopterCabin, gunnerStations, nose, yoke] = await Promise.all([
    createAircraftViews(world), world.assets.instantiate<Group>('cockpitShell'), createStrikeView(world),
    world.assets.instantiate<Group>('helicopterCabin'), world.assets.instantiate<Group>('gunnerStations'),
    world.assets.instantiate<Group>('poweredNoseInterior'), world.assets.instantiate<Group>('poweredYoke'),
  ]);
  const cockpit = new CockpitView(world, shell, helicopterCabin, gunnerStations, nose, yoke);
  const game = new FlightGame(world, surface, views, cockpit, range);
  world.registerSystem(class FlightSystem extends createSystem({}) {
    update(dt: number) { game.update(Math.min(dt, 0.1)); }
  });
  return game;
}

class FlightGame {
  private readonly input: CockpitInput;
  private readonly menu: ImmersiveMenu;
  private menuPage = 'home';
  private menuDirty = true;
  private desktopJoining = false;
  private watchingGames = false;
  private games?: GameListing[];
  private typedCode = '';
  private readonly connection: FlightConnection;
  private readonly rigYaw = new Quaternion();
  private readonly seatQuaternion = new Quaternion();
  private readonly inverseAircraft = new Quaternion();
  private readonly yaw = new Quaternion();
  private readonly recenterOffset = new Vector3();
  private readonly mountOffset = new Vector3();
  private readonly temp = new Vector3();
  private readonly direction = new Vector3();
  private readonly position = new Vector3();
  private readonly desktopRotation = new Euler(0, 0, 0, 'YXZ');
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly seatFade = new Mesh(new SphereGeometry(0.24, 12, 8), new MeshBasicMaterial({
    color: 0x000000, side: BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  private snapshot?: Snapshot;
  private profile?: Profile;
  private earnings?: Extract<ServerMessage, { type: 'earnings' }>;
  private seat?: SeatSnapshot;
  private alternateSeat?: SeatSnapshot;
  private pendingSeat?: { from: string; to: string; at: number; sent: boolean };
  private seatFadeOutAt = -Infinity;
  private station?: Station;
  private flight?: AircraftSnapshot;
  private definition?: AircraftDefinition;
  private playerId?: string;
  private code?: string;
  private sequence = 0;
  private refreshAt = 0;
  private sendAt = 0;
  private seatHeight = 0;
  private recenterPending = false;
  private inputActive = false;
  private requestPending = false;
  private largeHud = false;
  private xrSupported = false;
  private immersive = false;
  private readonly frameTiming = new FrameTiming();
  private headsetLogging = false;
  private headsetRuntime: HeadsetReport['runtime'] = 'webxr';
  private vrScale = DEFAULT_VR_SCALE;
  private reportedRefresh: number | null = null;
  private returningToLobby = false;

  constructor(private world: World, private surface: HTMLElement,
    private views: Awaited<ReturnType<typeof createAircraftViews>>, private cockpit: CockpitView, private range: StrikeView) {
    world.renderer.xr.setFramebufferScaleFactor(DEFAULT_VR_SCALE);
    this.seatFade.name = 'Seat handoff fade';
    this.seatFade.renderOrder = 1000;
    this.seatFade.visible = false;
    world.createTransformEntity(this.seatFade);
    world.player.head.add(this.seatFade);
    this.input = new CockpitInput(surface, () => this.station?.role, () => this.enabled() && !this.immersive,
      (action) => this.action(action));
    this.menu = new ImmersiveMenu(world);
    this.connection = new FlightConnection((message) => this.receive(message), (online) => this.networkChanged(online));
    this.routeFromLink();
    this.bindUI();
    for (const hand of ['left', 'right'] as const) {
      world.input.xr.visualAdapters.controller[hand].toggleVisual(false);
      world.input.xr.visualAdapters.hand[hand].toggleVisual(false);
    }
    world.renderer.xr.addEventListener('sessionstart', () => {
      this.immersive = true;
      if (!this.code && this.desktopJoining) this.menuPage = 'games';
      this.syncGameWatch();
      this.menuDirty = true;
      this.menu.disarm();
      this.recenterPending = true;
      get('enter-vr').textContent = 'Exit VR';
      this.suspend();
      const session = world.renderer.xr.getSession();
      this.frameTiming.reset(session?.frameRate ?? 72);
      this.reportedRefresh = session?.frameRate ?? null;
      this.headsetRuntime = import.meta.env.DEV && 'IWER_DEVICE' in window && !Reflect.get(window, 'IWER_NATIVE_OVERRIDE')
        ? 'emulated' : /OculusBrowser/i.test(navigator.userAgent) ? 'quest' : 'webxr';
      if (session) {
        const requested = Number(get<HTMLSelectElement>('vr-refresh').value);
        if (requested && session.supportedFrameRates?.includes(requested) && session.updateTargetFrameRate) {
          void session.updateTargetFrameRate(requested).catch(() => {});
        }
        const onVisibilityChange = () => {
          this.frameTiming.pause();
          if (session.visibilityState !== 'visible') this.suspend();
        };
        session.addEventListener('visibilitychange', onVisibilityChange);
        session.addEventListener('end', () => session.removeEventListener('visibilitychange', onVisibilityChange), { once: true });
      }
    });
    world.renderer.xr.addEventListener('sessionend', () => {
      this.immersive = false;
      this.syncGameWatch();
      this.renderGameDirectory();
      this.menu.root.visible = false;
      this.frameTiming.reset(60);
      get('enter-vr').textContent = 'Enter VR';
      this.suspend();
    });
    if (window.isSecureContext && navigator.xr) {
      void navigator.xr.isSessionSupported('immersive-vr').then((supported) => {
        this.xrSupported = supported;
        this.updateVRButton();
      }).catch(() => this.updateVRButton());
    } else {
      this.updateVRButton();
    }
    window.addEventListener('blur', () => { if (!this.immersive) this.suspend(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.suspend(); });
    window.addEventListener('pagehide', () => this.suspend());
    this.frameTiming.reset(60);
    this.connection.connect();
  }

  private enabled() {
    return Boolean(this.seat && !this.returningToLobby && !this.pendingSeat && this.connection.online && (this.immersive ?
      this.world.session?.visibilityState === 'visible' : !document.hidden && document.hasFocus()));
  }

  private suspend() {
    if (this.inputActive) this.connection.send({ type: 'idle', seq: ++this.sequence });
    this.inputActive = false;
    this.input.resetTransient();
    this.range.slewSound(0);
  }

  private notice(message: string) {
    get('status').textContent = message;
    this.menuDirty = true;
  }

  private routeFromLink() {
    const code = new URL(location.href).searchParams.get('room')?.toUpperCase() ?? '';
    if (ROOM_CODE.test(code)) get<HTMLInputElement>('room-code').value = code;
  }

  private invite(code?: string) {
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    return url;
  }

  private networkChanged(online: boolean) {
    if (online) {
      const saved = localStorage.getItem('flight-profile');
      if (saved) this.connection.send({ type: 'profile-open', code: saved });
      const code = get<HTMLInputElement>('room-code').value.toUpperCase();
      this.notice('');
      if (ROOM_CODE.test(code)) this.join(code);
    } else {
      this.profile = undefined;
      this.watchingGames = false;
      this.games = undefined;
      const formerCode = this.code;
      const browsing = this.menuPage === 'games';
      this.clearRoom();
      if (!formerCode && browsing) this.menuPage = 'games';
      if (formerCode) get<HTMLInputElement>('room-code').value = formerCode;
      this.notice('Disconnected. Reconnecting to the server…');
    }
    this.renderLobby();
  }

  private join(code: string, listed = false) {
    if (!this.connection.online || this.code || this.requestPending) return;
    this.requestPending = true;
    this.notice('');
    this.connection.send({ type: listed ? 'join-game' : 'join', code });
    this.renderLobby();
  }

  private syncGameWatch() {
    const watching = !this.code && this.connection.online &&
      (this.immersive ? this.menuPage === 'games' : this.desktopJoining);
    if (this.watchingGames === watching) return;
    this.watchingGames = watching;
    this.games = undefined;
    this.connection.send({ type: 'watch-games', watching });
  }

  private get listingOption() {
    return get<HTMLInputElement>('list-game').checked ? { listed: true as const } : {};
  }

  private setDesktopJoining(joining: boolean) {
    this.desktopJoining = joining;
    this.notice('');
    this.renderLobby();
  }

  private bindUI() {
    const showCreate = get<HTMLButtonElement>('show-create');
    const showJoin = get<HTMLButtonElement>('show-join');
    showCreate.onclick = () => this.setDesktopJoining(false);
    showJoin.onclick = () => this.setDesktopJoining(true);
    showCreate.disabled = false;
    showJoin.disabled = false;
    get('create-profile').onclick = () => this.connection.send({ type: 'profile-open' });
    get<HTMLFormElement>('restore-profile').onsubmit = (event) => {
      event.preventDefault();
      const field = get<HTMLInputElement>('restore-code');
      this.connection.send({ type: 'profile-open', code: field.value.toLowerCase() });
      field.value = '';
    };
    for (const button of get('arcade-sorties').querySelectorAll('button')) {
      button.onclick = () => {
        if (!this.profile || this.code || this.requestPending) return;
        this.requestPending = true;
        this.connection.send({ type: 'create-sortie', sortie: button.dataset.sortie as Sortie, ...this.listingOption });
        this.renderLobby();
      };
    }
    get('end-sortie').onclick = () => {
      const strike = this.snapshot?.strike;
      if (strike) this.connection.send({ type: 'end-sortie', run: strike.run });
    };
    const layout = get<HTMLSelectElement>('layout');
    const activity = get<HTMLSelectElement>('activity');
    const intensity = get<HTMLSelectElement>('intensity');
    const assistedCrew = get<HTMLInputElement>('assisted-crew');
    layout.onchange = () => {
      get('intensity-label').hidden = intensity.hidden = layout.value !== 'bomber';
      get('assisted-crew-row').hidden = layout.value === 'separate';
      for (const option of activity.options) option.disabled = !supportsActivity(layout.value, option.value as Activity);
      if (!supportsActivity(layout.value, activity.value as Activity)) {
        activity.value = layout.value === 'fortress' ? 'escort' : layout.value === 'bomber' ? 'defense' : 'flight';
      }
    };
    layout.onchange(new Event('change'));
    get<HTMLFormElement>('create').onsubmit = (event) => {
      event.preventDefault();
      if (!this.connection.online || this.requestPending) return;
      this.requestPending = true;
      this.connection.send({ type: 'create', layout: layout.value as Layout, activity: activity.value as Activity,
        ...this.listingOption,
        ...(layout.value !== 'separate' && assistedCrew.checked ? { assistedCrew: true } : {}),
        ...((activity.value === 'defense' || activity.value === 'endless') ? { intensity: intensity.value as DefenseIntensity } : {}) });
      this.renderLobby();
    };
    get<HTMLFormElement>('join').onsubmit = (event) => {
      event.preventDefault();
      if (this.connection.online && !this.requestPending) this.join(get<HTMLInputElement>('room-code').value.toUpperCase());
    };
    get<HTMLButtonElement>('copy').onclick = async () => {
      if (!this.code) return;
      const invite = this.invite(this.code).href;
      try {
        await navigator.clipboard.writeText(invite);
        this.notice('Invite link copied.');
      } catch {
        this.notice(invite);
      }
    };
    get<HTMLButtonElement>('leave').onclick = () => this.connection.send({ type: 'leave' });
    get<HTMLButtonElement>('lobby-button').onclick = () => this.returnToLobby();
    get<HTMLButtonElement>('switch-seat').onclick = () => this.switchSeat();
    const toggleVR = () => {
      if (this.immersive) this.world.exitXR();
      else if (this.xrSupported && !this.returningToLobby) {
        this.vrScale = Number(get<HTMLSelectElement>('vr-resolution').value);
        this.world.renderer.xr.setFramebufferScaleFactor(this.vrScale);
        this.world.launchXR();
      }
    };
    get('enter-vr').onclick = get('enter-vr-lobby').onclick = toggleVR;
    for (const action of cockpitSwitches) get(action).onclick = () => this.action(action);
    get<HTMLInputElement>('mirror').onchange = (event) => {
      this.suspend();
      this.input.mirror = (event.target as HTMLInputElement).checked;
    };
    get<HTMLInputElement>('sensitivity').oninput = (event) => {
      this.input.sensitivity = Number((event.target as HTMLInputElement).value);
    };
    get<HTMLInputElement>('seat-height').oninput = (event) => {
      this.seatHeight = Number((event.target as HTMLInputElement).value);
    };
    get<HTMLInputElement>('large-hud').onchange = (event) => {
      this.largeHud = (event.target as HTMLInputElement).checked;
    };
  }

  private updateVRButton() {
    get<HTMLButtonElement>('enter-vr').disabled = !this.xrSupported || !this.seat || this.returningToLobby || Boolean(this.pendingSeat);
    get<HTMLButtonElement>('enter-vr-lobby').disabled = !this.xrSupported || this.immersive;
    get('vr-status').textContent = this.xrSupported ? '' : window.isSecureContext ?
      'Immersive VR is unavailable in this browser.' : 'A trusted HTTPS URL is required for VR on a headset.';
  }

  private action(action: CockpitAction) {
    if (!this.seat) return;
    this.cockpit.flash(action);
    if (action === 'lobby') {
      this.returnToLobby();
    } else if (action === 'switch-seat') {
      this.switchSeat();
    } else if (action === 'zoom') {
      if (!this.input.scopeAvailable) return;
      this.input.cycleScopeZoom();
      get('zoom').textContent = `Scope ${this.input.scopeZoom}×`;
    } else if (action === 'reach') {
      if (!this.input.poweredNose) return;
      this.suspend();
      const reach = this.input.noseReach = this.input.noseReach === 0 ? 0.065 : this.input.noseReach > 0 ? -0.065 : 0;
      get('reach').textContent = `Yoke reach · ${reach > 0 ? 'Near' : reach < 0 ? 'Far' : 'Standard'}`;
    } else if (action === 'recenter') {
      this.suspend();
      this.input.recenter();
      this.recenterPending = this.immersive;
    } else if (action === 'view') {
      if (!this.immersive) {
        this.input.chase = !this.input.chase;
        this.input.recenter();
      }
    } else if (action === 'mark' || action === 'cycle' || action === 'launch' || action === 'hold') {
      const allowed = action === 'hold' ? this.input.crewPilot || this.input.rotaryPilot : this.input.gunner;
      if (!this.enabled() || !this.flight || !allowed) return;
      const generation = this.flight.generation;
      if (action === 'mark' || action === 'launch') {
        if (!this.immersive) this.updateDesktopAim();
        this.connection.send({ type: 'aim', seq: ++this.sequence, generation, command: this.input.aim, fire: this.input.gun });
      }
      this.connection.send({ type: 'crew', seq: ++this.sequence, generation, action });
    } else if (action === 'drop') {
      if (this.enabled() && this.input.switchVisible('drop') && this.flight?.weapons) {
        this.connection.send({ type: 'drop', seq: ++this.sequence, generation: this.flight.generation });
      }
    } else if (action === 'restart') {
      const strike = this.snapshot?.strike;
      if (strike && this.input.host) {
        this.suspend();
        this.connection.send({ type: 'restart', seq: ++this.sequence, run: strike.run });
      }
    } else if (this.station?.input === 'flight') {
      if (action === 'reset') this.suspend();
      this.connection.send({ type: action });
    }
  }

  private returnToLobby() {
    if (!this.seat || this.returningToLobby || this.pendingSeat) return;
    this.returningToLobby = true;
    this.suspend();
    this.updateVRButton();
    this.connection.send({ type: 'release' });
  }

  private switchSeat() {
    const from = this.seat;
    const to = this.alternateSeat;
    if (!from || !to || to.occupant || !this.enabled()) return;
    this.pendingSeat = { from: from.id, to: to.id, at: performance.now(), sent: false };
    this.suspend();
    this.frameTiming.pause();
    this.renderSeatSwitch();
    this.updateVRButton();
  }

  private finishSeatSwitch(now: number) {
    if (!this.pendingSeat) return;
    this.pendingSeat = undefined;
    this.seatFadeOutAt = now;
    this.renderSeatSwitch();
    this.updateVRButton();
  }

  private updateSeatFade(now: number) {
    const pending = this.pendingSeat;
    if (pending && now - pending.at >= 3000) {
      this.finishSeatSwitch(now);
      this.notice('Seat change timed out. Try again.');
    }
    const current = this.pendingSeat;
    const opacity = current ? clamp((now - current.at) / SEAT_FADE_IN_MS, 0, 1)
      : clamp(1 - (now - this.seatFadeOutAt) / SEAT_FADE_OUT_MS, 0, 1);
    this.seatFade.visible = this.immersive && opacity > 0;
    this.seatFade.material.opacity = opacity;
    if (current && !current.sent && (!this.immersive || opacity === 1)) {
      current.sent = true;
      this.connection.send({ type: 'switch-seat', from: current.from, seat: current.to, seq: ++this.sequence });
    }
  }

  private renderSeatSwitch() {
    const target = this.alternateSeat;
    const button = get<HTMLButtonElement>('switch-seat');
    const label = target?.role === 'pilot' ? 'Take controls' : this.flight?.crew ? 'Switch to gunner' : 'Switch to observer';
    button.hidden = !target;
    button.disabled = Boolean(this.pendingSeat || target?.occupant);
    button.textContent = this.pendingSeat ? 'Switching…' : target?.occupant ? 'Seat occupied' : label;
    this.input.seatSwitchLabel = target ? button.textContent.toUpperCase() : '';
    this.input.seatSwitchAvailable = Boolean(target && !button.disabled);
  }

  private clearRoom() {
    this.suspend();
    this.requestPending = this.returningToLobby = false;
    this.headsetLogging = false;
    this.frameTiming.pause();
    this.code = this.playerId = undefined;
    this.snapshot = this.seat = this.flight = this.station = this.definition = undefined;
    this.earnings = undefined;
    this.input.armedAircraft = this.input.crewPilot = this.input.payloadPilot = this.input.rotaryPilot = this.input.gunner = this.input.host = false;
    this.input.poweredNose = false;
    this.input.scopeAvailable = false;
    this.pendingSeat = this.alternateSeat = undefined;
    this.seatFadeOutAt = -Infinity;
    this.seatFade.visible = false;
    this.renderSeatSwitch();
    this.range.receive(undefined, 0, 0);
    this.buttons.clear();
    get('seats').replaceChildren();
    this.cockpit.root.visible = false;
    for (const view of this.views.values()) view.clear();
    this.menuPage = 'home';
    this.recenterPending = this.immersive;
    this.menu.disarm();
  }

  private receive(message: ServerMessage) {
    if (message.type === 'games') {
      if (!this.watchingGames) return;
      this.games = message.games;
      this.menuDirty = true;
      this.renderGameDirectory();
    } else if (message.type === 'profile') {
      this.profile = message.profile;
      if (message.code) {
        localStorage.setItem('flight-profile', message.code);
        get<HTMLInputElement>('recovery-code').value = message.code;
      }
      get('progress-message').hidden = true;
      this.renderLobby();
    } else if (message.type === 'progress-error') {
      this.requestPending = false;
      get('progress-message').textContent = message.message;
      get('progress-message').hidden = false;
      if (this.seat) this.notice(message.message);
      this.renderLobby();
    } else if (message.type === 'earnings') {
      this.earnings = message;
      this.renderProgression();
    } else if (message.type === 'welcome') {
      if (message.v !== PROTOCOL_VERSION) {
        this.notice('Protocol version mismatch. Reload or restart the server.');
        return;
      }
      this.requestPending = false;
      this.headsetLogging = message.headsetLogging === true;
      this.playerId = message.playerId;
      this.code = message.code;
      this.menuPage = 'home';
      get<HTMLInputElement>('room-code').value = message.code;
      history.replaceState(null, '', this.invite(message.code));
      this.notice('');
      this.renderLobby();
    } else if (message.type === 'left') {
      this.clearRoom();
      history.replaceState(null, '', this.invite());
      get<HTMLInputElement>('room-code').value = '';
      this.notice('');
      this.renderLobby();
    } else if (message.type === 'error') {
      this.requestPending = false;
      this.finishSeatSwitch(performance.now());
      this.notice(message.message);
      this.renderLobby();
    } else if (message.type === 'snapshot' && message.code === this.code) {
      this.receiveSnapshot(message);
    }
  }

  private receiveSnapshot(snapshot: Snapshot) {
    const previous = this.snapshot;
    if (previous && snapshot.tick < previous.tick) return;
    this.snapshot = snapshot;
    const now = performance.now();
    const gap = snapshot.tick - (previous?.tick ?? snapshot.tick);
    const oldSeat = this.seat;
    const oldFlight = this.flight;
    this.seat = snapshot.seats.find((seat) => seat.occupant === this.playerId);
    const seat = this.seat;
    this.alternateSeat = snapshot.assistedCrew && seat
      ? snapshot.seats.find((other) => other.aircraftId === seat.aircraftId && other.id !== seat.id)
      : undefined;
    this.flight = this.seat ? snapshot.aircraft.find((craft) => craft.id === this.seat!.aircraftId) : undefined;
    this.input.armedAircraft = Boolean(this.flight?.weapons && this.seat?.role === 'pilot' && snapshot.strike?.activity !== 'endless');
    this.input.payloadLocked = Boolean(snapshot.sortie && !this.profile?.owned.includes('payload'));
    this.input.rotaryPilot = this.flight?.archetype === 'helicopter' && this.seat?.role === 'pilot';
    this.input.payloadPilot = Boolean(this.input.armedAircraft && snapshot.strike?.defense);
    this.input.crewPilot = Boolean(this.flight?.crew && this.seat?.role === 'pilot');
    this.input.gunner = Boolean(this.flight?.crew && this.seat?.role === 'observer');
    this.input.scopeAvailable = this.input.gunner && this.flight?.archetype === 'fortress';
    this.input.host = Boolean(snapshot.strike && snapshot.strike.owner === this.playerId);
    this.range.receive(snapshot.strike, snapshot.tick, now, this.flight, this.input.gunner, snapshot.aircraft[0]?.crew?.designation);
    for (const flight of snapshot.aircraft) {
      const view = this.views.get(flight.id)!;
      if (gap || !previous || flight.generation !== previous.aircraft.find((craft) => craft.id === flight.id)?.generation) {
        view.receive(flight, snapshot.tick, now);
      }
      view.root.visible = true;
      view.showSight(!flight.crew);
    }
    if (oldSeat?.id !== this.seat?.id) {
      this.finishSeatSwitch(now);
      this.frameTiming.pause();
      this.returningToLobby = false;
      this.suspend();
      this.input.recenter();
      this.input.chase = false;
      this.input.scopeZoom = 1;
      get('zoom').textContent = 'Scope 1×';
      this.definition = this.flight ? aircraftDefinitions[this.flight.archetype] : undefined;
      this.station = this.definition?.stations.find((station) => station.role === this.seat?.role);
      if (this.immersive) {
        this.recenterPending = true;
        this.menuPage = 'home';
        this.menu.disarm();
        this.seatFadeOutAt = now;
      }
      this.notice('');
      this.updateVRButton();
      if (!this.seat) {
        this.cockpit.root.visible = false;
        for (const view of this.views.values()) view.showExterior(true);
        this.renderCursor(false);
      }
    }
    if (this.flight && (oldSeat?.id !== this.seat?.id || oldFlight?.generation !== this.flight.generation)) {
      this.suspend();
      this.input.flight.throttle = this.flight.throttle;
      const mount = this.definition?.aimMount;
      this.input.aim.yaw = mount ? this.flight.aim.yaw / mount.yawLimit : 0;
      this.input.aim.pitch = mount ? this.flight.aim.pitch / mount.pitchLimit : 0;
    }
    this.input.poweredNose = this.seat?.role === 'observer' && this.definition?.gunnerStation === 'powered-nose';
    if (!previous || previous.players !== snapshot.players || previous.strike?.run !== snapshot.strike?.run ||
      previous.sortie?.ended !== snapshot.sortie?.ended ||
      snapshot.seats.some((seat, index) => previous.seats[index].occupant !== seat.occupant)) this.renderLobby();
  }

  private renderProgression() {
    this.menuDirty = true;
    const { snapshot, profile } = this;
    const online = this.connection.online;
    get('arcade').hidden = this.code ? Boolean(snapshot && !snapshot.sortie) : this.desktopJoining;
    get('create-profile').hidden = Boolean(profile);
    get<HTMLButtonElement>('create-profile').disabled = !online;
    get<HTMLFormElement>('restore-profile').querySelector('button')!.disabled = !online;
    get('profile-details').hidden = Boolean(this.code && profile);
    get('recovery-label').hidden = !profile;
    get('arcade-wallet').textContent = profile ? `Balance · ${profile.balance} credits` :
      'Start with a trainer and a fixed gun. Earn credits to choose your next unlock.';
    get('arcade-sorties').hidden = !profile || Boolean(this.code);
    for (const button of get('arcade-sorties').querySelectorAll('button')) {
      const sortie = button.dataset.sortie as Sortie;
      button.hidden = sortie !== 'starter' && !profile?.owned.includes(sortie);
      button.disabled = !online || this.requestPending;
    }
    get('hangar').hidden = !profile || Boolean(this.seat);
    const store = get('unlocks');
    if (!store.childElementCount) for (const [id, unlock] of Object.entries(unlocks)) {
      const button = document.createElement('button');
      button.dataset.unlock = id;
      button.onclick = () => this.connection.send({ type: 'purchase', unlock: id as Unlock });
      button.textContent = `${unlock.branch} · ${unlock.name} · ${unlock.cost}`;
      store.append(button);
    }
    for (const button of store.querySelectorAll('button')) {
      const id = button.dataset.unlock as Unlock;
      const owned = profile?.owned.includes(id);
      button.disabled = !online || !profile || Boolean(owned) || profile.balance < unlocks[id].cost;
      button.textContent = `${unlocks[id].branch} · ${unlocks[id].name} · ${owned ? 'Owned' : unlocks[id].cost}`;
    }
    get('arcade-flight').hidden = !snapshot?.sortie;
    get('lobby-earnings').hidden = !snapshot?.sortie;
    if (!snapshot?.sortie || !snapshot.strike) return;
    const saved = this.earnings;
    const earned = saved?.room === snapshot.code && saved.run === snapshot.strike.run ? saved.earnings : emptyEarnings();
    const outcome = snapshot.strike.complete ? 'Mission complete' : snapshot.sortie.ended ? 'Sortie ended' : 'Saved rewards';
    const summary = `${outcome} · Targets +${earned.targets} · Objectives +${earned.objectives} · Completion +${earned.completion}`;
    get('flight-earnings').textContent = get('lobby-earnings').textContent = summary;
    get('end-sortie').hidden = snapshot.strike.owner !== this.playerId || snapshot.sortie.ended;
  }

  private gameDirectoryStatus() {
    if (!this.connection.online) return 'Connecting to server…';
    if (this.requestPending) return 'Joining game…';
    if (!this.games) return 'Looking for games…';
    if (!this.games.length) return 'No listed games yet. Ask the host to create one.';
    if (this.games.every((game) => game.players >= 2)) return 'All listed games are full.';
    return 'Choose a listed game.';
  }

  private renderGameDirectory() {
    const directory = get('game-directory');
    directory.hidden = Boolean(this.code) || !this.desktopJoining;
    if (directory.hidden) return;
    get('games-status').textContent = this.gameDirectoryStatus();
    const entries = get('games');
    const focused = (document.activeElement as HTMLElement | null)?.dataset.game;
    const buttons = (this.games ?? []).map((game) => {
      const button = document.createElement('button');
      button.dataset.game = game.code;
      button.textContent = gameLabel(game) + (game.players >= 2 ? ' · Full' : '');
      button.disabled = !this.connection.online || this.requestPending || game.players >= 2;
      button.onclick = () => this.join(game.code, true);
      return button;
    });
    entries.replaceChildren(...buttons);
    if (focused) buttons.find((button) => button.dataset.game === focused && !button.disabled)?.focus();
  }

  private renderLobby() {
    this.syncGameWatch();
    this.renderProgression();
    this.renderSeatSwitch();
    const joined = Boolean(this.code);
    get('lobby').hidden = Boolean(this.seat);
    get('flight-panel').hidden = !this.seat;
    get('room-entry').hidden = joined;
    get('game-actions').hidden = joined;
    get('game-visibility').hidden = joined || this.desktopJoining;
    get('sandbox').hidden = this.desktopJoining;
    get('show-create').setAttribute('aria-pressed', String(!this.desktopJoining));
    get('show-join').setAttribute('aria-pressed', String(this.desktopJoining));
    get('room').hidden = !joined;
    for (const button of get('room-entry').querySelectorAll('button')) {
      button.disabled = !this.connection.online || this.requestPending;
    }
    this.renderGameDirectory();
    if (!this.snapshot) return;
    const { layout, players, seats, aircraft, strike } = this.snapshot;
    const name = this.snapshot.listed ? gameName(this.snapshot.code) : this.snapshot.code;
    get('room-title').textContent = `${activityTitle(layout, strike?.activity ?? 'flight', this.snapshot.sortie?.id)} · ${name} · ${players}/2 players`;
    for (const seat of seats) {
      let button = this.buttons.get(seat.id);
      if (!button) {
        button = document.createElement('button');
        this.buttons.set(seat.id, button);
        get('seats').append(button);
        button.onclick = () => this.connection.send({ type: 'claim', seat: seat.id });
      }
      const state = aircraft.find((entry) => entry.id === seat.aircraftId)!;
      const station = aircraftDefinitions[state.archetype].stations.find((entry) => entry.role === seat.role)!;
      const color = layout === 'separate' ? (state.id === 'blue' ? 'Blue · ' : 'Orange · ') : '';
      button.textContent = color + (state.crew && station.role === 'observer' ? 'Gunner' : station.label) + (seat.occupant ? ' · Occupied' : '');
      button.disabled = Boolean(seat.occupant || this.snapshot.sortie && !this.profile);
    }
    if (this.station && this.definition) {
      get('station').textContent = `${this.definition.name} · ${this.input.gunner ? 'Gunner' : this.station.label}`;
      const pilot = this.station.input === 'flight';
      get('reset').hidden = get('assist').hidden = !pilot;
      get('strike-panel').hidden = !this.input.armedAircraft && (!this.input.crewPilot || this.input.payloadPilot) && !this.input.gunner;
      for (const action of ['drop', 'mark', 'cycle', 'hold', 'zoom', 'reach'] as const) get(action).hidden = !this.input.switchVisible(action);
      get('drop').textContent = this.input.payloadPilot ? 'Drop payload' : 'Drop bomb';
      get('hold').textContent = this.input.rotaryPilot ? 'Hover / altitude hold' : this.flight?.route ? 'Route Assist' : 'Heading Hold';
      get('control-guide').textContent = pilot
        ? (this.input.rotaryPilot ?
          'W/S and A/D translate · Q/E yaw · Shift/Ctrl collective · H cycles Hover Hold, Altitude Hold, and off · R reset.' +
            (this.input.armedAircraft ? ' Space fires the fixed guns. In VR, squeeze trigger while grabbing the cyclic.' : '') :
          'W/S pitch · A/D roll · Q/E yaw · Shift/Ctrl power · drag to fly · right-drag to look · C chase · R reset · F Assist/Direct · V recenter.' +
          (strike?.activity === 'endless' ? ' Keep the aircraft inside the island flight area. Use R to retry.' : this.input.payloadPilot ? ' Follow the gates. B drops the payload when the display is ready. R retries the sortie.' :
            this.flight?.route ? ' H toggles Route Assist. Give the gunner a clear view to port and steer to take over. M restarts (host).' :
            this.input.crewPilot ? ' Space fires · H toggles Heading Hold · M restarts (host). In VR, hold the stick and squeeze trigger.' :
            strike ? ' Space fires guns · M restarts (host). In VR, hold the stick and squeeze trigger.' +
              (this.input.payloadLocked ? '' : ' B or BOMB drops a bomb.') : ''))
        : this.input.gunner ? 'Mouse aims · T marks · G cycles weapons · Space fires. ' +
          (this.input.poweredNose ? 'In VR, grip either or both yoke handles, move them to slew, and press trigger. You can also use the thumbstick.' :
            'In VR, grab the amber grip to aim and fire. Use MARK and WEAPON on the panel.') +
          (this.input.scopeAvailable ? ' Z or ZOOM switches the port scope between 1×, 2×, and 4×.' : '')
          : 'Move mouse to aim · right-drag to look · C chase · V recenter. In VR, squeeze the amber grip or hold trigger to point.';
    }
  }

  private drawImmersiveMenu() {
    this.menuDirty = false;
    const rows: MenuRow[] = [];
    const page = (name: string) => {
      this.menuPage = name;
      this.menuDirty = true;
      this.syncGameWatch();
    };
    const button = (element: HTMLButtonElement, label = element.textContent?.trim() ?? '') => {
      rows.push({ label, run: element.disabled ? undefined : () => element.click() });
    };
    const action = (label: string, run: () => void) => rows.push({ label, run });
    const back = () => action('Back', () => page('home'));
    const cycle = (id: string, label: string) => {
      const select = get<HTMLSelectElement>(id);
      action(`${label} · ${select.selectedOptions[0].textContent}`, () => {
        do { select.selectedIndex = (select.selectedIndex + 1) % select.options.length; }
        while (select.selectedOptions[0].disabled);
        select.dispatchEvent(new Event('change'));
        this.menuDirty = true;
      });
    };
    const status = get('status').textContent || (get('progress-message').hidden ? '' : get('progress-message').textContent) || '';
    const visibility = () => {
      const listing = get<HTMLInputElement>('list-game');
      action(`Visibility · ${listing.checked ? 'Listed' : 'Invite only'}`, () => { listing.click(); this.menuDirty = true; });
    };
    let title = 'Flight Sandbox';
    let detail = status;
    const connected = this.connection.online && !this.requestPending;
    if (this.menuPage === 'join' || this.menuPage === 'restore') {
      const restore = this.menuPage === 'restore';
      title = restore ? 'Restore flight profile' : 'Join a private room';
      const length = restore ? 64 : 10;
      detail = status || `${this.typedCode.slice(-10) || 'Enter the code'}    ${this.typedCode.length}/${length}`;
      action('Back', () => page(restore ? 'create' : 'games'));
      if (this.typedCode.length === length && connected) action(restore ? 'Restore profile' : 'Join room', () => {
        if (restore) this.connection.send({ type: 'profile-open', code: this.typedCode.toLowerCase() });
        else this.join(this.typedCode);
        if (restore) page('create');
      });
      if (this.typedCode) action('Delete last character', () => {
        this.typedCode = this.typedCode.slice(0, -1);
        this.notice('');
      });
      if (this.typedCode.length < length) for (const character of '0123456789ABCDEF') {
        action(character, () => { this.typedCode += character; this.notice(''); });
      }
    } else if (this.menuPage === 'games') {
      title = 'Join game';
      detail = status || this.gameDirectoryStatus();
      back();
      for (const game of this.games ?? []) {
        const full = game.players >= 2;
        rows.push({ id: game.code, label: gameLabel(game) + (full ? ' · Full' : ''),
          run: connected && !full ? () => this.join(game.code, true) : undefined });
      }
      action('Use an invite code', () => { this.typedCode = ''; this.notice(''); page('join'); });
    } else if (this.menuPage === 'create') {
      title = 'Create game';
      detail = status || get('arcade-wallet').textContent || '';
      back();
      visibility();
      if (!this.profile) {
        button(get('create-profile'));
        action('Restore flight profile', () => { this.typedCode = ''; page('restore'); });
      } else {
        for (const entry of get('arcade-sorties').querySelectorAll('button')) if (!entry.hidden) button(entry);
        action(`Spend credits · ${this.profile.balance} available`, () => page('hangar'));
      }
      action('Sandbox practice', () => page('sandbox'));
    } else if (this.menuPage === 'hangar') {
      title = 'Spend credits';
      detail = status || get('arcade-wallet').textContent || '';
      action('Back', () => page(this.code ? 'home' : 'create'));
      for (const entry of get('unlocks').querySelectorAll('button')) button(entry);
    } else if (this.menuPage === 'sandbox') {
      title = 'Sandbox practice';
      action('Back', () => page('create'));
      cycle('layout', 'Aircraft');
      cycle('activity', 'Activity');
      if (!get('intensity').hidden) cycle('intensity', 'Drone intensity');
      if (!get('assisted-crew-row').hidden) {
        const assist = get<HTMLInputElement>('assisted-crew');
        action(`Assisted Crew · ${assist.checked ? 'On' : 'Off'}`, () => { assist.click(); this.menuDirty = true; });
      }
      visibility();
      if (connected) action('Start sandbox', () => get<HTMLFormElement>('create').requestSubmit());
    } else if (this.menuPage === 'comfort') {
      title = 'Controls and comfort';
      back();
      rows.push({ label: 'Pilot · Grip the stick and squeeze trigger to fire' });
      rows.push({ label: 'Gunner · Aim with the amber grip and squeeze trigger' });
      rows.push({ label: 'Lobby · Reach for the lap tablet and squeeze trigger' });
      action('Recenter view', () => { this.recenterPending = true; });
      for (const [id, name] of [['mirror', 'Stick on left'], ['large-hud', 'Larger readouts']] as const) {
        const control = get<HTMLInputElement>(id);
        action(`${name} · ${control.checked ? 'On' : 'Off'}`, () => { control.click(); this.menuDirty = true; });
      }
      cycle('vr-resolution', 'Resolution on next entry');
      cycle('vr-refresh', 'Refresh on next entry');
      for (const [id, label, step] of [['sensitivity', 'Control sensitivity', 0.15], ['seat-height', 'Seat height', 0.05]] as const) {
        const slider = get<HTMLInputElement>(id);
        action(`${label} · ${Number(slider.value).toFixed(2)}`, () => {
          const next = Math.round((Number(slider.value) + step) * 100) / 100;
          slider.value = next > Number(slider.max) ? slider.min : String(next);
          slider.dispatchEvent(new Event('input'));
          this.menuDirty = true;
        });
      }
    } else if (this.code) {
      title = 'Room lobby';
      detail = status || get('room-title').textContent || this.code;
      for (const entry of get('seats').querySelectorAll('button')) button(entry);
      if (this.snapshot?.sortie) {
        if (!this.profile) button(get('create-profile'));
        else action(`Spend credits · ${this.profile.balance} available`, () => page('hangar'));
        if (this.earnings) rows.push({ label: get('lobby-earnings').textContent || '' });
      }
      if (this.snapshot?.strike?.owner === this.playerId) {
        action('Retry sortie', () => {
          this.connection.send({ type: 'restart', seq: ++this.sequence, run: this.snapshot!.strike!.run });
        });
        if (this.snapshot?.sortie && !this.snapshot.sortie.ended) action('End sortie for crew', () => get('end-sortie').click());
      }
      action(this.snapshot?.listed ? 'Copy invite link' : `Copy invite · ${this.code}`, () => get('copy').click());
      action('Leave room', () => get('leave').click());
    } else if (connected) {
      action('Create game', () => { this.notice(''); page('create'); });
      action('Join game', () => { this.notice(''); page('games'); });
    }
    if (this.menuPage === 'home') {
      action('Controls and comfort', () => page('comfort'));
      action('Exit VR', () => this.world.exitXR());
    }
    this.menu.set(title, detail, rows);
  }

  update(dt: number) {
    const now = performance.now();
    this.connection.service(now);
    this.updateSeatFade(now);
    const refresh = this.immersive ? this.world.session?.frameRate ?? null : null;
    if (this.immersive && refresh !== this.reportedRefresh) {
      this.reportedRefresh = refresh;
      this.frameTiming.reset(refresh ?? 72);
    }
    if (this.immersive ? this.world.session?.visibilityState === 'visible' : !document.hidden) {
      const report = this.frameTiming.sample(now, this.immersive && this.headsetLogging && this.enabled());
      if (report) this.connection.send({ type: 'headset-timing', report: {
        ...report, runtime: this.headsetRuntime, refreshHz: refresh, renderScale: this.vrScale,
        rttMs: this.connection.rtt,
      } });
    } else this.frameTiming.pause();
    for (const view of this.views.values()) if (view.root.visible) view.render(now);
    this.range.render(now);

    const { flight, station, definition } = this;
    this.menu.root.visible = this.immersive && !flight;
    if (!flight || !station || !definition) {
      this.inputActive = false;
      if (this.immersive) {
        this.position.set(0, 1.55, 240.15);
        this.seatQuaternion.identity();
        this.updateXR(dt, false);
        if (this.menuDirty) this.drawImmersiveMenu();
        this.menu.update(this.world, this.world.session?.visibilityState === 'visible');
      } else {
        this.world.player.position.copy(orbit);
        this.world.player.quaternion.identity();
        this.world.camera.position.set(0, 0, 0);
        this.world.camera.lookAt(0, 16, -130);
      }
      return;
    }

    const pilot = station.input === 'flight';
    const craft = this.views.get(flight.id)!;
    this.position.set(...station.eye).applyQuaternion(craft.root.quaternion).add(craft.root.position);
    this.yaw.setFromAxisAngle(vertical, station.heading);
    this.seatQuaternion.copy(craft.root.quaternion).multiply(this.yaw);
    this.cockpit.root.position.copy(this.position);
    this.cockpit.root.quaternion.copy(this.seatQuaternion);
    this.cockpit.root.visible = this.immersive || !this.input.chase;
    for (const view of this.views.values()) view.showExterior(view !== craft || !this.cockpit.root.visible, view === craft && this.input.gunner);

    const active = this.enabled();
    if (!active && this.inputActive) this.suspend();
    this.inputActive = active;
    if (this.immersive) this.updateXR(dt, active);
    else this.updateDesktop(dt, active, station);

    if (!pilot && definition.aimMount) {
      craft.aim(this.input.aim.yaw * definition.aimMount.yawLimit, this.input.aim.pitch * definition.aimMount.pitchLimit);
    }
    if (active && !this.returningToLobby && !this.pendingSeat && now >= this.sendAt) {
      this.sendAt = now + SEND_MS;
      const header = { seq: ++this.sequence, generation: flight.generation };
      this.connection.send(pilot ? {
        ...header, type: 'flight', command: this.input.flight,
        ...(flight.weapons ? { weapons: { gun: this.input.gun, assist: false } } : {}),
      } : { ...header, type: 'aim', command: this.input.aim, ...(this.input.gunner ? { fire: this.input.gun } : {}) });
    }

    if (this.input.poweredNose && definition.aimMount) {
      const mount = definition.aimMount;
      this.mountOffset.set(...mount.position).sub(this.temp.set(...station.eye));
      this.cockpit.pointNose(this.mountOffset, this.input.aim.yaw * mount.yawLimit, this.input.aim.pitch * mount.pitchLimit);
      const yawing = this.input.aim.yaw * this.input.yoke.yaw > 0 && Math.abs(this.input.aim.yaw) === 1 ? 0 : this.input.yoke.yaw;
      const pitching = this.input.aim.pitch * this.input.yoke.pitch > 0 && Math.abs(this.input.aim.pitch) === 1 ? 0 : this.input.yoke.pitch;
      this.range.slewSound(active ? Math.max(Math.abs(yawing), Math.abs(pitching)) : 0);
    }
    this.cockpit.render(this.input, flight, craft.root.quaternion, craft.root.position.y,
      pilot, this.immersive, this.largeHud, now, this.frameTiming, this.returningToLobby);
    if (this.input.scopeAvailable && definition.aimMount) {
      this.cockpit.scope.update(now, definition.aimMount, this.input.aim, this.input.scopeZoom,
        craft.root.position, craft.root.quaternion, this.snapshot?.strike, flight.crew?.designation);
    }
    if (!this.immersive) this.renderCursor(!pilot && active);
    if (now >= this.refreshAt) {
      this.refreshAt = now + 125;
      this.display(flight, pilot, now);
    }
  }

  private updateXR(dt: number, active: boolean) {
    const frame = this.world.xrFrame;
    const reference = this.world.xrReferenceSpace;
    if (frame && reference && this.recenterPending) {
      const viewer = frame.getViewerPose(reference);
      if (viewer) {
        const { position, orientation } = viewer.transform;
        this.yaw.set(orientation.x, orientation.y, orientation.z, orientation.w);
        this.direction.set(0, 0, -1).applyQuaternion(this.yaw);
        this.rigYaw.setFromAxisAngle(vertical, Math.atan2(this.direction.x, -this.direction.z));
        this.recenterOffset.set(-position.x, -position.y, -position.z).applyQuaternion(this.rigYaw);
        this.recenterPending = false;
      }
    }
    this.temp.copy(this.recenterOffset);
    this.temp.y += this.seatHeight;
    this.world.player.position.copy(this.temp).applyQuaternion(this.seatQuaternion).add(this.position);
    this.world.player.quaternion.copy(this.seatQuaternion).multiply(this.rigYaw);
    if (active && frame && reference && !this.recenterPending) {
      this.input.xr(this.world, frame, reference, this.temp, this.rigYaw, dt, this.definition?.aimMount);
    } else if (active) this.input.resetTransient();
  }

  private updateDesktop(dt: number, active: boolean, station: Station) {
    if (active) this.input.desktop(dt);
    this.world.player.position.copy(this.position);
    this.world.player.quaternion.copy(this.seatQuaternion);
    const camera = this.world.camera;
    camera.position.set(0, this.seatHeight, 0);
    if (this.input.chase) {
      camera.position.set(0, 7, 20);
    }
    const look = this.input.look;
    look.pitch = clamp(look.pitch, -station.desktopView.pitch, station.desktopView.pitch);
    look.yaw = clamp(look.yaw, -station.desktopView.yaw, station.desktopView.yaw);
    camera.quaternion.setFromEuler(this.desktopRotation.set(look.pitch - (this.input.chase ? 0.27 : 0.13), look.yaw, 0));
    if (active && station.input === 'aim') this.updateDesktopAim();
  }

  private updateDesktopAim() {
    const pointer = this.input.pointer;
    const mount = this.definition?.aimMount;
    if (!pointer.dirty || !mount) return;
    const camera = this.world.camera;
    camera.updateWorldMatrix(true, false);
    this.temp.set(pointer.x / this.surface.clientWidth * 2 - 1, 1 - pointer.y / this.surface.clientHeight * 2, 0.5)
      .unproject(camera);
    this.direction.copy(this.temp).sub(camera.getWorldPosition(this.temp)).normalize()
      .applyQuaternion(this.inverseAircraft.copy(this.seatQuaternion).invert());
    this.input.aim.yaw = clamp(Math.atan2(this.direction.x, -this.direction.z) * this.input.sensitivity / mount.yawLimit);
    this.input.aim.pitch = clamp(Math.asin(this.direction.y) * this.input.sensitivity / mount.pitchLimit);
    pointer.dirty = false;
  }

  private renderCursor(visible: boolean) {
    const cursor = get('aim-cursor');
    const pointer = this.input.pointer;
    cursor.hidden = !visible || !pointer.active;
    if (!cursor.hidden) {
      cursor.style.left = `${pointer.x}px`;
      cursor.style.top = `${pointer.y}px`;
    }
  }

  private display(flight: AircraftSnapshot, pilot: boolean, now: number) {
    const { strike, tick, seats } = this.snapshot!;
    const pilotPresent = Boolean(flight.autopilot) || seats.some((seat) => seat.aircraftId === flight.id && seat.role === 'pilot' && seat.occupant);
    const hit = now < this.range.hitUntil;
    this.cockpit.strike.update(strike, flight, tick, hit, this.range.dropReady, !pilot, pilotPresent, this.input.poweredNose);
    if (this.immersive) return;
    const throttle = Math.round(this.input.flight.throttle * 100);
    const speed = Math.hypot(...flight.velocity);
    const altitude = Math.round(flight.position[1]);
    const mode = flight.autopilot === 'take-controls' ? 'Take controls' : flight.autopilot === 'active' ? 'Straight & Level' :
      flight.rotaryHold === 'hover' ? 'Hover Hold' : flight.rotaryHold === 'altitude' ? 'Altitude Hold' :
      flight.headingHold ? (flight.route ? 'Route Assist' : 'Heading Hold') : flight.assist ? 'Assist' : 'Direct';
    const { aero } = flight;
    const airspeed = aero ? `${Math.round(speed * KNOTS_PER_MPS)} kt` : `${Math.round(speed)} m/s`;
    const stats = `${altitude} m  ·  ${airspeed}${pilot ? `  ·  ${throttle}%` : ''}`;
    const cue = aero?.onRunway ? 'On runway' : aero?.stall === 'stalled' ? 'STALL' :
      aero?.stall === 'approaching' ? 'Approaching stall' : '';
    get('telemetry').textContent = `${stats}  ·  ${mode}${cue ? `  ·  ${cue}` : ''}`;
    if (strike && (flight.weapons || flight.crew)) {
      const { gun, bomb, bombReadyAt } = flight.weapons ?? { gun: 0, bomb: 0, bombReadyAt: 0 };
      get('strike-status').textContent = `${strikeProgress(strike)} · ${strike.score} pts`;
      get('weapon-status').textContent = strike.defense && !this.input.gunner ? defenseCue(strike, this.range.dropReady) : flight.crew ?
        crewArsenal(flight, this.input.gunner, tick, pilotPresent) + (hit ? ' · Hit confirmed' : '') :
        `Gun ${gun ?? '∞'} · Bomb ${bomb ?? '∞'}` + (hit ? ' · Hit confirmed' :
          bombReadyAt > tick ? ' · Bomb cooling' : this.range.dropReady ? ' · Drop now' : '');
      get<HTMLButtonElement>('drop').disabled = strike.complete || bomb === 0 || bombReadyAt > tick || (this.input.payloadPilot && !this.range.dropReady);
      get('restart').hidden = !this.input.host;
    }
    get('hold').setAttribute('aria-pressed', String(Boolean(flight.headingHold || flight.rotaryHold)));
    if (get<HTMLDetailsElement>('diagnostics').open) {
      const { pitch, roll, yaw } = this.input.flight;
      const { left, right } = this.input.hands;
      const forward = rotateVector(flight.orientation, 0, 0, -1);
      const heading = Math.atan2(-forward[0], -forward[2]);
      const flightData = aero
        ? [`AoA ${formatted(aero.angleOfAttack * 180 / Math.PI)}°  Load ${formatted(aero.loadFactor)} g  Vertical ${formatted(flight.velocity[1])} m/s`]
        : [];
      get('debug').textContent = [
        `Room ${this.code} • ${this.snapshot!.players}/2 • ${this.seat!.id}`,
        `Tick ${this.snapshot!.tick} • ${Math.round(this.frameTiming.fps)} fps • ${this.frameTiming.frameMs.toFixed(1)} ms avg • ${this.frameTiming.longestMs.toFixed(1)} ms peak • ${Math.round(this.connection.rtt ?? 0)} ms RTT`,
        `Pitch ${formatted(pitch)}  Roll ${formatted(roll)}  Yaw ${formatted(yaw)}  Power ${formatted(this.input.flight.throttle)}`,
        `L ${left.held ?? (left.tracked ? 'tracked' : '–')}  R ${right.held ?? (right.tracked ? 'tracked' : '–')}`,
        `Position ${flight.position.map(formatted).join(', ')}  Heading ${formatted(heading)}`,
        ...flightData,
        `Aim ${formatted(flight.aim.yaw)}, ${formatted(flight.aim.pitch)}  Reset ${flight.generation}`,
      ].join('\n');
    }
  }
}
