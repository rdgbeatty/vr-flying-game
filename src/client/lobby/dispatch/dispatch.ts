import { Group, InputComponent, Raycaster, Vector2, Vector3, type Object3D, type World } from '@iwsdk/core';
import type { ClientSession } from '../../session.ts';
import type { LobbyMenu } from '../lobby-menu.ts';
import { DispatchModel, type DispatchState } from './model.ts';
import { desk, type Action } from './desk.ts';
import { aircraft, fleet, hangar, type Plane } from './hangar.ts';
import { box, deg, flat, group, pi } from './parts.ts';

const sides = ['left', 'right'] as const;
type Side = typeof sides[number];
const height = 512;
export class Dispatch {
  readonly root = new Group();
  readonly model: DispatchModel;
  private readonly unit = desk(this.root);
  private readonly outside = hangar(this.root);
  private readonly rays = new Raycaster();
  private readonly mouse = new Vector2();
  private readonly point = new Vector3();
  private readonly direction = new Vector3();
  private readonly carried = group(this.root);
  private readonly toys = fleet.map(item => aircraft(item, .15));
  private readonly lasers = sides.map(() => box(this.root, .002, .002, 1, flat(0xffbf52)));
  private readonly armed = { left: false, right: false };
  private owner?: Side;
  private state!: DispatchState;
  private hits: Object3D[] = [];
  private menu!: LobbyMenu;
  private expanded = false;
  private immersive = false;
  private yaw = 0;
  private pitch = 24;
  private zoom?: number;
  private pressed?: Action;
  private held?: Plane;
  private over = -1;
  private pointer?: number;
  private x = 0;
  private y = 0;
  private moved = false;
  private readonly world: World;
  private readonly session: ClientSession;
  private readonly listed: () => boolean;
  readonly eye = new Vector3(0, height + 1.336, .043);

  constructor(world: World, surface: HTMLElement, session: ClientSession, practice: boolean, listed: () => boolean) {
    this.world = world;
    this.session = session;
    this.model = new DispatchModel(session, practice);
    this.listed = listed;
    this.root.name = 'Dispatch desk';
    this.root.position.y = height;
    this.root.visible = false;
    world.createTransformEntity(this.root);
    this.cancel();
    this.desktop(surface);
    document.getElementById('desk-toggle')!.onclick = () => this.toggle();
  }

  toggle() {
    this.expanded = this.root.visible;
    this.menu.open('home');
  }

  render(menu: LobbyMenu, immersive: boolean) {
    const s = this.session;
    this.menu = menu;
    this.model.sync();
    const eligible = !s.code || s.snapshot?.phase === 'briefing';
    const show = eligible && menu.page === 'home' && !this.expanded;
    if (!show || immersive !== this.immersive) this.cancel();
    this.immersive = immersive;
    this.root.visible = show;
    const toggle = document.getElementById('desk-toggle')!;
    toggle.hidden = !eligible || menu.page !== 'home';
    toggle.textContent = show ? 'Menu' : 'Dispatch desk';
    document.getElementById('lobby')!.classList.toggle('dispatch', show);
    if (!show || immersive) this.restoreCamera();
    if (!show) return;
    this.redraw();
  }

  private redraw() {
    const next = this.model.state(this.listed());
    if (this.state && JSON.stringify(this.state) === JSON.stringify(next)) return;
    this.cancel();
    this.state = next;
    this.unit.display(next);
    this.outside.park(fleet.find(item => item.id === next.plane)!);
    this.hits = [...this.unit.targets.keys()];
    this.root.updateWorldMatrix(true, true);
  }

  private action(a: Action, drop = -1) {
    const s = this.session, state = this.state;
    const post = this.unit.posts.findIndex(p => p.job === a);
    if (typeof a !== 'string' || a === 'runway' || post >= 0) {
      const id = state.signs[drop >= 0 ? drop : post] ?? state.mission;
      const plane = typeof a !== 'string' ? a.id : a === 'runway' ? state.plane : undefined;
      const error = this.model.choose(id, plane);
      s.setNotice(error ?? '');
      this.model.sync();
      this.redraw();
      return;
    }
    if (a === 'previous' || a === 'next') { this.model.rack = 1 - this.model.rack; this.redraw(); return; }
    if (a === 'more') { this.model.turn(1); this.redraw(); return; }
    if (a === 'host' && !state.inRoom) { this.model.host(this.listed()); return; }
    if (a === 'menu' || (a === 'join' && state.inRoom)) { this.toggle(); return; }
    if (a === 'missions' && !state.inRoom) { this.model.turn(1); this.redraw(); return; }
    const id = a === 'host' ? 'invite' : a === 'missions' ? 'mission' :
      a === 'pilot' || a === 'gunner' ? !state.hosting && state.mine === (a === 'pilot' ? 0 : 1) ? 'ready' : 'seat' : a;
    const tile = this.menu.view().sections.flatMap(section => section.tiles).find(t => t.id === id);
    if (tile?.run) tile.run();
    else this.toggle();
  }

