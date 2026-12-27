import { Group, InputComponent, Mesh, MeshBasicMaterial, Raycaster, SphereGeometry, Vector2, Vector3, type World } from '@iwsdk/core';
import type { ClientSession } from '../../session.ts';
import { gestureTargets } from '../../gesture-targets.ts';
import type { LobbyOptions, Store } from '../../settings.ts';
import type { LobbyMenu } from '../lobby-menu.ts';
import { Desk } from './desk.ts';
import { hangar } from './hangar.ts';
import { aircraftRack, DispatchModel, type Action, type DispatchState } from './model.ts';
import { box, deg, flat, group, moving, pi } from './parts.ts';

const sides = ['left', 'right'] as const;
type Side = typeof sides[number];
type Rack = typeof aircraftRack[number];
/** The hangar floats this far above the islands, whose scenery stays loaded for the flight. */
const height = 512;
/** Desktop views for keys 1, 2 and 3: the slips, the map and the starter. */
const views = { 1: [-51, 29], 2: [0, 24], 3: [51, 29] } as const;

/**
 * The hangar dispatch desk (ADR 89): the lobby's home page and briefing as objects on a desk. Everything else opens in
 * the full menu. `DispatchModel` decides what a press does; this places the desk in the world and reads the pointers.
 */
export class Dispatch {
  readonly root = new Group();
  readonly model: DispatchModel;
  readonly eye = new Vector3(0, height + 1.336, .043);
  private readonly desk: Desk;
  private readonly park: (plane: Rack) => void;
  private readonly rays = new Raycaster();
  private readonly mouse = new Vector2();
  private readonly point = new Vector3();
  private readonly direction = new Vector3();
  private readonly carried: Group;
  private readonly lasers;
  private readonly armed = { left: false, right: false };
  /** The controller that holds the trigger. */
  private owner?: Side;
  private state?: DispatchState;
  /** The session changed while a miniature was held. The desk redraws once it is put down. */
  private stale = false;
  private menu?: LobbyMenu;
  /** The player opened the full menu in place of the desk. */
  private expanded = false;
  private immersive = false;
  private yaw = 0;
  private pitch = 24;
  private zoom?: number;
  private pressed?: Action;
  private held?: Rack;
  private over = -1;
  private pointer?: number;
  private x = 0;
  private y = 0;
  private moved = false;
  private readonly world: World;
  private readonly session: ClientSession;
  private readonly surface: HTMLElement;
  private readonly actions: { copyInvite(): void; changed(): void };

  /** `changed` redraws the lobby and updates the game-directory subscription. */
  constructor(world: World, surface: HTMLElement, session: ClientSession, options: Store<LobbyOptions>, practice: boolean,
    actions: { copyInvite(): void; changed(): void }) {
    this.world = world;
    this.surface = surface;
    this.session = session;
    this.actions = actions;
    this.model = new DispatchModel(session, options, practice);
    this.root.name = 'Dispatch desk';
    this.root.position.y = height;
    this.root.visible = false;
    world.createTransformEntity(this.root);
    this.desk = new Desk(this.root, this.model);
    this.park = hangar(this.root);
    this.carried = moving(group(this.root));
    if (import.meta.env.DEV) gestureTargets(this.carried, add => {
      if (this.carried.children.length) add('carried/' + this.held);
    });
    const beam = flat(0xffbf52), spot = new MeshBasicMaterial({ color: 0xfff0c8 }), dot = new SphereGeometry(.004, 10, 8);
    this.lasers = sides.map(() => {
      const laser = { beam: box(this.root, .002, .002, 1, beam), spot: new Mesh(dot, spot) };
      this.root.add(laser.spot);
      laser.beam.visible = laser.spot.visible = false;
      return laser;
    });
    this.desktop();
    this.toggleButton.onclick = () => this.toggle();
  }

  private get toggleButton() { return document.getElementById('desk-toggle')!; }

  /** Listed flights are on show, which needs the directory. */
  get browsing() { return this.root.visible && this.model.browsing; }

  /** Swaps the desk and the full menu. */
  toggle() {
    this.expanded = this.root.visible;
    this.menu?.open('home');
  }

