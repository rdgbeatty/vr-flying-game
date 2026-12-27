import { CanvasTexture, CylinderGeometry, Group, InputComponent, LinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  PlaneGeometry, RingGeometry, SRGBColorSpace, Vector3, type World } from '@iwsdk/core';
import type { Archetype } from '../shared/aircraft.ts';
import type { MenuTile, MenuView, TileSize } from './lobby/lobby-menu.ts';
import { sendPicture } from './pictures.ts';
import { gestureTargets } from './gesture-targets.ts';

/** A plain list entry, drawn as a full-width tile. */
export interface MenuRow {
  id?: string;
  label: string;
  run?: () => void;
}

export interface MenuPanelSize {
  /** Width in metres. */
  width: number;
  /** Canvas size in pixels; the panel's height follows the aspect ratio. */
  pixels: readonly [number, number];
  /** Draw over everything, for a panel inside a cockpit that objective markers must not cover. */
  overlay?: boolean;
  /** Layer for an overlay that needs to appear above another transparent surface. */
  renderOrder?: number;
  /** Detail text size in canvas pixels. */
  detailSize?: number;
  /**
   * Read thumbsticks and buttons only from a controller held at the panel, for a screen in a cockpit whose controllers
   * fly the aircraft the rest of the time. `near` reports which hands are there.
   */
  nearOnly?: boolean;
  /** Use trigger-operated laser pointers for tracked controllers. */
  controllerLaser?: boolean;
  /** The help line in the footer. */
  hint?: string;
}

interface Rect { x: number; y: number; w: number; h: number }
/** `page` is -1 for tabs, which show on every page. */
interface Placed extends Rect { tile: MenuTile; page: number }
interface Heading { text: string; y: number; page: number }

const controllerSides = ['left', 'right'] as const;
const PAD = 28;
const GAP = 14;
const FOOTER = 50;
const spans: Record<TileSize, number> = { hero: 6, card: 4, tile: 4, quarter: 3, small: 3, wide: 12 };
const heights: Record<TileSize, number> = { hero: 140, card: 150, tile: 122, quarter: 104, small: 76, wide: 62 };
const IMAGE_HEIGHT = 120;
const TAB_HEIGHT = 62;
/** A fingertip or controller tip this close in front of the panel, or just past its edges, is at the panel. */
const NEAR_DEPTH = 0.14;
const NEAR_MARGIN = 0.05;
/** A fingertip this close in front of the panel highlights the tile under it. */
const HOVER_DEPTH = 0.07;
/** It must back this far away before it can press again. */
const REARM_DEPTH = 0.025;
const LASER_RANGE = 3;
const LASER_MISS_LENGTH = 0.4;
const forward = new Vector3(0, 0, -1);

const colors = {
  panel: '#142b36', text: '#f6fff9', muted: '#b8d8dc', tile: '#214956', primary: '#2f7f68', disabled: '#192f38',
  disabledText: '#7d979c', chosen: '#a1e7d3', chosenText: '#112c35', focus: '#ffd479', badge: '#0e1f27',
};

/**
 * A canvas panel with tile hit testing for touch and optional controller lasers.
 * Either thumbstick can move the focus, A or X selects it, and B or Y goes back.
 */
export class ImmersiveMenu {
  onPress?: () => void;
  readonly root = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly ink = this.canvas.getContext('2d')!;
  private readonly texture = new CanvasTexture(this.canvas);
  private readonly face: Mesh;
  private readonly width: number;
  private readonly height: number;
  private view: MenuView = { title: '', detail: '', notes: [], sections: [] };
  private signature = '';
  private placed: Placed[] = [];
  private headings: Heading[] = [];
  private pages = 1;
  private page = 0;
  private focus = '';
  private backRect: Rect | null = null;
  private prevRect: Rect | null = null;
  private nextRect: Rect | null = null;
  private images = new Map<Archetype, CanvasImageSource>();
  private stickHeld = true;
  private buttonsReady = false;
  private readonly armed = { left: false, right: false };
  private readonly tip = new Vector3();
  private readonly lasers?: Record<(typeof controllerSides)[number], ReturnType<typeof makeLaser>>;
  private readonly panelFromWorld = new Matrix4();
  private readonly panelFromRay = new Matrix4();
  private readonly direction = new Vector3();
  private dirty = true;
  private readonly nearOnly: boolean;
  private readonly hint: string;
  private readonly detailSize: number;
  /** Hands whose fingertip or controller tip is at the panel, updated while it is active. */
  readonly near = { left: false, right: false };