  private pick() {
    for (const hit of this.rays.intersectObjects(this.hits, true)) {
      let m: Object3D | null = hit.object;
      while (m) {
        const a = this.unit.targets.get(m);
        if (a !== undefined && m.visible) return a;
        m = m.parent;
      }
    }
  }
  private start() {
    this.pressed = this.pick();
    this.direction.copy(this.rays.ray.direction);
    this.moved = false;
  }
  private move() {
    this.moved = true;
    const a = this.pressed;
    if (!a || typeof a === 'string' && a !== 'runway') return;
    if (!this.held) {
      const item = this.held = a === 'runway' ? fleet.find(p => p.id === this.state.plane)! : a;
      const n = fleet.indexOf(item);
      this.carried.add(this.toys[n]);
      this.carried.rotation.y = .68 * pi;
      this.unit.runway.visible = false;
      if (a !== 'runway') this.unit.bays[n % 3].craft.visible = false;
    }
    const ray = this.rays.ray;
    ray.at(this.immersive ? .29 : .65, this.carried.position);
    this.carried.position.y = Math.max(.964, this.carried.position.y - height - .09);
    let best = .135, over = -1;
    for (let i = 0; i < this.state.signs.length; i++) {
      const post = this.unit.posts[i];
      post.plate.getWorldPosition(this.point);
      const distance = ray.distanceToPoint(this.point);
      if (distance < best) { best = distance; over = i; }
    }
    if (this.over !== over) {
      this.over = over;
      this.unit.preview(this.state, this.unit.posts[over]?.job);
    }
  }
  private finish() {
    const a = this.pressed, over = this.over;
    const commit = a && (this.held ? over >= 0 : !this.moved && this.pick() === a);
    this.cancel();
    if (commit) this.action(a, over);
  }
  private cancel() {
    if (this.held) {
      this.carried.clear();
      this.unit.runway.visible = true;
      for (const bay of this.unit.bays) bay.craft.visible = true;
      this.unit.preview(this.state);
    }
    this.pointer = this.held = this.pressed = this.owner = undefined;
    this.over = -1;
    this.armed.left = this.armed.right = false;
    for (const laser of this.lasers) laser.visible = false;
  }

  private desktop(surface: HTMLElement) {
    const aim = (event: PointerEvent) => {
      this.mouse.set(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2);
      this.rays.setFromCamera(this.mouse, this.world.camera);
    };
    surface.addEventListener('pointerdown', event => {
      if (!this.root.visible || this.immersive || event.button !== 0 || this.pointer !== undefined) return;
      this.pointer = event.pointerId;
      surface.setPointerCapture(event.pointerId);
      this.x = event.clientX; this.y = event.clientY;
      aim(event); this.start();
    });
    surface.addEventListener('pointermove', event => {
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
    surface.addEventListener('pointerup', event => {
      if (event.pointerId !== this.pointer) return;
      aim(event); if (this.held) this.move(); this.finish();
    });
    surface.addEventListener('pointercancel', () => this.cancel());
    window.addEventListener('blur', () => this.cancel());
    window.addEventListener('keydown', event => {
      if (!this.root.visible || this.immersive) return;
      if (event.key === 'Escape') { this.cancel(); return; }
      if (this.pointer !== undefined) return;
      if (['1', '2', '3'].includes(event.key)) {
        this.yaw = (Number(event.key) - 2) * 51; this.pitch = this.yaw ? 29 : 24;
      }
    });
  }
  private restoreCamera() {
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
    const world = this.world;
    if (world.session?.visibilityState !== 'visible') { this.cancel(); return; }
    for (let i = 0; i < sides.length; i++) {
      const side = sides[i], laser = this.lasers[i], xr = world.input.xr;
      const pad = xr.gamepads[side], source = xr.getPrimaryInputSource(side);
      laser.visible = false;
      if (source?.hand) { this.toggle(); return; }
      if (!source || !pad || !world.xrReferenceSpace || !world.xrFrame?.getPose(source.targetRaySpace, world.xrReferenceSpace)) {
        if (this.owner === side) this.cancel();
        this.armed[side] = false;
        continue;
      }
      const space = world.player.raySpaces[side];
      space.updateWorldMatrix(true, false);
      const ray = this.rays.ray;
      ray.origin.setFromMatrixPosition(space.matrixWorld);
      ray.direction.set(0, 0, -1).transformDirection(space.matrixWorld);
      ray.at(.5, laser.position);
      laser.position.y -= height;
      laser.quaternion.setFromRotationMatrix(space.matrixWorld);
      laser.visible = true;
      const down = pad.getButtonPressed(InputComponent.Trigger);
      if (this.armed[side] && pad.getButtonDown(side === 'left' ? InputComponent.Y_Button : InputComponent.B_Button)) {
        this.toggle(); return;
      }
      if (!this.owner && this.armed[side] && pad.getButtonDown(InputComponent.Trigger)) {
        this.owner = side; this.start();
      }
      this.armed[side] = !down;
      if (this.owner !== side) continue;
      if (this.moved || this.direction.dot(ray.direction) < .994) this.move();
      if (!down) { this.finish(); return; }
    }
  }
}