  /** Call when the session, the menu or a setting changed. */
  render(menu: LobbyMenu, immersive: boolean) {
    const { session, root } = this;
    this.menu = menu;
    this.model.sync();
    const eligible = !session.code || session.snapshot?.phase === 'briefing';
    const show = eligible && menu.page === 'home' && !this.expanded;
    if (!show || immersive !== this.immersive) this.cancel();
    this.immersive = immersive;
    root.visible = show;
    const button = this.toggleButton;
    button.hidden = !eligible || menu.page !== 'home';
    button.textContent = show ? 'Menu' : 'Dispatch desk';
    document.getElementById('lobby')!.classList.toggle('dispatch', show);
    if (!show || immersive) this.restoreCamera();
    if (show) this.redraw();
  }

  private redraw() {
    if (this.held) { this.stale = true; return; }
    this.stale = false;
    const next = this.model.state();
    if (this.state && JSON.stringify(this.state) === JSON.stringify(next)) return;
    // What is under the pointer may have changed, so a press that began before this needs a fresh one.
    this.cancel();
    this.state = next;
    this.desk.display(next);
    this.park(next.plane as Rack);
  }

  private act(action: Action, drop?: number) {
    const outcome = this.model.press(action, drop);
    if (outcome === 'invite') this.actions.copyInvite();
    else if (outcome === 'home') this.toggle();
    else if (outcome) this.menu?.open(outcome);
    this.actions.changed();
  }

  private start() {
    this.pressed = this.desk.targets.pick(this.rays.ray);
    this.direction.copy(this.rays.ray.direction);
    this.moved = false;
  }

  private move() {
    this.moved = true;
    const { pressed, state, desk } = this, { ray } = this.rays;
    if (!state || !pressed || pressed !== 'runway' && !pressed.startsWith('bay-')) return;
    if (!this.held) {
      this.held = (pressed === 'runway' ? state.plane : state.bays[Number(pressed.slice(-1))].plane) as Rack;
      this.carried.add(desk.miniature(this.held, .15, 'hand'));
      this.carried.rotation.y = .68 * pi;
      desk.lift(pressed);
    }
    ray.at(this.immersive ? .29 : .65, this.carried.position);
    this.carried.position.y = Math.max(.964, this.carried.position.y - height - .09);
    let best = .135, over = -1;
    for (let i = 0; i < state.signs.length; i++) {
      const distance = ray.distanceToPoint(desk.signs[i].getWorldPosition(this.point));
      if (distance < best) { best = distance; over = i; }
    }
    if (this.over === over) return;
    this.over = over;
    desk.preview(state, over, this.held);
    desk.print.lay();
  }

  private finish() {
    const { pressed, over, held } = this;
    const commit = pressed && (held ? over >= 0 : !this.moved && this.desk.targets.pick(this.rays.ray) === pressed);
    this.cancel();
    if (commit) this.act(pressed, held ? over : undefined);
    else if (this.stale) this.redraw();
  }

  private cancel() {
    if (this.held && this.state) {
      this.carried.clear();
      this.desk.lift();
      this.desk.preview(this.state);
      this.desk.print.lay();
    }
    this.pointer = this.held = this.pressed = this.owner = undefined;
    this.over = -1;
    this.armed.left = this.armed.right = false;
    for (const { beam, spot } of this.lasers) beam.visible = spot.visible = false;
  }