  constructor(name: string, size: MenuPanelSize = { width: 0.64, pixels: [1024, 768] }) {
    [this.canvas.width, this.canvas.height] = size.pixels;
    this.width = size.width;
    this.height = size.width * size.pixels[1] / size.pixels[0];
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    // An overlay draws after objective sprites so their markers cannot cover a seated menu. Otherwise hands and
    // controllers in front of the panel stay visible while they touch it.
    const overlay = size.overlay ?? false;
    this.face = new Mesh(new PlaneGeometry(this.width, this.height), new MeshBasicMaterial({
      map: this.texture, toneMapped: false, transparent: overlay, depthTest: !overlay, depthWrite: !overlay,
    }));
    if (overlay) this.face.renderOrder = size.renderOrder ?? 30;
    this.root.name = name;
    this.root.visible = false;
    this.root.add(this.face);
    if (import.meta.env.DEV) gestureTargets(this.face, add => {
      const tile = (id: string, { x, y, w, h }: Rect) => {
        const u = (x + w / 2) / this.canvas.width, v = (y + h / 2) / this.canvas.height;
        add(`touch/${id}`, new Vector3((u - .5) * this.width, (.5 - v) * this.height, 0), new Vector3(0, 0, 1));
      };
      for (const entry of this.placed) {
        if (entry.tile.run && (entry.page < 0 || entry.page === this.page)) tile(entry.tile.id, entry);
      }
      if (this.backRect) tile('back', this.backRect);
      if (this.prevRect && this.page > 0) tile('previous-page', this.prevRect);
      if (this.nextRect && this.page + 1 < this.pages) tile('next-page', this.nextRect);
    });
    if (size.controllerLaser) {
      this.lasers = { left: makeLaser(this.root), right: makeLaser(this.root) };
    }
    this.nearOnly = size.nearOnly ?? false;
    this.hint = size.hint ?? 'Touch a tile  ·  Stick to move, A to select, B to go back';
    this.detailSize = size.detailSize ?? 24;
  }

  /** Pictures for aircraft tiles. */
  setImages(images: Map<Archetype, CanvasImageSource>) {
    this.images = images;
    this.dirty = true;
  }

  /** A simple list, such as the gunner lesson's buttons. */
  set(title: string, detail: string, rows: MenuRow[]) {
    this.show({ title, detail, notes: [], sections: [{
      tiles: rows.map((row) => ({ id: row.id ?? row.label, label: row.label, size: 'wide', run: row.run })),
    }] });
  }

  show(view: MenuView) {
    const signature = describe(view);
    const sameTitle = view.title === this.view.title;
    this.view = view;
    if (signature === this.signature) return;
    this.signature = signature;
    this.layout();
    const placed = this.placed;
    if (!sameTitle || !placed.some(({ tile }) => tile.id === this.focus)) {
      this.focus = (placed.find(({ tile }) => tile.primary && tile.run) ?? placed.find(({ tile }) => tile.run) ?? placed[0])?.tile.id ?? '';
    }
    this.page = Math.max(0, Math.min(this.pages - 1, placed.find(({ tile }) => tile.id === this.focus)?.page ?? 0));
    this.dirty = true;
  }

  /** Ignore buttons, sticks and fingers already pressed when the menu appears. */
  disarm() {
    this.stickHeld = true;
    this.buttonsReady = false;
    this.armed.left = this.armed.right = false;
    this.near.left = this.near.right = false;
    if (this.lasers) for (const side of controllerSides) resetLaser(this.lasers[side]);
  }

