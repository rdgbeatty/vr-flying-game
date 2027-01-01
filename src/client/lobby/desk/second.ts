import {
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from '@iwsdk/core';
import { PaintMaterial } from '../../../look/paint-material.ts';
import { crewFigure } from '../../../scene-assets/crew-figure.scene-asset.ts';
import type { CrewPose, DeskFigure } from '../../../shared/crew-pose.ts';
import type { Archetype } from '../../../shared/aircraft.ts';
import type { PlaceId } from '../../../shared/missions/places.ts';
import { CrewFigure } from '../../crew-figure.ts';
import {
  ball,
  beam,
  box,
  brass,
  dark,
  deg,
  drum,
  flat,
  fuse,
  group,
  matte,
  moving,
  pi,
  ring as hoop,
  slab,
  station,
  steel,
  texture,
} from '../dispatch/parts.ts';
import { at, cabinet, chest, deck, mapTray, ring, row, stall, till, top } from './bench.ts';
import { amber, coarser, green, label, letters, panel, plane, plinth } from './fittings.ts';
import type { DeskState, OtherDesk } from './state.ts';
import { half, land, standing } from './table.ts';
import { livery, orange, yellow } from './toys.ts';

// The other half of the hangar (ADR 98): a second desk that stands dark until a game opens, its lamp and sign, the cable of
// bulbs that joins the two, and the friend who sits there.

const place = { x: -1.98, z: -0.94, turn: -0.42 };
/** A seated player's eye, above the middle of a desk. */
export const seated = { x: 0, y: 1.336, z: 0.043 };
const tones = { dark: ['#15363c', '#a08f5c'], amber: ['#f5b921', '#17333a'], orange: ['#ff8f45', '#17333a'], green: ['#63ee8a', '#17333a'] } as const;
const bulbs = 9;
const sideways = new Vector3(1, 0, 0);
/** How far a Quest controller's grip leans back from its pointing ray. */
const lean = 45 * deg;
const sameNumbers = (a: readonly number[] | undefined, b: readonly number[] | undefined) => a === b || Boolean(a && b && a.every((value, i) => value === b[i]));
const samePose = (a: DeskFigure, b: DeskFigure) =>
  a.turn === b.turn && a.held === b.held && sameNumbers(a.pose.head, b.pose.head) && sameNumbers(a.pose.left, b.pose.left) && sameNumbers(a.pose.right, b.pose.right);
/** Seconds between two poses from the friend, which arrive ten times a second. */
const beat = 0.12;
const resting: CrewPose = { head: [0, 0, 0, 0, 0, 0, 100], left: [-20, -46, -24, -15, 0, 0, 99], right: [20, -46, -24, -15, 0, 0, 99] };

/** Every finish under a root, copied so that this desk can be dimmed by itself. */
class Dimmer {
  private readonly colors: { color: Color; own: Color }[] = [];
  private readonly copies = new Map<Material, Material>();
  private light = 0;

  take(root: Group) {
    root.traverse((part) => {
      if (!(part instanceof Mesh) || part.userData.lamp) return;
      const old = part.material as Material;
      let copy = this.copies.get(old);
      if (!copy) {
        copy = old.clone();
        const color: Color | undefined = copy instanceof PaintMaterial ? copy.uniforms.uColor.value : (copy as MeshBasicMaterial).color;
        if (color) this.colors.push({ color, own: color.clone() });
        this.copies.set(old, copy);
        this.copies.set(copy, copy);
      }
      part.material = copy;
    });
    this.apply();
  }

  set(light: number) {
    if (light === this.light) return;
    this.light = light;
    this.apply();
  }

  /** In the dark it keeps a little of its colour, and turns towards blue. */
  private apply() {
    const k = 0.2 + 0.8 * this.light,
      cool = 1 - this.light;
    for (const { color, own } of this.colors) (color.copy(own).multiplyScalar(k), (color.r *= 1 - 0.18 * cool), (color.b *= 1 + 0.08 * cool));
  }
}

export class SecondDesk {
  private readonly dim = new Dimmer();
  private readonly desk: Group;
  private readonly tray: Group;
  private readonly lands = new Map<PlaceId, Group>();
  private readonly token: Group;
  private readonly tokens = new Map<Archetype, Group>();
  private readonly sign: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly signed: CanvasRenderingContext2D;
  private readonly glow: Mesh<BufferGeometry, MeshBasicMaterial>[] = [];
  private readonly bulb: MeshBasicMaterial;
  private readonly string: InstancedMesh;
  private readonly halos: InstancedMesh;
  private readonly seat: Group;
  private readonly figure: CrewFigure;
  private readonly bodies: { mesh: Mesh; own: Material | Material[] }[] = [];
  private readonly toy: Group;
  private other?: OtherDesk;
  private written = '';
  private light = 0;
  private lit = 0;
  private ghostly = false;
  /** The last two poses from the friend, and how long ago the second came. */
  private from: DeskFigure | undefined;
  private to: DeskFigure | undefined;
  private heard: DeskFigure | undefined;
  private since = 0;
  private turn = 0;

  constructor(room: Group) {
    const root = moving(group(room, place.x, 0, place.z));
    root.rotation.y = place.turn;
    this.desk = moving(group(root));
    const { desk } = this;
    ring(desk);
    at.chests.forEach((angle, i) => {
      const body = cabinet(desk, angle, i > 0);
      [livery.trainer, livery.swift, livery.bulwark, livery.helicopter, 0x24434d, 0x5b4a36, livery.fortress, livery.bomber].slice(i * 4, i * 4 + 4).forEach((color, n) => {
        const face = group(row(body, n), 0, 0, 0.007);
        slab(face, chest.wide - 0.008, 0.012, chest.high - 0.003, 0.005, color).rotation.x = pi / 2 - 0.36;
        box(face, 0.088, 0.011, 0.013, orange, 0, -0.006, 0.014);
      });
    });
    stall(desk);
    till(station(desk, at.till[0], at.till[1], top));
    this.tray = moving(mapTray(desk, half));
    this.radio(station(desk, at.radio[0], at.radio[1], top));
    this.throttle(desk);
    for (const [kind, i, off, step] of [
      ['trainer', 0, -14, 'front'],
      ['swift', 0, 0, 'front'],
      ['bulwark', 0, 14, 'front'],
      ['helicopter', 1, -8, 'rear'],
      ['fortress', 1, 8, 'rear'],
    ] as const) {
      const g = station(desk, at.chests[i] + off, deck[step], deck.high + (step === 'rear' ? deck.step : 0));
      plinth(g, 0.058);
      const toy = plane(kind, 0.15, true);
      toy.position.y = 0.012;
      toy.rotation.y = pi - 0.5;
      g.add(toy);
    }
    this.token = moving(group(this.tray));
    this.token.rotation.set(-0.12, pi + 0.3, 0, 'YXZ');
    fuse(this.tray);
    fuse(desk);
    this.dim.take(desk);

    // The chair, the lamp, and the sign that hangs from the roof.
    const still = moving(group(room));
    const chair = group(still, place.x, 0, place.z);
    chair.rotation.y = place.turn;
    this.chair(chair);
    const hang = group(still, place.x, 0, place.z),
      shade = 2.36;
    drum(hang, 0.008, 4.2 - shade, dark, 0, shade + (4.2 - shade) / 2, 0);
    drum(hang, 0.3, 0.2, 0x2a6b52, 0, shade, 0, 0.07, 32);
    hoop(hang, 0.3, 0.012, brass, 0, shade - 0.1);
    this.bulb = new MeshBasicMaterial({ color: unlit });
    moving(ball(hang, 0.08, 0.06, 0.08, this.bulb, 0, shade - 0.1, 0));
    const glows = (mesh: Mesh<BufferGeometry, MeshBasicMaterial>, strength: number) => {
      mesh.userData.strength = strength;
      moving(mesh).visible = false;
      hang.add(mesh);
      this.glow.push(mesh);
      return mesh;
    };
    const see = (color: number) => new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
    const cone = glows(new Mesh(new CylinderGeometry(0.28, 1.02, shade - 0.12, 48, 1, true), see(0xffe9a8)), 0.13);
    cone.position.y = (shade - 0.12) / 2;
    cone.material.side = 2;
    glows(new Mesh(new CylinderGeometry(1.02, 1.02, 0.004, 48), see(0xffe2a0)), 0.42).position.y = 0.012;
    glows(new Mesh(new SphereGeometry(0.2, 20, 12), see(0xffefc0)), 0.3).position.y = shade - 0.1;

    const board = group(still, place.x + 0.34, 2, place.z + 0.15);
    board.rotation.y = 1.16;
    for (const x of [-0.33, 0.33]) drum(board, 0.005, 0.3, brass, x, 0.2, -0.01);
    const frame = group(board);
    frame.rotation.x = pi / 2;
    slab(frame, 0.81, 0.02, 0.185, 0.012, 0x33251c);
    const canvas = texture(1024, 204, () => {});
    this.signed = (canvas.image as HTMLCanvasElement).getContext('2d')!;
    this.sign = moving(new Mesh(new PlaneGeometry(0.78, 0.155), new MeshBasicMaterial({ map: canvas })));
    this.sign.position.z = 0.0115;
    board.add(this.sign);

    // The cable of bulbs, between a brass post beside each desk. The posts stand still while the desks turn.
    const end = (x: number, z: number) => {
      const post = group(still, x, 0, z);
      drum(post, 0.022, 0.93, brass, 0, 0.465, 0, 0.018, 16);
      drum(post, 0.07, 0.02, 0x183539, 0, 0.01, 0, 0.06, 24);
      drum(post, 0.036, 0.05, dark, 0, 0.945, 0, 0.03, 20);
      ball(post, 0.03, 0.016, 0.03, brass, 0, 0.972, 0);
      return new Vector3(x, 0.955, z);
    };
    const a = end(Math.sin(-37 * deg) * 0.87, -Math.cos(-37 * deg) * 0.87),
      b = end(place.x + 0.86, place.z - 0.14);
    const along = (t: number) =>
      a
        .clone()
        .lerp(b, t)
        .setY(a.y + (b.y - a.y) * t + 0.17 * Math.sin(pi * t));
    for (let i = 0; i < 24; i++) beam(still, along(i / 24), along((i + 1) / 24), 0.02, 0x2a2320);
    this.string = new InstancedMesh(new SphereGeometry(1, 10, 8), new MeshBasicMaterial(), bulbs);
    this.halos = new InstancedMesh(new SphereGeometry(1, 12, 8), see(0xffffff), bulbs);
    this.halos.material = new MeshBasicMaterial({ transparent: true, opacity: 0.2, depthWrite: false });
    const size = 0.019,
      matrix = new Matrix4();
    for (let i = 0; i < bulbs; i++) {
      const p = along((i + 0.7) / (bulbs + 0.4));
      p.y += size / 2;
      this.string.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(p));
      this.halos.setMatrixAt(i, matrix.makeScale(size * 2, size * 2, size * 2).setPosition(p));
      this.string.setColorAt(i, unlit);
      this.halos.setColorAt(i, unlit);
    }
    this.string.frustumCulled = this.halos.frustumCulled = false;
    still.add(moving(this.string), moving(this.halos));
    fuse(still);

    this.seat = moving(group(root, seated.x, seated.y, seated.z));
    const model = crewFigure.clone();
    this.figure = new CrewFigure(model);
    model.traverse((part) => {
      if (part instanceof Mesh) this.bodies.push({ mesh: part, own: part.material });
    });
    this.toy = moving(group(this.seat));
  }

  private radio(p: Group) {
    slab(p, 0.44, 0.24, 0.15, 0.024, 0x7a3f22, 0, 0.124, 0);
    slab(p, 0.446, 0.008, 0.156, 0.024, 0x5e2d18, 0, 0.245, 0);
    const f = panel(p, 0, 0.124, 0.0755);
    slab(f, 0.424, 0.004, 0.224, 0.014, flat(0xe6d5a8));
    label(f, 'MULTIPLAYER', 0.4, 0.036, 0, -0.089);
    slab(f, 0.29, 0.005, 0.082, 0.008, brass, -0.06, 0.002, -0.026);
    slab(f, 0.276, 0.004, 0.068, 0.006, matte(0x12343c), -0.06, 0.004, -0.026);
    drum(f, 0.035, 0.034, yellow, 0.15, 0.023, -0.028, 0.0325, 24);
    box(f, 0.13, 0.008, 0.04, 0xfff1cf, -0.1, 0.006, 0.066);
    slab(f, 0.078, 0.02, 0.05, 0.008, 0xb08a24, 0.03, 0.01, 0.066);
    slab(f, 0.078, 0.02, 0.05, 0.008, 0x8d8a78, 0.152, 0.01, 0.066);
    drum(p, 0.004, 0.2, steel, -0.195, 0.34, -0.045);
    ball(p, 0.011, 0.011, 0.011, orange, -0.195, 0.45, -0.045);
  }

  private throttle(p: Group) {
    const quad = group(p, -0.412, top, -0.425);
    slab(quad, 0.115, 0.05, 0.25, 0.018, 0x33251c, 0, 0.026);
    slab(quad, 0.095, 0.006, 0.23, 0.012, 0x15555b, 0, 0.055);
    box(quad, 0.011, 0.085, 0.018, steel, 0, 0.09, 0.07);
    slab(quad, 0.074, 0.03, 0.04, 0.012, orange, 0, 0.146, 0.085);
  }

  private chair(p: Group) {
    const g = group(p, 0, 0, 0.13);
    slab(g, 0.38, 0.035, 0.38, 0.06, 0x6a2a1c, 0, 0.455, 0);
    for (const x of [-0.155, 0.155]) {
      beam(g, new Vector3(x, 0, -0.155), new Vector3(x, 0.44, -0.15), 0.026, 0x4a2618);
      beam(g, new Vector3(x, 0, 0.19), new Vector3(x, 1.02, 0.235), 0.028, 0x4a2618);
    }
    for (const [y, h] of [
      [0.95, 0.085],
      [0.79, 0.05],
      [0.67, 0.05],
    ] as const) {
      slab(g, 0.33, h, 0.018, 0.008, y > 0.9 ? orange : 0x8a4a28, 0, y, 0.222).rotation.x = 0.04;
    }
  }

  show({ other, map, outside }: DeskState) {
    this.other = other;
    const { word, tone } = other.sign;
    if (`${word}/${tone}` !== this.written) {
      this.written = `${word}/${tone}`;
      const [back, ink] = tones[tone];
      this.signed.fillStyle = back;
      this.signed.fillRect(0, 0, 1024, 204);
      letters(this.signed, word, 512, 108, 150, ink, 960);
      this.sign.material.map!.needsUpdate = true;
    }
    const site = map.sites.find(({ solid }) => solid);
    // Their map follows the plan, once there is somebody to look at it.
    if (!this.lands.size || (other.friend === 'here' && site)) this.ground(map.place);
    this.token.visible = other.friend === 'here' && Boolean(site);
    if (this.token.visible) {
      const kind = site!.solid!.find(({ crew }) => crew.includes('friend'))?.plane ?? outside;
      for (const [key, toy] of this.tokens) toy.visible = key === kind;
      if (!this.tokens.has(kind)) {
        const toy = plane(kind, 0.15, true);
        this.tokens.set(kind, toy);
        this.token.add(toy);
      }
      standing(site!.id, map.place, this.token.position).y += 0.062;
    }
    this.sit(other.friend);
  }

  private ground(id: PlaceId) {
    for (const [key, root] of this.lands) root.visible = key === id;
    if (this.lands.has(id)) return;
    const root = moving(group(this.tray));
    this.lands.set(id, root);
    land(root, id);
    coarser(root, 44);
    this.dim.take(root);
  }

  private sit(friend: OtherDesk['friend']) {
    if (friend === 'none') {
      this.figure.hide();
      this.from = this.to = undefined;
    }
    const ghostly = friend === 'ghost';
    if (ghostly === this.ghostly) return;
    this.ghostly = ghostly;
    for (const { mesh, own } of this.bodies) mesh.material = ghostly ? mist : own;
  }

  /**
   * The pose in the latest snapshot, or none. Snapshots come twice as often as poses, and blending towards a repeat
   * would make the friend jump to the end of each move.
   */
  follow(figure: DeskFigure | undefined) {
    if (figure === this.heard) return;
    this.heard = figure;
    if (!figure) {
      this.from = this.to = undefined;
      return;
    }
    if (this.to && samePose(figure, this.to)) return;
    this.from = this.to ?? figure;
    this.to = figure;
    this.since = 0;
  }

  update(dt: number) {
    const { other } = this;
    if (!other) return;
    if (this.light !== other.light) {
      this.light += Math.max(-dt * 2.4, Math.min(dt * 2.4, other.light - this.light));
      this.dim.set(this.light);
      this.bulb.color.copy(unlit).lerp(warm, this.light);
      for (const mesh of this.glow) {
        mesh.visible = this.light > 0.01;
        mesh.material.opacity = mesh.userData.strength * this.light;
      }
    }
    // The bulbs light one after another, from this player's desk to the other.
    const goal = other.cable === 'off' ? 0 : other.cable === 'reach' ? 5 : bulbs,
      color = other.cable === 'go' ? ready : waiting;
    if (this.lit !== goal || this.shown !== color) {
      this.lit += Math.max(-dt * 14, Math.min(dt * 14, goal - this.lit));
      this.shown = color;
      for (let i = 0; i < bulbs; i++) {
        const on = i < this.lit - 0.01;
        this.string.setColorAt(i, on ? color : unlit);
        this.halos.setColorAt(i, on ? color : none);
      }
      this.string.instanceColor!.needsUpdate = this.halos.instanceColor!.needsUpdate = true;
      this.halos.visible = this.lit > 0;
    }
    if (other.friend === 'none') return;
    this.since += dt;
    const { from, to } = this,
      alpha = Math.min(1, this.since / beat);
    this.figure.renderPose(this.seat, from?.pose ?? resting, to?.pose ?? resting, alpha);
    if (from && to) {
      let way = to.turn - from.turn;
      if (way > 180) way -= 360;
      else if (way < -180) way += 360;
      this.turn = (from.turn + way * alpha) * deg;
    }
    this.desk.rotation.y = this.turn;
    // Without a headset's pose, they sit turned towards this player.
    this.seat.rotation.y = to ? 0 : -1.1;
    this.carry(to?.held, to?.pose);
  }
  private shown?: Color;

  /** The toy in the friend's hand: the higher one, because a pose does not say which hand has it. */
  private carry(kind: Archetype | undefined, pose: CrewPose | undefined) {
    const { toy } = this;
    toy.visible = Boolean(kind && (pose?.left || pose?.right));
    if (!toy.visible) return;
    if (toy.name !== kind) {
      toy.name = kind!;
      toy.clear();
      const model = plane(kind!, 0.24, true);
      // Their hand is the controller's grip, which leans back from the way it points.
      model.position.set(0, 0.01, -0.12).applyAxisAngle(sideways, -lean);
      model.rotation.x = -lean;
      toy.add(model);
    }
    const { left, right } = pose!,
      side = left && (!right || left[1] > right[1]) ? 'L' : 'R',
      hand = this.figure.root.getObjectByName(`Crew glove ${side}`)!;
    toy.position.copy(hand.position);
    toy.quaternion.copy(hand.quaternion);
  }
}

const unlit = new Color(0x6b6654),
  warm = new Color(0xfff0c0),
  none = new Color(0),
  waiting = new Color(amber),
  ready = new Color(green);
const mist = new MeshBasicMaterial({ color: 0xff9a50, transparent: true, opacity: 0.82 });