  private desktop() {
    const { surface } = this;
    const aim = (event: PointerEvent) => {
      this.mouse.set(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2);
      this.rays.setFromCamera(this.mouse, this.world.camera);
    };
    const release = () => {
      this.cancel();
      if (this.stale && this.root.visible) this.redraw();
    };
    surface.addEventListener('pointerdown', (event) => {
      if (!this.root.visible || this.immersive || event.button !== 0 || this.pointer !== undefined) return;
      this.pointer = event.pointerId;
      surface.setPointerCapture(event.pointerId);
      this.x = event.clientX; this.y = event.clientY;
      aim(event); this.start();
    });
    surface.addEventListener('pointermove', (event) => {
      if (!this.root.visible || this.immersive) return;
      if (this.pointer === undefined) {
        aim(event);
        surface.classList.toggle('on-target', this.desk.targets.pick(this.rays.ray) !== undefined);
        return;
      }
      if (event.pointerId !== this.pointer) return;
      const dx = event.clientX - this.x, dy = event.clientY - this.y;
      if (!this.moved && Math.hypot(dx, dy) < 5) return;
      aim(event); this.move();
      if (!this.held) {
        this.yaw = Math.max(-84, Math.min(84, this.yaw - dx * 75 / innerHeight));
        this.pitch = Math.max(-20, Math.min(74, this.pitch - dy * 75 / innerHeight));
      }
      this.x = event.clientX; this.y = event.clientY;
    });
    surface.addEventListener('pointerup', (event) => {
      if (event.pointerId !== this.pointer) return;
      aim(event);
      if (this.held) this.move();
      this.finish();
    });
    surface.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    window.addEventListener('keydown', (event) => {
      if (!this.root.visible || this.immersive) return;
      if (event.key === 'Escape') release();
      const view = views[event.key as unknown as keyof typeof views];
      if (view && this.pointer === undefined) [this.yaw, this.pitch] = view;
    });
  }

  private restoreCamera() {
    this.surface.classList.remove('on-target');
    if (this.zoom === undefined) return;
    this.world.camera.zoom = this.zoom;
    this.world.camera.updateProjectionMatrix();
    this.zoom = undefined;
  }

  desktopView() {
    const { player, camera } = this.world;
    player.position.copy(this.eye);
    player.quaternion.identity();
    camera.position.set(0, 0, 0);
    camera.rotation.set(-this.pitch * deg, -this.yaw * deg, 0, 'YXZ');
    this.zoom ??= camera.zoom;
    const zoom = Math.tan(camera.fov * deg / 2) / Math.tan(73 * deg / 2);
    if (camera.zoom !== zoom) { camera.zoom = zoom; camera.updateProjectionMatrix(); }
  }

  updateVR() {
    const { world, desk } = this, { xr } = world.input;
    if (world.session?.visibilityState !== 'visible') { this.cancel(); return; }
    for (let i = 0; i < sides.length; i++) {
      const side = sides[i], { beam, spot } = this.lasers[i];
      const pad = xr.gamepads[side], source = xr.getPrimaryInputSource(side);
      beam.visible = spot.visible = false;
      if (source?.hand) { this.toggle(); return; }
      if (!source || !pad || !world.xrReferenceSpace || !world.xrFrame?.getPose(source.targetRaySpace, world.xrReferenceSpace)) {
        if (this.owner === side) this.cancel();
        this.armed[side] = false;
        continue;
      }
      const space = world.player.raySpaces[side], { ray } = this.rays;
      space.updateWorldMatrix(true, false);
      ray.origin.setFromMatrixPosition(space.matrixWorld);
      ray.direction.set(0, 0, -1).transformDirection(space.matrixWorld);
      // The beam ends in a dot on whatever a press would choose.
      const aimed = desk.targets.pick(ray) !== undefined, length = aimed ? desk.targets.distance : 1;
      ray.at(length / 2, beam.position);
      beam.position.y -= height;
      beam.quaternion.setFromRotationMatrix(space.matrixWorld);
      beam.scale.z = length;
      ray.at(length, spot.position);
      spot.position.y -= height;
      beam.visible = true;
      spot.visible = aimed;
      if (this.armed[side] && pad.getButtonDown(side === 'left' ? InputComponent.Y_Button : InputComponent.B_Button)) {
        this.toggle();
        return;
      }
      const down = pad.getButtonPressed(InputComponent.Trigger);
      if (!this.owner && this.armed[side] && pad.getButtonDown(InputComponent.Trigger)) {
        this.owner = side;
        this.start();
      }
      this.armed[side] = !down;
      if (this.owner !== side) continue;
      if (this.moved || this.direction.dot(ray.direction) < .994) this.move();
      if (!down) { this.finish(); return; }
    }
  }
}