  update(world: World, active: boolean) {
    if (!active) this.disarm();
    else {
      if (this.lasers) {
        // Back and page buttons take their hit bounds from the current canvas.
        if (this.dirty) this.draw();
        this.face.updateWorldMatrix(true, false);
        this.panelFromWorld.copy(this.face.matrixWorld).invert();
      }
      this.sample(world);
    }
    if (this.dirty) this.draw();
  }

  private sample(world: World) {
    let x = 0;
    let y = 0;
    let held = false;
    let select = false;
    let back = false;
    let pointed = false;
    for (const side of controllerSides) {
      const xr = world.input.xr;
      const pad = xr.gamepads[side];
      const laser = this.lasers?.[side];
      if (laser) {
        const source = xr.getPrimaryInputSource(side);
        if (source?.targetRayMode === 'tracked-pointer' && !source.hand && pad) {
          pointed = this.point(world, side, source, pad, laser, !pointed) || pointed;
        } else {
          resetLaser(laser);
          if (source?.hand) this.poke(world, side, source.gamepad);
          else this.armed[side] = false;
        }
      } else this.poke(world, side, pad?.inputSource?.gamepad);
      if (!pad?.inputSource || (this.nearOnly && !this.near[side])) continue;
      const axes = pad.getAxesValues(InputComponent.Thumbstick);
      if (axes && Math.hypot(axes.x, axes.y) > Math.hypot(x, y)) {
        x = axes.x;
        y = axes.y;
      }
      const a = side === 'right' ? InputComponent.A_Button : InputComponent.X_Button;
      const b = side === 'right' ? InputComponent.B_Button : InputComponent.Y_Button;
      held ||= pad.getButtonPressed(a) || pad.getButtonPressed(b);
      select ||= pad.getButtonDown(a);
      back ||= pad.getButtonDown(b);
    }
    if (this.nearOnly && !this.near.left && !this.near.right) {
      // A controller arriving at the panel must center its stick and release its buttons before they count.
      this.stickHeld = true;
      this.buttonsReady = false;
      return;
    }
    if (Math.hypot(x, y) < 0.3) this.stickHeld = false;
    else if (!this.stickHeld && Math.max(Math.abs(x), Math.abs(y)) > 0.6) {
      this.stickHeld = true;
      if (Math.abs(x) > Math.abs(y)) this.move(Math.sign(x), 0);
      else this.move(0, Math.sign(y));
    }
    if (!held) this.buttonsReady = true;
    if (this.buttonsReady && (select || back)) {
      this.buttonsReady = false;
      if (!pointed) {
        const run = back ? this.view.back : this.placed.find(({ tile }) => tile.id === this.focus)?.tile.run;
        if (run) {
          this.onPress?.();
          run();
        }
      }
    }
  }

  private point(world: World, side: (typeof controllerSides)[number], source: XRInputSource,
    pad: NonNullable<World['input']['xr']['gamepads']['left']>, laser: ReturnType<typeof makeLaser>, canPress: boolean) {
    const reference = world.xrReferenceSpace;
    if (!reference || !world.xrFrame?.getPose(source.targetRaySpace, reference)) {
      resetLaser(laser);
      return false;
    }
    if (laser.source !== source) {
      resetLaser(laser);
      this.armed[side] = false;
      laser.source = source;
    }
    const trigger = pad.getButtonPressed(InputComponent.Trigger);
    const pressed = laser.ready && pad.getButtonDown(InputComponent.Trigger);
    laser.ready = !trigger;

    // Intersect the controller's forward ray with the front of the panel in canvas space.
    const ray = world.player.raySpaces[side];
    ray.updateWorldMatrix(true, false);
    this.panelFromRay.multiplyMatrices(this.panelFromWorld, ray.matrixWorld);
    const origin = laser.beam.position.setFromMatrixPosition(this.panelFromRay);
    const direction = this.direction.copy(forward).transformDirection(this.panelFromRay);
    const distance = origin.z > 0 && direction.z < -0.0001 ? -origin.z / direction.z : Infinity;
    const x = origin.x + direction.x * distance;
    const y = origin.y + direction.y * distance;
    const onPanel = distance <= LASER_RANGE && Math.abs(x) <= this.width / 2 && Math.abs(y) <= this.height / 2;
    laser.beam.quaternion.setFromUnitVectors(forward, direction);
    laser.beam.scale.z = onPanel ? distance : LASER_MISS_LENGTH;
    laser.beam.visible = true;
    laser.cursor.visible = onPanel;
    if (!onPanel) return false;

    const u = (x / this.width + 0.5) * this.canvas.width;
    const v = (0.5 - y / this.height) * this.canvas.height;
    const actionable = (this.backRect && inRect(this.backRect, u, v)) ||
      (this.prevRect && this.page > 0 && inRect(this.prevRect, u, v)) ||
      (this.nextRect && this.page < this.pages - 1 && inRect(this.nextRect, u, v)) || this.hit(u, v)?.tile.run;
    laser.cursor.position.set(x, y, 0.002);
    laser.cursor.material.color.set(actionable ? colors.focus : colors.muted);
    if (!canPress || !pressed || !actionable || !this.press(u, v)) return false;
    pulse(source.gamepad);
    return true;
  }

  /** A fingertip or controller tip that crosses the panel's face presses what is under it. */
  private poke(world: World, side: 'left' | 'right', gamepad?: Gamepad) {
    const { tip, canvas } = this;
    world.player.indexTipSpaces[side].getWorldPosition(tip);
    this.face.worldToLocal(tip);
    const u = (tip.x / this.width + 0.5) * canvas.width;
    const v = (0.5 - tip.y / this.height) * canvas.height;
    const inside = u >= 0 && u <= canvas.width && v >= 0 && v <= canvas.height;
    this.near[side] = Math.abs(tip.x) < this.width / 2 + NEAR_MARGIN && Math.abs(tip.y) < this.height / 2 + NEAR_MARGIN &&
      tip.z > -0.06 && tip.z < NEAR_DEPTH;
    if (!inside || tip.z > REARM_DEPTH) {
      // Arm only from in front of the panel, so a hand coming round from behind cannot press.
      this.armed[side] = inside && tip.z < 0.3;
      if (inside && tip.z < HOVER_DEPTH) this.hover(u, v);
      return;
    }
    if (tip.z < -0.06) {
      this.armed[side] = false;
      return;
    }
    this.hover(u, v);
    if (!this.armed[side] || tip.z > 0.004) return;
    this.armed[side] = false;
    if (this.press(u, v)) pulse(gamepad);
  }

  private hover(u: number, v: number) {
    const hit = this.hit(u, v);
    if (hit && hit.tile.id !== this.focus) {
      this.focus = hit.tile.id;
      this.dirty = true;
    }
  }

  private press(u: number, v: number) {
    if (this.backRect && inRect(this.backRect, u, v)) {
      this.onPress?.();
      this.view.back?.();
      return true;
    }
    if (this.prevRect && inRect(this.prevRect, u, v)) return this.turn(-1);
    if (this.nextRect && inRect(this.nextRect, u, v)) return this.turn(1);
    const hit = this.hit(u, v);
    if (!hit?.tile.run) return false;
    this.onPress?.();
    hit.tile.run();
    return true;
  }

  private hit(u: number, v: number) {
    for (const entry of this.placed) {
      if ((entry.page === this.page || entry.page < 0) && inRect(entry, u, v)) return entry;
    }
  }

  private turn(step: number) {
    const page = this.page + step;
    if (page < 0 || page >= this.pages) return false;
    this.onPress?.();
    this.page = page;
    this.focus = this.placed.find((entry) => entry.page === page)?.tile.id ?? this.focus;
    this.dirty = true;
    return true;
  }

  /** Moves the highlight to the nearest tile in a stick direction, turning the page at the top or bottom. */
  private move(dx: number, dy: number) {
    const from = this.placed.find(({ tile }) => tile.id === this.focus);
    if (!from) return;
    const cx = from.x + from.w / 2;
    const cy = from.y + from.h / 2;
    let best: Placed | undefined;
    let score = Infinity;
    for (const entry of this.placed) {
      if (entry === from || (entry.page !== this.page && entry.page >= 0)) continue;
      const ex = entry.x + entry.w / 2 - cx;
      // Pushing the stick forward reports negative y, which is up on the canvas too.
      const ey = entry.y + entry.h / 2 - cy;
      const along = ex * dx + ey * dy;
      if (along <= 4) continue;
      const value = along + Math.abs(dx ? ey : ex) * 2.5;
      if (value < score) {
        score = value;
        best = entry;
      }
    }
    if (best) {
      this.focus = best.tile.id;
      this.dirty = true;
    } else if (dy) this.turn(dy);
  }

  /** Room taken by the tab strip under the title. */
  private get tabSpace() { return this.view.tabs?.length ? TAB_HEIGHT + GAP : 0; }

  private layout() {
    const { canvas, view } = this;
    const column = (canvas.width - PAD * 2 + GAP) / 12;
    const top = 132 + this.tabSpace + view.notes.length * 30;
    const bottom = canvas.height - FOOTER;
    this.placed = [];
    this.headings = [];
    const tabs = view.tabs ?? [];
    tabs.forEach((tile, index) => {
      const w = (canvas.width - PAD * 2 - GAP * (tabs.length - 1)) / tabs.length;
      this.placed.push({ tile, x: PAD + index * (w + GAP), y: 124, w, h: TAB_HEIGHT, page: -1 });
    });
    let page = 0;
    let y = top;
    for (const section of view.sections) {
      if (!section.tiles.length) continue;
      const rows: MenuTile[][] = [];
      let used = 12;
      for (const tile of section.tiles) {
        if (used + spans[tile.size] > 12) {
          rows.push([]);
          used = 0;
        }
        rows[rows.length - 1].push(tile);
        used += spans[tile.size];
      }
      rows.forEach((row, index) => {
        const height = Math.max(...row.map(tileHeight));
        const heading = index === 0 && section.heading ? 34 : 0;
        if (y + heading + height > bottom && y > top) {
          page++;
          y = top;
        }
        if (heading) {
          this.headings.push({ text: section.heading!, y: y + 24, page });
          y += heading;
        }
        let x = PAD;
        for (const tile of row) {
          const w = spans[tile.size] * column - GAP;
          this.placed.push({ tile, x, y, w, h: height, page });
          x += w + GAP;
        }
        y += height + GAP;
      });
      y += 6;
    }
    this.pages = page + 1;
  }

  private draw() {
    this.dirty = false;
    const { ink, canvas, view } = this;
    ink.fillStyle = colors.panel;
    ink.fillRect(0, 0, canvas.width, canvas.height);
    let titleX = PAD;
    this.backRect = null;
    if (view.back) {
      this.backRect = { x: PAD, y: 18, w: 128, h: 58 };
      roundRect(ink, this.backRect, 12, colors.tile);
      ink.fillStyle = colors.text;
      ink.font = 'bold 26px system-ui';
      ink.fillText('◂ Back', PAD + 18, 56);
      titleX = PAD + 148;
    }
    ink.fillStyle = colors.text;
    ink.font = 'bold 38px system-ui';
    ink.fillText(view.title, titleX, 60, canvas.width - titleX - PAD);
    ink.fillStyle = colors.muted;
    ink.font = `${this.detailSize}px system-ui`;
    ink.fillText(view.detail, PAD, 110, canvas.width - PAD * 2);
    ink.font = '22px system-ui';
    view.notes.forEach((note, index) => ink.fillText(note, PAD, 140 + this.tabSpace + index * 30, canvas.width - PAD * 2));
    for (const heading of this.headings) {
      if (heading.page !== this.page) continue;
      ink.fillStyle = colors.muted;
      ink.font = 'bold 22px system-ui';
      ink.fillText(heading.text.toUpperCase(), PAD, heading.y);
    }
    for (const entry of this.placed) if (entry.page === this.page || entry.page < 0) this.drawTile(entry);
    this.drawFooter();
    sendPicture(this.texture);
  }

  private drawTile(entry: Placed) {
    const { ink } = this;
    const { tile } = entry;
    const enabled = Boolean(tile.run);
    const chosen = Boolean(tile.selected);
    roundRect(ink, entry, 14, chosen ? colors.chosen : !enabled ? colors.disabled : tile.primary ? colors.primary : colors.tile);
    if (tile.id === this.focus) {
      ink.strokeStyle = colors.focus;
      ink.lineWidth = 5;
      ink.beginPath();
      ink.roundRect(entry.x - 2, entry.y - 2, entry.w + 4, entry.h + 4, 16);
      ink.stroke();
    }
    let top = entry.y + 16;
    const image = tile.image && this.images.get(tile.image);
    if (tile.badge && !tile.image) top += BADGE_LINE;
    if (image) {
      const box = { x: entry.x + 10, y: entry.y + 10, w: entry.w - 20, h: IMAGE_HEIGHT };
      ink.save();
      if (!enabled) ink.globalAlpha = 0.45;
      drawContained(ink, image, box);
      ink.restore();
      top = box.y + box.h + 6;
    }
    const compact = tile.size === 'small' || tile.size === 'wide';
    // A quarter tile sets its label and detail as tightly as a small one, leaving two lines for the detail.
    const tight = compact || tile.size === 'quarter';
    const labelY = compact ? top - 16 + (tile.detail ? 32 : (entry.y + entry.h - top + 16) / 2 + 9) :
      top + (tile.size === 'hero' ? 40 : tight ? 24 : 28);
    ink.fillStyle = chosen ? colors.chosenText : enabled ? colors.text : colors.disabledText;
    ink.font = `bold ${tile.size === 'hero' ? 36 : tight ? 25 : 28}px system-ui`;
    ink.fillText(tile.label, entry.x + 16, labelY, entry.w - 32);
    if (tile.detail) {
      ink.fillStyle = chosen ? colors.chosenText : enabled ? colors.muted : colors.disabledText;
      ink.font = `${tight ? 18 : 20}px system-ui`;
      const first = labelY + (tight ? 25 : 30);
      wrap(ink, tile.detail, entry.x + 16, first, entry.w - 32, 24, Math.max(1, Math.floor((entry.y + entry.h - first + 16) / 24)));
    }
    if (tile.badge) {
      ink.font = `bold ${tile.size === 'quarter' ? 15 : 17}px system-ui`;
      const width = Math.min(ink.measureText(tile.badge).width + 18, entry.w - 24);
      const badge = { x: tile.image ? entry.x + entry.w - width - 10 : entry.x + 12, y: entry.y + 10, w: width, h: 28 };
      roundRect(ink, badge, 14, colors.badge);
      ink.fillStyle = colors.focus;
      ink.fillText(tile.badge, badge.x + 9, badge.y + 20, badge.w - 18);
    }
  }

  private drawFooter() {
    const { ink, canvas } = this;
    const y = canvas.height - FOOTER;
    ink.fillStyle = colors.muted;
    ink.font = '20px system-ui';
    if (this.placed.some(({ tile }) => tile.run) || this.view.back || this.pages > 1) {
      ink.fillText(this.hint, PAD, y + 32, this.pages < 2 ? canvas.width - PAD * 2 : canvas.width - 400);
    }
    this.prevRect = this.nextRect = null;
    if (this.pages < 2) return;
    this.prevRect = { x: canvas.width - PAD - 222, y: y + 4, w: 104, h: 42 };
    this.nextRect = { x: canvas.width - PAD - 104, y: y + 4, w: 104, h: 42 };
    roundRect(ink, this.prevRect, 10, this.page > 0 ? colors.tile : colors.disabled);
    roundRect(ink, this.nextRect, 10, this.page < this.pages - 1 ? colors.tile : colors.disabled);
    ink.fillStyle = colors.text;
    ink.font = 'bold 22px system-ui';
    ink.fillText('◂ Prev', this.prevRect.x + 14, y + 32);
    ink.fillText('Next ▸', this.nextRect.x + 14, y + 32);
    ink.textAlign = 'right';
    ink.fillText(`${this.page + 1}/${this.pages}`, this.prevRect.x - 14, y + 32);
    ink.textAlign = 'left';
  }
}

function makeLaser(root: Group) {
  const beam = new Mesh(new CylinderGeometry(0.001, 0.001, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.5),
    new MeshBasicMaterial({ color: colors.chosen, toneMapped: false, transparent: true, opacity: 0.65, depthWrite: false }));
  const cursor = new Mesh(new RingGeometry(0.003, 0.006, 16), new MeshBasicMaterial({ toneMapped: false }));
  const laser = { beam, cursor, ready: false, source: undefined as XRInputSource | undefined };
  resetLaser(laser);
  root.add(beam, cursor);
  return laser;
}

function resetLaser(laser: ReturnType<typeof makeLaser>) {
  laser.beam.visible = laser.cursor.visible = laser.ready = false;
  laser.source = undefined;
}

function pulse(gamepad?: Gamepad) {
  type Haptic = { pulse?(value: number, ms: number): unknown };
  (gamepad as (Gamepad & { hapticActuators?: Haptic[] }) | undefined)?.hapticActuators?.[0]?.pulse?.(0.45, 24);
}

/** A badge sits over a picture, or on its own line above the label when there is none. */
const BADGE_LINE = 34;
const tileHeight = (tile: MenuTile) => heights[tile.size] + (tile.image ? IMAGE_HEIGHT - 20 : tile.badge ? BADGE_LINE : 0);

const inRect = (rect: Rect, u: number, v: number) => u >= rect.x && u <= rect.x + rect.w && v >= rect.y && v <= rect.y + rect.h;

/** Everything a redraw depends on, so showing an unchanged view costs nothing. */
const describe = (view: MenuView) => [view.title, view.detail, Boolean(view.back), ...view.notes,
  ...[{ heading: 'tabs', tiles: view.tabs ?? [] }, ...view.sections].flatMap((section) =>
  [section.heading ?? '', ...section.tiles.map((tile) =>
    `${tile.id}|${tile.label}|${tile.detail ?? ''}|${tile.badge ?? ''}|${tile.image ?? ''}|${tile.size}|${tile.selected ? 1 : 0}|` +
    `${tile.primary ? 1 : 0}|${tile.run ? 1 : 0}`)])].join('\n');

function roundRect(ink: CanvasRenderingContext2D, rect: Rect, radius: number, fill: string) {
  ink.fillStyle = fill;
  ink.beginPath();
  ink.roundRect(rect.x, rect.y, rect.w, rect.h, radius);
  ink.fill();
}

function drawContained(ink: CanvasRenderingContext2D, image: CanvasImageSource, box: Rect) {
  const { width, height } = image as { width: number; height: number };
  const scale = Math.min(box.w / width, box.h / height);
  const w = width * scale;
  const h = height * scale;
  ink.drawImage(image, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
}

function wrap(ink: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, line: number, lines: number) {
  let current = '';
  let row = 0;
  for (const word of text.split(' ')) {
    const next = current ? `${current} ${word}` : word;
    if (ink.measureText(next).width <= width || !current) {
      current = next;
      continue;
    }
    if (row === lines - 1) {
      ink.fillText(`${current}…`, x, y + row * line, width);
      return;
    }
    ink.fillText(current, x, y + row * line, width);
    row++;
    current = word;
  }
  if (current) ink.fillText(current, x, y + row * line, width);
}
